/**
 * lib/ai/GeminiBackendClient.ts
 * Server-only centralized Gemini API Backend Client & Account Usage Tracker for QRI Trader.
 *
 * Uses the official `@google/genai` Interactions API (`ai.interactions.create`) anchored to
 * `process.env.GEMINI_API_KEY` (loaded from `.env.local` in dev/prod or direct environment)
 * and a consistent unified model (`QRI_GEMINI_MODEL`, defaulting to `gemini-3.5-flash-lite`)
 * across all automated analysis, swarm consensus, debate, research, chat, macro prediction,
 * Vision Atlas, 7-stage pipeline, and autonomous ecosystem workflows.
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export interface GeminiInteractionRecord {
  interactionId: string;
  module: string;
  symbol: string;
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  status: 'SUCCESS' | 'FALLBACK_ERROR';
  error?: string;
  timestamp: string;
}

export interface GeminiModuleUsage {
  requests: number;
  successes: number;
  totalTokens: number;
  lastLatencyMs: number;
  lastInteractionId?: string;
  model: string;
}

export interface GeminiUsageStatusSnapshot {
  configured: boolean;
  keyFingerprint: string;
  defaultModel: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  byModule: Record<string, GeminiModuleUsage>;
  recentInteractions: GeminiInteractionRecord[];
}

export interface GeminiStructuredResult<T> {
  geminiPowered: boolean;
  model: string;
  interactionId?: string;
  latencyMs: number;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  data: T;
  error?: string;
}

export interface CalibratedSetupAuditResult {
  decisionModel: 'gemini-decision-1' | 'deterministic-fallback';
  recommendedAction: 'BUY' | 'SELL' | 'WAIT';
  setupGrade: 'A+' | 'A' | 'B' | 'REJECTED';
  calibratedWinProbabilityPct: number;
  directionalProbabilities: {
    buy: number;
    sell: number;
    wait: number;
  };
  criteriaScores: {
    orderFlowAbsorptionProb: number;
    structureDisplacementProb: number;
    macroRiskClearProb: number;
    qualityRubricScore: number;
    qualityRubricMax: number;
  };
  gatingReason: string;
}

export interface GeminiStreamChunk {
  type: 'thought' | 'text' | 'complete' | 'error';
  delta?: string;
  model: string;
  geminiPowered: boolean;
  interactionId?: string;
  latencyMs?: number;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  error?: string;
}

function loadEnvLocalIfNeeded(): void {
  if (typeof window !== 'undefined') return;
  if ((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) && process.env.QRI_GEMINI_MODEL) return;
  try {
    const envPath = path.join(process.cwd(), '.env.local');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Non-blocking fallback when .env.local is unreadable
  }
}

function maskKeyFingerprint(key: string | undefined): string {
  if (!key || key.length < 10) return 'UNCONFIGURED';
  return `${key.slice(0, 8)}...${key.slice(-4)}`;
}

function safeJsonParse<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  try {
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '');
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

class GeminiBackendClient {
  private static instance: GeminiBackendClient;
  private client: GoogleGenAI | null = null;
  private betaClient: GoogleGenAI | null = null;
  private cachedKey: string | null = null;

  private totalRequests = 0;
  private successfulRequests = 0;
  private failedRequests = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private totalTokens = 0;
  private byModule: Record<string, GeminiModuleUsage> = {};
  private recentInteractions: GeminiInteractionRecord[] = [];
  private responseCache = new Map<string, { expiresAt: number; result: GeminiStructuredResult<any> }>();
  private inFlightRequests = new Map<string, Promise<GeminiStructuredResult<any>>>();
  private activeConcurrency = 0;
  private readonly maxConcurrentRequests = 2;
  private waitQueue: Array<() => void> = [];
  private lastDispatchAt = 0;

  private constructor() {}

  private async acquireRateLimitSlot(): Promise<void> {
    if (this.activeConcurrency < this.maxConcurrentRequests) {
      this.activeConcurrency += 1;
      const sinceLast = Date.now() - this.lastDispatchAt;
      if (sinceLast < 120) {
        await new Promise((r) => setTimeout(r, 120 - sinceLast));
      }
      this.lastDispatchAt = Date.now();
      return;
    }
    await new Promise<void>((resolve) => {
      this.waitQueue.push(resolve);
    });
    this.activeConcurrency += 1;
    const sinceLast = Date.now() - this.lastDispatchAt;
    if (sinceLast < 120) {
      await new Promise((r) => setTimeout(r, 120 - sinceLast));
    }
    this.lastDispatchAt = Date.now();
  }

  private releaseRateLimitSlot(): void {
    this.activeConcurrency = Math.max(0, this.activeConcurrency - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  public isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  public static getInstance(): GeminiBackendClient {
    if (!GeminiBackendClient.instance) {
      GeminiBackendClient.instance = new GeminiBackendClient();
    }
    return GeminiBackendClient.instance;
  }

  private getApiKey(): string | undefined {
    if (typeof window !== 'undefined') return undefined;
    loadEnvLocalIfNeeded();
    return process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || undefined;
  }

  public getModelName(): string {
    loadEnvLocalIfNeeded();
    return process.env.QRI_GEMINI_MODEL || 'gemini-3.5-flash-lite';
  }

  private getClient(): { client: GoogleGenAI; betaClient: GoogleGenAI; model: string; key: string } | null {
    const key = this.getApiKey();
    if (!key) return null;
    if (!this.client || !this.betaClient || this.cachedKey !== key) {
      this.client = new GoogleGenAI({ apiKey: key });
      this.betaClient = new GoogleGenAI({ apiKey: key, apiVersion: 'v1beta' });
      this.cachedKey = key;
    }
    return {
      client: this.client,
      betaClient: this.betaClient,
      model: this.getModelName(),
      key,
    };
  }

  public getUsageStatus(): GeminiUsageStatusSnapshot {
    const key = this.getApiKey();
    return {
      configured: Boolean(key),
      keyFingerprint: maskKeyFingerprint(key),
      defaultModel: this.getModelName(),
      totalRequests: this.totalRequests,
      successfulRequests: this.successfulRequests,
      failedRequests: this.failedRequests,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalTokens: this.totalTokens,
      byModule: { ...this.byModule },
      recentInteractions: [...this.recentInteractions].reverse(),
    };
  }

  private recordUsage(rec: GeminiInteractionRecord): void {
    this.totalRequests += 1;
    if (rec.status === 'SUCCESS') {
      this.successfulRequests += 1;
    } else {
      this.failedRequests += 1;
    }
    this.totalInputTokens += rec.inputTokens;
    this.totalOutputTokens += rec.outputTokens;
    this.totalTokens += rec.totalTokens;

    const existing = this.byModule[rec.module] || {
      requests: 0,
      successes: 0,
      totalTokens: 0,
      lastLatencyMs: 0,
      model: rec.model,
    };
    this.byModule[rec.module] = {
      requests: existing.requests + 1,
      successes: existing.successes + (rec.status === 'SUCCESS' ? 1 : 0),
      totalTokens: existing.totalTokens + rec.totalTokens,
      lastLatencyMs: rec.latencyMs,
      lastInteractionId: rec.interactionId || existing.lastInteractionId,
      model: rec.model,
    };

    this.recentInteractions.push(rec);
    if (this.recentInteractions.length > 30) {
      this.recentInteractions = this.recentInteractions.slice(-30);
    }
  }

  /**
   * Core unified Interactions API runner enforcing JSON schema conformance, timeouts & usage accounting.
   */
  public async runStructuredJson<T>(params: {
    module: string;
    symbol: string;
    systemInstruction: string;
    prompt: string;
    schema: Record<string, unknown>;
    fallback: T;
    timeoutMs?: number;
  }): Promise<GeminiStructuredResult<T>> {
    const resolved = this.getClient();
    const t0 = Date.now();

    if (!resolved) {
      return {
        geminiPowered: false,
        model: this.getModelName(),
        latencyMs: 0,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        data: params.fallback,
        error: 'GEMINI_API_KEY not configured in server environment',
      };
    }

    const cacheable = params.module !== 'HEALTH_PING';
    const cacheKey = `${params.module}:${params.symbol}:${params.prompt.slice(0, 140)}`;
    if (cacheable) {
      const hit = this.responseCache.get(cacheKey);
      if (hit && Date.now() < hit.expiresAt && hit.result.geminiPowered) {
        return hit.result as GeminiStructuredResult<T>;
      }
      const existingFlight = this.inFlightRequests.get(cacheKey);
      if (existingFlight) {
        return existingFlight as Promise<GeminiStructuredResult<T>>;
      }
    }

    const executeRun = async (): Promise<GeminiStructuredResult<T>> => {
    const { client, model } = resolved;
    const timeoutMs = params.timeoutMs ?? 9000;

    const invokeOnce = async (targetModel: string, budgetMs: number) => {
      const ac = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const interactionPromise = client.interactions.create(
          {
            model: targetModel,
            system_instruction: params.systemInstruction,
            input: params.prompt,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: params.schema,
            },
            generation_config: {
              thinking_level: 'minimal',
              max_output_tokens: 650,
            },
          },
          { signal: ac.signal }
        );
        // Prevent late-rejection noise if the hard race deadline resolves first
        interactionPromise.catch(() => {});

        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            ac.abort();
            reject(new Error(`Gemini interaction deadline exceeded (${budgetMs}ms)`));
          }, budgetMs);
        });

        return await Promise.race([interactionPromise, timeoutPromise]);
      } finally {
        clearTimeout(timer);
      }
    };

    const invokeGenerateContent = async (targetModel: string, budgetMs: number) => {
      const ac = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const genPromise = client.models.generateContent({
          model: targetModel,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: params.schema,
            maxOutputTokens: 650,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            abortSignal: ac.signal,
          },
        });
        genPromise.catch(() => {});
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            ac.abort();
            reject(new Error(`Gemini generateContent deadline exceeded (${budgetMs}ms)`));
          }, budgetMs);
        });
        const resp = await Promise.race([genPromise, timeoutPromise]);
        return {
          id: resp.responseId || `gen-${Date.now()}`,
          output_text: resp.text || '',
          usage: {
            total_input_tokens: resp.usageMetadata?.promptTokenCount ?? 0,
            total_output_tokens: resp.usageMetadata?.candidatesTokenCount ?? 0,
            total_tokens: resp.usageMetadata?.totalTokenCount ?? 0,
          },
        };
      } finally {
        clearTimeout(timer);
      }
    };

    let activeModel = model;
    const primaryBudget = Math.min(timeoutMs, 8500);
    await this.acquireRateLimitSlot();
    try {
      let interaction;
      const maxAttempts = params.module === 'HEALTH_PING' ? 1 : 2;
      let lastErr: unknown;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          if (attempt > 0) {
            const jitter = Math.floor(Math.random() * 180);
            await new Promise((r) => setTimeout(r, 450 * Math.pow(2, attempt - 1) + jitter));
          }
          try {
            interaction = await invokeOnce(activeModel, primaryBudget);
          } catch (primaryErr: any) {
            const msg = String(primaryErr?.message || '');
            const isTransient = /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|deadline|timeout/i.test(msg);
            await new Promise((r) => setTimeout(r, isTransient ? 550 : 300));
            interaction = await invokeGenerateContent(activeModel, 9000);
          }
          break;
        } catch (err) {
          lastErr = err;
          if (attempt === maxAttempts - 1) {
            throw lastErr;
          }
        }
      }
      if (!interaction) {
        throw lastErr || new Error('Gemini interaction returned empty payload');
      }

      const latencyMs = Math.max(1, Date.now() - t0);
      const inputTokens = interaction.usage?.total_input_tokens ?? 0;
      const outputTokens = interaction.usage?.total_output_tokens ?? 0;
      const totalTokens = interaction.usage?.total_tokens ?? inputTokens + outputTokens;
      const parsed = safeJsonParse<T>(interaction.output_text, params.fallback);

      this.recordUsage({
        interactionId: interaction.id,
        module: params.module,
        symbol: params.symbol,
        model: activeModel,
        latencyMs,
        inputTokens,
        outputTokens,
        totalTokens,
        status: 'SUCCESS',
        timestamp: new Date().toISOString(),
      });

      const successRes: GeminiStructuredResult<T> = {
        geminiPowered: true,
        model: activeModel,
        interactionId: interaction.id,
        latencyMs,
        usage: { inputTokens, outputTokens, totalTokens },
        data: parsed,
      };
      if (cacheable) {
        this.responseCache.set(cacheKey, { expiresAt: Date.now() + 20_000, result: successRes });
      }
      return successRes;
    } catch (err: any) {
      const latencyMs = Math.max(1, Date.now() - t0);
      const errMsg = typeof err?.message === 'string' ? err.message.slice(0, 180) : 'Gemini interaction failed';
      this.recordUsage({
        interactionId: '',
        module: params.module,
        symbol: params.symbol,
        model: activeModel,
        latencyMs,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        status: 'FALLBACK_ERROR',
        error: errMsg,
        timestamp: new Date().toISOString(),
      });

      return {
        geminiPowered: false,
        model: activeModel,
        latencyMs,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        data: params.fallback,
        error: errMsg,
      };
    } finally {
      this.releaseRateLimitSlot();
    }
    };

    if (!cacheable) {
      return executeRun();
    }
    const flight = executeRun().finally(() => {
      this.inFlightRequests.delete(cacheKey);
    });
    this.inFlightRequests.set(cacheKey, flight);
    return flight;
  }

  public async runTechnicalResearchAgent(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    atr14: number;
    ema20: number;
    ema50: number;
    ema200: number;
    rsi14: number;
    macdHistogram: number;
    supports: number[];
    resistances: number[];
    orderFlowEntry: number;
    orderFlowStop: number;
    orderFlowTarget: number;
    orderFlowRR: number;
    matchedKbRules: string[];
    chatSummary: string;
  }) {
    return this.runStructuredJson<{
      trendDirection: 'STRONG_BULLISH' | 'BULLISH' | 'NEUTRAL_RANGE' | 'BEARISH' | 'STRONG_BEARISH';
      emaAlignment: 'BULLISH_STACK' | 'BEARISH_STACK' | 'COMPRESSED' | 'GOLDEN_CROSS_PENDING' | 'DEATH_CROSS_PENDING';
      marketStructure: 'HIGHER_HIGHS_HIGHER_LOWS' | 'LOWER_HIGHS_LOWER_LOWS' | 'RANGE_EXPANSION' | 'CHOP_CONSOLIDATION';
      proposedDirection: 'BUY' | 'SELL' | 'HOLD';
      confidencePct: number;
      patternSummary: string;
      keyInsights: string[];
      subScores: {
        trend: number;
        momentum: number;
        volume: number;
        patternQuality: number;
        relativeStrength: number;
      };
    }>({
      module: 'RESEARCH_AGENT_TECHNICAL',
      symbol: params.symbol,
      systemInstruction:
        'You are the Technical Analysis Agent inside QRI Trader. Analyze ONLY live chart OHLCV indicators, Order Flow anchor, and KB rule concepts. Respond with JSON strictly adhering to schema. Keep each subScore between 0 and 20 and confidencePct between 0 and 100.',
      prompt: `Symbol=${params.symbol} TF=${params.timeframe} Spot=${params.livePrice} ATR14=${params.atr14} EMA20=${params.ema20} EMA50=${params.ema50} EMA200=${params.ema200} RSI14=${params.rsi14} MACDHist=${params.macdHistogram}. Supports=${params.supports.join(',')} Resistances=${params.resistances.join(',')}. OrderFlow: ExactEntry=${params.orderFlowEntry} SL=${params.orderFlowStop} SingleTP=${params.orderFlowTarget} RR=1:${params.orderFlowRR}. KB Concepts=[${params.matchedKbRules.slice(0, 6).join(' | ')}]. Context=${params.chatSummary}`,
      schema: {
        type: 'object',
        properties: {
          trendDirection: { type: 'string', enum: ['STRONG_BULLISH', 'BULLISH', 'NEUTRAL_RANGE', 'BEARISH', 'STRONG_BEARISH'] },
          emaAlignment: { type: 'string', enum: ['BULLISH_STACK', 'BEARISH_STACK', 'COMPRESSED', 'GOLDEN_CROSS_PENDING', 'DEATH_CROSS_PENDING'] },
          marketStructure: { type: 'string', enum: ['HIGHER_HIGHS_HIGHER_LOWS', 'LOWER_HIGHS_LOWER_LOWS', 'RANGE_EXPANSION', 'CHOP_CONSOLIDATION'] },
          proposedDirection: { type: 'string', enum: ['BUY', 'SELL', 'HOLD'] },
          confidencePct: { type: 'number' },
          patternSummary: { type: 'string' },
          keyInsights: { type: 'array', items: { type: 'string' } },
          subScores: {
            type: 'object',
            properties: {
              trend: { type: 'number' },
              momentum: { type: 'number' },
              volume: { type: 'number' },
              patternQuality: { type: 'number' },
              relativeStrength: { type: 'number' },
            },
            required: ['trend', 'momentum', 'volume', 'patternQuality', 'relativeStrength'],
          },
        },
        required: ['trendDirection', 'emaAlignment', 'marketStructure', 'proposedDirection', 'confidencePct', 'patternSummary', 'keyInsights', 'subScores'],
      },
      fallback: {
        trendDirection: 'NEUTRAL_RANGE',
        emaAlignment: 'COMPRESSED',
        marketStructure: 'CHOP_CONSOLIDATION',
        proposedDirection: 'HOLD',
        confidencePct: 0,
        patternSummary: 'Gemini Technical Agent unavailable',
        keyInsights: [],
        subScores: { trend: 0, momentum: 0, volume: 0, patternQuality: 0, relativeStrength: 0 },
      },
    });
  }

  public async runFundamentalResearchAgent(params: {
    symbol: string;
    assetClass: string;
    livePrice: number;
    currency: string;
    centralBankStance: string;
    policyRate: number;
    cpiYoY: number;
    realYield10Y: number;
    dxyIndex: number;
    changePercent: number;
    matchedFundamentalRules: string[];
    macroDriverSummary: string;
  }) {
    return this.runStructuredJson<{
      cotPositioningBias: 'HEAVY_COMMERCIAL_LONG' | 'COMMERCIAL_NEUTRAL' | 'COMMERCIAL_SHORT';
      termsOfTradeImpact: string;
      keyInsights: string[];
      subScores: {
        valuation: number;
        growth: number;
        profitability: number;
        financialHealth: number;
        moatStrength: number;
      };
    }>({
      module: 'RESEARCH_AGENT_FUNDAMENTAL',
      symbol: params.symbol,
      systemInstruction:
        'You are the Fundamental & Macro Analysis Agent inside QRI Trader. Evaluate live central bank differentials, CPI, yields, DXY correlation, and KB fundamental execution rules. Respond strictly in schema JSON (subScores 0..20).',
      prompt: `Symbol=${params.symbol} Class=${params.assetClass} Spot=${params.currency} ${params.livePrice} (Chg=${params.changePercent}%). Macro: CB=${params.centralBankStance} PolicyRate=${params.policyRate}% CPI=${params.cpiYoY}% US10YReal=${params.realYield10Y}% DXY=${params.dxyIndex}. Driver=${params.macroDriverSummary}. Fundamental KB Rules=[${params.matchedFundamentalRules.slice(0, 6).join(' | ')}]`,
      schema: {
        type: 'object',
        properties: {
          cotPositioningBias: { type: 'string', enum: ['HEAVY_COMMERCIAL_LONG', 'COMMERCIAL_NEUTRAL', 'COMMERCIAL_SHORT'] },
          termsOfTradeImpact: { type: 'string' },
          keyInsights: { type: 'array', items: { type: 'string' } },
          subScores: {
            type: 'object',
            properties: {
              valuation: { type: 'number' },
              growth: { type: 'number' },
              profitability: { type: 'number' },
              financialHealth: { type: 'number' },
              moatStrength: { type: 'number' },
            },
            required: ['valuation', 'growth', 'profitability', 'financialHealth', 'moatStrength'],
          },
        },
        required: ['cotPositioningBias', 'termsOfTradeImpact', 'keyInsights', 'subScores'],
      },
      fallback: {
        cotPositioningBias: 'COMMERCIAL_NEUTRAL',
        termsOfTradeImpact: 'Gemini Fundamental Agent unavailable',
        keyInsights: [],
        subScores: { valuation: 0, growth: 0, profitability: 0, financialHealth: 0, moatStrength: 0 },
      },
    });
  }

  public async runSentimentMomentumAgent(params: {
    symbol: string;
    livePrice: number;
    rsi14: number;
    macdHistogram: number;
    volumeSurgeRatio: number;
    atrPercent: number;
    rssHeadlines: string[];
    chatConsensus: string;
    chatConsensusPct: number;
  }) {
    return this.runStructuredJson<{
      consensusRating: 'STRONG_BUY' | 'MODERATE_BUY' | 'HOLD' | 'MODERATE_SELL';
      smartMoneyFlow: 'NET_ACCUMULATION' | 'MODERATE_INFLOW' | 'NEUTRAL' | 'OUTFLOW';
      newsToneScore: number;
      keyInsights: string[];
      subScores: {
        news: number;
        social: number;
        analysts: number;
        institutional: number;
        insiderShort: number;
      };
    }>({
      module: 'RESEARCH_AGENT_SENTIMENT',
      symbol: params.symbol,
      systemInstruction:
        'You are the Sentiment & Order Flow Momentum Agent inside QRI Trader. Assess real-time wire headlines, volume surge, RSI/MACD tape velocity, and institutional positioning. Output schema JSON only.',
      prompt: `Symbol=${params.symbol} Spot=${params.livePrice} RSI14=${params.rsi14} MACDHist=${params.macdHistogram} VolSurge=${params.volumeSurgeRatio}x ATR%=${params.atrPercent}%. ChatConsensus=${params.chatConsensus} (${params.chatConsensusPct}%). LiveHeadlines=[${params.rssHeadlines.slice(0, 5).join(' || ')}]`,
      schema: {
        type: 'object',
        properties: {
          consensusRating: { type: 'string', enum: ['STRONG_BUY', 'MODERATE_BUY', 'HOLD', 'MODERATE_SELL'] },
          smartMoneyFlow: { type: 'string', enum: ['NET_ACCUMULATION', 'MODERATE_INFLOW', 'NEUTRAL', 'OUTFLOW'] },
          newsToneScore: { type: 'number' },
          keyInsights: { type: 'array', items: { type: 'string' } },
          subScores: {
            type: 'object',
            properties: {
              news: { type: 'number' },
              social: { type: 'number' },
              analysts: { type: 'number' },
              institutional: { type: 'number' },
              insiderShort: { type: 'number' },
            },
            required: ['news', 'social', 'analysts', 'institutional', 'insiderShort'],
          },
        },
        required: ['consensusRating', 'smartMoneyFlow', 'newsToneScore', 'keyInsights', 'subScores'],
      },
      fallback: {
        consensusRating: 'HOLD',
        smartMoneyFlow: 'NEUTRAL',
        newsToneScore: 0,
        keyInsights: [],
        subScores: { news: 0, social: 0, analysts: 0, institutional: 0, insiderShort: 0 },
      },
    });
  }

  public async runRiskAssessmentAgent(params: {
    symbol: string;
    livePrice: number;
    atr14: number;
    atrPercent: number;
    entryPrice: number;
    stopLoss: number;
    singleTarget: number;
    riskRewardRatio: number;
    historicalVol30d: number;
  }) {
    return this.runStructuredJson<{
      executionRisk: 'MINIMAL_SLIPPAGE' | 'ACCEPTABLE' | 'WIDE_SPREAD_RISK';
      recommendedPositionPercentNAV: number;
      topRiskMitigations: string[];
      keyInsights: string[];
      subScores: {
        volatilitySafety: number;
        downsideProtection: number;
        macroResilience: number;
        liquidity: number;
        riskRewardRatio: number;
      };
    }>({
      module: 'RESEARCH_AGENT_RISK',
      symbol: params.symbol,
      systemInstruction:
        'You are the Risk Assessment Agent inside QRI Trader. Audit capital preservation, ATR drawdown bounds, strict Order Flow SL/Single-TP R:R asymmetry (>=3.0 target gate), and Kelly sizing. Output schema JSON only (subScores 0..20, higher=safer).',
      prompt: `Symbol=${params.symbol} Spot=${params.livePrice} ATR14=${params.atr14} (${params.atrPercent}%) HistVol=${params.historicalVol30d}%. ProposedSetup: ExactEntry=${params.entryPrice} SL=${params.stopLoss} SingleTP=${params.singleTarget} RR=1:${params.riskRewardRatio}`,
      schema: {
        type: 'object',
        properties: {
          executionRisk: { type: 'string', enum: ['MINIMAL_SLIPPAGE', 'ACCEPTABLE', 'WIDE_SPREAD_RISK'] },
          recommendedPositionPercentNAV: { type: 'number' },
          topRiskMitigations: { type: 'array', items: { type: 'string' } },
          keyInsights: { type: 'array', items: { type: 'string' } },
          subScores: {
            type: 'object',
            properties: {
              volatilitySafety: { type: 'number' },
              downsideProtection: { type: 'number' },
              macroResilience: { type: 'number' },
              liquidity: { type: 'number' },
              riskRewardRatio: { type: 'number' },
            },
            required: ['volatilitySafety', 'downsideProtection', 'macroResilience', 'liquidity', 'riskRewardRatio'],
          },
        },
        required: ['executionRisk', 'recommendedPositionPercentNAV', 'topRiskMitigations', 'keyInsights', 'subScores'],
      },
      fallback: {
        executionRisk: 'WIDE_SPREAD_RISK',
        recommendedPositionPercentNAV: 0,
        topRiskMitigations: [],
        keyInsights: [],
        subScores: { volatilitySafety: 0, downsideProtection: 0, macroResilience: 0, liquidity: 0, riskRewardRatio: 0 },
      },
    });
  }

  public async runThesisSynthesisAndCrossVerifyAgent(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    entryPrice: number;
    stopLoss: number;
    singleTarget: number;
    riskRewardRatio: number;
    technicalSummary: string;
    fundamentalSummary: string;
    sentimentSummary: string;
    riskSummary: string;
    kbConstraints: string;
  }) {
    return this.runStructuredJson<{
      executiveThesis: string;
      consensusDirection: 'BUY' | 'SELL' | 'NO_TRADE';
      convictionScore: number;
      bullCatalystTitle: string;
      bullCatalystExplanation: string;
      bearRiskTitle: string;
      bearRiskExplanation: string;
      invalidationRule: string;
      aiJustification: string;
      keyInsights: string[];
      subScores: {
        catalystClarity: number;
        timing: number;
        asymmetry: number;
        edge: number;
        conviction: number;
      };
    }>({
      module: 'RESEARCH_AGENT_THESIS_SYNTHESIS',
      symbol: params.symbol,
      systemInstruction:
        'You are the Chief Thesis Synthesis & Cross-Verification Agent in QRI Trader. Cross-verify all 4 upstream specialist agents strictly against live market pricing, exact Order Flow Single-Entry/Single-Target credentials, and risk limits. If structural/RR/conviction < 60% or agents strongly conflict, output consensusDirection="NO_TRADE". Respond in schema JSON only.',
      prompt: `Symbol=${params.symbol} TF=${params.timeframe} Spot=${params.livePrice}. OrderFlowCredentials: Entry=${params.entryPrice} SL=${params.stopLoss} SingleTP=${params.singleTarget} RR=1:${params.riskRewardRatio}. Constraints=${params.kbConstraints}. AgentVerdicts: TECH=[${params.technicalSummary}] FUND=[${params.fundamentalSummary}] SENT=[${params.sentimentSummary}] RISK=[${params.riskSummary}]`,
      schema: {
        type: 'object',
        properties: {
          executiveThesis: { type: 'string' },
          consensusDirection: { type: 'string', enum: ['BUY', 'SELL', 'NO_TRADE'] },
          convictionScore: { type: 'number' },
          bullCatalystTitle: { type: 'string' },
          bullCatalystExplanation: { type: 'string' },
          bearRiskTitle: { type: 'string' },
          bearRiskExplanation: { type: 'string' },
          invalidationRule: { type: 'string' },
          aiJustification: { type: 'string' },
          keyInsights: { type: 'array', items: { type: 'string' } },
          subScores: {
            type: 'object',
            properties: {
              catalystClarity: { type: 'number' },
              timing: { type: 'number' },
              asymmetry: { type: 'number' },
              edge: { type: 'number' },
              conviction: { type: 'number' },
            },
            required: ['catalystClarity', 'timing', 'asymmetry', 'edge', 'conviction'],
          },
        },
        required: [
          'executiveThesis',
          'consensusDirection',
          'convictionScore',
          'bullCatalystTitle',
          'bullCatalystExplanation',
          'bearRiskTitle',
          'bearRiskExplanation',
          'invalidationRule',
          'aiJustification',
          'keyInsights',
          'subScores',
        ],
      },
      fallback: {
        executiveThesis: 'NO_TRADE: Live Gemini Thesis Synthesis unavailable or timed out.',
        consensusDirection: 'NO_TRADE',
        convictionScore: 0,
        bullCatalystTitle: 'Unavailable',
        bullCatalystExplanation: 'Gemini AI unavailable',
        bearRiskTitle: 'Fail-Closed Capital Preservation',
        bearRiskExplanation: 'Entry blocked until live Gemini consensus returns.',
        invalidationRule: 'Wait for live AI authorization.',
        aiJustification: 'Fail-closed guard active.',
        keyInsights: [],
        subScores: { catalystClarity: 0, timing: 0, asymmetry: 0, edge: 0, conviction: 0 },
      },
      timeoutMs: 10000,
    });
  }

  public async pingLiveHealth(): Promise<GeminiStructuredResult<{ status: string }>> {
    return this.runStructuredJson({
      module: 'HEALTH_PING',
      symbol: 'SYSTEM',
      systemInstruction: 'Respond strictly with JSON matching schema.',
      prompt: 'Return {"status": "ONLINE"} for QRI Trader Gemini backend verification.',
      schema: {
        type: 'object',
        properties: { status: { type: 'string' } },
        required: ['status'],
      },
      fallback: { status: 'UNAVAILABLE' },
      timeoutMs: 10000,
    });
  }

  public async synthesizeSwarmDecision(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    direction: string;
    grade: string;
    confidence: number;
    entry: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    fallbackSummary: string;
  }) {
    return this.runStructuredJson({
      module: 'SWARM_CONSENSUS',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Trader Institutional Chief Risk & Consensus AI. Never invent or alter price numbers; cite only the exact live numbers supplied.',
      prompt: `Synthesize institutional consensus for ${params.symbol} (${params.timeframe}): Live=${params.livePrice}, Direction=${params.direction}, Grade=${params.grade}, Confidence=${params.confidence}%, Entry=${params.entry}, SL=${params.stopLoss}, TP=${params.takeProfit}, RR=${params.riskReward}:1. Return concise thesis, key risk, and actionable desk directive.`,
      schema: {
        type: 'object',
        properties: {
          executiveThesis: { type: 'string' },
          primaryRiskFactor: { type: 'string' },
          institutionalDirective: { type: 'string' },
        },
        required: ['executiveThesis', 'primaryRiskFactor', 'institutionalDirective'],
      },
      fallback: {
        executiveThesis: params.fallbackSummary,
        primaryRiskFactor: 'Monitor MTF consensus and spread expansion near key swing liquidity.',
        institutionalDirective: `Maintain ${params.direction} posture anchored strictly to ${params.entry}.`,
      },
    });
  }

  public async synthesizeDebateVerdict(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    consensusDirection: string;
    confidence: number;
    scenarioPrompt: string;
    fallbackSummary: string;
  }) {
    return this.runStructuredJson({
      module: 'EIGHT_AGENT_DEBATE',
      symbol: params.symbol,
      systemInstruction:
        'You are the Chief Risk Officer moderator of an 8-agent institutional trading desk debate. Preserve exact numeric anchors.',
      prompt: `Symbol ${params.symbol} (${params.timeframe}) Live=${params.livePrice}, Consensus=${params.consensusDirection} (${params.confidence}%). Scenario="${params.scenarioPrompt}". Summarize dialectical outcome and risk posture.`,
      schema: {
        type: 'object',
        properties: {
          debateSummary: { type: 'string' },
          croVerdict: { type: 'string' },
        },
        required: ['debateSummary', 'croVerdict'],
      },
      fallback: {
        debateSummary: params.fallbackSummary,
        croVerdict: `Maintain strict structural invalidation around live price ${params.livePrice}.`,
      },
    });
  }

  public async synthesizeResearchReport(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    signal: string;
    grade: string;
    compositeScore: number;
    entry: number;
    stopLoss: number;
    takeProfit1: number;
    fallbackThesis: string;
  }) {
    return this.runStructuredJson({
      module: 'RESEARCH_ENGINE',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Trader Multi-Agent Quantitative Research Synthesizer. Reference exact supplied live prices only.',
      prompt: `Generate concise institutional thesis synthesis for ${params.symbol} (${params.timeframe}): Spot=${params.livePrice}, Signal=${params.signal}, Grade=${params.grade}, Score=${params.compositeScore}/100, Entry=${params.entry}, SL=${params.stopLoss}, TP1=${params.takeProfit1}.`,
      schema: {
        type: 'object',
        properties: {
          executiveThesis: { type: 'string' },
          keyCatalyst: { type: 'string' },
          invalidationNote: { type: 'string' },
        },
        required: ['executiveThesis', 'keyCatalyst', 'invalidationNote'],
      },
      fallback: {
        executiveThesis: params.fallbackThesis,
        keyCatalyst: `Order flow and MTF technical alignment evaluated at ${params.livePrice}.`,
        invalidationNote: `Structural invalidation enforced at ${params.stopLoss}.`,
      },
    });
  }

  public async synthesizeChatAssistantReply(params: {
    symbol: string;
    livePrice: number;
    timeframe: string;
    userMessage: string;
    rsi14?: number;
    changePercent?: number;
  }) {
    return this.runStructuredJson({
      module: 'RESEARCH_CHAT',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Copilot, an institutional market microstructure analyst inside the research chat room. Cite only provided live prices and respond concisely.',
      prompt: `Asset ${params.symbol} (${params.timeframe}) Live=${params.livePrice}, Change=${params.changePercent ?? 0}%, RSI14=${params.rsi14 ?? 50}. Trader wrote: "${params.userMessage}". Provide a crisp quantitative reply and sentiment classification.`,
      schema: {
        type: 'object',
        properties: {
          replyMessage: { type: 'string' },
          sentiment: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
        },
        required: ['replyMessage', 'sentiment'],
      },
      fallback: {
        replyMessage: `${params.symbol} currently quotes at ${params.livePrice} (${params.timeframe}, RSI14=${params.rsi14 ?? 50}). Monitor liquidity sweep confirmation near key intraday structure.`,
        sentiment: 'NEUTRAL' as const,
      },
    });
  }

  public async synthesizeMacroPrediction(params: {
    symbol: string;
    eventId: string;
    eventTitle: string;
    signal: string;
    confidenceScore: number;
    entry: number;
    stopLoss: number;
    fallbackNarrative: string;
  }) {
    return this.runStructuredJson({
      module: 'MACRO_INTELLIGENCE',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Macro-Micro Event Intelligence Strategist. Synthesize central bank and wire sentiment without fabricating prices.',
      prompt: `Catalyst "${params.eventTitle}" (${params.eventId}) for ${params.symbol}: Signal=${params.signal}, Confidence=${params.confidenceScore}%, Entry=${params.entry}, StructuralSL=${params.stopLoss}. Summarize macro predictive rationale and divergence trigger.`,
      schema: {
        type: 'object',
        properties: {
          predictiveRationale: { type: 'string' },
          divergenceWatch: { type: 'string' },
        },
        required: ['predictiveRationale', 'divergenceWatch'],
      },
      fallback: {
        predictiveRationale: params.fallbackNarrative,
        divergenceWatch: `Watch central bank policy surprise delta and live ${params.symbol} structural invalidation @ ${params.stopLoss}.`,
      },
      timeoutMs: 5500,
    });
  }

  public async synthesizeVisionAtlasNarrative(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    bias: string;
    compositeScore: number;
    grade: string;
    entry: number;
    stopLoss: number;
    takeProfit1: number;
    fallbackSummary: string;
  }) {
    return this.runStructuredJson({
      module: 'VISION_ATLAS_LAB',
      symbol: params.symbol,
      systemInstruction:
        'You are Vision Atlas Institutional Lab AI. Deliver a tight multi-factor confluence insight referencing exact live figures.',
      prompt: `Vision Atlas analysis for ${params.symbol} (${params.timeframe}): Live=${params.livePrice}, Bias=${params.bias}, FullMatrix=${params.compositeScore}/100 (Grade ${params.grade}), EntryTrigger=${params.entry}, SL=${params.stopLoss}, TP1=${params.takeProfit1}.`,
      schema: {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          confluenceInsight: { type: 'string' },
        },
        required: ['executiveSummary', 'confluenceInsight'],
      },
      fallback: {
        executiveSummary: params.fallbackSummary,
        confluenceInsight: `${params.symbol} confluence sits at ${params.compositeScore}/100 (${params.bias}) anchored around ${params.entry}.`,
      },
    });
  }

  public async synthesizePipelineAndCycle(params: {
    module: 'SEVEN_STAGE_PIPELINE' | 'AUTONOMOUS_ECOSYSTEM';
    symbol: string;
    timeframe: string;
    livePrice: number;
    decision: string;
    fallbackNote: string;
  }) {
    return this.runStructuredJson({
      module: params.module,
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Autonomous Directed Graph Supervisor. Provide one concise audit insight preserving exact numbers.',
      prompt: `${params.module} evaluated ${params.symbol} (${params.timeframe}) at live ${params.livePrice} with decision=${params.decision}. Provide brief governance synthesis.`,
      schema: {
        type: 'object',
        properties: {
          supervisorNote: { type: 'string' },
        },
        required: ['supervisorNote'],
      },
      fallback: {
        supervisorNote: params.fallbackNote,
      },
    });
  }

  public async evaluateDynamicFvgChoch(params: {
    symbol: string;
    timeframe: string;
    wsProvider: string;
    bid: number;
    ask: number;
    mid: number;
    spreadPips: number;
    atrPips: number;
    maxDeviationPips: number;
    fvgDetected: boolean;
    fvgType: 'BULLISH_FVG' | 'BEARISH_FVG' | 'NONE';
    fvgLow: number;
    fvgHigh: number;
    fvgMidpoint: number;
    chochDetected: boolean;
    chochDirection: 'BULLISH_CHoCH' | 'BEARISH_CHoCH' | 'NONE';
    chochBreakLevel: number;
    activePrunedKnowledgeCount: number;
    fallbackSummary: string;
  }) {
    return this.runStructuredJson({
      module: 'UNIFIED_FVG_CHOCH_SSOT',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Unified Price Action & Smart Money Reasoning Engine. Evaluate live TradingView/WS Fair Value Gaps (FVG) and Change of Character (CHoCH) strictly from the synchronized live figures supplied. Never invent out-of-range prices; keep recommendedEntryTrigger within maxDeviationPips of mid.',
      prompt: `WS-SSOT ${params.symbol} (${params.timeframe}, ${params.wsProvider}): Bid=${params.bid}, Ask=${params.ask}, Mid=${params.mid}, Spread=${params.spreadPips}p, ATR=${params.atrPips}p, MaxDev=${params.maxDeviationPips}p. FVG=${params.fvgType}[${params.fvgLow}-${params.fvgHigh},mid=${params.fvgMidpoint},detected=${params.fvgDetected}]. CHoCH=${params.chochDirection}(break=${params.chochBreakLevel},detected=${params.chochDetected}). VerifiedRules=${params.activePrunedKnowledgeCount}. Return concise <=15-word fvgRationale, chochRationale, unifiedSummary, directionalBias (BUY|SELL|HOLD), scores (0-100), and single-point recommendedEntryTrigger within MaxDev.`,
      schema: {
        type: 'object',
        properties: {
          directionalBias: { type: 'string', enum: ['BUY', 'SELL', 'HOLD'] },
          fvgValidityScore: { type: 'number' },
          chochCredibilityScore: { type: 'number' },
          fvgRationale: { type: 'string' },
          chochRationale: { type: 'string' },
          recommendedEntryTrigger: { type: 'number' },
          confidence: { type: 'number' },
          unifiedSummary: { type: 'string' },
        },
        required: [
          'directionalBias',
          'fvgValidityScore',
          'chochCredibilityScore',
          'fvgRationale',
          'chochRationale',
          'recommendedEntryTrigger',
          'confidence',
          'unifiedSummary',
        ],
      },
      fallback: {
        directionalBias:
          params.chochDirection === 'BULLISH_CHoCH' || params.fvgType === 'BULLISH_FVG'
            ? 'BUY'
            : params.chochDirection === 'BEARISH_CHoCH' || params.fvgType === 'BEARISH_FVG'
              ? 'SELL'
              : 'HOLD',
        fvgValidityScore: params.fvgDetected ? 82 : 45,
        chochCredibilityScore: params.chochDetected ? 84 : 42,
        fvgRationale: params.fvgDetected
          ? `Live OHLCV ${params.fvgType} spanning ${params.fvgLow}-${params.fvgHigh} (mid ${params.fvgMidpoint}) tracked against WS SSOT ${params.mid}.`
          : `No active 3-bar FVG imbalance inside immediate WS OHLCV lookback for ${params.symbol}.`,
        chochRationale: params.chochDetected
          ? `Live ${params.chochDirection} break anchored at ${params.chochBreakLevel}.`
          : `Consolidation — awaiting displaced structural CHoCH break on ${params.symbol}.`,
        recommendedEntryTrigger: params.mid,
        confidence: params.fvgDetected && params.chochDetected ? 84 : params.fvgDetected || params.chochDetected ? 74 : 52,
        unifiedSummary: params.fallbackSummary,
      },
      timeoutMs: 10000,
    });
  }

  public async synthesizeNaturalLanguageResearch(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    question: string;
    orderFlowEntry: number;
    stopLoss: number;
    singleTarget: number;
    riskReward: number;
    orderFlowBasis: string;
    rsi14?: number;
    ema20?: number;
    atr14?: number;
  }) {
    return this.runStructuredJson({
      module: 'RESEARCH_PROMPT',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Trader Institutional AI Research Analyst. Answer the trader question directly using ONLY the provided live spot, technical indicators, and Order Flow single-price entry and single-target credentials. Never invent prices, never output entry ranges, and never output multi-target TP2 levels.',
      prompt: `Ticker=${params.symbol} (${params.timeframe}) Live=${params.livePrice}, RSI14=${params.rsi14 ?? 50}, EMA20=${params.ema20 ?? params.livePrice}, ATR14=${params.atr14 ?? 0}. ${params.orderFlowBasis}. OrderFlowExactEntry=${params.orderFlowEntry}, StructuralSL=${params.stopLoss}, SingleTarget=${params.singleTarget} (R:R ${params.riskReward}:1). Question: "${params.question}". Provide concise institutional answer, directionalBias (BUY|SELL|HOLD), keyLiquidityNote, and invalidationRule.`,
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          directionalBias: { type: 'string', enum: ['BUY', 'SELL', 'HOLD'] },
          keyLiquidityNote: { type: 'string' },
          invalidationRule: { type: 'string' },
        },
        required: ['answer', 'directionalBias', 'keyLiquidityNote', 'invalidationRule'],
      },
      fallback: {
        answer: `${params.symbol} quotes at ${params.livePrice} (${params.timeframe}). ${params.orderFlowBasis}. Exact Order Flow entry trigger sits at ${params.orderFlowEntry}, SL at ${params.stopLoss}, and single target at ${params.singleTarget} (${params.riskReward}:1 R:R).`,
        directionalBias: params.singleTarget >= params.orderFlowEntry ? ('BUY' as const) : ('SELL' as const),
        keyLiquidityNote: params.orderFlowBasis,
        invalidationRule: `Hard structural invalidation beyond ${params.stopLoss}.`,
      },
      timeoutMs: 12000,
    });
  }

  public async synthesizeBullBearCards(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    signal: string;
    upsideTarget: number;
    downsideFloor: number;
    orderFlowBasis: string;
    fallbackExecutiveThesis: string;
    fallbackBullTitle: string;
    fallbackBullExplanation: string;
    fallbackBearTitle: string;
    fallbackBearExplanation: string;
  }) {
    return this.runStructuredJson({
      module: 'RESEARCH_BULL_BEAR',
      symbol: params.symbol,
      systemInstruction:
        'You are QRI Institutional Bull vs. Bear Thesis Architect. Cite only supplied live spot and structural levels. Upside target is strictly above spot; downside floor is strictly below spot.',
      prompt: `Asset ${params.symbol} (${params.timeframe}) LiveSpot=${params.livePrice}, Signal=${params.signal}, UpsideResistanceTarget=${params.upsideTarget} (>spot), DownsideSupportFloor=${params.downsideFloor} (<spot), OrderFlow="${params.orderFlowBasis}". Return concise executiveThesis, bullCatalystTitle, bullCatalystExplanation, bearRiskTitle, bearRiskExplanation.`,
      schema: {
        type: 'object',
        properties: {
          executiveThesis: { type: 'string' },
          bullCatalystTitle: { type: 'string' },
          bullCatalystExplanation: { type: 'string' },
          bearRiskTitle: { type: 'string' },
          bearRiskExplanation: { type: 'string' },
        },
        required: [
          'executiveThesis',
          'bullCatalystTitle',
          'bullCatalystExplanation',
          'bearRiskTitle',
          'bearRiskExplanation',
        ],
      },
      fallback: {
        executiveThesis: params.fallbackExecutiveThesis,
        bullCatalystTitle: params.fallbackBullTitle,
        bullCatalystExplanation: params.fallbackBullExplanation,
        bearRiskTitle: params.fallbackBearTitle,
        bearRiskExplanation: params.fallbackBearExplanation,
      },
      timeoutMs: 10000,
    });
  }

  public async synthesizeAutonomousCycleTheses(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    momentumBps: number;
    cvd: number;
    sentiment: number;
    orderFlowEntry: number;
    stopLoss: number;
    singleTarget: number;
    riskReward: number;
    orderFlowBasis: string;
    fallbackDirection: 'BUY' | 'SELL' | 'NEUTRAL';
    fallbackConfidence: number;
  }) {
    return this.runStructuredJson({
      module: 'AUTONOMOUS_ECOSYSTEM_CYCLE',
      symbol: params.symbol,
      systemInstruction:
        'You are the 8-Agent Autonomous Trading Swarm powered by Gemini. Evaluate live OHLCV momentum, Order Flow CVD/POC, and macro sentiment to produce an actionable directional consensus (BUY, SELL, or NEUTRAL), calibrated win probability (0.50-0.94), concise theses for Technical/SMC, Macro/News, Order Flow/Candlestick, and Chief Risk Manager. Never use static templates.',
      prompt: `Cycle ${params.symbol} (${params.timeframe}): Live=${params.livePrice}, Momentum=${params.momentumBps}bps, CVD=${params.cvd}, MacroSentiment=${params.sentiment}. ${params.orderFlowBasis}. OrderFlowEntry=${params.orderFlowEntry}, SL=${params.stopLoss}, SingleTarget=${params.singleTarget} (R:R ${params.riskReward}:1). Output consensusDirection (BUY|SELL|NEUTRAL), confidence (0.5-0.94), technicalSmcThesis, macroNewsThesis, orderFlowCandleThesis, chiefRiskVerdict, supervisorSummary.`,
      schema: {
        type: 'object',
        properties: {
          consensusDirection: { type: 'string', enum: ['BUY', 'SELL', 'NEUTRAL'] },
          confidence: { type: 'number' },
          technicalSmcThesis: { type: 'string' },
          macroNewsThesis: { type: 'string' },
          orderFlowCandleThesis: { type: 'string' },
          chiefRiskVerdict: { type: 'string' },
          supervisorSummary: { type: 'string' },
        },
        required: [
          'consensusDirection',
          'confidence',
          'technicalSmcThesis',
          'macroNewsThesis',
          'orderFlowCandleThesis',
          'chiefRiskVerdict',
          'supervisorSummary',
        ],
      },
      fallback: {
        consensusDirection: params.fallbackDirection,
        confidence: params.fallbackConfidence,
        technicalSmcThesis: `Live ${params.symbol} structure tracked at ${params.livePrice} (${params.momentumBps}bps momentum).`,
        macroNewsThesis: `Macro sentiment index=${params.sentiment.toFixed(2)} calibrated against DXY/yield differentials.`,
        orderFlowCandleThesis: `${params.orderFlowBasis}. Exact entry ${params.orderFlowEntry} -> single target ${params.singleTarget}.`,
        chiefRiskVerdict: `Hard SL ${params.stopLoss}, R:R ${params.riskReward}:1, 1.5% trade / 3.0% daily risk cap enforced.`,
        supervisorSummary: `5-Layer Cycle evaluated ${params.symbol} (${params.timeframe}) at ${params.livePrice}.`,
      },
      timeoutMs: 12000,
    });
  }

  /**
   * Calibrated Zero-Output-Token Institutional Trade Audit via Gemini Decisions API (`gemini-decision-1` on `v1beta`).
   * Evaluates 5 independent criteria (`noul`, `choice`, `score`) over a single shared market snapshot and enforces
   * the strict >=60% calibrated conviction gate before permitting an active BUY or SELL setup.
   */
  public async evaluateCalibratedSetupDecision(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    proposedDirection: 'BUY' | 'SELL';
    orderFlowEntry: number;
    stopLoss: number;
    singleTarget: number;
    riskReward: number;
    orderFlowBasis: string;
    rsi14: number;
    ema20: number;
    atr14: number;
    newsSentimentScore: number;
    newsSummary: string;
  }): Promise<GeminiStructuredResult<CalibratedSetupAuditResult>> {
    const t0 = Date.now();
    const resolved = this.getClient();

    // Deterministic canonical calibration mirror when GEMINI_API_KEY is absent or remote call fails
    const computeFallback = (): CalibratedSetupAuditResult => {
      const emaSpreadAtr = (params.livePrice - params.ema20) / Math.max(1e-8, params.atr14);
      const rsiAlign =
        params.proposedDirection === 'BUY'
          ? Math.max(0.35, Math.min(0.92, 0.55 + (params.rsi14 - 50) * 0.012 + emaSpreadAtr * 0.08))
          : Math.max(0.35, Math.min(0.92, 0.55 + (50 - params.rsi14) * 0.012 - emaSpreadAtr * 0.08));
      const rrValid = params.riskReward >= 3.0 ? 0.82 : 0.48;
      const absProb = Number(((rsiAlign * 0.55 + rrValid * 0.45)).toFixed(2));
      const dispProb = Number(rsiAlign.toFixed(2));
      const macroProb = Number(Math.max(0.35, Math.min(0.92, 0.65 + (params.proposedDirection === 'BUY' ? params.newsSentimentScore : -params.newsSentimentScore) * 0.25)).toFixed(2));
      const compositePct = Number((Math.max(1, Math.min(99, (absProb * 0.4 + dispProb * 0.35 + macroProb * 0.25) * 100))).toFixed(1));
      const buyProb = params.proposedDirection === 'BUY' ? Number((compositePct / 100).toFixed(2)) : Number(((100 - compositePct) / 200).toFixed(2));
      const sellProb = params.proposedDirection === 'SELL' ? Number((compositePct / 100).toFixed(2)) : Number(((100 - compositePct) / 200).toFixed(2));
      const waitProb = Number(Math.max(0.02, 1 - buyProb - sellProb).toFixed(2));
      const rubricScore = Number(((compositePct / 100) * 3.0).toFixed(2));
      const action: 'BUY' | 'SELL' | 'WAIT' = compositePct >= 60 && params.riskReward >= 2.95 ? params.proposedDirection : 'WAIT';
      const setupGrade: CalibratedSetupAuditResult['setupGrade'] =
        action === 'WAIT' ? 'REJECTED' : compositePct >= 82 ? 'A+' : compositePct >= 70 ? 'A' : 'B';
      return {
        decisionModel: 'deterministic-fallback',
        recommendedAction: action,
        setupGrade,
        calibratedWinProbabilityPct: compositePct,
        directionalProbabilities: { buy: buyProb, sell: sellProb, wait: waitProb },
        criteriaScores: {
          orderFlowAbsorptionProb: absProb,
          structureDisplacementProb: dispProb,
          macroRiskClearProb: macroProb,
          qualityRubricScore: rubricScore,
          qualityRubricMax: 3,
        },
        gatingReason:
          action === 'WAIT'
            ? `Suppressed (${compositePct}% < 60% conviction gate or <3:1 R:R). Set GEMINI_API_KEY for calibrated gemini-decision-1 scoring.`
            : `Order Flow geometry aligned (${compositePct}%, ${params.riskReward}:1 R:R); set GEMINI_API_KEY to enable calibrated gemini-decision-1 inference.`,
      };
    };

    const fallbackData = computeFallback();
    if (!resolved) {
      return {
        geminiPowered: false,
        model: 'gemini-decision-1',
        latencyMs: 0,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        data: fallbackData,
        error: 'GEMINI_API_KEY not configured in server environment',
      };
    }

    const sharedInput = [
      `Instrument: ${params.symbol} (${params.timeframe})`,
      `Live Spot: ${params.livePrice} | EMA20: ${params.ema20} | RSI14: ${params.rsi14} | ATR14: ${params.atr14}`,
      `Order Flow Candidate (${params.proposedDirection}): Entry=${params.orderFlowEntry}, Structural SL=${params.stopLoss}, Single Target=${params.singleTarget} (R:R ${params.riskReward}:1)`,
      `Order Flow Basis: ${params.orderFlowBasis}`,
      `Macro Sentiment Score: ${params.newsSentimentScore} | News Context: ${params.newsSummary}`,
    ].join('\n');

    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const decisionPromise = resolved.betaClient.decisions.create(
        {
          model: 'gemini-decision-1',
          input: sharedInput,
          questions: {
            order_flow_absorption_aligned: {
              type: 'noul',
              instructions: 'Does the Order Flow basis and live spot distance confirm clean entry absorption with >= 1:3 R:R?',
              criteria: {
                true_description: 'Order Flow basis is tight to live spot and supports >= 1:3 asymmetric target.',
                false_description: 'Price is chasing extended volatility, misaligned with Value Area/POC, or < 1:3 R:R.',
              },
            },
            structure_displacement_valid: {
              type: 'noul',
              instructions: 'Do EMA20 alignment, RSI14 momentum, and ATR volatility support directional continuation without immediate stop-out risk?',
              criteria: {
                true_description: 'Momentum and trend alignment support directional expansion away from structural SL.',
                false_description: 'Choppy, exhausted, or counter-trend structure threatening immediate stop hunt.',
              },
            },
            macro_event_risk_clear: {
              type: 'noul',
              instructions: 'Is the active macro news sentiment supportive or neutral (non-blocking) for this trade direction?',
              criteria: {
                true_description: 'Macro headlines align with or do not contradict the technical trade bias.',
                false_description: 'Contrarian high-impact macro catalyst directly opposes the setup.',
              },
            },
            directional_bias: {
              type: 'choice',
              instructions: 'Select the optimal calibrated execution stance given all technical, order-flow, and macro evidence.',
              criteria: {
                buy: 'Execute bullish Order Flow long setup.',
                sell: 'Execute bearish Order Flow short setup.',
                wait: 'Hold capital in cash due to mixed signals, weak edge, or macro conflict.',
              },
            },
            setup_quality_rubric: {
              type: 'score',
              instructions: 'Rate institutional setup quality on the 4-tier execution rubric from rejected noise to Grade A+ institutional confluence.',
              criteria: [
                'Tier 0 (Rejected Noise): Conflicting timeframes, poor Order Flow location, or macro contradiction.',
                'Tier 1 (Grade B Caution): Marginal edge; wait for tighter pullback or confirmation.',
                'Tier 2 (Grade A Validated): Strong technical + Order Flow alignment meeting >= 1:3 R:R.',
                'Tier 3 (Grade A+ Institutional): Unanimous technical, Order Flow absorption, and supportive macro catalyst.',
              ],
            },
          },
          api_version: 'v1beta',
        },
        { signal: ac.signal }
      );
      decisionPromise.catch(() => {});

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          ac.abort();
          reject(new Error('Gemini Decisions API deadline exceeded (8000ms)'));
        }, 8000);
      });

      const decisionResp = await Promise.race([decisionPromise, timeoutPromise]);
      const latencyMs = Math.max(1, Date.now() - t0);
      const ans = decisionResp.answers || {};

      const absAns = ans.order_flow_absorption_aligned;
      const dispAns = ans.structure_displacement_valid;
      const macAns = ans.macro_event_risk_clear;
      const dirAns = ans.directional_bias;
      const rubAns = ans.setup_quality_rubric;

      const absProb = absAns?.type === 'noul' ? Number(absAns.noul.toFixed(2)) : fallbackData.criteriaScores.orderFlowAbsorptionProb;
      const dispProb = dispAns?.type === 'noul' ? Number(dispAns.noul.toFixed(2)) : fallbackData.criteriaScores.structureDisplacementProb;
      const macProb = macAns?.type === 'noul' ? Number(macAns.noul.toFixed(2)) : fallbackData.criteriaScores.macroRiskClearProb;
      const rubScore = rubAns?.type === 'score' ? Number(rubAns.score.toFixed(2)) : fallbackData.criteriaScores.qualityRubricScore;

      const dirProbs = dirAns?.type === 'choice' ? dirAns.probabilities : { buy: 0.34, sell: 0.33, wait: 0.33 };
      const buyProb = Number((dirProbs.buy ?? 0).toFixed(2));
      const sellProb = Number((dirProbs.sell ?? 0).toFixed(2));
      const waitProb = Number((dirProbs.wait ?? 0).toFixed(2));

      const normalizedRubricPct = (rubScore / 3.0) * 100;
      const calibratedWinProbabilityPct = Number(
        Math.min(99, Math.max(1, ((absProb * 0.4 + dispProb * 0.3 + macProb * 0.3) * 100) * 0.55 + normalizedRubricPct * 0.45)).toFixed(1)
      );

      const rawChoice = dirAns?.type === 'choice' ? dirAns.choice : 'wait';
      const recommendedAction: 'BUY' | 'SELL' | 'WAIT' =
        calibratedWinProbabilityPct < 60 || rawChoice === 'wait' || params.riskReward < 2.95
          ? 'WAIT'
          : rawChoice === 'buy'
          ? 'BUY'
          : 'SELL';

      const setupGrade: CalibratedSetupAuditResult['setupGrade'] =
        recommendedAction === 'WAIT'
          ? 'REJECTED'
          : rubScore >= 2.4 && calibratedWinProbabilityPct >= 82
          ? 'A+'
          : rubScore >= 1.65 && calibratedWinProbabilityPct >= 70
          ? 'A'
          : 'B';

      const inputTokens = decisionResp.usage?.total_input_tokens ?? 0;
      const totalTokens = decisionResp.usage?.total_tokens ?? inputTokens;

      this.recordUsage({
        interactionId: `dec-${Date.now()}`,
        module: 'SETUP_DECISION_AUDIT',
        symbol: params.symbol,
        model: 'gemini-decision-1',
        latencyMs,
        inputTokens,
        outputTokens: 0,
        totalTokens,
        status: 'SUCCESS',
        timestamp: new Date().toISOString(),
      });

      return {
        geminiPowered: true,
        model: 'gemini-decision-1',
        latencyMs,
        usage: { inputTokens, outputTokens: 0, totalTokens },
        data: {
          decisionModel: 'gemini-decision-1',
          recommendedAction,
          setupGrade,
          calibratedWinProbabilityPct,
          directionalProbabilities: { buy: buyProb, sell: sellProb, wait: waitProb },
          criteriaScores: {
            orderFlowAbsorptionProb: absProb,
            structureDisplacementProb: dispProb,
            macroRiskClearProb: macProb,
            qualityRubricScore: rubScore,
            qualityRubricMax: 3,
          },
          gatingReason:
            recommendedAction === 'WAIT'
              ? `Suppressed by calibrated <60% gate (Score=${rubScore}/3, P(win)=${calibratedWinProbabilityPct}%, Choice=${rawChoice.toUpperCase()}).`
              : `Validated by gemini-decision-1 (${setupGrade}, P(win)=${calibratedWinProbabilityPct}%, Choice=${recommendedAction}, 0 output tokens).`,
        },
      };
    } catch (err: any) {
      const latencyMs = Math.max(1, Date.now() - t0);
      const errMsg = err?.message || 'Gemini Decisions API unavailable';
      this.recordUsage({
        interactionId: `dec-err-${Date.now()}`,
        module: 'SETUP_DECISION_AUDIT',
        symbol: params.symbol,
        model: 'gemini-decision-1',
        latencyMs,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        status: 'FALLBACK_ERROR',
        error: errMsg,
        timestamp: new Date().toISOString(),
      });
      return {
        geminiPowered: false,
        model: 'gemini-decision-1',
        latencyMs,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        data: fallbackData,
        error: errMsg,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Real-time Streaming Interactions API with Thinking Summaries & Optional Google Search Grounding.
   */
  public async *streamResearchThoughtTrace(params: {
    symbol: string;
    timeframe: string;
    livePrice: number;
    question: string;
    orderFlowEntry: number;
    stopLoss: number;
    singleTarget: number;
    riskReward: number;
    orderFlowBasis: string;
    rsi14?: number;
    ema20?: number;
    atr14?: number;
    useSearchGrounding?: boolean;
  }): AsyncGenerator<GeminiStreamChunk> {
    const t0 = Date.now();
    const resolved = this.getClient();
    const model = this.getModelName();

    if (!resolved) {
      yield {
        type: 'thought',
        delta: `Evaluating canonical Order Flow structure for ${params.symbol} @ ${params.livePrice} (server GEMINI_API_KEY not configured; emitting deterministic Order Flow summary).`,
        model,
        geminiPowered: false,
      };
      yield {
        type: 'text',
        delta: `${params.symbol} (${params.timeframe}) live spot: ${params.livePrice}. ${params.orderFlowBasis}. Exact Order Flow Entry: ${params.orderFlowEntry} | Structural SL: ${params.stopLoss} | Single Target: ${params.singleTarget} (R:R ${params.riskReward}:1). Set GEMINI_API_KEY in server env for live streamed LLM reasoning.`,
        model,
        geminiPowered: false,
      };
      yield {
        type: 'complete',
        model,
        geminiPowered: false,
        latencyMs: Math.max(1, Date.now() - t0),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        error: 'GEMINI_API_KEY not configured in server environment',
      };
      return;
    }

    try {
      const stream = await resolved.client.interactions.create({
        model,
        system_instruction:
          'You are QRI Trader Institutional AI Analyst. Cite ONLY the provided live spot, Order Flow exact single-price entry, hard Stop Loss, and single target. Never output entry ranges or TP2 targets.',
        input: `Asset=${params.symbol} (${params.timeframe}) LiveSpot=${params.livePrice}, RSI14=${params.rsi14 ?? 50}, EMA20=${params.ema20 ?? params.livePrice}, ATR14=${params.atr14 ?? 0}. ${params.orderFlowBasis}. OrderFlowEntry=${params.orderFlowEntry}, StructuralSL=${params.stopLoss}, SingleTarget=${params.singleTarget} (${params.riskReward}:1 R:R). User Question: ${params.question}`,
        tools: params.useSearchGrounding ? [{ type: 'google_search' }] : undefined,
        generation_config: {
          thinking_level: 'low',
          max_output_tokens: 700,
        },
        stream: true,
      });

      let interactionId: string | undefined;
      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;

      for await (const event of stream) {
        if (event.event_type === 'step.delta') {
          if (event.delta.type === 'thought_summary') {
            const thoughtText =
              event.delta.content && 'text' in event.delta.content ? String(event.delta.content.text || '') : '';
            if (thoughtText) {
              yield { type: 'thought', delta: thoughtText, model, geminiPowered: true };
            }
          } else if (event.delta.type === 'text' && event.delta.text) {
            yield { type: 'text', delta: event.delta.text, model, geminiPowered: true };
          }
        } else if (event.event_type === 'interaction.completed') {
          interactionId = event.interaction?.id;
          inputTokens = event.interaction?.usage?.total_input_tokens ?? 0;
          outputTokens = event.interaction?.usage?.total_output_tokens ?? 0;
          totalTokens = event.interaction?.usage?.total_tokens ?? inputTokens + outputTokens;
        }
      }

      const latencyMs = Math.max(1, Date.now() - t0);
      this.recordUsage({
        interactionId: interactionId || `stream-${Date.now()}`,
        module: 'RESEARCH_STREAM_SSE',
        symbol: params.symbol,
        model,
        latencyMs,
        inputTokens,
        outputTokens,
        totalTokens,
        status: 'SUCCESS',
        timestamp: new Date().toISOString(),
      });

      yield {
        type: 'complete',
        model,
        geminiPowered: true,
        interactionId,
        latencyMs,
        usage: { inputTokens, outputTokens, totalTokens },
      };
    } catch (err: any) {
      const latencyMs = Math.max(1, Date.now() - t0);
      const errMsg = err?.message || 'Gemini stream interrupted';
      this.recordUsage({
        interactionId: `stream-err-${Date.now()}`,
        module: 'RESEARCH_STREAM_SSE',
        symbol: params.symbol,
        model,
        latencyMs,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        status: 'FALLBACK_ERROR',
        error: errMsg,
        timestamp: new Date().toISOString(),
      });
      yield {
        type: 'error',
        model,
        geminiPowered: false,
        latencyMs,
        error: errMsg,
      };
    }
  }
}

export const geminiBackendClient = GeminiBackendClient.getInstance();
