import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  matchSchoolConfigValue,
  normalizeGenderValue,
  normalizePhoneNumber,
  parseSpreadsheetAdmissionDate,
  parseWorkbookBuffer,
  sanitizeFileName,
  sanitizeFormulaCell,
  sanitizeTextCell,
  suggestColumnMappings,
  validateImportFileSignature,
} from './student-import.utils.js';
import { resolveConfigSchema, validateImportSchema } from './student-import.validation.js';

const buildWorkbookBuffer = (sheets, bookType) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType });
};

test('File format parsing supports .xlsx, .xls, .ods, .csv and multi-sheet selection', () => {
  const sampleSheet = [
    ['Student Name', 'Guardian Name', 'Phone', 'Gender', 'Class', 'Medium'],
    ['Aarav Sharma', 'Rajesh Sharma', '9876543210', 'Male', 'XI', 'English'],
  ];
  const secondSheet = [
    ['Name', 'Parent', 'Mobile', 'Sex', 'Std', 'Lang'],
    ['Ananya Verma', 'Suresh Verma', '+91 98765-43211', 'Female', '12', 'Eng'],
  ];

  for (const [ext, bookType] of [
    ['.xlsx', 'xlsx'],
    ['.xls', 'biff8'],
    ['.ods', 'ods'],
  ]) {
    const buf = buildWorkbookBuffer({ Sheet1: sampleSheet, Second: secondSheet }, bookType);
    const detectedExt = validateImportFileSignature(buf, `students${ext}`);
    assert.equal(detectedExt, ext);

    const parsed1 = parseWorkbookBuffer(buf, detectedExt);
    assert.deepEqual(parsed1.sheetNames, ['Sheet1', 'Second']);
    assert.equal(parsed1.selectedSheet, 'Sheet1');
    assert.equal(parsed1.totalRows, 1);
    assert.equal(parsed1.rows[0].data['Student Name'], 'Aarav Sharma');

    const parsed2 = parseWorkbookBuffer(buf, detectedExt, 'Second');
    assert.equal(parsed2.selectedSheet, 'Second');
    assert.equal(parsed2.rows[0].data.Name, 'Ananya Verma');
  }

  // CSV with UTF-8 BOM and semicolon delimiter
  const csvBuf = Buffer.from('\uFEFFStudent Name;Guardian Name;Phone;Gender;Class;Medium\r\nRohan;Mohan;9876543210;M;10;Hindi\r\n', 'utf8');
  const csvExt = validateImportFileSignature(csvBuf, 'students.csv');
  const parsedCsv = parseWorkbookBuffer(csvBuf, csvExt);
  assert.equal(parsedCsv.totalRows, 1);
  assert.equal(parsedCsv.rows[0].data['Student Name'], 'Rohan');
});

test('File validation rejects .odb, empty files, and corrupted binary content', () => {
  assert.throws(() => validateImportFileSignature(Buffer.alloc(0), 'empty.csv'), /empty/i);
  assert.throws(() => validateImportFileSignature(Buffer.from('PK\x03\x04test'), 'data.odb'), /Unsupported file format/i);
  assert.throws(() => validateImportFileSignature(Buffer.from('not-a-zip'), 'bad.xlsx'), /Invalid or corrupted/i);
  assert.throws(() => validateImportFileSignature(Buffer.from([0x00, 0x01, 0x02]), 'bin.csv'), /binary content/i);
});

test('Column auto-mapping maps synonyms and ignores Admission No', () => {
  const headers = ['Admission No', 'Student Name', 'Father Name', 'Mobile No', 'Sex', 'Std', 'Instruction Medium', 'Sec', 'Roll No', 'Branch'];
  const mapping = suggestColumnMappings(headers);

  assert.equal(mapping.name, 'Student Name');
  assert.equal(mapping.guardianName, 'Father Name');
  assert.equal(mapping.phone, 'Mobile No');
  assert.equal(mapping.gender, 'Sex');
  assert.equal(mapping.classId, 'Std');
  assert.equal(mapping.mediumId, 'Instruction Medium');
  assert.equal(mapping.sectionId, 'Sec');
  assert.equal(mapping.rollNumber, 'Roll No');
  assert.equal(mapping.streamId, 'Branch');
  assert.equal(Object.values(mapping).includes('Admission No'), false);
});

test('Phone normalization handles Indian +91 and formatting variations while preserving original', () => {
  const inputs = ['9876543210', '+91 9876543210', '+91-9876543210', '98765-43210', '(98765) 43210', '09876543210'];
  const normalizedResults = inputs.map((p) => normalizePhoneNumber(p));

  for (let i = 0; i < inputs.length; i += 1) {
    assert.equal(normalizedResults[i].isValid, true);
    assert.equal(normalizedResults[i].normalized, '9876543210');
    assert.equal(normalizedResults[i].original, inputs[i]);
  }

  assert.equal(normalizePhoneNumber('12345').isValid, false);
  assert.equal(normalizePhoneNumber('98765abc10').isValid, false);
});

test('School configuration matching resolves Roman/Arabic classes, medium aliases, and stream aliases', () => {
  const classes = [
    { id: 'c10', name: 'Class X', code: 'X', hasStream: false },
    { id: 'c11', name: 'Class XI', code: 'XI', hasStream: true },
  ];
  const mediums = [{ id: 'm1', name: 'English' }, { id: 'm2', name: 'Hindi' }];
  const streams = [{ id: 's1', name: 'Science' }, { id: 's2', name: 'Commerce' }];
  const sections = [{ id: 'sec1', name: 'A' }, { id: 'sec2', name: 'B' }];

  assert.equal(matchSchoolConfigValue('class', '11', classes).matchedId, 'c11');
  assert.equal(matchSchoolConfigValue('class', 'XI', classes).matchedId, 'c11');
  assert.equal(matchSchoolConfigValue('class', ' class  xi ', classes).matchedId, 'c11');
  assert.equal(matchSchoolConfigValue('medium', 'Eng', mediums).matchedId, 'm1');
  assert.equal(matchSchoolConfigValue('stream', 'Sci', streams).matchedId, 's1');
  assert.equal(matchSchoolConfigValue('section', 'Sec A', sections).matchedId, 'sec1');
  assert.equal(matchSchoolConfigValue('class', 'Class XII', classes).matchedId, null);
});

test('Gender, admission date, and formula injection helpers work safely', () => {
  assert.equal(normalizeGenderValue('M'), 'Male');
  assert.equal(normalizeGenderValue('female'), 'Female');
  assert.equal(normalizeGenderValue('Other'), 'Other');
  assert.equal(normalizeGenderValue('unknown'), null);

  assert.equal(parseSpreadsheetAdmissionDate('15-04-2026').value, '2026-04-15');
  assert.equal(parseSpreadsheetAdmissionDate('2026/04/15').value, '2026-04-15');
  assert.ok(parseSpreadsheetAdmissionDate('invalid-date').error);

  assert.equal(sanitizeFormulaCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeFormulaCell('+1234'), "'+1234");
  assert.equal(sanitizeFormulaCell('Normal Text'), 'Normal Text');
});

test('Security: rejects XML DTD/ENTITY in .xls, sanitizes control chars/filenames, and blocks prototype pollution', () => {
  const xxePayload = Buffer.from('<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Workbook/>', 'utf8');
  assert.throws(() => validateImportFileSignature(xxePayload, 'evil.xls'), /DTD\/ENTITY/i);

  assert.equal(sanitizeTextCell('Aarav\x00\x07\u202ESharma\x1F '), 'AaravSharma');
  assert.equal(sanitizeFileName('../../etc/passwd\x00.csv'), 'passwd.csv');

  // Prototype pollution / dangerous header keys in CSV
  const csvBuf = Buffer.from('__proto__,constructor,Student Name\n"x","y","Aarav"\n', 'utf8');
  const parsed = parseWorkbookBuffer(csvBuf, '.csv');
  assert.equal(Object.getPrototypeOf(parsed.rows[0].data), null);
  assert.equal(parsed.headers.includes('__proto__'), false);
  assert.equal(parsed.headers.includes('constructor'), false);
  assert.equal(parsed.rows[0].data['Student Name'], 'Aarav');

  // Rejects numeric garbage in admission date
  assert.ok(parseSpreadsheetAdmissionDate('12345').error);

  // Validation schemas reject dangerous valueMappings keys
  const badPayload = {
    academicYearId: '11111111-1111-4111-8111-111111111111',
    columnMapping: {
      name: 'Student Name',
      guardianName: 'Guardian Name',
      phone: 'Phone',
      gender: 'Gender',
      classId: 'Class',
      mediumId: 'Medium',
    },
    valueMappings: {
      classes: { constructor: '11111111-1111-4111-8111-111111111111' },
    },
  };
  assert.throws(() => validateImportSchema.parse(badPayload));
  assert.doesNotThrow(() =>
    resolveConfigSchema.parse({
      academicYearId: '11111111-1111-4111-8111-111111111111',
      columnMapping: badPayload.columnMapping,
    })
  );
});
