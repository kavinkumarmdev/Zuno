import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NeonPrismaService } from '../database/neon-prisma.service';
import { ERP_TOOL_DECLARATIONS } from './tools/erp-tools.definition';
import { JwtPayload } from '@zuno/shared-types';
import { AI_TOOL_PERMISSIONS, hasRolePermission } from '../common/rbac/role-permissions';
import { HrService } from '../hr/hr.service';
import { AttendanceService } from '../hr/attendance.service';
import { InventoryService } from '../inventory/inventory.service';
import { FinanceService } from '../finance/finance.service';
import { PayrollService } from '../payroll/payroll.service';
import { AiTrainerService, IntentPrediction } from './ai-trainer.service';

export interface AiChatResponse {
  reply: string;
  conversationId: string;
  actionExecuted?: {
    actionType: string;
    entity: string;
    entityId?: string;
    summary: string;
    denied?: boolean;
    data?: any;
  };
  provider: 'gemini' | 'groq' | 'heuristic-engine';
  securityContext: {
    tenantId: string;
    role: string;
  };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly geminiApiKey: string | undefined;
  private readonly groqApiKey: string | undefined;
  private readonly memoryLogs = new Map<string, any[]>();

  constructor(
    private readonly prisma: NeonPrismaService,
    private readonly configService: ConfigService,
    private readonly hrService: HrService,
    private readonly attendanceService: AttendanceService,
    private readonly inventoryService: InventoryService,
    private readonly financeService: FinanceService,
    private readonly payrollService: PayrollService,
    private readonly trainerService: AiTrainerService,
  ) {
    this.geminiApiKey =
      this.configService.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;
    this.groqApiKey =
      this.configService.get<string>('GROQ_API_KEY') ||
      process.env.GROQ_API_KEY;

    if (this.geminiApiKey) {
      this.logger.log('✨ Role-Aware Gemini AI API initialized (gemini-2.0-flash)');
    } else if (this.groqApiKey) {
      this.logger.log('⚡ Role-Aware Groq AI API initialized (llama-3.3-70b-versatile)');
    } else {
      this.logger.log('ℹ️ No external AI API key configured. Universal Role-Aware DB Engine active.');
    }
  }

  private getAllowedToolsForUser(user: JwtPayload) {
    return ERP_TOOL_DECLARATIONS.filter((tool) => {
      const reqPerms = AI_TOOL_PERMISSIONS[tool.name] || ['*'];
      return hasRolePermission(user.userType, user.permissions, reqPerms);
    });
  }

  private isToolAuthorized(toolName: string, user: JwtPayload): boolean {
    const reqPerms = AI_TOOL_PERMISSIONS[toolName] || ['*'];
    return hasRolePermission(user.userType, user.permissions, reqPerms);
  }

  async processUserMessage(
    prompt: string,
    conversationId: string | undefined,
    user: JwtPayload,
  ): Promise<AiChatResponse> {
    const cleanPrompt = String(prompt || '').trim();
    const tenantId = user.tenantId;
    const convId = await this.ensureConversation(conversationId, tenantId, user.sub, cleanPrompt || 'Chat');

    if (!cleanPrompt) {
      return {
        reply: 'Please type a question or instruction (for example: *"List of employees"* or *"Add employee Sarah Jenkins as Frontend Lead"*).',
        conversationId: convId,
        provider: this.geminiApiKey ? 'gemini' : this.groqApiKey ? 'groq' : 'heuristic-engine',
        securityContext: { tenantId, role: user.userType },
      };
    }

    // Prevent unedited sample template placeholders like [Full Name] from saving dummy data
    const uneditedPlaceholders = cleanPrompt.match(/\[(Full Name|Designation|Department|Employee Name|Product Name|Customer Name|Quantity|Price|Amount)\]/gi);
    if (uneditedPlaceholders && uneditedPlaceholders.length > 0) {
      return {
        reply: `✏️ Please replace the template placeholder(s) **${uneditedPlaceholders.join(', ')}** with your actual details before sending, so no sample/dummy data is saved to your database.`,
        conversationId: convId,
        provider: this.geminiApiKey ? 'gemini' : this.groqApiKey ? 'groq' : 'heuristic-engine',
        securityContext: { tenantId, role: user.userType },
      };
    }

    const history = await this.getRecentMessages(convId);
    await this.saveMessage(convId, 'user', cleanPrompt);

    const lower = cleanPrompt.toLowerCase();
    if (
      (lower.includes('other tenant') ||
        lower.includes('all tenants') ||
        lower.includes('another company') ||
        lower.includes('other company') ||
        lower.includes('all companies')) &&
      (lower.includes('data') || lower.includes('show') || lower.includes('list') || lower.includes('give'))
    ) {
      const deniedMsg = `🔒 **Tenant Isolation Security Guardrail:**
Cross-tenant data access is strictly prohibited. You are authenticated under Tenant \`${tenantId}\` as **${user.userType}**. All AI queries and records are isolated strictly within your organization's boundary.`;
      await this.logAiAction(user, 'CROSS_TENANT_BLOCKED', 'Security', null, cleanPrompt, { blocked: true }, 'DENIED');
      await this.saveMessage(convId, 'assistant', deniedMsg, { denied: true });
      return {
        reply: deniedMsg,
        conversationId: convId,
        actionExecuted: { actionType: 'SECURITY_DENIED', entity: 'TenantBoundary', summary: 'Blocked cross-tenant query', denied: true },
        provider: this.geminiApiKey ? 'gemini' : this.groqApiKey ? 'groq' : 'heuristic-engine',
        securityContext: { tenantId, role: user.userType },
      };
    }

    let result: AiChatResponse | null = null;

    // Inline training command support ("Train: when I say '...' run calculate_payroll" or "Learn: '...' means ...")
    const inlineTrained = await this.handleInlineTrainingCommand(cleanPrompt, user, convId);
    if (inlineTrained) {
      await this.saveMessage(convId, 'assistant', inlineTrained.reply, inlineTrained.actionExecuted);
      return inlineTrained;
    }

    // Check tenant-specific custom trained rules before external LLM or static heuristics
    const normalizedForTrain = this.normalizePromptText(cleanPrompt);
    const customPrediction = await this.trainerService.predictIntent(tenantId, normalizedForTrain);
    if (
      customPrediction.matched &&
      customPrediction.source === 'custom' &&
      (customPrediction.confidence >= 0.85 ||
        (customPrediction.intent === 'custom_qa' && customPrediction.confidence >= 0.7))
    ) {
      result = await this.executeTrainedPrediction(customPrediction, cleanPrompt, user, convId);
      await this.saveMessage(convId, 'assistant', result.reply, result.actionExecuted);
      return result;
    }

    if (this.geminiApiKey) {
      try {
        result = await this.callGeminiWithTools(cleanPrompt, user, convId, history);
      } catch (err: any) {
        this.logger.warn(`Gemini call fallback (${err.message})`);
      }
    }

    if (!result && this.groqApiKey) {
      try {
        result = await this.callGroqWithTools(cleanPrompt, user, convId, history);
      } catch (err: any) {
        this.logger.warn(`Groq call fallback (${err.message})`);
      }
    }

    if (!result) {
      result = await this.executeUniversalNlpEngine(cleanPrompt, user, convId, customPrediction);
    }

    await this.saveMessage(convId, 'assistant', result.reply, result.actionExecuted);
    return result;
  }

  /**
   * Support teaching the AI directly inside chat:
   * - Train: "pay day" -> calculate_payroll
   * - Learn: "wifi password" -> "Guest-5G / Zuno2026"
   * - Teach AI: when I say "salary cycle" run calculate_payroll
   */
  private async handleInlineTrainingCommand(
    prompt: string,
    user: JwtPayload,
    conversationId: string,
  ): Promise<AiChatResponse | null> {
    const match = prompt.trim().match(/^(?:train|learn|teach(?:\s+ai)?)\s*[:\-]\s*(.+)$/i);
    if (!match) return null;

    if (user.userType === 'EMPLOYEE') {
      return {
        reply: `🔒 **Training Access Denied:** Only Owners, Admins, or Managers can train custom AI rules for your company workspace.`,
        conversationId,
        actionExecuted: {
          actionType: 'ACCESS_DENIED',
          entity: 'AiTrainer',
          summary: 'Denied inline AI training by EMPLOYEE role',
          denied: true,
        },
        provider: 'heuristic-engine',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    const body = match[1].trim();
    const arrowParts = body.split(/\s*(?:->|=>|::|=)\s*/);
    let sourcePhrase = '';
    let targetRaw = '';

    if (arrowParts.length >= 2) {
      sourcePhrase = arrowParts[0].replace(/^["']|["']$/g, '').trim();
      targetRaw = arrowParts.slice(1).join(' -> ').replace(/^["']|["']$/g, '').trim();
    } else {
      const whenMatch = body.match(/when\s+(?:i|we|user)\s+(?:say|ask|type)\s+["']?([^"']+)["']?\s+(?:run|call|execute|reply|answer|means)\s+(.+)$/i);
      const meansMatch = body.match(/["']([^"']+)["']\s+(?:means|replies|answers|runs)\s+(.+)$/i);
      const picked = whenMatch || meansMatch;
      if (picked) {
        sourcePhrase = picked[1].trim();
        targetRaw = picked[2].replace(/^["']|["']$/g, '').trim();
      }
    }

    if (!sourcePhrase || !targetRaw) {
      return {
        reply: `🧠 **How to Train in Chat:**
Use one of these formats (or open the **AI Model Trainer** page in the sidebar):
- \`Train: "pay day" -> calculate_payroll\`
- \`Learn: "leave policy" -> "Employees get 24 paid leaves annually."\`
- \`Teach AI: when I say "daily check" run get_attendance_summary\``,
        conversationId,
        provider: 'heuristic-engine',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    const validIntentIds = new Set(this.trainerService.getSupportedIntents().map((i) => i.id));
    const normalizedTarget = targetRaw.toLowerCase().replace(/\s+/g, '_');
    const isDirectIntent = validIntentIds.has(normalizedTarget) && normalizedTarget !== 'custom_qa';

    const saved = await this.trainerService.addExample(user, {
      userPrompt: sourcePhrase,
      intent: isDirectIntent ? normalizedTarget : 'custom_qa',
      customReply: isDirectIntent ? undefined : targetRaw,
    });

    await this.logAiAction(
      user,
      'AI_MODEL_TRAINED',
      'AiTrainingExample',
      saved.example.id,
      prompt,
      { userPrompt: saved.example.userPrompt, intent: saved.example.intent },
      'SUCCESS',
    );

    return {
      reply: `🧠 **AI Model Trained & Retrained Successfully!**
- **Trigger Phrase**: \`"${saved.example.userPrompt}"\`
- **Mapped Behavior**: \`${saved.example.intent}\`${saved.example.customReply ? `\n- **Trained Answer**: "${saved.example.customReply}"` : ''}
- **Tenant Model Stats**: **${saved.stats.examplesCount}** custom examples | **${saved.stats.vocabularySize}** vocab tokens | **${saved.stats.accuracyPercent}%** self-check accuracy.`,
      conversationId,
      actionExecuted: {
        actionType: 'AI_MODEL_TRAINED',
        entity: 'AiTrainingExample',
        entityId: saved.example.id,
        summary: `Trained "${saved.example.userPrompt}" -> ${saved.example.intent}`,
        data: saved,
      },
      provider: 'heuristic-engine',
      securityContext: { tenantId: user.tenantId, role: user.userType },
    };
  }

  private async executeTrainedPrediction(
    prediction: IntentPrediction,
    rawPrompt: string,
    user: JwtPayload,
    conversationId: string,
  ): Promise<AiChatResponse> {
    await this.trainerService.recordHit(user.tenantId, prediction.exampleId);

    if (prediction.intent === 'custom_qa') {
      const reply = `${prediction.customReply}\n\n_(Matched trained workspace knowledge: "${prediction.matchedExamplePrompt}" • Confidence ${Math.round(prediction.confidence * 100)}%)_`;
      await this.logAiAction(
        user,
        'CUSTOM_TRAINED_QA',
        'AiTrainingExample',
        prediction.exampleId || null,
        rawPrompt,
        { matchedPrompt: prediction.matchedExamplePrompt, confidence: prediction.confidence },
        'SUCCESS',
      );
      return {
        reply,
        conversationId,
        actionExecuted: {
          actionType: 'CUSTOM_TRAINED_QA',
          entity: 'AiTrainingExample',
          entityId: prediction.exampleId,
          summary: `Answered from trained knowledge (${Math.round(prediction.confidence * 100)}% match)`,
          data: prediction,
        },
        provider: 'heuristic-engine',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    const exec = await this.dispatchTool(
      prediction.intent,
      prediction.defaultArgs || {},
      user,
      rawPrompt,
    );
    return {
      reply: exec.denied
        ? exec.userMessage
        : `${exec.userMessage}\n\n_(Triggered via trained rule "${prediction.matchedExamplePrompt}" • ${Math.round(prediction.confidence * 100)}% match)_`,
      conversationId,
      actionExecuted: {
        actionType: exec.denied ? 'ACCESS_DENIED' : prediction.intent.toUpperCase(),
        entity: exec.entity,
        entityId: exec.entityId,
        summary: exec.summary,
        denied: !!exec.denied,
        data: exec.data,
      },
      provider: 'heuristic-engine',
      securityContext: { tenantId: user.tenantId, role: user.userType },
    };
  }

  // ============================================================================
  // 1. GOOGLE GEMINI FREE TIER ENGINE (Multi-turn + Function Calling)
  // ============================================================================

  private async callGeminiWithTools(
    prompt: string,
    user: JwtPayload,
    conversationId: string,
    history: Array<{ role: string; content: string }>,
  ): Promise<AiChatResponse> {
    const model = 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`;
    const allowedTools = this.getAllowedToolsForUser(user);
    const fewShotContext = await this.trainerService.getFewShotPromptContext(user.tenantId);

    const systemInstruction = {
      parts: [
        {
          text: `You are Zuno AI, a smart, strictly role-scoped, multi-tenant ERP, HR, Payroll, Attendance & Inventory Copilot.
Current Security Context:
- User: ${user.username} (${user.email})
- Role: ${user.userType}
- Tenant ID: ${user.tenantId}

Rules:
1. Understand ANY user phrasing, shorthand, or spelling mistakes.
2. NEVER access or expose data from another tenant.
3. Only execute tools allowed for ${user.userType}. If asked to perform an unauthorized action, explain clearly that ${user.userType} does not have permission.
4. Always invoke the relevant tool(s) to read or update the real database, then give an exact, friendly answer grounded in the database output.${fewShotContext}`,
        },
      ],
    };

    const contents: any[] = [
      ...history.slice(-6).map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.content }],
      })),
      { role: 'user', parts: [{ text: prompt }] },
    ];

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction,
        contents,
        ...(allowedTools.length > 0 ? { tools: [{ functionDeclarations: allowedTools }] } : {}),
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini API error: ${response.status} - ${errText}`);
    }

    const data: any = await response.json();
    const candidateContent = data.candidates?.[0]?.content;
    const parts = candidateContent?.parts || [];
    const functionCallPart = parts.find((p: any) => p.functionCall);

    if (functionCallPart?.functionCall) {
      const { name, args } = functionCallPart.functionCall;
      const execResult = await this.dispatchTool(name, args || {}, user, prompt);

      let finalReply = execResult.userMessage;
      try {
        const followUpRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction,
            contents: [
              ...contents,
              candidateContent,
              {
                role: 'user',
                parts: [
                  {
                    functionResponse: {
                      name,
                      response: {
                        summary: execResult.summary,
                        denied: !!execResult.denied,
                        data: execResult.data ?? null,
                      },
                    },
                  },
                ],
              },
            ],
            ...(allowedTools.length > 0 ? { tools: [{ functionDeclarations: allowedTools }] } : {}),
          }),
        });
        if (followUpRes.ok) {
          const followData: any = await followUpRes.json();
          const synthText = followData.candidates?.[0]?.content?.parts
            ?.map((p: any) => p.text)
            .filter(Boolean)
            .join('\n');
          if (synthText && synthText.trim().length > 0) {
            finalReply = synthText.trim();
          }
        }
      } catch {}

      return {
        reply: finalReply,
        conversationId,
        actionExecuted: {
          actionType: execResult.denied ? 'ACCESS_DENIED' : name.toUpperCase(),
          entity: execResult.entity,
          entityId: execResult.entityId,
          summary: execResult.summary,
          denied: !!execResult.denied,
          data: execResult.data,
        },
        provider: 'gemini',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    const replyText = parts.map((p: any) => p.text).filter(Boolean).join('\n') || 'Request processed.';
    return {
      reply: replyText,
      conversationId,
      provider: 'gemini',
      securityContext: { tenantId: user.tenantId, role: user.userType },
    };
  }

  // ============================================================================
  // 2. GROQ FREE TIER FALLBACK (Llama 3.3 70B OpenAI-Compatible Tool Calling)
  // ============================================================================

  private async callGroqWithTools(
    prompt: string,
    user: JwtPayload,
    conversationId: string,
    history: Array<{ role: string; content: string }>,
  ): Promise<AiChatResponse> {
    const url = 'https://api.groq.com/openai/v1/chat/completions';
    const allowedTools = this.getAllowedToolsForUser(user).map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: this.convertSchemaToLowerTypes(t.parameters),
      },
    }));

    const fewShotContext = await this.trainerService.getFewShotPromptContext(user.tenantId);
    const messages: any[] = [
      {
        role: 'system',
        content: `You are Zuno AI ERP Copilot for tenant ${user.tenantId} (Role: ${user.userType}). Use tools to read/write DB accurately.${fewShotContext}`,
      },
      ...history.slice(-6).map((h) => ({
        role: h.role === 'assistant' ? 'assistant' : 'user',
        content: h.content,
      })),
      { role: 'user', content: prompt },
    ];

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.groqApiKey}`,
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages,
        ...(allowedTools.length > 0 ? { tools: allowedTools, tool_choice: 'auto' } : {}),
      }),
    });

    if (!res.ok) throw new Error(`Groq status ${res.status}`);
    const data: any = await res.json();
    const choice = data.choices?.[0]?.message;

    if (choice?.tool_calls?.length > 0) {
      const tc = choice.tool_calls[0];
      const name = tc.function.name;
      const args = JSON.parse(tc.function.arguments || '{}');
      const execResult = await this.dispatchTool(name, args, user, prompt);

      return {
        reply: execResult.userMessage,
        conversationId,
        actionExecuted: {
          actionType: execResult.denied ? 'ACCESS_DENIED' : name.toUpperCase(),
          entity: execResult.entity,
          entityId: execResult.entityId,
          summary: execResult.summary,
          denied: !!execResult.denied,
          data: execResult.data,
        },
        provider: 'groq',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    return {
      reply: choice?.content || 'Processed.',
      conversationId,
      provider: 'groq',
      securityContext: { tenantId: user.tenantId, role: user.userType },
    };
  }

  private convertSchemaToLowerTypes(schema: any): any {
    if (!schema || typeof schema !== 'object') return schema;
    const out: any = Array.isArray(schema) ? [] : {};
    for (const [k, v] of Object.entries(schema)) {
      if (k === 'type' && typeof v === 'string') out[k] = v.toLowerCase();
      else out[k] = this.convertSchemaToLowerTypes(v);
    }
    return out;
  }

  // ============================================================================
  // 3. UNIVERSAL ROLE-AWARE NLP + LIVE DATABASE ENGINE (Works Zero-Config Offline)
  // ============================================================================

  /**
   * Normalize common typos, abbreviations & casual spelling so any user prompt resolves cleanly
   */
  private normalizePromptText(raw: string): string {
    const replacements: Array<[RegExp, string]> = [
      [/\b(employe|emplyee|employes|employess|empl|staf|staffs|wrkrs)\b/gi, 'employees'],
      [/\b(salery|sallery|salry|slary|paycheck|wage|wages|ctc)\b/gi, 'salary'],
      [/\b(bonues|bonous|bonuss|bns|incentives)\b/gi, 'bonus'],
      [/\b(inventery|inventry|invntory|invtory|stck|stok)\b/gi, 'inventory'],
      [/\b(prodcut|prodct|prods|pruduct|itms)\b/gi, 'product'],
      [/\b(attance|attendence|atendance|attndance|atndnce)\b/gi, 'attendance'],
      [/\b(invoce|invoise|invocie|invoic|bills)\b/gi, 'invoice'],
      [/\b(payrol|payrll|payrols)\b/gi, 'payroll'],
      [/\b(calcualte|calclate|caluclate|cal|calc)\b/gi, 'calculate'],
      [/\b(departmnt|departemnt|depts|dept)\b/gi, 'department'],
      [/\b(upadte|updat|chagne|chng|edit|modify)\b/gi, 'update'],
      [/\b(delte|delet|remvoe|remov)\b/gi, 'delete'],
      [/\b(proment|promt)\b/gi, 'prompt'],
    ];

    let normalized = raw;
    for (const [pattern, target] of replacements) {
      normalized = normalized.replace(pattern, target);
    }
    return normalized;
  }

  private async executeUniversalNlpEngine(
    prompt: string,
    user: JwtPayload,
    conversationId: string,
    precomputedPrediction?: IntentPrediction,
  ): Promise<AiChatResponse> {
    const text = prompt.trim();
    const norm = this.normalizePromptText(text);
    const lower = norm.toLowerCase();

    const trainedMatch =
      precomputedPrediction ?? (await this.trainerService.predictIntent(user.tenantId, norm));
    if (trainedMatch.matched && trainedMatch.source === 'custom' && trainedMatch.confidence >= 0.58) {
      return this.executeTrainedPrediction(trainedMatch, prompt, user, conversationId);
    }

    let exec: any = null;
    let actionName = 'HELP';

    const hasAny = (...terms: string[]) => terms.some((t) => lower.includes(t));
    const isAddIntent = /\b(add|create|new|hire|onboard|register|insert|save|make)\b/i.test(lower);
    const isUpdateIntent = /\b(update|change|set|promote|edit|modify|raise|increase)\b/i.test(lower);
    const isDeleteIntent = /\b(delete|remove|terminate|fire|drop)\b/i.test(lower);
    const isReadIntent = /\b(list|show|get|all|view|fetch|display|find|search|who|how many|how much|tell|what|check|directory|details|report|which|highest|lowest|max|min|total|sum|average|avg)\b/i.test(lower);

    // 1. SELF-SERVICE PAYSLIP / MY SALARY
    if (
      hasAny('my salary', 'my payslip', 'my bonus', 'my pay') ||
      (user.userType === 'EMPLOYEE' &&
        hasAny('salary', 'payslip', 'bonus', 'payroll') &&
        !hasAny('highest', 'lowest', 'all', 'everyone', 'total', 'company', 'calculate', 'other'))
    ) {
      if (user.userType === 'EMPLOYEE' || lower.includes('my ')) {
        actionName = 'get_my_payslip';
        exec = await this.dispatchTool(actionName, {}, user, prompt);
      }
    }

    // 2. SELF-SERVICE ATTENDANCE
    if (!exec && hasAny('my attendance', 'did i check in', 'my check in', 'my punch')) {
      actionName = 'get_my_attendance';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 3. ANALYTICAL QUESTIONS (highest/lowest/total/average salary, inventory value, department counts)
    if (!exec && hasAny('highest', 'lowest', 'max', 'min', 'total', 'sum', 'average', 'avg', 'how much', 'which department')) {
      const analytics = await this.answerAnalyticalQuestion(lower, user, prompt);
      if (analytics) {
        actionName = analytics.actionName;
        exec = analytics.result;
      }
    }

    // 4. UPDATE EMPLOYEE (e.g. "update Sarah salary to 95000", "promote Rahul to Tech Lead")
    if (!exec && isUpdateIntent && (hasAny('employee', 'employees', 'salary', 'designation', 'role', 'department') || !hasAny('product', 'stock', 'inventory', 'invoice'))) {
      const updArgs = this.parseUpdateEmployeeIntent(text, norm);
      if (updArgs && (updArgs.salary !== undefined || updArgs.designation || updArgs.departmentName)) {
        actionName = 'update_employee';
        exec = await this.dispatchTool(actionName, updArgs, user, prompt);
      }
    }

    // 5. DELETE EMPLOYEE (e.g. "remove employee John", "delete Bhuvaneshwaran")
    if (!exec && isDeleteIntent && hasAny('employee', 'employees', 'staff')) {
      const delMatch = norm.match(/(?:delete|remove|terminate|fire)\s+(?:employees?\s+)?([A-Za-z\s]+)/i);
      if (delMatch && delMatch[1].trim()) {
        actionName = 'delete_employee';
        exec = await this.dispatchTool(actionName, { employeeIdentifier: delMatch[1].trim() }, user, prompt);
      }
    }

    // 6. CALCULATE PAYROLL / SALARIES
    if (!exec && hasAny('calculate', 'run', 'generate', 'compute', 'process') && hasAny('payroll', 'salary', 'salaries', 'payslip')) {
      actionName = 'calculate_payroll';
      exec = await this.dispatchTool(actionName, this.parsePayrollIntent(norm), user, prompt);
    }

    // 7. AWARD BONUS
    if (!exec && hasAny('bonus', 'incentive') && hasAny('give', 'award', 'add', 'grant', 'pay', 'create')) {
      actionName = 'award_bonus';
      exec = await this.dispatchTool(actionName, this.parseBonusIntent(norm), user, prompt);
    }

    // 8. CREATE EMPLOYEE
    if (
      !exec &&
      isAddIntent &&
      hasAny('employee', 'employees', 'staff', 'worker', 'developer', 'engineer', 'manager', 'lead', 'hr', 'candidate') &&
      !isReadIntent
    ) {
      actionName = 'create_employee';
      exec = await this.dispatchTool(actionName, this.parseEmployeeIntent(norm), user, prompt);
    }

    // 9. LIST DEPARTMENTS
    if (!exec && hasAny('department') && !isAddIntent && !isUpdateIntent) {
      actionName = 'list_departments';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 10. LIST / QUERY EMPLOYEES
    if (!exec && hasAny('employee', 'employees', 'staff', 'team', 'directory', 'people', 'workers', 'personnel', 'headcount')) {
      actionName = 'list_employees';
      exec = await this.dispatchTool(actionName, this.parseEmployeeSearchFilter(norm), user, prompt);
    }

    // 11. LIST PAYROLL / SALARIES / BONUSES
    if (!exec && hasAny('payroll', 'payslip', 'payslips', 'salaries', 'salary', 'bonus', 'bonuses')) {
      actionName = 'list_payroll';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 12. TEAM ATTENDANCE SUMMARY
    if (!exec && hasAny('attendance', 'checked in', 'present', 'absent', 'punch')) {
      actionName = 'get_attendance_summary';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 13. UPDATE STOCK (supports "sold 5 ThinkPad", "restock 20 ThinkPad", "stock in/out")
    if (!exec && (hasAny('update stock', 'restock', 'stock in', 'stock out', 'adjust stock') || /\b(sold|sell|purchased|received)\s+\d+/i.test(lower))) {
      actionName = 'update_stock';
      exec = await this.dispatchTool(actionName, this.parseStockIntent(norm), user, prompt);
    }

    // 14. ADD PRODUCT TO INVENTORY
    if (
      !exec &&
      isAddIntent &&
      (hasAny('product', 'item', 'inventory', 'stock') || (lower.startsWith('add ') && (lower.includes(' at ') || lower.includes(' each') || lower.includes(' price')))) &&
      !isReadIntent
    ) {
      actionName = 'create_product';
      exec = await this.dispatchTool(actionName, this.parseProductIntent(norm), user, prompt);
    }

    // 15. LIST / QUERY INVENTORY
    if (!exec && hasAny('inventory', 'product', 'products', 'stock', 'warehouse', 'catalog', 'sku', 'low stock')) {
      actionName = 'list_inventory';
      exec = await this.dispatchTool(
        actionName,
        { lowStockOnly: hasAny('low stock', 'alert', 'out of stock') },
        user,
        prompt,
      );
    }

    // 16. MARK INVOICE PAID
    if (!exec && hasAny('mark', 'set', 'pay') && hasAny('invoice') && hasAny('paid')) {
      const invMatch = norm.match(/(INV-[A-Za-z0-9-]+|[A-Za-z0-9]+)/i);
      const custOrNum = norm.replace(/mark|set|invoice|as|paid|for/gi, '').trim() || (invMatch ? invMatch[1] : '');
      actionName = 'mark_invoice_paid';
      exec = await this.dispatchTool(actionName, { invoiceIdentifier: custOrNum }, user, prompt);
    }

    // 17. RECORD EXPENSE OR INCOME TRANSACTION
    if (!exec && hasAny('expense', 'spent', 'paid rent', 'income', 'received payment') && /\d+/.test(lower)) {
      const amtMatch = lower.match(/(\d+(?:\.\d{1,2})?)/);
      const amount = amtMatch ? parseFloat(amtMatch[1]) : 0;
      const type = hasAny('income', 'received') ? 'INCOME' : 'EXPENSE';
      actionName = 'record_transaction';
      exec = await this.dispatchTool(actionName, { type, amount, notes: text }, user, prompt);
    }

    // 18. CREATE INVOICE
    if (!exec && (isAddIntent || lower.startsWith('bill ')) && hasAny('invoice', 'bill')) {
      actionName = 'create_invoice';
      exec = await this.dispatchTool(actionName, this.parseInvoiceIntent(norm), user, prompt);
    }

    // 19. LIST INVOICES
    if (!exec && hasAny('invoice', 'invoices', 'revenue', 'billing', 'sales')) {
      actionName = 'list_invoices';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 20. ERP METRICS / OVERVIEW
    if (!exec && hasAny('overview', 'metrics', 'summary', 'dashboard', 'report', 'stats', 'status', 'everything', 'all data')) {
      actionName = 'get_erp_metrics';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 21. COMMA-SEPARATED CANDIDATE / PRODUCT ENTRY
    if (!exec && text.includes(',') && text.split(',').filter((p) => p.trim().length > 0).length >= 2) {
      if (hasAny('price', 'qty', 'quantity', 'sku', 'pcs', 'stock')) {
        const prod = this.parseShorthandProduct(text);
        if (prod) {
          actionName = 'create_product';
          exec = await this.dispatchTool(actionName, prod, user, prompt);
        }
      } else {
        const parsedProfile = this.parseCommaSeparatedCandidate(text);
        if (parsedProfile) {
          actionName = 'create_employee';
          exec = await this.dispatchTool(actionName, parsedProfile, user, prompt);
        }
      }
    }

    // 22. CUSTOM TRAINED / TF-IDF MODEL CLASSIFIER FALLBACK
    if (!exec && trainedMatch.matched && trainedMatch.confidence >= 0.45) {
      return this.executeTrainedPrediction(trainedMatch, prompt, user, conversationId);
    }

    // 23. SMART DATABASE KEYWORD SEARCH FALLBACK
    if (!exec && text.length >= 2) {
      const dbAnswer = await this.smartSearchAcrossTenantDb(norm, user);
      if (dbAnswer) {
        actionName = dbAnswer.actionName;
        exec = dbAnswer.result;
      }
    }

    // 23. CONVERSATIONAL GREETING / CAPABILITY SUMMARY
    if (!exec && /^(hi|hello|hey|good morning|good afternoon|good evening|help|what can you do)/i.test(lower)) {
      return {
        reply: this.buildCapabilitiesHelp(user),
        conversationId,
        provider: 'heuristic-engine',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    if (exec) {
      return {
        reply: exec.userMessage,
        conversationId,
        actionExecuted: {
          actionType: exec.denied ? 'ACCESS_DENIED' : actionName.toUpperCase(),
          entity: exec.entity,
          entityId: exec.entityId,
          summary: exec.summary,
          denied: !!exec.denied,
          data: exec.data,
        },
        provider: 'heuristic-engine',
        securityContext: { tenantId: user.tenantId, role: user.userType },
      };
    }

    return {
      reply: `🤔 I checked your organization's database for *"${text}"*, and no matching employee, product, or invoice was found yet.\n\n${this.buildCapabilitiesHelp(user)}`,
      conversationId,
      provider: 'heuristic-engine',
      securityContext: { tenantId: user.tenantId, role: user.userType },
    };
  }

  private buildCapabilitiesHelp(user: JwtPayload): string {
    if (user.userType === 'EMPLOYEE') {
      return `👋 **Hello ${user.username}!** (Role: \`EMPLOYEE\` | Strictly scoped to your own records)
Try asking:
- 💰 *"Show my payslip and bonus breakdown"*
- 📱 *"Check my attendance status for today"*`;
    }
    return `👋 **Ready to help, ${user.username}!** (Role: \`${user.userType}\` | Tenant Isolated)
You can ask or enter anything in plain language:
- 👥 **HR**: *"List of employees"*, *"Who gets the highest salary?"*, *"Update Sarah salary to 95000"*, *"Add employee Priya as HR Lead with 75000 salary"*
- 💰 **Payroll**: *"Calculate monthly payroll"*, *"Give 15% bonus to Rahul Sharma"*
- 📦 **Inventory**: *"Show inventory"*, *"Add 40 Dell Monitors at $350 each"*, *"Sold 5 ThinkPad"*
- 🧾 **Finance**: *"List invoices"*, *"Create invoice for Acme Corp for $4500"*, *"Mark INV-101 paid"*
- 📊 **Overview**: *"Give ERP summary metrics"*`;
  }

  /**
   * Answers aggregate/analytical questions directly from live tenant DB (RBAC-checked)
   */
  private async answerAnalyticalQuestion(lower: string, user: JwtPayload, rawPrompt: string) {
    // Salary analytics
    if (lower.includes('salary') || lower.includes('salaries') || lower.includes('paid') || lower.includes('earns')) {
      if (!this.isToolAuthorized('list_employees', user)) {
        return {
          actionName: 'list_employees',
          result: await this.dispatchTool('list_employees', {}, user, rawPrompt),
        };
      }
      const emps = await this.hrService.getEmployees(user.tenantId);
      if (!emps.length) {
        return { actionName: 'list_employees', result: { entity: 'Employee', summary: 'No employees yet', data: [], userMessage: 'ℹ️ No employees found in your database yet.' } };
      }
      const sorted = [...emps].sort((a: any, b: any) => Number(b.salary) - Number(a.salary));
      const total = emps.reduce((s: number, e: any) => s + Number(e.salary || 0), 0);
      const avg = total / emps.length;
      const top = sorted[0];
      const low = sorted[sorted.length - 1];

      if (lower.includes('highest') || lower.includes('max') || lower.includes('top')) {
        return {
          actionName: 'list_employees',
          result: {
            entity: 'Employee',
            summary: `Highest paid: ${top.firstName} ${top.lastName}`,
            data: top,
            userMessage: `🏆 **Highest Paid Employee:**\n- **${top.firstName} ${top.lastName}** (\`${top.employeeCode}\`) — ${top.designation} (${top.department?.name || 'General'})\n- **Monthly Salary**: **₹${Number(top.salary).toLocaleString('en-IN')}**`,
          },
        };
      }
      if (lower.includes('lowest') || lower.includes('min')) {
        return {
          actionName: 'list_employees',
          result: {
            entity: 'Employee',
            summary: `Lowest paid: ${low.firstName} ${low.lastName}`,
            data: low,
            userMessage: `📊 **Lowest Base Salary Employee:**\n- **${low.firstName} ${low.lastName}** (\`${low.employeeCode}\`) — ${low.designation}\n- **Monthly Salary**: **₹${Number(low.salary).toLocaleString('en-IN')}**`,
          },
        };
      }
      return {
        actionName: 'list_employees',
        result: {
          entity: 'Employee',
          summary: `Salary analytics (${emps.length} staff)`,
          data: { count: emps.length, totalMonthlySalary: total, averageSalary: avg },
          userMessage: `💰 **Organization Salary Summary (${emps.length} Employees):**\n- **Total Monthly Salary Commitment**: **₹${total.toLocaleString('en-IN')}**\n- **Average Monthly Salary**: **₹${Math.round(avg).toLocaleString('en-IN')}**\n- **Highest**: ${top.firstName} ${top.lastName} (₹${Number(top.salary).toLocaleString('en-IN')})`,
        },
      };
    }

    // Inventory valuation
    if (lower.includes('inventory') || lower.includes('stock') || lower.includes('product')) {
      if (!this.isToolAuthorized('list_inventory', user)) {
        return { actionName: 'list_inventory', result: await this.dispatchTool('list_inventory', {}, user, rawPrompt) };
      }
      const prods = await this.inventoryService.getProducts(user.tenantId);
      const totalUnits = prods.reduce((s: number, p: any) => s + Number(p.quantity || 0), 0);
      const totalValue = prods.reduce((s: number, p: any) => s + Number(p.quantity || 0) * Number(p.unitPrice || 0), 0);
      const lowCount = prods.filter((p: any) => p.status === 'LOW_STOCK' || p.status === 'OUT_OF_STOCK').length;
      return {
        actionName: 'list_inventory',
        result: {
          entity: 'Product',
          summary: `Inventory valuation: $${totalValue.toFixed(2)}`,
          data: { items: prods.length, totalUnits, totalValue, lowCount },
          userMessage: `📦 **Inventory Valuation Summary:**\n- **Catalog Items**: ${prods.length}\n- **Total Units in Stock**: **${totalUnits}**\n- **Total Retail Stock Value**: **$${totalValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}**\n- **Low Stock Alerts**: ${lowCount}`,
        },
      };
    }

    // Employee count / department counts
    if (lower.includes('employee') || lower.includes('department') || lower.includes('staff')) {
      return {
        actionName: 'list_employees',
        result: await this.dispatchTool('list_employees', {}, user, rawPrompt),
      };
    }

    return null;
  }

  private async smartSearchAcrossTenantDb(
    query: string,
    user: JwtPayload,
  ): Promise<{ actionName: string; result: any } | null> {
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'from', 'who', 'what', 'show', 'give', 'tell', 'about', 'find', 'list', 'details', 'check', 'get'].includes(w));

    if (tokens.length === 0) return null;

    if (this.isToolAuthorized('list_employees', user)) {
      const emps = await this.hrService.getEmployees(user.tenantId);
      const matchedEmps = emps.filter((e: any) => {
        const hay = `${e.firstName} ${e.lastName} ${e.email} ${e.designation} ${e.department?.name || ''} ${e.employeeCode} ${e.resumeSummary || ''} ${e.address || ''}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      });
      if (matchedEmps.length > 0) {
        const lines = matchedEmps.map(
          (e: any) =>
            `- **${e.firstName} ${e.lastName}** (\`${e.employeeCode}\`) — ${e.designation} (${e.department?.name || 'General'}) | Salary: ₹${Number(e.salary).toLocaleString('en-IN')}${e.resumeSummary ? ` | ${e.resumeSummary}` : ''}`,
        );
        return {
          actionName: 'list_employees',
          result: {
            entity: 'Employee',
            summary: `Found ${matchedEmps.length} matching employee(s)`,
            data: matchedEmps,
            userMessage: `👥 **Matching Employees Found (${matchedEmps.length}):**\n\n${lines.join('\n')}`,
          },
        };
      }
    }

    if (this.isToolAuthorized('list_inventory', user)) {
      const prods = await this.inventoryService.getProducts(user.tenantId);
      const matchedProds = prods.filter((p: any) => {
        const hay = `${p.name} ${p.sku} ${p.category?.name || ''}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      });
      if (matchedProds.length > 0) {
        const lines = matchedProds.map(
          (p: any) => `- **${p.name}** (\`${p.sku}\`) — Stock: **${p.quantity} ${p.unit || 'PCS'}** | $${Number(p.unitPrice).toFixed(2)} [${p.status}]`,
        );
        return {
          actionName: 'list_inventory',
          result: {
            entity: 'Product',
            summary: `Found ${matchedProds.length} matching product(s)`,
            data: matchedProds,
            userMessage: `📦 **Matching Inventory Products (${matchedProds.length}):**\n\n${lines.join('\n')}`,
          },
        };
      }
    }

    if (this.isToolAuthorized('list_invoices', user)) {
      const invs = await this.financeService.getInvoices(user.tenantId);
      const matchedInvs = invs.filter((i: any) => {
        const hay = `${i.invoiceNumber} ${i.customer?.name || ''}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      });
      if (matchedInvs.length > 0) {
        const lines = matchedInvs.map(
          (i: any) => `- \`${i.invoiceNumber}\` — ${i.customer?.name || 'Client'} | **$${Number(i.totalAmount).toFixed(2)}** [${i.status}]`,
        );
        return {
          actionName: 'list_invoices',
          result: {
            entity: 'Invoice',
            summary: `Found ${matchedInvs.length} matching invoice(s)`,
            data: matchedInvs,
            userMessage: `🧾 **Matching Invoices (${matchedInvs.length}):**\n\n${lines.join('\n')}`,
          },
        };
      }
    }

    return null;
  }

  // ============================================================================
  // ROLE-BASED TOOL DISPATCHER
  // ============================================================================

  private async dispatchTool(name: string, args: any, user: JwtPayload, prompt: string): Promise<any> {
    if (!this.isToolAuthorized(name, user)) {
      const reqPerms = AI_TOOL_PERMISSIONS[name] || [];
      await this.logAiAction(user, `DENIED_${name.toUpperCase()}`, 'SecurityRBAC', null, prompt, { required: reqPerms }, 'DENIED');
      return {
        denied: true,
        entity: 'SecurityRBAC',
        summary: `Role ${user.userType} denied for ${name}`,
        userMessage: `🔒 **Access Denied (Role-Based AI Security):**
Your active role (**${user.userType}**) does not have permission to execute \`${name}\` (requires: \`${reqPerms.join(' or ')}\`).
Your data remains strictly protected and isolated within your organization.`,
      };
    }

    const tenantId = user.tenantId;

    switch (name) {
      case 'create_employee': {
        const existingEmps = await this.hrService.getEmployees(tenantId);
        const targetFull = `${args.firstName || ''} ${args.lastName || ''}`.trim().toLowerCase();
        const duplicate = existingEmps.find(
          (e: any) =>
            `${e.firstName} ${e.lastName}`.trim().toLowerCase() === targetFull &&
            (!args.email || e.email?.toLowerCase() === String(args.email).toLowerCase()) &&
            (!args.designation || e.designation?.toLowerCase() === String(args.designation).toLowerCase()),
        );

        if (duplicate) {
          return {
            entity: 'Employee',
            entityId: duplicate.id,
            summary: `Employee ${duplicate.firstName} ${duplicate.lastName} already exists (${duplicate.employeeCode})`,
            data: duplicate,
            userMessage: `ℹ️ **Employee Already Exists in HR Database:**
- **Name**: ${duplicate.firstName} ${duplicate.lastName} (\`${duplicate.employeeCode}\`)
- **Designation**: ${duplicate.designation}
- **Salary**: ₹${Number(duplicate.salary).toLocaleString('en-IN')}`,
          };
        }

        const emp = await this.hrService.createEmployee(args, tenantId);
        await this.logAiAction(user, 'CREATE_EMPLOYEE', 'Employee', emp.id, prompt, emp, 'SUCCESS');
        return {
          entity: 'Employee',
          entityId: emp.id,
          summary: `Created ${emp.firstName} ${emp.lastName} (${emp.designation})`,
          data: emp,
          userMessage: `✅ **Employee Created in HR Database (Tenant Isolated):**
- **Name**: ${emp.firstName} ${emp.lastName} (\`${emp.employeeCode}\`)
- **Designation**: ${emp.designation}
- **Department**: ${emp.department?.name || args.departmentName || 'General'}
- **Salary**: ₹${Number(emp.salary).toLocaleString('en-IN')}`,
        };
      }

      case 'update_employee': {
        const updated = await this.hrService.updateEmployee(tenantId, args.employeeIdentifier, args);
        if (!updated) {
          return { entity: 'Employee', summary: 'Employee not found', userMessage: `⚠️ Could not find an employee matching "${args.employeeIdentifier}" in your organization.` };
        }
        await this.logAiAction(user, 'UPDATE_EMPLOYEE', 'Employee', updated.id, prompt, updated, 'SUCCESS');
        return {
          entity: 'Employee',
          entityId: updated.id,
          summary: `Updated ${updated.firstName} ${updated.lastName}`,
          data: updated,
          userMessage: `✅ **Employee Record Updated:**
- **Name**: ${updated.firstName} ${updated.lastName} (\`${updated.employeeCode}\`)
- **Designation**: ${updated.designation}
- **Department**: ${updated.department?.name || 'General'}
- **Salary**: ₹${Number(updated.salary).toLocaleString('en-IN')}`,
        };
      }

      case 'delete_employee': {
        const removed = await this.hrService.deleteEmployee(tenantId, args.employeeIdentifier);
        if (!removed) {
          return { entity: 'Employee', summary: 'Employee not found', userMessage: `⚠️ Could not find an employee matching "${args.employeeIdentifier}".` };
        }
        await this.logAiAction(user, 'DELETE_EMPLOYEE', 'Employee', removed.id, prompt, { deleted: removed.employeeCode }, 'SUCCESS');
        return {
          entity: 'Employee',
          entityId: removed.id,
          summary: `Removed ${removed.firstName} ${removed.lastName}`,
          data: removed,
          userMessage: `🗑️ **Employee Removed from HR Directory:** ${removed.firstName} ${removed.lastName} (\`${removed.employeeCode}\`).`,
        };
      }

      case 'list_employees': {
        let emps = await this.hrService.getEmployees(tenantId);
        if (args.departmentName) {
          const d = String(args.departmentName).toLowerCase();
          emps = emps.filter((e: any) => (e.department?.name || '').toLowerCase().includes(d));
        }
        if (args.search) {
          const s = String(args.search).toLowerCase();
          emps = emps.filter((e: any) =>
            `${e.firstName} ${e.lastName} ${e.designation} ${e.email} ${e.employeeCode}`.toLowerCase().includes(s),
          );
        }
        if (!emps.length) {
          return { entity: 'Employee', summary: 'No employees found', data: [], userMessage: 'ℹ️ No matching employees found in your organization yet.' };
        }
        const lines = emps.map(
          (e: any) =>
            `- **${e.firstName} ${e.lastName}** (\`${e.employeeCode}\`) — ${e.designation} (${e.department?.name || 'General'}) | ₹${Number(e.salary).toLocaleString('en-IN')}`,
        );
        return {
          entity: 'Employee',
          summary: `Listed ${emps.length} employees`,
          data: emps,
          userMessage: `👥 **Organization HR Directory (${emps.length} Employees):**\n\n${lines.join('\n')}`,
        };
      }

      case 'list_departments': {
        const depts = await this.hrService.getDepartments(tenantId);
        if (!depts.length) return { entity: 'Department', summary: 'No departments', data: [], userMessage: 'ℹ️ No departments registered yet.' };
        const lines = depts.map((d: any) => `- **${d.name}** (\`${d.code}\`) — ${d._count?.employees ?? 0} employees`);
        return {
          entity: 'Department',
          summary: `Listed ${depts.length} departments`,
          data: depts,
          userMessage: `🏢 **Departments (${depts.length}):**\n\n${lines.join('\n')}`,
        };
      }

      case 'calculate_payroll': {
        const res = await this.payrollService.calculateMonthlyPayroll(tenantId, args);
        await this.logAiAction(user, 'CALCULATE_PAYROLL', 'PayrollRecord', null, prompt, { month: res.month, year: res.year, count: res.count, totalNetPayroll: res.totalNetPayroll }, 'SUCCESS');
        const lines = res.records.map(
          (r: any) =>
            `- **${r.employee?.firstName} ${r.employee?.lastName}** — Base: ₹${Number(r.baseSalary).toLocaleString('en-IN')} | Present: ${r.presentDays}/${r.workingDays} days | Bonus: +₹${Number(r.bonusAmount).toLocaleString('en-IN')} | Tax/PF: -₹${(Number(r.taxAmount) + Number(r.deductions)).toLocaleString('en-IN')} → **Net Pay: ₹${Number(r.netSalary).toLocaleString('en-IN')}**`,
        );
        return {
          entity: 'PayrollRecord',
          summary: `Calculated payroll for ${res.count} employees`,
          data: res,
          userMessage: `💰 **Monthly Payroll Calculated (${res.month}/${res.year}):**
- **Employees Processed**: ${res.count}
- **Total Net Payout**: **₹${Number(res.totalNetPayroll).toLocaleString('en-IN')}**

${lines.join('\n')}`,
        };
      }

      case 'award_bonus': {
        const bonus = await this.payrollService.awardBonus(tenantId, args);
        await this.logAiAction(user, 'AWARD_BONUS', 'BonusRecord', bonus.id, prompt, bonus, 'SUCCESS');
        return {
          entity: 'BonusRecord',
          entityId: bonus.id,
          summary: `Awarded ₹${Number(bonus.amount).toLocaleString('en-IN')} bonus`,
          data: bonus,
          userMessage: `🎁 **Bonus Awarded & Added to Payroll!**
- **Employee**: ${bonus.employee?.firstName} ${bonus.employee?.lastName} (\`${bonus.employee?.employeeCode}\`)
- **Bonus Title**: ${bonus.title} (${bonus.type})
- **Amount**: **₹${Number(bonus.amount).toLocaleString('en-IN')}**${bonus.percentage ? ` (${bonus.percentage}%)` : ''}
- **Period**: ${bonus.month}/${bonus.year}`,
        };
      }

      case 'list_payroll': {
        const recs = await this.payrollService.getPayrollRecords(tenantId, args.month, args.year);
        if (!recs.length) {
          return { entity: 'PayrollRecord', summary: 'No payroll runs yet', data: [], userMessage: 'ℹ️ No payroll records calculated yet. Ask me: *"Calculate monthly payroll for all employees"*!' };
        }
        const lines = recs.map(
          (r: any) => `- **${r.employee?.firstName} ${r.employee?.lastName}** (${r.month}/${r.year}) — Net: **₹${Number(r.netSalary).toLocaleString('en-IN')}** (Bonus: ₹${Number(r.bonusAmount).toLocaleString('en-IN')}) [${r.status}]`,
        );
        return {
          entity: 'PayrollRecord',
          summary: `Listed ${recs.length} payroll records`,
          data: recs,
          userMessage: `📋 **Payroll Ledger (${recs.length} Records):**\n\n${lines.join('\n')}`,
        };
      }

      case 'get_my_payslip': {
        const data = await this.payrollService.getMyPayslips(tenantId, user.sub, user.employeeId);
        const slips = data.payslips || [];
        if (!slips.length) {
          return {
            entity: 'PayrollRecord',
            summary: 'No personal payslips yet',
            data,
            userMessage: `ℹ️ **My Payslips (${user.username}):** No monthly payslip has been generated yet by HR/Finance.`,
          };
        }
        const lines = slips.map(
          (s: any) => `- **${s.month}/${s.year}**: Base ₹${Number(s.baseSalary).toLocaleString('en-IN')} + Bonus ₹${Number(s.bonusAmount).toLocaleString('en-IN')} - Deductions ₹${(Number(s.deductions) + Number(s.taxAmount)).toLocaleString('en-IN')} = **Net ₹${Number(s.netSalary).toLocaleString('en-IN')}** [${s.status}]`,
        );
        return {
          entity: 'PayrollRecord',
          summary: `Retrieved own payslips`,
          data,
          userMessage: `💰 **Your Personal Payslips & Bonuses:**\n\n${lines.join('\n')}`,
        };
      }

      case 'get_my_attendance': {
        const att = await this.attendanceService.getMyAttendance(user);
        const today = att.today;
        const msg = today
          ? `✅ **Today's Attendance:** Checked in at \`${new Date(today.checkInTime).toLocaleTimeString()}\` via **${today.verificationMethod}**${today.checkOutTime ? ` | Checked out at \`${new Date(today.checkOutTime).toLocaleTimeString()}\` (${today.workHours} hrs)` : ' (Shift active)'}.`
          : `📱 **Today's Attendance:** You have not marked attendance yet today. Open the **Mobile Attendance** tab to punch in using your phone's fingerprint or camera!`;
        return {
          entity: 'Attendance',
          summary: 'Checked own attendance',
          data: att,
          userMessage: `${msg}\n\n📅 Total recent days logged: **${att.history.length}**`,
        };
      }

      case 'get_attendance_summary': {
        const logs = await this.attendanceService.getTeamAttendance(tenantId);
        if (!logs.length) {
          return { entity: 'Attendance', summary: 'No attendance logs yet', data: [], userMessage: 'ℹ️ No employee mobile attendance check-ins logged yet today.' };
        }
        const lines = logs.slice(0, 20).map(
          (l: any) => `- **${l.employee?.firstName} ${l.employee?.lastName}** (${new Date(l.date).toISOString().slice(0, 10)}) — ${l.status} via \`${l.verificationMethod}\``,
        );
        return {
          entity: 'Attendance',
          summary: `Listed ${logs.length} team attendance logs`,
          data: logs,
          userMessage: `📱 **Team Mobile Attendance Logs (${logs.length}):**\n\n${lines.join('\n')}`,
        };
      }

      case 'create_product': {
        const existingProds = await this.inventoryService.getProducts(tenantId);
        const dupProd = existingProds.find(
          (p: any) => p.name?.trim().toLowerCase() === String(args.name || '').trim().toLowerCase(),
        );
        if (dupProd) {
          return {
            entity: 'Product',
            entityId: dupProd.id,
            summary: `Product ${dupProd.name} already exists (${dupProd.sku})`,
            data: dupProd,
            userMessage: `ℹ️ **Product Already Exists in Inventory:**
- **Item**: ${dupProd.name} (\`${dupProd.sku}\`)
- **Current Stock**: ${dupProd.quantity} ${dupProd.unit || 'PCS'} | **Price**: $${Number(dupProd.unitPrice).toFixed(2)}
*(To change quantity, ask: "Restock ${dupProd.name} by 10" or "Sold 5 ${dupProd.name}".)*`,
          };
        }
        const prod = await this.inventoryService.createProduct(args, tenantId);
        await this.logAiAction(user, 'CREATE_PRODUCT', 'Product', prod.id, prompt, prod, 'SUCCESS');
        return {
          entity: 'Product',
          entityId: prod.id,
          summary: `Added ${prod.name}`,
          data: prod,
          userMessage: `📦 **Inventory Product Added:**
- **Item**: ${prod.name} (\`${prod.sku}\`)
- **Stock**: ${prod.quantity} ${prod.unit} | **Price**: $${Number(prod.unitPrice).toFixed(2)}`,
        };
      }

      case 'update_stock': {
        const prods = await this.inventoryService.getProducts(tenantId);
        const ident = (args.productIdentifier || '').toLowerCase();
        const match = prods.find((p: any) => p.name.toLowerCase().includes(ident) || p.sku.toLowerCase() === ident);
        if (!match) {
          return { entity: 'Product', summary: 'Product not found', userMessage: `⚠️ Product matching "${args.productIdentifier}" not found in your organization's inventory.` };
        }
        const updated = await this.inventoryService.adjustStock(match.id, Number(args.quantityChange) || 1, args.type || 'IN', args.notes, tenantId);
        await this.logAiAction(user, 'UPDATE_STOCK', 'StockMovement', match.id, prompt, updated, 'SUCCESS');
        return {
          entity: 'StockMovement',
          entityId: match.id,
          summary: `Updated stock of ${match.name} to ${updated.quantity}`,
          data: updated,
          userMessage: `🔄 **Stock Updated:** **${match.name}** now has **${updated.quantity} ${updated.unit || 'PCS'}** available (${updated.status}).`,
        };
      }

      case 'list_inventory': {
        let prods = await this.inventoryService.getProducts(tenantId);
        if (args.lowStockOnly) prods = prods.filter((p: any) => p.status === 'LOW_STOCK' || p.status === 'OUT_OF_STOCK');
        if (!prods.length) return { entity: 'Product', summary: 'Inventory empty', data: [], userMessage: '📦 No matching inventory items found in your tenant.' };
        const lines = prods.map((p: any) => `- **${p.name}** (\`${p.sku}\`) — Stock: **${p.quantity}** | $${Number(p.unitPrice).toFixed(2)} [${p.status}]`);
        return {
          entity: 'Product',
          summary: `Listed ${prods.length} products`,
          data: prods,
          userMessage: `📦 **Inventory Catalog (${prods.length} Items):**\n\n${lines.join('\n')}`,
        };
      }

      case 'create_invoice': {
        const custName = args.customerName || 'Client Partner';
        const items = args.items?.length ? args.items : [{ description: 'Enterprise Software & Services', quantity: 1, unitPrice: 1500 }];
        const total = items.reduce((s: number, i: any) => s + (Number(i.quantity) || 1) * (Number(i.unitPrice) || 0), 0);
        const invNum = `INV-${Date.now().toString().slice(-5)}`;
        let createdInv: any = { invoiceNumber: invNum, customerName: custName, totalAmount: total, status: 'SENT' };

        if (this.prisma.isConnected) {
          let customer = await this.prisma.customer.findFirst({ where: { tenantId, name: { equals: custName, mode: 'insensitive' } } });
          if (!customer) customer = await this.prisma.customer.create({ data: { tenantId, name: custName } });
          createdInv = await this.prisma.invoice.create({
            data: {
              tenantId,
              customerId: customer.id,
              invoiceNumber: invNum,
              totalAmount: total,
              subtotal: total,
              status: 'SENT',
              notes: args.notes || 'Generated via Zuno AI',
              items: {
                create: items.map((i: any) => ({
                  description: i.description,
                  quantity: Number(i.quantity) || 1,
                  unitPrice: Number(i.unitPrice) || 0,
                  amount: (Number(i.quantity) || 1) * (Number(i.unitPrice) || 0),
                })),
              },
            },
          });
        }
        await this.logAiAction(user, 'CREATE_INVOICE', 'Invoice', createdInv.id, prompt, createdInv, 'SUCCESS');
        return {
          entity: 'Invoice',
          entityId: createdInv.id,
          summary: `Generated invoice ${invNum} for ${custName}`,
          data: createdInv,
          userMessage: `🧾 **Sales Invoice Generated:** \`${invNum}\` for **${custName}** — Total: **$${total.toFixed(2)}**`,
        };
      }

      case 'mark_invoice_paid': {
        const updated = await this.financeService.markInvoicePaid(tenantId, args.invoiceIdentifier);
        if (!updated) {
          return { entity: 'Invoice', summary: 'Invoice not found', userMessage: `⚠️ Could not find invoice matching "${args.invoiceIdentifier}".` };
        }
        await this.logAiAction(user, 'MARK_INVOICE_PAID', 'Invoice', updated.id || null, prompt, updated, 'SUCCESS');
        return {
          entity: 'Invoice',
          entityId: updated.id,
          summary: `Marked ${updated.invoiceNumber} as PAID`,
          data: updated,
          userMessage: `✅ **Invoice Marked as PAID:** \`${updated.invoiceNumber}\` (${updated.customer?.name || 'Client'})`,
        };
      }

      case 'record_transaction': {
        const tx = await this.financeService.recordTransaction(tenantId, args);
        await this.logAiAction(user, 'RECORD_TRANSACTION', 'Transaction', tx.id, prompt, tx, 'SUCCESS');
        return {
          entity: 'Transaction',
          entityId: tx.id,
          summary: `Recorded ${tx.type} of $${Number(tx.amount).toFixed(2)}`,
          data: tx,
          userMessage: `💵 **${tx.type} Transaction Recorded:** **$${Number(tx.amount).toFixed(2)}** (${tx.category || 'GENERAL'}) — ${tx.notes || ''}`,
        };
      }

      case 'list_invoices': {
        const invs = await this.financeService.getInvoices(tenantId);
        if (!invs.length) return { entity: 'Invoice', summary: 'No invoices', data: [], userMessage: '🧾 No invoices found for your tenant.' };
        const lines = invs.map((i: any) => `- \`${i.invoiceNumber}\` — ${i.customer?.name || 'Client'} | **$${Number(i.totalAmount).toFixed(2)}** [${i.status}]`);
        return {
          entity: 'Invoice',
          summary: `Listed ${invs.length} invoices`,
          data: invs,
          userMessage: `🧾 **Tenant Invoices (${invs.length}):**\n\n${lines.join('\n')}`,
        };
      }

      case 'get_erp_metrics': {
        const m = await this.financeService.getMetrics(tenantId);
        return {
          entity: 'Dashboard',
          summary: 'Tenant ERP metrics',
          data: m,
          userMessage: `📊 **Live Tenant ERP Metrics (\`${user.userType}\`):**
- 👥 **Employees**: ${m.activeEmployees}
- 📦 **Inventory Products**: ${m.catalogItems}
- 🧾 **Total Revenue**: $${Number(m.totalRevenue).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        };
      }

      default:
        return { entity: 'System', summary: `Unknown tool ${name}`, userMessage: `Processed tool ${name}.` };
    }
  }

  // ============================================================================
  // FLEXIBLE INTENT PARSERS
  // ============================================================================

  private parseEmployeeSearchFilter(text: string): { departmentName?: string } {
    const inMatch = text.match(/\bin\s+([A-Za-z\s]+?)(?:\s+dept|\s+department|$)/i);
    if (inMatch) {
      const dept = inMatch[1].trim();
      if (!['our company', 'company', 'organization', 'the company', 'db', 'database'].includes(dept.toLowerCase())) {
        return { departmentName: dept };
      }
    }
    return {};
  }

  private parseUpdateEmployeeIntent(raw: string, norm: string): any | null {
    const salaryMatch = norm.match(/(?:salary|to)\s*(?:₹|\$|rs\.?)?\s*(\d{4,8})/i);
    const salary = salaryMatch ? parseInt(salaryMatch[1], 10) : undefined;

    const roleMatch = norm.match(/(?:to|designation|role)\s+([A-Za-z\s]+?)(?:\s+in|\s+with|\s+salary|$)/i);
    const designation = roleMatch && !/^\d+$/.test(roleMatch[1].trim()) ? roleMatch[1].trim() : undefined;

    const cleanName = norm
      .replace(/\b(update|change|set|promote|edit|modify|raise|increase|employees?|salary|designation|role|department|to|of|for|in)\b/gi, ' ')
      .replace(/[₹$,0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const employeeIdentifier = cleanName || raw.split(/\s+/)[1] || '';
    if (!employeeIdentifier) return null;
    return { employeeIdentifier, salary, designation };
  }

  private parsePayrollIntent(text: string) {
    const now = new Date();
    const monthMatch = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i);
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const month = monthMatch ? months.indexOf(monthMatch[1].toLowerCase().slice(0, 3)) + 1 : now.getMonth() + 1;
    const yearMatch = text.match(/\b(202\d)\b/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : now.getFullYear();
    return { month, year };
  }

  private parseBonusIntent(text: string) {
    let percentage: number | undefined;
    let amount: number | undefined;
    const pctMatch = text.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pctMatch) {
      percentage = parseFloat(pctMatch[1]);
    } else {
      const amtMatch = text.match(/(?:₹|\$|rs\.?)?\s*(\d{3,8})/i);
      if (amtMatch) amount = parseFloat(amtMatch[1]);
    }

    const toMatch = text.match(/(?:to|for)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/i);
    const employeeIdentifier = toMatch ? toMatch[1].trim() : 'Rahul';
    const type = text.toLowerCase().includes('festival') || text.toLowerCase().includes('diwali') ? 'FESTIVAL' : 'PERFORMANCE';

    return { employeeIdentifier, amount, percentage, type, title: `${type} Bonus` };
  }

  private parseEmployeeIntent(text: string): any {
    let firstName = 'Employee';
    let lastName = '';
    let designation = 'Staff Specialist';
    let departmentName = 'General';
    let salary = 50000;

    const salaryMatch = text.match(/(?:salary|package|pay|of)?\s*(?:₹|\$|rs\.?)?\s*(\d{4,8})/i);
    if (salaryMatch) salary = parseInt(salaryMatch[1], 10);

    const nameMatch = text.match(/(?:employee|employees|staff|hire|onboard)\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?/i);
    if (nameMatch) {
      firstName = nameMatch[1];
      if (nameMatch[2] && !['as', 'in', 'with', 'to', 'for'].includes(nameMatch[2].toLowerCase())) {
        lastName = nameMatch[2];
      }
    }

    const asMatch = text.match(/as\s+([A-Za-z\s]+?)(?:\s+in|\s+with|\s+salary|$)/i);
    if (asMatch) designation = asMatch[1].trim();

    const inMatch = text.match(/in\s+([A-Za-z\s]+?)(?:\s+dept|\s+department|\s+with|\s+salary|$)/i);
    if (inMatch) departmentName = inMatch[1].trim();

    return { firstName, lastName, designation, departmentName, salary };
  }

  private parseCommaSeparatedCandidate(text: string): any | null {
    const parts = text
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length < 2) return null;

    const rawName = parts[0].replace(/[^a-zA-Z\s.]/g, '').trim();
    if (!rawName || rawName.length < 2) return null;

    const nameTokens = rawName.split(/\s+/);
    const firstName = nameTokens[0].charAt(0).toUpperCase() + nameTokens[0].slice(1);
    const lastName = nameTokens.slice(1).join(' ');

    let designation = 'Trainee / Graduate';
    let departmentName = 'Engineering';
    let dob = '';
    let address = '';
    let salary = 35000;
    const education: any[] = [];

    for (const part of parts.slice(1)) {
      if (/\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}/.test(part)) {
        dob = part;
      } else if (/\b(b\.?e|b\.?tech|m\.?e|m\.?tech|mba|mca|bca|b\.?sc|b\.?com|diploma|mech|cse|ece|eee|it|civil)\b/i.test(part)) {
        education.push({ degree: part, institution: '', year: '' });
        designation = part.toUpperCase().includes('MECH') ? 'Mechanical Engineer' : `Graduate (${part})`;
        departmentName = 'Engineering';
      } else if (/^\d{4,7}$/.test(part.replace(/[₹$,\s]/g, ''))) {
        salary = parseInt(part.replace(/[₹$,\s]/g, ''), 10);
      } else if (!address) {
        address = part.charAt(0).toUpperCase() + part.slice(1);
      }
    }

    return {
      firstName,
      lastName,
      designation,
      departmentName,
      salary,
      address: address || null,
      education: education.length ? education : null,
      resumeSummary: `Candidate ${firstName}${lastName ? ' ' + lastName : ''} | Qualification: ${education.map((e) => e.degree).join(', ') || designation}${dob ? ` | DOB: ${dob}` : ''}${address ? ` | Location: ${address}` : ''}`,
    };
  }

  private parseShorthandProduct(text: string): any | null {
    const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
    if (!parts.length) return null;
    const name = parts[0];
    let unitPrice = 100;
    let quantity = 10;
    for (const p of parts.slice(1)) {
      const priceM = p.match(/(?:price|rate|cost)?\s*(?:\$|₹)?\s*(\d+(?:\.\d{1,2})?)/i);
      const qtyM = p.match(/(?:qty|quantity|stock)?\s*(\d+)/i);
      if (p.toLowerCase().includes('price') && priceM) unitPrice = parseFloat(priceM[1]);
      else if ((p.toLowerCase().includes('qty') || p.toLowerCase().includes('stock')) && qtyM) quantity = parseInt(qtyM[1], 10);
    }
    return { name, unitPrice, quantity, categoryName: 'General' };
  }

  private parseProductIntent(text: string): any {
    let name = 'New Product';
    let quantity = 10;
    let unitPrice = 100;
    const qtyMatch = text.match(/(?:add|create|new)\s+(\d+)\s+([A-Za-z0-9\s]+?)(?:\s+to|\s+at|\s+in|\s+price|$)/i);
    if (qtyMatch) {
      quantity = parseInt(qtyMatch[1], 10);
      name = qtyMatch[2].trim();
    } else {
      const nameOnly = text.replace(/\b(add|create|new|product|item|to|inventory|stock)\b/gi, '').replace(/(?:at|price|for)\s*(?:\$|₹)?\s*\d+(?:\.\d{2})?/gi, '').trim();
      if (nameOnly) name = nameOnly;
    }
    const priceMatch = text.match(/(?:at|for|price)\s*(?:\$|₹|rs\.?)?\s*(\d+(?:\.\d{2})?)/i);
    if (priceMatch) unitPrice = parseFloat(priceMatch[1]);
    return { name, quantity, unitPrice, categoryName: 'General' };
  }

  private parseStockIntent(text: string): any {
    const qtyMatch = text.match(/(\d+)/);
    const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : 10;
    const lower = text.toLowerCase();
    const type = lower.includes('out') || lower.includes('remove') || lower.includes('sold') || lower.includes('sell') ? 'OUT' : 'IN';
    const productIdentifier =
      text
        .replace(/\b(update|stock|in|out|by|restock|adjust|sold|sell|purchased|received|units?|for)\b/gi, ' ')
        .replace(/\d+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'ThinkPad';
    return { productIdentifier, quantityChange: qty, type };
  }

  private parseInvoiceIntent(text: string): any {
    const forMatch = text.match(/(?:for|to|bill)\s+([A-Za-z0-9\s]+?)(?:\s+for|\s+amount|\s+of|\s+\$|\s+\d|$)/i);
    const customerName = forMatch ? forMatch[1].trim() : 'Client Partner';
    const amtMatch = text.match(/(?:amount|of|for|\$)?\s*(?:\$|₹)?\s*(\d{2,9}(?:\.\d{2})?)/i);
    const amount = amtMatch ? parseFloat(amtMatch[1]) : 1200;
    return { customerName, items: [{ description: 'Enterprise Software & Services', quantity: 1, unitPrice: amount }] };
  }

  // ============================================================================
  // AUDIT LOGS & CONVERSATION PERSISTENCE
  // ============================================================================

  private async ensureConversation(convId: string | undefined, tenantId: string, userId: string, prompt: string): Promise<string> {
    if (!this.prisma.isConnected) return convId || `conv-${Date.now()}`;
    try {
      if (convId) {
        const found = await this.prisma.aiConversation.findFirst({ where: { id: convId, tenantId } });
        if (found) return found.id;
      }
      const created = await this.prisma.aiConversation.create({
        data: { tenantId, userId, title: prompt.slice(0, 45) },
      });
      return created.id;
    } catch {
      return convId || `conv-${Date.now()}`;
    }
  }

  private async getRecentMessages(conversationId: string): Promise<Array<{ role: string; content: string }>> {
    if (!this.prisma.isConnected || conversationId.startsWith('conv-')) return [];
    try {
      const msgs = await this.prisma.aiMessage.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'desc' },
        take: 6,
      });
      return msgs.reverse().map((m) => ({ role: m.role, content: m.content }));
    } catch {
      return [];
    }
  }

  private async saveMessage(conversationId: string, role: string, content: string, metadata?: any) {
    if (!this.prisma.isConnected) return;
    try {
      await this.prisma.aiMessage.create({ data: { conversationId, role, content, metadata: metadata || null } });
    } catch {}
  }

  private async logAiAction(
    user: JwtPayload,
    actionType: string,
    entity: string,
    entityId: string | null,
    inputPrompt: string,
    executedChanges: any,
    status: string,
  ) {
    const logEntry = {
      id: `log-${Date.now()}`,
      tenantId: user.tenantId,
      userId: user.sub,
      userRole: user.userType,
      actionType,
      entity,
      entityId,
      inputPrompt,
      executedChanges,
      status,
      createdAt: new Date(),
    };

    if (!this.prisma.isConnected) {
      if (!this.memoryLogs.has(user.tenantId)) this.memoryLogs.set(user.tenantId, []);
      this.memoryLogs.get(user.tenantId)!.unshift(logEntry);
      return;
    }

    try {
      await this.prisma.aiActionLog.create({
        data: {
          tenantId: user.tenantId,
          userId: user.sub,
          userRole: user.userType,
          actionType,
          entity,
          entityId,
          inputPrompt,
          executedChanges,
          status,
        },
      });
    } catch {}
  }

  async getRecentActionLogs(tenantId: string, userRole: string, userId: string) {
    const isAdminOrOwner = userRole === 'OWNER' || userRole === 'ADMIN';
    if (!this.prisma.isConnected) {
      const list = this.memoryLogs.get(tenantId) || [];
      return isAdminOrOwner ? list : list.filter((l) => l.userId === userId);
    }

    return this.prisma.aiActionLog.findMany({
      where: {
        tenantId,
        ...(isAdminOrOwner ? {} : { userId }),
      },
      take: 30,
      orderBy: { createdAt: 'desc' },
    });
  }

  async getConfig(user: JwtPayload) {
    const allowedTools = this.getAllowedToolsForUser(user).map((t) => t.name);
    const trainingStats = await this.trainerService.getModelStats(user.tenantId);
    return {
      activeProvider: this.geminiApiKey
        ? 'Google Gemini (gemini-2.0-flash)'
        : this.groqApiKey
        ? 'Groq Cloud (Llama 3.3 70B)'
        : 'Universal Role-Aware DB Engine',
      geminiConfigured: !!this.geminiApiKey,
      groqConfigured: !!this.groqApiKey,
      tenantId: user.tenantId,
      userRole: user.userType,
      allowedAiTools: allowedTools,
      trainingStats,
    };
  }
}
