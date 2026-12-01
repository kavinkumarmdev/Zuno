import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  Bot,
  User,
  CheckCircle2,
  Lock,
  RefreshCw,
  Users,
  Package,
  FileText,
  BarChart2,
  Calculator,
  Gift,
  Smartphone,
  Edit3,
  Brain,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { aiApi, AiResponse } from '../../services/ai-api.service';
import { useAuth } from '../../stores/auth-store';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  action?: AiResponse['actionExecuted'];
  provider?: string;
  timestamp: Date;
}

interface QuickChip {
  label: string;
  icon: any;
  mode: 'template' | 'query';
  prompt: string;
}

function renderInlineMarkdown(text: string, isUser: boolean): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className={isUser ? 'font-bold text-white' : 'font-semibold text-slate-950 dark:text-white'}
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className={
            isUser
              ? 'px-1.5 py-0.5 rounded bg-white/20 font-mono text-[11px] text-white'
              : 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-indigo-600 dark:text-indigo-300'
          }
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const AiCopilotPage: React.FC = () => {
  const { user, tenant } = useAuth();
  const userRole = (user?.userType || 'OWNER').toUpperCase();
  const isEmployee = userRole === 'EMPLOYEE';

  const [input, setInput] = useState('');
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [config, setConfig] = useState<any>(null);
  const [trainableIntents, setTrainableIntents] = useState<any[]>([]);
  const [trainTargetPrompt, setTrainTargetPrompt] = useState<string | null>(null);
  const [trainIntent, setTrainIntent] = useState('custom_qa');
  const [trainCustomReply, setTrainCustomReply] = useState('');
  const [trainSaving, setTrainSaving] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'init',
      role: 'assistant',
      content: isEmployee
        ? `👋 **Hello ${user?.fullName || user?.username}!** (Role: \`EMPLOYEE\` | Strictly Scoped)
You can ask me about your own data:
- 💰 *"Show my payslip and bonus breakdown"*
- 📱 *"Check my attendance status for today"*
*(Tenant isolation & RBAC strictly protect company salaries, other employees, and inventory.)*`
        : `👋 **Hello ${user?.fullName || user?.username}!** (Role: \`${userRole}\` | Tenant: **${tenant?.tenantName || 'Active'}**)
I manage your organization's **PostgreSQL Database** strictly inside your tenant boundary.

Tap any chip below: **Query chips** view live data immediately, and **Action chips** fill an editable sample template so you never accidentally insert duplicate records!`,
      timestamp: new Date(),
    },
  ]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    aiApi.getConfig().then(setConfig).catch(() => {});
    if (!isEmployee) {
      aiApi.getTrainableIntents().then(setTrainableIntents).catch(() => {});
    }
  }, [user?.userType, isEmployee]);

  // Scroll only inside the chat stream (never scrolls parent <main> or clips top banner)
  useEffect(() => {
    if (messages.length > 1 || loading) {
      const el = messagesContainerRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
    }
  }, [messages, loading]);

  const handleSend = async (textToSend?: string) => {
    const prompt = (textToSend ?? input).trim();
    if (!prompt || loading) return;

    setTemplateNotice(null);
    const userMsg: Message = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInput('');
    setLoading(true);

    try {
      const res = await aiApi.sendMessage(prompt, conversationId);
      if (res.conversationId) setConversationId(res.conversationId);

      const aiMsg: Message = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        action: res.actionExecuted,
        provider: res.provider,
        timestamp: new Date(),
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: `⚠️ Error executing request: ${err.response?.data?.message || err.message}.`,
          timestamp: new Date(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleChipClick = (chip: QuickChip) => {
    if (chip.mode === 'query') {
      handleSend(chip.prompt);
      return;
    }
    // Action / Write chips fill editable template into input instead of auto-submitting duplicates!
    setInput(chip.prompt);
    setTemplateNotice(`Sample template loaded for "${chip.label}" — edit the details and press Send.`);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  };

  const QUICK_PROMPTS: QuickChip[] = isEmployee
    ? [
        { label: 'My Payslip & Bonus', icon: Calculator, mode: 'query', prompt: 'Show my payslip and bonus breakdown' },
        { label: 'My Attendance Today', icon: Smartphone, mode: 'query', prompt: 'Check my attendance status for today' },
        { label: 'Test RBAC (Blocked)', icon: Lock, mode: 'query', prompt: 'Who has the highest salary?' },
      ]
    : [
        { label: 'List Employees', icon: Users, mode: 'query', prompt: 'List of employees' },
        { label: 'Show Inventory', icon: Package, mode: 'query', prompt: 'Show inventory catalog' },
        { label: 'Team Attendance', icon: Smartphone, mode: 'query', prompt: 'Show team mobile attendance summary' },
        { label: 'ERP Metrics', icon: BarChart2, mode: 'query', prompt: 'Give me our live ERP summary metrics' },
        {
          label: '+ Add Employee',
          icon: Users,
          mode: 'template',
          prompt: 'Add employee [Full Name] as [Designation] in [Department] with ₹[50000] salary',
        },
        {
          label: '+ Award Bonus',
          icon: Gift,
          mode: 'template',
          prompt: 'Give [15%] performance bonus to [Employee Name]',
        },
        {
          label: '+ Calculate Payroll',
          icon: Calculator,
          mode: 'template',
          prompt: 'Calculate monthly payroll for all employees',
        },
        {
          label: '+ Add Inventory',
          icon: Package,
          mode: 'template',
          prompt: 'Add [10] [Product Name] to inventory at $[100] each',
        },
        {
          label: '+ Create Invoice',
          icon: FileText,
          mode: 'template',
          prompt: 'Create invoice for [Customer Name] for $[1500]',
        },
      ];

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full w-full max-w-5xl mx-auto">
      {/* Top AI Security & Status Banner (Responsive, never clipped) */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 sm:px-4 py-2.5 mb-2 sm:mb-3 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-xs shrink-0">
            <Sparkles className="w-4 h-4 animate-pulse" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
              <span>Zuno Role-Based AI Copilot</span>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 truncate max-w-[200px] sm:max-w-none">
                {config?.activeProvider || 'Universal Role-Aware Engine'}
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
              Active Role: <strong className="text-indigo-600 dark:text-indigo-400">{userRole}</strong>
              {config?.allowedAiTools ? ` • ${config.allowedAiTools.length} tools` : ''}
            </p>
          </div>
        </div>
        <div className="self-start sm:self-auto flex items-center gap-2 shrink-0">
          {!isEmployee && (
            <Link
              to="/ai-trainer"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-100 transition-colors"
            >
              <Brain className="w-3 h-3" />
              <span>Train Model ({config?.trainingStats?.examplesCount ?? 0})</span>
            </Link>
          )}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
            <Lock className="w-3 h-3" />
            <span>Tenant Isolated</span>
          </div>
        </div>
      </div>

      {/* Messages Stream (Scrolls independently) */}
      <div
        ref={messagesContainerRef}
        className="flex-1 min-h-0 overflow-y-auto space-y-3 sm:space-y-4 pr-1 pb-3 scrollbar-thin"
      >
        {messages.map((m, mIdx) => {
          const prevUserMsg =
            m.role === 'assistant'
              ? [...messages.slice(0, mIdx)].reverse().find((x) => x.role === 'user')
              : undefined;
          return (
          <div
            key={m.id}
            className={`flex items-start gap-2 sm:gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {m.role === 'assistant' && (
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs mt-1">
                <Bot className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            )}

            <div
              className={`max-w-[90%] sm:max-w-[78%] rounded-2xl p-3 sm:p-4 shadow-2xs break-words ${
                m.role === 'user'
                  ? 'bg-blue-600 text-white rounded-tr-none'
                  : m.action?.denied
                  ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100 rounded-tl-none'
                  : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none'
              }`}
            >
              <div className="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed space-y-1.5">
                {m.content.split('\n').map((line, i) => {
                  const trimmed = line.trim();
                  if (!trimmed) return <div key={i} className="h-1" />;
                  if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    return (
                      <div key={i} className="pl-3 border-l-2 border-indigo-400/50 py-0.5 text-xs sm:text-sm">
                        {renderInlineMarkdown(trimmed.replace(/^[-*]\s*/, ''), m.role === 'user')}
                      </div>
                    );
                  }
                  return <p key={i}>{renderInlineMarkdown(line, m.role === 'user')}</p>;
                })}
              </div>

              {m.action && (
                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs">
                  {m.action.denied ? (
                    <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>Blocked by RBAC / Tenant Guardrail</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Executed in Tenant DB ({m.action.entity})</span>
                    </div>
                  )}
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-[10px] sm:text-[11px]">
                    {m.action.actionType}
                  </span>
                </div>
              )}

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
                {!isEmployee && m.role === 'assistant' && prevUserMsg ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTrainTargetPrompt(prevUserMsg.content);
                      setTrainIntent('custom_qa');
                      setTrainCustomReply('');
                    }}
                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
                  >
                    <Brain className="w-3 h-3" />
                    <span>Teach AI</span>
                  </button>
                ) : (
                  <span />
                )}
                <span className="opacity-60">
                  {m.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>

            {m.role === 'user' && (
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0 shadow-xs mt-1">
                <User className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            )}
          </div>
          );
        })}

        {loading && (
          <div className="flex items-start gap-2 sm:gap-3">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs animate-pulse">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl rounded-tl-none p-3 shadow-2xs">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-medium">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-500" />
                <span>Verifying role permissions &amp; querying tenant database...</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls (Sticky inside flex column, responsive) */}
      <div className="shrink-0 pt-1 space-y-2">
        {/* Quick Prompt Chips: Wrap on desktop, smooth scroll on mobile */}
        <div className="flex sm:flex-wrap items-center gap-1.5 overflow-x-auto sm:overflow-visible pb-1 sm:pb-0 scrollbar-none">
          {QUICK_PROMPTS.map((qp, idx) => {
            const Icon = qp.icon;
            const isTemplate = qp.mode === 'template';
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleChipClick(qp)}
                title={isTemplate ? 'Click to fill editable sample in input box' : 'Click to run read-only query'}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border whitespace-nowrap text-[11px] sm:text-xs font-medium transition-colors shadow-2xs cursor-pointer shrink-0 ${
                  isTemplate
                    ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-blue-500 shrink-0" />
                <span>{qp.label}</span>
              </button>
            );
          })}
        </div>

        {/* Template helper indicator */}
        {templateNotice && (
          <div className="flex items-center gap-1.5 text-[11px] text-indigo-600 dark:text-indigo-400 px-2 font-medium">
            <Edit3 className="w-3 h-3 shrink-0" />
            <span>{templateNotice}</span>
          </div>
        )}

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="relative"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (templateNotice) setTemplateNotice(null);
            }}
            placeholder="Ask or enter data: 'List of employees', 'Add employee John as Lead with 70000'..."
            disabled={loading}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl pl-3.5 sm:pl-4 pr-12 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="absolute right-1.5 sm:right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white flex items-center justify-center transition-colors shadow-xs cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Inline Teach AI Modal */}
      {trainTargetPrompt !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white text-sm">
                <Brain className="w-4 h-4 text-indigo-600" />
                <span>Teach Zuno AI From Prompt</span>
              </div>
              <button
                type="button"
                onClick={() => setTrainTargetPrompt(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Trigger Phrase
                </label>
                <input
                  type="text"
                  value={trainTargetPrompt}
                  onChange={(e) => setTrainTargetPrompt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Target Intent / Action
                </label>
                <select
                  value={trainIntent}
                  onChange={(e) => setTrainIntent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                >
                  {(trainableIntents.length > 0
                    ? trainableIntents
                    : [{ id: 'custom_qa', label: 'Custom Answer / Company SOP', category: 'Knowledge' }]
                  ).map((item) => (
                    <option key={item.id} value={item.id}>
                      [{item.category}] {item.label}
                    </option>
                  ))}
                </select>
              </div>

              {trainIntent === 'custom_qa' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Custom Reply
                  </label>
                  <textarea
                    rows={3}
                    value={trainCustomReply}
                    onChange={(e) => setTrainCustomReply(e.target.value)}
                    placeholder="What should Zuno AI answer next time someone asks this?"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTrainTargetPrompt(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  trainSaving ||
                  !trainTargetPrompt.trim() ||
                  (trainIntent === 'custom_qa' && !trainCustomReply.trim())
                }
                onClick={async () => {
                  setTrainSaving(true);
                  try {
                    const saved = await aiApi.addTrainingExample({
                      userPrompt: trainTargetPrompt.trim(),
                      intent: trainIntent,
                      customReply: trainIntent === 'custom_qa' ? trainCustomReply.trim() : undefined,
                    });
                    setMessages((prev) => [
                      ...prev,
                      {
                        id: `trained-${Date.now()}`,
                        role: 'assistant',
                        content: `🧠 **Learned & Retrained!** When someone asks *"${saved.example.userPrompt}"*, I will now execute \`${saved.example.intent}\`. (Accuracy: **${saved.stats?.accuracyPercent ?? 100}%**)`,
                        timestamp: new Date(),
                      },
                    ]);
                    aiApi.getConfig().then(setConfig).catch(() => {});
                    setTrainTargetPrompt(null);
                  } finally {
                    setTrainSaving(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {trainSaving ? 'Training...' : 'Save & Retrain'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
