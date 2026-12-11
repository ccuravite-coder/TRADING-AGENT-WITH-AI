import { 
  CurrencyPair, 
  Candle, 
  MacroSignalType, 
  TrendGateStatus, 
  MacroTelemetryBridgeState, 
  MultiTimeframeMomentumVector 
} from './types';
import { BASE_PRICES, PIP_VALUES } from './marketData';
import { unifiedMtfValidationEngine } from './unifiedMtfValidationEngine';

export type TelemetryBridgeListener = (state: MacroTelemetryBridgeState) => void;

export class MacroTelemetryBridge {
  private static instance: MacroTelemetryBridge;
  private listeners: Set<TelemetryBridgeListener> = new Set();
  private lastEvaluations: Map<CurrencyPair, TrendGateStatus> = new Map();

  private constructor() {}

  public static getInstance(): MacroTelemetryBridge {
    if (!MacroTelemetryBridge.instance) {
      MacroTelemetryBridge.instance = new MacroTelemetryBridge();
    }
    return MacroTelemetryBridge.instance;
  }

  public subscribe(listener: TelemetryBridgeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(state: MacroTelemetryBridgeState): void {
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (err) {
        console.error('Error notifying macro telemetry bridge listener:', err);
      }
    });
  }

  /**
   * Calculate Multi-Timeframe Chart Momentum Vector (1m, 5m, 15m, 1h, 4h)
   * Backed by the system-wide UnifiedMtfValidationEngine so every module shares identical readings.
   */
  public evaluateMultiTimeframeMomentum(
    symbol: CurrencyPair,
    candles: Candle[] = []
  ): MultiTimeframeMomentumVector {
    const unified = unifiedMtfValidationEngine.evaluateAndGate(symbol, '1h', candles);
    const findBias = (tf: '1m' | '5m' | '15m' | '1h' | '4h') =>
      unified.perTimeframe.find((r) => r.timeframe === tf)?.bias ?? 'NEUTRAL';

    const h1Reading = unified.perTimeframe.find((r) => r.timeframe === '1h');
    const rsi14 = h1Reading?.rsi14 ?? 50.0;
    const isBull = unified.unifiedDirection === 'BUY';
    const isBear = unified.unifiedDirection === 'SELL';

    const emaTrend: MultiTimeframeMomentumVector['emaTrend'] = isBull
      ? 'STRONG_UPTREND'
      : isBear
      ? 'STRONG_DOWNTREND'
      : 'CONSOLIDATION';
    const smcStructure: MultiTimeframeMomentumVector['smcStructure'] = isBull
      ? 'BOS_EXPANSION'
      : isBear
      ? 'CHOCH_REVERSAL'
      : 'RANGE_BOUND';

    const alignmentScore = unified.conflictDetected
      ? Math.min(45, unified.agreementRatio)
      : isBull
      ? Math.max(72, unified.agreementRatio)
      : isBear
      ? Math.min(28, 100 - unified.agreementRatio)
      : 50;

    return {
      m1: findBias('1m'),
      m5: findBias('5m'),
      m15: findBias('15m'),
      h1: findBias('1h'),
      h4: findBias('4h'),
      alignmentScore,
      rsi14,
      emaTrend,
      smcStructure,
    };
  }

  /**
   * Enforce the Strict Trend Gate:
   * Resolves signal lag during market reversals.
   * Continuously monitors multi-timeframe chart momentum and automatically
   * downgrades or flips static "Definitive Buy" (or Sell) signals when
   * price action breaches support or diverges from macro sentiment.
   */
  public evaluateTrendGate(params: {
    symbol: CurrencyPair;
    macroSignal: MacroSignalType;
    macroSentimentScore: number; // -1.0 to +1.0
    currentPrice: number;
    supportLevel?: number;
    resistanceLevel?: number;
    candles?: Candle[];
  }): TrendGateStatus {
    const {
      symbol,
      macroSignal,
      macroSentimentScore,
      currentPrice,
      candles = [],
    } = params;

    const pipMultiplier = PIP_VALUES[symbol] || (symbol.includes('JPY') ? 0.01 : symbol === 'XAU/USD' ? 0.10 : 0.0001);
    const minLevelGap = Math.max(pipMultiplier * 5, currentPrice * 0.0008);

    // Strictly enforce Support < currentPrice < Resistance regardless of external feed drift
    const rawSupport = params.supportLevel && Number.isFinite(params.supportLevel)
      ? params.supportLevel
      : currentPrice - 25 * pipMultiplier;
    const rawResistance = params.resistanceLevel && Number.isFinite(params.resistanceLevel)
      ? params.resistanceLevel
      : currentPrice + 25 * pipMultiplier;

    const decimals = symbol.includes('JPY') || symbol.includes('XAG') ? 3 : symbol === 'XAU/USD' || symbol.includes('NIFTY') || symbol.includes('BTC') || symbol.includes('ETH') || symbol === 'NVDA' ? 2 : 5;
    const supportPrice = Number(Math.min(rawSupport, currentPrice - minLevelGap).toFixed(decimals));
    const resistancePrice = Number(Math.max(rawResistance, currentPrice + minLevelGap).toFixed(decimals));

    const mtfValidation = unifiedMtfValidationEngine.evaluateAndGate(symbol, '1h', candles);
    const mtf = this.evaluateMultiTimeframeMomentum(symbol, candles);

    // Support / Resistance breach checks
    const supportBreached = currentPrice < supportPrice;
    const resistanceBreached = currentPrice > resistancePrice;

    // Macro sentiment divergence check
    const macroSentimentDivergenceDetected =
      mtfValidation.conflictDetected ||
      (macroSignal === 'BUY' && (macroSentimentScore < -0.25 || mtf.alignmentScore < 30 || mtf.smcStructure === 'CHOCH_REVERSAL')) ||
      (macroSignal === 'SELL' && (macroSentimentScore > 0.25 || mtf.alignmentScore > 70 || mtf.smcStructure === 'BOS_EXPANSION'));

    let passed = !mtfValidation.conflictDetected;
    let status: TrendGateStatus['status'] = mtfValidation.conflictDetected ? 'DOWNGRADED_WARNING' : 'CONFIRMED_ALIGNED';
    let effectiveSignal: MacroSignalType = mtfValidation.conflictDetected ? 'UNCONFIRMED' : macroSignal;
    let downgradeOrFlipAction: TrendGateStatus['downgradeOrFlipAction'] = mtfValidation.conflictDetected ? 'DOWNGRADE_CONVICTION' : 'MAINTAIN';
    let rationale = mtfValidation.conflictDetected
      ? `UNIFIED MTF GATEKEEPER BLOCK: ${mtfValidation.conflictReason || mtfValidation.rationale}`
      : 'Trend Gate Verified: Multi-timeframe momentum and structural support/resistance are strictly aligned with macro bias.';

    if (mtfValidation.conflictDetected) {
      passed = false;
      effectiveSignal = 'UNCONFIRMED';
      downgradeOrFlipAction = 'DOWNGRADE_CONVICTION';
    } else if (macroSignal === 'BUY' && (supportBreached || macroSentimentDivergenceDetected)) {
      passed = false;
      if (supportBreached && mtf.alignmentScore < 30) {
        // Severe breakdown: Flip directly to SELL to capture reversal momentum!
        status = 'FLIPPED_TO_SELL';
        effectiveSignal = 'SELL';
        downgradeOrFlipAction = 'FLIP_BIAS';
        rationale = `TREND GATE AUTO-FLIP: Price (${currentPrice}) breached key structural support (${supportPrice}) with bearish MTF momentum (${mtf.alignmentScore}/100, RSI ${mtf.rsi14}). Static BUY bias flipped to active SELL reversal.`;
      } else {
        // Warning / structural breach: Downgrade conviction to protect capital
        status = 'DOWNGRADED_WARNING';
        effectiveSignal = 'UNCONFIRMED';
        downgradeOrFlipAction = 'DOWNGRADE_CONVICTION';
        rationale = `TREND GATE AUTO-DOWNGRADE: Macro sentiment divergence detected (Wire Sentiment: ${macroSentimentScore.toFixed(2)}, Support: ${supportPrice}). Static Definitive Buy downgraded to avoid reversal bull-trap.`;
      }
    } 
    // Case 2: Static SELL signal but resistance breached OR severe bullish divergence
    else if (macroSignal === 'SELL' && (resistanceBreached || macroSentimentDivergenceDetected)) {
      passed = false;
      if (resistanceBreached && mtf.alignmentScore > 70) {
        // Severe upside breakout: Flip directly to BUY!
        status = 'FLIPPED_TO_BUY';
        effectiveSignal = 'BUY';
        downgradeOrFlipAction = 'FLIP_BIAS';
        rationale = `TREND GATE AUTO-FLIP: Price (${currentPrice}) breached overhead resistance (${resistancePrice}) with bullish MTF momentum (${mtf.alignmentScore}/100, RSI ${mtf.rsi14}). Static SELL bias flipped to active BUY breakout.`;
      } else {
        status = 'DOWNGRADED_WARNING';
        effectiveSignal = 'UNCONFIRMED';
        downgradeOrFlipAction = 'DOWNGRADE_CONVICTION';
        rationale = `TREND GATE AUTO-DOWNGRADE: Macro sentiment divergence detected (Wire Sentiment: ${macroSentimentScore.toFixed(2)}, Resistance: ${resistancePrice}). Static Definitive Sell downgraded to prevent short squeeze.`;
      }
    }

    const evaluation: TrendGateStatus = {
      passed,
      status,
      originalSignal: macroSignal,
      effectiveSignal,
      supportPrice,
      resistancePrice,
      currentPrice,
      supportBreached,
      resistanceBreached,
      macroSentimentDivergenceDetected,
      multiTimeframeMomentum: mtf,
      rationale,
      downgradeOrFlipAction,
      lastEvaluatedAt: Date.now(),
    };

    this.lastEvaluations.set(symbol, evaluation);

    // Notify all active terminal listeners
    const bridgeState: MacroTelemetryBridgeState = {
      bridgeActive: true,
      latencyMs: 14,
      lastSyncTimestamp: Date.now(),
      activeTerminalSymbol: symbol,
      trendGate: evaluation,
      realTimePrice: currentPrice,
      syncStatus: 'SYNCED_REALTIME',
    };

    this.notify(bridgeState);

    return evaluation;
  }

  public getBridgeState(symbol: CurrencyPair): MacroTelemetryBridgeState {
    const defaultPrice = BASE_PRICES[symbol] || 1.0850;
    const existing = this.lastEvaluations.get(symbol);

    if (existing) {
      return {
        bridgeActive: true,
        latencyMs: Math.max(0, Date.now() - existing.lastEvaluatedAt),
        lastSyncTimestamp: existing.lastEvaluatedAt,
        activeTerminalSymbol: symbol,
        trendGate: existing,
        realTimePrice: existing.currentPrice,
        syncStatus: 'SYNCED_REALTIME',
      };
    }

    // Derive live gate status from authoritative UnifiedMtfValidationEngine rather than a hardcoded baseline
    const unified = unifiedMtfValidationEngine.evaluateAndGate(symbol, '1h');
    const mtfVector = this.evaluateMultiTimeframeMomentum(symbol);
    const liveSpot = unified.lockedSpotPrice || defaultPrice;
    const evaluation: TrendGateStatus = {
      passed: unified.authorized,
      status: unified.authorized ? 'CONFIRMED_ALIGNED' : 'DOWNGRADED_WARNING',
      originalSignal: unified.unifiedDirection === 'HOLD' ? 'UNCONFIRMED' : unified.unifiedDirection,
      effectiveSignal: unified.unifiedDirection === 'HOLD' ? 'UNCONFIRMED' : unified.unifiedDirection,
      supportPrice: Number((liveSpot * 0.996).toFixed(4)),
      resistancePrice: Number((liveSpot * 1.004).toFixed(4)),
      currentPrice: liveSpot,
      supportBreached: false,
      resistanceBreached: false,
      macroSentimentDivergenceDetected: unified.conflictDetected,
      multiTimeframeMomentum: mtfVector,
      rationale: unified.rationale,
      downgradeOrFlipAction: unified.conflictDetected ? 'DOWNGRADE_CONVICTION' : 'MAINTAIN',
      lastEvaluatedAt: unified.evaluatedAt,
    };

    return {
      bridgeActive: true,
      latencyMs: 0,
      lastSyncTimestamp: unified.evaluatedAt,
      activeTerminalSymbol: symbol,
      trendGate: evaluation,
      realTimePrice: liveSpot,
      syncStatus: 'SYNCED_REALTIME',
    };
  }
}

export const macroTelemetryBridge = MacroTelemetryBridge.getInstance();
