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

const { computeAmountPayTake } = require('./calculationEngine');

function buildExportPartnerColumns(records) {
  const map = new Map();
  for (const r of records) {
    const splits =
      Array.isArray(r.partnerSplits) && r.partnerSplits.length > 0
        ? r.partnerSplits
        : r.partnerNameSnapshot
        ? [
            {
              partnerNameSnapshot: r.partnerNameSnapshot,
              sharePercentage: r.partnerSharePercentage || 0,
              shareAmount: r.partnerShareAmount || 0,
            },
          ]
        : [];
    for (const sp of splits) {
      const name = String(sp.partnerNameSnapshot || 'Partner').trim();
      const key = `partner_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      if (!map.has(key)) {
        map.set(key, { key, name, pcts: new Set() });
      }
      map.get(key).pcts.add(Number(sp.sharePercentage || 0));
    }
  }
  return Array.from(map.values()).map((col) => {
    const pctList = Array.from(col.pcts);
    const header =
      pctList.length === 1
        ? `${pctList[0]}% ${col.name.toUpperCase()}`
        : `${col.name.toUpperCase()} SHARE`;
    return { key: col.key, name: col.name, header };
  });
}

function getPartnerSplitMap(record) {
  const map = new Map();
  const splits =
    Array.isArray(record.partnerSplits) && record.partnerSplits.length > 0
      ? record.partnerSplits
      : record.partnerNameSnapshot
      ? [
          {
            partnerNameSnapshot: record.partnerNameSnapshot,
            shareAmount: record.partnerShareAmount || 0,
          },
        ]
      : [];
  for (const sp of splits) {
    const name = String(sp.partnerNameSnapshot || 'Partner').trim();
    const key = `partner_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    map.set(key, Number(sp.shareAmount || 0));
  }
  return map;
}

function formatExportRemark(r) {
  const parts = [r.remark || r.settlementStatus || 'PENDING'];
  if (Number(r.settledAmount || 0) > 0) {
    const methodPart = r.paymentMethod ? ` via ${r.paymentMethod}` : '';
    parts.push(`Settled ${r.settledAmount}${methodPart}`);
  }
  if (r.notes) parts.push(r.notes);
  return parts.join(' — ');
}

async function exportRecords({ format = 'xlsx', filters = {} } = {}) {
  const settings = await getOrCreateSettings();
  const query = buildRecordFilter(filters);
  const records = await Record.find(query).sort({ startDate: -1, _id: -1 }).lean();
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const partnerCols = buildExportPartnerColumns(records);

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Record',
    summary: `Exported ${records.length} record(s) as ${format.toUpperCase()}`,
    metadata: { format, count: records.length, filters },
  });

  if (format === 'csv') {
    const headers = [
      'DATE',
      'USER NAME',
      'SITE',
      'POINTS ADDED',
      'WIN',
      'LOSS',
      'AVAILABLE POINTS',
      (settings.defaultShareLabel || 'OUR SHARE').toUpperCase(),
      ...partnerCols.map((c) => c.header),
      'REMARK',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of records) {
      const fp = Number(r.finalPoints || 0);
      const pMap = getPartnerSplitMap(r);
      lines.push(
        [
          formatDateValue(r.startDate, settings.dateFormat),
          r.username,
          r.site,
          r.totalCredit ?? 0,
          fp > 0 ? fp : '',
          fp < 0 ? Math.abs(fp) : '',
          r.availablePoints ?? 0,
          r.ourShareAmount ?? 0,
          ...partnerCols.map((c) => (pMap.has(c.key) ? pMap.get(c.key) : 0)),
          formatExportRemark(r),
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
  const sheet = workbook.addWorksheet('Account Records', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'DATE', key: 'startDate', width: 14 },
    { header: 'USER NAME', key: 'username', width: 20 },
    { header: 'SITE', key: 'site', width: 14 },
    { header: 'POINTS ADDED', key: 'pointsAdded', width: 16 },
    { header: 'WIN', key: 'win', width: 14 },
    { header: 'LOSS', key: 'loss', width: 14 },
    { header: 'AVAILABLE POINTS', key: 'availablePoints', width: 18 },
    { header: (settings.defaultShareLabel || 'OUR SHARE').toUpperCase(), key: 'ourShareAmount', width: 16 },
    ...partnerCols.map((c) => ({ header: c.header, key: c.key, width: 18 })),
    { header: 'REMARK', key: 'remark', width: 36 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B6CB0' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    };
  });

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };

  for (const r of records) {
    const fp = Number(r.finalPoints || 0);
    const pMap = getPartnerSplitMap(r);
    const rowData = {
      startDate: formatDateValue(r.startDate, settings.dateFormat),
      username: r.username,
      site: r.site,
      pointsAdded: Number(r.totalCredit || 0),
      win: fp > 0 ? fp : '',
      loss: fp < 0 ? Math.abs(fp) : '',
      availablePoints: Number(r.availablePoints || 0),
      ourShareAmount: Number(r.ourShareAmount || 0),
      remark: formatExportRemark(r),
    };
    for (const c of partnerCols) {
      rowData[c.key] = pMap.has(c.key) ? pMap.get(c.key) : 0;
    }

    const addedRow = sheet.addRow(rowData);
    addedRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.border = thinBorder;
      cell.alignment = { vertical: 'middle', horizontal: colIdx <= 3 ? 'center' : 'right' };
      cell.font = { size: 10 };
    });

    const remarkCell = addedRow.getCell('remark');
    remarkCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    const baseDir = computeAmountPayTake(r.ourShareAmount || 0, convention, 'PENDING').direction;
    if (baseDir === 'TAKE_FROM_CLIENT') {
      remarkCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF22C55E' } };
      remarkCell.font = { bold: true, size: 10, color: { argb: 'FF052E16' } };
    } else if (baseDir === 'PAY_TO_CLIENT') {
      remarkCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEF4444' } };
      remarkCell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    } else if (r.settlementStatus === 'PENDING' || r.settlementStatus === 'HOLD') {
      remarkCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } };
      remarkCell.font = { bold: true, size: 10, color: { argb: 'FF713F12' } };
    }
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
