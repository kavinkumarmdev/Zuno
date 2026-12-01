import React, { useState, useEffect } from 'react';
import {
  Brain,
  Sparkles,
  Play,
  Trash2,
  Download,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
  Search,
  MessageSquarePlus,
  Lock,
  Cpu,
  AlertCircle,
} from 'lucide-react';
import { aiApi } from '../../services/ai-api.service';
import { useAuth } from '../../stores/auth-store';

interface TrainableIntent {
  id: string;
  label: string;
  category: string;
  needsReply: boolean;
}

interface TrainingExample {
  id: string;
  userPrompt: string;
  intent: string;
  customReply?: string | null;
  keywords?: string[] | null;
  hitCount: number;
  createdAt: string;
}

const STARTER_SAMPLES = [
  {
    label: 'Pay Day -> Run Payroll',
    userPrompt: 'pay day',
    intent: 'calculate_payroll',
    customReply: '',
  },
  {
    label: 'Leave Policy Q&A',
    userPrompt: 'what is our annual leave policy',
    intent: 'custom_qa',
    customReply: 'All full-time employees receive 24 paid annual leaves plus 10 public holidays per calendar year.',
  },
  {
    label: 'Morning Briefing -> ERP Metrics',
    userPrompt: 'morning briefing',
    intent: 'get_erp_metrics',
    customReply: '',
  },
];

export const AiTrainerPage: React.FC = () => {
  const { user, tenant } = useAuth();
  const role = (user?.userType || 'OWNER').toUpperCase();
  const isEmployee = role === 'EMPLOYEE';

  const [intents, setIntents] = useState<TrainableIntent[]>([]);
  const [examples, setExamples] = useState<TrainingExample[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retraining, setRetraining] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Add example form
  const [userPrompt, setUserPrompt] = useState('');
  const [intent, setIntent] = useState('custom_qa');
  const [customReply, setCustomReply] = useState('');
  const [keywordsText, setKeywordsText] = useState('');

  // Live sandbox tester
  const [testPrompt, setTestPrompt] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  // Filter table
  const [searchTerm, setSearchTerm] = useState('');

  const loadData = async () => {
    if (isEmployee) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [intentList, data] = await Promise.all([
        aiApi.getTrainableIntents(),
        aiApi.getTrainingExamples(),
      ]);
      setIntents(intentList || []);
      setExamples(data?.examples || []);
      setStats(data?.stats || null);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || 'Failed to load AI training workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user?.userType, tenant?.id]);

  const handleSaveExample = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userPrompt.trim()) {
      setErrorMsg('Please enter an example user phrase or question.');
      return;
    }
    if (intent === 'custom_qa' && !customReply.trim()) {
      setErrorMsg('Please enter the custom answer Zuno AI should respond with.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const res = await aiApi.addTrainingExample({
        userPrompt: userPrompt.trim(),
        intent,
        customReply: intent === 'custom_qa' ? customReply.trim() : undefined,
        keywords: keywords.length > 0 ? keywords : undefined,
      });

      setExamples((prev) => [res.example, ...prev]);
      setStats(res.stats);
      setStatusMsg(
        `Trained "${res.example.userPrompt}" -> ${res.example.intent}. Model accuracy: ${res.stats?.accuracyPercent ?? 100}%`,
      );
      setUserPrompt('');
      setCustomReply('');
      setKeywordsText('');
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || 'Failed to save training rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleRetrain = async () => {
    setRetraining(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updatedStats = await aiApi.retrainModel();
      setStats(updatedStats);
      setStatusMsg(
        `Model retrained! ${updatedStats.examplesCount} custom examples, ${updatedStats.vocabularySize} vocab tokens, ${updatedStats.accuracyPercent}% accuracy.`,
      );
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || 'Retrain failed.');
    } finally {
      setRetraining(false);
    }
  };

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPrompt.trim()) return;
    setTesting(true);
    setErrorMsg(null);
    try {
      const res = await aiApi.testModel(testPrompt.trim());
      setTestResult(res.prediction);
      if (res.stats) setStats(res.stats);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || 'Model prediction test failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await aiApi.deleteTrainingExample(id);
      setExamples((prev) => prev.filter((item) => item.id !== id));
      if (res?.stats) setStats(res.stats);
      setStatusMsg('Training example removed and model retrained.');
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || 'Could not remove example.');
    }
  };

  const handleExportJsonl = async () => {
    try {
      const data = await aiApi.exportTrainingJsonl();
      const blob = new Blob([data.jsonl || ''], { type: 'application/jsonl' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = data.filename || 'zuno-ai-training.jsonl';
      link.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Exported ${data.count} training pairs as ${data.filename}.`);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || 'Export failed.');
    }
  };

  if (isEmployee) {
    return (
      <div className="max-w-2xl mx-auto mt-10 p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Admin / Manager Privileges Required</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Your active role is <span className="font-mono font-semibold">EMPLOYEE</span>. Only workspace Owners, Admins, or Department Managers can inspect or train the company AI model.
        </p>
      </div>
    );
  }

  const filteredExamples = examples.filter((ex) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      ex.userPrompt.toLowerCase().includes(q) ||
      ex.intent.toLowerCase().includes(q) ||
      (ex.customReply || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header Banner */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Brain className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white">
                AI Model Trainer &amp; Knowledge Studio
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                Tenant Isolated
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Teach Zuno AI your company&apos;s shortcuts, vocabulary, and policies. Retrains your tenant TF-IDF classifier &amp; LLM few-shot context immediately.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportJsonl}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSONL</span>
          </button>
          <button
            type="button"
            onClick={handleRetrain}
            disabled={retraining}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retraining ? 'animate-spin' : ''}`} />
            <span>{retraining ? 'Training...' : 'Train Model Now'}</span>
          </button>
        </div>
      </div>

      {/* Status / Error Alerts */}
      {statusMsg && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs sm:text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Model Telemetry Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Trained Examples</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {stats?.examplesCount ?? examples.length}
          </div>
          <div className="text-[11px] text-indigo-600 dark:text-indigo-400 mt-1">
            + {stats?.builtinAnchorsCount ?? 19} ERP intent anchors
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Vocabulary Tokens</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {stats?.vocabularySize ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Unigrams + Bigrams</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Model Accuracy</div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {stats?.accuracyPercent ?? 100}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Self-consistency benchmark</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Cpu className="w-3.5 h-3.5 text-indigo-500" /> Active Classifier
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white mt-1.5 leading-snug">
            TF-IDF + Cosine + Few-Shot
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1">
            <ShieldCheck className="w-3 h-3" /> Strictly {tenant?.tenantName || 'Tenant'} only
          </div>
        </div>
      </div>

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Teach New Example Form */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-4 h-fit">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Teach New AI Behavior</h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STARTER_SAMPLES.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setUserPrompt(s.userPrompt);
                  setIntent(s.intent);
                  setCustomReply(s.customReply);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 hover:bg-indigo-100 transition-colors cursor-pointer"
              >
                + {s.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSaveExample} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                When user asks or types:
              </label>
              <input
                type="text"
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                placeholder="e.g., pay day  OR  what is our dress code?"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                AI should trigger / respond with:
              </label>
              <select
                value={intent}
                onChange={(e) => setIntent(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              >
                {(intents.length > 0
                  ? intents
                  : [{ id: 'custom_qa', label: 'Custom Answer / Company SOP', category: 'Knowledge', needsReply: true }]
                ).map((item) => (
                  <option key={item.id} value={item.id}>
                    [{item.category}] {item.label} ({item.id})
                  </option>
                ))}
              </select>
            </div>

            {intent === 'custom_qa' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Exact Custom Answer / Company Knowledge:
                </label>
                <textarea
                  rows={3}
                  value={customReply}
                  onChange={(e) => setCustomReply(e.target.value)}
                  placeholder="Enter the exact policy, SOP, or answer Zuno AI should reply with..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Extra Boost Keywords <span className="font-normal text-slate-400">(optional, comma separated)</span>
              </label>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="e.g., payday, payout, month end"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{saving ? 'Saving & Training...' : 'Save Example & Retrain'}</span>
            </button>
          </form>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <strong>Pro Tip:</strong> You can also teach directly in AI Copilot chat by typing{' '}
            <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700">
              Train: &quot;pay day&quot; -&gt; calculate_payroll
            </code>
          </p>
        </div>

        {/* Right: Sandbox Test & Trained Dataset */}
        <div className="lg:col-span-7 space-y-5">
          {/* Sandbox Tester */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Play className="w-4 h-4 text-emerald-600" />
                Live Model Prediction Sandbox
              </h2>
              <span className="text-[11px] text-slate-400">Zero DB writes during test</span>
            </div>

            <form onSubmit={handleTest} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                placeholder="Test a phrase (e.g. 'is today pay day' or 'annual leaves')"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={testing || !testPrompt.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
              >
                {testing ? 'Predicting...' : 'Test Prediction'}
              </button>
            </form>

            {testResult && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">Predicted Intent:</span>
                    <span className="px-2 py-0.5 rounded-md font-mono font-semibold bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                      {testResult.intent}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 uppercase text-[10px] font-bold">
                      {testResult.source}
                    </span>
                  </div>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    Confidence: {Math.round((testResult.confidence || 0) * 100)}%
                  </span>
                </div>
                {testResult.matchedExamplePrompt && (
                  <div className="text-slate-500 dark:text-slate-400">
                    Matched Example: <span className="font-medium text-slate-700 dark:text-slate-200">&quot;{testResult.matchedExamplePrompt}&quot;</span>
                  </div>
                )}
                {testResult.customReply && (
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-slate-800 dark:text-slate-200">
                    <strong>Answer Preview:</strong> {testResult.customReply}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Trained Examples List */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Company Training Dataset ({filteredExamples.length})
              </h2>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter examples..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs text-slate-500">Loading trained examples...</div>
            ) : filteredExamples.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                <Brain className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No custom training rules saved yet for your company. Add one on the left to specialize Zuno AI!
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {filteredExamples.map((ex) => (
                  <div
                    key={ex.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">
                          &quot;{ex.userPrompt}&quot;
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                          {ex.intent}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-medium">
                          {ex.hitCount} hits
                        </span>
                      </div>
                      {ex.customReply && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                          Reply: {ex.customReply}
                        </p>
                      )}
                      {Array.isArray(ex.keywords) && ex.keywords.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {ex.keywords.map((kw, kIdx) => (
                            <span
                              key={kIdx}
                              className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-500"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(ex.id)}
                      title="Delete training rule"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
