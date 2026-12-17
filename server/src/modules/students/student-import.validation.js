import { z } from 'zod';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const safeKeyRecordSchema = z
  .record(z.string().max(200), z.string().uuid().nullable())
  .refine((obj) => Object.keys(obj).every((k) => !DANGEROUS_KEYS.has(k)), {
    message: 'Invalid mapping key',
  });

export const jobIdParamSchema = z.string({ required_error: 'Import job ID is required' }).uuid('Invalid import job ID');

export const reportParamsSchema = z.object({
  jobId: jobIdParamSchema,
  type: z.enum(['imported', 'skipped', 'failed'], {
    errorMap: () => ({ message: 'Invalid report type. Expected imported, skipped, or failed.' }),
  }),
});

export const parseSheetNameSchema = z.string().trim().min(1).max(128).optional().nullable();

export const selectSheetSchema = z.object({
  sheetName: z
    .string({ required_error: 'Worksheet name is required' })
    .trim()
    .min(1, 'Worksheet name is required')
    .max(128, 'Worksheet name must not exceed 128 characters'),
});

const requiredColSchema = (label) =>
  z
    .string({ required_error: `${label} column mapping is required` })
    .trim()
    .min(1, `${label} column mapping is required`)
    .max(200, `${label} column name is too long`);

const optionalColSchema = z.string().trim().max(200, 'Column name is too long').optional().nullable();

const columnMappingSchema = z.object({
  name: requiredColSchema('Student Name'),
  guardianName: requiredColSchema('Guardian Name'),
  phone: requiredColSchema('Phone Number'),
  gender: requiredColSchema('Gender'),
  classId: requiredColSchema('Class'),
  mediumId: requiredColSchema('Medium'),
  sectionId: optionalColSchema,
  rollNumber: optionalColSchema,
  streamId: optionalColSchema,
  admissionDate: optionalColSchema,
  address: optionalColSchema,
  caste: optionalColSchema,
});

export const resolveConfigSchema = z.object({
  academicYearId: z.string({ required_error: 'Academic Year ID is required' }).uuid('Invalid Academic Year ID'),
  columnMapping: columnMappingSchema,
});

export const validateImportSchema = z.object({
  academicYearId: z.string({ required_error: 'Academic Year ID is required' }).uuid('Invalid Academic Year ID'),
  columnMapping: columnMappingSchema,
  valueMappings: z
    .object({
      classes: safeKeyRecordSchema.optional().default({}),
      mediums: safeKeyRecordSchema.optional().default({}),
      sections: safeKeyRecordSchema.optional().default({}),
      streams: safeKeyRecordSchema.optional().default({}),
    })
    .optional()
    .default({ classes: {}, mediums: {}, sections: {}, streams: {} }),
});
