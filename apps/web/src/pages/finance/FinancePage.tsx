import React, { useState, useEffect } from 'react';
import {
  Receipt,
  FileText,
  Search,
  DollarSign,
  Calendar,
  Sparkles,
  ArrowUpRight,
  TrendingUp,
} from 'lucide-react';
import { financeApi, aiApi } from '../../services/ai-api.service';

export const FinancePage: React.FC = () => {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>({ totalRevenue: 0, pendingInvoices: 0, paidInvoices: 0 });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const fetchFinance = async () => {
    try {
      setLoading(true);
      const [invData, metData] = await Promise.all([
        financeApi.getInvoices(),
        financeApi.getMetrics(),
      ]);
      setInvoices(invData || []);
      if (metData) setMetrics(metData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFinance();
  }, []);

  const handleAiQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setAiNotice(null);
    try {
      const res = await aiApi.sendMessage(aiPrompt);
      setAiNotice(res.reply);
      setAiPrompt('');
      await fetchFinance();
    } catch (err: any) {
      setAiNotice(`Failed: ${err.message}`);
    } finally {
      setAiLoading(false);
    }
  };

  const filtered = invoices.filter((i) => {
    const term = search.toLowerCase();
    const invNum = (i.invoiceNumber || '').toLowerCase();
    const cust = (i.customer?.name || '').toLowerCase();
    return invNum.includes(term) || cust.includes(term);
  });

  return (
    <div className="p-1 sm:p-2 max-w-7xl mx-auto space-y-5 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Receipt className="w-6 h-6 text-emerald-600 shrink-0" />
            Finance & Billing Management
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Multi-tenant invoicing, customer billing, tax calculation, and revenue realization.
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Revenue</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            ${Number(metrics.totalRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-emerald-600 font-medium mt-1 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Active Billing Stream</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Paid Invoices</div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {metrics.paidInvoices || 0}
          </div>
          <div className="text-xs text-slate-400 mt-1">Settled transactions</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Pending / Sent</div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {metrics.pendingInvoices || 0}
          </div>
          <div className="text-xs text-slate-400 mt-1">Awaiting payment</div>
        </div>
      </div>

      {/* AI Invoice Agent */}
      <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-cyan-50 dark:from-slate-900 dark:via-emerald-950/20 dark:to-slate-900 border border-emerald-200/80 dark:border-emerald-900/40 rounded-2xl p-4 shadow-xs">
        <div className="flex items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
          <Sparkles className="w-4 h-4 text-emerald-600" />
          <span>AI Invoice Generator (Create Invoices via Natural Language)</span>
        </div>
        <form onSubmit={handleAiQuickAdd} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Try: 'Create invoice for TechCorp for 5 Cloud Laptops at $1200'..."
            className="flex-1 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-700 rounded-xl px-3.5 sm:px-4 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={!aiPrompt.trim() || aiLoading}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-medium transition-colors shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {aiLoading ? 'Generating...' : 'Bill with AI'}
          </button>
        </form>
        {aiNotice && (
          <div className="mt-3 p-3 bg-white/90 dark:bg-slate-900/90 rounded-xl text-xs text-slate-700 dark:text-slate-300 border border-emerald-100 dark:border-emerald-900/30">
            {aiNotice}
          </div>
        )}
      </div>

      {/* Invoices Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Invoice #</th>
                <th className="px-6 py-3.5 font-semibold">Customer</th>
                <th className="px-6 py-3.5 font-semibold">Issue Date</th>
                <th className="px-6 py-3.5 font-semibold">Amount</th>
                <th className="px-6 py-3.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filtered.length > 0 ? (
                filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="px-6 py-4 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-6 py-4 font-medium text-slate-800 dark:text-slate-200">
                      {inv.customer?.name || 'Client Partner'}
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-500">
                      {new Date(inv.issueDate || inv.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 font-bold text-slate-900 dark:text-white">
                      ${Number(inv.totalAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          inv.status === 'PAID'
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                        }`}
                      >
                        {inv.status || 'SENT'}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-sm text-slate-400">
                    {loading ? 'Loading invoices...' : 'No invoices generated yet. Use the AI bar above to bill a customer!'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
