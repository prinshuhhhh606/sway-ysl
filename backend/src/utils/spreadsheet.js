let cachedExcelJs = null;

// @desc    Lazily import ExcelJS library on demand so server cold start stays fast
// @layer   Spreadsheet Helper
// @access  Internal
// Ye helper ExcelJS dependency ko lazy-load aur memoize karta hai taaki cold startup slow na ho.
async function getExcelJs() {
  if (!cachedExcelJs) {
    const mod = await import('exceljs');
    cachedExcelJs = mod.default || mod;
  }
  return cachedExcelJs;
}

// @desc    Parse RFC-4180 CSV text (supporting quoted commas/newlines and UTF-8 BOM) into header/row objects
// @layer   Spreadsheet Helper
// @access  Internal
// Ye helper CSV string ko headers aur row key-value objects mein parse karta hai.
function parseCsvText(csvText = '') {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rows = [];
  let current = '';
  let inQuotes = false;
  let row = [];

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (ch === '"' && inQuotes && next === '"') {
      current += '"';
      i += 1;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      row.push(current.trim());
      current = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(current.trim());
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
  }

  if (rows.length < 2) {
    return { headers: rows[0] || [], rows: [] };
  }

  const headers = rows[0].map((h) => h.trim());
  const objects = rows.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((header, idx) => {
      obj[header] = vals[idx] !== undefined ? vals[idx] : '';
    });
    return obj;
  });

  return { headers, rows: objects };
}

// @desc    Parse uploaded .csv or .xlsx Buffer into uniform array of row objects
// @layer   Spreadsheet Utility
// @access  Internal
// Ye function spreadsheet module ke 'parseUploadedSpreadsheet' operation se related hai — uploaded bulk CSV/XLSX buffer ko normalized JSON rows mein convert karta hai.
export async function parseUploadedSpreadsheet(buffer, filename = 'import.csv') {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    const ExcelJS = await getExcelJs();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet || worksheet.rowCount < 2) {
      return { headers: [], rows: [] };
    }

    const headerRow = worksheet.getRow(1);
    const headers = [];
    headerRow.eachCell({ includeEmpty: false }, (cell, colNum) => {
      headers[colNum] = String(cell.value ?? '').trim();
    });

    const rows = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const item = {};
      let hasData = false;
      row.eachCell({ includeEmpty: false }, (cell, colNum) => {
        const key = headers[colNum];
        if (!key) return;
        const val =
          cell.value && typeof cell.value === 'object' && 'text' in cell.value
            ? cell.value.text
            : cell.value;
        item[key] = val !== undefined && val !== null ? String(val).trim() : '';
        if (item[key] !== '') hasData = true;
      });
      if (hasData) rows.push(item);
    });

    return { headers: headers.filter(Boolean), rows };
  }

  return parseCsvText(buffer.toString('utf8'));
}

// @desc    Safely quote CSV cell values containing commas, quotes, or newlines
// @layer   Spreadsheet Helper
// @access  Internal
// Ye helper CSV export cells ke special characters escape karta hai.
function escapeCsvValue(val) {
  const str = val === undefined || val === null ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// @desc    Generate styled Excel (.xlsx) or UTF-8 BOM CSV (.csv) export Buffer from column definitions & rows
// @layer   Spreadsheet Utility
// @access  Internal
// Ye function spreadsheet module ke 'buildExportSpreadsheet' operation se related hai — listings, analytics ya leads data ko styled XLSX ya CSV buffer mein export karta hai.
export async function buildExportSpreadsheet({
  sheetName = 'Report',
  columns = [],
  rows = [],
  format = 'csv',
}) {
  if (format === 'xlsx') {
    const ExcelJS = await getExcelJs();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SWAYYSL Seller Studio';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
    sheet.columns = columns.map((col) => ({
      header: col.header,
      key: col.key,
      width: col.width || 22,
    }));
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEA580C' },
    };

    for (const r of rows) {
      sheet.addRow(r);
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    };
  }

  const headerLine = columns.map((c) => escapeCsvValue(c.header)).join(',');
  const dataLines = rows.map((r) =>
    columns.map((c) => escapeCsvValue(r[c.key])).join(',')
  );
  const csvString = `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
  return {
    buffer: Buffer.from(csvString, 'utf8'),
    contentType: 'text/csv; charset=utf-8',
    extension: 'csv',
  };
}
