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
  provider: 'gemini' | 'heuristic-engine';
  securityContext: {
    tenantId: string;
    role: string;
  };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly geminiApiKey: string | undefined;
  private readonly memoryLogs = new Map<string, any[]>();

  constructor(
    private readonly prisma: NeonPrismaService,
    private readonly configService: ConfigService,
    private readonly hrService: HrService,
    private readonly attendanceService: AttendanceService,
    private readonly inventoryService: InventoryService,
    private readonly financeService: FinanceService,
    private readonly payrollService: PayrollService,
  ) {
    this.geminiApiKey =
      this.configService.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY;
    if (this.geminiApiKey) {
      this.logger.log('✨ Role-Aware Gemini AI API initialized (Model: gemini-2.0-flash)');
    } else {
      this.logger.log('ℹ️ No GEMINI_API_KEY configured. Smart Role-Aware DB Engine active.');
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
        provider: this.geminiApiKey ? 'gemini' : 'heuristic-engine',
        securityContext: { tenantId, role: user.userType },
      };
    }

    await this.saveMessage(convId, 'user', cleanPrompt);

    const lower = cleanPrompt.toLowerCase();
    if (
      (lower.includes('other tenant') ||
        lower.includes('all tenants') ||
        lower.includes('another company') ||
        lower.includes('other company') ||
        lower.includes('all companies')) &&
      (lower.includes('data') || lower.includes('show') || lower.includes('list'))
    ) {
      const deniedMsg = `🔒 **Tenant Isolation Security Guardrail:**
Cross-tenant data access is strictly prohibited. You are authenticated under Tenant \`${tenantId}\` as **${user.userType}**. All AI queries and records are isolated strictly within your organization's boundary.`;
      await this.logAiAction(user, 'CROSS_TENANT_BLOCKED', 'Security', null, cleanPrompt, { blocked: true }, 'DENIED');
      await this.saveMessage(convId, 'assistant', deniedMsg, { denied: true });
      return {
        reply: deniedMsg,
        conversationId: convId,
        actionExecuted: { actionType: 'SECURITY_DENIED', entity: 'TenantBoundary', summary: 'Blocked cross-tenant query', denied: true },
        provider: this.geminiApiKey ? 'gemini' : 'heuristic-engine',
        securityContext: { tenantId, role: user.userType },
      };
    }

    let result: AiChatResponse;

    if (this.geminiApiKey) {
      try {
        result = await this.callGeminiWithTools(cleanPrompt, user, convId);
      } catch (geminiError: any) {
        this.logger.warn(`Gemini call fallback (${geminiError.message})`);
        result = await this.executeHeuristicFallback(cleanPrompt, user, convId);
      }
    } else {
      result = await this.executeHeuristicFallback(cleanPrompt, user, convId);
    }

    await this.saveMessage(convId, 'assistant', result.reply, result.actionExecuted);
    return result;
  }

  private async callGeminiWithTools(
    prompt: string,
    user: JwtPayload,
    conversationId: string,
  ): Promise<AiChatResponse> {
    const model = 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`;
    const allowedTools = this.getAllowedToolsForUser(user);

    const systemInstruction = {
      parts: [
        {
          text: `You are Zuno AI, a strictly role-scoped, multi-tenant ERP, HR, Payroll & Inventory Copilot.
Current Authenticated Security Context:
- User: ${user.username} (${user.email})
- Role: ${user.userType}
- Tenant ID: ${user.tenantId}

Rules:
1. NEVER access or guess data from another tenant.
2. Only execute tools permitted for ${user.userType}. If asked to do something outside role permissions, politely explain that ${user.userType} lacks permission.
3. Always use the relevant tool to read or write real database records, then give a clear, helpful answer based strictly on the tool response.`,
        },
      ],
    };

    const contents: any[] = [{ role: 'user', parts: [{ text: prompt }] }];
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

      // Step 2: Feed real DB result back to Gemini for natural Q&A synthesis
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

  /**
   * Smart Role-Aware Natural Language Engine (Flexible Intents + Live DB Search)
   */
  private async executeHeuristicFallback(
    prompt: string,
    user: JwtPayload,
    conversationId: string,
  ): Promise<AiChatResponse> {
    const text = prompt.trim();
    const lower = text.toLowerCase();
    let exec: any = null;
    let actionName = 'HELP';

    const hasAny = (...terms: string[]) => terms.some((t) => lower.includes(t));
    const isAddIntent = /\b(add|create|new|hire|onboard|register|insert|save)\b/i.test(lower);
    const isReadIntent = /\b(list|show|get|all|view|fetch|display|find|search|who|how many|tell|what|check|directory|details|report)\b/i.test(lower);

    // 1. SELF-SERVICE PAYSLIP / MY SALARY
    if (
      hasAny('my salary', 'my payslip', 'my bonus', 'my pay') ||
      (user.userType === 'EMPLOYEE' && hasAny('salary', 'payslip', 'bonus'))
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

    // 3. CALCULATE PAYROLL / SALARIES
    if (
      !exec &&
      hasAny('calculate', 'run', 'generate', 'compute', 'process') &&
      hasAny('payroll', 'salary', 'salaries', 'payslip')
    ) {
      actionName = 'calculate_payroll';
      exec = await this.dispatchTool(actionName, this.parsePayrollIntent(text), user, prompt);
    }

    // 4. AWARD BONUS
    if (
      !exec &&
      hasAny('bonus', 'incentive') &&
      hasAny('give', 'award', 'add', 'grant', 'pay', 'create')
    ) {
      actionName = 'award_bonus';
      exec = await this.dispatchTool(actionName, this.parseBonusIntent(text), user, prompt);
    }

    // 5. CREATE EMPLOYEE
    if (
      !exec &&
      isAddIntent &&
      hasAny('employee', 'staff', 'worker', 'developer', 'engineer', 'manager', 'lead', 'hr', 'candidate') &&
      !isReadIntent
    ) {
      actionName = 'create_employee';
      exec = await this.dispatchTool(actionName, this.parseEmployeeIntent(text), user, prompt);
    }

    // 6. LIST / QUERY EMPLOYEES (Matches "list of employees", "employees", "show staff", "who works in engineering", etc.)
    if (
      !exec &&
      hasAny('employee', 'employees', 'staff', 'team', 'directory', 'people', 'workers', 'personnel', 'headcount')
    ) {
      actionName = 'list_employees';
      exec = await this.dispatchTool(actionName, this.parseEmployeeSearchFilter(text), user, prompt);
    }

    // 7. LIST PAYROLL / SALARIES / BONUSES
    if (!exec && hasAny('payroll', 'payslip', 'payslips', 'salaries', 'salary', 'bonus', 'bonuses')) {
      actionName = 'list_payroll';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 8. TEAM ATTENDANCE SUMMARY
    if (!exec && hasAny('attendance', 'checked in', 'present', 'absent', 'punch')) {
      actionName = 'get_attendance_summary';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 9. ADD PRODUCT TO INVENTORY
    if (
      !exec &&
      isAddIntent &&
      (hasAny('product', 'item', 'inventory', 'stock') || (lower.startsWith('add ') && (lower.includes(' at ') || lower.includes(' each')))) &&
      !isReadIntent
    ) {
      actionName = 'create_product';
      exec = await this.dispatchTool(actionName, this.parseProductIntent(text), user, prompt);
    }

    // 10. UPDATE STOCK
    if (!exec && hasAny('update stock', 'restock', 'stock in', 'stock out', 'adjust stock')) {
      actionName = 'update_stock';
      exec = await this.dispatchTool(actionName, this.parseStockIntent(text), user, prompt);
    }

    // 11. LIST / QUERY INVENTORY
    if (!exec && hasAny('inventory', 'product', 'products', 'stock', 'warehouse', 'catalog', 'sku', 'low stock')) {
      actionName = 'list_inventory';
      exec = await this.dispatchTool(
        actionName,
        { lowStockOnly: hasAny('low stock', 'alert', 'out of stock') },
        user,
        prompt,
      );
    }

    // 12. CREATE INVOICE
    if (!exec && isAddIntent && hasAny('invoice', 'bill')) {
      actionName = 'create_invoice';
      exec = await this.dispatchTool(actionName, this.parseInvoiceIntent(text), user, prompt);
    }

    // 13. LIST INVOICES
    if (!exec && hasAny('invoice', 'invoices', 'revenue', 'billing', 'sales')) {
      actionName = 'list_invoices';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 14. ERP METRICS / OVERVIEW / DEPARTMENTS
    if (!exec && hasAny('overview', 'metrics', 'summary', 'dashboard', 'report', 'stats', 'status', 'department')) {
      actionName = 'get_erp_metrics';
      exec = await this.dispatchTool(actionName, {}, user, prompt);
    }

    // 15. COMMA-SEPARATED CANDIDATE / EMPLOYEE ENTRY (e.g. "bhuvaneshwaran , b.e - mech , 05/02/2005 , anthiyur ,")
    if (!exec && text.includes(',') && text.split(',').filter((p) => p.trim().length > 0).length >= 2) {
      const parsedProfile = this.parseCommaSeparatedCandidate(text);
      if (parsedProfile) {
        actionName = 'create_employee';
        exec = await this.dispatchTool(actionName, parsedProfile, user, prompt);
      }
    }

    // 16. SMART DATABASE KEYWORD SEARCH FALLBACK (e.g. "Sarah Jenkins", "Bhuvaneshwaran", "ThinkPad", "Acme")
    if (!exec && text.length >= 2) {
      const dbAnswer = await this.smartSearchAcrossTenantDb(text, user);
      if (dbAnswer) {
        actionName = dbAnswer.actionName;
        exec = dbAnswer.result;
      }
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

    const isEmployee = user.userType === 'EMPLOYEE';
    return {
      reply: isEmployee
        ? `👋 **Hello ${user.username}!** (Role: \`EMPLOYEE\` | Strictly scoped to your own data)
You can ask me:
- 💰 *"Show my payslip and salary breakdown"*
- 📱 *"Check my attendance status for today"*`
        : `👋 **Hello ${user.username}!** (Role: \`${user.userType}\` | Tenant Isolated)
I didn't match a specific record for *"${text}"*. You can ask things like:
- 👥 *"List of employees"* or *"Search Sarah Jenkins"*
- 💰 *"Calculate monthly payroll"* or *"Give 15% bonus to Rahul"*
- 📦 *"Show inventory"* or *"Add 40 Dell Monitors at $350 each"*
- 🧾 *"List invoices"* or *"Give ERP summary metrics"*`,
      conversationId,
      provider: 'heuristic-engine',
      securityContext: { tenantId: user.tenantId, role: user.userType },
    };
  }

  /**
   * Smart DB search when user types an arbitrary name, SKU, customer, or question
   */
  private async smartSearchAcrossTenantDb(
    query: string,
    user: JwtPayload,
  ): Promise<{ actionName: string; result: any } | null> {
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'from', 'who', 'what', 'show', 'give', 'tell', 'about', 'find', 'list', 'details'].includes(w));

    if (tokens.length === 0) return null;

    if (this.isToolAuthorized('list_employees', user)) {
      const emps = await this.hrService.getEmployees(user.tenantId);
      const matchedEmps = emps.filter((e: any) => {
        const hay = `${e.firstName} ${e.lastName} ${e.email} ${e.designation} ${e.department?.name || ''} ${e.employeeCode} ${e.resumeSummary || ''}`.toLowerCase();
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

  /**
   * Role-Based Tool Dispatcher — strictly enforces BOTH tenantId & RBAC permissions!
   */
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
        // Avoid accidental duplicate creation when exact same person + designation already exists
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
  // INTENT PARSERS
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
    let firstName = 'John';
    let lastName = 'Doe';
    let designation = 'Staff Specialist';
    let departmentName = 'General';
    let salary = 50000;

    const salaryMatch = text.match(/(?:salary|package|pay|of)?\s*(?:₹|\$|rs\.?)?\s*(\d{4,8})/i);
    if (salaryMatch) salary = parseInt(salaryMatch[1], 10);

    const nameMatch = text.match(/(?:employee|staff|hire|onboard)\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?/i);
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

  private parseProductIntent(text: string): any {
    let name = 'New Product';
    let quantity = 10;
    let unitPrice = 100;
    const qtyMatch = text.match(/(?:add|create)\s+(\d+)\s+([A-Za-z0-9\s]+?)(?:\s+to|\s+at|\s+in|$)/i);
    if (qtyMatch) {
      quantity = parseInt(qtyMatch[1], 10);
      name = qtyMatch[2].trim();
    }
    const priceMatch = text.match(/(?:at|for|price)\s*(?:\$|₹|rs\.?)?\s*(\d+(?:\.\d{2})?)/i);
    if (priceMatch) unitPrice = parseFloat(priceMatch[1]);
    return { name, quantity, unitPrice, categoryName: 'General' };
  }

  private parseStockIntent(text: string): any {
    const qtyMatch = text.match(/(\d+)/);
    const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : 10;
    const type = text.toLowerCase().includes('out') || text.toLowerCase().includes('remove') ? 'OUT' : 'IN';
    return { productIdentifier: text.replace(/update|stock|in|out|by|\d+/gi, '').trim() || 'ThinkPad', quantityChange: qty, type };
  }

  private parseInvoiceIntent(text: string): any {
    const forMatch = text.match(/for\s+([A-Za-z0-9\s]+?)(?:\s+for|\s+amount|\s+of|$)/i);
    const customerName = forMatch ? forMatch[1].trim() : 'Client Partner';
    const amtMatch = text.match(/(?:amount|of|for)\s*(?:\$|₹)?\s*(\d+(?:\.\d{2})?)/i);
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
    return {
      activeProvider: this.geminiApiKey ? 'Google Gemini (gemini-2.0-flash)' : 'Smart Role-Aware DB Engine',
      geminiConfigured: !!this.geminiApiKey,
      tenantId: user.tenantId,
      userRole: user.userType,
      allowedAiTools: allowedTools,
    };
  }
}
