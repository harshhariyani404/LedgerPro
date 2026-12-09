const { parse: parseCsv } = require('csv-parse/sync');
const ExcelJS = require('exceljs');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const Record = require('../models/Record');
const MasterData = require('../models/MasterData');
const ApplicationSettings = require('../models/ApplicationSettings');
const Settlement = require('../models/Settlement');
const ActivityLog = require('../models/ActivityLog');
const {
  calculateRecordAmounts,
  computeEqualPartnerSplitPercentages,
} = require('./calculationEngine');
const { getOrCreateSettings } = require('./settingsService');
const { mapRemarkToSettlementStatus, findPotentialDuplicate } = require('./recordService');
const { logActivity } = require('./activityLogService');
const { AppError } = require('../middleware/errorHandler');

async function exportFullBackup() {
  const [clients, partners, masterData, records, settings, settlements, activityLogs] = await Promise.all([
    Client.find({}).lean(),
    Partner.find({}).lean(),
    MasterData.find({}).lean(),
    Record.find({}).lean(),
    ApplicationSettings.find({}).lean(),
    Settlement.find({}).lean(),
    ActivityLog.find({}).sort({ createdAt: -1 }).limit(5000).lean(),
  ]);

  await ApplicationSettings.findOneAndUpdate(
    { key: 'default' },
    { $set: { 'backupSettings.lastBackupAt': new Date() } },
    { upsert: true }
  );

  await logActivity({
    action: 'BACKUP_CREATED',
    entityType: 'Backup',
    summary: `Exported full database backup (${records.length} records, ${clients.length} clients, ${partners.length} partners)`,
  });

  return {
    meta: {
      app: 'LedgerPro Account Manager',
      version: 2,
      exportedAt: new Date().toISOString(),
      counts: {
        clients: clients.length,
        partners: partners.length,
        masterData: masterData.length,
        records: records.length,
        settlements: settlements.length,
      },
    },
    collections: {
      clients,
      partners,
      masterData,
      records,
      settings,
      settlements,
      activityLogs,
    },
  };
}

async function restoreBackup(backupPayload, { mode = 'merge', confirmReplace = false } = {}) {
  if (!backupPayload || typeof backupPayload !== 'object' || !backupPayload.collections) {
    throw new AppError('Invalid backup file structure. Missing collections payload.', 400);
  }
  if (!['merge', 'replace'].includes(mode)) {
    throw new AppError('Restore mode must be either "merge" or "replace".', 400);
  }
  if (mode === 'replace' && confirmReplace !== true) {
    throw new AppError(
      'Replacing existing data requires explicit confirmation (confirmReplace: true). Existing data was NOT modified.',
      400
    );
  }

  const {
    clients = [],
    partners = [],
    masterData = [],
    records = [],
    settings = [],
    settlements = [],
  } = backupPayload.collections;

  if (!Array.isArray(clients) || !Array.isArray(masterData) || !Array.isArray(records)) {
    throw new AppError('Backup collections must be valid arrays.', 400);
  }

  const stats = {
    mode,
    inserted: { clients: 0, partners: 0, masterData: 0, records: 0, settlements: 0 },
    skipped: { clients: 0, partners: 0, masterData: 0, records: 0, settlements: 0 },
  };

  if (mode === 'replace') {
    await Promise.all([
      Client.deleteMany({}),
      Partner.deleteMany({}),
      MasterData.deleteMany({}),
      Record.deleteMany({}),
      Settlement.deleteMany({}),
      ApplicationSettings.deleteMany({}),
    ]);
  }

  for (const partner of partners) {
    try {
      const exists = await Partner.findOne({
        $or: [
          { _id: partner._id },
          { usernameNormalized: String(partner.username || '').toLowerCase(), isDeleted: false },
        ],
      });
      if (exists) {
        stats.skipped.partners += 1;
        continue;
      }
      await Partner.create(partner);
      stats.inserted.partners += 1;
    } catch {
      stats.skipped.partners += 1;
    }
  }

  for (const item of masterData) {
    try {
      const exists = await MasterData.findOne({
        $or: [{ _id: item._id }, { category: item.category, code: item.code }],
      });
      if (exists) {
        stats.skipped.masterData += 1;
        continue;
      }
      await MasterData.create(item);
      stats.inserted.masterData += 1;
    } catch {
      stats.skipped.masterData += 1;
    }
  }

  for (const client of clients) {
    try {
      const exists = await Client.findOne({
        $or: [
          { _id: client._id },
          { usernameNormalized: String(client.username || '').toLowerCase(), isDeleted: false },
        ],
      });
      if (exists) {
        stats.skipped.clients += 1;
        continue;
      }
      await Client.create(client);
      stats.inserted.clients += 1;
    } catch {
      stats.skipped.clients += 1;
    }
  }

  for (const rec of records) {
    try {
      const exists = rec._id ? await Record.findById(rec._id) : null;
      if (exists) {
        stats.skipped.records += 1;
        continue;
      }
      await Record.create(rec);
      stats.inserted.records += 1;
    } catch {
      stats.skipped.records += 1;
    }
  }

  for (const st of settlements) {
    try {
      const exists = st._id ? await Settlement.findById(st._id) : null;
      if (exists) {
        stats.skipped.settlements += 1;
        continue;
      }
      await Settlement.create(st);
      stats.inserted.settlements += 1;
    } catch {
      stats.skipped.settlements += 1;
    }
  }

  if (Array.isArray(settings) && settings.length > 0 && mode === 'replace') {
    await ApplicationSettings.create(settings[0]);
  }

  await logActivity({
    action: 'BACKUP_RESTORED',
    entityType: 'Backup',
    summary: `Restored backup in ${mode.toUpperCase()} mode (${stats.inserted.records} records inserted, ${stats.skipped.records} skipped)`,
    metadata: stats,
  });

  return stats;
}

function normalizeHeaderKey(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function parseImportBuffer(buffer, originalName = '') {
  const lower = originalName.toLowerCase();
  if (lower.endsWith('.csv')) {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const rows = parseCsv(text, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
    return rows;
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new AppError('No worksheet found in uploaded Excel file.', 400);
  }

  const headers = [];
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    const values = row.values.slice(1);
    if (rowNumber === 1) {
      values.forEach((v) => headers.push(String(v || '').trim()));
    } else {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = values[idx] !== undefined && values[idx] !== null ? values[idx] : '';
      });
      if (Object.values(obj).some((v) => String(v).trim() !== '')) {
        rows.push(obj);
      }
    }
  });
  return rows;
}

function extractImportField(normalizedRow, candidates) {
  for (const key of candidates) {
    if (normalizedRow[key] !== undefined && normalizedRow[key] !== '') {
      return normalizedRow[key];
    }
  }
  return '';
}

async function previewRecordsImport(buffer, originalName) {
  const rawRows = await parseImportBuffer(buffer, originalName);
  if (!rawRows.length) {
    throw new AppError('The uploaded file contains no data rows.', 400);
  }

  const settings = await getOrCreateSettings();
  const validRows = [];
  const invalidRows = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const raw = rawRows[i];
    const norm = {};
    for (const [k, v] of Object.entries(raw)) {
      norm[normalizeHeaderKey(k)] = v;
    }

    const startDateRaw = extractImportField(norm, ['startdate', 'date']);
    const username = String(extractImportField(norm, ['username', 'clientusername', 'user'])).trim();
    const type = String(extractImportField(norm, ['type', 'gametype'])).trim();
    const accountType = String(extractImportField(norm, ['accounttype', 'account'])).trim();
    const site = String(extractImportField(norm, ['site', 'platform'])).trim();
    const totalCreditRaw = extractImportField(norm, ['totalcredit', 'credit']);
    const availablePointsRaw = extractImportField(norm, ['availablepoints', 'available']);
    const depositRaw = extractImportField(norm, ['deposit', 'deposite']);
    const withdrawRaw = extractImportField(norm, ['withdraw', 'widrow']);
    const casinoReportRaw = extractImportField(norm, ['casinoreport', 'casino']);
    const sportReportRaw = extractImportField(norm, ['sportreport', 'sportsreport', 'sport']);
    const sharePctRaw = extractImportField(norm, ['ourshare', 'oursharepercentage', 'sharepercentage', 'share']);
    const paymentFormatRaw = String(extractImportField(norm, ['paymentformat', 'format']) || '').trim().toUpperCase();
    const paymentMethod = String(extractImportField(norm, ['paymentmethod', 'method']) || '').trim();
    const remark = String(extractImportField(norm, ['remark', 'status']) || 'PENDING').trim();
    const notes = String(extractImportField(norm, ['notes', 'note']) || '').trim();

    const errors = [];
    const parsedDate = startDateRaw instanceof Date ? startDateRaw : new Date(startDateRaw);
    if (!startDateRaw || Number.isNaN(parsedDate.getTime())) {
      errors.push('Invalid or missing Start Date');
    }
    if (!username) errors.push('Missing Username');
    if (!type) errors.push('Missing Type');
    if (!accountType) errors.push('Missing Account Type');
    if (!site) errors.push('Missing Site');

    const totalCredit = Number(String(totalCreditRaw).replace(/,/g, ''));
    const availablePoints = Number(String(availablePointsRaw).replace(/,/g, ''));
    const deposit = depositRaw !== '' ? Number(String(depositRaw).replace(/,/g, '')) : 0;
    const withdraw = withdrawRaw !== '' ? Number(String(withdrawRaw).replace(/,/g, '')) : 0;
    const casinoReport = casinoReportRaw !== '' ? Number(String(casinoReportRaw).replace(/,/g, '')) : 0;
    const sportReport = sportReportRaw !== '' ? Number(String(sportReportRaw).replace(/,/g, '')) : 0;
    const ourSharePercentage =
      sharePctRaw !== '' ? Number(String(sharePctRaw).replace(/%/g, '').trim()) : settings.defaultSharePercentage;

    if (!Number.isFinite(totalCredit)) errors.push('Invalid Total Credit');
    if (!Number.isFinite(availablePoints)) errors.push('Invalid Available Points');
    if (!Number.isFinite(deposit) || !Number.isFinite(withdraw) || !Number.isFinite(casinoReport) || !Number.isFinite(sportReport)) {
      errors.push('Invalid numeric value for Deposit/Withdraw/Casino/Sport');
    }
    if (!Number.isFinite(ourSharePercentage) || ourSharePercentage < 0 || ourSharePercentage > 100) {
      errors.push('Share % must be between 0 and 100');
    }

    if (errors.length > 0) {
      invalidRows.push({ rowNumber: i + 2, raw, errors });
      continue;
    }

    const calc = calculateRecordAmounts(
      { totalCredit, availablePoints, ourSharePercentage },
      settings.calculationConfig
    );

    const duplicate = await findPotentialDuplicate({
      username,
      startDate: parsedDate,
      site,
      type,
    });

    validRows.push({
      rowNumber: i + 2,
      isDuplicate: Boolean(duplicate),
      startDate: parsedDate.toISOString(),
      username,
      type,
      accountType,
      site,
      totalCredit: calc.totalCredit,
      availablePoints: calc.availablePoints,
      deposit,
      withdraw,
      casinoReport,
      sportReport,
      finalPoints: calc.finalPoints,
      ourSharePercentage: calc.ourSharePercentage,
      ourShareAmount: calc.ourShareAmount,
      paymentFormat: ['MONEY', 'TOKEN'].includes(paymentFormatRaw) ? paymentFormatRaw : '',
      paymentMethod,
      remark,
      notes,
    });
  }

  return {
    totalRows: rawRows.length,
    validCount: validRows.length,
    invalidCount: invalidRows.length,
    duplicateCount: validRows.filter((r) => r.isDuplicate).length,
    validRows,
    invalidRows,
  };
}

async function commitRecordsImport(rows, { skipDuplicates = true } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppError('No valid rows provided to import.', 400);
  }

  const settings = await getOrCreateSettings();
  let importedCount = 0;
  let skippedDuplicates = 0;

  for (const row of rows) {
    if (skipDuplicates && row.isDuplicate) {
      skippedDuplicates += 1;
      continue;
    }

    const clientDoc = await Client.findOne({
      isDeleted: false,
      usernameNormalized: String(row.username || '').trim().toLowerCase(),
    })
      .populate('partner', 'partnerName')
      .populate('partners.partner', 'partnerName');

    let partnerSplitsInput = [];
    if (Array.isArray(clientDoc?.partners) && clientDoc.partners.length > 0) {
      const allZero = clientDoc.partners.every((cp) => Number(cp.sharePercentage || 0) === 0);
      const equalPcts = allZero
        ? computeEqualPartnerSplitPercentages(clientDoc.partners.length, 100)
        : [];
      partnerSplitsInput = clientDoc.partners
        .filter((cp) => cp.partner)
        .map((cp, idx) => ({
          partnerId: cp.partner._id || cp.partner,
          partnerName: cp.partner.partnerName || '',
          sharePercentage: allZero ? equalPcts[idx] : Number(cp.sharePercentage || 0),
        }));
    } else if (clientDoc?.partner) {
      partnerSplitsInput = [
        {
          partnerId: clientDoc.partner._id || clientDoc.partner,
          partnerName: clientDoc.partner.partnerName || '',
          sharePercentage: Number(clientDoc.partnerSharePercentage || 100),
        },
      ];
    }

    const calc = calculateRecordAmounts(
      {
        totalCredit: row.totalCredit,
        availablePoints: row.availablePoints,
        deposit: Number(row.deposit || 0),
        withdraw: Number(row.withdraw || 0),
        ourSharePercentage: row.ourSharePercentage,
        partnerSplits: partnerSplitsInput,
      },
      settings.calculationConfig
    );

    const firstPartner = calc.partnerSplits[0] || null;
    const partnerNamesSummary = calc.partnerSplits.map((s) => s.partnerName).filter(Boolean).join(', ');
    const status = mapRemarkToSettlementStatus(row.remark);
    await Record.create({
      startDate: new Date(row.startDate),
      client: clientDoc ? clientDoc._id : null,
      clientNameSnapshot: clientDoc ? clientDoc.clientName : row.username,
      username: row.username,
      type: row.type,
      accountType: row.accountType,
      site: row.site,
      totalCredit: calc.totalCredit,
      availablePoints: calc.availablePoints,
      deposit: Number(row.deposit || 0),
      withdraw: Number(row.withdraw || 0),
      casinoReport: Number(row.casinoReport || 0),
      sportReport: Number(row.sportReport || 0),
      finalPoints: calc.finalPoints,
      ourSharePercentage: calc.ourSharePercentage,
      ourShareAmount: calc.ourShareAmount,
      partner: firstPartner ? firstPartner.partnerId : null,
      partnerNameSnapshot: partnerNamesSummary,
      partnerSharePercentage: calc.partnerSharePercentage,
      partnerShareAmount: calc.partnerShareAmount,
      partnerSplits: calc.partnerSplits.map((sp) => ({
        partner: sp.partnerId,
        partnerNameSnapshot: sp.partnerName,
        sharePercentage: sp.sharePercentage,
        shareAmount: sp.shareAmount,
      })),
      netShareAmount: calc.netShareAmount,
      shareLabelSnapshot: settings.defaultShareLabel,
      calculationSnapshot: calc.calculationSnapshot,
      paymentFormat: row.paymentFormat || '',
      paymentMethod: row.paymentMethod || '',
      remark: row.remark,
      settlementStatus: status,
      settledAmount: status === 'SETTLED' ? Math.abs(calc.ourShareAmount) : 0,
      settledAt: status === 'SETTLED' ? new Date() : null,
      notes: row.notes || '',
    });
    importedCount += 1;
  }

  await logActivity({
    action: 'DATA_IMPORTED',
    entityType: 'Record',
    summary: `Imported ${importedCount} record(s) from spreadsheet (${skippedDuplicates} duplicates skipped)`,
    metadata: { importedCount, skippedDuplicates },
  });

  return { importedCount, skippedDuplicates };
}

module.exports = {
  exportFullBackup,
  restoreBackup,
  previewRecordsImport,
  commitRecordsImport,
};
