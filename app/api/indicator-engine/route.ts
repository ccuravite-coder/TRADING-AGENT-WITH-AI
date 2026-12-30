import { NextRequest, NextResponse } from 'next/server';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { BASE_PRICES } from '@/lib/marketData';
import { evaluateIndicatorEngine, type IndicatorCategoryId } from '@/lib/indicators/IndicatorEngine';
import type { IndicatorEntityId } from '@/lib/indicators/IndicatorKnowledgeBase';
import type { SetupQualityFilter } from '@/lib/research/VisionStrategiesEngine';
import { mt5BridgeEngine } from '@/lib/mt5/MT5BridgeEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
import type { CurrencyPair, TimeFrame } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSym = (searchParams.get('symbol') || 'XAU/USD') as CurrencyPair;
    const symbol: CurrencyPair = rawSym in BASE_PRICES ? rawSym : 'XAU/USD';
    const rawTf = searchParams.get('timeframe') || '1h';
    const tf: TimeFrame = VALID_TF.includes(rawTf as TimeFrame) ? (rawTf as TimeFrame) : '1h';
    const qualityFilter = (searchParams.get('qualityFilter') || 'A+_A') as SetupQualityFilter;
    const unifiedMode = searchParams.get('unifiedMode') !== 'false';
    const methodsParam = searchParams.get('methodologies');
    const activeMethodologies = methodsParam
      ? (methodsParam.split(',').filter(Boolean) as IndicatorCategoryId[])
      : undefined;
    const indicatorsParam = searchParams.get('indicators');
    const enabledIndicators = indicatorsParam
      ? (indicatorsParam.split(',').filter(Boolean) as IndicatorEntityId[])
      : undefined;

    let candles = LiveMarketFeedManager.getCanonicalCandles(symbol, tf).slice(-120);
    if (candles.length < 20) {
      const fetched = await RealMarketDataService.fetchRealLiveCandles(symbol, tf, 120);
      if (fetched.candles.length > 0) {
        LiveMarketFeedManager.setCanonicalFeed(symbol, tf, fetched.candles);
        candles = fetched.candles;
      }
    }

    const summary = evaluateIndicatorEngine({
      symbol,
      timeframe: tf,
      candles,
      unifiedMode,
      activeMethodologies,
      enabledIndicators,
      qualityFilter,
    });

    const latestClose = candles[candles.length - 1]?.close || summary.primarySignal?.entryPrice || BASE_PRICES[symbol];
    const knowledgeGateway = knowledgeQueryGateway.synthesizeSignal({
      symbol,
      timeframe: tf,
      mode: unifiedMode ? 'UNIFIED_COMBINED' : 'SINGLE_STRATEGY_ISOLATION',
      isolatedSilo: !unifiedMode ? 'QUANT_MOMENTUM' : undefined,
      directionHint: summary.primarySignal?.direction || 'BUY',
      spotPrice: latestClose,
      atr: Math.max(latestClose * 0.0022, 0.0001),
      adx: summary.canvasOverlays?.adx14,
      rsi: summary.canvasOverlays?.rsi14,
      hasFvg: Boolean(summary.primarySignal),
      hasOrderBlock: Boolean(summary.primarySignal),
      candles,
    });

    const transmitMt5 = searchParams.get('transmitMt5') === 'true';
    let mt5Receipt: unknown = null;
    if (transmitMt5 && summary.primarySignal) {
      const sig = summary.primarySignal;
      await mt5BridgeEngine.hydrate();
      mt5Receipt = await mt5BridgeEngine.replicateOrder({
        qriPositionId: sig.id,
        symbol,
        side: sig.direction,
        lots: 0.1,
        lockedEntryPrice: sig.entryPrice,
        stopLoss: sig.currentStopLoss,
        takeProfit: sig.singleTarget,
        grade: sig.grade === 'A+' ? 'A+' : 'A',
      });
    }

    return NextResponse.json({
      success: true,
      tier: 'TIER_1_DETERMINISTIC_STORED_DATA',
      summary,
      knowledgeGateway,
      mt5Receipt,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Indicator Engine evaluation failed' },
      { status: 500 }
    );
  }
}
