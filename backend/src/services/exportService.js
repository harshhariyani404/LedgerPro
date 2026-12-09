const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Record = require('../models/Record');
const { buildRecordFilter } = require('./recordService');
const { generateReport } = require('./reportService');
const { getOrCreateSettings } = require('./settingsService');
const { logActivity } = require('./activityLogService');

function formatDateValue(dateVal, format = 'DD/MM/YYYY') {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  if (format === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  if (format === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  return `${dd}/${mm}/${yyyy}`;
}

function escapeCsvCell(value) {
  const str = String(value === null || value === undefined ? '' : value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function exportRecords({ format = 'xlsx', filters = {} } = {}) {
  const settings = await getOrCreateSettings();
  const query = buildRecordFilter(filters);
  const records = await Record.find(query).sort({ startDate: -1, _id: -1 }).lean();

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Record',
    summary: `Exported ${records.length} record(s) as ${format.toUpperCase()}`,
    metadata: { format, count: records.length, filters },
  });

  if (format === 'csv') {
    const headers = [
      'Start Date',
      'Username',
      'Type',
      'Account Type',
      'Site',
      'Total Credit',
      'Available Points',
      'Deposit',
      'Withdraw',
      'Final Points',
      'Our Share (%)',
      settings.defaultShareLabel || 'Our Share Amount',
      'Partner',
      'Partner Share (%)',
      'Partner Share Amount',
      'Payment Format',
      'Payment Method',
      'Remark',
      'Settlement Status',
      'Settled Amount',
      'Notes',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of records) {
      lines.push(
        [
          formatDateValue(r.startDate, settings.dateFormat),
          r.username,
          r.type,
          r.accountType,
          r.site,
          r.totalCredit,
          r.availablePoints,
          r.deposit || 0,
          r.withdraw || 0,
          r.finalPoints,
          r.ourSharePercentage,
          r.ourShareAmount,
          r.partnerNameSnapshot || '',
          r.partnerSharePercentage || 0,
          r.partnerShareAmount || 0,
          r.paymentFormat || '',
          r.paymentMethod || '',
          r.remark,
          r.settlementStatus,
          r.settledAmount,
          r.notes || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return {
      buffer: Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      filename: `records-export-${Date.now()}.csv`,
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';
  const sheet = workbook.addWorksheet('Account Records');

  sheet.columns = [
    { header: 'Start Date', key: 'startDate', width: 14 },
    { header: 'Username', key: 'username', width: 20 },
    { header: 'Type', key: 'type', width: 18 },
    { header: 'Account Type', key: 'accountType', width: 15 },
    { header: 'Site', key: 'site', width: 16 },
    { header: 'Total Credit', key: 'totalCredit', width: 16 },
    { header: 'Available Points', key: 'availablePoints', width: 18 },
    { header: 'Deposit', key: 'deposit', width: 14 },
    { header: 'Withdraw', key: 'withdraw', width: 14 },
    { header: 'Final Points', key: 'finalPoints', width: 16 },
    { header: 'Our Share (%)', key: 'ourSharePercentage', width: 14 },
    { header: settings.defaultShareLabel || 'Our Share Amount', key: 'ourShareAmount', width: 18 },
    { header: 'Partner', key: 'partnerNameSnapshot', width: 16 },
    { header: 'Partner Share (%)', key: 'partnerSharePercentage', width: 15 },
    { header: 'Partner Share Amount', key: 'partnerShareAmount', width: 18 },
    { header: 'Payment Format', key: 'paymentFormat', width: 14 },
    { header: 'Payment Method', key: 'paymentMethod', width: 16 },
    { header: 'Remark', key: 'remark', width: 14 },
    { header: 'Settlement Status', key: 'settlementStatus', width: 16 },
    { header: 'Settled Amount', key: 'settledAmount', width: 16 },
  ];

  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  for (const r of records) {
    sheet.addRow({
      startDate: formatDateValue(r.startDate, settings.dateFormat),
      username: r.username,
      type: r.type,
      accountType: r.accountType,
      site: r.site,
      totalCredit: r.totalCredit,
      availablePoints: r.availablePoints,
      deposit: r.deposit || 0,
      withdraw: r.withdraw || 0,
      finalPoints: r.finalPoints,
      ourSharePercentage: r.ourSharePercentage,
      ourShareAmount: r.ourShareAmount,
      partnerNameSnapshot: r.partnerNameSnapshot || '',
      partnerSharePercentage: r.partnerSharePercentage || 0,
      partnerShareAmount: r.partnerShareAmount || 0,
      paymentFormat: r.paymentFormat || '',
      paymentMethod: r.paymentMethod || '',
      remark: r.remark,
      settlementStatus: r.settlementStatus,
      settledAmount: r.settledAmount,
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `records-export-${Date.now()}.xlsx`,
  };
}

async function exportReport({ format = 'xlsx', params = {} } = {}) {
  const settings = await getOrCreateSettings();
  const report = await generateReport(params);

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Report',
    summary: `Exported ${report.reportType} report (${report.rows.length} rows) as ${format.toUpperCase()}`,
    metadata: { format, reportType: report.reportType, rowCount: report.rows.length },
  });

  if (format === 'csv') {
    const headers = [
      report.labelField,
      'Records',
      'Total Credit',
      'Available Points',
      'Final Points',
      settings.defaultShareLabel || 'Total Share Amount',
      'Settled Amount',
      'Pending Amount',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const row of report.rows) {
      lines.push(
        [
          row.label,
          row.recordCount,
          row.totalCredit,
          row.totalAvailablePoints,
          row.totalFinalPoints,
          row.totalShareAmount,
          row.settledAmount,
          row.pendingAmount,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    lines.push(
      [
        'TOTAL',
        report.totals.recordCount,
        report.totals.totalCredit,
        report.totals.totalAvailablePoints,
        report.totals.totalFinalPoints,
        report.totals.totalShareAmount,
        report.totals.settledAmount,
        report.totals.pendingAmount,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return {
      buffer: Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      filename: `${report.reportType}-report-${Date.now()}.csv`,
    };
  }

  if (format === 'pdf') {
    const pdfBuffer = await buildReportPdf(report, settings);
    return {
      buffer: pdfBuffer,
      contentType: 'application/pdf',
      filename: `${report.reportType}-report-${Date.now()}.pdf`,
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';
  const sheet = workbook.addWorksheet(`${report.reportType.toUpperCase()} Report`);
  sheet.addRow([`${settings.companyName || 'LedgerPro'} — ${report.reportType.toUpperCase()} REPORT`]).font = {
    bold: true,
    size: 14,
  };
  sheet.addRow([`Generated: ${new Date().toLocaleString()}`]);
  sheet.addRow([]);

  const headerRow = sheet.addRow([
    report.labelField,
    'Records',
    'Total Credit',
    'Available Points',
    'Final Points',
    settings.defaultShareLabel || 'Total Share Amount',
    'Settled Amount',
    'Pending Amount',
  ]);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

  for (const row of report.rows) {
    sheet.addRow([
      row.label,
      row.recordCount,
      row.totalCredit,
      row.totalAvailablePoints,
      row.totalFinalPoints,
      row.totalShareAmount,
      row.settledAmount,
      row.pendingAmount,
    ]);
  }

  const totalRow = sheet.addRow([
    'TOTAL',
    report.totals.recordCount,
    report.totals.totalCredit,
    report.totals.totalAvailablePoints,
    report.totals.totalFinalPoints,
    report.totals.totalShareAmount,
    report.totals.settledAmount,
    report.totals.pendingAmount,
  ]);
  totalRow.font = { bold: true };

  sheet.columns.forEach((col) => {
    col.width = 18;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${report.reportType}-report-${Date.now()}.xlsx`,
  };
}

function buildReportPdf(report, settings) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(16).fillColor('#0f172a').text(settings.companyName || 'LedgerPro Financial Systems');
    doc.fontSize(11).fillColor('#475569').text(
      `${report.reportType.toUpperCase()} ANALYTICS REPORT  |  Generated: ${new Date().toLocaleString()}`
    );
    doc.moveDown(0.8);

    const cols = [
      { label: report.labelField, width: 125 },
      { label: 'Records', width: 55 },
      { label: 'Total Credit', width: 95 },
      { label: 'Avail. Points', width: 95 },
      { label: 'Final Points', width: 95 },
      { label: settings.defaultShareLabel || 'Share Amount', width: 100 },
      { label: 'Settled', width: 95 },
      { label: 'Pending', width: 95 },
    ];

    let y = doc.y;
    const drawRow = (values, isHeader = false, isTotal = false) => {
      if (y > 520) {
        doc.addPage();
        y = 36;
      }
      let x = 36;
      if (isHeader) {
        doc.rect(36, y - 3, 755, 20).fill('#1e293b');
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
      } else if (isTotal) {
        doc.rect(36, y - 3, 755, 20).fill('#e2e8f0');
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
      } else {
        doc.fillColor('#1e293b').font('Helvetica').fontSize(8.5);
      }

      values.forEach((val, idx) => {
        doc.text(String(val), x + 4, y + 2, {
          width: cols[idx].width - 8,
          align: idx === 0 ? 'left' : 'right',
          ellipsis: true,
        });
        x += cols[idx].width;
      });
      y += 20;
    };

    drawRow(
      cols.map((c) => c.label),
      true
    );

    const fmt = (n) => Number(n || 0).toLocaleString(settings.numberFormat === 'plain' ? 'en-US' : settings.numberFormat || 'en-IN');

    for (const r of report.rows) {
      drawRow([
        r.label,
        r.recordCount,
        fmt(r.totalCredit),
        fmt(r.totalAvailablePoints),
        fmt(r.totalFinalPoints),
        fmt(r.totalShareAmount),
        fmt(r.settledAmount),
        fmt(r.pendingAmount),
      ]);
    }

    drawRow(
      [
        'GRAND TOTAL',
        report.totals.recordCount,
        fmt(report.totals.totalCredit),
        fmt(report.totals.totalAvailablePoints),
        fmt(report.totals.totalFinalPoints),
        fmt(report.totals.totalShareAmount),
        fmt(report.totals.settledAmount),
        fmt(report.totals.pendingAmount),
      ],
      false,
      true
    );

    doc.end();
  });
}

module.exports = {
  exportRecords,
  exportReport,
};
