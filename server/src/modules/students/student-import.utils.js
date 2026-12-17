import path from 'path';
import * as XLSX from 'xlsx';
import { ApiError } from '../../utils/ApiError.js';

export const ALLOWED_IMPORT_EXTENSIONS = ['.xls', '.xlsx', '.ods', '.csv'];
export const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_COLUMNS = 200;
export const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const MANDATORY_IMPORT_FIELDS = [
  { key: 'name', label: 'Student Name' },
  { key: 'guardianName', label: 'Guardian Name' },
  { key: 'phone', label: 'Phone Number' },
  { key: 'gender', label: 'Gender' },
  { key: 'classId', label: 'Class' },
  { key: 'mediumId', label: 'Medium' },
];

export const OPTIONAL_IMPORT_FIELDS = [
  { key: 'sectionId', label: 'Section' },
  { key: 'rollNumber', label: 'Roll Number' },
  { key: 'streamId', label: 'Stream' },
  { key: 'admissionDate', label: 'Admission Date' },
  { key: 'address', label: 'Address' },
  { key: 'caste', label: 'Caste' },
];

export const ALL_IMPORT_FIELDS = [...MANDATORY_IMPORT_FIELDS, ...OPTIONAL_IMPORT_FIELDS];

const FIELD_HEADER_SYNONYMS = {
  name: ['studentname', 'name', 'fullname', 'studentfullname', 'pupilname', 'candidatename', 'student'],
  guardianName: [
    'guardianname',
    'guardian',
    'fathername',
    'fathersname',
    'mothername',
    'mothersname',
    'parentname',
    'parentsname',
    'fatherguardianname',
    'careof',
  ],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'mobileno', 'phoneno', 'contact', 'contactno', 'contactnumber', 'whatsapp', 'whatsappno'],
  gender: ['gender', 'sex'],
  classId: ['class', 'classname', 'grade', 'std', 'standard', 'classstd'],
  mediumId: ['medium', 'mediumname', 'instructionmedium', 'language', 'lang'],
  sectionId: ['section', 'sectionname', 'sec', 'division', 'div'],
  rollNumber: ['rollnumber', 'rollno', 'roll', 'rno'],
  streamId: ['stream', 'streamname', 'branch', 'faculty', 'group', 'subjectgroup'],
  admissionDate: ['admissiondate', 'admdate', 'dateofadmission', 'doa', 'joiningdate', 'enrolleddate'],
  address: ['address', 'residentialaddress', 'fulladdress', 'homeaddress', 'location', 'city'],
  caste: ['caste', 'category', 'socialcategory', 'castecategory'],
};

const ROMAN_TO_ARABIC = {
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10',
  xi: '11',
  xii: '12',
};

const ARABIC_TO_ROMAN = Object.fromEntries(Object.entries(ROMAN_TO_ARABIC).map(([r, a]) => [a, r]));

const COMMON_MEDIUM_ALIASES = {
  eng: 'english',
  en: 'english',
  hin: 'hindi',
  hi: 'hindi',
  guj: 'gujarati',
  mar: 'marathi',
  ben: 'bengali',
  tam: 'tamil',
  tel: 'telugu',
  kan: 'kannada',
  mal: 'malayalam',
  pun: 'punjabi',
  urd: 'urdu',
  asm: 'assamese',
  odia: 'oriya',
};

const COMMON_STREAM_ALIASES = {
  sci: 'science',
  sc: 'science',
  com: 'commerce',
  comm: 'commerce',
  art: 'arts',
  hum: 'humanities',
};

/**
 * Strips null bytes, unsafe ASCII control characters, and Unicode bidi overrides.
 */
export const sanitizeTextCell = (val) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
};

/**
 * Sanitizes an uploaded filename by removing directory paths, control characters, and capping length.
 */
export const sanitizeFileName = (name) => {
  const base = path.basename(String(name || 'upload'));
  const cleaned = sanitizeTextCell(base).replace(/[<>:"/\\|?*]/g, '_');
  return (cleaned || 'upload').slice(0, 255);
};

/**
 * Neutralizes spreadsheet formula injection in exported CSV/Excel cells.
 */
export const sanitizeFormulaCell = (val) => {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[=+@\-\t\r]/.test(str.trimStart())) {
    return `'${str}`;
  }
  return str;
};

/**
 * Detects CSV delimiter from the first few non-empty lines (bounded to first 8 KB).
 */
const detectCsvDelimiter = (text) => {
  const sampleLines = text
    .slice(0, 8192)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);

  if (sampleLines.length === 0) return ',';

  const delimiters = [',', ';', '\t', '|'];
  let bestDelimiter = ',';
  let bestScore = -1;

  for (const delim of delimiters) {
    const counts = sampleLines.map((line) => line.split(delim).length - 1);
    const total = counts.reduce((a, b) => a + b, 0);
    if (total > bestScore) {
      bestScore = total;
      bestDelimiter = delim;
    }
  }

  return bestDelimiter;
};

/**
 * Validates file extension and magic bytes / content structure.
 * Explicitly rejects .odb and any unsupported file formats.
 */
export const validateImportFileSignature = (buffer, originalName) => {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw ApiError.badRequest('Uploaded file is empty');
  }

  if (buffer.length > MAX_IMPORT_FILE_SIZE_BYTES) {
    throw ApiError.badRequest('File size exceeds the 10 MB limit');
  }

  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (!ALLOWED_IMPORT_EXTENSIONS.includes(ext)) {
    throw ApiError.badRequest(
      `Unsupported file format '${ext || 'unknown'}'. Only .xls, .xlsx, .ods, and .csv files are supported.`
    );
  }

  const hex4 = buffer.toString('hex', 0, Math.min(4, buffer.length)).toUpperCase();
  const hex8 = buffer.toString('hex', 0, Math.min(8, buffer.length)).toUpperCase();

  if (ext === '.xlsx' || ext === '.ods') {
    const isZip = hex4 === '504B0304' || hex4 === '504B0506' || hex4 === '504B0708';
    if (!isZip) {
      throw ApiError.badRequest(`Invalid or corrupted ${ext} file content`);
    }
    if (ext === '.ods') {
      // Guard against renamed .odb (OpenDocument Database) files
      const headerSlice = buffer.toString('utf8', 0, Math.min(512, buffer.length));
      if (headerSlice.includes('opendocument.base')) {
        throw ApiError.badRequest('ODB database files are not supported. Please upload an .ods spreadsheet.');
      }
    }
  } else if (ext === '.xls') {
    const isOle2 = hex8.startsWith('D0CF11E0A1B11AE1');
    const textStart = buffer.toString('utf8', 0, Math.min(512, buffer.length)).trimStart().toLowerCase();
    const isXmlOrHtmlXls = textStart.startsWith('<?xml') || textStart.startsWith('<html') || textStart.startsWith('<workbook');
    if (!isOle2 && !isXmlOrHtmlXls) {
      throw ApiError.badRequest('Invalid or corrupted .xls file content');
    }
    if (isXmlOrHtmlXls && (textStart.includes('<!doctype') || textStart.includes('<!entity'))) {
      throw ApiError.badRequest('Invalid .xls file: XML DTD/ENTITY declarations are not permitted');
    }
  } else if (ext === '.csv') {
    // Reject binary files disguised as .csv
    const sample = buffer.subarray(0, Math.min(4096, buffer.length));
    if (sample.includes(0x00)) {
      throw ApiError.badRequest('Invalid CSV file: binary content detected');
    }
  }

  return ext;
};

/**
 * Formats a cell value from SheetJS into a clean string (handling Dates safely).
 */
const formatCellValue = (val) => {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    const yyyy = val.getFullYear();
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const dd = String(val.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return sanitizeTextCell(val);
};

/**
 * Parses a workbook buffer and extracts sheets, headers, and rows for the selected worksheet.
 */
export const parseWorkbookBuffer = (buffer, ext, requestedSheetName = null) => {
  const xlsxReadOpts = {
    cellDates: true,
    raw: false,
    sheetRows: MAX_IMPORT_ROWS + 500,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    cellNF: false,
  };

  let workbook;
  try {
    if (ext === '.csv') {
      let text = buffer.toString('utf8');
      if (text.charCodeAt(0) === 0xfeff) {
        text = text.slice(1); // Strip UTF-8 BOM
      }
      if (!text.trim()) {
        throw ApiError.badRequest('The uploaded CSV file is empty');
      }
      const delimiter = detectCsvDelimiter(text);
      workbook = XLSX.read(text, { ...xlsxReadOpts, type: 'string', FS: delimiter });
    } else {
      workbook = XLSX.read(buffer, { ...xlsxReadOpts, type: 'buffer' });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw ApiError.badRequest('Unable to parse spreadsheet. The file may be corrupted or password-protected.');
  }

  const sheetNames = Array.isArray(workbook?.SheetNames)
    ? workbook.SheetNames.filter((name) => typeof name === 'string' && !DANGEROUS_KEYS.has(name))
    : [];
  if (sheetNames.length === 0) {
    throw ApiError.badRequest('The uploaded spreadsheet contains no worksheets');
  }

  let selectedSheet = requestedSheetName;
  if (selectedSheet) {
    if (DANGEROUS_KEYS.has(selectedSheet) || !sheetNames.includes(selectedSheet)) {
      throw ApiError.badRequest(`Worksheet '${selectedSheet}' was not found in the uploaded file`);
    }
  } else {
    // Pick first non-empty worksheet if available
    selectedSheet =
      sheetNames.find((name) => {
        const ws = Object.hasOwn(workbook.Sheets, name) ? workbook.Sheets[name] : null;
        const ref = ws?.['!ref'];
        return Boolean(ref);
      }) || sheetNames[0];
  }

  const worksheet = Object.hasOwn(workbook.Sheets, selectedSheet) ? workbook.Sheets[selectedSheet] : null;
  if (!worksheet) {
    throw ApiError.badRequest(`Worksheet '${selectedSheet}' is empty`);
  }

  if (worksheet['!ref']) {
    const range = XLSX.utils.decode_range(worksheet['!ref']);
    const colSpan = range.e.c - range.s.c + 1;
    const rowSpan = range.e.r - range.s.r + 1;
    if (colSpan > MAX_IMPORT_COLUMNS) {
      throw ApiError.badRequest(
        `Worksheet '${selectedSheet}' has too many columns (${colSpan}). Maximum allowed is ${MAX_IMPORT_COLUMNS}.`
      );
    }
    if (rowSpan > MAX_IMPORT_ROWS + 500) {
      throw ApiError.badRequest(
        `Spreadsheet exceeds the maximum limit of ${MAX_IMPORT_ROWS} rows per import. Please split the file into smaller batches.`
      );
    }
  }

  const matrix = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (!Array.isArray(matrix) || matrix.length === 0) {
    throw ApiError.badRequest(`Worksheet '${selectedSheet}' is empty`);
  }

  // Detect header row (prefer first row with >= 2 non-empty cells, fallback to row 0)
  let headerRowIdx = matrix.findIndex((row) => Array.isArray(row) && row.filter((c) => formatCellValue(c) !== '').length >= 2);
  if (headerRowIdx === -1) {
    headerRowIdx = 0;
  }

  const rawHeaders = matrix[headerRowIdx] || [];
  const seenHeaders = new Map();
  const headers = [];
  const activeColIndices = [];

  rawHeaders.forEach((cell, idx) => {
    let base = formatCellValue(cell).slice(0, 200);
    if (!base) return;
    if (DANGEROUS_KEYS.has(base)) {
      base = `col_${base}`;
    }
    if (headers.length >= MAX_IMPORT_COLUMNS) return;
    const count = seenHeaders.get(base.toLowerCase()) || 0;
    seenHeaders.set(base.toLowerCase(), count + 1);
    const uniqueHeader = count === 0 ? base : `${base} (${count + 1})`;
    headers.push(uniqueHeader);
    activeColIndices.push(idx);
  });

  if (headers.length === 0) {
    throw ApiError.badRequest(`No column headers found in worksheet '${selectedSheet}'`);
  }

  const rows = [];
  for (let i = headerRowIdx + 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i];
    if (!Array.isArray(rawRow)) continue;

    const record = Object.create(null);
    let hasAnyValue = false;
    activeColIndices.forEach((colIdx, hIdx) => {
      const val = formatCellValue(rawRow[colIdx]);
      if (val !== '') hasAnyValue = true;
      record[headers[hIdx]] = val;
    });

    if (hasAnyValue) {
      rows.push({
        rowNumber: i + 1, // 1-based spreadsheet row number
        data: record,
      });
    }

    if (rows.length > MAX_IMPORT_ROWS) {
      throw ApiError.badRequest(
        `Spreadsheet exceeds the maximum limit of ${MAX_IMPORT_ROWS} rows per import. Please split the file into smaller batches.`
      );
    }
  }

  if (rows.length === 0) {
    throw ApiError.badRequest(`Worksheet '${selectedSheet}' contains headers but no student data rows`);
  }

  return {
    sheetNames,
    selectedSheet,
    headers,
    rows,
    totalRows: rows.length,
  };
};

/**
 * Automatically suggests mappings from spreadsheet headers to student import fields.
 */
export const suggestColumnMappings = (headers = []) => {
  const mapping = {};
  const usedHeaders = new Set();

  const normalizeHeader = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // Pass 1: exact synonym matches
  for (const field of ALL_IMPORT_FIELDS) {
    const synonyms = FIELD_HEADER_SYNONYMS[field.key] || [];
    for (const header of headers) {
      if (usedHeaders.has(header)) continue;
      const norm = normalizeHeader(header);
      // Never auto-map admission number columns
      if (norm.includes('admissionno') || norm.includes('admissionnumber') || norm === 'admno') {
        continue;
      }
      if (synonyms.includes(norm)) {
        mapping[field.key] = header;
        usedHeaders.add(header);
        break;
      }
    }
  }

  // Pass 2: partial contains match for any still-unmapped fields
  for (const field of ALL_IMPORT_FIELDS) {
    if (mapping[field.key]) continue;
    const synonyms = FIELD_HEADER_SYNONYMS[field.key] || [];
    for (const header of headers) {
      if (usedHeaders.has(header)) continue;
      const norm = normalizeHeader(header);
      if (norm.includes('admissionno') || norm.includes('admissionnumber') || norm === 'admno') {
        continue;
      }
      if (synonyms.some((syn) => syn.length >= 4 && (norm.includes(syn) || syn.includes(norm)))) {
        mapping[field.key] = header;
        usedHeaders.add(header);
        break;
      }
    }
  }

  return mapping;
};

/**
 * Normalizes a phone number for duplicate comparison while preserving original formatting.
 * Handles spaces, hyphens, brackets, dots, and Indian +91 / 91 / leading 0 prefixes.
 */
export const normalizePhoneNumber = (rawPhone) => {
  if (rawPhone === null || rawPhone === undefined) {
    return { original: '', normalized: '', isValid: false };
  }

  const original = String(rawPhone).trim();
  if (!original) {
    return { original: '', normalized: '', isValid: false };
  }

  // Reject if letters are present
  if (/[a-zA-Z]/.test(original)) {
    return { original, normalized: '', isValid: false };
  }

  // Strip spaces, hyphens, brackets, dots, plus, etc.
  let digits = original.replace(/[\s\-().+]/g, '');

  if (!/^\d+$/.test(digits)) {
    return { original, normalized: '', isValid: false };
  }

  // Normalize Indian country code & trunk prefix
  if (digits.length === 14 && digits.startsWith('0091')) {
    digits = digits.slice(4);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  const isValid = digits.length >= 10 && digits.length <= 15;
  return { original, normalized: digits, isValid };
};

/**
 * Normalizes gender values into standard Male / Female / Other.
 */
export const normalizeGenderValue = (rawGender) => {
  if (!rawGender) return null;
  const norm = String(rawGender).trim().toLowerCase().replace(/[^a-z]/g, '');
  if (['m', 'male', 'boy', 'boys', 'b'].includes(norm)) return 'Male';
  if (['f', 'female', 'girl', 'girls', 'g'].includes(norm)) return 'Female';
  if (['o', 'other', 'others', 'transgender', 'nonbinary'].includes(norm)) return 'Other';
  return null;
};

/**
 * Parses a spreadsheet date string into YYYY-MM-DD (UTC/IST safe) or returns null/error.
 */
export const parseSpreadsheetAdmissionDate = (rawDate) => {
  if (rawDate === null || rawDate === undefined || String(rawDate).trim() === '') {
    return { value: null, error: null };
  }

  const str = String(rawDate).trim();

  // YYYY-MM-DD or YYYY/MM/DD
  let match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (match) {
    const [, y, m, d] = match;
    const yyyy = Number(y);
    const mm = Number(m);
    const dd = Number(d);
    const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (dt.getUTCFullYear() === yyyy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd) {
      return { value: `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`, error: null };
    }
    return { value: null, error: `Invalid admission date '${str}'` };
  }

  // DD-MM-YYYY or DD/MM/YYYY
  match = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (match) {
    const [, d, m, y] = match;
    const yyyy = Number(y);
    const mm = Number(m);
    const dd = Number(d);
    const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (dt.getUTCFullYear() === yyyy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd) {
      return { value: `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`, error: null };
    }
    return { value: null, error: `Invalid admission date '${str}'` };
  }

  // Fallback JS Date parse (reject purely numeric strings and out-of-range years)
  if (!/^\d+$/.test(str)) {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      const yyyy = parsed.getUTCFullYear();
      if (yyyy >= 1900 && yyyy <= 2100) {
        const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(parsed.getUTCDate()).padStart(2, '0');
        return { value: `${yyyy}-${mm}-${dd}`, error: null };
      }
    }
  }

  return { value: null, error: `Unrecognized admission date format '${str}'` };
};

const normalizeToken = (val) => String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

const canonicalizeClassToken = (val) => {
  let norm = normalizeToken(val)
    .replace(/^(class|std|standard|grade)\s+/i, '')
    .replace(/[^a-z0-9]/g, '');

  if (ROMAN_TO_ARABIC[norm]) return ROMAN_TO_ARABIC[norm];
  return norm;
};

/**
 * Matches a spreadsheet value against a school's active Class, Medium, Section, or Stream records.
 */
export const matchSchoolConfigValue = (type, rawValue, records = []) => {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) {
    return { matchedId: null, matchType: 'EMPTY', suggestions: [] };
  }

  const normInput = normalizeToken(trimmed);

  // 1. Exact case-insensitive, whitespace-normalized match
  const exact = records.find((r) => normalizeToken(r.name) === normInput || (r.code && normalizeToken(r.code) === normInput));
  if (exact) {
    return { matchedId: exact.id, matchType: 'EXACT', suggestions: [exact] };
  }

  // 2. Type-specific smart alias matching
  if (type === 'class') {
    const inputCanon = canonicalizeClassToken(trimmed);
    const aliasMatches = records.filter((r) => {
      const recCanon = canonicalizeClassToken(r.name);
      const codeCanon = r.code ? canonicalizeClassToken(r.code) : '';
      return recCanon === inputCanon || (codeCanon && codeCanon === inputCanon);
    });
    if (aliasMatches.length === 1) {
      return { matchedId: aliasMatches[0].id, matchType: 'ALIAS', suggestions: aliasMatches };
    }
    // Roman <-> Arabic fuzzy suggestions
    const altRoman = ARABIC_TO_ROMAN[inputCanon];
    const suggestions = records.filter((r) => {
      const recCanon = canonicalizeClassToken(r.name);
      return recCanon.includes(inputCanon) || inputCanon.includes(recCanon) || (altRoman && recCanon === altRoman);
    });
    return { matchedId: null, matchType: 'UNMATCHED', suggestions: suggestions.slice(0, 5) };
  }

  if (type === 'medium') {
    const compact = normInput.replace(/[^a-z0-9]/g, '');
    const expanded = COMMON_MEDIUM_ALIASES[compact] || compact;
    const aliasMatches = records.filter((r) => {
      const recCompact = normalizeToken(r.name).replace(/[^a-z0-9]/g, '');
      return recCompact === expanded || (compact.length >= 3 && recCompact.startsWith(compact));
    });
    if (aliasMatches.length === 1) {
      return { matchedId: aliasMatches[0].id, matchType: 'ALIAS', suggestions: aliasMatches };
    }
    return { matchedId: null, matchType: 'UNMATCHED', suggestions: aliasMatches.slice(0, 5) };
  }

  if (type === 'stream') {
    const compact = normInput.replace(/[^a-z0-9]/g, '');
    const expanded = COMMON_STREAM_ALIASES[compact] || compact;
    const aliasMatches = records.filter((r) => {
      const recCompact = normalizeToken(r.name).replace(/[^a-z0-9]/g, '');
      return recCompact === expanded || (compact.length >= 3 && recCompact.startsWith(compact));
    });
    if (aliasMatches.length === 1) {
      return { matchedId: aliasMatches[0].id, matchType: 'ALIAS', suggestions: aliasMatches };
    }
    return { matchedId: null, matchType: 'UNMATCHED', suggestions: aliasMatches.slice(0, 5) };
  }

  if (type === 'section') {
    const stripped = normInput.replace(/^(section|sec|div|division)\s+/i, '').trim();
    const aliasMatches = records.filter((r) => normalizeToken(r.name) === stripped);
    if (aliasMatches.length === 1) {
      return { matchedId: aliasMatches[0].id, matchType: 'ALIAS', suggestions: aliasMatches };
    }
    const suggestions = records.filter((r) => normalizeToken(r.name).includes(stripped) || stripped.includes(normalizeToken(r.name)));
    return { matchedId: null, matchType: 'UNMATCHED', suggestions: suggestions.slice(0, 5) };
  }

  return { matchedId: null, matchType: 'UNMATCHED', suggestions: [] };
};
