import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiError } from '../../utils/ApiError.js';
import * as studentImportService from './student-import.service.js';
import {
  jobIdParamSchema,
  parseSheetNameSchema,
  reportParamsSchema,
  resolveConfigSchema,
  selectSheetSchema,
  validateImportSchema,
} from './student-import.validation.js';

export const parseImportFile = asyncHandler(async (req, res) => {
  if (!req.file || !req.file.buffer) {
    throw ApiError.badRequest('Please upload a spreadsheet file (.xls, .xlsx, .ods, or .csv)');
  }

  const sheetName = parseSheetNameSchema.parse(req.body?.sheetName || null);
  const result = await studentImportService.parseImportFile(req.schoolId, req.user?.id, req.file, sheetName);

  res.status(200).json({
    success: true,
    message: 'Spreadsheet parsed successfully',
    data: result,
  });
});

export const selectImportWorksheet = asyncHandler(async (req, res) => {
  const jobId = jobIdParamSchema.parse(req.params.jobId);
  const { sheetName } = selectSheetSchema.parse(req.body);
  const result = await studentImportService.selectImportWorksheet(req.schoolId, jobId, sheetName);

  res.status(200).json({
    success: true,
    message: `Switched to worksheet '${sheetName}'`,
    data: result,
  });
});

export const resolveImportConfigurations = asyncHandler(async (req, res) => {
  const jobId = jobIdParamSchema.parse(req.params.jobId);
  const validatedBody = resolveConfigSchema.parse(req.body);
  const result = await studentImportService.resolveImportConfigurations(req.schoolId, jobId, validatedBody);

  res.status(200).json({
    success: true,
    message: 'School configurations resolved',
    data: result,
  });
});

export const validateImportData = asyncHandler(async (req, res) => {
  const jobId = jobIdParamSchema.parse(req.params.jobId);
  const validatedBody = validateImportSchema.parse(req.body);
  const result = await studentImportService.validateImportData(req.schoolId, jobId, validatedBody);

  res.status(200).json({
    success: true,
    message: result.canImport
      ? 'Validation completed successfully'
      : 'Validation completed with blocking configuration errors or no valid rows',
    data: result,
  });
});

export const executeImportJob = asyncHandler(async (req, res) => {
  const jobId = jobIdParamSchema.parse(req.params.jobId);
  const result = await studentImportService.startImportExecution(
    req.schoolId,
    jobId,
    req.user?.id,
    req.user?.role
  );

  res.status(202).json({
    success: true,
    message: 'Student bulk import started',
    data: result,
  });
});

export const getImportJobStatus = asyncHandler(async (req, res) => {
  const jobId = jobIdParamSchema.parse(req.params.jobId);
  const result = await studentImportService.getImportJobStatus(req.schoolId, jobId);

  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.status(200).json({
    success: true,
    message: 'Import job status retrieved',
    data: result,
  });
});

export const downloadImportReport = asyncHandler(async (req, res) => {
  const { jobId, type } = reportParamsSchema.parse(req.params);
  const { filename, content } = await studentImportService.buildImportReportCsv(
    req.schoolId,
    jobId,
    type
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(content);
});
