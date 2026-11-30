import React, { useState, useEffect } from 'react';
import { Filter, RefreshCw } from 'lucide-react';
import { adminService } from '../../../services/adminService.js';
import { ModulePageHeader } from '../../../components/ui/ModulePageHeader.jsx';
import { Spinner } from '../../../components/ui/Spinner.jsx';
import { Toast } from '../../../components/ui/Toast.jsx';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '../../../components/ui/Table.jsx';
import { DatePicker } from '../../../components/ui/DatePicker.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { formatDate } from '../../../utils/formatters.js';

export const SuperAdminRevenueReportPage = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');

  const fetchReport = async () => {
    setLoading(true);
    try {
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      if (paymentMethod) params.paymentMethod = paymentMethod;

      const res = await adminService.getRevenueReport(params);
      setData(res.data);
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to fetch revenue report' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, []);

  const formatCurrency = (val) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(
      val || 0
    );

  const {
    totalRevenue = 0,
    totalTransactions = 0,
    ytdRevenue = 0,
    currentMonthRevenue = 0,
    previousMonthRevenue = 0,
    breakdown = {},
    recentTransactions = [],
  } = data || {};

  const { byPlan = {}, byPaymentMethod = {} } = breakdown;

  return (
    <div className="space-y-5 font-sans">
      {toast && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}

      <ModulePageHeader
        title="Platform Revenue Analytics"
        description="Detailed revenue recognition, payment method distributions, and historical subscription collections."
      />

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 sm:p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full lg:w-auto">
          <div className="w-full sm:w-44">
            <DatePicker
              label="Start Date"
              value={startDate}
              onChange={(val) => setStartDate(val)}
            />
          </div>
          <div className="w-full sm:w-44">
            <DatePicker
              label="End Date"
              value={endDate}
              onChange={(val) => setEndDate(val)}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              label="Payment Method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option value="">All Methods</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="RAZORPAY">Razorpay / Online</option>
              <option value="OTHER">Other / Bank Transfer</option>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2 justify-end pt-1 lg:pt-0">
          <Button variant="primary" size="sm" icon={Filter} onClick={fetchReport}>
            Apply Filters
          </Button>
          <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchReport}>
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner size="lg" label="Loading revenue analytics..." />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Revenue KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs">
              <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                Total Subscription Revenue
              </span>
              <h3 className="text-2xl font-black text-slate-900 font-mono mt-1 tracking-tight">
                {formatCurrency(totalRevenue)}
              </h3>
              <p className="text-[11px] text-slate-400 mt-2 font-medium">
                {totalTransactions} successful transaction{totalTransactions === 1 ? '' : 's'}
              </p>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs">
              <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                Year-To-Date (YTD) Revenue
              </span>
              <h3 className="text-2xl font-black text-indigo-600 font-mono mt-1 tracking-tight">
                {formatCurrency(ytdRevenue)}
              </h3>
              <p className="text-[11px] text-slate-400 mt-2 font-medium">Current calendar year total</p>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs">
              <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                Current Month Revenue
              </span>
              <h3 className="text-2xl font-black text-emerald-600 font-mono mt-1 tracking-tight">
                {formatCurrency(currentMonthRevenue)}
              </h3>
              <p className="text-[11px] text-slate-400 mt-2 font-medium">Month to date collection</p>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs">
              <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                Previous Month Revenue
              </span>
              <h3 className="text-2xl font-black text-slate-700 font-mono mt-1 tracking-tight">
                {formatCurrency(previousMonthRevenue)}
              </h3>
              <p className="text-[11px] text-slate-400 mt-2 font-medium">Completed previous month</p>
            </div>
          </div>

          {/* Breakdown Rows */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Revenue by Plan */}
            <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
              <div className="border-b border-slate-100 pb-2.5">
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  Revenue Breakdown by Plan Tier
                </h3>
                <p className="text-[11px] text-slate-500">Subscription collection distributed by plan</p>
              </div>

              {Object.keys(byPlan).length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">No plan breakdown data available.</p>
              ) : (
                <div className="space-y-2">
                  {Object.entries(byPlan).map(([planName, amount]) => (
                    <div key={planName} className="flex items-center justify-between p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                      <span className="text-xs font-bold text-slate-900">{planName}</span>
                      <span className="text-xs font-black text-indigo-700 font-mono">{formatCurrency(amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Revenue by Payment Method */}
            <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
              <div className="border-b border-slate-100 pb-2.5">
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  Revenue Breakdown by Payment Method
                </h3>
                <p className="text-[11px] text-slate-500">Settlements distributed across channels</p>
              </div>

              {Object.keys(byPaymentMethod).length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">No payment channel data available.</p>
              ) : (
                <div className="space-y-2">
                  {Object.entries(byPaymentMethod).map(([method, amount]) => (
                    <div key={method} className="flex items-center justify-between p-3 rounded-lg bg-slate-50/70 border border-slate-200/70">
                      <span className="text-xs font-bold text-slate-900">{method}</span>
                      <span className="text-xs font-black text-emerald-600 font-mono">{formatCurrency(amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Revenue Transactions */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
            <div className="border-b border-slate-100 pb-2.5">
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                Recent Successful Subscription Transactions
              </h3>
              <p className="text-[11px] text-slate-500">Audited settlement history</p>
            </div>

            <Table minWidth="min-w-[700px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>School Tenant</TableHead>
                  <TableHead>Plan Tier</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>Reference Code</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentTransactions.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-slate-400 text-xs">
                      No recent transaction records available.
                    </TableCell>
                  </TableRow>
                ) : (
                  recentTransactions.map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="text-xs font-mono text-slate-500">
                        {formatDate(tx.date)}
                      </TableCell>
                      <TableCell className="font-bold text-slate-900">{tx.schoolName}</TableCell>
                      <TableCell className="text-slate-700 font-semibold text-xs">{tx.planName}</TableCell>
                      <TableCell className="text-slate-600 font-mono text-[11px]">{tx.paymentMethod}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{tx.transactionRef}</TableCell>
                      <TableCell className="text-right font-black text-emerald-600 font-mono text-xs">
                        {formatCurrency(tx.amount)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
};
