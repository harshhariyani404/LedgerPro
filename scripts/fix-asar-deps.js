const fs = require('fs');
const os = require('os');
const path = require('path');
const asar = require('@electron/asar');
const resedit = require('resedit');
const { computeData } = require('app-builder-lib/out/asar/integrity');

const ROOT_DIR = path.resolve(__dirname, '..');
const UNPACKED_DIR = path.join(ROOT_DIR, 'release', 'win-unpacked');
const RESOURCES_DIR = path.join(UNPACKED_DIR, 'resources');
const ASAR_PATH = path.join(RESOURCES_DIR, 'app.asar');
const EXE_PATH = path.join(UNPACKED_DIR, 'LedgerPro Account Manager.exe');

/**
 * Finds runtime dependencies inside app.asar that fail Node's upward
 * node_modules resolution (e.g. hoisted packages nested under another parent
 * by electron-builder's node-dep-tree collector).
 */
function findMissingRuntimeDeps(asarPath) {
  const rawList = asar.listPackage(asarPath);
  const entrySet = new Set(rawList.map((p) => p.replace(/\\/g, '/')));
  const pkgJsonPaths = rawList.filter(
    (p) => {
      const norm = p.replace(/\\/g, '/');
      return norm.startsWith('/node_modules/') && norm.endsWith('/package.json');
    }
  );

  const missing = new Set();
  for (const pj of pkgJsonPaths) {
    const pkg = JSON.parse(asar.extractFile(asarPath, pj.slice(1)).toString('utf8'));
    const deps = Object.keys(pkg.dependencies || {});
    const dir = path.posix.dirname(pj.replace(/\\/g, '/'));

    for (const dep of deps) {
      if (dep.startsWith('@types/')) continue;
      let cur = dir;
      let found = false;
      while (true) {
        const candidate = path.posix.join(cur, 'node_modules', dep, 'package.json');
        if (entrySet.has(candidate)) {
          found = true;
          break;
        }
        if (cur === '/' || cur === '') break;
        cur = path.posix.dirname(cur);
      }
      if (!found) {
        missing.add(dep);
      }
    }
  }
  return [...missing].sort();
}

/**
 * Replaces the ELECTRONASAR integrity PE resource after repacking app.asar.
 */
async function updateExeAsarIntegrity(exePath, resourcesPath) {
  const asarIntegrity = await computeData({
    resourcesPath,
    resourcesRelativePath: 'resources',
  });
  const integrityList = Object.entries(asarIntegrity).map(([file, { algorithm: alg, hash: value }]) => ({
    file,
    alg,
    value,
  }));

  const buffer = fs.readFileSync(exePath);
  const executable = resedit.NtExecutable.from(buffer);
  const resource = resedit.NtExecutableResource.from(executable);
  const versionInfo = resedit.Resource.VersionInfo.fromEntries(resource.entries);
  if (versionInfo.length !== 1) {
    throw new Error(`Failed to parse version info in ${exePath}`);
  }
  const languages = versionInfo[0].getAllLanguagesForStringValues();
  if (languages.length !== 1) {
    throw new Error(`Failed to locate languages in ${exePath}`);
  }

  resource.entries = resource.entries.filter(
    (entry) => !(entry.type === 'INTEGRITY' && entry.id === 'ELECTRONASAR')
  );
  resource.entries.push({
    type: 'INTEGRITY',
    id: 'ELECTRONASAR',
    bin: Buffer.from(JSON.stringify(integrityList)),
    lang: languages[0].lang,
    codepage: languages[0].codepage,
  });
  resource.outputResource(executable);
  fs.writeFileSync(exePath, Buffer.from(executable.generate()));
}

async function main() {
  if (!fs.existsSync(ASAR_PATH)) {
    throw new Error(`Missing app.asar at ${ASAR_PATH}`);
  }

  const initialMissing = findMissingRuntimeDeps(ASAR_PATH);
  if (initialMissing.length === 0) {
    console.log('[fix-asar-deps] All runtime dependencies resolved cleanly.');
    return;
  }

  console.log(`[fix-asar-deps] Hoisting missing runtime packages into app.asar: ${initialMissing.join(', ')}`);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerpro-asar-'));
  try {
    asar.extractAll(ASAR_PATH, tempDir);

    const queue = [...initialMissing];
    const visited = new Set();
    while (queue.length > 0) {
      const pkgName = queue.shift();
      if (visited.has(pkgName)) continue;
      visited.add(pkgName);

      const srcPkgDir = path.join(ROOT_DIR, 'node_modules', ...pkgName.split('/'));
      const destPkgDir = path.join(tempDir, 'node_modules', ...pkgName.split('/'));
      if (!fs.existsSync(srcPkgDir)) {
        throw new Error(`Cannot locate ${pkgName} in root node_modules (${srcPkgDir})`);
      }

      if (!fs.existsSync(destPkgDir)) {
        fs.cpSync(srcPkgDir, destPkgDir, { recursive: true });
      }

      const pkgJsonPath = path.join(srcPkgDir, 'package.json');
      if (fs.existsSync(pkgJsonPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        for (const subDep of Object.keys(pkg.dependencies || {})) {
          if (!subDep.startsWith('@types/')) {
            const topCandidate = path.join(tempDir, 'node_modules', ...subDep.split('/'), 'package.json');
            if (!fs.existsSync(topCandidate)) {
              queue.push(subDep);
            }
          }
        }
      }
    }

    await asar.createPackage(tempDir, ASAR_PATH);
    asar.uncacheAll();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  if (fs.existsSync(EXE_PATH)) {
    await updateExeAsarIntegrity(EXE_PATH, RESOURCES_DIR);
  }

  const remaining = findMissingRuntimeDeps(ASAR_PATH);
  if (remaining.length > 0) {
    throw new Error(`Unresolved runtime dependencies remain in app.asar: ${remaining.join(', ')}`);
  }
  console.log('[fix-asar-deps] Repacked app.asar and updated exe ASAR integrity. 0 missing runtime deps.');
}

main().catch((err) => {
  console.error('[fix-asar-deps] Failed:', err);
  process.exit(1);
});
