import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';
import { JwtPayload } from '@zuno/shared-types';

export interface TrainedExampleRecord {
  id: string;
  tenantId: string;
  createdByUserId?: string | null;
  userPrompt: string;
  intent: string;
  defaultArgs?: Record<string, any> | null;
  customReply?: string | null;
  keywords?: string[] | null;
  hitCount: number;
  isActive: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface IntentPrediction {
  matched: boolean;
  source: 'custom' | 'builtin' | 'none';
  exampleId?: string;
  intent: string;
  confidence: number;
  defaultArgs: Record<string, any>;
  customReply?: string | null;
  matchedExamplePrompt?: string;
  matchedTokens: string[];
}

export interface TenantModelStats {
  tenantId: string;
  examplesCount: number;
  activeExamplesCount: number;
  builtinAnchorsCount: number;
  vocabularySize: number;
  intentsCount: number;
  accuracyPercent: number;
  lastTrainedAt: string;
  engineType: string;
}

interface IndexedDoc {
  id: string;
  source: 'custom' | 'builtin';
  userPrompt: string;
  normalizedPrompt: string;
  intent: string;
  defaultArgs: Record<string, any>;
  customReply?: string | null;
  tokens: string[];
  tfidf: Map<string, number>;
  norm: number;
}

interface TenantTrainedModel {
  tenantId: string;
  docs: IndexedDoc[];
  idf: Map<string, number>;
  stats: TenantModelStats;
}

export const TRAINABLE_INTENTS = [
  { id: 'custom_qa', label: 'Custom Answer / Company SOP', category: 'Knowledge', needsReply: true },
  { id: 'list_employees', label: 'List Employees / Team Directory', category: 'HR', needsReply: false },
  { id: 'create_employee', label: 'Add / Onboard Employee', category: 'HR', needsReply: false },
  { id: 'update_employee', label: 'Update Employee Role / Salary', category: 'HR', needsReply: false },
  { id: 'delete_employee', label: 'Remove / Offboard Employee', category: 'HR', needsReply: false },
  { id: 'list_departments', label: 'List Departments & Budgets', category: 'HR', needsReply: false },
  { id: 'calculate_payroll', label: 'Calculate Monthly Payroll & Bonuses', category: 'Payroll', needsReply: false },
  { id: 'award_bonus', label: 'Award Employee Bonus', category: 'Payroll', needsReply: false },
  { id: 'list_payroll', label: 'List Payroll Register / Records', category: 'Payroll', needsReply: false },
  { id: 'get_my_payslip', label: 'Show My Personal Payslip', category: 'Employee Self-Service', needsReply: false },
  { id: 'get_my_attendance', label: 'Show My Attendance History', category: 'Employee Self-Service', needsReply: false },
  { id: 'get_attendance_summary', label: 'Today Attendance Summary', category: 'HR', needsReply: false },
  { id: 'list_inventory', label: 'List Inventory & Stock Levels', category: 'Inventory', needsReply: false },
  { id: 'create_product', label: 'Create Inventory Product / SKU', category: 'Inventory', needsReply: false },
  { id: 'update_stock', label: 'Update Product Stock Quantity', category: 'Inventory', needsReply: false },
  { id: 'list_invoices', label: 'List Customer Invoices', category: 'Finance', needsReply: false },
  { id: 'create_invoice', label: 'Create Customer Invoice', category: 'Finance', needsReply: false },
  { id: 'mark_invoice_paid', label: 'Mark Invoice Paid', category: 'Finance', needsReply: false },
  { id: 'record_transaction', label: 'Record Income / Expense Transaction', category: 'Finance', needsReply: false },
  { id: 'get_erp_metrics', label: 'Executive ERP Metrics & Health', category: 'Dashboard', needsReply: false },
];

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'of',
  'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as',
  'it', 'its', 'this', 'that', 'these', 'those', 'do', 'does',
  'did', 'can', 'could', 'would', 'should', 'will', 'please',
  'pls', 'kindly', 'me', 'us', 'our', 'i', 'we', 'you', 'want',
  'need', 'tell', 'give', 'show', 'what', 'how',
]);

/** Baseline ERP intent anchors so rare domain words carry accurate IDF weights */
const BUILTIN_ANCHORS: Array<{ prompt: string; intent: string; defaultArgs?: Record<string, any> }> = [
  { prompt: 'show all employees staff directory roster headcount', intent: 'list_employees' },
  { prompt: 'add onboard hire new employee worker salary designation', intent: 'create_employee' },
  { prompt: 'promote revise hike update employee designation salary', intent: 'update_employee' },
  { prompt: 'remove delete terminate offboard employee record', intent: 'delete_employee' },
  { prompt: 'list company departments budget head', intent: 'list_departments' },
  { prompt: 'calculate run process monthly salary payroll payslips', intent: 'calculate_payroll' },
  { prompt: 'award grant give performance festival bonus percent', intent: 'award_bonus' },
  { prompt: 'show payroll register salary payouts history records', intent: 'list_payroll' },
  { prompt: 'my personal payslip salary statement net pay', intent: 'get_my_payslip' },
  { prompt: 'my attendance check in out hours biometric logs', intent: 'get_my_attendance' },
  { prompt: 'today team attendance present absent late summary', intent: 'get_attendance_summary' },
  { prompt: 'check inventory stock warehouse sku products catalog', intent: 'list_inventory' },
  { prompt: 'add create new inventory product item sku unit price', intent: 'create_product' },
  { prompt: 'restock add reduce update stock quantity warehouse', intent: 'update_stock' },
  { prompt: 'list customer invoices bills receivables pending paid', intent: 'list_invoices' },
  { prompt: 'create generate bill customer invoice amount', intent: 'create_invoice' },
  { prompt: 'mark settle invoice number paid received', intent: 'mark_invoice_paid' },
  { prompt: 'record expense income ledger finance transaction', intent: 'record_transaction' },
  { prompt: 'executive dashboard kpi revenue net profit erp metrics health', intent: 'get_erp_metrics' },
];

@Injectable()
export class AiTrainerService {
  private readonly logger = new Logger(AiTrainerService.name);
  private readonly modelCache = new Map<string, TenantTrainedModel>();
  private readonly offlineExamples = new Map<string, TrainedExampleRecord[]>();

  constructor(private readonly prisma: NeonPrismaService) {}

  getSupportedIntents() {
    return TRAINABLE_INTENTS;
  }

  /**
   * Deterministic tokenizer with light stemming + bigrams for TF-IDF vectorization.
   */
  tokenize(text: string): string[] {
    const cleaned = String(text || '')
      .toLowerCase()
      .replace(/[₹$€£]/g, ' currency ')
      .replace(/[^\p{L}\p{N}\s_]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) return [];

    const rawWords = cleaned.split(' ').filter((w) => w.length > 1 && !STOP_WORDS.has(w));
    const unigrams = rawWords.map((w) => this.stemToken(w));
    const bigrams: string[] = [];
    for (let i = 0; i < unigrams.length - 1; i++) {
      bigrams.push(`${unigrams[i]}_${unigrams[i + 1]}`);
    }
    return [...unigrams, ...bigrams];
  }

  private stemToken(word: string): string {
    if (word.length <= 3) return word;
    if (word === 'salaries') return 'salary';
    if (word === 'bonuses') return 'bonus';
    if (word === 'employees') return 'employee';
    if (word === 'invoices') return 'invoice';
    if (word === 'products') return 'product';
    if (word === 'metrics') return 'metric';
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
    if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
    if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && word.length > 4) {
      return word.slice(0, -1);
    }
    return word;
  }

  private normalizePhrase(text: string): string {
    return String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private getValidIntentIds(): Set<string> {
    return new Set(TRAINABLE_INTENTS.map((i) => i.id));
  }

  /**
   * Fetch all custom training examples scoped strictly to tenantId.
   */
  async listExamples(tenantId: string): Promise<TrainedExampleRecord[]> {
    try {
      const rows = await this.prisma.aiTrainingExample.findMany({
        where: { tenantId },
        orderBy: [{ hitCount: 'desc' }, { createdAt: 'desc' }],
      });
      const mapped: TrainedExampleRecord[] = rows.map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        createdByUserId: r.createdByUserId,
        userPrompt: r.userPrompt,
        intent: r.intent,
        defaultArgs: (r.defaultArgs as Record<string, any> | null) || null,
        customReply: r.customReply,
        keywords: Array.isArray(r.keywords) ? (r.keywords as string[]) : null,
        hitCount: r.hitCount,
        isActive: r.isActive,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
      this.offlineExamples.set(tenantId, mapped);
      return mapped;
    } catch (err: any) {
      this.logger.warn(`Falling back to in-memory training store for tenant ${tenantId}: ${err.message}`);
      return this.offlineExamples.get(tenantId) || [];
    }
  }

  /**
   * Add a new training example for the tenant and immediately retrain the tenant model.
   */
  async addExample(
    user: JwtPayload,
    input: {
      userPrompt: string;
      intent: string;
      defaultArgs?: Record<string, any>;
      customReply?: string;
      keywords?: string[];
    },
  ): Promise<{ example: TrainedExampleRecord; stats: TenantModelStats }> {
    const cleanPrompt = String(input.userPrompt || '').trim();
    const cleanIntent = String(input.intent || '').trim();
    const cleanReply = input.customReply ? String(input.customReply).trim() : undefined;

    if (cleanPrompt.length < 2) {
      throw new BadRequestException('Training prompt must be at least 2 characters.');
    }
    if (!this.getValidIntentIds().has(cleanIntent)) {
      throw new BadRequestException(`Unsupported intent '${cleanIntent}'.`);
    }
    if (cleanIntent === 'custom_qa' && !cleanReply) {
      throw new BadRequestException('A Custom Answer / Reply is required when training a custom_qa example.');
    }

    const derivedKeywords =
      Array.isArray(input.keywords) && input.keywords.length > 0
        ? input.keywords.map((k) => String(k).trim()).filter(Boolean)
        : Array.from(new Set(this.tokenize(cleanPrompt).filter((t) => !t.includes('_')))).slice(0, 8);

    let saved: TrainedExampleRecord;
    try {
      const row = await this.prisma.aiTrainingExample.create({
        data: {
          tenantId: user.tenantId,
          createdByUserId: user.sub,
          userPrompt: cleanPrompt,
          intent: cleanIntent,
          defaultArgs: input.defaultArgs && Object.keys(input.defaultArgs).length > 0 ? input.defaultArgs : undefined,
          customReply: cleanReply || null,
          keywords: derivedKeywords.length > 0 ? derivedKeywords : undefined,
          isActive: true,
        },
      });
      saved = {
        id: row.id,
        tenantId: row.tenantId,
        createdByUserId: row.createdByUserId,
        userPrompt: row.userPrompt,
        intent: row.intent,
        defaultArgs: (row.defaultArgs as Record<string, any> | null) || null,
        customReply: row.customReply,
        keywords: (row.keywords as string[] | null) || null,
        hitCount: row.hitCount,
        isActive: row.isActive,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    } catch (err: any) {
      this.logger.warn(`DB insert fallback in AiTrainerService: ${err.message}`);
      saved = {
        id: `mem-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        tenantId: user.tenantId,
        createdByUserId: user.sub,
        userPrompt: cleanPrompt,
        intent: cleanIntent,
        defaultArgs: input.defaultArgs || null,
        customReply: cleanReply || null,
        keywords: derivedKeywords,
        hitCount: 0,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const existing = this.offlineExamples.get(user.tenantId) || [];
      this.offlineExamples.set(user.tenantId, [saved, ...existing]);
    }

    const stats = await this.trainTenantModel(user.tenantId);
    return { example: saved, stats };
  }

  /**
   * Delete a training example only if it belongs to user's tenantId.
   */
  async deleteExample(tenantId: string, id: string): Promise<{ deletedId: string; stats: TenantModelStats }> {
    let deleted = false;
    try {
      const existing = await this.prisma.aiTrainingExample.findFirst({
        where: { id, tenantId },
      });
      if (existing) {
        await this.prisma.aiTrainingExample.delete({ where: { id: existing.id } });
        deleted = true;
      }
    } catch (err: any) {
      this.logger.warn(`DB delete fallback in AiTrainerService: ${err.message}`);
    }

    const mem = this.offlineExamples.get(tenantId) || [];
    const memIdx = mem.findIndex((e) => e.id === id);
    if (memIdx !== -1) {
      mem.splice(memIdx, 1);
      this.offlineExamples.set(tenantId, mem);
      deleted = true;
    }

    if (!deleted) {
      throw new NotFoundException('Training example not found in your company workspace.');
    }

    const stats = await this.trainTenantModel(tenantId);
    return { deletedId: id, stats };
  }

  /**
   * Train (fit) a TF-IDF + Bigram Cosine Similarity classifier for the specific tenant.
   */
  async trainTenantModel(tenantId: string): Promise<TenantModelStats> {
    const customExamples = await this.listExamples(tenantId);
    const activeCustom = customExamples.filter((e) => e.isActive !== false);

    const rawDocs: Array<{
      id: string;
      source: 'custom' | 'builtin';
      userPrompt: string;
      intent: string;
      defaultArgs: Record<string, any>;
      customReply?: string | null;
      tokens: string[];
    }> = [];

    for (const ex of activeCustom) {
      const keywordBoost = Array.isArray(ex.keywords) ? ex.keywords.join(' ') : '';
      const tokens = this.tokenize(`${ex.userPrompt} ${keywordBoost}`);
      rawDocs.push({
        id: ex.id,
        source: 'custom',
        userPrompt: ex.userPrompt,
        intent: ex.intent,
        defaultArgs: ex.defaultArgs || {},
        customReply: ex.customReply,
        tokens,
      });
    }

    for (let i = 0; i < BUILTIN_ANCHORS.length; i++) {
      const anchor = BUILTIN_ANCHORS[i];
      rawDocs.push({
        id: `builtin-${i}`,
        source: 'builtin',
        userPrompt: anchor.prompt,
        intent: anchor.intent,
        defaultArgs: anchor.defaultArgs || {},
        customReply: null,
        tokens: this.tokenize(anchor.prompt),
      });
    }

    // Compute IDF across all docs
    const docFreq = new Map<string, number>();
    for (const doc of rawDocs) {
      const unique = new Set(doc.tokens);
      for (const tok of unique) {
        docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
      }
    }

    const numDocs = rawDocs.length;
    const idf = new Map<string, number>();
    for (const [tok, df] of docFreq.entries()) {
      const baseIdf = Math.log((numDocs + 1) / (df + 1)) + 1;
      // Slightly boost informative bigrams
      idf.set(tok, tok.includes('_') ? baseIdf * 1.15 : baseIdf);
    }

    const docs: IndexedDoc[] = rawDocs.map((doc) => {
      const tfidf = this.buildTfIdfVector(doc.tokens, idf);
      return {
        id: doc.id,
        source: doc.source,
        userPrompt: doc.userPrompt,
        normalizedPrompt: this.normalizePhrase(doc.userPrompt),
        intent: doc.intent,
        defaultArgs: doc.defaultArgs,
        customReply: doc.customReply,
        tokens: doc.tokens,
        tfidf,
        norm: this.vectorNorm(tfidf),
      };
    });

    const uniqueIntents = new Set(activeCustom.map((e) => e.intent));
    const accuracyPercent = this.evaluateSelfConsistency(docs, idf);

    const stats: TenantModelStats = {
      tenantId,
      examplesCount: customExamples.length,
      activeExamplesCount: activeCustom.length,
      builtinAnchorsCount: BUILTIN_ANCHORS.length,
      vocabularySize: idf.size,
      intentsCount: uniqueIntents.size,
      accuracyPercent,
      lastTrainedAt: new Date().toISOString(),
      engineType: 'TF-IDF + Bigram Cosine Classifier (Tenant Isolated)',
    };

    this.modelCache.set(tenantId, {
      tenantId,
      docs,
      idf,
      stats,
    });

    return stats;
  }

  private buildTfIdfVector(tokens: string[], idf: Map<string, number>): Map<string, number> {
    const tf = new Map<string, number>();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }
    const vec = new Map<string, number>();
    const total = Math.max(1, tokens.length);
    for (const [tok, count] of tf.entries()) {
      const weightIdf = idf.get(tok) ?? 1.0;
      vec.set(tok, (count / total) * weightIdf);
    }
    return vec;
  }

  private vectorNorm(vec: Map<string, number>): number {
    let sum = 0;
    for (const v of vec.values()) sum += v * v;
    return Math.sqrt(sum);
  }

  private cosineSimilarity(
    a: Map<string, number>,
    normA: number,
    b: Map<string, number>,
    normB: number,
  ): { score: number; shared: string[] } {
    if (normA === 0 || normB === 0) return { score: 0, shared: [] };
    let dot = 0;
    const shared: string[] = [];
    for (const [k, valA] of a.entries()) {
      const valB = b.get(k);
      if (valB !== undefined) {
        dot += valA * valB;
        if (!k.includes('_')) shared.push(k);
      }
    }
    return { score: dot / (normA * normB), shared };
  }

  /**
   * Evaluate how accurately the trained model classifies each custom example prompt.
   */
  private evaluateSelfConsistency(docs: IndexedDoc[], idf: Map<string, number>): number {
    const customDocs = docs.filter((d) => d.source === 'custom');
    if (customDocs.length === 0) return 100;

    let passed = 0;
    for (const target of customDocs) {
      const qVec = this.buildTfIdfVector(target.tokens, idf);
      const qNorm = this.vectorNorm(qVec);
      let bestScore = -1;
      let bestIntent = '';

      for (const candidate of docs) {
        const { score } = this.cosineSimilarity(qVec, qNorm, candidate.tfidf, candidate.norm);
        const weighted = candidate.source === 'custom' ? score * 1.15 : score;
        if (weighted > bestScore) {
          bestScore = weighted;
          bestIntent = candidate.intent;
        }
      }
      if (bestIntent === target.intent && bestScore >= 0.4) {
        passed++;
      }
    }
    return Math.round((passed / customDocs.length) * 100);
  }

  async getModelStats(tenantId: string): Promise<TenantModelStats> {
    const cached = this.modelCache.get(tenantId);
    if (cached) return cached.stats;
    return this.trainTenantModel(tenantId);
  }

  /**
   * Predict the best matching trained intent for a user's prompt within their tenant only.
   */
  async predictIntent(tenantId: string, prompt: string): Promise<IntentPrediction> {
    let model = this.modelCache.get(tenantId);
    if (!model) {
      await this.trainTenantModel(tenantId);
      model = this.modelCache.get(tenantId)!;
    }

    const normPrompt = this.normalizePhrase(prompt);
    const customDocs = model.docs.filter((d) => d.source === 'custom');

    // 1. Exact or near-exact custom phrase match
    for (const doc of customDocs) {
      if (
        doc.normalizedPrompt &&
        (normPrompt === doc.normalizedPrompt ||
          (doc.normalizedPrompt.length >= 4 && normPrompt.includes(doc.normalizedPrompt)))
      ) {
        return {
          matched: true,
          source: 'custom',
          exampleId: doc.id,
          intent: doc.intent,
          confidence: normPrompt === doc.normalizedPrompt ? 1.0 : 0.92,
          defaultArgs: doc.defaultArgs || {},
          customReply: doc.customReply,
          matchedExamplePrompt: doc.userPrompt,
          matchedTokens: Array.from(new Set(doc.tokens.filter((t) => !t.includes('_')))),
        };
      }
    }

    // 2. TF-IDF + Bigram Cosine Similarity scoring
    const qTokens = this.tokenize(prompt);
    if (qTokens.length === 0) {
      return {
        matched: false,
        source: 'none',
        intent: 'none',
        confidence: 0,
        defaultArgs: {},
        matchedTokens: [],
      };
    }

    const qVec = this.buildTfIdfVector(qTokens, model.idf);
    const qNorm = this.vectorNorm(qVec);

    let bestDoc: IndexedDoc | null = null;
    let bestRawScore = 0;
    let bestEffectiveScore = 0;
    let bestShared: string[] = [];

    for (const doc of model.docs) {
      const { score, shared } = this.cosineSimilarity(qVec, qNorm, doc.tfidf, doc.norm);
      // Priority boost for tenant's own custom trained examples
      const effectiveScore = doc.source === 'custom' ? Math.min(1, score + 0.08) : score;
      if (score > 0.25 && effectiveScore > bestEffectiveScore) {
        bestEffectiveScore = effectiveScore;
        bestRawScore = score;
        bestDoc = doc;
        bestShared = shared;
      }
    }

    if (!bestDoc || bestRawScore < 0.34) {
      return {
        matched: false,
        source: 'none',
        intent: 'none',
        confidence: Number(bestRawScore.toFixed(2)),
        defaultArgs: {},
        matchedTokens: [],
      };
    }

    return {
      matched: true,
      source: bestDoc.source,
      exampleId: bestDoc.source === 'custom' ? bestDoc.id : undefined,
      intent: bestDoc.intent,
      confidence: Number(Math.min(1, bestEffectiveScore).toFixed(2)),
      defaultArgs: bestDoc.defaultArgs || {},
      customReply: bestDoc.customReply,
      matchedExamplePrompt: bestDoc.userPrompt,
      matchedTokens: Array.from(new Set(bestShared)),
    };
  }

  /**
   * Run live inference test for the AI Trainer UI sandbox and return benchmark metrics.
   */
  async testModel(tenantId: string, prompt?: string) {
    const stats = await this.trainTenantModel(tenantId);
    const prediction = prompt && prompt.trim()
      ? await this.predictIntent(tenantId, prompt.trim())
      : null;

    const examples = await this.listExamples(tenantId);
    const evaluations = [];
    for (const ex of examples.slice(0, 15)) {
      const res = await this.predictIntent(tenantId, ex.userPrompt);
      evaluations.push({
        id: ex.id,
        userPrompt: ex.userPrompt,
        expectedIntent: ex.intent,
        predictedIntent: res.intent,
        confidence: res.confidence,
        passed: res.intent === ex.intent,
      });
    }

    return {
      stats,
      prediction,
      evaluations,
    };
  }

  /**
   * Increment usage telemetry when a custom trained rule resolves a live user prompt.
   */
  async recordHit(tenantId: string, exampleId?: string) {
    if (!exampleId || exampleId.startsWith('builtin-') || exampleId.startsWith('mem-')) return;
    try {
      await this.prisma.aiTrainingExample.updateMany({
        where: { id: exampleId, tenantId },
        data: { hitCount: { increment: 1 } },
      });
    } catch {
      // ignore telemetry write failures cleanly
    }
  }

  /**
   * Format tenant's top custom trained examples into few-shot prompt guidance for Gemini / Groq.
   */
  async getFewShotPromptContext(tenantId: string): Promise<string> {
    const examples = await this.listExamples(tenantId);
    const active = examples.filter((e) => e.isActive !== false).slice(0, 15);
    if (active.length === 0) return '';

    const lines = active.map((ex, i) => {
      if (ex.intent === 'custom_qa') {
        return `${i + 1}. User asks "${ex.userPrompt}" -> Answer directly: "${ex.customReply}"`;
      }
      const argsPart = ex.defaultArgs && Object.keys(ex.defaultArgs).length > 0
        ? ` with args ${JSON.stringify(ex.defaultArgs)}`
        : '';
      return `${i + 1}. User says "${ex.userPrompt}" -> Call tool \`${ex.intent}\`${argsPart}`;
    });

    return `\n\nCOMPANY-SPECIFIC TRAINED BEHAVIORS (Follow these custom mappings strictly when matching user intent):\n${lines.join('\n')}`;
  }

  /**
   * Export tenant's custom training dataset in standard chat-completion JSONL format
   * suitable for external LLM fine-tuning (OpenAI / Gemini / Llama).
   */
  async exportJsonl(tenantId: string): Promise<{ filename: string; count: number; jsonl: string }> {
    const examples = await this.listExamples(tenantId);
    const lines = examples.map((ex) => {
      const assistantContent =
        ex.intent === 'custom_qa'
          ? ex.customReply || ''
          : JSON.stringify({ tool: ex.intent, arguments: ex.defaultArgs || {} });

      return JSON.stringify({
        messages: [
          {
            role: 'system',
            content: 'You are Zuno ERP Copilot. Classify tenant ERP requests into actions or company knowledge.',
          },
          { role: 'user', content: ex.userPrompt },
          { role: 'assistant', content: assistantContent },
        ],
      });
    });

    return {
      filename: `zuno-ai-training-${tenantId.slice(0, 8)}.jsonl`,
      count: examples.length,
      jsonl: lines.join('\n'),
    };
  }
}
