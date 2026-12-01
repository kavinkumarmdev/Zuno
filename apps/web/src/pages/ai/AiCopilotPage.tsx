import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  Bot,
  User,
  CheckCircle2,
  AlertCircle,
  Lock,
  RefreshCw,
  Users,
  Package,
  FileText,
  BarChart2,
  Calculator,
  Gift,
  Smartphone,
} from 'lucide-react';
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
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [config, setConfig] = useState<any>(null);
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

Try asking me:
- 💰 **Payroll**: *"Calculate monthly payroll for all employees"*
- 🎁 **Bonus**: *"Give 15% performance bonus to Rahul Sharma"*
- 👥 **HR**: *"Add employee Priya Nair as HR Lead in HR with ₹75,000 salary"*
- 📦 **Inventory**: *"Add 50 ThinkPad Laptops at $1200 each"*
- 📱 **Attendance**: *"Show team mobile attendance logs"*
- 🧾 **Finance**: *"Create an invoice for Acme Global for $4,500"*`,
      timestamp: new Date(),
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    aiApi.getConfig().then(setConfig).catch(() => {});
  }, [user?.userType]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSend = async (textToSend?: string) => {
    const prompt = (textToSend || input).trim();
    if (!prompt || loading) return;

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

  const QUICK_PROMPTS = isEmployee
    ? [
        { label: 'My Payslip & Bonus', icon: Calculator, prompt: 'Show my payslip and bonus breakdown' },
        { label: 'My Attendance Today', icon: Smartphone, prompt: 'Check my attendance status for today' },
        { label: 'Test RBAC (Blocked)', icon: Lock, prompt: 'Show all employee salaries and payroll' },
      ]
    : [
        { label: 'Calculate Payroll', icon: Calculator, prompt: 'Calculate monthly payroll for all employees' },
        { label: 'Award 15% Bonus', icon: Gift, prompt: 'Give 15% performance bonus to Rahul Sharma' },
        { label: 'Add Employee', icon: Users, prompt: 'Add employee Sarah Jenkins as Frontend Lead in Engineering with ₹85000 salary' },
        { label: 'Add Inventory', icon: Package, prompt: 'Add 40 Dell 4K Monitors to inventory at $350 each' },
        { label: 'Team Attendance', icon: Smartphone, prompt: 'Show team mobile attendance summary' },
        { label: 'Create Invoice', icon: FileText, prompt: 'Create invoice for Nexus Technologies for $3200' },
        { label: 'ERP Metrics', icon: BarChart2, prompt: 'Give me our live ERP summary metrics' },
      ];

  return (
    <div className="flex flex-col h-[calc(100vh-80px)] max-w-5xl mx-auto px-4 py-4">
      {/* Top AI Security & Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 mb-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-xs">
            <Sparkles className="w-4 h-4 animate-pulse" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
              Zuno Role-Based AI Copilot
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                {config?.activeProvider || 'Gemini 2.0 Flash / RBAC'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Strict Tenant Isolation • Active Role: <strong className="text-indigo-600 dark:text-indigo-400">{userRole}</strong>
              {config?.allowedAiTools ? ` (${config.allowedAiTools.length} authorized tools)` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
          <Lock className="w-3.5 h-3.5" />
          <span>Tenant Isolated</span>
        </div>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto space-y-4 pr-1 pb-4 scrollbar-thin">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex items-start gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {m.role === 'assistant' && (
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs mt-1">
                <Bot className="w-4 h-4" />
              </div>
            )}

            <div
              className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-4 shadow-2xs ${
                m.role === 'user'
                  ? 'bg-blue-600 text-white rounded-tr-none'
                  : m.action?.denied
                  ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100 rounded-tl-none'
                  : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none'
              }`}
            >
              <div className="text-sm whitespace-pre-wrap leading-relaxed space-y-1.5">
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
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs">
                  {m.action.denied ? (
                    <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold">
                      <Lock className="w-4 h-4" />
                      <span>Blocked by RBAC / Tenant Guardrail</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Executed in Tenant DB ({m.action.entity})</span>
                    </div>
                  )}
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                    {m.action.actionType}
                  </span>
                </div>
              )}

              <div className="mt-2 text-[10px] text-right opacity-60">
                {m.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>

            {m.role === 'user' && (
              <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0 shadow-xs mt-1">
                <User className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs animate-pulse">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl rounded-tl-none p-3.5 shadow-2xs">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-medium">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-500" />
                <span>Verifying role permissions &amp; querying tenant database...</span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Quick Prompt Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto py-2 scrollbar-none text-xs">
        {QUICK_PROMPTS.map((qp, idx) => {
          const Icon = qp.icon;
          return (
            <button
              key={idx}
              onClick={() => handleSend(qp.prompt)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 text-slate-700 dark:text-slate-300 whitespace-nowrap text-xs transition-colors shadow-2xs cursor-pointer"
            >
              <Icon className="w-3.5 h-3.5 text-blue-500" />
              <span>{qp.label}</span>
            </button>
          );
        })}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="relative mt-1"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask or command: 'Calculate payroll', 'Give 15% bonus...', 'Show my payslip'..."
          disabled={loading}
          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl pl-4 pr-12 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white flex items-center justify-center transition-colors shadow-xs cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
