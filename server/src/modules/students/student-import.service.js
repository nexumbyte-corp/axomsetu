import crypto from 'crypto';
import { prisma } from '../../config/prisma.js';
import { ApiError } from '../../utils/ApiError.js';
import { parseDateOnlyToUtc } from '../../utils/dateUtils.js';
import { isSubscriptionExpired } from '../../utils/subscriptionUtils.js';
import { createStudent } from './student.service.js';
import {
  ALL_IMPORT_FIELDS,
  DANGEROUS_KEYS,
  MANDATORY_IMPORT_FIELDS,
  matchSchoolConfigValue,
  normalizeGenderValue,
  normalizePhoneNumber,
  parseSpreadsheetAdmissionDate,
  parseWorkbookBuffer,
  sanitizeFileName,
  sanitizeFormulaCell,
  suggestColumnMappings,
  validateImportFileSignature,
} from './student-import.utils.js';

const JOB_TTL_MS = 30 * 60 * 1000; // 30 minutes
const IMPORT_CONCURRENCY = 3;
const MAX_JOBS_PER_SCHOOL = 5;
const MAX_TOTAL_JOBS = 100;

const importJobs = new Map();

// Periodic cleanup of expired import jobs
const cleanupExpiredJobs = () => {
  const now = Date.now();
  for (const [id, job] of importJobs.entries()) {
    if (now - job.updatedAt > JOB_TTL_MS && job.status !== 'PROCESSING') {
      job.buffer = null;
      job.rows = [];
      importJobs.delete(id);
    }
  }
};

const cleanupInterval = setInterval(cleanupExpiredJobs, 5 * 60 * 1000);
if (typeof cleanupInterval.unref === 'function') {
  cleanupInterval.unref();
}

const enforceJobCapacity = (schoolId) => {
  cleanupExpiredJobs();

  const schoolJobs = [];
  for (const job of importJobs.values()) {
    if (job.schoolId === schoolId) schoolJobs.push(job);
  }
  if (schoolJobs.length >= MAX_JOBS_PER_SCHOOL) {
    const evictable = schoolJobs
      .filter((j) => j.status !== 'PROCESSING')
      .sort((a, b) => a.updatedAt - b.updatedAt)[0];
    if (!evictable) {
      throw ApiError.tooManyRequests('Too many active import jobs for this school. Please wait for current imports to finish.');
    }
    evictable.buffer = null;
    evictable.rows = [];
    importJobs.delete(evictable.id);
  }

  if (importJobs.size >= MAX_TOTAL_JOBS) {
    const oldest = Array.from(importJobs.values())
      .filter((j) => j.status !== 'PROCESSING')
      .sort((a, b) => a.updatedAt - b.updatedAt)[0];
    if (!oldest) {
      throw ApiError.tooManyRequests('Import service is currently at capacity. Please try again shortly.');
    }
    oldest.buffer = null;
    oldest.rows = [];
    importJobs.delete(oldest.id);
  }
};

const getJobOrThrow = (schoolId, jobId) => {
  const job = importJobs.get(jobId);
  if (!job || job.schoolId !== schoolId) {
    throw ApiError.notFound('Import session not found or expired. Please upload the file again.');
  }
  job.updatedAt = Date.now();
  return job;
};

const assertUniqueColumnMappings = (columnMapping, availableHeaders = null) => {
  const headerSet = Array.isArray(availableHeaders) ? new Set(availableHeaders) : null;
  const usedCols = new Map();
  for (const field of ALL_IMPORT_FIELDS) {
    const col = columnMapping[field.key];
    if (!col) continue;
    if (DANGEROUS_KEYS.has(col) || (headerSet && !headerSet.has(col))) {
      throw ApiError.badRequest(
        `Mapped column '${col}' for '${field.label}' does not exist in the uploaded worksheet`
      );
    }
    if (usedCols.has(col)) {
      throw ApiError.badRequest(
        `Spreadsheet column '${col}' cannot be mapped to both '${usedCols.get(col)}' and '${field.label}'`
      );
    }
    usedCols.set(col, field.label);
  }

  const missingMandatory = MANDATORY_IMPORT_FIELDS.filter((f) => !columnMapping[f.key]);
  if (missingMandatory.length > 0) {
    throw ApiError.badRequest(
      `Missing mandatory column mapping(s): ${missingMandatory.map((f) => f.label).join(', ')}`
    );
  }
};

const validateWritableAcademicYear = async (schoolId, academicYearId) => {
  const ay = await prisma.academicYear.findUnique({
    where: { id: academicYearId },
  });
  if (!ay || ay.schoolId !== schoolId) {
    throw ApiError.notFound('Selected academic year does not belong to this school');
  }
  if (ay.isLocked) {
    throw ApiError.forbidden('Selected academic year is locked and cannot accept new student imports');
  }
  return ay;
};

const fetchSchoolConfig = async (schoolId) => {
  const [classes, mediums, sections, streams] = await Promise.all([
    prisma.class.findMany({
      where: { schoolId, isActive: true },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, code: true, order: true, hasStream: true },
    }),
    prisma.medium.findMany({
      where: { schoolId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    prisma.section.findMany({
      where: { schoolId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    prisma.stream.findMany({
      where: { schoolId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
  ]);

  return { classes, mediums, sections, streams };
};

/**
 * Step 1: Parse uploaded spreadsheet file and create an import session job.
 */
export const parseImportFile = async (schoolId, userId, file, requestedSheetName = null) => {
  if (!file || !file.buffer) {
    throw ApiError.badRequest('Please upload a spreadsheet file (.xls, .xlsx, .ods, or .csv)');
  }

  enforceJobCapacity(schoolId);

  const safeFileName = sanitizeFileName(file.originalname);
  const ext = validateImportFileSignature(file.buffer, safeFileName);
  const parsed = parseWorkbookBuffer(file.buffer, ext, requestedSheetName);

  const jobId = crypto.randomUUID();
  const suggestedMappings = suggestColumnMappings(parsed.headers);

  const job = {
    id: jobId,
    schoolId,
    userId,
    fileName: safeFileName,
    fileSize: file.size || file.buffer.length,
    ext,
    buffer: file.buffer,
    sheetNames: parsed.sheetNames,
    selectedSheet: parsed.selectedSheet,
    headers: parsed.headers,
    rows: parsed.rows,
    status: 'PARSED',
    academicYearId: null,
    columnMapping: suggestedMappings,
    valueMappings: null,
    validationResult: null,
    progress: { total: parsed.totalRows, processed: 0, succeeded: 0, skipped: 0, failed: 0 },
    results: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  importJobs.set(jobId, job);

  return {
    jobId,
    fileName: job.fileName,
    fileSize: job.fileSize,
    fileType: ext.replace('.', '').toUpperCase(),
    sheetNames: parsed.sheetNames,
    selectedSheet: parsed.selectedSheet,
    headers: parsed.headers,
    suggestedMappings,
    sampleRows: parsed.rows.slice(0, 5),
    totalRows: parsed.totalRows,
  };
};

/**
 * Switch worksheet on an already-uploaded workbook without re-uploading.
 */
export const selectImportWorksheet = async (schoolId, jobId, sheetName) => {
  const job = getJobOrThrow(schoolId, jobId);
  if (job.status === 'PROCESSING') {
    throw ApiError.conflict('Import is currently processing and worksheet cannot be changed');
  }
  if (!job.buffer) {
    throw ApiError.badRequest('Original file buffer is no longer available. Please upload the file again.');
  }

  const parsed = parseWorkbookBuffer(job.buffer, job.ext, sheetName);
  const suggestedMappings = suggestColumnMappings(parsed.headers);

  job.selectedSheet = parsed.selectedSheet;
  job.headers = parsed.headers;
  job.rows = parsed.rows;
  job.status = 'PARSED';
  job.columnMapping = suggestedMappings;
  job.validationResult = null;
  job.progress = { total: parsed.totalRows, processed: 0, succeeded: 0, skipped: 0, failed: 0 };

  return {
    jobId: job.id,
    fileName: job.fileName,
    fileSize: job.fileSize,
    sheetNames: parsed.sheetNames,
    selectedSheet: parsed.selectedSheet,
    headers: parsed.headers,
    suggestedMappings,
    sampleRows: parsed.rows.slice(0, 5),
    totalRows: parsed.totalRows,
  };
};

/**
 * Step 4: Extract unique Class, Medium, Section, Stream values and match against school DB records.
 */
export const resolveImportConfigurations = async (schoolId, jobId, { academicYearId, columnMapping }) => {
  const job = getJobOrThrow(schoolId, jobId);
  await validateWritableAcademicYear(schoolId, academicYearId);
  assertUniqueColumnMappings(columnMapping, job.headers);

  const schoolConfig = await fetchSchoolConfig(schoolId);

  const collectUnique = (colName, type, records) => {
    if (!colName) return [];
    const map = new Map();
    for (const row of job.rows) {
      const raw = Object.hasOwn(row.data, colName) ? String(row.data[colName] ?? '').trim() : '';
      if (!raw) continue;
      if (!map.has(raw)) {
        map.set(raw, { rawValue: raw, count: 0, rowNumbers: [] });
      }
      const entry = map.get(raw);
      entry.count += 1;
      if (entry.rowNumbers.length < 10) {
        entry.rowNumbers.push(row.rowNumber);
      }
    }

    return Array.from(map.values()).map((entry) => {
      const match = matchSchoolConfigValue(type, entry.rawValue, records);
      return {
        rawValue: entry.rawValue,
        count: entry.count,
        rowNumbers: entry.rowNumbers,
        matchedId: match.matchedId,
        matchType: match.matchType,
        suggestions: match.suggestions.map((s) => ({ id: s.id, name: s.name })),
      };
    });
  };

  return {
    schoolConfig,
    resolutions: {
      classes: collectUnique(columnMapping.classId, 'class', schoolConfig.classes),
      mediums: collectUnique(columnMapping.mediumId, 'medium', schoolConfig.mediums),
      sections: collectUnique(columnMapping.sectionId, 'section', schoolConfig.sections),
      streams: collectUnique(columnMapping.streamId, 'stream', schoolConfig.streams),
    },
  };
};

/**
 * Step 5, 6, 7: Validate school config, active fee structures, duplicate phones, and row data.
 */
export const validateImportData = async (schoolId, jobId, { academicYearId, columnMapping, valueMappings }) => {
  const job = getJobOrThrow(schoolId, jobId);
  if (job.status === 'PROCESSING') {
    throw ApiError.conflict('Import job is already running');
  }

  const academicYear = await validateWritableAcademicYear(schoolId, academicYearId);
  assertUniqueColumnMappings(columnMapping, job.headers);
  const ayStartDate = parseDateOnlyToUtc(academicYear.startDate);

  // Batch fetch all required school data in parallel (zero N+1 queries)
  const [schoolConfig, feeStructures, existingStudents, existingEnrollments, activeSub, activeStudentCount] = await Promise.all([
    fetchSchoolConfig(schoolId),
    prisma.feeStructure.findMany({
      where: { schoolId, academicYearId, isActive: true },
      select: { id: true, classId: true, mediumId: true, streamId: true },
    }),
    prisma.student.findMany({
      where: { schoolId, phone: { not: null } },
      select: { id: true, phone: true },
    }),
    prisma.studentEnrollment.findMany({
      where: { schoolId, academicYearId, rollNo: { not: null } },
      select: { classId: true, mediumId: true, streamId: true, sectionId: true, rollNo: true },
    }),
    prisma.schoolSubscription.findFirst({
      where: { schoolId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      include: { plan: { select: { maxStudentLimit: true } } },
    }),
    prisma.student.count({
      where: { schoolId, status: 'ACTIVE' },
    }),
  ]);

  const classById = new Map(schoolConfig.classes.map((c) => [c.id, c]));
  const mediumById = new Map(schoolConfig.mediums.map((m) => [m.id, m]));
  const sectionById = new Map(schoolConfig.sections.map((s) => [s.id, s]));
  const streamById = new Map(schoolConfig.streams.map((s) => [s.id, s]));

  const feeStructureKeySet = new Set(
    feeStructures.map((fs) => `${fs.classId}|${fs.mediumId}|${fs.streamId || 'NULL'}`)
  );

  const existingPhoneSet = new Set();
  for (const st of existingStudents) {
    const { normalized, isValid } = normalizePhoneNumber(st.phone);
    if (isValid) {
      existingPhoneSet.add(normalized);
    }
  }

  const existingRollKeySet = new Set(
    existingEnrollments.map(
      (e) => `${e.classId}|${e.mediumId}|${e.streamId || 'NO_STR'}|${e.sectionId || 'NO_SEC'}|${e.rollNo}`
    )
  );

  const resolveConfigId = (type, rawVal, records, recordById, userOverrides = {}) => {
    const trimmed = String(rawVal ?? '').trim();
    if (!trimmed) return { id: null, raw: '' };

    if (!DANGEROUS_KEYS.has(trimmed) && Object.prototype.hasOwnProperty.call(userOverrides, trimmed)) {
      const overrideId = userOverrides[trimmed];
      if (!overrideId) return { id: null, raw: trimmed };
      // Strict tenant check: ensure ID belongs to this school's active records
      if (recordById.has(overrideId)) {
        return { id: overrideId, raw: trimmed };
      }
      return { id: null, raw: trimmed };
    }

    const match = matchSchoolConfigValue(type, trimmed, records);
    return { id: match.matchedId, raw: trimmed };
  };

  // Track school-level configuration errors (strictly blocks entire import)
  const missingClassMap = new Map();
  const missingMediumMap = new Map();
  const missingStreamMap = new Map();
  const missingFeeMap = new Map();

  const addConfigError = (map, key, baseInfo, rowNumber, studentName) => {
    if (!map.has(key)) {
      map.set(key, { ...baseInfo, affectedRows: [], affectedStudents: [] });
    }
    const entry = map.get(key);
    entry.affectedRows.push(rowNumber);
    if (studentName && entry.affectedStudents.length < 15) {
      entry.affectedStudents.push(studentName);
    }
  };

  const seenInFilePhones = new Map(); // normalizedPhone -> firstRowNumber
  const seenRollKeys = new Map(); // classId|mediumId|streamId|sectionKey|rollNo -> firstRowNumber

  const validRows = [];
  const duplicateRows = [];
  const invalidRows = [];

  for (const row of job.rows) {
    const getCell = (fieldKey) => {
      const col = columnMapping[fieldKey];
      return col && Object.hasOwn(row.data, col) ? String(row.data[col] ?? '').trim() : '';
    };

    const name = getCell('name');
    const guardianName = getCell('guardianName');
    const rawPhone = getCell('phone');
    const rawGender = getCell('gender');
    const rawClass = getCell('classId');
    const rawMedium = getCell('mediumId');
    const rawSection = getCell('sectionId');
    const rawRoll = getCell('rollNumber');
    const rawStream = getCell('streamId');
    const rawAdmDate = getCell('admissionDate');
    const address = getCell('address');
    const caste = getCell('caste');

    // Resolve Class, Medium, Section, Stream
    const resolvedClass = resolveConfigId('class', rawClass, schoolConfig.classes, classById, valueMappings?.classes);
    const resolvedMedium = resolveConfigId('medium', rawMedium, schoolConfig.mediums, mediumById, valueMappings?.mediums);
    const resolvedSection = resolveConfigId('section', rawSection, schoolConfig.sections, sectionById, valueMappings?.sections);
    const resolvedStream = resolveConfigId('stream', rawStream, schoolConfig.streams, streamById, valueMappings?.streams);

    const clsObj = resolvedClass.id ? classById.get(resolvedClass.id) : null;
    const medObj = resolvedMedium.id ? mediumById.get(resolvedMedium.id) : null;
    const secObj = resolvedSection.id ? sectionById.get(resolvedSection.id) : null;
    const strObj = resolvedStream.id ? streamById.get(resolvedStream.id) : null;

    // 1. Check school configuration completeness for this row
    if (rawClass && !clsObj) {
      addConfigError(
        missingClassMap,
        `CLASS:${rawClass.toLowerCase()}`,
        {
          type: 'MISSING_CLASS',
          configType: 'Class',
          value: rawClass,
          message: `Class '${rawClass}' does not exist or is inactive in this school.`,
          actionRequired: `Create/activate Class '${rawClass}' in Academic Setup or map it to an existing class.`,
        },
        row.rowNumber,
        name
      );
    }

    if (rawMedium && !medObj) {
      addConfigError(
        missingMediumMap,
        `MEDIUM:${rawMedium.toLowerCase()}`,
        {
          type: 'MISSING_MEDIUM',
          configType: 'Medium',
          value: rawMedium,
          message: `Medium '${rawMedium}' does not exist or is inactive in this school.`,
          actionRequired: `Create/activate Medium '${rawMedium}' in Academic Setup or map it to an existing medium.`,
        },
        row.rowNumber,
        name
      );
    }

    // Conditional stream check (e.g. XI-XII hasStream === true)
    if (clsObj?.hasStream) {
      if (rawStream && !strObj) {
        addConfigError(
          missingStreamMap,
          `STREAM:${rawStream.toLowerCase()}`,
          {
            type: 'MISSING_STREAM',
            configType: 'Stream',
            value: rawStream,
            message: `Stream '${rawStream}' (required for ${clsObj.name}) does not exist or is inactive in this school.`,
            actionRequired: `Create/activate Stream '${rawStream}' in Academic Setup or map it to an existing stream.`,
          },
          row.rowNumber,
          name
        );
      } else if (!rawStream && !strObj) {
        addConfigError(
          missingStreamMap,
          `STREAM_REQUIRED:${clsObj.id}`,
          {
            type: 'REQUIRED_STREAM_MISSING',
            configType: 'Stream',
            value: `Missing for ${clsObj.name}`,
            message: `Class '${clsObj.name}' requires a valid stream, but no stream was provided for row ${row.rowNumber}.`,
            actionRequired: `Provide a valid stream (e.g., Science, Commerce, Arts) in the spreadsheet for all ${clsObj.name} students.`,
          },
          row.rowNumber,
          name
        );
      }
    }

    // Fee Structure validation for every resolved (class, medium, stream) combination
    if (clsObj && medObj && (!clsObj.hasStream || strObj)) {
      const effectiveStreamId = clsObj.hasStream ? strObj.id : null;
      const fsKey = `${clsObj.id}|${medObj.id}|${effectiveStreamId || 'NULL'}`;
      if (!feeStructureKeySet.has(fsKey)) {
        const comboLabel = effectiveStreamId
          ? `${clsObj.name} / ${medObj.name} / ${strObj.name}`
          : `${clsObj.name} / ${medObj.name}`;
        addConfigError(
          missingFeeMap,
          `FEE:${fsKey}`,
          {
            type: 'MISSING_FEE_STRUCTURE',
            configType: 'Fee Structure',
            value: comboLabel,
            message: `No active fee structure found for ${comboLabel} in academic year '${academicYear.name}'.`,
            actionRequired: `Configure an active Fee Structure for ${comboLabel} (${academicYear.name}) in Fee Setup, then re-validate.`,
          },
          row.rowNumber,
          name
        );
      }
    }

    // 2. Row-level validation
    const rowErrors = [];
    const errorCategories = new Set();

    if (!name || name.length < 2 || name.length > 100) {
      rowErrors.push(name ? 'Student name must be between 2 and 100 characters' : 'Student name is required');
      errorCategories.add('MISSING_MANDATORY');
    }

    if (!guardianName || guardianName.length < 2 || guardianName.length > 100) {
      rowErrors.push(guardianName ? 'Guardian name must be between 2 and 100 characters' : 'Guardian name is required');
      errorCategories.add('MISSING_MANDATORY');
    }

    const phoneInfo = rawPhone.length <= 30 ? normalizePhoneNumber(rawPhone) : { original: rawPhone, normalized: '', isValid: false };
    if (!rawPhone) {
      rowErrors.push('Phone number is required');
      errorCategories.add('MISSING_MANDATORY');
    } else if (!phoneInfo.isValid) {
      rowErrors.push(`Invalid phone number '${rawPhone.slice(0, 40)}'`);
      errorCategories.add('INVALID_DATA');
    }

    if (address && address.length > 300) {
      rowErrors.push('Address must not exceed 300 characters');
      errorCategories.add('INVALID_DATA');
    }

    if (caste && caste.length > 50) {
      rowErrors.push('Caste must not exceed 50 characters');
      errorCategories.add('INVALID_DATA');
    }

    const normalizedGender = normalizeGenderValue(rawGender);
    if (!rawGender) {
      rowErrors.push('Gender is required');
      errorCategories.add('MISSING_MANDATORY');
    } else if (!normalizedGender) {
      rowErrors.push(`Invalid gender '${rawGender}' (expected Male, Female, or Other)`);
      errorCategories.add('INVALID_GENDER');
    }

    if (!rawClass) {
      rowErrors.push('Class is required');
      errorCategories.add('MISSING_MANDATORY');
    } else if (!clsObj) {
      rowErrors.push(`Unmapped class '${rawClass}'`);
      errorCategories.add('INVALID_MAPPING');
    }

    if (!rawMedium) {
      rowErrors.push('Medium is required');
      errorCategories.add('MISSING_MANDATORY');
    } else if (!medObj) {
      rowErrors.push(`Unmapped medium '${rawMedium}'`);
      errorCategories.add('INVALID_MAPPING');
    }

    if (clsObj && !clsObj.hasStream && rawStream) {
      rowErrors.push(`Stream '${rawStream}' cannot be assigned to class '${clsObj.name}'`);
      errorCategories.add('INVALID_MAPPING');
    } else if (clsObj?.hasStream && !strObj) {
      rowErrors.push(rawStream ? `Unmapped stream '${rawStream}'` : `Stream is required for class '${clsObj.name}'`);
      errorCategories.add('INVALID_MAPPING');
    }

    let parsedRoll = null;
    let pendingRollKey = null;
    if (rawRoll) {
      if (!/^\d+$/.test(rawRoll) || Number(rawRoll) < 1 || Number(rawRoll) > 999) {
        rowErrors.push(`Invalid roll number '${rawRoll}' (must be a number between 1 and 999)`);
        errorCategories.add('INVALID_DATA');
      } else {
        parsedRoll = Number(rawRoll);
        if (clsObj && medObj) {
          const effectiveStreamId = clsObj.hasStream ? (strObj?.id || 'NO_STR') : 'NO_STR';
          const dbRollKey = `${clsObj.id}|${medObj.id}|${effectiveStreamId}|${secObj?.id || 'NO_SEC'}|${parsedRoll}`;
          const fileSectionKey = secObj?.id || (rawSection ? `RAW:${rawSection.toLowerCase()}` : 'NO_SEC');
          const fileRollKey = `${clsObj.id}|${medObj.id}|${effectiveStreamId}|${fileSectionKey}|${parsedRoll}`;

          const comboParts = [clsObj.name, medObj.name, clsObj.hasStream && strObj ? strObj.name : null, secObj?.name || rawSection || null]
            .filter(Boolean)
            .join(' / ');

          if (existingRollKeySet.has(dbRollKey)) {
            rowErrors.push(`Roll number ${parsedRoll} already exists in ${comboParts} for academic year '${academicYear.name}'`);
            errorCategories.add('INVALID_DATA');
          } else if (seenRollKeys.has(fileRollKey)) {
            rowErrors.push(
              `Duplicate roll number ${parsedRoll} in ${comboParts} (already used on row ${seenRollKeys.get(fileRollKey)})`
            );
            errorCategories.add('INVALID_DATA');
          } else {
            pendingRollKey = fileRollKey;
          }
        }
      }
    }

    const parsedDate = parseSpreadsheetAdmissionDate(rawAdmDate);
    if (parsedDate.error) {
      rowErrors.push(parsedDate.error);
      errorCategories.add('INVALID_DATA');
    } else if (parsedDate.value && ayStartDate) {
      const admUtc = parseDateOnlyToUtc(parsedDate.value);
      if (admUtc && admUtc < ayStartDate) {
        rowErrors.push(`Admission date (${parsedDate.value}) cannot be earlier than academic year start date`);
        errorCategories.add('INVALID_DATA');
      }
    }

    // 3. Duplicate Phone Number Detection
    let duplicateInfo = null;
    if (phoneInfo.isValid) {
      if (existingPhoneSet.has(phoneInfo.normalized)) {
        duplicateInfo = {
          type: 'ALREADY_REGISTERED',
          reason: `Phone number '${rawPhone}' is already registered to an existing student in this school`,
        };
      } else if (seenInFilePhones.has(phoneInfo.normalized)) {
        duplicateInfo = {
          type: 'DUPLICATE_IN_FILE',
          reason: `Duplicate phone number '${rawPhone}' (first appeared on row ${seenInFilePhones.get(phoneInfo.normalized)})`,
        };
      } else {
        seenInFilePhones.set(phoneInfo.normalized, row.rowNumber);
      }
    }

    const displayRow = {
      rowNumber: row.rowNumber,
      name: name || '—',
      guardianName: guardianName || '—',
      phone: rawPhone || '—',
      normalizedPhone: phoneInfo.normalized || null,
      gender: normalizedGender || rawGender || '—',
      className: clsObj?.name || rawClass || '—',
      mediumName: medObj?.name || rawMedium || '—',
      sectionName: secObj?.name || '—',
      streamName: clsObj?.hasStream ? (strObj?.name || rawStream || '—') : '—',
      rollNumber: parsedRoll ?? (rawRoll || '—'),
      admissionDate: parsedDate.value || 'Today',
      address: address || '',
      caste: caste || '',
    };

    if (rowErrors.length > 0) {
      invalidRows.push({
        ...displayRow,
        status: 'INVALID',
        categories: Array.from(errorCategories),
        errors: rowErrors,
      });
    } else if (duplicateInfo) {
      duplicateRows.push({
        ...displayRow,
        status: 'DUPLICATE',
        duplicateType: duplicateInfo.type,
        reason: duplicateInfo.reason,
      });
    } else {
      if (pendingRollKey) {
        seenRollKeys.set(pendingRollKey, row.rowNumber);
      }
      validRows.push({
        ...displayRow,
        status: 'VALID',
        payload: {
          academicYearId,
          name,
          guardianName,
          phone: rawPhone, // Preserve original spreadsheet format
          gender: normalizedGender,
          classId: clsObj.id,
          mediumId: medObj.id,
          sectionId: secObj?.id || null,
          streamId: clsObj.hasStream ? strObj.id : null,
          rollNumber: parsedRoll,
          admissionDate: parsedDate.value || null,
          address: address || null,
          caste: caste || null,
        },
      });
    }
  }

  const configurationErrors = [
    ...missingClassMap.values(),
    ...missingMediumMap.values(),
    ...missingStreamMap.values(),
    ...missingFeeMap.values(),
  ];

  const studentLimit = activeSub?.maxStudentLimitSnapshot ?? activeSub?.plan?.maxStudentLimit ?? null;
  const hasActiveLimit = Boolean(activeSub && !isSubscriptionExpired(activeSub.endDate) && studentLimit !== null && studentLimit > 0);
  const remainingCapacity = hasActiveLimit ? Math.max(0, studentLimit - activeStudentCount) : null;

  const canImport = configurationErrors.length === 0 && validRows.length > 0;

  const validationResult = {
    canImport,
    academicYear: { id: academicYear.id, name: academicYear.name },
    configurationErrors,
    summary: {
      totalRows: job.rows.length,
      validRows: validRows.length,
      duplicateRows: duplicateRows.length,
      invalidRows: invalidRows.length,
      subscriptionLimit: hasActiveLimit ? studentLimit : null,
      currentActiveStudents: activeStudentCount,
      remainingCapacity,
    },
    preview: {
      valid: validRows.map(({ payload, ...rest }) => rest),
      duplicates: duplicateRows,
      invalid: invalidRows,
    },
    _validRowsWithPayload: validRows,
  };

  job.academicYearId = academicYearId;
  job.columnMapping = columnMapping;
  job.valueMappings = valueMappings;
  job.validationResult = validationResult;
  job.status = 'VALIDATED';

  // Return public view (omit internal payload array)
  const { _validRowsWithPayload, ...publicResult } = validationResult;
  return {
    jobId: job.id,
    ...publicResult,
  };
};

/**
 * Step 8: Execute the validated student import using existing createStudent() service.
 */
export const startImportExecution = async (schoolId, jobId, actorUserId, actorRole) => {
  const job = getJobOrThrow(schoolId, jobId);

  if (job.status === 'PROCESSING') {
    throw ApiError.conflict('This import job is already in progress');
  }
  if (job.status === 'COMPLETED') {
    throw ApiError.conflict('This import job has already completed. Upload a new file to start another import.');
  }
  if (job.status !== 'VALIDATED' || !job.validationResult) {
    throw ApiError.badRequest('Please validate the import data before executing');
  }
  if (job.validationResult.configurationErrors.length > 0) {
    throw ApiError.badRequest('Import blocked due to missing school configurations or fee structures');
  }
  if (!job.validationResult._validRowsWithPayload.length) {
    throw ApiError.badRequest('No valid student records available to import');
  }

  await validateWritableAcademicYear(schoolId, job.academicYearId);

  // Atomically lock job state
  job.status = 'PROCESSING';
  const validRows = job.validationResult._validRowsWithPayload;
  const initialDuplicates = job.validationResult.preview.duplicates || [];

  job.progress = {
    total: validRows.length,
    processed: 0,
    succeeded: 0,
    skipped: initialDuplicates.length,
    failed: 0,
  };

  // Start background execution without blocking HTTP response
  setImmediate(() => {
    runImportWorker(job, validRows, initialDuplicates, actorUserId, actorRole).catch((err) => {
      job.status = 'FAILED';
      job.error = err?.message || 'Unexpected error during import execution';
      job.buffer = null;
    });
  });

  return {
    jobId: job.id,
    status: job.status,
    progress: job.progress,
  };
};

const sanitizeImportError = (err) => {
  if (err instanceof ApiError) {
    return err.message;
  }
  if (err?.code === 'P2002') {
    const target = Array.isArray(err?.meta?.target) ? err.meta.target.join(', ') : '';
    if (target.includes('roll_no')) {
      return 'Roll number already exists in this class and section for the selected academic year';
    }
    if (target.includes('admission_no')) {
      return 'Admission number conflict occurred; please retry this row';
    }
    return 'Duplicate record constraint conflict';
  }
  return 'Failed to create student record';
};

const runImportWorker = async (job, validRows, initialDuplicates, actorUserId, actorRole) => {
  const schoolId = job.schoolId;
  const importedRows = [];
  const skippedRows = [...initialDuplicates];
  const failedRows = [];

  // Re-fetch existing phones at execution start to minimize race conditions
  const existingPhones = await prisma.student.findMany({
    where: { schoolId, phone: { not: null } },
    select: { phone: true },
  });
  const knownNormalizedPhones = new Set();
  for (const s of existingPhones) {
    const { normalized, isValid } = normalizePhoneNumber(s.phone);
    if (isValid) knownNormalizedPhones.add(normalized);
  }

  const processSingleRow = async (row) => {
    const { normalized, isValid } = normalizePhoneNumber(row.payload.phone);

    // Pre-creation race-condition duplicate check
    if (isValid) {
      if (knownNormalizedPhones.has(normalized)) {
        skippedRows.push({
          ...row,
          status: 'DUPLICATE',
          duplicateType: 'ALREADY_REGISTERED',
          reason: `Phone number '${row.payload.phone}' was already registered before creation`,
        });
        job.progress.skipped += 1;
        job.progress.processed += 1;
        return;
      }

      // Fast indexed DB check on trailing digits for concurrent imports
      const tail = normalized.slice(-10);
      const concurrentMatches = await prisma.student.findMany({
        where: { schoolId, phone: { endsWith: tail } },
        select: { phone: true },
      });
      const matchedInDb = concurrentMatches.some((m) => normalizePhoneNumber(m.phone).normalized === normalized);
      if (matchedInDb) {
        knownNormalizedPhones.add(normalized);
        skippedRows.push({
          ...row,
          status: 'DUPLICATE',
          duplicateType: 'ALREADY_REGISTERED',
          reason: `Phone number '${row.payload.phone}' was already registered by a concurrent operation`,
        });
        job.progress.skipped += 1;
        job.progress.processed += 1;
        return;
      }

      // Reserve in-memory immediately to prevent concurrent workers in this job from duplicating
      knownNormalizedPhones.add(normalized);
    }

    try {
      const created = await createStudent(schoolId, row.payload, actorUserId, actorRole);
      importedRows.push({
        rowNumber: row.rowNumber,
        studentId: created.id,
        admissionNo: created.admissionNo,
        name: created.name,
        guardianName: created.guardianName,
        phone: created.phone,
        gender: created.gender,
        className: created.enrollment?.class?.name || row.className,
        mediumName: created.enrollment?.medium?.name || row.mediumName,
        sectionName: created.enrollment?.section?.name || row.sectionName || '—',
        streamName: created.enrollment?.stream?.name || row.streamName || '—',
        rollNumber: created.enrollment?.rollNumber ?? '—',
        initialChargesCount: created.initialFees?.generatedCount ?? 0,
        initialTotalAmount: created.initialFees?.totalAmount ?? 0,
      });
      job.progress.succeeded += 1;
    } catch (err) {
      failedRows.push({
        rowNumber: row.rowNumber,
        name: row.name,
        guardianName: row.guardianName,
        phone: row.phone,
        className: row.className,
        mediumName: row.mediumName,
        sectionName: row.sectionName,
        streamName: row.streamName,
        error: sanitizeImportError(err),
      });
      job.progress.failed += 1;
    } finally {
      job.progress.processed += 1;
    }
  };

  // Run first row solo to ensure DocumentSequence row exists cleanly without upsert race
  if (validRows.length > 0) {
    await processSingleRow(validRows[0]);
  }

  // Process remaining rows with controlled concurrency pool
  let nextIdx = 1;
  const worker = async () => {
    while (nextIdx < validRows.length) {
      const currentIdx = nextIdx;
      nextIdx += 1;
      await processSingleRow(validRows[currentIdx]);
    }
  };

  const workers = Array.from({ length: Math.min(IMPORT_CONCURRENCY, Math.max(0, validRows.length - 1)) }, () => worker());
  await Promise.all(workers);

  // Sort results by original rowNumber for clear reporting
  importedRows.sort((a, b) => a.rowNumber - b.rowNumber);
  skippedRows.sort((a, b) => a.rowNumber - b.rowNumber);
  failedRows.sort((a, b) => a.rowNumber - b.rowNumber);

  job.results = {
    summary: {
      totalSpreadsheetRows: job.rows.length,
      attemptedValidRows: validRows.length,
      importedCount: importedRows.length,
      skippedDuplicatesCount: skippedRows.length,
      failedCount: failedRows.length,
      invalidValidationCount: job.validationResult.preview.invalid.length,
    },
    importedRows,
    skippedRows,
    failedRows,
    invalidRows: job.validationResult.preview.invalid,
  };

  job.status = 'COMPLETED';
  job.buffer = null; // Free uploaded file buffer from memory
  job.updatedAt = Date.now();
};

/**
 * Poll job status and final results.
 */
export const getImportJobStatus = async (schoolId, jobId) => {
  const job = getJobOrThrow(schoolId, jobId);
  return {
    jobId: job.id,
    status: job.status,
    error: job.error || null,
    progress: job.progress,
    results: job.status === 'COMPLETED' ? job.results : null,
  };
};

/**
 * Generates a formula-injection-safe CSV report for imported, skipped, or failed rows.
 */
export const buildImportReportCsv = async (schoolId, jobId, reportType) => {
  const job = getJobOrThrow(schoolId, jobId);
  if (job.status !== 'COMPLETED' || !job.results) {
    throw ApiError.badRequest('Import results are not available yet');
  }

  const escapeCsv = (val) => {
    const safe = sanitizeFormulaCell(val);
    return `"${String(safe).replace(/"/g, '""')}"`;
  };

  let headers = [];
  let rows = [];

  if (reportType === 'imported') {
    headers = ['Row #', 'Admission No', 'Student Name', 'Guardian Name', 'Phone', 'Gender', 'Class', 'Medium', 'Section', 'Stream', 'Roll No', 'Initial Fee Charges', 'Initial Fee Amount'];
    rows = job.results.importedRows.map((r) => [
      r.rowNumber,
      r.admissionNo,
      r.name,
      r.guardianName,
      r.phone,
      r.gender,
      r.className,
      r.mediumName,
      r.sectionName,
      r.streamName,
      r.rollNumber,
      r.initialChargesCount,
      r.initialTotalAmount,
    ]);
  } else if (reportType === 'skipped') {
    headers = ['Row #', 'Student Name', 'Guardian Name', 'Phone', 'Class', 'Medium', 'Skip Type', 'Reason'];
    rows = job.results.skippedRows.map((r) => [
      r.rowNumber,
      r.name,
      r.guardianName,
      r.phone,
      r.className,
      r.mediumName,
      r.duplicateType || 'DUPLICATE',
      r.reason,
    ]);
  } else if (reportType === 'failed') {
    headers = ['Row #', 'Student Name', 'Guardian Name', 'Phone', 'Class', 'Medium', 'Section', 'Stream', 'Error Reason'];
    const combinedFailed = [
      ...job.results.failedRows.map((r) => [r.rowNumber, r.name, r.guardianName, r.phone, r.className, r.mediumName, r.sectionName, r.streamName, r.error]),
      ...job.results.invalidRows.map((r) => [r.rowNumber, r.name, r.guardianName, r.phone, r.className, r.mediumName, r.sectionName, r.streamName, (r.errors || []).join('; ')]),
    ].sort((a, b) => a[0] - b[0]);
    rows = combinedFailed;
  } else {
    throw ApiError.badRequest('Invalid report type. Expected imported, skipped, or failed.');
  }

  const csvContent = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\r\n');
  return {
    filename: `student-import-${reportType}-${job.id.slice(0, 8)}.csv`,
    content: '\uFEFF' + csvContent,
  };
};
