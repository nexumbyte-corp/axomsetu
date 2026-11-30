import React, { useState, useEffect, useCallback } from 'react';
import { Search, RefreshCw, Receipt, CreditCard, Filter, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { adminService } from '../../services/adminService.js';
import { ModulePageHeader } from '../../components/ui/ModulePageHeader.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '../../components/ui/Table.jsx';
import { Input } from '../../components/ui/Input.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Pagination } from '../../components/ui/Pagination.jsx';
import { TableSkeleton } from '../../components/ui/Skeleton.jsx';
import { formatDate } from '../../utils/formatters.js';

export const SuperAdminPaymentsPage = () => {
  const [payments, setPayments] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0 });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const fetchPayments = useCallback(
    async (page = pagination.page) => {
      setLoading(true);
      try {
        const params = { page, limit: pagination.limit };
        if (search) params.search = search;
        if (statusFilter) params.status = statusFilter;

        const res = await adminService.listPayments(params);
        if (res.success && res.data) {
          const list = res.data.items || res.data || [];
          setPayments(list);
          if (res.pagination) {
            setPagination(res.pagination);
          }
        }
      } catch (err) {
        setToast({ type: 'danger', message: err.message || 'Failed to fetch platform payments' });
      } finally {
        setLoading(false);
      }
    },
    [pagination.limit, pagination.page, search, statusFilter]
  );

  useEffect(() => {
    fetchPayments(1);
  }, [search, statusFilter]);

  const formatCurrency = (val) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(
      val || 0
    );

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
        title="Payment History & Ledger"
        description="Comprehensive audit trail for all subscription transactions, offline cash records, and payment gateway receipts."
      />

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 flex flex-col sm:flex-row items-center gap-3 shadow-2xs">
        <div className="w-full sm:flex-1">
          <Input
            placeholder="Search transaction reference, school code, or school name..."
            icon={Search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="w-full sm:w-56">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Payment Statuses</option>
            <option value="ACTIVE">PAID / SUCCESS</option>
            <option value="EXPIRED">EXPIRED</option>
            <option value="SUSPENDED">SUSPENDED</option>
          </Select>
        </div>
        <Button variant="outline" size="sm" icon={RefreshCw} onClick={() => fetchPayments(1)}>
          Refresh
        </Button>
      </div>

      {/* Payments Table */}
      {loading ? (
        <TableSkeleton rows={6} cols={7} />
      ) : (
        <>
          <Table minWidth="min-w-[850px]">
            <TableHeader>
              <TableRow>
                <TableHead>Transaction Date</TableHead>
                <TableHead>School Tenant</TableHead>
                <TableHead>Subscription Plan</TableHead>
                <TableHead>Payment Method</TableHead>
                <TableHead>Reference / Txn ID</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-slate-400 text-xs">
                    No payment records matching your filter criteria were found.
                  </TableCell>
                </TableRow>
              ) : (
                payments.map((p) => {
                  const isSuccess = p.status === 'ACTIVE' || p.paymentStatus === 'PAID' || p.status === 'SUCCESS';
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="text-slate-600 text-xs font-mono">
                        {formatDate(p.paymentDate || p.createdAt || p.startDate)}
                      </TableCell>

                      <TableCell className="font-bold text-slate-900">
                        <span>{p.school?.name || p.schoolName || 'School Tenant'}</span>
                        <span className="text-[10px] text-slate-400 font-mono block font-semibold">
                          {p.school?.code || p.schoolCode}
                        </span>
                      </TableCell>

                      <TableCell className="font-semibold text-slate-800 text-xs">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-200">
                          {p.planName || p.plan?.name || 'Subscription Plan'}
                        </span>
                      </TableCell>

                      <TableCell className="text-slate-700 font-medium text-xs">
                        <span className="px-2 py-0.5 rounded bg-slate-100/70 border border-slate-200 font-mono text-[10px] font-bold">
                          {p.paymentMethod || p.paymentProvider || 'MANUAL'}
                        </span>
                      </TableCell>

                      <TableCell className="font-mono text-xs text-slate-600">
                        {p.transactionRef || p.referenceNumber || p.providerPaymentId || '-'}
                      </TableCell>

                      <TableCell className="text-right font-black text-emerald-600 font-mono text-xs">
                        {formatCurrency(p.amount)}
                      </TableCell>

                      <TableCell className="text-right">
                        <Badge variant={isSuccess ? 'success' : 'neutral'}>
                          {isSuccess ? 'SUCCESS' : p.status || 'PENDING'}
                        </Badge>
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
            onPageChange={(pg) => fetchPayments(pg)}
          />
        </>
      )}
    </div>
  );
};
