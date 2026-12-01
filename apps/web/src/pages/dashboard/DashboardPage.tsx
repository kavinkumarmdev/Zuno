import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  Users,
  Package,
  Receipt,
  ArrowRight,
  TrendingUp,
  Bot,
  Zap,
  Smartphone,
  Calculator,
  FileSpreadsheet,
  ShieldCheck,
} from 'lucide-react';
import { financeApi, hrApi, inventoryApi, aiApi } from '../../services/ai-api.service';
import { useAuth } from '../../stores/auth-store';

export const DashboardPage: React.FC = () => {
  const { user, tenant } = useAuth();
  const role = (user?.userType || 'OWNER').toUpperCase();
  const isEmployee = role === 'EMPLOYEE';

  const [metrics, setMetrics] = useState({
    totalRevenue: 0,
    activeEmployees: 0,
    catalogItems: 0,
    invoices: 0,
  });
  const [quickPrompt, setQuickPrompt] = useState('');
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptResult, setPromptResult] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const fin = await financeApi.getMetrics().catch(() => null);
      const isHr = ['OWNER', 'ADMIN', 'MANAGER', 'HR_MANAGER'].includes(role);
      const isInv = ['OWNER', 'ADMIN', 'MANAGER', 'INVENTORY_MANAGER'].includes(role);

      const [emp, prod] = await Promise.all([
        isHr ? hrApi.getEmployees().catch(() => []) : Promise.resolve([]),
        isInv ? inventoryApi.getProducts().catch(() => []) : Promise.resolve([]),
      ]);

      setMetrics({
        totalRevenue: fin?.totalRevenue || 0,
        activeEmployees: emp?.length || fin?.activeEmployees || 0,
        catalogItems: prod?.length || fin?.catalogItems || 0,
        invoices: (fin?.paidInvoices || 0) + (fin?.pendingInvoices || 0),
      });
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, [role]);

  const handleQuickExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPrompt.trim() || promptLoading) return;
    setPromptLoading(true);
    setPromptResult(null);
    try {
      const res = await aiApi.sendMessage(quickPrompt);
      setPromptResult(res.reply);
      setQuickPrompt('');
      await loadData();
    } catch (err: any) {
      setPromptResult(`Error: ${err.message}`);
    } finally {
      setPromptLoading(false);
    }
  };

  return (
    <div className="p-1 sm:p-2 max-w-7xl mx-auto space-y-5 w-full">
      {/* Welcome Banner */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-blue-600" />
            {tenant?.tenantName || 'Zuno AI'} — Executive Dashboard
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Strictly Tenant-Isolated • Signed in as <strong>{user?.fullName || user?.username}</strong> ({role})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/attendance"
            className="flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-all"
          >
            <Smartphone className="w-4 h-4" />
            <span>Mobile Attendance</span>
          </Link>
          <Link
            to="/ai"
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-all"
          >
            <Bot className="w-4 h-4" />
            <span>Open AI Copilot</span>
          </Link>
        </div>
      </div>

      {/* Main AI Command Bar */}
      <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 rounded-3xl p-6 text-white shadow-lg relative overflow-hidden">
        <div className="relative z-10 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-200">
            <Zap className="w-4 h-4 text-yellow-300" />
            <span>Role-Based AI Execution ({role})</span>
          </div>
          <h2 className="text-xl font-bold">Ask anything or command your organization database</h2>
          <p className="text-xs text-blue-100 max-w-2xl leading-relaxed">
            {isEmployee
              ? 'Ask for your personal payslips, bonus breakdown, or daily mobile attendance status.'
              : 'Calculate salaries & bonuses, onboard employees, update warehouse stocks, or query ERP metrics via natural language.'}
          </p>
          <form onSubmit={handleQuickExecute} className="flex flex-col sm:flex-row gap-2 pt-2">
            <input
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder={
                isEmployee
                  ? "Try: 'Show my payslip and bonus breakdown'..."
                  : "Try: 'Calculate monthly payroll' or 'Give 15% performance bonus to Rahul Sharma'..."
              }
              className="flex-1 bg-white/10 backdrop-blur-md border border-white/20 rounded-xl px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm text-white placeholder-blue-200/70 focus:outline-none focus:ring-2 focus:ring-white"
            />
            <button
              type="submit"
              disabled={!quickPrompt.trim() || promptLoading}
              className="px-5 py-2.5 bg-white text-blue-700 hover:bg-blue-50 font-semibold rounded-xl text-xs sm:text-sm transition-colors shadow-xs shrink-0 cursor-pointer"
            >
              {promptLoading ? 'Executing...' : 'Run with AI'}
            </button>
          </form>

          {promptResult && (
            <div className="mt-3 p-3.5 bg-black/30 backdrop-blur-md rounded-xl text-xs text-white border border-white/20 whitespace-pre-wrap">
              {promptResult}
            </div>
          )}
        </div>
      </div>

      {/* KPI Cards (Hidden/Scoped for EMPLOYEE) */}
      {!isEmployee && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Revenue</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-2">
              ${Number(metrics.totalRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            <Link to="/finance" className="text-xs text-blue-600 hover:underline flex items-center gap-1 mt-2">
              View finance &amp; invoices <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Active Employees</span>
              <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-2">
              {metrics.activeEmployees}
            </div>
            <Link to="/hr" className="text-xs text-blue-600 hover:underline flex items-center gap-1 mt-2">
              Manage HR directory <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Inventory Catalog</span>
              <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center">
                <Package className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-2">
              {metrics.catalogItems}
            </div>
            <Link to="/inventory" className="text-xs text-blue-600 hover:underline flex items-center gap-1 mt-2">
              View warehouse catalog <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Invoices Issued</span>
              <div className="w-8 h-8 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-600 flex items-center justify-center">
                <Receipt className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-2">
              {metrics.invoices}
            </div>
            <Link to="/finance" className="text-xs text-blue-600 hover:underline flex items-center gap-1 mt-2">
              Review billing records <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>
      )}

      {/* Quick Feature Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          to="/attendance"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 rounded-2xl p-5 shadow-2xs space-y-2 transition-colors"
        >
          <Smartphone className="w-6 h-6 text-emerald-600" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">Mobile Attendance</h3>
          <p className="text-xs text-slate-500">Punch daily in/out from your own phone fingerprint or front camera.</p>
        </Link>

        <Link
          to="/payroll"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 rounded-2xl p-5 shadow-2xs space-y-2 transition-colors"
        >
          <Calculator className="w-6 h-6 text-blue-600" />
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">
            {isEmployee ? 'My Payslips' : 'Payroll & Bonuses'}
          </h3>
          <p className="text-xs text-slate-500">Calculate salaries, attendance adjustments, PF/tax, and bonuses.</p>
        </Link>

        {!isEmployee && (
          <>
            <Link
              to="/imports"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 rounded-2xl p-5 shadow-2xs space-y-2 transition-colors"
            >
              <FileSpreadsheet className="w-6 h-6 text-indigo-600" />
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Excel &amp; Resume Import</h3>
              <p className="text-xs text-slate-500">Bulk upload Excel sheets or extract max details from resumes.</p>
            </Link>

            <Link
              to="/users"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-purple-400 rounded-2xl p-5 shadow-2xs space-y-2 transition-colors"
            >
              <ShieldCheck className="w-6 h-6 text-purple-600" />
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Users &amp; Biometrics</h3>
              <p className="text-xs text-slate-500">Register tenant users with RBAC roles &amp; phone biometric setup.</p>
            </Link>
          </>
        )}
      </div>
    </div>
  );
};
