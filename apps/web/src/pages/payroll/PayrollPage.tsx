import React, { useState, useEffect } from 'react';
import {
  Calculator,
  Gift,
  Sparkles,
  CheckCircle2,
  DollarSign,
  Calendar,
  Award,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { payrollApi, hrApi, aiApi } from '../../services/ai-api.service';
import { useAuth } from '../../stores/auth-store';

export const PayrollPage: React.FC = () => {
  const { user } = useAuth();
  const isEmployeeOnly = (user?.userType || '').toUpperCase() === 'EMPLOYEE';

  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [workingDays, setWorkingDays] = useState(22);
  const [taxPercent, setTaxPercent] = useState(5);
  const [pfPercent, setPfPercent] = useState(6);

  const [records, setRecords] = useState<any[]>([]);
  const [bonuses, setBonuses] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [calcLoading, setCalcLoading] = useState(false);

  // Award Bonus Form
  const [bonusEmpId, setBonusEmpId] = useState('');
  const [bonusType, setBonusType] = useState('PERFORMANCE');
  const [bonusMode, setBonusMode] = useState<'amount' | 'percent'>('percent');
  const [bonusValue, setBonusValue] = useState('10');
  const [bonusReason, setBonusReason] = useState('');

  // AI Bar
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      if (isEmployeeOnly) {
        const my = await payrollApi.getMyPayslips();
        setRecords(my?.payslips || []);
        setBonuses(my?.bonuses || []);
      } else {
        const [recs, bons, emps] = await Promise.all([
          payrollApi.getRecords(month, year).catch(() => []),
          payrollApi.getBonuses().catch(() => []),
          hrApi.getEmployees().catch(() => []),
        ]);
        setRecords(recs || []);
        setBonuses(bons || []);
        setEmployees(emps || []);
        if (emps?.length && !bonusEmpId) {
          setBonusEmpId(emps[0].id);
        }
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [month, year, user?.userType]);

  const handleCalculateAll = async () => {
    setCalcLoading(true);
    setNotice(null);
    try {
      const res = await payrollApi.calculate({ month, year, workingDays, taxPercent, pfPercent });
      setNotice({
        type: 'success',
        text: `Calculated payroll for ${res.count} employees (${month}/${year}) — Total Net Payout: ₹${Number(res.totalNetPayroll || 0).toLocaleString('en-IN')}`,
      });
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setCalcLoading(false);
    }
  };

  const handleAwardBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bonusEmpId || !bonusValue) return;
    setNotice(null);
    try {
      const val = Number(bonusValue);
      await payrollApi.awardBonus({
        employeeId: bonusEmpId,
        type: bonusType,
        title: `${bonusType} Bonus`,
        ...(bonusMode === 'percent' ? { percentage: val } : { amount: val }),
        reason: bonusReason || 'Awarded from Payroll Studio',
      });
      setNotice({ type: 'success', text: 'Bonus awarded and applied to monthly payroll!' });
      setBonusReason('');
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await payrollApi.updateStatus(id, status);
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleAiPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setNotice(null);
    try {
      const res = await aiApi.sendMessage(aiPrompt);
      setNotice({ type: 'success', text: res.reply });
      setAiPrompt('');
      await loadData();
    } catch (err: any) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setAiLoading(false);
    }
  };

  const totalNet = records.reduce((s, r) => s + Number(r.netSalary || 0), 0);
  const totalBonuses = records.reduce((s, r) => s + Number(r.bonusAmount || 0), 0);

  return (
    <div className="p-1 sm:p-2 max-w-7xl mx-auto space-y-5 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Calculator className="w-6 h-6 text-emerald-600" />
            {isEmployeeOnly ? 'My Payslips & Bonuses' : 'Payroll, Salary & Bonus Calculator'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isEmployeeOnly
              ? 'Strictly private view of your personal monthly salaries, tax deductions, and bonuses.'
              : 'Automated monthly salary calculations from mobile attendance, performance bonuses, PF & tax deductions.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            Total Payout: ₹{totalNet.toLocaleString('en-IN')}
          </span>
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            Bonuses: ₹{totalBonuses.toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`p-4 rounded-2xl border text-xs sm:text-sm whitespace-pre-wrap flex items-start gap-2.5 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* AI Payroll Command Bar */}
      <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 dark:from-slate-900 dark:via-emerald-950/30 dark:to-slate-900 border border-emerald-200/80 dark:border-emerald-900/40 rounded-2xl p-4 shadow-xs">
        <div className="flex items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
          <Sparkles className="w-4 h-4 text-emerald-600" />
          <span>AI Payroll & Bonus Assistant</span>
        </div>
        <form onSubmit={handleAiPayroll} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder={
              isEmployeeOnly
                ? "Try: 'Show my payslip and bonus breakdown'..."
                : "Try: 'Calculate monthly payroll for all employees' or 'Give 15% performance bonus to Rahul Sharma'..."
            }
            className="flex-1 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-700 rounded-xl px-3.5 sm:px-4 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={!aiPrompt.trim() || aiLoading}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer shrink-0"
          >
            {aiLoading ? 'Running...' : 'Ask AI'}
          </button>
        </form>
      </div>

      {/* Admin/HR Controls: Calculate Payroll & Award Bonus */}
      {!isEmployeeOnly && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Salary Calculator Panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              Monthly Salary Calculator
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Month</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Year</label>
                <input
                  type="number"
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Working Days</label>
                <input
                  type="number"
                  value={workingDays}
                  onChange={(e) => setWorkingDays(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Tax %</label>
                <input
                  type="number"
                  value={taxPercent}
                  onChange={(e) => setTaxPercent(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">PF / Deduction %</label>
                <input
                  type="number"
                  value={pfPercent}
                  onChange={(e) => setPfPercent(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div className="flex items-end">
                <button
                  onClick={handleCalculateAll}
                  disabled={calcLoading}
                  className="w-full py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {calcLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Calculator className="w-3.5 h-3.5" />}
                  <span>Calculate All</span>
                </button>
              </div>
            </div>
          </div>

          {/* Award Bonus Panel */}
          <form
            onSubmit={handleAwardBonus}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Gift className="w-4 h-4 text-amber-600" />
              Award Employee Bonus / Incentive
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Employee</label>
                <select
                  value={bonusEmpId}
                  onChange={(e) => setBonusEmpId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.firstName} {emp.lastName} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Bonus Type</label>
                <select
                  value={bonusType}
                  onChange={(e) => setBonusType(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                >
                  <option value="PERFORMANCE">Performance Bonus</option>
                  <option value="FESTIVAL">Festival Bonus</option>
                  <option value="RETENTION">Retention Bonus</option>
                  <option value="REFERRAL">Referral Bonus</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Mode & Value</label>
                <div className="flex gap-1.5">
                  <select
                    value={bonusMode}
                    onChange={(e) => setBonusMode(e.target.value as any)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2"
                  >
                    <option value="percent">% of Base</option>
                    <option value="amount">Fixed ₹</option>
                  </select>
                  <input
                    type="number"
                    value={bonusValue}
                    onChange={(e) => setBonusValue(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                  />
                </div>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Award Bonus</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Payroll Ledger Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-600" />
            {isEmployeeOnly ? 'My Salary Statements' : `Payroll Sheet (${month}/${year})`}
          </h3>
          <button onClick={loadData} className="text-xs text-blue-600 hover:underline cursor-pointer">
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 uppercase">
              <tr>
                {!isEmployeeOnly && <th className="px-5 py-3">Employee</th>}
                <th className="px-5 py-3">Period</th>
                <th className="px-5 py-3">Base Salary</th>
                <th className="px-5 py-3">Days</th>
                <th className="px-5 py-3">Bonus</th>
                <th className="px-5 py-3">Tax & PF</th>
                <th className="px-5 py-3">Net Pay</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {records.length > 0 ? (
                records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    {!isEmployeeOnly && (
                      <td className="px-5 py-3.5 font-semibold text-slate-900 dark:text-white">
                        {rec.employee?.firstName} {rec.employee?.lastName}
                        <div className="text-[11px] font-normal text-slate-400">{rec.employee?.designation}</div>
                      </td>
                    )}
                    <td className="px-5 py-3.5 font-mono text-xs">{rec.month}/{rec.year}</td>
                    <td className="px-5 py-3.5">₹{Number(rec.baseSalary).toLocaleString('en-IN')}</td>
                    <td className="px-5 py-3.5">{rec.presentDays}/{rec.workingDays}</td>
                    <td className="px-5 py-3.5 text-amber-600 font-medium">+₹{Number(rec.bonusAmount).toLocaleString('en-IN')}</td>
                    <td className="px-5 py-3.5 text-rose-600">
                      -₹{(Number(rec.deductions) + Number(rec.taxAmount)).toLocaleString('en-IN')}
                    </td>
                    <td className="px-5 py-3.5 font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{Number(rec.netSalary).toLocaleString('en-IN')}
                    </td>
                    <td className="px-5 py-3.5">
                      {!isEmployeeOnly ? (
                        <select
                          value={rec.status}
                          onChange={(e) => handleStatusChange(rec.id, e.target.value)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-semibold"
                        >
                          <option value="DRAFT">DRAFT</option>
                          <option value="APPROVED">APPROVED</option>
                          <option value="PAID">PAID</option>
                        </select>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                          {rec.status}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-400">
                    {loading ? 'Loading payroll...' : 'No payroll records generated yet. Click "Calculate All" above!'}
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
