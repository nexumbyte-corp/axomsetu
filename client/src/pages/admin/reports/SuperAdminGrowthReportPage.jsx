import React, { useState, useEffect } from 'react';
import { RefreshCw, BarChart3, Building2, CheckCircle2, TrendingUp, Sparkles } from 'lucide-react';
import { adminService } from '../../../services/adminService.js';
import { ModulePageHeader } from '../../../components/ui/ModulePageHeader.jsx';
import { Spinner } from '../../../components/ui/Spinner.jsx';
import { Toast } from '../../../components/ui/Toast.jsx';
import { Button } from '../../../components/ui/Button.jsx';

export const SuperAdminGrowthReportPage = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const fetchReport = async () => {
    setLoading(true);
    try {
      const res = await adminService.getGrowthReport();
      setData(res.data);
    } catch (err) {
      setToast({ type: 'danger', message: err.message || 'Failed to fetch growth report' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, []);

  const { totalSchools = 0, activeSchools = 0, monthlyGrowth = [] } = data || {};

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
        title="Tenant Growth & Expansion Report"
        description="Tenant school acquisition velocity, monthly registration trends, and operational expansion patterns."
        actions={
          <Button variant="outline" size="sm" icon={RefreshCw} onClick={fetchReport}>
            Refresh Growth
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner size="lg" label="Loading growth analytics..." />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Summary Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                  Total Registered Schools
                </span>
                <h3 className="text-3xl font-black text-slate-900 font-mono mt-1 tracking-tight">
                  {totalSchools}
                </h3>
                <span className="text-xs text-indigo-600 font-bold mt-1 inline-block">Platform Total Tenants</span>
              </div>
              <div className="w-12 h-12 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center font-bold">
                <Building2 className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                  Active Operational Schools
                </span>
                <h3 className="text-3xl font-black text-emerald-600 font-mono mt-1 tracking-tight">
                  {activeSchools}
                </h3>
                <span className="text-xs text-emerald-700 font-bold mt-1 inline-block">
                  {totalSchools > 0 ? `${Math.round((activeSchools / totalSchools) * 100)}% Active Ratio` : 'Operational'}
                </span>
              </div>
              <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center font-bold">
                <CheckCircle2 className="w-6 h-6" />
              </div>
            </div>
          </div>

          {/* Monthly Growth Table & Bar Visualization */}
          <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200/90 shadow-2xs space-y-4">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  Monthly School Registration Trend (Last 12 Months)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">Sequential expansion tracking across calendar months</p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-indigo-50 text-indigo-700 border border-indigo-100">
                12-Month Window
              </span>
            </div>

            <div className="space-y-3 pt-2">
              {monthlyGrowth.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">No growth trend records available yet.</p>
              ) : (
                monthlyGrowth.map((item) => {
                  const maxNew = Math.max(...monthlyGrowth.map((m) => m.newSchools), 1);
                  const barWidth = Math.round((item.newSchools / maxNew) * 100);

                  return (
                    <div
                      key={item.month}
                      className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-xs p-2.5 rounded-xl bg-slate-50/70 border border-slate-200/70 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center justify-between sm:justify-start w-full sm:w-28 shrink-0">
                        <span className="font-bold text-slate-900 text-xs">{item.month}</span>
                        <span className="sm:hidden font-mono text-slate-500 text-[10px]">
                          Cumulative: <strong>{item.totalSchools}</strong>
                        </span>
                      </div>

                      <div className="flex-1 bg-slate-200/80 h-7 rounded-lg overflow-hidden relative flex items-center w-full">
                        <div
                          className="bg-indigo-600 h-full rounded-lg transition-all duration-500"
                          style={{ width: `${Math.max(barWidth, 4)}%` }}
                        />
                        <span className="absolute left-2.5 text-[11px] font-black text-slate-900 z-10 drop-shadow-xs">
                          +{item.newSchools} new school{item.newSchools === 1 ? '' : 's'}
                        </span>
                      </div>

                      <span className="hidden sm:block w-32 text-right font-mono text-slate-600 text-[11px] shrink-0 font-medium">
                        Total: <strong className="text-slate-900">{item.totalSchools}</strong>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
