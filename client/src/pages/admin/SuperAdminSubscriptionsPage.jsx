import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  Plus,
  Calendar,
  AlertTriangle,
  Edit2,
  Printer,
  CreditCard,
  Building2,
  Clock,
  CheckCircle2,
  XCircle,
  FileText,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react';
import { subscriptionService } from '../../services/subscriptionService.js';
import { adminService } from '../../services/adminService.js';
import { formatDate, getISTTodayString, getEffectiveSubscriptionStatus } from '../../utils/formatters.js';
import { calculateMonthlyPrice } from '../../utils/subscriptionUtils.js';
import { ModulePageHeader } from '../../components/ui/ModulePageHeader.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '../../components/ui/Table.jsx';
import { Input } from '../../components/ui/Input.jsx';
import { DatePicker } from '../../components/ui/DatePicker.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Pagination } from '../../components/ui/Pagination.jsx';
import { TableSkeleton } from '../../components/ui/Skeleton.jsx';

/**
 * Compact icon action button with styled hover micro-tooltip.
 */
const ActionIconButton = ({
  icon: Icon,
  label,
  onClick,
  variant = 'default',
  disabled = false,
}) => {
  const variantStyles = {
    default:
      'bg-white text-slate-600 border-slate-200/90 hover:text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300',
    blue:
      'bg-white text-slate-600 border-slate-200/90 hover:text-blue-600 hover:bg-blue-50 hover:border-blue-300',
    emerald:
      'bg-white text-slate-600 border-slate-200/90 hover:text-emerald-600 hover:bg-emerald-50 hover:border-emerald-300',
    danger:
      'bg-rose-50/70 text-rose-600 border-rose-200/90 hover:text-rose-700 hover:bg-rose-100 hover:border-rose-300',
  };

  return (
    <div className="relative group/tip inline-flex">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        title={label}
        aria-label={label}
        className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-all duration-150 shadow-2xs hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 active:scale-95 disabled:opacity-50 disabled:pointer-events-none cursor-pointer ${
          variantStyles[variant] || variantStyles.default
        }`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" />
      </button>

      {/* Floating Micro-Tooltip */}
      <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white opacity-0 shadow-md transition-opacity duration-150 group-hover/tip:opacity-100 z-30 tracking-tight">
        {label}
        <span className="absolute top-full left-1/2 -translate-x-1/2 -mt-0.5 border-4 border-transparent border-t-slate-900" />
      </span>
    </div>
  );
};

export const SuperAdminSubscriptionsPage = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('requests'); // 'requests' | 'running'
  const [requests, setRequests] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [schools, setSchools] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0 });

  // Action Modals
  const [rejectingPayment, setRejectingPayment] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');

  const [extendingSub, setExtendingSub] = useState(null);
  const [addDays, setAddDays] = useState(30);
  const [extensionReason, setExtensionReason] = useState('');

  const [expiringSub, setExpiringSub] = useState(null);
  const [expirationReason, setExpirationReason] = useState('');

  // Edit Subscription & Capacity State
  const [editingSub, setEditingSub] = useState(null);
  const [editSubForm, setEditSubForm] = useState({
    maxStudentLimit: '',
    finalPrice: '',
    endDate: '',
    status: 'ACTIVE',
    remarks: '',
  });

  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    schoolId: '',
    planId: '',
    durationMonths: '12',
    startDate: '',
    endDate: '',
    amount: '',
    maxStudentLimit: '',
    isEnterprise: false,
    paymentMethod: 'CASH',
    referenceNumber: '',
    remarks: '',
    isComplimentary: false,
    complimentaryReason: '',
  });

  const [submittingAction, setSubmittingAction] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      if (activeTab === 'requests') {
        const res = await subscriptionService.adminListPendingPayments({
          page: pagination.page,
          limit: pagination.limit,
          status: statusFilter || undefined,
          search,
        });
        if (res.success) {
          setRequests(res.data || []);
          if (res.pagination) setPagination(res.pagination);
        }
      } else {
        const res = await subscriptionService.adminListSubscriptions({
          page: pagination.page,
          limit: pagination.limit,
          status: statusFilter || undefined,
          search,
        });
        if (res.success) {
          setSubscriptions(res.data || []);
          if (res.pagination) setPagination(res.pagination);
        }
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to fetch subscription records' });
    } finally {
      setLoading(false);
    }
  }, [activeTab, pagination.limit, pagination.page, search, statusFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const loadSchoolsAndPlans = async () => {
    try {
      const [schRes, planRes] = await Promise.all([
        adminService.listSchools({ limit: 100 }),
        subscriptionService.adminListPlans(),
      ]);
      if (schRes.success) setSchools(schRes.data.items || schRes.data || []);
      if (planRes.success) setPlans(planRes.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const handleOpenManualModal = () => {
    loadSchoolsAndPlans();
    setManualForm({
      schoolId: '',
      planId: '',
      durationMonths: '12',
      startDate: getISTTodayString(),
      endDate: '',
      amount: '',
      maxStudentLimit: '',
      isEnterprise: false,
      paymentMethod: 'CASH',
      referenceNumber: '',
      remarks: '',
      isComplimentary: false,
      complimentaryReason: '',
    });
    setIsManualModalOpen(true);
  };

  const handleApprove = async (paymentId) => {
    setSubmittingAction(true);
    try {
      const res = await subscriptionService.adminApprovePayment(paymentId);
      if (res.success) {
        setToast({ type: 'success', message: 'Subscription request approved and activated!' });
        fetchData();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to approve request.' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    if (!rejectionReason.trim()) {
      setToast({ type: 'danger', message: 'Rejection reason is mandatory.' });
      return;
    }

    setSubmittingAction(true);
    try {
      const res = await subscriptionService.adminRejectPayment(rejectingPayment.id, rejectionReason.trim());
      if (res.success) {
        setToast({ type: 'success', message: 'Subscription request rejected.' });
        setRejectingPayment(null);
        setRejectionReason('');
        fetchData();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to reject request.' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleExtendSubmit = async (e) => {
    e.preventDefault();
    if (!extensionReason.trim()) {
      setToast({ type: 'danger', message: 'Extension reason is mandatory.' });
      return;
    }

    setSubmittingAction(true);
    try {
      const res = await subscriptionService.adminExtendSubscription(extendingSub.id, {
        addDays: Number(addDays),
        reason: extensionReason.trim(),
      });
      if (res.success) {
        setToast({ type: 'success', message: 'Subscription duration extended.' });
        setExtendingSub(null);
        setExtensionReason('');
        fetchData();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to extend subscription.' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleExpireSubmit = async (e) => {
    e.preventDefault();
    if (!expiringSub) return;
    setSubmittingAction(true);
    try {
      const res = await subscriptionService.adminExpireSubscription(expiringSub.id, expirationReason.trim() || null);
      if (res.success) {
        setToast({ type: 'success', message: 'Subscription manually expired successfully.' });
        setExpiringSub(null);
        setExpirationReason('');
        fetchData();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to expire subscription' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleEditSubSubmit = async (e) => {
    e.preventDefault();
    if (!editingSub) return;
    setSubmittingAction(true);
    try {
      const res = await subscriptionService.adminUpdateSubscriptionDetails(editingSub.id, editSubForm);
      if (res.success) {
        setToast({ type: 'success', message: 'Subscription capacity & details updated successfully.' });
        setEditingSub(null);
        fetchData();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to update subscription' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualForm.schoolId) {
      setToast({ type: 'danger', message: 'Please select a school.' });
      return;
    }

    setSubmittingAction(true);
    try {
      const res = await subscriptionService.adminCreateManualSubscription(manualForm);
      if (res.success) {
        setToast({ type: 'success', message: 'Manual subscription assigned successfully.' });
        setIsManualModalOpen(false);
        if (res.data?.id) {
          navigate(`/admin/subscriptions/${res.data.id}/invoice`);
        } else {
          fetchData();
        }
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to assign manual subscription.' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const formatCurrency = (val) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val || 0);

  return (
    <div className="space-y-5">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      <ModulePageHeader
        title="Subscriptions Management"
        description="Review tenant payment requests, oversee running subscriptions, adjust capacities, and issue invoices."
        actions={
          <Button variant="primary" size="sm" icon={Plus} onClick={handleOpenManualModal}>
            Assign Subscription
          </Button>
        }
      />

      {/* Tabs Header */}
      <div className="border-b border-slate-200 flex items-center gap-3 sm:gap-6 text-xs font-bold tab-scroll-container overflow-x-auto whitespace-nowrap scrollbar-none pb-0.5">
        <button
          onClick={() => {
            setActiveTab('requests');
            setStatusFilter('');
            setPagination((p) => ({ ...p, page: 1 }));
          }}
          className={`pb-3 text-xs font-bold transition-all shrink-0 cursor-pointer ${
            activeTab === 'requests'
              ? 'border-b-2 border-indigo-600 text-indigo-700 font-extrabold'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <span>Subscription Requests</span>
          {requests.length > 0 && activeTab === 'requests' && (
            <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] bg-indigo-50 text-indigo-700 font-mono font-bold">
              {pagination.total || requests.length}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab('running');
            setStatusFilter('');
            setPagination((p) => ({ ...p, page: 1 }));
          }}
          className={`pb-3 text-xs font-bold transition-all shrink-0 cursor-pointer ${
            activeTab === 'running'
              ? 'border-b-2 border-indigo-600 text-indigo-700 font-extrabold'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <span>Running Subscriptions</span>
          {subscriptions.length > 0 && activeTab === 'running' && (
            <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-50 text-emerald-700 font-mono font-bold">
              {pagination.total || subscriptions.length}
            </span>
          )}
        </button>
      </div>

      {/* Search & Filter Controls */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 flex flex-col sm:flex-row items-center gap-3 shadow-2xs">
        <div className="w-full sm:flex-1">
          <Input
            placeholder="Search school name, tenant code, reference..."
            icon={Search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="w-full sm:w-56">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {activeTab === 'requests' ? (
              <>
                <option value="PENDING">Pending Approval</option>
                <option value="PAID">Approved / Paid</option>
                <option value="REJECTED">Rejected</option>
              </>
            ) : (
              <>
                <option value="ACTIVE">Active</option>
                <option value="EXPIRED">Expired</option>
                <option value="SUSPENDED">Suspended</option>
              </>
            )}
          </Select>
        </div>

        <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchData}>
          Refresh
        </Button>
      </div>

      {/* Requests Table View */}
      {loading ? (
        <TableSkeleton rows={6} cols={7} />
      ) : activeTab === 'requests' ? (
        <>
          <Table minWidth="min-w-[850px]">
            <TableHeader>
              <TableRow>
                <TableHead>School & Code</TableHead>
                <TableHead>Requested Plan</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Request Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Payment Method</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-slate-400 text-xs">
                    No subscription requests found matching filter criteria.
                  </TableCell>
                </TableRow>
              ) : (
                requests.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-bold text-slate-900">
                      <span>{p.schoolName}</span>
                      <span className="text-[10px] text-slate-400 font-mono block font-semibold">{p.schoolCode}</span>
                    </TableCell>

                    <TableCell className="font-semibold text-slate-800 text-xs">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-bold">
                        {p.planName}
                      </span>
                    </TableCell>

                    <TableCell className="font-black text-emerald-600 font-mono text-xs">
                      {formatCurrency(p.amount)}
                    </TableCell>

                    <TableCell className="text-xs font-mono text-slate-500">
                      {formatDate(p.requestedAt)}
                    </TableCell>

                    <TableCell>
                      <Badge variant={p.status === 'PENDING' ? 'warning' : p.status === 'PAID' ? 'success' : 'danger'}>
                        {p.status}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-xs font-medium text-slate-700">
                      <span className="font-mono text-[11px] font-semibold text-slate-800">{p.paymentMethod}</span>
                      <span className="text-slate-400 text-[10px] block font-mono">{p.status}</span>
                    </TableCell>

                    <TableCell className="text-right">
                      {p.status === 'PENDING' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="success"
                            size="sm"
                            disabled={submittingAction}
                            onClick={() => handleApprove(p.id)}
                          >
                            Approve
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-rose-600 hover:bg-rose-50 border-rose-200"
                            disabled={submittingAction}
                            onClick={() => setRejectingPayment(p)}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400 font-mono">-</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          <Pagination
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            onPageChange={(pg) => setPagination((prev) => ({ ...prev, page: pg }))}
          />
        </>
      ) : (
        /* Running Subscriptions View */
        <>
          <Table minWidth="min-w-[1050px]">
            <TableHeader>
              <TableRow>
                <TableHead>School</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Student Limit</TableHead>
                <TableHead>Start Date</TableHead>
                <TableHead>Expiry Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subscriptions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-12 text-slate-400 text-xs">
                    No active running subscriptions found.
                  </TableCell>
                </TableRow>
              ) : (
                subscriptions.map((s) => {
                  const effectiveStatus = getEffectiveSubscriptionStatus(s.status, s.endDate);
                  return (
                  <TableRow key={s.id}>
                    <TableCell className="font-bold text-slate-900">
                      <span>{s.schoolName}</span>
                      <span className="text-[10px] text-slate-400 font-mono block font-semibold">{s.schoolCode}</span>
                    </TableCell>

                    <TableCell className="font-semibold text-slate-800 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900">{s.planName}</span>
                        {s.isEnterprise && (
                          <span className="px-1.5 py-0.5 text-[9px] font-black bg-purple-100 text-purple-800 rounded border border-purple-200 uppercase">
                            ENTERPRISE
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="text-xs text-slate-600 font-medium">
                      {s.duration}
                    </TableCell>

                    <TableCell className="text-xs font-mono">
                      {s.maxStudentLimit ? (
                        <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 text-[11px]">
                          {s.maxStudentLimit} Students
                        </span>
                      ) : (
                        <span className="text-slate-500 font-medium">Unlimited</span>
                      )}
                    </TableCell>

                    <TableCell className="text-xs font-mono text-slate-500">
                      {formatDate(s.startDate)}
                    </TableCell>

                    <TableCell className="text-xs font-mono text-slate-500">
                      {formatDate(s.endDate, 'N/A (Expired)')}
                    </TableCell>

                    <TableCell>
                      <Badge
                        variant={
                          effectiveStatus === 'ACTIVE'
                            ? 'success'
                            : effectiveStatus === 'SUSPENDED'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {effectiveStatus}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right font-black text-slate-900 font-mono text-xs">
                      {formatCurrency(s.finalPrice)}
                    </TableCell>

                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <ActionIconButton
                          icon={Printer}
                          label="Invoice"
                          variant="default"
                          onClick={() => navigate(`/admin/subscriptions/${s.id}/invoice`)}
                        />
                        <ActionIconButton
                          icon={Edit2}
                          label="Edit"
                          variant="blue"
                          onClick={() => {
                            setEditingSub(s);
                            setEditSubForm({
                              maxStudentLimit: s.maxStudentLimit !== null && s.maxStudentLimit !== undefined ? String(s.maxStudentLimit) : '',
                              finalPrice: s.finalPrice !== null && s.finalPrice !== undefined ? String(s.finalPrice) : '',
                              endDate: s.endDate ? new Date(s.endDate).toISOString().split('T')[0] : '',
                              status: effectiveStatus || 'ACTIVE',
                              remarks: s.remarks || '',
                            });
                          }}
                        />
                        {effectiveStatus === 'ACTIVE' && (
                          <ActionIconButton
                            icon={AlertTriangle}
                            label="Expire"
                            variant="danger"
                            onClick={() => {
                              setExpiringSub(s);
                              setExpirationReason('');
                            }}
                          />
                        )}
                        <ActionIconButton
                          icon={Calendar}
                          label="Extend"
                          variant="emerald"
                          onClick={() => {
                            setExtendingSub(s);
                            setAddDays(30);
                            setExtensionReason('');
                          }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
              )}
            </TableBody>
          </Table>

          <Pagination
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            onPageChange={(pg) => setPagination((prev) => ({ ...prev, page: pg }))}
          />
        </>
      )}

      {/* Reject Payment Request Modal */}
      {rejectingPayment && (
        <Modal isOpen={Boolean(rejectingPayment)} onClose={() => setRejectingPayment(null)} title="Reject Subscription Request">
          <form onSubmit={handleRejectSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <span className="font-bold text-slate-900">{rejectingPayment.schoolName}</span> &mdash;{' '}
              <span className="font-medium text-slate-600">{rejectingPayment.planName} ({formatCurrency(rejectingPayment.amount)})</span>
            </div>

            <Input
              label="Rejection Reason *"
              placeholder="e.g. Reference number unverifiable or payment incomplete"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              required
            />

            <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setRejectingPayment(null)} disabled={submittingAction}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" className="bg-rose-600 hover:bg-rose-700" loading={submittingAction}>
                Confirm Rejection
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Extend Subscription Modal */}
      {extendingSub && (
        <Modal isOpen={Boolean(extendingSub)} onClose={() => setExtendingSub(null)} title="Extend Subscription Duration">
          <form onSubmit={handleExtendSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <span className="font-bold text-slate-900 block">{extendingSub.schoolName}</span>
              <span className="text-slate-500 font-mono text-[11px] block mt-0.5">
                Current Expiry: {formatDate(extendingSub.endDate)}
              </span>
            </div>

            <Input
              label="Extend By Days *"
              type="number"
              min="1"
              max="365"
              value={addDays}
              onChange={(e) => setAddDays(e.target.value)}
              required
            />

            <Input
              label="Extension Reason *"
              placeholder="e.g. Special promotional extension granted"
              value={extensionReason}
              onChange={(e) => setExtensionReason(e.target.value)}
              required
            />

            <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setExtendingSub(null)} disabled={submittingAction}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submittingAction}>
                Apply Extension
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Expire Subscription Modal */}
      {expiringSub && (
        <Modal isOpen={Boolean(expiringSub)} onClose={() => setExpiringSub(null)} title="Expire Subscription">
          <form onSubmit={handleExpireSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3.5 rounded-xl leading-relaxed">
              <strong>Warning:</strong> Are you sure you want to manually expire the active subscription for{' '}
              <strong>{expiringSub.schoolName}</strong>?
              <br />
              This action immediately sets status to <strong>EXPIRED</strong>, clears end date, and restricts school operations.
            </div>

            <Input
              label="Reason for Expiration (Optional)"
              placeholder="e.g. Non-payment / Policy violation / Admin request"
              value={expirationReason}
              onChange={(e) => setExpirationReason(e.target.value)}
            />

            <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setExpiringSub(null)} disabled={submittingAction}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" className="bg-rose-600 hover:bg-rose-700 text-white" loading={submittingAction}>
                Confirm Expire Subscription
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Assign Subscription Modal */}
      {isManualModalOpen && (
        <Modal isOpen={isManualModalOpen} onClose={() => setIsManualModalOpen(false)} title="Assign Subscription / Enterprise Plan">
          <form onSubmit={handleManualSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <span className="font-bold text-slate-900 block">Super Admin Direct Assignment</span>
              <span className="text-slate-500">Assign standard plans or custom Enterprise plans with custom duration, price, and student capacity limits.</span>
            </div>

            <Select
              label="Select School *"
              value={manualForm.schoolId}
              onChange={(e) => setManualForm({ ...manualForm, schoolId: e.target.value })}
              required
            >
              <option value="">-- Select School --</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </Select>

            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Subscription Plan"
                value={manualForm.planId}
                onChange={(e) => {
                  const sel = plans.find((p) => p.id === e.target.value);
                  let autoMonths = manualForm.durationMonths;
                  if (sel && !sel.isEnterprise && sel.type !== 'ENTERPRISE') {
                    if (sel.durationUnit === 'YEAR') {
                      autoMonths = String((sel.durationValue || 1) * 12);
                    } else if (sel.durationUnit === 'MONTH') {
                      autoMonths = String(sel.durationValue || 1);
                    } else if (sel.type === 'MONTHLY') autoMonths = '1';
                    else if (sel.type === 'QUARTERLY') autoMonths = '3';
                    else if (sel.type === 'HALFYEARLY') autoMonths = '6';
                    else if (sel.type === 'YEARLY') autoMonths = '12';
                  }
                  setManualForm((prev) => ({
                    ...prev,
                    planId: e.target.value,
                    durationMonths: autoMonths,
                    amount: sel ? String(sel.finalPrice) : prev.amount,
                    maxStudentLimit: sel && sel.maxStudentLimit ? String(sel.maxStudentLimit) : prev.maxStudentLimit,
                    isEnterprise: sel ? Boolean(sel.isEnterprise) : prev.isEnterprise,
                  }));
                }}
              >
                <option value="">-- Custom / Enterprise Plan --</option>
                {plans.map((p) => {
                  const mPrice = calculateMonthlyPrice(p);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatCurrency(p.finalPrice)}{mPrice > 0 ? ` - ${formatCurrency(mPrice)}/mo` : ''})
                    </option>
                  );
                })}
              </Select>

              <Select
                label="Duration (Months) *"
                value={manualForm.durationMonths}
                onChange={(e) => setManualForm({ ...manualForm, durationMonths: e.target.value })}
              >
                <option value="1">1 Month</option>
                <option value="3">3 Months</option>
                <option value="6">6 Months</option>
                <option value="12">12 Months (1 Year)</option>
                <option value="24">24 Months (2 Years)</option>
                <option value="36">36 Months (3 Years)</option>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Final Price (₹) *"
                type="number"
                min="0"
                placeholder="e.g. 25000"
                value={manualForm.amount}
                onChange={(e) => setManualForm({ ...manualForm, amount: e.target.value })}
                required
              />

              <Input
                label="Max Active Student Limit"
                type="number"
                min="1"
                placeholder="e.g. 1000 (Empty = Unlimited)"
                value={manualForm.maxStudentLimit}
                onChange={(e) => setManualForm({ ...manualForm, maxStudentLimit: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <DatePicker
                label="Start Date"
                value={manualForm.startDate}
                onChange={(val) => setManualForm({ ...manualForm, startDate: val })}
              />
              <Select
                label="Payment Method"
                value={manualForm.paymentMethod}
                onChange={(e) => setManualForm({ ...manualForm, paymentMethod: e.target.value })}
              >
                <option value="CASH">CASH</option>
                <option value="UPI">UPI</option>
                <option value="OTHER">OTHER</option>
              </Select>
            </div>

            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer bg-purple-50/60 p-3 rounded-xl border border-purple-200">
              <input
                type="checkbox"
                checked={manualForm.isEnterprise}
                onChange={(e) => setManualForm({ ...manualForm, isEnterprise: e.target.checked })}
                className="rounded border-purple-300 text-purple-600 focus:ring-purple-500 w-4 h-4"
              />
              <div>
                <span className="font-bold text-purple-950 block">Enterprise Custom Plan</span>
                <span className="text-[10px] text-purple-700 font-normal">Flag this subscription as an Enterprise custom tier for this school.</span>
              </div>
            </label>

            <Input
              label="Remarks / Enterprise Notes"
              placeholder="e.g. Special Enterprise agreement contract details..."
              value={manualForm.remarks}
              onChange={(e) => setManualForm({ ...manualForm, remarks: e.target.value })}
            />

            <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsManualModalOpen(false)} disabled={submittingAction}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submittingAction}>
                Assign Subscription
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Edit Subscription Capacity Modal */}
      {editingSub && (
        <Modal isOpen={Boolean(editingSub)} onClose={() => setEditingSub(null)} title={`Edit Subscription & Capacity — ${editingSub.schoolName}`}>
          <form onSubmit={handleEditSubSubmit} autoComplete="off" className="space-y-4 text-xs font-sans">
            <div className="bg-indigo-50/70 p-3.5 rounded-xl border border-indigo-100 text-indigo-900">
              <span className="font-bold block">Super Admin Direct Capacity Override</span>
              <span className="text-indigo-700">Update maximum student capacity, price, status, or expiry date for {editingSub.schoolName}.</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Max Active Student Limit"
                type="number"
                min="1"
                placeholder="e.g. 500 (Empty = Unlimited)"
                value={editSubForm.maxStudentLimit}
                onChange={(e) => setEditSubForm({ ...editSubForm, maxStudentLimit: e.target.value })}
              />

              <Input
                label="Subscription Price (₹)"
                type="number"
                min="0"
                placeholder="e.g. 15000"
                value={editSubForm.finalPrice}
                onChange={(e) => setEditSubForm({ ...editSubForm, finalPrice: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <DatePicker
                label="Expiry Date"
                value={editSubForm.endDate}
                onChange={(val) => setEditSubForm({ ...editSubForm, endDate: val })}
              />

              <Select
                label="Subscription Status"
                value={editSubForm.status}
                onChange={(e) => setEditSubForm({ ...editSubForm, status: e.target.value })}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="EXPIRED">EXPIRED</option>
              </Select>
            </div>

            <Input
              label="Remarks / Capacity Adjustment Notes"
              placeholder="e.g. Adjusted capacity per admin request..."
              value={editSubForm.remarks}
              onChange={(e) => setEditSubForm({ ...editSubForm, remarks: e.target.value })}
            />

            <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingSub(null)} disabled={submittingAction}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submittingAction}>
                Save Capacity & Details
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
