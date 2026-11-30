import React, { useState, useEffect } from 'react';
import { Search, RefreshCw, Eye, ShieldCheck, FileText, Calendar, Filter, Code2 } from 'lucide-react';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { DatePicker } from '../components/ui/DatePicker.jsx';
import { Modal } from '../components/ui/Modal.jsx';
import { Alert } from '../components/ui/Alert.jsx';
import { Spinner } from '../components/ui/Spinner.jsx';
import { ModulePageHeader } from '../components/ui/ModulePageHeader.jsx';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '../components/ui/Table.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { adminService } from '../services/adminService.js';
import { formatDateTime } from '../utils/formatters.js';

export const SuperAdminAuditLogsPage = () => {
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, totalPages: 1, total: 0 });
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [datePreset, setDatePreset] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [selectedLog, setSelectedLog] = useState(null);
  const [error, setError] = useState(null);

  const handleDatePresetChange = (preset) => {
    const today = new Date();
    const formatYMD = (d) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    let start = '';
    let end = '';

    if (preset === 'TODAY') {
      start = formatYMD(today);
      end = formatYMD(today);
    } else if (preset === 'YESTERDAY') {
      const yest = new Date(today);
      yest.setDate(yest.getDate() - 1);
      start = formatYMD(yest);
      end = formatYMD(yest);
    } else if (preset === 'LAST_7_DAYS') {
      const d = new Date(today);
      d.setDate(d.getDate() - 6);
      start = formatYMD(d);
      end = formatYMD(today);
    } else if (preset === 'LAST_30_DAYS') {
      const d = new Date(today);
      d.setDate(d.getDate() - 29);
      start = formatYMD(d);
      end = formatYMD(today);
    } else if (preset === 'THIS_MONTH') {
      const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
      start = formatYMD(firstDay);
      end = formatYMD(today);
    }

    setDatePreset(preset);
    setStartDate(start);
    setEndDate(end);
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const fetchAuditLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.listAuditLogs({
        page: pagination.page,
        limit: pagination.limit,
        search,
        action: actionFilter,
        entityType: moduleFilter,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });

      setLogs(res.data || []);
      if (res.pagination) {
        setPagination((prev) => ({
          ...prev,
          total: res.pagination.total,
          totalPages: res.pagination.totalPages,
        }));
      }
    } catch (err) {
      console.error('Error fetching audit logs:', err);
      setError(err.message || 'Failed to fetch platform audit logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuditLogs();
  }, [pagination.page, actionFilter, moduleFilter, startDate, endDate]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPagination((prev) => ({ ...prev, page: 1 }));
    fetchAuditLogs();
  };

  const formatActionBadge = (action) => {
    if (action.includes('CREATED') || action.includes('REGISTERED') || action.includes('ACTIVATED')) {
      return <Badge variant="success">{action}</Badge>;
    }
    if (action.includes('SUSPENDED') || action.includes('CANCELLED') || action.includes('DELETED')) {
      return <Badge variant="danger">{action}</Badge>;
    }
    if (action.includes('RENEWED') || action.includes('EXTENDED') || action.includes('CHANGED') || action.includes('UPDATED')) {
      return <Badge variant="warning">{action}</Badge>;
    }
    return <Badge variant="neutral">{action}</Badge>;
  };

  return (
    <div className="space-y-5 font-sans">
      {error && <Alert type="error" message={error} onClose={() => setError(null)} />}

      <ModulePageHeader
        title="System Audit Logs"
        description="Immutable, read-only system audit trail recording platform security events, administrative updates, and lifecycle operations."
        actions={
          <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchAuditLogs}>
            Refresh Logs
          </Button>
        }
      />

      {/* Filter & Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
        <form onSubmit={handleSearchSubmit} autoComplete="off" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          <div className="lg:col-span-2">
            <Input
              placeholder="Search action, entity, user, or IP address..."
              icon={Search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div>
            <Select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
              <option value="">All Entities / Modules</option>
              <option value="School">School Module</option>
              <option value="SubscriptionPlan">Plans Module</option>
              <option value="SchoolSubscription">Subscriptions Module</option>
              <option value="SubscriptionPayment">Payments Module</option>
              <option value="PlatformSettings">Platform Settings</option>
              <option value="User">User Module</option>
            </Select>
          </div>

          <div>
            <Select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
              <option value="">All Action Types</option>
              <option value="CREATE_SCHOOL">CREATE_SCHOOL</option>
              <option value="SCHOOL_SUSPENDED">SCHOOL_SUSPENDED</option>
              <option value="SCHOOL_ACTIVATED">SCHOOL_ACTIVATED</option>
              <option value="SUBSCRIPTION_PLAN_CREATED">SUBSCRIPTION_PLAN_CREATED</option>
              <option value="SUBSCRIPTION_PAYMENT_APPROVED">SUBSCRIPTION_PAYMENT_APPROVED</option>
              <option value="PLATFORM_SETTINGS_UPDATED">PLATFORM_SETTINGS_UPDATED</option>
            </Select>
          </div>

          <div>
            <Select value={datePreset} onChange={(e) => handleDatePresetChange(e.target.value)}>
              <option value="ALL">All Time</option>
              <option value="TODAY">Today</option>
              <option value="YESTERDAY">Yesterday</option>
              <option value="LAST_7_DAYS">Last 7 Days</option>
              <option value="LAST_30_DAYS">Last 30 Days</option>
              <option value="THIS_MONTH">This Month</option>
              <option value="CUSTOM">Custom Range</option>
            </Select>
          </div>

          <div>
            <DatePicker
              value={startDate}
              onChange={(val) => {
                const dateVal = val?.target ? val.target.value : (val || '');
                setStartDate(dateVal);
                setDatePreset('CUSTOM');
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
              placeholder="From Date"
              clearable={true}
            />
          </div>

          <div>
            <DatePicker
              value={endDate}
              onChange={(val) => {
                const dateVal = val?.target ? val.target.value : (val || '');
                setEndDate(dateVal);
                setDatePreset('CUSTOM');
                setPagination((prev) => ({ ...prev, page: 1 }));
              }}
              placeholder="To Date"
              clearable={true}
            />
          </div>
        </form>
      </div>

      {/* Audit Logs Table */}
      {loading ? (
        <TableSkeleton rows={7} cols={8} />
      ) : (
        <>
          <Table minWidth="min-w-[950px]">
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Triggered By</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Module / Entity</TableHead>
                <TableHead>Target Entity</TableHead>
                <TableHead>IP Address</TableHead>
                <TableHead className="text-right">Payload</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-12 text-slate-400 text-xs">
                    No audit records matching your search or filter criteria.
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="font-mono text-xs text-slate-500">{formatDateTime(log.createdAt)}</TableCell>

                    <TableCell className="font-bold text-slate-900 text-xs">
                      <span>{log.user?.name || 'System Auto'}</span>
                      <span className="text-[10px] text-slate-400 font-mono block font-normal">{log.user?.email || '-'}</span>
                    </TableCell>

                    <TableCell className="font-semibold text-slate-700 text-xs">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                        {log.user?.role || 'SYSTEM'}
                      </span>
                    </TableCell>

                    <TableCell>{formatActionBadge(log.action)}</TableCell>

                    <TableCell className="font-semibold text-slate-800 text-xs">{log.entityType}</TableCell>

                    <TableCell className="font-mono text-xs text-slate-600">
                      {log.school ? (
                        <span className="font-bold text-slate-800">{log.school.name} ({log.school.code})</span>
                      ) : log.entityId ? (
                        <span className="text-slate-500">{log.entityId.slice(0, 8)}...</span>
                      ) : (
                        <span className="text-slate-400">Platform</span>
                      )}
                    </TableCell>

                    <TableCell className="font-mono text-xs text-slate-500">{log.ipAddress || '127.0.0.1'}</TableCell>

                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={Eye}
                        onClick={() => setSelectedLog(log)}
                      >
                        Inspect
                      </Button>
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
      )}

      {/* Read-Only Payload Inspector Modal */}
      {selectedLog && (
        <Modal
          isOpen={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          title={`Audit Log Record — ${selectedLog.action}`}
          size="lg"
        >
          <div className="space-y-4 text-xs font-sans">
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Triggered By</span>
                <span className="font-bold text-slate-900 text-sm block mt-0.5">{selectedLog.user?.name || 'System Auto'}</span>
                <span className="text-[11px] text-indigo-600 font-mono font-semibold">{selectedLog.user?.email || selectedLog.user?.role}</span>
              </div>

              <div>
                <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Timestamp</span>
                <span className="font-mono text-slate-800 font-semibold block mt-0.5">{formatDateTime(selectedLog.createdAt)}</span>
                <span className="text-[11px] text-slate-500 font-mono">IP: {selectedLog.ipAddress || '127.0.0.1'}</span>
              </div>
            </div>

            {selectedLog.oldValues && (
              <div>
                <span className="font-bold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5 text-amber-500" />
                  <span>State Before Action (Previous Payload):</span>
                </span>
                <pre className="p-3.5 bg-slate-950 text-amber-300 rounded-xl font-mono text-[11px] overflow-x-auto border border-slate-800 leading-relaxed">
                  {JSON.stringify(selectedLog.oldValues, null, 2)}
                </pre>
              </div>
            )}

            {selectedLog.newValues && (
              <div>
                <span className="font-bold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>State After Action (New Payload):</span>
                </span>
                <pre className="p-3.5 bg-slate-950 text-emerald-300 rounded-xl font-mono text-[11px] overflow-x-auto border border-slate-800 leading-relaxed">
                  {JSON.stringify(selectedLog.newValues, null, 2)}
                </pre>
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => setSelectedLog(null)}>
                Close Inspector
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
