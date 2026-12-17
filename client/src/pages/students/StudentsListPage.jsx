import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Users,
  Plus,
  MoreVertical,
  Lock,
  Edit,
  Sparkles,
  UserCheck,
  UserX,
  Trash2,
  Receipt,
  Building,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useAcademicYear } from '../../hooks/useAcademicYear.js';
import { studentService } from '../../services/student.service.js';
import { academicService } from '../../services/academic.service.js';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Dropdown, DropdownItem, DropdownDivider } from '../../components/ui/Dropdown.jsx';
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from '../../components/ui/Table.jsx';
import { Pagination } from '../../components/ui/Pagination.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.jsx';
import { toast } from '../../components/ui/Toast.jsx';
import { usePermission } from '../../hooks/usePermission.js';
import { usePageHeader } from '../../context/PageHeaderContext.jsx';

import { StudentAvatar } from '../../components/students/StudentAvatar.jsx';
import { StudentStatusBadge } from '../../components/students/StudentStatusBadge.jsx';
import { StudentFiltersDrawer } from '../../components/students/StudentFiltersDrawer.jsx';
import { IndividualPromotionModal } from '../../components/students/IndividualPromotionModal.jsx';
import { StudentStatusModal } from '../../components/students/StudentStatusModal.jsx';
import { PhotoPreviewModal } from '../../components/students/PhotoPreviewModal.jsx';

const STUDENT_FILTERS_STORAGE_KEY = 'student_list_filters';

const EMPTY_FILTERS = {
  classId: '',
  sectionId: '',
  mediumId: '',
  streamId: '',
  residenceType: '',
  status: '',
};

const loadSavedStudentFilters = () => {
  try {
    const saved = localStorage.getItem(STUDENT_FILTERS_STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (err) {
    console.error('Failed loading saved student list filters:', err);
    return null;
  }
};

export const StudentsListPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedYear, selectedYearId, academicYears } = useAcademicYear();
  const { can } = usePermission();
  const { setHeaderInfo } = usePageHeader();

  const isLocked = Boolean(selectedYear?.isLocked);

  // Data States
  const [students, setStudents] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [highlightedStudentId, setHighlightedStudentId] = useState(null);

  // Setup Options
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [mediums, setMediums] = useState([]);
  const [streams, setStreams] = useState([]);

  // Search & Filter States (restored from localStorage if available)
  const savedFilterState = useMemo(loadSavedStudentFilters, []);
  const [searchTerm, setSearchTerm] = useState(() => savedFilterState?.searchTerm || '');
  const [debouncedSearch, setDebouncedSearch] = useState(() => savedFilterState?.searchTerm || '');
  const [filters, setFilters] = useState(() => ({
    classId: savedFilterState?.filters?.classId || '',
    sectionId: savedFilterState?.filters?.sectionId || '',
    mediumId: savedFilterState?.filters?.mediumId || '',
    streamId: savedFilterState?.filters?.streamId || '',
    residenceType: savedFilterState?.filters?.residenceType || '',
    status: savedFilterState?.filters?.status || '',
  }));
  const [page, setPage] = useState(() => savedFilterState?.page || 1);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);

  // Modal States
  const [selectedStudentForAction, setSelectedStudentForAction] = useState(null);
  const [activeModal, setActiveModal] = useState(null); // 'PROMOTE' | 'STATUS_CONFIRM' | 'DELETE_HARD'
  const [targetStatus, setTargetStatus] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [deleteFeedback, setDeleteFeedback] = useState(null);

  const canDeleteStudents = can('STUDENTS_DELETE') && !isLocked;

  // Stable Refresh Signal
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshStudents = useCallback(() => {
    setSelectedStudentIds([]);
    setRefreshKey((k) => k + 1);
  }, []);

  const closeModal = useCallback(() => {
    setActiveModal(null);
    setSelectedStudentForAction(null);
    setTargetStatus(null);
  }, []);

  // 1. Fetch Academic Setup Options Once on Mount
  useEffect(() => {
    Promise.allSettled([
      academicService.getClasses(),
      academicService.getSections(),
      academicService.getMediums(),
      academicService.getStreams(),
    ])
      .then(([clsRes, secRes, medRes, strRes]) => {
        if (clsRes.status === 'fulfilled' && clsRes.value?.success) setClasses(clsRes.value.data || []);
        if (secRes.status === 'fulfilled' && secRes.value?.success) setSections(secRes.value.data || []);
        if (medRes.status === 'fulfilled' && medRes.value?.success) setMediums(medRes.value.data || []);
        if (strRes.status === 'fulfilled' && strRes.value?.success) setStreams(strRes.value.data || []);
      })
      .catch((err) => {
        console.error('Failed loading academic setup options', err);
      });
  }, []);

  // 2. Debounce Search Input (350ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // 3. Continuously persist active filters, search, and page to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        STUDENT_FILTERS_STORAGE_KEY,
        JSON.stringify({ filters, searchTerm, page })
      );
    } catch (err) {
      console.error('Failed saving student list filters:', err);
    }
  }, [filters, searchTerm, page]);

  // 4. Fetch Students from Backend when parameters or refreshKey change
  useEffect(() => {
    if (!selectedYearId) return;
    let isCancelled = false;
    setLoading(true);

    const queryParams = {
      academicYearId: selectedYearId,
      page,
      limit: 20,
      search: debouncedSearch || undefined,
      classId: filters.classId || undefined,
      sectionId: filters.sectionId || undefined,
      mediumId: filters.mediumId || undefined,
      streamId: filters.streamId || undefined,
      residenceType: filters.residenceType || undefined,
      status: filters.status || undefined,
    };

    studentService
      .getStudents(queryParams)
      .then((res) => {
        if (!isCancelled && res?.success) {
          setStudents(res.data || []);
          if (res.pagination) {
            setPagination(res.pagination);
          }
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          toast.error(err?.message || 'Failed loading students list');
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedYearId, page, debouncedSearch, filters, refreshKey]);

  // 5. Handle new student navigation signal from AddStudentPage (runs once per added student)
  const handledNewStudentSignalRef = useRef(null);
  useEffect(() => {
    if (location.state?.newStudentAdded) {
      const signalKey = location.state.timestamp || location.state.createdStudentId || 'added';
      if (handledNewStudentSignalRef.current === signalKey) return;
      handledNewStudentSignalRef.current = signalKey;

      const createdId = location.state.createdStudentId;
      if (createdId) {
        setHighlightedStudentId(createdId);
        const timer = setTimeout(() => {
          setHighlightedStudentId(null);
        }, 8000);
        return () => clearTimeout(timer);
      }

      try {
        localStorage.removeItem(STUDENT_FILTERS_STORAGE_KEY);
      } catch (err) {
        console.error('Failed clearing student list filters:', err);
      }

      setFilters(EMPTY_FILTERS);
      setSearchTerm('');
      setDebouncedSearch('');
      setPage(1);
      setRefreshKey((k) => k + 1);

      try {
        window.history.replaceState({}, document.title);
      } catch {
        // Safe fallback
      }
    }
  }, [location.state]);

  // 6. Auto-refresh when tab gains focus or becomes visible
  useEffect(() => {
    const handleFocus = () => refreshStudents();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshStudents();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshStudents]);

  // 7. Synchronize global top header actions (stable dependencies avoid context re-render loops)
  useEffect(() => {
    setHeaderInfo({
      title: 'Students',
      icon: Users,
      actions: (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshStudents}
            icon={RefreshCw}
            className="h-8 text-xs px-2.5"
            title="Refresh student list"
          >
            Refresh
          </Button>
          {can('STUDENTS_PROMOTE') && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/app/students/promote')}
              icon={Sparkles}
              disabled={isLocked}
              className="h-8 text-xs px-3"
            >
              Bulk Promote
            </Button>
          )}
          {can('STUDENTS_CREATE') && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/app/students/import')}
                icon={Upload}
                disabled={isLocked}
                className="h-8 text-xs px-3"
              >
                <span className="hidden sm:inline">Import Students</span>
                <span className="sm:hidden">Import</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate('/app/students/new')}
                icon={Plus}
                disabled={isLocked}
                className="h-8 text-xs px-3"
              >
                Add Student
              </Button>
            </>
          )}
        </div>
      ),
    });

    return () => setHeaderInfo(null);
  }, [setHeaderInfo, navigate, can, isLocked, refreshStudents]);

  // Filter & Pagination Handlers
  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const handleResetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSearchTerm('');
    setDebouncedSearch('');
    setPage(1);
    try {
      localStorage.removeItem(STUDENT_FILTERS_STORAGE_KEY);
    } catch (err) {
      console.error('Failed clearing student list filters:', err);
    }
  };

  const activeFilterCount = useMemo(
    () => Object.values(filters).filter(Boolean).length,
    [filters]
  );

  // Status & Hard Delete Confirmation Handlers
  const handleStatusChangeClick = (student, newStatus) => {
    setSelectedStudentForAction(student);
    setTargetStatus(newStatus);
    setActiveModal('STATUS_CONFIRM');
  };

  const handleConfirmStatusChange = async (payload) => {
    if (!selectedStudentForAction || !targetStatus) return;
    setStatusUpdating(true);
    try {
      const res = await studentService.updateStudentStatus(
        selectedStudentForAction.id,
        payload || { status: targetStatus }
      );
      if (res?.data?.hostelExit?.isHosteler) {
        toast.success(`Student status updated to ${targetStatus} and hostel exit processed successfully`);
      } else {
        toast.success(`Student status updated to ${targetStatus}`);
      }
      refreshStudents();
    } catch (err) {
      toast.error(err?.message || 'Failed updating status');
    } finally {
      setStatusUpdating(false);
      closeModal();
    }
  };

  const handleDeleteStudentHard = async () => {
    if (!selectedStudentForAction) return;
    setStatusUpdating(true);
    setDeleteFeedback(null);
    try {
      const res = await studentService.deleteStudentHard(selectedStudentForAction.id);
      toast.success(res?.message || `Student '${selectedStudentForAction.name}' deleted successfully.`);
      refreshStudents();
    } catch (err) {
      const rawMsg = err?.message || 'Unable to delete student.';
      const friendlyMsg = rawMsg.toLowerCase().includes('financial payment receipts')
        ? `Cannot delete '${selectedStudentForAction.name}' because fee payments already exist. Mark the student as "Left" instead.`
        : rawMsg;
      toast.error(friendlyMsg);
      setDeleteFeedback({
        variant: 'error',
        title: `Could not delete ${selectedStudentForAction.name}`,
        message: friendlyMsg,
        items: [],
      });
    } finally {
      setStatusUpdating(false);
      closeModal();
    }
  };

  const toggleStudentSelection = (e, studentId) => {
    e.stopPropagation();
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const allCurrentPageSelected =
    students.length > 0 && students.every((s) => selectedStudentIds.includes(s.id));

  const toggleSelectAllOnPage = () => {
    if (allCurrentPageSelected) {
      const pageIds = new Set(students.map((s) => s.id));
      setSelectedStudentIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      const next = new Set(selectedStudentIds);
      students.forEach((s) => next.add(s.id));
      setSelectedStudentIds(Array.from(next));
    }
  };

  const handleBulkDeleteStudentsHard = async () => {
    if (selectedStudentIds.length === 0) return;
    setStatusUpdating(true);
    setDeleteFeedback(null);
    try {
      const res = await studentService.bulkDeleteStudentsHard(selectedStudentIds);
      const data = res?.data;
      if (data?.failedCount > 0) {
        const msg =
          data.deletedCount > 0
            ? `Deleted ${data.deletedCount} student(s). ${data.failedCount} student(s) could not be deleted.`
            : `Could not delete the selected ${data.failedCount} student(s).`;

        if (data.deletedCount > 0) {
          toast.info(msg);
        } else {
          toast.error(msg);
        }

        setDeleteFeedback({
          variant: data.deletedCount > 0 ? 'warning' : 'error',
          title: msg,
          message: 'Students with recorded fee payments cannot be permanently deleted. You can mark them as "Left" instead.',
          items: data.failed || [],
        });
      } else {
        toast.success(res?.message || `${data?.deletedCount || selectedStudentIds.length} student(s) deleted.`);
      }
      refreshStudents();
    } catch (err) {
      const friendlyMsg = err?.message || 'Unable to delete selected students.';
      toast.error(friendlyMsg);
      setDeleteFeedback({
        variant: 'error',
        title: 'Bulk delete failed',
        message: friendlyMsg,
        items: [],
      });
    } finally {
      setStatusUpdating(false);
      closeModal();
    }
  };

  const handlePhotoPreview = (e, student) => {
    if (student.photoUrl) {
      e.stopPropagation();
      setPreviewPhoto({
        photoUrl: student.photoUrl,
        name: student.name,
        admissionNo: student.admissionNo,
      });
    }
  };

  // Reusable Single-Source Student Actions Dropdown (shared across Desktop Table & Mobile Cards)
  const renderStudentActions = (item) => {
    const isEnrolledHostel = item.hostel?.enrolled;

    return (
      <Dropdown
        align="right"
        trigger={
          <button
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
            aria-label="Student options"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        }
      >
        <DropdownItem icon={Edit} onClick={() => navigate(`/app/students/${item.id}/edit`)}>
          Edit Student
        </DropdownItem>
        <DropdownItem icon={Receipt} onClick={() => navigate(`/app/students/${item.id}/ledger`)}>
          Manage Fees
        </DropdownItem>
        {isEnrolledHostel && (
          <DropdownItem icon={Building} onClick={() => navigate(`/app/students/${item.id}?tab=hostel`)}>
            Hostel Details
          </DropdownItem>
        )}
        {!isLocked && (
          <>
            {item.status !== 'GRADUATED' && item.status !== 'LEFT' && (
              <DropdownItem
                icon={Sparkles}
                onClick={() => {
                  setSelectedStudentForAction(item);
                  setActiveModal('PROMOTE');
                }}
              >
                Promote
              </DropdownItem>
            )}

            <DropdownDivider />

            {item.status === 'ACTIVE' && (
              <>
                <DropdownItem
                  icon={UserX}
                  danger
                  onClick={() => handleStatusChangeClick(item, 'LEFT')}
                >
                  Mark as LEFT
                </DropdownItem>
                <DropdownItem
                  icon={UserCheck}
                  onClick={() => handleStatusChangeClick(item, 'GRADUATED')}
                >
                  Mark as GRADUATED
                </DropdownItem>
              </>
            )}
            {item.status !== 'ACTIVE' && (
              <DropdownItem
                icon={UserCheck}
                onClick={() => handleStatusChangeClick(item, 'ACTIVE')}
              >
                Reactivate Student
              </DropdownItem>
            )}
            {can('STUDENTS_DELETE') && (
              <>
                <DropdownDivider />
                <DropdownItem
                  icon={Trash2}
                  danger
                  onClick={() => {
                    setSelectedStudentForAction(item);
                    setActiveModal('DELETE_HARD');
                  }}
                >
                  Delete
                </DropdownItem>
              </>
            )}
          </>
        )}
      </Dropdown>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Locked Academic Year Warning Banner */}
      {isLocked && (
        <Alert variant="warning" title="Academic Year Locked" icon={Lock}>
          {selectedYear?.name} is locked. Student enrollments for this historical academic year are read-only.
        </Alert>
      )}

      {/* Unified Search & Filter Toolbar */}
      <StudentFiltersDrawer
        isOpen={isFilterDrawerOpen}
        onClose={() => setIsFilterDrawerOpen(false)}
        onOpenMobileDrawer={() => setIsFilterDrawerOpen(true)}
        searchTerm={searchTerm}
        onSearchChange={(e) => {
          setSearchTerm(e.target.value);
          setPage(1);
        }}
        filters={filters}
        onChange={handleFilterChange}
        onReset={handleResetFilters}
        classes={classes}
        sections={sections}
        mediums={mediums}
        streams={streams}
        activeCount={activeFilterCount}
        totalStudents={pagination.total}
      />

      {/* Content Area: Table / Mobile Cards / Skeletons / EmptyState */}
      {deleteFeedback && (
        <Alert
          variant={deleteFeedback.variant}
          title={deleteFeedback.title}
          onClose={() => setDeleteFeedback(null)}
        >
          <p className="text-xs">{deleteFeedback.message}</p>
          {deleteFeedback.items?.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs list-disc list-inside">
              {deleteFeedback.items.slice(0, 10).map((f) => (
                <li key={f.studentId}>
                  <span className="font-medium">{f.name}</span>
                  {f.admissionNo ? ` (${f.admissionNo})` : ''}: {f.error}
                </li>
              ))}
              {deleteFeedback.items.length > 10 && (
                <li>...and {deleteFeedback.items.length - 10} more student(s)</li>
              )}
            </ul>
          )}
        </Alert>
      )}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
          <Skeleton height="36px" width="100%" />
          <Skeleton height="42px" width="100%" />
          <Skeleton height="42px" width="100%" />
          <Skeleton height="42px" width="100%" />
          <Skeleton height="42px" width="100%" />
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-2xs">
          {activeFilterCount > 0 || debouncedSearch ? (
            <EmptyState
              title="No students match your search"
              description="Try adjusting your search criteria or clearing active filters."
              actionText="Clear Filters"
              onAction={handleResetFilters}
            />
          ) : (
            <EmptyState
              icon={Users}
              title={`No students enrolled in ${selectedYear?.name || 'this academic year'}`}
              description={
                isLocked
                  ? 'No records exist for this locked year.'
                  : 'Add your first student or promote students from a previous academic year.'
              }
              actionText={!isLocked ? 'Add Student' : null}
              onAction={() => navigate('/app/students/new')}
            />
          )}
        </div>
      ) : (
        <>
          {canDeleteStudents && selectedStudentIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50/70">
              <div className="flex items-center gap-2 text-xs font-medium text-rose-900">
                <span>{selectedStudentIds.length} student(s) selected</span>
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="text-rose-700 hover:text-rose-900 underline font-normal"
                >
                  Clear
                </button>
              </div>
              <Button
                variant="danger"
                size="xs"
                icon={Trash2}
                onClick={() => setActiveModal('BULK_DELETE_HARD')}
              >
                Delete Selected ({selectedStudentIds.length})
              </Button>
            </div>
          )}

          {/* Desktop Table View (>= 768px) */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <Table minWidth="min-w-full">
              <TableHeader>
                <TableRow className="border-none">
                  {canDeleteStudents && (
                    <TableHead className="py-2 pl-3.5 pr-1 w-9 bg-slate-50/80 border-b border-slate-200">
                      <input
                        type="checkbox"
                        checked={allCurrentPageSelected}
                        onChange={toggleSelectAllOnPage}
                        aria-label="Select all students on page"
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                    </TableHead>
                  )}
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200">
                    Student
                  </TableHead>
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200">
                    Guardian
                  </TableHead>
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200">
                    Class & Stream
                  </TableHead>
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200">
                    Hostel
                  </TableHead>
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200 text-center">
                    Roll No
                  </TableHead>
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200 text-center">
                    Status
                  </TableHead>
                  <TableHead className="py-2 px-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/80 border-b border-slate-200 text-right">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map((item) => {
                  const e = item.enrollment || {};
                  const fatherName = item.fatherName || item.guardianName || '—';
                  const className = e.class?.name ? `Class ${e.class.name}` : 'Class N/A';
                  const sectionName = e.section?.name ? `(${e.section.name})` : '';
                  const streamName = e.stream?.name || null;
                  const mediumName = e.medium?.name || '—';
                  const hostelInfo = item.hostel;
                  const isHighlighted = item.id === highlightedStudentId;
                  const isLeft = item.status === 'LEFT' || e.status === 'LEFT';

                  return (
                    <TableRow
                      key={item.id}
                      className={`group cursor-pointer transition-colors border-b ${
                        isHighlighted
                          ? 'bg-emerald-50/80 hover:bg-emerald-100/70 ring-2 ring-emerald-500/50 border-emerald-200'
                          : isLeft
                          ? 'bg-rose-50/40 hover:bg-rose-100/60 border-rose-100/80'
                          : 'hover:bg-slate-50/70 border-slate-100'
                      }`}
                      onClick={() => navigate(`/app/students/${item.id}`)}
                    >
                      {canDeleteStudents && (
                        <TableCell
                          className="py-2 pl-3.5 pr-1 w-9"
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={selectedStudentIds.includes(item.id)}
                            onChange={(ev) => toggleStudentSelection(ev, item.id)}
                            aria-label={`Select ${item.name}`}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </TableCell>
                      )}
                      {/* STUDENT */}
                      <TableCell className={`py-2 px-3.5 ${isLeft ? 'border-l-4 border-l-rose-500 pl-2.5' : ''}`}>
                        <div className="flex items-center gap-2.5">
                          <StudentAvatar
                            name={item.name}
                            photoUrl={item.photoUrl}
                            size="sm"
                            className={isLeft ? 'ring-1.5 ring-rose-300' : ''}
                            onClick={(ev) => handlePhotoPreview(ev, item)}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className={`font-bold text-xs sm:text-sm transition-colors truncate ${
                                isLeft ? 'text-slate-900 group-hover:text-rose-700' : 'text-slate-900 group-hover:text-indigo-600'
                              }`}>
                                {item.name}
                              </span>
                              {isHighlighted && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-600 text-white tracking-wide uppercase animate-pulse">
                                  New
                                </span>
                              )}
                              {isLeft && (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-100 text-rose-700 border border-rose-200/80 uppercase tracking-wider shrink-0"
                                  title="Student has left the school"
                                >
                                  Left
                                </span>
                              )}
                            </div>
                            <div className={`text-[10px] font-mono tracking-tight ${isLeft ? 'text-rose-400 font-medium' : 'text-slate-400'}`}>
                              {item.admissionNo}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      {/* GUARDIAN */}
                      <TableCell className="py-2 px-3.5">
                        <div className="text-xs font-medium text-slate-800 truncate">
                          {fatherName}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {item.phone || '—'}
                        </div>
                      </TableCell>

                      {/* CLASS */}
                      <TableCell className="py-2 px-3.5">
                        <div className="text-xs font-semibold text-slate-800">
                          {className} {sectionName}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {streamName ? `${streamName} · ${mediumName}` : mediumName}
                        </div>
                      </TableCell>

                      {/* HOSTEL */}
                      <TableCell className="py-2 px-3.5">
                        {hostelInfo?.enrolled ? (
                          <div>
                            <span className="inline-block text-[10px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-100/80">
                              Resident
                            </span>
                            <div className="text-[9px] text-slate-400 mt-0.5">
                              Room {hostelInfo.roomNumber} · Bed {hostelInfo.bedNumber}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 font-normal">Day Scholar</span>
                        )}
                      </TableCell>

                      {/* ROLL NO */}
                      <TableCell className="py-2 px-3.5 text-center">
                        <span className="font-mono text-xs text-slate-600 font-medium">
                          {e.rollNumber ?? '—'}
                        </span>
                      </TableCell>

                      {/* STATUS */}
                      <TableCell className="py-2 px-3.5 text-center">
                        <StudentStatusBadge status={item.status} size="sm" />
                      </TableCell>

                      {/* ACTION */}
                      <TableCell className="py-2 px-3.5 text-right" onClick={(ev) => ev.stopPropagation()}>
                        {renderStudentActions(item)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Cards View (< 768px) */}
          <div className="md:hidden space-y-2.5">
            {students.map((item) => {
              const e = item.enrollment || {};
              const fatherName = item.fatherName || item.guardianName || '—';
              const hostelInfo = item.hostel;
              const isHighlighted = item.id === highlightedStudentId;
              const isLeft = item.status === 'LEFT' || e.status === 'LEFT';

              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-xl border shadow-2xs space-y-2.5 cursor-pointer transition-colors ${
                    isHighlighted
                      ? 'border-emerald-400 bg-emerald-50/40 ring-2 ring-emerald-500/40'
                      : isLeft
                      ? 'bg-rose-50/40 border-rose-200/80 hover:border-rose-300 border-l-4 border-l-rose-500'
                      : 'bg-white border-slate-200 hover:border-indigo-200'
                  }`}
                  onClick={() => navigate(`/app/students/${item.id}`)}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {canDeleteStudents && (
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.includes(item.id)}
                          onChange={(ev) => toggleStudentSelection(ev, item.id)}
                          onClick={(ev) => ev.stopPropagation()}
                          aria-label={`Select ${item.name}`}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                        />
                      )}
                      <StudentAvatar
                        name={item.name}
                        photoUrl={item.photoUrl}
                        size="sm"
                        className={isLeft ? 'ring-1.5 ring-rose-300' : ''}
                        onClick={(ev) => handlePhotoPreview(ev, item)}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 text-xs sm:text-sm truncate block">
                            {item.name}
                          </span>
                          {isHighlighted && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-600 text-white tracking-wide uppercase animate-pulse">
                              New
                            </span>
                          )}
                          {isLeft && (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-100 text-rose-700 border border-rose-200/80 uppercase tracking-wider shrink-0"
                              title="Student has left the school"
                            >
                              Left
                            </span>
                          )}
                        </div>
                        <p className={`text-[11px] font-mono ${isLeft ? 'text-rose-400 font-medium' : 'text-slate-500'}`}>{item.admissionNo}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(ev) => ev.stopPropagation()}>
                      <StudentStatusBadge status={item.status} size="sm" />
                      {renderStudentActions(item)}
                    </div>
                  </div>

                  <div className={`grid grid-cols-2 gap-2 text-xs p-2 rounded-lg border ${
                    isLeft ? 'bg-white/80 border-rose-100' : 'bg-slate-50/70 border-slate-100'
                  }`}>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Guardian</span>
                      <span className="font-medium text-slate-800 text-[11px] truncate block">{fatherName}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Class</span>
                      <span className="font-semibold text-slate-800 text-[11px]">
                        Class {e.class?.name || '—'} {e.section?.name ? `(${e.section.name})` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Hostel</span>
                      {hostelInfo?.enrolled ? (
                        <span className="font-semibold text-purple-700 text-[11px]">
                          Room {hostelInfo.roomNumber}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-normal text-[11px]">Day Scholar</span>
                      )}
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Roll No</span>
                      <span className="font-mono text-slate-700 text-[11px]">{e.rollNumber ?? '—'}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination Controls */}
          <div className="pt-1">
            <Pagination
              currentPage={page}
              totalPages={pagination.totalPages}
              onPageChange={(p) => setPage(p)}
              totalItems={pagination.total}
              itemsPerPage={pagination.limit}
            />
          </div>
        </>
      )}

      {/* Individual Promotion Modal */}
      {selectedStudentForAction && activeModal === 'PROMOTE' && (
        <IndividualPromotionModal
          isOpen={true}
          onClose={closeModal}
          student={selectedStudentForAction}
          sourceEnrollment={selectedStudentForAction.enrollment}
          academicYears={academicYears}
          classes={classes}
          mediums={mediums}
          sections={sections}
          streams={streams}
          onSuccess={refreshStudents}
        />
      )}

      {/* Student Status Modal with Automated Hostel Exit detection */}
      <StudentStatusModal
        isOpen={activeModal === 'STATUS_CONFIRM'}
        onClose={closeModal}
        onConfirm={handleConfirmStatusChange}
        student={selectedStudentForAction}
        targetStatus={targetStatus}
        loading={statusUpdating}
      />

      {/* Hard Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={activeModal === 'DELETE_HARD'}
        onClose={closeModal}
        onConfirm={handleDeleteStudentHard}
        title={`Hard Delete Student (${selectedStudentForAction?.name})`}
        message={`Are you sure you want to permanently hard-delete '${selectedStudentForAction?.name}' (Adm No: ${selectedStudentForAction?.admissionNo})? All initial registration records will be completely removed from the database.`}
        confirmText="Hard Delete Permanently"
        cancelText="Cancel"
        variant="danger"
        loading={statusUpdating}
        loadingText="Deleting..."
      />

      {/* Bulk Hard Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={activeModal === 'BULK_DELETE_HARD'}
        onClose={closeModal}
        onConfirm={handleBulkDeleteStudentsHard}
        title={`Hard Delete ${selectedStudentIds.length} Student(s)`}
        message={`Are you sure you want to permanently hard-delete ${selectedStudentIds.length} selected student(s)? Students with paid fee transactions or payment receipts will be automatically skipped for financial safety.`}
        confirmText={`Delete ${selectedStudentIds.length} Student(s)`}
        cancelText="Cancel"
        variant="danger"
        loading={statusUpdating}
        loadingText="Deleting..."
      />

      {/* Photo Preview Modal */}
      <PhotoPreviewModal
        isOpen={Boolean(previewPhoto)}
        onClose={() => setPreviewPhoto(null)}
        photoUrl={previewPhoto?.photoUrl}
        name={previewPhoto?.name}
        admissionNo={previewPhoto?.admissionNo}
      />
    </div>
  );
};

export default StudentsListPage;
