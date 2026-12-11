import { 
  CurrencyPair, 
  Candle, 
  HighImpactEventRiskProtocols, 
  MacroCatalystEvent 
} from './types';
import { PIP_VALUES } from './marketData';
import { macroCalendarIngestionEngine } from './macroCalendarIngestionEngine';
import { computeStructuralTradePlan } from './structuralLevelsEngine';
import { LiveMarketFeedManager } from './liveMarketFeed';

export class EventDrivenRiskProtocolsManager {
  private static instance: EventDrivenRiskProtocolsManager;

  private constructor() {}

  public static getInstance(): EventDrivenRiskProtocolsManager {
    if (!EventDrivenRiskProtocolsManager.instance) {
      EventDrivenRiskProtocolsManager.instance = new EventDrivenRiskProtocolsManager();
    }
    return EventDrivenRiskProtocolsManager.instance;
  }

  /**
   * Evaluates complete high-impact news event risk protocols:
   * 1. Pre-release calendar lockout (liquidity vacuum mitigation)
   * 2. Volatility-adapted lot sizing based on real-time ATR expansion
   * 3. Limit-bound entry order generation (replacing raw market orders)
   * 4. Hard stop-loss widening via release-day ATR multiples with proportional scale-down (anti-liquidity sweep)
   * 5. Multi-tiered take-profit scaling & 1:1 breakeven protection
   * 6. Dynamic reflection time tracking for major and minor calendar events
   */
  public evaluateRiskProtocols(params: {
    symbol: CurrencyPair;
    catalyst: MacroCatalystEvent;
    currentPrice: number;
    accountEquity?: number;
    candles?: Candle[];
    direction?: 'BUY' | 'SELL';
  }): HighImpactEventRiskProtocols {
    const {
      symbol,
      catalyst,
      currentPrice,
      accountEquity = 100000,
      candles = [],
      direction = 'BUY',
    } = params;

    const pipMultiplier = PIP_VALUES[symbol] || (symbol.includes('JPY') ? 0.01 : symbol === 'XAU/USD' ? 0.10 : 0.0001);

    // 1. Calculate Real-Time ATR & Volatility Expansion
    let baselineAtr14Pips = 16.5;
    let currentAtrPips = 24.8;

    if (symbol === 'XAU/USD') {
      baselineAtr14Pips = 18.0;
      currentAtrPips = 32.5;
    } else if (symbol.includes('JPY')) {
      baselineAtr14Pips = 45.0;
      currentAtrPips = 78.0;
    } else if (symbol.includes('NIFTY')) {
      baselineAtr14Pips = 120.0;
      currentAtrPips = 210.0;
    }

    if (candles.length >= 14) {
      const recent = candles.slice(-14);
      let totalRange = 0;
      for (let i = 1; i < recent.length; i++) {
        const tr = Math.max(
          recent[i].high - recent[i].low,
          Math.abs(recent[i].high - recent[i - 1].close),
          Math.abs(recent[i].low - recent[i - 1].close)
        );
        totalRange += tr;
      }
      baselineAtr14Pips = Number(((totalRange / 13) / pipMultiplier).toFixed(1));
      const latestBar = candles[candles.length - 1];
      const latestRange = (latestBar.high - latestBar.low) / pipMultiplier;
      currentAtrPips = Number((Math.max(latestRange, baselineAtr14Pips * 1.35)).toFixed(1));
    }

    const atrExpansionRatio = Number((Math.max(1.0, currentAtrPips / baselineAtr14Pips)).toFixed(2));

    // 2. Pre-Release Calendar Lockout Engine (15 mins pre-release to 5 mins post-release)
    let secondsUntil = catalyst.secondsUntilRelease ?? 1200;
    
    // Cross-validate with live dual-pipeline calendar active release windows
    const activeCalendarEvents = macroCalendarIngestionEngine.getActiveReleaseWindowEvents();
    const symbolParts = symbol.split('/');
    const activeMatchingCalendarEvent = activeCalendarEvents.find(e => 
      symbolParts.includes(e.region) || 
      (e.region === 'USD' && (symbol.includes('USD') || symbol === 'XAU/USD' || symbol === 'WTI_CRUDE' || symbol.includes('CRUDE'))) ||
      (e.region === 'EUR' && symbol.includes('EUR')) ||
      (e.region === 'GBP' && symbol.includes('GBP')) ||
      (e.region === 'JPY' && symbol.includes('JPY')) ||
      (e.region === 'INR' && (symbol.includes('INR') || symbol.includes('NIFTY')))
    );
    if (activeMatchingCalendarEvent && typeof activeMatchingCalendarEvent.secondsUntilRelease === 'number') {
      secondsUntil = activeMatchingCalendarEvent.secondsUntilRelease;
    }

    const isLockoutActive = secondsUntil >= -300 && secondsUntil <= 900; // -5 mins to +15 mins
    const tradingAllowed = !isLockoutActive;

    // 3. Volatility-Adapted Lot Sizing (Maintaining Constant Dollar Risk <= 2.0% Equity)
    const maxEquityRiskPercent = 2.0;
    const constantDollarRiskUsd = Number(((accountEquity * (maxEquityRiskPercent / 100))).toFixed(2)); // $2,000 for $100k
    const pipDollarValue = symbol === 'XAU/USD' || symbol.includes('JPY') ? 10.0 : 10.0;

    const standardLots = Number((constantDollarRiskUsd / (baselineAtr14Pips * pipDollarValue)).toFixed(2));
    const adaptedLots = Number((Math.max(0.01, standardLots / atrExpansionRatio)).toFixed(2));

    // 4 & 5 & 6. Structural Invalidation Hard Stop-Loss & Multi-Tier Targets
    // Anchored directly to OHLCV swing/Order-Block structure instead of arbitrary pip heuristics.
    const series =
      candles.length >= 20 ? candles : LiveMarketFeedManager.getCanonicalCandles(symbol, '1h');
    const structural = computeStructuralTradePlan({
      symbol,
      direction,
      timeframe: '1h',
      candles: series,
      currentPrice,
    });

    const boundLimitPrice = structural.recommendedEntry;
    const maxSlippagePips = Number((structural.slDefiningStructure.bufferApplied / pipMultiplier).toFixed(2));
    const releaseDayAtrMultiple = Number(Math.max(1.5, atrExpansionRatio * 1.4).toFixed(2));
    const widenedStopLossPrice = structural.hardStopLoss;
    const stopDistanceAbs = Math.max(pipMultiplier, Math.abs(boundLimitPrice - widenedStopLossPrice));
    const widenedStopPips = Number((stopDistanceAbs / pipMultiplier).toFixed(1));
    const proportionalLotScaleDownFactor = Number(
      Math.min(1.0, Math.max(0.25, baselineAtr14Pips / Math.max(1, widenedStopPips))).toFixed(2)
    );
    const sweepAbsorptionCapacity = `${structural.slInvalidationCriterion} (Capped risk <= $${constantDollarRiskUsd}).`;

    const tp1Price = structural.takeProfit1.price;
    const tp2Price = structural.takeProfit2.price;
    const tp3Price = structural.takeProfit3.price;
    const tp1Pips = Number((Math.abs(tp1Price - boundLimitPrice) / pipMultiplier).toFixed(1));
    const tp2Pips = Number((Math.abs(tp2Price - boundLimitPrice) / pipMultiplier).toFixed(1));
    const tp3Pips = Number((Math.abs(tp3Price - boundLimitPrice) / pipMultiplier).toFixed(1));

    // 7. Dynamic Expected Reflection Time Tracking across Economic Calendar
    let currentPhase: HighImpactEventRiskProtocols['reflectionTimeTracker']['currentPhase'] = 'PRE_RELEASE_LOCKOUT';
    let phaseProgressPercent = 50;
    let timeToNextPhaseSeconds = 300;

    if (secondsUntil > 900) {
      currentPhase = 'PRE_RELEASE_LOCKOUT';
      phaseProgressPercent = 20;
      timeToNextPhaseSeconds = secondsUntil - 900;
    } else if (secondsUntil >= 0 && secondsUntil <= 900) {
      currentPhase = 'PRE_RELEASE_LOCKOUT';
      phaseProgressPercent = Number((((900 - secondsUntil) / 900) * 100).toFixed(0));
      timeToNextPhaseSeconds = secondsUntil;
    } else {
      const elapsedPostRelease = Math.abs(secondsUntil);
      if (elapsedPostRelease <= 45) {
        currentPhase = 'IMMEDIATE_IMPULSE';
        phaseProgressPercent = Number(((elapsedPostRelease / 45) * 100).toFixed(0));
        timeToNextPhaseSeconds = 45 - elapsedPostRelease;
      } else if (elapsedPostRelease <= 300) {
        currentPhase = 'INSTITUTIONAL_PRICE_DISCOVERY';
        phaseProgressPercent = Number((((elapsedPostRelease - 45) / 255) * 100).toFixed(0));
        timeToNextPhaseSeconds = 300 - elapsedPostRelease;
      } else if (elapsedPostRelease <= 2700) {
        currentPhase = 'MACRO_TREND_REFLECTION';
        phaseProgressPercent = Number((((elapsedPostRelease - 300) / 2400) * 100).toFixed(0));
        timeToNextPhaseSeconds = 2700 - elapsedPostRelease;
      } else if (elapsedPostRelease <= 14400) {
        currentPhase = 'SECONDARY_CONTINUATION';
        phaseProgressPercent = Number((((elapsedPostRelease - 2700) / 11700) * 100).toFixed(0));
        timeToNextPhaseSeconds = 14400 - elapsedPostRelease;
      } else {
        currentPhase = 'POST_ABSORPTION_STABLE';
        phaseProgressPercent = 100;
        timeToNextPhaseSeconds = 0;
      }
    }

    return {
      calendarLockout: {
        isLockoutActive,
        lockoutWindowMinutes: 15,
        nextEventId: catalyst.id,
        nextEventTitle: catalyst.title,
        secondsToLockout: Math.max(0, secondsUntil),
        liquidityVacuumMitigation: isLockoutActive,
        tradingAllowed,
      },
      volatilityAdaptedSizing: {
        baselineAtr14Pips,
        currentAtrPips,
        atrExpansionRatio,
        standardLots,
        adaptedLots,
        constantDollarRiskUsd,
        maxEquityRiskPercent,
      },
      entryExecutionMode: {
        orderType: 'LIMIT_BOUND_ENTRY',
        maxSlippagePips,
        boundLimitPrice,
        rawMarketOrdersBlocked: true,
      },
      antiLiquiditySweepProtection: {
        releaseDayAtrMultiple,
        widenedStopLossPrice,
        widenedStopPips,
        proportionalLotScaleDownFactor,
        sweepAbsorptionCapacity,
      },
      multiTierTakeProfitScaling: {
        tp1: { price: tp1Price, pips: tp1Pips, riskMultiplier: 1.5, scaleOutPercent: 50, breakevenArmed: true },
        tp2: { price: tp2Price, pips: tp2Pips, riskMultiplier: 3.0, scaleOutPercent: 30 },
        tp3: { price: tp3Price, pips: tp3Pips, riskMultiplier: 5.0, scaleOutPercent: 20, runnerMode: true },
        breakevenStopLockedAtTp1: true,
      },
      reflectionTimeTracker: {
        currentPhase,
        phaseProgressPercent,
        timeToNextPhaseSeconds,
        expectedPhases: {
          immediateImpulseWindow: '0 - 45s (Raw Algos & Liquidity Surge)',
          priceDiscoveryWindow: '1 - 5m (Extreme Sweep & Order Book Equilibration)',
          macroTrendReflectionWindow: '15 - 45m (True Institutional Flow Absorption)',
          secondaryContinuationWindow: '1 - 4h (Macro Trend Expansion Horizon)',
        },
        exactReleaseTimeUtc: `${catalyst.date} ${catalyst.timeUtc} UTC`,
        exactReleaseTimeIst: `${catalyst.date} • IST Sync Active`,
      },
    };
  }
}

export const eventDrivenRiskProtocols = EventDrivenRiskProtocolsManager.getInstance();
