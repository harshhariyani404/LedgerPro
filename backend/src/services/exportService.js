const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Record = require('../models/Record');
const Settlement = require('../models/Settlement');
const { buildRecordFilter } = require('./recordService');
const { generateReport } = require('./reportService');
const { getWeeklyReportByKey } = require('./weeklyReportService');
const { getClientById, listClients } = require('./clientService');
const { getPartnerById, listPartners } = require('./partnerService');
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

const ORANGE_HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } };
const PEACH_SUMMARY_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFED7AA' } };
const SUBHEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEDD5' } };
const TOTAL_ROW_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const LENA_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
const DENA_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
const LEDGER_THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

function sanitizeFilenamePart(str, fallback = 'export') {
  const clean = String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

function styleOrangeHeader(row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = ORANGE_HEADER_FILL;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = LEDGER_THIN_BORDER;
  });
}

function formatLenaDenaText(direction, amount, symbol = '₹') {
  const absVal = Math.abs(Number(amount || 0));
  if (absVal < 0.0001 || direction === 'SETTLED') return 'Settled';
  if (direction === 'PAY_TO_CLIENT' || direction === 'PAY_TO_PARTNER') {
    return `Dena ${symbol}${absVal.toLocaleString('en-IN')}`;
  }
  return `Lena ${symbol}${absVal.toLocaleString('en-IN')}`;
}

function getRecordPartnerSplitsList(record) {
  if (Array.isArray(record.partnerSplits) && record.partnerSplits.length > 0) {
    return record.partnerSplits.map((sp) => ({
      name: String(sp.partnerNameSnapshot || sp.partnerName || 'Partner').trim(),
      pct: Number(sp.sharePercentage || 0),
      amt: Number(sp.shareAmount || 0),
    }));
  }
  if (record.partnerNameSnapshot) {
    return [
      {
        name: String(record.partnerNameSnapshot).trim(),
        pct: Number(record.partnerSharePercentage || 0),
        amt: Number(record.partnerShareAmount || 0),
      },
    ];
  }
  return [];
}

function appendMasterRecordsSheet(workbook, sheetName, records, settings) {
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const partnerCols = buildExportPartnerColumns(records);

  const columns = [
    { header: 'Start Date', key: 'startDate', width: 14 },
    { header: 'Username', key: 'username', width: 18 },
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Acc Type', key: 'accountType', width: 12 },
    { header: 'Site', key: 'site', width: 14 },
    { header: 'Total Credit', key: 'totalCredit', width: 16 },
    { header: 'Available Points', key: 'availablePoints', width: 16 },
    { header: 'FINAL POINTS', key: 'finalPoints', width: 16 },
    { header: 'Our Share', key: 'ourSharePct', width: 12 },
    ...partnerCols.map((c) => ({ header: `${c.name.toUpperCase()} %`, key: `${c.key}_pct`, width: 14 })),
    { header: 'Our Share Amount', key: 'ourShareAmount', width: 18 },
    ...partnerCols.map((c) => ({ header: c.header, key: c.key, width: 18 })),
    { header: 'REMARK', key: 'remark', width: 28 },
  ];
  sheet.columns = columns;
  styleOrangeHeader(sheet.getRow(1));

  const totals = {
    totalCredit: 0,
    availablePoints: 0,
    finalPoints: 0,
    ourShareAmount: 0,
    partners: new Map(partnerCols.map((c) => [c.key, 0])),
  };

  for (const r of records) {
    const splits = getRecordPartnerSplitsList(r);
    const pctMap = new Map();
    const amtMap = new Map();
    for (const sp of splits) {
      const k = `partner_${sp.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      pctMap.set(k, sp.pct);
      amtMap.set(k, sp.amt);
    }

    const rowObj = {
      startDate: formatDateValue(r.startDate, settings.dateFormat),
      username: r.username,
      type: r.type || 'All Games',
      accountType: r.accountType || 'User',
      site: r.site || '',
      totalCredit: Number(r.totalCredit || 0),
      availablePoints: Number(r.availablePoints || 0),
      finalPoints: Number(r.finalPoints || 0),
      ourSharePct: `${Number(r.ourSharePercentage ?? 100)}%`,
      ourShareAmount: Number(r.ourShareAmount || 0),
      remark: formatExportRemark(r),
    };

    totals.totalCredit += rowObj.totalCredit;
    totals.availablePoints += rowObj.availablePoints;
    totals.finalPoints += rowObj.finalPoints;
    totals.ourShareAmount += rowObj.ourShareAmount;

    for (const c of partnerCols) {
      const pct = pctMap.has(c.key) ? pctMap.get(c.key) : 0;
      const amt = amtMap.has(c.key) ? amtMap.get(c.key) : 0;
      rowObj[`${c.key}_pct`] = `${pct}%`;
      rowObj[c.key] = amt;
      totals.partners.set(c.key, Number((totals.partners.get(c.key) + amt).toFixed(2)));
    }

    const added = sheet.addRow(rowObj);
    added.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      const colKey = columns[colIdx - 1]?.key || '';
      const isCenter = ['startDate', 'type', 'accountType', 'site', 'ourSharePct'].includes(colKey) || colKey.endsWith('_pct');
      cell.alignment = { vertical: 'middle', horizontal: colKey === 'username' || colKey === 'remark' ? 'left' : isCenter ? 'center' : 'right' };
      if (typeof cell.value === 'number') {
        cell.numFmt = '#,##0.##';
      }
    });
  }

  if (records.length > 0) {
    const totalRowObj = {
      startDate: 'TOTAL',
      username: `${records.length} record(s)`,
      type: '',
      accountType: '',
      site: '',
      totalCredit: totals.totalCredit,
      availablePoints: totals.availablePoints,
      finalPoints: totals.finalPoints,
      ourSharePct: '',
      ourShareAmount: totals.ourShareAmount,
      remark: '',
    };
    for (const c of partnerCols) {
      totalRowObj[`${c.key}_pct`] = '';
      totalRowObj[c.key] = totals.partners.get(c.key) || 0;
    }
    const totalRow = sheet.addRow(totalRowObj);
    totalRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.font = { bold: true, size: 10 };
      cell.fill = TOTAL_ROW_FILL;
      cell.border = LEDGER_THIN_BORDER;
      const colKey = columns[colIdx - 1]?.key || '';
      cell.alignment = { vertical: 'middle', horizontal: colIdx <= 2 ? 'left' : 'right' };
      if (typeof cell.value === 'number') {
        cell.numFmt = '#,##0.##';
      }
      if (colKey === 'ourShareAmount') {
        cell.fill = PEACH_SUMMARY_FILL;
      }
    });
  }

  return sheet;
}

function formatOverallPlusMinusText(overallStatus, overallNetAmount, symbol = '₹') {
  const num = Number(overallNetAmount || 0);
  if (overallStatus === 'PLUS') {
    return `PLUS (+${symbol}${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })})`;
  }
  if (overallStatus === 'MINUS') {
    return `MINUS (-${symbol}${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })})`;
  }
  return `EVEN (${symbol}0)`;
}

async function exportClientLedger({ clientId, startDate = '', endDate = '', site = '' }) {
  const [settings, detail] = await Promise.all([
    getOrCreateSettings(),
    getClientById(clientId, { startDate, endDate, site }),
  ]);
  const { client, totals, partnerBreakdown, records, settlementHistory, clientHistory = [] } = detail;
  const symbol = settings.currencySymbol || '₹';

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Client',
    entityId: client._id,
    summary: `Exported client ledger Excel for "${client.clientName}" (${client.username})`,
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';

  // Sheet 1: Client Ledger (block-by-record layout with orange headers, FINAL LENA / DENA row & DATE/PARTICULARS/AMOUNT/BALANCE)
  const sheet = workbook.addWorksheet('Client Ledger');
  const partnerCols = buildExportPartnerColumns(records);

  const colWidths = [14, 18, 13, 12, 14, 16, 16, 16, 16, 18, 16, 4, ...partnerCols.map(() => 18)];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  const titleRow = sheet.addRow([
    `${client.clientName} (${client.username}) — CLIENT LEDGER`,
    '',
    '',
    '',
    `Status: ${String(client.status || 'active').toUpperCase()}`,
    '',
    `Default Site: ${client.defaultSite || '—'}`,
    '',
    'Net Lena / Dena:',
    formatLenaDenaText(totals.netDirection, totals.netAmount, symbol),
  ]);
  titleRow.height = 24;
  titleRow.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  sheet.mergeCells(titleRow.number, 1, titleRow.number, 4);

  const kpiRow = sheet.addRow([
    'Total CR:',
    Number(totals.totalCredit || 0),
    'Final Points:',
    Number(totals.totalFinalPoints || 0),
    'Settled:',
    Number(totals.totalSettledAmount || 0),
    'Pending Share:',
    Number(totals.remainingShareAmount ?? totals.totalOurShareAmount ?? 0),
    'Overall (Plus / Minus):',
    formatOverallPlusMinusText(totals.overallStatus, totals.overallNetAmount, symbol),
  ]);
  kpiRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10 };
    cell.fill = TOTAL_ROW_FILL;
    cell.border = LEDGER_THIN_BORDER;
    if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
  });
  const overallCell = kpiRow.getCell(10);
  if (totals.overallStatus === 'PLUS') {
    overallCell.fill = LENA_FILL;
    overallCell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
  } else if (totals.overallStatus === 'MINUS') {
    overallCell.fill = DENA_FILL;
    overallCell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
  }

  if (partnerBreakdown.length > 0) {
    const pLine = partnerBreakdown
      .map((pb) => `${pb.partnerName}: ${formatLenaDenaText(pb.netDirection, pb.netAmount, symbol)}`)
      .join('   |   ');
    const pbRow = sheet.addRow([`Partners: ${pLine}`]);
    pbRow.font = { italic: true, size: 10, color: { argb: 'FF334155' } };
    sheet.mergeCells(pbRow.number, 1, pbRow.number, 10);
  }

  sheet.addRow([]);

  const historyByRecord = new Map();
  for (const h of settlementHistory) {
    const recId = String(h.record?._id || h.record || '');
    if (!recId) continue;
    if (!historyByRecord.has(recId)) historyByRecord.set(recId, []);
    historyByRecord.get(recId).push(h);
  }

  for (const r of records) {
    const headerRow = sheet.addRow([
      'Start Date',
      'Username',
      'Type',
      'Acc Type',
      'Site',
      'Total Credit',
      'Available points',
      'FINAL POINTS',
      'Our Share',
      'Our Share Amount',
      'REMARK',
      '',
      ...partnerCols.map((c) => c.header),
    ]);
    headerRow.height = 22;
    headerRow.eachCell((cell, colIdx) => {
      if (colIdx === 12) return;
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = ORANGE_HEADER_FILL;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = LEDGER_THIN_BORDER;
    });

    const pMap = getPartnerSplitMap(r);
    const dataRow = sheet.addRow([
      formatDateValue(r.startDate, settings.dateFormat),
      r.username,
      r.type || 'All Games',
      r.accountType || 'User',
      r.site || '',
      Number(r.totalCredit || 0),
      Number(r.availablePoints || 0),
      Number(r.finalPoints || 0),
      `${Number(r.ourSharePercentage ?? 100)}%`,
      Number(r.ourShareAmount || 0),
      r.remark || r.settlementStatus || 'PENDING',
      '',
      ...partnerCols.map((c) => (pMap.has(c.key) ? pMap.get(c.key) : 0)),
    ]);
    dataRow.eachCell((cell, colIdx) => {
      if (colIdx === 12) return;
      cell.font = { bold: colIdx === 8 || colIdx === 10 || colIdx === 11, size: 10 };
      cell.border = LEDGER_THIN_BORDER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colIdx <= 5 || colIdx === 9 || colIdx === 11 ? 'center' : 'right',
      };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    });

    const peachRow = sheet.addRow([
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'FINAL LENA / DENA',
      Number(r.remainingShareAmount ?? r.ourShareAmount ?? 0),
      formatLenaDenaText(r.payTake?.direction, r.payTake?.amount, symbol),
    ]);
    for (let c = 1; c <= 11; c += 1) {
      const cell = peachRow.getCell(c);
      cell.fill = PEACH_SUMMARY_FILL;
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { bold: true, size: 10, color: { argb: 'FF7C2D12' } };
      if (c === 9) cell.alignment = { horizontal: 'center', vertical: 'middle' };
      if (c === 10) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0.##';
      }
      if (c === 11) cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    sheet.addRow([]);

    // Running Settlement Ledger Sub-table (DATE | PARTICULARS | AMOUNT | BALANCE)
    const ledgerHdr = sheet.addRow(['', '', '', '', 'DATE', 'PARTICULARS', 'AMOUNT', 'BALANCE']);
    for (let c = 5; c <= 8; c += 1) {
      const cell = ledgerHdr.getCell(c);
      cell.font = { bold: true, size: 9, color: { argb: 'FF7C2D12' } };
      cell.fill = SUBHEADER_FILL;
      cell.border = LEDGER_THIN_BORDER;
      cell.alignment = { horizontal: c >= 7 ? 'right' : 'left', vertical: 'middle' };
    }

    const expectedAbs = Math.abs(Number(r.ourShareAmount || 0));
    const isClientWin = r.payTake?.direction === 'PAY_TO_CLIENT' || (r.finalPoints > 0 && r.ourShareAmount > 0);
    const totalLabel = isClientWin
      ? `TOTAL DENA TO ${String(r.username || 'USER').toUpperCase()} (${r.ourSharePercentage ?? 100}%)`
      : `TOTAL LENA FROM ${String(r.username || 'USER').toUpperCase()} (${r.ourSharePercentage ?? 100}%)`;

    const openingRows = [
      [formatDateValue(r.startDate, settings.dateFormat), `${String(r.username || '').toUpperCase()} CREDIT GIVEN (CR)`, Number(r.totalCredit || 0), Number(r.totalCredit || 0)],
      ['', 'AVAIL BAL IN ID', Number(r.availablePoints || 0), Number(r.finalPoints || 0)],
      ['', totalLabel, '', expectedAbs],
    ];

    for (const oRowVals of openingRows) {
      const lr = sheet.addRow(['', '', '', '', ...oRowVals]);
      for (let c = 5; c <= 8; c += 1) {
        const cell = lr.getCell(c);
        cell.font = { bold: oRowVals[1].startsWith('TOTAL'), size: 9 };
        cell.border = LEDGER_THIN_BORDER;
        cell.alignment = { horizontal: c >= 7 ? 'right' : 'left', vertical: 'middle' };
        if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      }
    }

    const recSettlements = (historyByRecord.get(String(r._id)) || [])
      .slice()
      .sort((a, b) => new Date(a.settlementDate || a.createdAt) - new Date(b.settlementDate || b.createdAt));

    let runningBal = expectedAbs;
    for (const h of recSettlements) {
      const txAmt = Number(h.transactionAmount ?? h.paymentAmount ?? h.settledAmount ?? 0);
      if (txAmt <= 0 || h.newStatus === 'CANCELLED') continue;
      runningBal = Math.max(0, Number((runningBal - txAmt).toFixed(2)));
      const parts = [
        h.paymentFormat || 'MONEY',
        h.paymentMethod || '',
        h.handledByPartnerName ? `Handled by ${h.handledByPartnerName}` : '',
        h.notes || '',
      ]
        .filter(Boolean)
        .join(' • ');

      const sr = sheet.addRow([
        '',
        '',
        '',
        '',
        formatDateValue(h.settlementDate || h.createdAt, settings.dateFormat),
        `SETTLEMENT (${parts})`,
        -txAmt,
        runningBal,
      ]);
      for (let c = 5; c <= 8; c += 1) {
        const cell = sr.getCell(c);
        cell.font = { size: 9 };
        cell.border = LEDGER_THIN_BORDER;
        cell.alignment = { horizontal: c >= 7 ? 'right' : 'left', vertical: 'middle' };
        if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      }
    }

    const closingRow = sheet.addRow([
      '',
      '',
      '',
      '',
      '',
      runningBal === 0 ? 'CLOSING (ALL CLEAR)' : 'CLOSING PENDING',
      '',
      runningBal,
    ]);
    for (let c = 5; c <= 8; c += 1) {
      const cell = closingRow.getCell(c);
      cell.font = { bold: true, size: 9 };
      cell.fill = runningBal === 0 ? LENA_FILL : DENA_FILL;
      cell.border = LEDGER_THIN_BORDER;
      cell.alignment = { horizontal: c >= 7 ? 'right' : 'left', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    }

    sheet.addRow([]);
  }

  const partnerUpdates = clientHistory.filter(
    (ch) =>
      ch.action === 'PARTNERS_UPDATED' ||
      (ch.action === 'CREATED' && Array.isArray(ch.newPartners) && ch.newPartners.length > 0)
  );
  if (partnerUpdates.length > 0) {
    const chTitle = sheet.addRow(['PARTNER UPDATE HISTORY']);
    chTitle.font = { bold: true, size: 11, color: { argb: 'FFEA580C' } };
    const chHdr = sheet.addRow(['Date & Time', 'Change', 'Previous Partners', 'Updated Partners']);
    styleOrangeHeader(chHdr);
    for (const ch of partnerUpdates) {
      const prevTxt =
        Array.isArray(ch.previousPartners) && ch.previousPartners.length > 0
          ? ch.previousPartners.map((p) => `${p.partnerName} (${p.sharePercentage}%)`).join(', ')
          : '—';
      const newTxt =
        Array.isArray(ch.newPartners) && ch.newPartners.length > 0
          ? ch.newPartners.map((p) => `${p.partnerName} (${p.sharePercentage}%)`).join(', ')
          : 'None';
      const dt = ch.changedAt ? new Date(ch.changedAt) : null;
      const dtStr =
        dt && !Number.isNaN(dt.getTime())
          ? `${formatDateValue(dt, settings.dateFormat)} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
          : '';
      const row = sheet.addRow([
        dtStr,
        ch.action === 'CREATED' ? 'Initial Partners' : 'Partners Updated',
        prevTxt,
        newTxt,
      ]);
      row.eachCell((cell) => {
        cell.border = LEDGER_THIN_BORDER;
        cell.font = { size: 9 };
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      });
    }
    sheet.addRow([]);
  }

  appendMasterRecordsSheet(workbook, 'Summary Sheet', records, settings);

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${sanitizeFilenamePart(client.username || client.clientName, 'client')}-ledger-${Date.now()}.xlsx`,
  };
}

async function exportClientsReport({
  search = '',
  status = 'non_archived',
  overallStatus = '',
  startDate = '',
  endDate = '',
  site = '',
} = {}) {
  const [settings, clientListRes] = await Promise.all([
    getOrCreateSettings(),
    listClients({ search, status, overallStatus, startDate, endDate, site, page: 1, limit: 200 }),
  ]);
  const clients = clientListRes.items || [];
  const clientIds = clients.map((c) => c._id);
  const recordFilter = { isDeleted: false, client: { $in: clientIds } };
  if (site) recordFilter.site = site;
  if (startDate || endDate) {
    recordFilter.startDate = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      recordFilter.startDate.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      recordFilter.startDate.$lte = e;
    }
  }
  const allRecords = clientIds.length
    ? await Record.find(recordFilter).sort({ startDate: -1, _id: -1 }).lean()
    : [];

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Client',
    summary: `Exported clients ledger report (${clients.length} client(s))`,
  });

  const symbol = settings.currencySymbol || '₹';
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';

  const sheet = workbook.addWorksheet('Clients Ledger Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const cols = [
    { header: 'Client Name', key: 'clientName', width: 20 },
    { header: 'Username', key: 'username', width: 16 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Attached Partners', key: 'partners', width: 26 },
    { header: 'Default Site', key: 'defaultSite', width: 14 },
    { header: 'Share %', key: 'defaultShare', width: 10 },
    { header: 'Records', key: 'totalRecords', width: 10 },
    { header: 'Total CR', key: 'totalCredit', width: 16 },
    { header: 'Current Pts', key: 'totalAvailablePoints', width: 16 },
    { header: 'Client (P/L)', key: 'totalFinalPoints', width: 16 },
    { header: 'Share Amount', key: 'totalOurShareAmount', width: 16 },
    { header: 'Settled', key: 'totalSettledAmount', width: 16 },
    { header: 'Lena', key: 'toTakeFromClient', width: 16 },
    { header: 'Dena', key: 'toPayClient', width: 16 },
    { header: 'Net Lena / Dena', key: 'netLenaDena', width: 18 },
    { header: 'Overall Status', key: 'overallStatusLabel', width: 14 },
    { header: 'Overall Net (+/-)', key: 'overallNetAmount', width: 18 },
  ];
  sheet.columns = cols;
  styleOrangeHeader(sheet.getRow(1));

  const totals = {
    totalRecords: 0,
    totalCredit: 0,
    totalAvailablePoints: 0,
    totalFinalPoints: 0,
    totalOurShareAmount: 0,
    totalSettledAmount: 0,
    toTakeFromClient: 0,
    toPayClient: 0,
    overallNetAmount: 0,
  };

  for (const c of clients) {
    const st = c.stats || {};
    const partnerTxt = (c.attachedPartners || []).map((p) => `${p.partnerName} (${p.sharePercentage}%)`).join(', ') || '—';
    const rowData = {
      clientName: c.clientName,
      username: c.username,
      status: String(c.status || 'active').toUpperCase(),
      partners: partnerTxt,
      defaultSite: c.defaultSite || '—',
      defaultShare: `${c.defaultSharePercentage ?? 100}%`,
      totalRecords: Number(st.totalRecords || 0),
      totalCredit: Number(st.totalCredit || 0),
      totalAvailablePoints: Number(st.totalAvailablePoints || 0),
      totalFinalPoints: Number(st.totalFinalPoints || 0),
      totalOurShareAmount: Number(st.totalOurShareAmount || 0),
      totalSettledAmount: Number(st.totalSettledAmount || 0),
      toTakeFromClient: Number(st.toTakeFromClient || 0),
      toPayClient: Number(st.toPayClient || 0),
      netLenaDena: formatLenaDenaText(st.netDirection, st.netAmount, symbol),
      overallStatusLabel:
        st.overallStatus === 'PLUS' ? 'PLUS' : st.overallStatus === 'MINUS' ? 'MINUS' : 'EVEN',
      overallNetAmount: Number(st.overallNetAmount || 0),
    };

    Object.keys(totals).forEach((k) => {
      totals[k] += rowData[k];
    });

    const added = sheet.addRow(rowData);
    added.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      const key = cols[colIdx - 1]?.key;
      cell.alignment = {
        vertical: 'middle',
        horizontal: ['clientName', 'username', 'partners'].includes(key)
          ? 'left'
          : ['status', 'defaultSite', 'defaultShare', 'netLenaDena', 'overallStatusLabel'].includes(key)
          ? 'center'
          : 'right',
      };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (key === 'status' && c.status === 'inactive') {
        cell.fill = DENA_FILL;
        cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
      }
      if (key === 'netLenaDena') {
        if (st.netDirection === 'TAKE_FROM_CLIENT') {
          cell.fill = LENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
        } else if (st.netDirection === 'PAY_TO_CLIENT') {
          cell.fill = DENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
        }
      }
      if (key === 'overallStatusLabel' || key === 'overallNetAmount') {
        if (st.overallStatus === 'PLUS') {
          cell.fill = LENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
        } else if (st.overallStatus === 'MINUS') {
          cell.fill = DENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
        }
      }
    });
  }

  const totalRow = sheet.addRow({
    clientName: 'TOTAL',
    username: `${clients.length} client(s)`,
    status: '',
    partners: '',
    defaultSite: '',
    defaultShare: '',
    ...totals,
    netLenaDena: '',
    overallStatusLabel:
      Math.abs(totals.overallNetAmount) < 0.01
        ? 'EVEN'
        : totals.overallNetAmount > 0
        ? 'PLUS'
        : 'MINUS',
  });
  totalRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true, size: 10 };
    cell.fill = TOTAL_ROW_FILL;
    cell.border = LEDGER_THIN_BORDER;
    if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
  });

  if (allRecords.length > 0) {
    appendMasterRecordsSheet(workbook, 'All Records Master', allRecords, settings);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `clients-ledger-report-${Date.now()}.xlsx`,
  };
}

async function exportPartnerLedger({ partnerId, startDate = '', endDate = '', site = '' }) {
  const setFilter = { 'partnerPayouts.partner': partnerId };
  if (startDate || endDate) {
    setFilter.settlementDate = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      setFilter.settlementDate.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      setFilter.settlementDate.$lte = e;
    }
  }
  const [settings, detail, rawPartnerSettlements] = await Promise.all([
    getOrCreateSettings(),
    getPartnerById(partnerId, { startDate, endDate, site }),
    Settlement.find(setFilter)
      .populate('record', 'site startDate')
      .sort({ settlementDate: 1, createdAt: 1 })
      .lean(),
  ]);
  const partnerSettlements = site
    ? rawPartnerSettlements.filter((s) => s.record?.site === site)
    : rawPartnerSettlements;

  const { partner, clientBreakdown, interPartnerBalances, transfers, records, totals } = detail;
  const symbol = settings.currencySymbol || '₹';
  const pidStr = String(partner._id);

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Partner',
    entityId: partner._id,
    summary: `Exported partner ledger Excel for "${partner.partnerName}" (${partner.username})`,
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';

  // Sheet 1: Partner Ledger
  const sheet = workbook.addWorksheet('Partner Ledger');
  const colWidths = [16, 18, 13, 14, 14, 16, 16, 16, 12, 14, 18, 18, 16, 18, 22];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  const titleRow = sheet.addRow([
    `${partner.partnerName} (${partner.username}) — PARTNER LEDGER`,
    '',
    '',
    '',
    partner.phone ? `Phone: ${partner.phone}` : '',
    '',
    `Clients: ${clientBreakdown.length}`,
    '',
    'Net Lena / Dena:',
    formatLenaDenaText(totals.netDirection, totals.netAmount, symbol),
  ]);
  titleRow.height = 24;
  titleRow.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  sheet.mergeCells(titleRow.number, 1, titleRow.number, 4);

  const summaryStrip = sheet.addRow([
    'Lena From Clients:',
    Number(totals.toTakeFromClient || 0),
    'Dena To Clients:',
    Number(totals.toPayClient || 0),
    'Settled Lena:',
    Number(totals.gotFromClientsAmount || 0),
    'Settled Dena:',
    Number(totals.paidToClientsAmount || 0),
    'Total Settled:',
    Number(totals.settledPartnerAmount || 0),
  ]);
  summaryStrip.eachCell((cell) => {
    cell.font = { bold: true, size: 10 };
    cell.fill = TOTAL_ROW_FILL;
    cell.border = LEDGER_THIN_BORDER;
    if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
  });

  sheet.addRow([]);

  // Client-by-Client Breakdown
  const cbTitle = sheet.addRow(['CLIENT-BY-CLIENT BREAKDOWN']);
  cbTitle.font = { bold: true, size: 11, color: { argb: 'FFEA580C' } };
  const cbHeader = sheet.addRow([
    'Client Name',
    'Username',
    'Share %',
    'Settled Lena',
    'Settled Dena',
    'Pending Lena',
    'Pending Dena',
    'Net Left (Lena / Dena)',
  ]);
  styleOrangeHeader(cbHeader);

  for (const cb of clientBreakdown) {
    const r = sheet.addRow([
      cb.clientName,
      cb.username,
      `${cb.configuredSharePercentage}%`,
      Number(cb.gotAmount || 0),
      Number(cb.paidAmount || 0),
      Number(cb.toTakeFromClient || 0),
      Number(cb.toPayClient || 0),
      formatLenaDenaText(cb.netDirection, cb.netAmount, symbol),
    ]);
    r.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      cell.alignment = { horizontal: colIdx <= 2 ? 'left' : colIdx === 3 || colIdx === 8 ? 'center' : 'right', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (colIdx === 8) {
        if (cb.netDirection === 'TAKE_FROM_CLIENT') {
          cell.fill = LENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
        } else if (cb.netDirection === 'PAY_TO_CLIENT') {
          cell.fill = DENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
        }
      }
    });
  }

  sheet.addRow([]);

  // Inter-Partner Balances & Transfers
  if (interPartnerBalances.length > 0 || transfers.length > 0) {
    const ipTitle = sheet.addRow(['INTER-PARTNER LENA / DENA']);
    ipTitle.font = { bold: true, size: 11, color: { argb: 'FFEA580C' } };
    if (interPartnerBalances.length > 0) {
      const ipHeader = sheet.addRow([
        'Co-Partner',
        'Shared Records',
        'Dena (To Them)',
        'Lena (From Them)',
        'Net Between Partners',
      ]);
      styleOrangeHeader(ipHeader);
      for (const ip of interPartnerBalances) {
        const netTxt =
          ip.netDirection === 'PAY_TO_PARTNER'
            ? `Dena ${ip.partnerName} ${symbol}${Number(ip.netAmount || 0).toLocaleString('en-IN')}`
            : ip.netDirection === 'RECEIVE_FROM_PARTNER'
            ? `Lena ${symbol}${Number(ip.netAmount || 0).toLocaleString('en-IN')} from ${ip.partnerName}`
            : 'Balanced';
        const r = sheet.addRow([
          ip.partnerName,
          Number(ip.sharedRecords || 0),
          Number(ip.toPayPartner || 0),
          Number(ip.toReceiveFromPartner || 0),
          netTxt,
        ]);
        r.eachCell((cell, colIdx) => {
          cell.border = LEDGER_THIN_BORDER;
          cell.font = { size: 10, bold: colIdx === 5 };
          cell.alignment = { horizontal: colIdx === 1 ? 'left' : colIdx === 5 ? 'center' : 'right', vertical: 'middle' };
          if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
        });
      }
      sheet.addRow([]);
    }
  }

  // Record-Wise Partner Ledger (Images 3 & 4 style)
  const recTitle = sheet.addRow(['RECORD-BY-RECORD PARTNER LEDGER']);
  recTitle.font = { bold: true, size: 11, color: { argb: 'FFEA580C' } };
  const recHeader = sheet.addRow([
    'Start Date',
    'Username',
    'Type',
    'Acc Type',
    'Site',
    'Total Credit',
    'Available Points',
    'FINAL POINTS',
    'Our Share',
    `${partner.partnerName} %`,
    'Our Share Amount',
    `${partner.partnerName} Amount`,
    'Partner Settled',
    'Partner Lena / Dena',
    'REMARK',
  ]);
  styleOrangeHeader(recHeader);

  let sumCR = 0;
  let sumAvail = 0;
  let sumFP = 0;
  let sumOur = 0;
  let sumPartnerAmt = 0;
  let sumPartnerSettled = 0;

  for (const r of records) {
    const cr = Number(r.totalCredit || 0);
    const av = Number(r.availablePoints || 0);
    const fp = Number(r.finalPoints || 0);
    const ourAmt = Number(r.ourShareAmount || 0);
    const pAmt = Number(r.thisPartnerShareAmount || 0);
    const pSet = Number(r.thisPartnerSettledAmount || 0);

    sumCR += cr;
    sumAvail += av;
    sumFP += fp;
    sumOur += ourAmt;
    sumPartnerAmt += pAmt;
    sumPartnerSettled += pSet;

    const row = sheet.addRow([
      formatDateValue(r.startDate, settings.dateFormat),
      r.username,
      r.type || 'All Games',
      r.accountType || 'User',
      r.site || '',
      cr,
      av,
      fp,
      `${Number(r.ourSharePercentage ?? 100)}%`,
      `${Number(r.thisPartnerSharePercentage || 0)}%`,
      ourAmt,
      pAmt,
      pSet,
      formatLenaDenaText(r.thisPartnerPayTake?.direction, r.thisPartnerPayTake?.amount, symbol),
      formatExportRemark(r),
    ]);
    row.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      cell.alignment = {
        vertical: 'middle',
        horizontal: [1, 3, 4, 5, 9, 10, 14].includes(colIdx) ? 'center' : colIdx === 2 || colIdx === 15 ? 'left' : 'right',
      };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (colIdx === 14) {
        if (r.thisPartnerPayTake?.direction === 'TAKE_FROM_CLIENT') {
          cell.fill = LENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
        } else if (r.thisPartnerPayTake?.direction === 'PAY_TO_CLIENT') {
          cell.fill = DENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
        }
      }
    });
  }

  if (records.length > 0) {
    const recTot = sheet.addRow([
      'TOTAL',
      `${records.length} record(s)`,
      '',
      '',
      '',
      sumCR,
      sumAvail,
      sumFP,
      '',
      '',
      sumOur,
      sumPartnerAmt,
      sumPartnerSettled,
      formatLenaDenaText(totals.netDirection, totals.netAmount, symbol),
      '',
    ]);
    recTot.eachCell((cell, colIdx) => {
      cell.font = { bold: true, size: 10 };
      cell.fill = colIdx === 12 ? PEACH_SUMMARY_FILL : TOTAL_ROW_FILL;
      cell.border = LEDGER_THIN_BORDER;
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    });
  }

  // Sheet 2: Partner Settlement Ledger (DATE | CLIENT | PARTICULARS | AMOUNT | BALANCE)
  const sSheet = workbook.addWorksheet('Settlement Ledger', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sSheet.columns = [
    { header: 'DATE', key: 'date', width: 14 },
    { header: 'CLIENT', key: 'client', width: 18 },
    { header: 'SITE', key: 'site', width: 14 },
    { header: 'PARTICULARS', key: 'particulars', width: 38 },
    { header: 'LENA / DENA', key: 'direction', width: 16 },
    { header: 'METHOD', key: 'method', width: 18 },
    { header: 'AMOUNT', key: 'amount', width: 16 },
    { header: 'RUNNING NET', key: 'balance', width: 18 },
  ];
  styleOrangeHeader(sSheet.getRow(1));

  let runningNet = 0;
  for (const s of partnerSettlements) {
    const pp = (s.partnerPayouts || []).find((x) => String(x.partner || '') === pidStr);
    if (!pp) continue;
    const amt = Number(pp.amount || 0);
    if (amt <= 0) continue;
    const isDena = pp.role === 'PARTNER_PAYS';
    const signed = isDena ? -amt : amt;
    runningNet = Number((runningNet + signed).toFixed(2));
    const row = sSheet.addRow({
      date: formatDateValue(s.settlementDate || s.createdAt, settings.dateFormat),
      client: s.username || '—',
      site: s.record?.site || '—',
      particulars: s.notes || (isDena ? `Dena to ${s.username}` : `Lena from ${s.username}`),
      direction: isDena ? 'DENA' : 'LENA',
      method: [s.paymentFormat, s.paymentMethod].filter(Boolean).join(' • ') || '—',
      amount: signed,
      balance: runningNet,
    });
    row.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      cell.alignment = { horizontal: colIdx >= 7 ? 'right' : colIdx === 5 ? 'center' : 'left', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (colIdx === 5) {
        cell.fill = isDena ? DENA_FILL : LENA_FILL;
        cell.font = { bold: true, size: 10, color: { argb: isDena ? 'FF991B1B' : 'FF166534' } };
      }
    });
  }

  for (const t of transfers) {
    const isFrom = String(t.fromPartner) === pidStr;
    const amt = Number(t.amount || 0);
    const signed = isFrom ? -amt : amt;
    runningNet = Number((runningNet + signed).toFixed(2));
    const row = sSheet.addRow({
      date: formatDateValue(t.transferDate, settings.dateFormat),
      client: isFrom ? t.toPartnerName : t.fromPartnerName,
      site: 'Partner Transfer',
      particulars: t.notes || (isFrom ? `Dena to ${t.toPartnerName}` : `Lena from ${t.fromPartnerName}`),
      direction: isFrom ? 'DENA (Partner)' : 'LENA (Partner)',
      method: [t.paymentFormat, t.paymentMethod].filter(Boolean).join(' • ') || '—',
      amount: signed,
      balance: runningNet,
    });
    row.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      cell.alignment = { horizontal: colIdx >= 7 ? 'right' : colIdx === 5 ? 'center' : 'left', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${sanitizeFilenamePart(partner.partnerName || partner.username, 'partner')}-ledger-${Date.now()}.xlsx`,
  };
}

async function exportPartnersReport({ search = '', status = 'active', startDate = '', endDate = '', site = '' } = {}) {
  const [settings, partnerListRes] = await Promise.all([
    getOrCreateSettings(),
    listPartners({ search, status, startDate, endDate, site, page: 1, limit: 200 }),
  ]);
  const partners = partnerListRes.items || [];
  const partnerIds = partners.map((p) => p._id);
  const recordFilter = {
    isDeleted: false,
    $or: [{ partner: { $in: partnerIds } }, { 'partnerSplits.partner': { $in: partnerIds } }],
  };
  if (site) recordFilter.site = site;
  if (startDate || endDate) {
    recordFilter.startDate = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      recordFilter.startDate.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      recordFilter.startDate.$lte = e;
    }
  }
  const allRecords = partnerIds.length
    ? await Record.find(recordFilter).sort({ startDate: -1, _id: -1 }).lean()
    : [];

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'Partner',
    summary: `Exported partners ledger report (${partners.length} partner(s))`,
  });

  const symbol = settings.currencySymbol || '₹';
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';

  const sheet = workbook.addWorksheet('Partners Ledger Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const cols = [
    { header: 'Partner Name', key: 'partnerName', width: 22 },
    { header: 'Code', key: 'username', width: 16 },
    { header: 'Phone', key: 'phone', width: 14 },
    { header: 'Clients', key: 'totalClients', width: 10 },
    { header: 'Records', key: 'totalRecords', width: 10 },
    { header: 'Lena (Clients)', key: 'toTakeFromClient', width: 16 },
    { header: 'Dena (Clients)', key: 'toPayClient', width: 16 },
    { header: 'Total Settled', key: 'settledPartnerAmount', width: 16 },
    { header: 'Client Net Lena / Dena', key: 'clientNet', width: 20 },
    { header: 'Inter-Partner Net', key: 'interPartnerNet', width: 24 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  sheet.columns = cols;
  styleOrangeHeader(sheet.getRow(1));

  const totals = {
    totalClients: 0,
    totalRecords: 0,
    toTakeFromClient: 0,
    toPayClient: 0,
    settledPartnerAmount: 0,
  };

  for (const p of partners) {
    const st = p.stats || {};
    const interTxt =
      Array.isArray(st.interPartnerBalances) && st.interPartnerBalances.length > 0
        ? st.interPartnerBalances
            .map((ip) =>
              ip.netDirection === 'PAY_TO_PARTNER'
                ? `Dena ${ip.partnerName} ${symbol}${Number(ip.netAmount || 0).toLocaleString('en-IN')}`
                : `Lena ${symbol}${Number(ip.netAmount || 0).toLocaleString('en-IN')} from ${ip.partnerName}`
            )
            .join('; ')
        : st.interPartnerNetAmount > 0
        ? formatLenaDenaText(st.interPartnerNetDirection, st.interPartnerNetAmount, symbol)
        : '—';

    const rowData = {
      partnerName: p.partnerName,
      username: p.username,
      phone: p.phone || '—',
      totalClients: Number(st.totalClients || 0),
      totalRecords: Number(st.totalRecords || 0),
      toTakeFromClient: Number(st.toTakeFromClient || 0),
      toPayClient: Number(st.toPayClient || 0),
      settledPartnerAmount: Number(st.settledPartnerAmount || 0),
      clientNet: formatLenaDenaText(st.netDirection, st.netAmount, symbol),
      interPartnerNet: interTxt,
      status: String(p.status || 'active').toUpperCase(),
    };

    Object.keys(totals).forEach((k) => {
      totals[k] += rowData[k];
    });

    const added = sheet.addRow(rowData);
    added.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      const key = cols[colIdx - 1]?.key;
      cell.alignment = {
        vertical: 'middle',
        horizontal: ['partnerName', 'username', 'interPartnerNet'].includes(key)
          ? 'left'
          : ['phone', 'clientNet', 'status'].includes(key)
          ? 'center'
          : 'right',
      };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (key === 'clientNet') {
        if (st.netDirection === 'TAKE_FROM_CLIENT') {
          cell.fill = LENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
        } else if (st.netDirection === 'PAY_TO_CLIENT') {
          cell.fill = DENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
        }
      }
    });
  }

  const totalRow = sheet.addRow({
    partnerName: 'TOTAL',
    username: `${partners.length} partner(s)`,
    phone: '',
    ...totals,
    clientNet: '',
    interPartnerNet: '',
    status: '',
  });
  totalRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true, size: 10 };
    cell.fill = TOTAL_ROW_FILL;
    cell.border = LEDGER_THIN_BORDER;
    if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
  });

  if (allRecords.length > 0) {
    appendMasterRecordsSheet(workbook, 'All Partner Records', allRecords, settings);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `partners-ledger-report-${Date.now()}.xlsx`,
  };
}

async function exportWeeklyReportExcel({ weekKey, site = '' }) {
  const [settings, report] = await Promise.all([
    getOrCreateSettings(),
    getWeeklyReportByKey(weekKey, { site }),
  ]);
  const symbol = settings.currencySymbol || '₹';
  const sum = report.summary || {};

  await logActivity({
    action: 'DATA_EXPORTED',
    entityType: 'WeeklyReport',
    entityId: report._id,
    summary: `Exported Monday-to-Monday weekly report Excel (${report.label})`,
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.companyName || 'LedgerPro';

  // Sheet 1: Week Summary
  const sSheet = workbook.addWorksheet('Week Summary');
  sSheet.columns = [
    { header: 'Metric', key: 'metric', width: 32 },
    { header: 'Value', key: 'value', width: 28 },
  ];
  const title = sSheet.addRow([`WEEKLY REPORT — ${report.label}`, '']);
  title.height = 24;
  title.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  sSheet.mergeCells(title.number, 1, title.number, 2);

  sSheet.addRow(['Stored / Generated At', formatDateValue(report.generatedAt, settings.dateFormat)]);
  sSheet.addRow([]);

  const hdr = sSheet.addRow(['Summary Metric', 'Amount / Count']);
  styleOrangeHeader(hdr);

  const metrics = [
    ['Active Clients in Week', Number(sum.totalClients || 0)],
    ['Partners in Week', Number(sum.totalPartners || 0)],
    ['Total Records', Number(sum.totalRecords || 0)],
    ['Total Credit Given (CR)', Number(sum.totalCredit || 0)],
    ['Current Points (Pts)', Number(sum.totalAvailablePoints || 0)],
    ['Client Net P/L (Final Points)', Number(sum.totalFinalPoints || 0)],
    ['Our Share Total', Number(sum.totalOurShareAmount || 0)],
    ['Total Settled in Week', Number(sum.totalSettledAmount || 0)],
    ['Settlement Transactions', Number(sum.settlementCount || 0)],
    ['Pending Clients Lena', Number(sum.totalLenaPending || 0)],
    ['Pending Clients Dena', Number(sum.totalDenaPending || 0)],
    ['Partners Settled Lena (Earned)', Number(sum.totalPartnerEarned || 0)],
    ['Partners Settled Dena (Paid)', Number(sum.totalPartnerPaid || 0)],
    ['Partners Net Earned', Number(sum.totalPartnerNetEarned || 0)],
  ];
  for (const [mLabel, mVal] of metrics) {
    const r = sSheet.addRow([mLabel, mVal]);
    r.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { bold: mLabel.includes('Net'), size: 10 };
      cell.alignment = { horizontal: colIdx === 1 ? 'left' : 'right', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    });
  }

  if (Array.isArray(report.paymentMethodBreakdown) && report.paymentMethodBreakdown.length > 0) {
    sSheet.addRow([]);
    const pmTitle = sSheet.addRow(['PAYMENT METHODS BREAKDOWN']);
    pmTitle.font = { bold: true, size: 11, color: { argb: 'FFEA580C' } };
    const pmHdr = sSheet.addRow(['Format / Method', 'Transactions', 'Total Amount']);
    styleOrangeHeader(pmHdr);
    for (const pm of report.paymentMethodBreakdown) {
      const r = sSheet.addRow([`${pm.paymentMethod} (${pm.paymentFormat})`, Number(pm.count || 0), Number(pm.totalAmount || 0)]);
      r.eachCell((cell, colIdx) => {
        cell.border = LEDGER_THIN_BORDER;
        cell.font = { size: 10 };
        cell.alignment = { horizontal: colIdx === 1 ? 'left' : 'right', vertical: 'middle' };
        if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      });
    }
  }

  // Sheet 2: Client Breakdown
  const cSheet = workbook.addWorksheet('Client Breakdown', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  cSheet.columns = [
    { header: 'Client Name', key: 'clientName', width: 20 },
    { header: 'Username', key: 'username', width: 16 },
    { header: 'Status', key: 'clientStatus', width: 12 },
    { header: 'Site', key: 'site', width: 14 },
    { header: 'Partners', key: 'partnersText', width: 24 },
    { header: 'Records', key: 'recordCount', width: 10 },
    { header: 'Total CR', key: 'totalCredit', width: 16 },
    { header: 'Current Pts', key: 'availablePoints', width: 16 },
    { header: 'Client (P/L)', key: 'finalPoints', width: 16 },
    { header: 'Our Share', key: 'ourShareAmount', width: 16 },
    { header: 'Settled', key: 'settledAmount', width: 16 },
    { header: 'Pending Lena', key: 'pendingLena', width: 16 },
    { header: 'Pending Dena', key: 'pendingDena', width: 16 },
    { header: 'Net Lena / Dena', key: 'netText', width: 18 },
  ];
  styleOrangeHeader(cSheet.getRow(1));

  for (const c of report.clientBreakdown || []) {
    const row = cSheet.addRow({
      ...c,
      clientStatus: String(c.clientStatus || 'active').toUpperCase(),
      netText: formatLenaDenaText(c.netDirection, c.netAmount, symbol),
    });
    row.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      cell.alignment = {
        horizontal: [1, 2, 5].includes(colIdx) ? 'left' : [3, 4, 14].includes(colIdx) ? 'center' : 'right',
        vertical: 'middle',
      };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (colIdx === 14) {
        if (c.netDirection === 'TAKE_FROM_CLIENT') {
          cell.fill = LENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
        } else if (c.netDirection === 'PAY_TO_CLIENT') {
          cell.fill = DENA_FILL;
          cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
        }
      }
    });
  }

  // Sheet 3: Partner Earnings
  const pSheet = workbook.addWorksheet('Partner Earnings', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  pSheet.columns = [
    { header: 'Partner Name', key: 'partnerName', width: 22 },
    { header: 'Code', key: 'username', width: 16 },
    { header: 'Clients', key: 'clientCount', width: 10 },
    { header: 'Records', key: 'recordCount', width: 10 },
    { header: 'Settled Lena (Earned)', key: 'earnedFromClients', width: 20 },
    { header: 'Settled Dena (Paid)', key: 'paidToClients', width: 20 },
    { header: 'Net Earned', key: 'netEarned', width: 18 },
    { header: 'Pending Lena', key: 'pendingLena', width: 16 },
    { header: 'Pending Dena', key: 'pendingDena', width: 16 },
    { header: 'Inter-Partner Net', key: 'interPartnerNet', width: 18 },
  ];
  styleOrangeHeader(pSheet.getRow(1));

  for (const p of report.partnerBreakdown || []) {
    const row = pSheet.addRow(p);
    row.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { bold: colIdx === 7, size: 10 };
      cell.alignment = { horizontal: colIdx <= 2 ? 'left' : 'right', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
      if (colIdx === 7) {
        cell.fill = p.netEarned >= 0 ? LENA_FILL : DENA_FILL;
        cell.font = { bold: true, size: 10, color: { argb: p.netEarned >= 0 ? 'FF166534' : 'FF991B1B' } };
      }
    });
  }

  // Sheet 4: Settlements
  const stSheet = workbook.addWorksheet('Settlements', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  stSheet.columns = [
    { header: 'DATE', key: 'date', width: 14 },
    { header: 'USERNAME', key: 'username', width: 18 },
    { header: 'LENA / DENA', key: 'dirText', width: 18 },
    { header: 'FORMAT', key: 'paymentFormat', width: 12 },
    { header: 'METHOD', key: 'paymentMethod', width: 18 },
    { header: 'AMOUNT', key: 'amount', width: 16 },
    { header: 'NOTES', key: 'notes', width: 32 },
  ];
  styleOrangeHeader(stSheet.getRow(1));

  for (const s of report.settlements || []) {
    const dirText =
      s.direction === 'PAY_TO_CLIENT'
        ? 'DENA TO CLIENT'
        : s.direction === 'TAKE_FROM_CLIENT'
        ? 'LENA FROM CLIENT'
        : 'SETTLED';
    const row = stSheet.addRow({
      date: formatDateValue(s.settlementDate, settings.dateFormat),
      username: s.username,
      dirText,
      paymentFormat: s.paymentFormat || 'MONEY',
      paymentMethod: s.paymentMethod || '—',
      amount: Number(s.amount || 0),
      notes: s.notes || '',
    });
    row.eachCell((cell, colIdx) => {
      cell.border = LEDGER_THIN_BORDER;
      cell.font = { size: 10 };
      cell.alignment = { horizontal: colIdx === 6 ? 'right' : [1, 3, 4].includes(colIdx) ? 'center' : 'left', vertical: 'middle' };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `weekly-report-${sanitizeFilenamePart(report.weekKey, 'week')}.xlsx`,
  };
}

module.exports = {
  exportRecords,
  exportReport,
  exportClientLedger,
  exportClientsReport,
  exportPartnerLedger,
  exportPartnersReport,
  exportWeeklyReportExcel,
};
