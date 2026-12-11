import { BaseAgent } from './BaseAgent';
import { Candle, CurrencyPair, MarketSegment, MultiTimeframeAnalysis, SignalDirection, TechnicalAnalysis, TechnicalIndicators, TimeFrame } from '../types';
import { computeTechnicalIndicators, detectCandlePattern, detectSmartMoneyConcepts } from '../indicators';
import { knowledgeEngine } from '../knowledge/KnowledgeEngine';
import { getMarketSegmentForSymbol } from '../marketData';
import { unifiedMtfValidationEngine } from '../unifiedMtfValidationEngine';

export class TechnicalAnalystAgent extends BaseAgent {
  constructor() {
    super(
      'technical_analyst',
      'Marcus Vance (Senior Technical Analyst)',
      'You are a senior algorithmic and technical analyst specialized in candlestick price action, multi-timeframe moving average alignments, momentum oscillators (RSI, MACD), Smart Money Concepts (FVG, Order Blocks), and institutional knowledge bases for Forex and Indian markets.'
    );
  }

  public analyze(pair: CurrencyPair, timeframe: TimeFrame, candles: Candle[]): TechnicalAnalysis {
    const indicators: TechnicalIndicators = computeTechnicalIndicators(candles);
    const pattern = detectCandlePattern(candles);
    const smc = detectSmartMoneyConcepts(candles);
    const currentPrice = candles[candles.length - 1].close;
    const segment: MarketSegment = getMarketSegmentForSymbol(pair);

    let score = 0;

    // 1. Moving Average Alignment (EMA 20, 50, 200)
    let maTrend = 'Neutral / Flat';
    if (currentPrice > indicators.ema20 && indicators.ema20 > indicators.ema50) {
      score += 25;
      maTrend = 'Bullish Stack (Price > EMA20 > EMA50)';
    } else if (currentPrice < indicators.ema20 && indicators.ema20 < indicators.ema50) {
      score -= 25;
      maTrend = 'Bearish Stack (Price < EMA20 < EMA50)';
    }

    if (currentPrice > indicators.ema200) {
      score += 15;
    } else {
      score -= 15;
    }

    // 2. Institutional Momentum & SMC Liquidity Sweep Gate (purged blind oversold/overbought counter-trend traps)
    let rsiStatus = 'Neutral Momentum (45-55)';
    if (indicators.rsi > 70) {
      if (smc.liquiditySweep.detected && smc.liquiditySweep.type === 'BUY_SIDE_SWEPT') {
        score -= 18;
        rsiStatus = `Overbought (${indicators.rsi.toFixed(1)}) + Buy-Side Liquidity Sweep Confirmed`;
      } else {
        score += 12;
        rsiStatus = `Bullish Expansion (${indicators.rsi.toFixed(1)}) — Trend Momentum Active`;
      }
    } else if (indicators.rsi < 30) {
      if (smc.liquiditySweep.detected && smc.liquiditySweep.type === 'SELL_SIDE_SWEPT') {
        score += 18;
        rsiStatus = `Oversold (${indicators.rsi.toFixed(1)}) + Sell-Side Liquidity Sweep Confirmed`;
      } else {
        score -= 12;
        rsiStatus = `Bearish Expansion (${indicators.rsi.toFixed(1)}) — Trend Momentum Active`;
      }
    } else if (indicators.rsi >= 55) {
      score += 20;
      rsiStatus = `Bullish Momentum (${indicators.rsi.toFixed(1)}) - Trend continuation`;
    } else if (indicators.rsi <= 45) {
      score -= 20;
      rsiStatus = `Bearish Momentum (${indicators.rsi.toFixed(1)}) - Bearish pressure`;
    }

    // 3. MACD Assessment
    let macdStatus = 'Neutral Flatline';
    if (indicators.macd.histogram > 0 && indicators.macd.macdLine > indicators.macd.signalLine) {
      score += 20;
      macdStatus = 'Bullish Crossover with expanding histogram';
    } else if (indicators.macd.histogram < 0 && indicators.macd.macdLine < indicators.macd.signalLine) {
      score -= 20;
      macdStatus = 'Bearish Crossover with expanding histogram';
    }

    // 4. Smart Money Concepts (SMC) & Liquidity Sweeps
    const hasBullSmc =
      smc.marketStructure === 'BOS_BULLISH' ||
      smc.liquiditySweep.type === 'SELL_SIDE_SWEPT' ||
      smc.fairValueGaps.some((f) => f.type === 'BULLISH_FVG' && !f.mitigated) ||
      smc.orderBlocks.some((ob) => ob.type === 'BULLISH_OB');
    const hasBearSmc =
      smc.marketStructure === 'BOS_BEARISH' ||
      smc.liquiditySweep.type === 'BUY_SIDE_SWEPT' ||
      smc.fairValueGaps.some((f) => f.type === 'BEARISH_FVG' && !f.mitigated) ||
      smc.orderBlocks.some((ob) => ob.type === 'BEARISH_OB');

    if (smc.liquiditySweep.detected) {
      if (smc.liquiditySweep.type === 'SELL_SIDE_SWEPT') {
        score += 22;
      } else if (smc.liquiditySweep.type === 'BUY_SIDE_SWEPT') {
        score -= 22;
      }
    }

    if (smc.marketStructure === 'BOS_BULLISH') score += 18;
    else if (smc.marketStructure === 'BOS_BEARISH') score -= 18;

    // 5. Bollinger Bands Volatility (never counter-fade an active SMC breakout trend)
    let volatilityState = 'Normal Volatility';
    if (indicators.bollingerBands.bandwidth < 0.8) {
      volatilityState = 'Bollinger Squeeze (Awaiting SMC Sweep Breakout)';
    } else if (currentPrice >= indicators.bollingerBands.upper) {
      if (smc.liquiditySweep.type === 'BUY_SIDE_SWEPT') score -= 10;
      volatilityState = 'Upper Band Expansion';
    } else if (currentPrice <= indicators.bollingerBands.lower) {
      if (smc.liquiditySweep.type === 'SELL_SIDE_SWEPT') score += 10;
      volatilityState = 'Lower Band Expansion';
    }

    // 6. Candlestick Pattern
    if (pattern.includes('Bullish')) score += 15;
    else if (pattern.includes('Bearish')) score -= 15;

    score = Math.max(-100, Math.min(100, score));

    // Deterministic False-Breakout Suppression Gate:
    // Require strong net conviction (>=30) AND verified SMC confluence (BOS/Sweep/OB/FVG)
    let bias: SignalDirection = 'NEUTRAL';
    if (score >= 48 && hasBullSmc) bias = 'STRONG_BUY';
    else if (score >= 30 && hasBullSmc) bias = 'BUY';
    else if (score <= -48 && hasBearSmc) bias = 'STRONG_SELL';
    else if (score <= -30 && hasBearSmc) bias = 'SELL';

    let trend: TechnicalAnalysis['trend'] = 'SIDEWAYS';
    if (score >= 40) trend = 'STRONG_UPTREND';
    else if (score >= 10) trend = 'UPTREND';
    else if (score <= -40) trend = 'STRONG_DOWNTREND';
    else if (score <= -10) trend = 'DOWNTREND';

    // 7. Match against the 1,050+ Technical Knowledge Base Rules across 8 Orthogonal Families!
    const knowledgeMatch = knowledgeEngine.matchTechnicalKnowledge(
      pair,
      segment,
      indicators,
      bias,
      pattern,
      smc.marketStructure
    );

    // Unified Multi-Timeframe Validation Gatekeeper (1m..1d)
    const mtfGate = unifiedMtfValidationEngine.evaluateAndGate(pair, timeframe, candles);
    const frameMap = new Map(mtfGate.perTimeframe.map((r) => [r.timeframe, r.bias]));
    const mapBiasToDir = (b?: 'BULLISH' | 'BEARISH' | 'NEUTRAL'): SignalDirection =>
      b === 'BULLISH' ? 'BUY' : b === 'BEARISH' ? 'SELL' : 'NEUTRAL';

    // Suppress conflicting single-frame alerts when contrasting 1h vs 1m or multi-frame divergence occurs
    if (mtfGate.conflictDetected) {
      bias = 'NEUTRAL';
    } else if (mtfGate.unifiedDirection === 'BUY' && bias.includes('SELL')) {
      bias = 'BUY';
    } else if (mtfGate.unifiedDirection === 'SELL' && bias.includes('BUY')) {
      bias = 'SELL';
    }

    const multiTimeframe: MultiTimeframeAnalysis = {
      tf15m: mapBiasToDir(frameMap.get('15m')),
      tf1h: mapBiasToDir(frameMap.get('1h')),
      tf4h: mapBiasToDir(frameMap.get('4h')),
      tf1d: mapBiasToDir(frameMap.get('1d')),
      confluenceScore: mtfGate.agreementRatio,
      alignment:
        mtfGate.status === 'UNIFIED_BUY'
          ? 'PERFECT_BULLISH'
          : mtfGate.status === 'UNIFIED_SELL'
          ? 'PERFECT_BEARISH'
          : 'MIXED_CHOP',
    };

    const isJpy = pair.includes('JPY');
    const isIndian = pair === 'NIFTY 50' || pair === 'BANK NIFTY' || 
                     pair === 'RELIANCE' || pair === 'TCS' || 
                     pair === 'HDFC BANK' || pair === 'INFY';
    const isGold = pair === 'XAU/USD';
    const isSilver = pair === 'XAG/USD';
    const isPlatinum = pair === 'XPT/USD';
    const isCopper = pair === 'COPPER';
    const isOil = pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE';
    const isRupee = pair.includes('/INR');

    let decimals = 5;
    if (isIndian || isGold || isPlatinum || isOil) decimals = 2;
    else if (isSilver || isJpy || isRupee) decimals = 3;
    else if (isCopper) decimals = 4;

    const atr = Math.max(indicators.atr || currentPrice * 0.002, currentPrice * 0.0012);
    const recentLow = Math.min(...candles.slice(-14).map((c) => c.low));
    const recentHigh = Math.max(...candles.slice(-14).map((c) => c.high));
    const sweepPad = atr * 0.45;
    const rawBuySl = Math.min(recentLow - sweepPad, currentPrice - 1.85 * atr);
    const rawSellSl = Math.max(recentHigh + sweepPad, currentPrice + 1.85 * atr);
    const suggestedEntry = currentPrice;
    const slDist = bias.includes('BUY')
      ? Math.max(1.85 * atr, currentPrice - rawBuySl)
      : Math.max(1.85 * atr, rawSellSl - currentPrice);
    const suggestedStopLoss = bias.includes('BUY')
      ? Number((currentPrice - slDist).toFixed(decimals))
      : Number((currentPrice + slDist).toFixed(decimals));
    const suggestedTakeProfit = bias.includes('BUY')
      ? Number((currentPrice + slDist * 3.1).toFixed(decimals))
      : Number((currentPrice - slDist * 3.1).toFixed(decimals));

    const patternAlignedWithBias =
      (bias.includes('BUY') && pattern.includes('Bullish')) ||
      (bias.includes('SELL') && pattern.includes('Bearish')) ||
      pattern === 'Standard Consolidation' ||
      pattern === 'Indecision Doji';
    const calibratedPatternLabel = patternAlignedWithBias
      ? pattern
      : `${pattern} (counter-trend noise inside ${bias.replace('_', ' ')})`;

    const thesis = `Technical matrix validates ${bias.replace('_', ' ')} posture with algorithmic score ${score > 0 ? '+' : ''}${score}/100. Matched ${knowledgeMatch.matchedCount} institutional rules from 500+ Technical Knowledge Base. SMC Structure: ${smc.marketStructure} with ${smc.liquiditySweep.detected ? `${smc.liquiditySweep.type} sweep confirmed` : 'clean flow'}. Primary support: ${indicators.supportLevels[0]}, Resistance: ${indicators.resistanceLevels[0]}. Candle structure: ${calibratedPatternLabel}. Top rule: "${knowledgeMatch.topRules[0]?.ruleName || 'Standard Momentum'}".`;

    return {
      role: 'technical_analyst',
      agentName: this.name,
      bias,
      confidenceScore: Math.min(98, Math.max(knowledgeMatch.highConfidenceScore, Math.abs(score) + 25)),
      keySupport: indicators.supportLevels[0],
      keyResistance: indicators.resistanceLevels[0],
      trend,
      candlestickPattern: calibratedPatternLabel,
      indicatorSummary: {
        rsiStatus,
        maTrend,
        macdStatus,
        volatilityState,
      },
      smartMoneyConcepts: {
        structure: smc.marketStructure,
        orderBlock: smc.orderBlocks.length > 0 ? `${smc.orderBlocks[0].type} @ ${smc.orderBlocks[0].low.toFixed(5)}` : 'None active',
        fvgStatus: smc.fairValueGaps.length > 0 ? `${smc.fairValueGaps[0].type} (${smc.fairValueGaps[0].bottom.toFixed(5)} - ${smc.fairValueGaps[0].top.toFixed(5)})` : 'No unmitigated gaps',
        liquiditySweep: smc.liquiditySweep.detected ? `${smc.liquiditySweep.type} @ ${smc.liquiditySweep.level?.toFixed(5)}` : 'Normal range rotation',
      },
      multiTimeframe,
      matchedRulesCount: knowledgeMatch.matchedCount,
      topMatchedRules: knowledgeMatch.topRules,
      thesis,
      suggestedEntry,
      suggestedStopLoss,
      suggestedTakeProfit,
      timestamp: new Date().toISOString(),
    };
  }
}
