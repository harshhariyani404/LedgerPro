const test = require('node:test');
const assert = require('node:assert/strict');
const { IncomingMessage, ServerResponse } = require('node:http');
const { PassThrough } = require('node:stream');
const { stripDangerousKeys } = require('../src/middleware/validate');
const {
  recordSchema,
  clientSchema,
  setupAdminSchema,
  masterDataCreateSchema,
  masterDataUpdateSchema,
} = require('../src/validators/schemas');
const { createApp } = require('../src/app');

function invokeApp(app, { method = 'GET', url = '/', headers = {} }) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    socket.remoteAddress = '127.0.0.1';
    const req = new IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = { host: '127.0.0.1', ...headers };

    const res = new ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return origWrite(chunk, encoding, cb);
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      if (chunk && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      // Node ServerResponse prepends HTTP headers when not attached to a real socket; split on \r\n\r\n if present
      const sepIdx = raw.indexOf('\r\n\r\n');
      const bodyStr = sepIdx >= 0 ? raw.slice(sepIdx + 4) : raw;
      let json = null;
      try {
        json = JSON.parse(bodyStr);
      } catch {
        // non-json response
      }
      const ret = origEnd(chunk, encoding, cb);
      resolve({ status: res.statusCode, headers: res.getHeaders(), body: bodyStr, json });
      return ret;
    };

    app(req, res, (err) => {
      if (err) reject(err);
    });
    req.push(null);
  });
}

test('stripDangerousKeys removes MongoDB $-operators and dotted keys recursively', () => {
  const malicious = {
    username: 'admin',
    password: { $ne: '' },
    nested: {
      'a.b': 'injected',
      $where: '1==1',
      safe: 'ok',
    },
    arr: [{ $gt: 0, keep: 42 }],
  };

  const sanitized = stripDangerousKeys(malicious);
  assert.deepEqual(sanitized, {
    username: 'admin',
    password: {},
    nested: { safe: 'ok' },
    arr: [{ keep: 42 }],
  });
});

test('Zod validation enforces valid record and client payloads', () => {
  const validRec = recordSchema.safeParse({
    startDate: '2026-12-03',
    username: 'client_1',
    type: 'All Games',
    accountType: 'USER',
    site: 'ONS777',
    totalCredit: 300000,
    availablePoints: 404500,
    ourSharePercentage: 100,
    remark: 'PENDING',
  });
  assert.equal(validRec.success, true);

  const invalidRec = recordSchema.safeParse({
    startDate: '2026-12-03',
    username: '',
    ourSharePercentage: 150,
  });
  assert.equal(invalidRec.success, false);

  const validClient = clientSchema.safeParse({
    clientName: 'Test Client',
    username: 'test_client',
    defaultSharePercentage: 50,
  });
  assert.equal(validClient.success, true);

  const shortPw = setupAdminSchema.safeParse({
    username: 'admin',
    email: 'admin@example.com',
    password: '123',
  });
  assert.equal(shortPw.success, false);

  const mdWithPct = masterDataCreateSchema.safeParse({
    category: 'SITE',
    label: 'ONS777',
    percentage: '12.5',
  });
  assert.equal(mdWithPct.success, true);
  assert.equal(mdWithPct.data.percentage, 12.5);

  const mdBlankPct = masterDataUpdateSchema.safeParse({
    label: 'ONS777',
    percentage: '',
  });
  assert.equal(mdBlankPct.success, true);
  assert.equal(mdBlankPct.data.percentage, null);

  const mdOmittedPct = masterDataUpdateSchema.safeParse({ isActive: false });
  assert.equal(mdOmittedPct.success, true);
  assert.equal(mdOmittedPct.data.percentage, undefined);

  const mdInvalidPct = masterDataCreateSchema.safeParse({
    category: 'SITE',
    label: 'BAD_SITE',
    percentage: 150,
  });
  assert.equal(mdInvalidPct.success, false);

  const mdSubOpts = masterDataCreateSchema.safeParse({
    category: 'PAYMENT_METHOD',
    label: 'Cash',
    subOptions: ['Cash', 'Havala'],
  });
  assert.equal(mdSubOpts.success, true);
  assert.deepEqual(mdSubOpts.data.subOptions, ['Cash', 'Havala']);
});

test('Express app returns 200 on /api/health and 503 protections on API routes when DB offline', async () => {
  const app = createApp();

  const healthRes = await invokeApp(app, { method: 'GET', url: '/api/health' });
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.json.success, true);
  assert.equal(healthRes.json.status, 'ok');

  const recordsRes = await invokeApp(app, { method: 'GET', url: '/api/records' });
  assert.equal(recordsRes.status, 503);
  assert.equal(recordsRes.json.success, false);
});
