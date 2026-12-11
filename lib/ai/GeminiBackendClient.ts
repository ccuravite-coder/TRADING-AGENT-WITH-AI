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

  private constructor() {}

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

  private getClient(): { client: GoogleGenAI; model: string; key: string } | null {
    const key = this.getApiKey();
    if (!key) return null;
    if (!this.client || this.cachedKey !== key) {
      this.client = new GoogleGenAI({ apiKey: key });
      this.cachedKey = key;
    }
    return {
      client: this.client,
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
    const primaryBudget = Math.min(timeoutMs, 7500);
    try {
      let interaction;
      try {
        interaction = await invokeOnce(activeModel, primaryBudget);
      } catch {
        // Brief backoff avoids double-burning Free-Tier RPM/503 bursts before single-shot generateContent recovery
        await new Promise((r) => setTimeout(r, 350));
        interaction = await invokeGenerateContent(activeModel, 8500);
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
}

export const geminiBackendClient = GeminiBackendClient.getInstance();
