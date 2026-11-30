import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Edit2, Trash2, RefreshCw, Copy, Users, Power, Package, Check, Sparkles, AlertCircle } from 'lucide-react';
import { subscriptionService } from '../../services/subscriptionService.js';
import { calculateMonthlyPrice } from '../../utils/subscriptionUtils.js';
import { ModulePageHeader } from '../../components/ui/ModulePageHeader.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '../../components/ui/Table.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { TableSkeleton } from '../../components/ui/Skeleton.jsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.jsx';

export const SuperAdminPlansPage = () => {
  const navigate = useNavigate();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');

  // Delete Plan Confirmation State
  const [deletingPlan, setDeletingPlan] = useState(null);
  const [submittingDelete, setSubmittingDelete] = useState(false);

  const fetchPlans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await subscriptionService.adminListPlans();
      if (res.success && res.data) {
        let list = res.data;
        if (statusFilter === 'ACTIVE') {
          list = list.filter((p) => p.isActive);
        } else if (statusFilter === 'INACTIVE') {
          list = list.filter((p) => !p.isActive);
        }
        setPlans(list);
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to fetch subscription plans' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchPlans();
  }, [fetchPlans]);

  const handleToggleStatus = async (plan) => {
    try {
      const res = await subscriptionService.adminTogglePlanStatus(plan.id, !plan.isActive);
      if (res.success) {
        setToast({ type: 'success', message: `Plan ${!plan.isActive ? 'activated' : 'deactivated'} successfully` });
        fetchPlans();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to update plan status' });
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingPlan) return;
    setSubmittingDelete(true);
    try {
      const res = await subscriptionService.adminDeletePlan(deletingPlan.id);
      if (res.success) {
        setToast({ type: 'success', message: res.message || `Plan ${deletingPlan.name} deleted successfully.` });
        setDeletingPlan(null);
        fetchPlans();
      }
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to delete plan.' });
    } finally {
      setSubmittingDelete(false);
    }
  };

  const formatCurrency = (val) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val || 0);

  return (
    <div className="space-y-5">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      <ModulePageHeader
        title="Subscription Plans"
        description="Configure tier structures, billing cycles, pricing, active student limits, and feature entitlements."
        actions={
          <Button variant="primary" size="sm" icon={Plus} onClick={() => navigate('/admin/plans/new')}>
            Create Plan
          </Button>
        }
      />

      {/* Filter and Overview Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-56">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Plan Statuses</option>
              <option value="ACTIVE">Active Plans Only</option>
              <option value="INACTIVE">Inactive Plans Only</option>
            </Select>
          </div>
          <span className="text-xs text-slate-400 font-medium hidden md:inline">
            Showing {plans.length} total plan tier{plans.length === 1 ? '' : 's'}
          </span>
        </div>

        <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchPlans}>
          Refresh
        </Button>
      </div>

      {/* Plans Table */}
      {loading ? (
        <TableSkeleton rows={5} cols={8} />
      ) : (
        <>
          <Table minWidth="min-w-[900px]">
            <TableHeader>
              <TableRow>
                <TableHead>Plan Tier & Code</TableHead>
                <TableHead className="text-center">Order</TableHead>
                <TableHead>Pricing (Net / Mo)</TableHead>
                <TableHead>Billing Cycle</TableHead>
                <TableHead>Student Limit</TableHead>
                <TableHead>Trial Mode</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-12 text-slate-400 text-xs">
                    No subscription plans found. Click "Create Plan" to define your first subscription tier.
                  </TableCell>
                </TableRow>
              ) : (
                plans.map((p) => {
                  const monthlyPrice = calculateMonthlyPrice(p);
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="font-bold text-slate-900">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">{p.name}</span>
                          {p.isEnterprise && (
                            <span className="px-2 py-0.5 rounded text-[9px] font-black bg-purple-100 text-purple-800 border border-purple-200 uppercase">
                              ENTERPRISE
                            </span>
                          )}
                          {p.isTrial && (
                            <span className="px-2 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-800 border border-amber-200 uppercase">
                              TRIAL
                            </span>
                          )}
                          {p.badge && (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {p.badge}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono block mt-0.5">{p.code}</span>
                      </TableCell>

                      <TableCell className="text-center font-bold text-slate-700 font-mono text-xs">
                        {p.displayOrder ?? 0}
                      </TableCell>

                      <TableCell className="font-bold text-slate-900 font-mono text-xs">
                        <div>
                          <span>{formatCurrency(p.finalPrice)}</span>
                          {p.basePrice > p.finalPrice && (
                            <span className="text-[10px] text-slate-400 line-through ml-1.5 font-normal">
                              {formatCurrency(p.basePrice)}
                            </span>
                          )}
                        </div>
                        {monthlyPrice > 0 && (
                          <div className="text-[10px] text-indigo-600 font-sans font-medium mt-0.5">
                            {formatCurrency(monthlyPrice)}/mo
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="text-slate-700 text-xs font-semibold">
                        {p.type} ({p.durationValue} {p.durationUnit.toLowerCase()}{p.durationValue > 1 ? 's' : ''})
                      </TableCell>

                      <TableCell className="text-xs">
                        {p.maxStudentLimit ? (
                          <span className="inline-flex items-center gap-1 font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 font-mono text-[11px]">
                            <Users className="w-3 h-3 text-indigo-600" />
                            {p.maxStudentLimit} Students
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-600 bg-slate-100 px-2 py-0.5 rounded font-mono text-[11px]">
                            Unlimited
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="text-xs">
                        {p.isTrial ? (
                          <span className="text-amber-800 font-bold text-[11px] bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            Yes ({p.durationValue} {p.durationUnit.toLowerCase()})
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px]">No</span>
                        )}
                      </TableCell>

                      <TableCell>
                        <Badge variant={p.isActive ? 'success' : 'neutral'}>{p.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={Copy}
                            onClick={() => navigate('/admin/plans/new', { state: { copyPlan: p } })}
                            title="Copy Plan to Create New Variant"
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={Edit2}
                            onClick={() => navigate(`/admin/plans/${p.id}/edit`)}
                            title="Edit Plan"
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={Power}
                            className={p.isActive ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}
                            onClick={() => handleToggleStatus(p)}
                            title={p.isActive ? 'Deactivate Plan' : 'Activate Plan'}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={Trash2}
                            className="text-rose-600 hover:bg-rose-50"
                            onClick={() => setDeletingPlan(p)}
                            title="Delete Plan"
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </>
      )}

      {/* Delete Confirmation Step Modal */}
      <ConfirmDialog
        isOpen={Boolean(deletingPlan)}
        onClose={() => setDeletingPlan(null)}
        onConfirm={handleDeleteConfirm}
        title={`Delete Plan — ${deletingPlan?.name}`}
        message={`Are you sure you want to delete the plan '${deletingPlan?.name}'? Unused plans can be safely removed.`}
        confirmText="Delete Plan"
        loading={submittingDelete}
        loadingText="Deleting plan..."
      />
    </div>
  );
};
