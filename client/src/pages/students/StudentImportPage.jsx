import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload,
  FileSpreadsheet,
  Download,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  Check,
  XCircle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Card, CardContent } from '../../components/ui/Card.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from '../../components/ui/Table.jsx';
import { toast } from '../../components/ui/Toast.jsx';
import { useAcademicYear } from '../../hooks/useAcademicYear.js';
import { usePageHeader } from '../../context/PageHeaderContext.jsx';
import { studentService } from '../../services/student.service.js';

const STEPS = [
  { id: 1, label: 'Upload' },
  { id: 2, label: 'Setup' },
  { id: 3, label: 'Review' },
  { id: 4, label: 'Import' },
];

const MANDATORY_FIELDS = [
  { key: 'name', label: 'Student Name', required: true },
  { key: 'guardianName', label: 'Guardian Name', required: true },
  { key: 'phone', label: 'Phone Number', required: true },
  { key: 'gender', label: 'Gender', required: true },
  { key: 'classId', label: 'Class', required: true },
  { key: 'mediumId', label: 'Medium', required: true },
];

const OPTIONAL_FIELDS = [
  { key: 'sectionId', label: 'Section', required: false },
  { key: 'rollNumber', label: 'Roll Number', required: false },
  { key: 'streamId', label: 'Stream', required: false },
  { key: 'admissionDate', label: 'Admission Date', required: false },
  { key: 'address', label: 'Address', required: false },
  { key: 'caste', label: 'Caste', required: false },
];

const ALL_FIELDS = [...MANDATORY_FIELDS, ...OPTIONAL_FIELDS];
const ALLOWED_EXT_REGEX = /\.(xls|xlsx|ods|csv)$/i;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const formatBytes = (bytes = 0) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const downloadSampleTemplate = () => {
  const headers = [
    'Student Name',
    'Guardian Name',
    'Phone Number',
    'Gender',
    'Class',
    'Medium',
    'Section',
    'Roll Number',
    'Stream',
    'Admission Date',
    'Address',
    'Caste',
  ];
  const sampleRows = [
    ['Aarav Sharma', 'Rajesh Sharma', '9876543210', 'Male', 'Class X', 'English', 'A', '1', '', '2026-04-05', '12 MG Road', 'UR'],
    ['Ananya Verma', 'Suresh Verma', '+91 98765-43211', 'Female', 'Class XI', 'English', 'A', '2', 'Science', '2026-04-06', '45 Civil Lines', 'OBC'],
  ];
  const csv = [headers.join(','), ...sampleRows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'student-import-template.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const StudentImportPage = () => {
  const navigate = useNavigate();
  const { setHeaderInfo } = usePageHeader();
  const { academicYears, selectedYearId } = useAcademicYear();
  const fileInputRef = useRef(null);
  const pollTimerRef = useRef(null);

  const [step, setStep] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [parsedFile, setParsedFile] = useState(null);
  const [importAcademicYearId, setImportAcademicYearId] = useState('');
  const [columnMapping, setColumnMapping] = useState({});
  const [configData, setConfigData] = useState(null);
  const [valueMappings, setValueMappings] = useState({
    classes: {},
    mediums: {},
    sections: {},
    streams: {},
  });
  const [validationResult, setValidationResult] = useState(null);
  const [previewTab, setPreviewTab] = useState('valid');
  const [showColumnMapping, setShowColumnMapping] = useState(false);
  const [jobStatus, setJobStatus] = useState(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const writableYears = (academicYears || []).filter((y) => !y.isLocked);
    const currentSelected = writableYears.find((y) => y.id === selectedYearId);
    const activeCurrent = writableYears.find((y) => y.isCurrent);
    setImportAcademicYearId(currentSelected?.id || activeCurrent?.id || writableYears[0]?.id || '');
  }, [academicYears, selectedYearId]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const handleLeavePage = useCallback(() => {
    if (jobStatus?.status === 'PROCESSING') {
      toast.info('Import is still running. Please wait until it finishes.');
      return;
    }
    navigate('/app/students');
  }, [jobStatus?.status, navigate]);

  useEffect(() => {
    setHeaderInfo({
      title: 'Import Students',
      subtitle: 'Upload a spreadsheet to auto-map columns, verify data, and import students.',
      actions: (
        <Button
          variant="outline"
          size="sm"
          icon={ArrowLeft}
          onClick={handleLeavePage}
          className="h-8 text-xs px-3"
        >
          Back to Students
        </Button>
      ),
    });
    return () => setHeaderInfo(null);
  }, [setHeaderInfo, handleLeavePage]);

  const handleFileUpload = async (file) => {
    if (!file) return;
    setErrorMsg('');

    if (!ALLOWED_EXT_REGEX.test(file.name)) {
      setErrorMsg('Unsupported file format. Please upload a .xls, .xlsx, .ods, or .csv file.');
      return;
    }
    if (file.size === 0) {
      setErrorMsg('The selected file is empty.');
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setErrorMsg('File size exceeds the 10 MB limit.');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    setBusy(true);
    try {
      const res = await studentService.parseImportFile(formData);
      const data = res.data;
      setParsedFile(data);
      setColumnMapping(data.suggestedMappings || {});
      setConfigData(null);
      setValidationResult(null);
      toast.success(`Loaded ${data.totalRows} row(s) from ${data.fileName}`);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to parse spreadsheet');
    } finally {
      setBusy(false);
    }
  };

  const handleSheetChange = async (sheetName) => {
    if (!parsedFile?.jobId || !sheetName) return;
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await studentService.selectImportWorksheet(parsedFile.jobId, sheetName);
      const data = res.data;
      setParsedFile(data);
      setColumnMapping(data.suggestedMappings || {});
      setConfigData(null);
      setValidationResult(null);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to switch worksheet');
    } finally {
      setBusy(false);
    }
  };

  const missingMandatoryCols = useMemo(
    () => MANDATORY_FIELDS.filter((f) => !columnMapping[f.key]),
    [columnMapping]
  );

  const usedHeadersMap = useMemo(() => {
    const map = new Map();
    ALL_FIELDS.forEach((f) => {
      if (columnMapping[f.key]) {
        map.set(columnMapping[f.key], f.key);
      }
    });
    return map;
  }, [columnMapping]);

  const handleMappingChange = (fieldKey, headerName) => {
    setColumnMapping((prev) => ({
      ...prev,
      [fieldKey]: headerName || '',
    }));
  };

  const runValidation = async (overrideValueMappings = null) => {
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await studentService.validateImportData(parsedFile.jobId, {
        academicYearId: importAcademicYearId,
        columnMapping,
        valueMappings: overrideValueMappings || valueMappings,
      });
      const data = res.data;
      setValidationResult(data);
      if (data.summary?.validRows > 0) {
        setPreviewTab('valid');
      } else if (data.summary?.duplicateRows > 0) {
        setPreviewTab('duplicates');
      } else {
        setPreviewTab('invalid');
      }
      setStep(3);
    } catch (err) {
      setErrorMsg(err.message || 'Validation failed');
    } finally {
      setBusy(false);
    }
  };

  const loadConfigResolution = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await studentService.resolveImportConfigurations(parsedFile.jobId, {
        academicYearId: importAcademicYearId,
        columnMapping,
      });
      const data = res.data;
      setConfigData(data);

      const buildInitial = (items = []) => {
        const obj = {};
        items.forEach((item) => {
          obj[item.rawValue] = item.matchedId || null;
        });
        return obj;
      };

      const initialMappings = {
        classes: buildInitial(data.resolutions?.classes),
        mediums: buildInitial(data.resolutions?.mediums),
        sections: buildInitial(data.resolutions?.sections),
        streams: buildInitial(data.resolutions?.streams),
      };
      setValueMappings(initialMappings);

      const hasUnmatchedRequired = ['classes', 'mediums', 'streams'].some((key) =>
        (data.resolutions?.[key] || []).some((item) => !item.matchedId)
      );

      if (!hasUnmatchedRequired) {
        await runValidation(initialMappings);
      } else {
        setShowColumnMapping(false);
        setStep(2);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to resolve school configurations');
    } finally {
      setBusy(false);
    }
  };

  const startExecution = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await studentService.executeImportJob(parsedFile.jobId);
      setJobStatus(res.data);
      setStep(4);

      pollTimerRef.current = setInterval(async () => {
        try {
          const statusRes = await studentService.getImportJobStatus(parsedFile.jobId);
          const statusData = statusRes.data;
          setJobStatus(statusData);
          if (statusData.status === 'COMPLETED' || statusData.status === 'FAILED') {
            stopPolling();
            if (statusData.status === 'COMPLETED') {
              toast.success(`Imported ${statusData.results?.summary?.importedCount || 0} student(s)`);
            }
          }
        } catch (pollErr) {
          stopPolling();
          setErrorMsg(pollErr.message || 'Lost connection while checking import progress');
        }
      }, 600);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to start import');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadReport = async (type) => {
    if (!parsedFile?.jobId) return;
    try {
      const blob = await studentService.downloadImportReport(parsedFile.jobId, type);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `student-import-${type}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message || 'Failed to download report');
    }
  };

  const handleNext = () => {
    setErrorMsg('');
    if (step === 1) {
      if (!parsedFile) {
        setErrorMsg('Please upload a valid spreadsheet file first.');
        return;
      }
      if (!importAcademicYearId) {
        setErrorMsg('No unlocked academic year is available. Please unlock or create an academic year first.');
        return;
      }
      if (missingMandatoryCols.length > 0) {
        setShowColumnMapping(true);
        setStep(2);
        return;
      }
      loadConfigResolution();
    } else if (step === 2) {
      if (missingMandatoryCols.length > 0) {
        setErrorMsg(`Map all required fields: ${missingMandatoryCols.map((f) => f.label).join(', ')}`);
        return;
      }
      if (!configData) {
        loadConfigResolution();
        return;
      }
      runValidation();
    }
  };

  const selectedAyObj = useMemo(
    () => (academicYears || []).find((y) => y.id === importAcademicYearId),
    [academicYears, importAcademicYearId]
  );

  return (
    <div className="w-full space-y-4">
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-5">
          {/* Step Navigation Rail */}
          <nav aria-label="Import steps" className="border-b border-slate-200 pb-3.5">
            <ol className="flex items-center justify-between gap-2 overflow-x-auto">
              {STEPS.map((s) => {
                const isActive = step === s.id;
                const isDone = step > s.id;
                return (
                  <li key={s.id} className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold tabular-nums ${
                        isActive
                          ? 'bg-indigo-600 text-white'
                          : isDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {isDone ? <Check className="w-3.5 h-3.5" /> : s.id}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        isActive
                          ? 'text-slate-900 font-semibold'
                          : isDone
                          ? 'text-slate-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {s.label}
                    </span>
                  </li>
                );
              })}
            </ol>
          </nav>

          {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

          {/* STEP 1: UPLOAD FILE */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Accepted formats: <span className="font-medium text-slate-900">.xls, .xlsx, .ods, .csv</span> (up to 10 MB, 5,000 rows).
                </p>
                <button
                  type="button"
                  onClick={downloadSampleTemplate}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download sample CSV
                </button>
              </div>

              {!parsedFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const dropped = e.dataTransfer?.files?.[0];
                    if (dropped) handleFileUpload(dropped);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border border-dashed rounded-lg py-14 px-6 text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-indigo-500 bg-indigo-50/40'
                      : 'border-slate-300 hover:border-slate-400 bg-slate-50/40'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xls,.xlsx,.ods,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                  {busy ? (
                    <div className="flex flex-col items-center gap-2.5">
                      <Spinner size="md" />
                      <p className="text-xs font-medium text-slate-600">Reading spreadsheet...</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5">
                      <Upload className="w-7 h-7 text-slate-400 mb-1" />
                      <p className="text-sm font-medium text-slate-800">
                        Drop your file here, or <span className="text-indigo-600">browse</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        Admission numbers are generated automatically and should not be included.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-200 bg-white">
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <FileSpreadsheet className="w-5 h-5 text-slate-500 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900">{parsedFile.fileName}</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {parsedFile.fileType} · {formatBytes(parsedFile.fileSize)} · {parsedFile.totalRows} rows · {parsedFile.headers?.length} columns
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setParsedFile(null);
                        setErrorMsg('');
                      }}
                    >
                      Replace file
                    </Button>
                  </div>

                  {parsedFile.sheetNames?.length > 1 && (
                    <div className="p-3.5 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                      <span className="text-xs font-medium text-slate-700 shrink-0">Worksheet:</span>
                      <div className="w-full sm:w-64">
                        <Select
                          size="sm"
                          value={parsedFile.selectedSheet}
                          onChange={(e) => handleSheetChange(e.target.value)}
                          disabled={busy}
                          options={parsedFile.sheetNames.map((name) => ({ value: name, label: name }))}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: SETUP (AUTO-MAPPED COLUMNS + SCHOOL CONFIG RESOLUTION) */}
          {step === 2 && (
            <div className="space-y-4">
              {configData && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600">
                    Some values in your file need to be matched to your school&apos;s setup. Unmatched sections are optional.
                  </p>

                  {[
                    { key: 'classes', title: 'Classes', records: configData.schoolConfig?.classes || [] },
                    { key: 'mediums', title: 'Mediums', records: configData.schoolConfig?.mediums || [] },
                    { key: 'streams', title: 'Streams (Required for XI–XII)', records: configData.schoolConfig?.streams || [] },
                    { key: 'sections', title: 'Sections (Optional)', records: configData.schoolConfig?.sections || [] },
                  ].map((group) => {
                    const items = configData.resolutions?.[group.key] || [];
                    if (items.length === 0) return null;

                    return (
                      <div key={group.key} className="rounded-lg border border-slate-200 overflow-hidden">
                        <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">{group.title}</span>
                          <span className="text-[11px] text-slate-500 tabular-nums">{items.length} value(s)</span>
                        </div>
                        <div className="divide-y divide-slate-100 bg-white">
                          {items.map((item) => {
                            const selectedId = valueMappings[group.key]?.[item.rawValue] || '';
                            return (
                              <div key={item.rawValue} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="min-w-0 flex items-center gap-2.5">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      selectedId
                                        ? 'bg-emerald-500'
                                        : group.key === 'sections'
                                        ? 'bg-slate-300'
                                        : 'bg-rose-500'
                                    }`}
                                  />
                                  <span className="text-xs font-medium text-slate-900">{item.rawValue}</span>
                                  <span className="text-[11px] text-slate-400 tabular-nums">({item.count} rows)</span>
                                </div>
                                <div className="w-full sm:w-64 shrink-0">
                                  <Select
                                    size="sm"
                                    value={selectedId}
                                    onChange={(e) =>
                                      setValueMappings((prev) => ({
                                        ...prev,
                                        [group.key]: {
                                          ...prev[group.key],
                                          [item.rawValue]: e.target.value || null,
                                        },
                                      }))
                                    }
                                  >
                                    <option value="">
                                      {group.key === 'sections' ? 'Ignore (no section)' : 'Unmatched'}
                                    </option>
                                    {group.records.map((rec) => (
                                      <option key={rec.id} value={rec.id}>
                                        {rec.name}
                                      </option>
                                    ))}
                                  </Select>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Collapsible Auto-Mapped Columns */}
              <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => setShowColumnMapping((v) => !v)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-100/70 transition-colors"
                >
                  <span>
                    Column Mappings{' '}
                    {missingMandatoryCols.length > 0 ? (
                      <span className="text-rose-600 font-semibold">
                        ({missingMandatoryCols.length} required missing)
                      </span>
                    ) : (
                      <span className="text-emerald-700">(Auto-mapped)</span>
                    )}
                  </span>
                  {showColumnMapping ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                </button>

                {(showColumnMapping || missingMandatoryCols.length > 0) && (
                  <div className="border-t border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Student Field</TableHead>
                          <TableHead>Spreadsheet Column</TableHead>
                          <TableHead className="hidden sm:table-cell">Sample</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {ALL_FIELDS.map((field) => {
                          const mappedCol = columnMapping[field.key] || '';
                          const sampleValues = mappedCol
                            ? (parsedFile?.sampleRows || [])
                                .map((r) => r.data?.[mappedCol])
                                .filter(Boolean)
                                .slice(0, 2)
                            : [];
                          const isMissing = field.required && !mappedCol;

                          return (
                            <TableRow key={field.key} className={isMissing ? 'bg-rose-50/30' : ''}>
                              <TableCell className="text-xs font-medium text-slate-800 whitespace-nowrap">
                                {field.label}
                                {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                              </TableCell>
                              <TableCell className="min-w-[180px] sm:w-64">
                                <Select
                                  size="sm"
                                  value={mappedCol}
                                  onChange={(e) => {
                                    handleMappingChange(field.key, e.target.value);
                                    setConfigData(null);
                                  }}
                                >
                                  <option value="">{field.required ? 'Select column...' : 'Skip'}</option>
                                  {(parsedFile?.headers || []).map((header) => {
                                    const usedBy = usedHeadersMap.get(header);
                                    const disabled = Boolean(usedBy && usedBy !== field.key);
                                    return (
                                      <option key={header} value={header} disabled={disabled}>
                                        {header}{disabled ? ' (in use)' : ''}
                                      </option>
                                    );
                                  })}
                                </Select>
                              </TableCell>
                              <TableCell className="hidden sm:table-cell text-xs text-slate-500 max-w-xs truncate">
                                {sampleValues.length > 0 ? sampleValues.join(', ') : '—'}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: SIMPLIFIED REVIEW */}
          {step === 3 && validationResult && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Importing into{' '}
                  <strong className="text-slate-900">
                    {selectedAyObj?.name || validationResult.academicYear?.name}
                  </strong>
                  {' · '}Admission numbers &amp; fees auto-generated
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowColumnMapping(false);
                    setStep(2);
                  }}
                  className="text-indigo-600 hover:text-indigo-700 font-medium"
                >
                  Adjust setup
                </button>
              </div>

              {validationResult.configurationErrors?.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-xs font-semibold text-rose-900">
                      Missing school configuration or active fee structure
                    </div>
                  </div>
                  <ul className="space-y-1 pl-6 text-xs text-rose-800 list-disc">
                    {validationResult.configurationErrors.map((err, idx) => (
                      <li key={idx}>
                        <span className="font-medium">{err.configType}: {err.value}</span> — {err.actionRequired}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Compact 3-Stat Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 rounded-lg border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500">Ready to Import</div>
                  <div className="text-base font-semibold text-emerald-700 tabular-nums">{validationResult.summary.validRows}</div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500">Duplicates Skipped</div>
                  <div className="text-base font-semibold text-amber-700 tabular-nums">{validationResult.summary.duplicateRows}</div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-slate-500">Invalid Rows</div>
                  <div className="text-base font-semibold text-rose-700 tabular-nums">{validationResult.summary.invalidRows}</div>
                </div>
              </div>

              {validationResult.summary.remainingCapacity !== null &&
                validationResult.summary.validRows > validationResult.summary.remainingCapacity && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Plan capacity: {validationResult.summary.remainingCapacity} remaining of {validationResult.summary.subscriptionLimit} active students. Rows beyond the limit will fail during import.
                    </span>
                  </div>
                )}

              {/* Simplified Preview Table */}
              <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
                <div className="flex items-center gap-4 px-3.5 border-b border-slate-200 bg-slate-50/60 overflow-x-auto">
                  {[
                    { id: 'valid', label: 'Ready', count: validationResult.summary.validRows },
                    { id: 'duplicates', label: 'Duplicates', count: validationResult.summary.duplicateRows },
                    { id: 'invalid', label: 'Invalid', count: validationResult.summary.invalidRows },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPreviewTab(t.id)}
                      className={`py-2 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
                        previewTab === t.id
                          ? 'border-indigo-600 text-indigo-600'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <span>{t.label}</span>
                      <span className="text-[11px] px-1.5 rounded-full bg-slate-200/70 text-slate-700 tabular-nums">
                        {t.count}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="max-h-[28rem] overflow-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Row</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Class</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(validationResult.preview?.[previewTab] || []).slice(0, 200).map((row) => (
                        <TableRow key={`${previewTab}-${row.rowNumber}`}>
                          <TableCell className="text-xs text-slate-400 tabular-nums w-12">{row.rowNumber}</TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium text-slate-900">{row.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono">{row.phone}</div>
                          </TableCell>
                          <TableCell className="text-xs text-slate-700">
                            {row.className} · {row.mediumName}
                            {row.sectionName && row.sectionName !== '—' ? ` (${row.sectionName})` : ''}
                          </TableCell>
                          <TableCell className="text-xs">
                            {previewTab === 'valid' && (
                              <span className="text-emerald-700 font-medium">Ready</span>
                            )}
                            {previewTab === 'duplicates' && (
                              <span className="text-amber-700">{row.reason}</span>
                            )}
                            {previewTab === 'invalid' && (
                              <div className="text-rose-700 space-y-0.5">
                                {(row.errors || []).map((e, i) => (
                                  <div key={i}>{e}</div>
                                ))}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                      {(validationResult.preview?.[previewTab] || []).length === 0 && (
                        <TableRow>
                          <TableCell colSpan={4} className="text-center py-8 text-xs text-slate-400">
                            No rows in this category.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: IMPORT PROGRESS & RESULTS */}
          {step === 4 && jobStatus && (
            <div className="space-y-4">
              {jobStatus.status === 'PROCESSING' && (
                <div className="p-5 rounded-lg border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 font-medium text-slate-800">
                      <Spinner size="sm" />
                      <span>Importing students...</span>
                    </div>
                    <span className="text-slate-500 tabular-nums">
                      {jobStatus.progress?.processed || 0} / {jobStatus.progress?.total || 0}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{
                        width: `${
                          jobStatus.progress?.total
                            ? Math.round((jobStatus.progress.processed / jobStatus.progress.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {jobStatus.status === 'FAILED' && (
                <Alert variant="error">
                  {jobStatus.error || 'An unexpected error occurred during import.'}
                </Alert>
              )}

              {jobStatus.status === 'COMPLETED' && jobStatus.results && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 rounded-lg border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500">Total Rows</div>
                      <div className="text-base font-semibold text-slate-900 tabular-nums">
                        {jobStatus.results.summary.totalSpreadsheetRows}
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500">Imported</div>
                      <div className="text-base font-semibold text-emerald-700 tabular-nums">
                        {jobStatus.results.summary.importedCount}
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500">Skipped Duplicates</div>
                      <div className="text-base font-semibold text-amber-700 tabular-nums">
                        {jobStatus.results.summary.skippedDuplicatesCount}
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <div className="text-[11px] text-slate-500">Failed / Invalid</div>
                      <div className="text-base font-semibold text-rose-700 tabular-nums">
                        {(jobStatus.results.summary.failedCount || 0) + (jobStatus.results.summary.invalidValidationCount || 0)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50/70">
                    <span className="text-xs font-medium text-slate-700">Download CSV reports</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="xs"
                        icon={Download}
                        onClick={() => handleDownloadReport('imported')}
                        disabled={jobStatus.results.importedRows.length === 0}
                      >
                        Imported ({jobStatus.results.importedRows.length})
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        icon={Download}
                        onClick={() => handleDownloadReport('skipped')}
                        disabled={jobStatus.results.skippedRows.length === 0}
                      >
                        Skipped ({jobStatus.results.skippedRows.length})
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        icon={Download}
                        onClick={() => handleDownloadReport('failed')}
                        disabled={
                          jobStatus.results.failedRows.length + jobStatus.results.invalidRows.length === 0
                        }
                      >
                        Failed ({jobStatus.results.failedRows.length + jobStatus.results.invalidRows.length})
                      </Button>
                    </div>
                  </div>

                  {jobStatus.results.importedRows.length > 0 && (
                    <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Row</TableHead>
                            <TableHead>Admission No</TableHead>
                            <TableHead>Student</TableHead>
                            <TableHead>Class / Med</TableHead>
                            <TableHead>Initial Fees</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {jobStatus.results.importedRows.slice(0, 100).map((r) => (
                            <TableRow key={r.studentId}>
                              <TableCell className="text-xs text-slate-400 tabular-nums">{r.rowNumber}</TableCell>
                              <TableCell className="text-xs font-mono font-medium text-slate-900">{r.admissionNo}</TableCell>
                              <TableCell className="text-xs font-medium text-slate-900">{r.name}</TableCell>
                              <TableCell className="text-xs text-slate-600">{r.className} / {r.mediumName}</TableCell>
                              <TableCell className="text-xs text-slate-700 tabular-nums">
                                {r.initialChargesCount} charge(s) · ₹{Number(r.initialTotalAmount || 0).toLocaleString('en-IN')}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Page Footer Actions */}
          <div className="pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
            {step === 4 ? (
              <>
                <span className="text-xs text-slate-500">
                  {jobStatus?.status === 'COMPLETED' || jobStatus?.status === 'FAILED'
                    ? 'Import complete.'
                    : 'Creating student records...'}
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleLeavePage}
                  disabled={jobStatus?.status !== 'COMPLETED' && jobStatus?.status !== 'FAILED'}
                  className="w-full sm:w-auto"
                >
                  {jobStatus?.status === 'COMPLETED' || jobStatus?.status === 'FAILED' ? 'Done' : 'Importing...'}
                </Button>
              </>
            ) : (
              <>
                <div className="flex items-center">
                  {step > 1 && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={ArrowLeft}
                      onClick={() => {
                        setErrorMsg('');
                        if (step === 3 && !configData) {
                          setStep(1);
                        } else {
                          setStep((s) => Math.max(1, s - 1));
                        }
                      }}
                      disabled={busy}
                      className="w-full sm:w-auto"
                    >
                      Back
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={handleLeavePage} disabled={busy}>
                    Cancel
                  </Button>
                  {step < 3 && (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={ArrowRight}
                      iconPosition="right"
                      onClick={handleNext}
                      loading={busy}
                      disabled={
                        (step === 1 && !parsedFile) ||
                        (step === 2 && missingMandatoryCols.length > 0)
                      }
                    >
                      {step === 2 ? 'Review & Validate' : 'Continue'}
                    </Button>
                  )}
                  {step === 3 && (
                    <>
                      <Button variant="outline" size="sm" icon={RefreshCw} onClick={() => runValidation()} loading={busy}>
                        Re-validate
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={startExecution}
                        loading={busy}
                        disabled={!validationResult?.canImport}
                      >
                        Import {validationResult?.summary?.validRows || 0} Student(s)
                      </Button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default StudentImportPage;
