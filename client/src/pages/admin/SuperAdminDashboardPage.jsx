import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Package,
  CreditCard,
  Receipt,
  FileText,
  Settings,
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  Eye,
  Users,
  BarChart3,
  ExternalLink,
} from 'lucide-react';
import { adminService } from '../../services/adminService.js';
import { Spinner } from '../../components/ui/Spinner.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { formatDate } from '../../utils/formatters.js';

export const SuperAdminDashboardPage = () => {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      const res = await adminService.getDashboardSummary();
      setData(res.data);
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to load platform dashboard metrics' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount || 0);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Spinner size="lg" label="Loading platform metrics..." />
      </div>
    );
  }

  const {
    schoolStats = {},
    userStats: _userStats = {},
    growthStats: _growthStats = {},
    financialSummary = { currentMonthRevenue: 0, previousMonthRevenue: 0 },
    expiringSoon: _expiringSoon = [],
    recentPayments = [],
    recentSchools = [],
  } = data || {};

  const quickActions = [
    {
      label: 'Register School',
      desc: 'Provision tenant',
      icon: Building2,
      action: () => navigate('/admin/schools?action=create'),
      color: 'text-indigo-600 bg-indigo-50 border-indigo-100 hover:bg-indigo-100/80',
    },
    {
      label: 'Create Plan',
      desc: 'Define pricing tier',
      icon: Package,
      action: () => navigate('/admin/plans/new'),
      color: 'text-purple-600 bg-purple-50 border-purple-100 hover:bg-purple-100/80',
    },
    {
      label: 'Subscriptions',
      desc: 'Requests & running',
      icon: CreditCard,
      action: () => navigate('/admin/subscriptions'),
      color: 'text-emerald-600 bg-emerald-50 border-emerald-100 hover:bg-emerald-100/80',
    },
    {
      label: 'Users Directory',
      desc: 'Platform accounts',
      icon: Users,
      action: () => navigate('/admin/users'),
      color: 'text-sky-600 bg-sky-50 border-sky-100 hover:bg-sky-100/80',
    },
    {
      label: 'Payment Ledger',
      desc: 'Transaction audit',
      icon: Receipt,
      action: () => navigate('/admin/payments'),
      color: 'text-blue-600 bg-blue-50 border-blue-100 hover:bg-blue-100/80',
    },
    {
      label: 'Revenue Analytics',
      desc: 'Financial breakdown',
      icon: TrendingUp,
      action: () => navigate('/admin/reports/revenue'),
      color: 'text-teal-600 bg-teal-50 border-teal-100 hover:bg-teal-100/80',
    },
    {
      label: 'Growth Trends',
      desc: 'Expansion metrics',
      icon: BarChart3,
      action: () => navigate('/admin/reports/growth'),
      color: 'text-violet-600 bg-violet-50 border-violet-100 hover:bg-violet-100/80',
    },
    {
      label: 'Audit Trail',
      desc: 'Security event logs',
      icon: FileText,
      action: () => navigate('/admin/audit-logs'),
      color: 'text-amber-600 bg-amber-50 border-amber-100 hover:bg-amber-100/80',
    },
    {
      label: 'Platform Settings',
      desc: 'Global configurations',
      icon: Settings,
      action: () => navigate('/admin/platform'),
      color: 'text-slate-600 bg-slate-50 border-slate-200 hover:bg-slate-100/80',
    },
  ];

  return (
    <div className="space-y-5">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* Top Welcome / Header Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-indigo-700 to-indigo-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0 ring-4 ring-indigo-50">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                Super Admin Overview
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase tracking-wide">
                Live Environment
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Real-time multi-tenant health, financial metrics, and active subscription allocations
            </p>
          </div>
        </div>

        <button
          onClick={fetchDashboardData}
          className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 px-3.5 py-2 rounded-lg text-xs font-bold shadow-2xs transition-all shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {/* 5 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {/* Total Schools */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Total Schools</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shadow-2xs">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl font-black text-slate-900 font-mono tracking-tight">{schoolStats.total || 0}</h3>
            <div className="mt-1.5 flex items-center gap-1">
              <span className="text-[9px] font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 tracking-wider uppercase">
                Registered Tenants
              </span>
            </div>
          </div>
        </div>

        {/* Active Schools */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Active Schools</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shadow-2xs">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl font-black text-emerald-600 font-mono tracking-tight">{schoolStats.active || 0}</h3>
            <div className="mt-1.5 flex items-center gap-1">
              <span className="text-[9px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100 tracking-wider uppercase">
                Operational
              </span>
            </div>
          </div>
        </div>

        {/* Trial Schools */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Trial Schools</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shadow-2xs">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl font-black text-amber-600 font-mono tracking-tight">{schoolStats.trial || 0}</h3>
            <div className="mt-1.5 flex items-center gap-1">
              <span className="text-[9px] font-extrabold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-100 tracking-wider uppercase">
                Active Trials
              </span>
            </div>
          </div>
        </div>

        {/* Suspended */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Suspended / Off</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shadow-2xs">
              <XCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-2xl font-black text-rose-600 font-mono tracking-tight">
              {(schoolStats.inactive || 0) + (schoolStats.suspended || 0)}
            </h3>
            <div className="mt-1.5 flex items-center gap-1">
              <span className="text-[9px] font-extrabold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-100 tracking-wider uppercase">
                Action Required
              </span>
            </div>
          </div>
        </div>

        {/* Monthly Revenue */}
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between hover:border-slate-300 transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Monthly Revenue</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shadow-2xs">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <h3 className="text-xl font-black text-slate-900 font-mono tracking-tight">
              {formatCurrency(financialSummary.currentMonthRevenue)}
            </h3>
            <div className="mt-1.5 flex items-center gap-1">
              <span className="text-[9px] font-extrabold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100 tracking-wider uppercase">
                Current Month
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Operations Command Hub */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
        <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider mb-3 flex items-center justify-between">
          <span>Quick Operations Command Hub</span>
          <span className="text-[10px] text-slate-400 font-normal">Direct administrative navigation</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {quickActions.map((item, idx) => {
            const IconComp = item.icon;
            return (
              <button
                key={idx}
                onClick={item.action}
                className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs font-bold transition-all text-left shadow-2xs hover:shadow-xs cursor-pointer ${item.color}`}
              >
                <div className="p-1.5 rounded-lg bg-white/90 shadow-2xs shrink-0 mt-0.5">
                  <IconComp className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="block truncate text-xs font-bold text-slate-900">{item.label}</span>
                  <span className="block text-[10px] font-medium text-slate-500 truncate mt-0.5">{item.desc}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Platform Real-Time Data Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recently Registered Schools */}
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Recent Registered Schools</h3>
                <p className="text-[11px] text-slate-500">Newly provisioned tenant schools</p>
              </div>
            </div>
            <Link
              to="/admin/schools"
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[480px]">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  <th className="pb-2.5 font-bold">School Name</th>
                  <th className="pb-2.5 font-bold">Code</th>
                  <th className="pb-2.5 font-bold">Owner</th>
                  <th className="pb-2.5 text-center font-bold">Status</th>
                  <th className="pb-2.5 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {recentSchools.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-slate-400 text-xs">
                      No schools registered yet.
                    </td>
                  </tr>
                ) : (
                  recentSchools.map((sch) => (
                    <tr key={sch.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5">
                        <Link to={`/admin/schools/${sch.id}`} className="font-bold text-slate-900 hover:text-indigo-600 flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center font-black text-[10px] shrink-0 border border-slate-200">
                            {sch.name.charAt(0).toUpperCase()}
                          </div>
                          <span className="truncate max-w-[160px]">{sch.name}</span>
                        </Link>
                      </td>
                      <td className="py-2.5 font-mono text-slate-600 text-[11px] font-semibold">{sch.code}</td>
                      <td className="py-2.5 text-slate-600 text-xs truncate max-w-[120px]">{sch.ownerName || '-'}</td>
                      <td className="py-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                            sch.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {sch.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <Link
                          to={`/admin/schools/${sch.id}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 inline-block transition-colors"
                          title="Manage School Details"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Subscription Payments */}
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Recent Subscription Payments</h3>
                <p className="text-[11px] text-slate-500">Latest collected invoices & transactions</p>
              </div>
            </div>
            <Link
              to="/admin/payments"
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[480px]">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  <th className="pb-2.5 font-bold">School</th>
                  <th className="pb-2.5 font-bold">Plan Tier</th>
                  <th className="pb-2.5 font-bold">Date</th>
                  <th className="pb-2.5 text-right font-bold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {recentPayments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-8 text-slate-400 text-xs">
                      No payment transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  recentPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 font-bold text-slate-900 truncate max-w-[160px]">{p.schoolName}</td>
                      <td className="py-2.5">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-200">
                          {p.planName}
                        </span>
                      </td>
                      <td className="py-2.5 font-mono text-slate-500 text-[11px]">{formatDate(p.date)}</td>
                      <td className="py-2.5 text-right font-bold text-emerald-600 font-mono text-xs">
                        {formatCurrency(p.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
