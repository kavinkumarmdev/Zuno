import React, { useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  UserPlus,
  Briefcase,
  GraduationCap,
  Award,
  Mail,
  Phone,
} from 'lucide-react';
import { importsApi } from '../../services/ai-api.service';

export const SmartImportPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'excel' | 'resume'>('excel');

  // Excel State
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [targetType, setTargetType] = useState<'employees' | 'inventory' | 'payroll_bonus'>('employees');
  const [excelPreview, setExcelPreview] = useState<any>(null);
  const [excelResult, setExcelResult] = useState<any>(null);
  const [excelLoading, setExcelLoading] = useState(false);

  // Resume State
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState('');
  const [resumeData, setResumeData] = useState<any>(null);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [salaryOverride, setSalaryOverride] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleExcelUpload = async (previewOnly: boolean) => {
    if (!excelFile) return;
    setExcelLoading(true);
    setFeedback(null);
    try {
      const res = await importsApi.uploadExcel(excelFile, targetType, previewOnly);
      if (previewOnly) {
        setExcelPreview(res);
        setExcelResult(null);
      } else {
        setExcelResult(res);
        setExcelPreview(null);
        setFeedback({
          type: 'success',
          text: `Imported ${res.importedCount} ${targetType} records successfully (${res.errorCount} skipped).`,
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setExcelLoading(false);
    }
  };

  const handleParseResume = async (autoSave: boolean) => {
    if (!resumeFile && !resumeText.trim()) return;
    setResumeLoading(true);
    setFeedback(null);
    try {
      const res = await importsApi.uploadResume({
        file: resumeFile || undefined,
        rawText: resumeText || undefined,
        autoSave,
        salaryOverride: salaryOverride ? Number(salaryOverride) : undefined,
      });
      setResumeData(res);
      if (autoSave && res.savedEmployee) {
        setFeedback({
          type: 'success',
          text: `Candidate "${res.savedEmployee.firstName} ${res.savedEmployee.lastName}" onboarded with full resume profile!`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: 'Resume parsed! Review the extracted candidate details below and save to HR Database.',
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setResumeLoading(false);
    }
  };

  const profile = resumeData?.extractedProfile;

  return (
    <div className="p-1 sm:p-2 max-w-6xl mx-auto space-y-5 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-indigo-600" />
            Smart Excel &amp; Resume Import Hub
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Import your existing Excel spreadsheets or extract maximum candidate details directly from resumes (PDF, DOCX, TXT).
          </p>
        </div>

        <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl self-start">
          <button
            onClick={() => setActiveTab('excel')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'excel'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Excel / CSV Import
          </button>
          <button
            onClick={() => setActiveTab('resume')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'resume'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" />
            Resume Onboarding (AI)
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {activeTab === 'excel' ? (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  1. Select Destination Module
                </label>
                <select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
                >
                  <option value="employees">HR Employees (Name, Email, Role, Dept, Salary)</option>
                  <option value="inventory">Inventory Catalog (Product, SKU, Category, Qty, Price)</option>
                  <option value="payroll_bonus">Employee Bonuses (Employee, Bonus Amount / %, Reason)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  2. Choose Excel / CSV File (.xlsx, .xls, .csv)
                </label>
                <label className="flex items-center justify-center gap-2 w-full rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 px-4 py-2.5 text-sm cursor-pointer bg-slate-50/50 dark:bg-slate-800/40">
                  <Upload className="w-4 h-4 text-indigo-600" />
                  <span className="truncate">{excelFile ? excelFile.name : 'Select .xlsx / .xls / .csv file'}</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      setExcelFile(e.target.files?.[0] || null);
                      setExcelPreview(null);
                      setExcelResult(null);
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => handleExcelUpload(true)}
                disabled={!excelFile || excelLoading}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Preview Columns &amp; Rows
              </button>
              <button
                onClick={() => handleExcelUpload(false)}
                disabled={!excelFile || excelLoading}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-40 shadow-xs cursor-pointer"
              >
                {excelLoading ? 'Importing...' : 'Import Directly into Database'}
              </button>
            </div>
          </div>

          {excelPreview && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                <span>Previewing {excelPreview.totalRows} rows from &ldquo;{excelPreview.sheetName}&rdquo;</span>
                <span>Detected columns: {(excelPreview.columnsDetected || []).join(', ')}</span>
              </div>
              <div className="overflow-x-auto text-xs">
                <pre className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl overflow-x-auto">
                  {JSON.stringify(excelPreview.preview, null, 2)}
                </pre>
              </div>
            </div>
          )}

          {excelResult && (
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 rounded-2xl p-5 text-xs space-y-2">
              <div className="font-bold text-emerald-700 dark:text-emerald-300">
                Import Summary: {excelResult.importedCount} saved / {excelResult.totalRows} rows
              </div>
              {excelResult.errors?.length > 0 && (
                <div className="text-rose-600">Skipped rows: {JSON.stringify(excelResult.errors)}</div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Resume Onboarding Tab */
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Upload Candidate Resume (PDF, DOCX, TXT)
                </label>
                <label className="flex items-center justify-center gap-2 w-full rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 hover:border-indigo-500 px-4 py-6 text-sm cursor-pointer bg-indigo-50/40 dark:bg-indigo-950/20">
                  <Upload className="w-5 h-5 text-indigo-600" />
                  <span className="truncate font-medium">
                    {resumeFile ? resumeFile.name : 'Choose PDF, DOCX, or TXT Resume'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => setResumeFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                  Or Paste Resume Text Directly
                </label>
                <textarea
                  rows={4}
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder="Paste candidate resume content here to extract all skills, experience, education, contact info..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="number"
                value={salaryOverride}
                onChange={(e) => setSalaryOverride(e.target.value)}
                placeholder="Optional Offered Salary ₹"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs w-48"
              />
              <button
                onClick={() => handleParseResume(false)}
                disabled={(!resumeFile && !resumeText.trim()) || resumeLoading}
                className="px-4 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 disabled:opacity-40 cursor-pointer"
              >
                {resumeLoading ? 'Extracting Details...' : 'Extract Max Details'}
              </button>
              <button
                onClick={() => handleParseResume(true)}
                disabled={(!resumeFile && !resumeText.trim()) || resumeLoading}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Extract &amp; Onboard as Employee</span>
              </button>
            </div>
          </div>

          {profile && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{profile.fullName}</h3>
                  <p className="text-sm text-indigo-600 dark:text-indigo-400 font-semibold">
                    {profile.designation} • {profile.departmentName} ({profile.experienceYears || 0} yrs exp)
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Suggested / Offered Salary</div>
                  <div className="text-lg font-bold text-emerald-600">
                    ₹{Number(profile.suggestedSalary || 0).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <Mail className="w-4 h-4 text-blue-500" />
                  <span>{profile.email || 'Not detected'}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <Phone className="w-4 h-4 text-emerald-500" />
                  <span>{profile.phone || 'Not detected'}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <Briefcase className="w-4 h-4 text-purple-500" />
                  <span className="truncate">{profile.linkedinUrl || 'LinkedIn N/A'}</span>
                </div>
              </div>

              {profile.resumeSummary && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <strong>AI Candidate Summary:</strong> {profile.resumeSummary}
                </div>
              )}

              <div>
                <div className="text-xs font-bold text-slate-500 uppercase mb-2">Extracted Skills ({(profile.skills || []).length})</div>
                <div className="flex flex-wrap gap-1.5">
                  {(profile.skills || []).map((s: string, idx: number) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4" /> Education
                  </div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-300">
                    {(profile.education || []).length > 0
                      ? profile.education.map((ed: any, idx: number) => (
                          <li key={idx}>• {typeof ed === 'string' ? ed : `${ed.degree} ${ed.institution}`}</li>
                        ))
                      : <li>No formal degree lines detected</li>}
                  </ul>
                </div>

                <div>
                  <div className="font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-1.5">
                    <Award className="w-4 h-4" /> Work History &amp; Certifications
                  </div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-300">
                    {(profile.workHistory || []).map((w: any, idx: number) => (
                      <li key={idx}>• {typeof w === 'string' ? w : `${w.company} — ${w.role}`}</li>
                    ))}
                    {(profile.certifications || []).map((c: string, idx: number) => (
                      <li key={`c-${idx}`} className="text-amber-600">★ {c}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
