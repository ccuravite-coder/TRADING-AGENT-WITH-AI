import { NextRequest, NextResponse } from 'next/server';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { liveChartTelemetryService } from '@/lib/research/LiveChartTelemetryService';
import { orderFlowEngine } from '@/lib/orderFlowEngine';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { BASE_PRICES } from '@/lib/marketData';
import type { CurrencyPair, TimeFrame } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

function extractMentionedTicker(prompt: string, fallbackSymbol: string): string {
  const upper = prompt.toUpperCase();
  const knownAliases: Array<[RegExp, string]> = [
    [/\bXAU\s*\/?\s*USD\b|\bGOLD\b/, 'XAU/USD'],
    [/\bXAG\s*\/?\s*USD\b|\bSILVER\b/, 'XAG/USD'],
    [/\bEUR\s*\/?\s*USD\b|\bEURUSD\b/, 'EUR/USD'],
    [/\bGBP\s*\/?\s*USD\b|\bGBPUSD\b/, 'GBP/USD'],
    [/\bUSD\s*\/?\s*JPY\b|\bUSDJPY\b/, 'USD/JPY'],
    [/\bUSD\s*\/?\s*INR\b|\bUSDINR\b/, 'USD/INR'],
    [/\bBTC\s*\/?\s*USD\b|\bBITCOIN\b/, 'BTC/USD'],
    [/\bETH\s*\/?\s*USD\b|\bETHEREUM\b/, 'ETH/USD'],
    [/\bNIFTY\s*50\b|\bNIFTY\b/, 'NIFTY 50'],
    [/\bBANK\s*NIFTY\b/, 'BANK NIFTY'],
    [/\bNVDA\b/, 'NVDA'],
    [/\bAAPL\b/, 'AAPL'],
    [/\bTSLA\b/, 'TSLA'],
    [/\bWTI\b|\bCRUDE\b/, 'WTI_CRUDE'],
    [/\bRELIANCE\b/, 'RELIANCE'],
  ];
  for (const [re, sym] of knownAliases) {
    if (re.test(upper)) return sym;
  }
  return fallbackSymbol || 'XAU/USD';
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const liveProbe = searchParams.get('live') === '1' || searchParams.get('live') === 'true';
    const probe = liveProbe ? await geminiBackendClient.pingLiveHealth() : undefined;
    const usage = geminiBackendClient.getUsageStatus();
    return NextResponse.json({
      success: true,
      ...usage,
      ...(probe
        ? {
            liveProbe: {
              geminiPowered: probe.geminiPowered,
              model: probe.model,
              interactionId: probe.interactionId,
              latencyMs: probe.latencyMs,
              status: probe.data.status,
              error: probe.error,
            },
          }
        : {}),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read /api/gemini status' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'RESEARCH_PROMPT').toUpperCase();

    if (action === 'HEALTH_PING') {
      const res = await geminiBackendClient.pingLiveHealth();
      return NextResponse.json({
        success: true,
        geminiTelemetry: {
          geminiPowered: res.geminiPowered,
          model: res.model,
          interactionId: res.interactionId,
          latencyMs: res.latencyMs,
          usage: res.usage,
          error: res.error,
        },
        data: res.data,
      });
    }

    if (action === 'RESEARCH_PROMPT') {
      const question = String(body?.prompt || body?.question || '').trim();
      if (!question) {
        return NextResponse.json({ success: false, error: 'Prompt is required' }, { status: 400 });
      }

      const rawTicker = typeof body?.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'XAU/USD';
      const inferredTicker = extractMentionedTicker(question, rawTicker);
      const resolved = liveChartTelemetryService.resolveSymbol(inferredTicker);
      const sym = resolved.symbol;
      const rawTf = String(body?.timeframe || '1h').toLowerCase();
      const tf: TimeFrame = VALID_TF.includes(rawTf as TimeFrame) ? (rawTf as TimeFrame) : '1h';

      let candles = Array.isArray(body?.chartContext?.recentCandles) ? body.chartContext.recentCandles : [];
      let livePrice = Number(body?.chartContext?.livePrice || 0);
      if (sym in BASE_PRICES && (candles.length < 5 || livePrice <= 0)) {
        try {
          const fetched = await RealMarketDataService.fetchRealLiveCandles(sym as CurrencyPair, tf, 60);
          if (fetched.candles.length > 0) {
            LiveMarketFeedManager.setCanonicalFeed(sym as CurrencyPair, tf, fetched.candles);
            candles = fetched.candles;
            livePrice = fetched.livePrice;
          }
        } catch {}
      }

      const telemetry =
        body?.chartContext && body.chartContext.livePrice > 0
          ? body.chartContext
          : await liveChartTelemetryService.fetchLiveChartTelemetry(sym, tf);

      const spot = livePrice > 0 ? livePrice : telemetry.livePrice;
      const rsi14 = telemetry.indicatorReadings?.rsi14 ?? 54.0;
      const ema20 = telemetry.indicatorReadings?.ema20 ?? spot;
      const atr14 =
        telemetry.indicatorReadings?.atr14 && telemetry.indicatorReadings.atr14 > 0
          ? telemetry.indicatorReadings.atr14
          : Number((spot * 0.0045).toFixed(spot < 10 ? 5 : 2));

      const ofPair = (sym in BASE_PRICES ? sym : 'XAU/USD') as CurrencyPair;
      const ofDir = rsi14 >= 52 ? 'BUY' : 'SELL';
      const ofCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
        symbol: ofPair,
        direction: ofDir,
        livePrice: spot,
        timeframe: tf,
        candles,
      });

      const geminiRes = await geminiBackendClient.synthesizeNaturalLanguageResearch({
        symbol: sym,
        timeframe: tf,
        livePrice: spot,
        question,
        orderFlowEntry: ofCreds.entryPrice,
        stopLoss: ofCreds.stopLoss,
        singleTarget: ofCreds.takeProfit,
        riskReward: ofCreds.riskRewardRatio,
        orderFlowBasis: ofCreds.orderFlowBasis,
        rsi14,
        ema20,
        atr14,
      });

      return NextResponse.json({
        success: true,
        symbol: sym,
        timeframe: tf,
        livePrice: spot,
        indicators: { rsi14, ema20, atr14 },
        orderFlowCredentials: ofCreds,
        data: geminiRes.data,
        geminiTelemetry: {
          geminiPowered: geminiRes.geminiPowered,
          model: geminiRes.model,
          interactionId: geminiRes.interactionId,
          latencyMs: geminiRes.latencyMs,
          usage: geminiRes.usage,
          error: geminiRes.error,
        },
      });
    }

    if (action === 'DEBATE_SYNTHESIS') {
      const symbol = String(body?.symbol || 'XAU/USD');
      const timeframe = String(body?.timeframe || '1h');
      const livePrice = Number(body?.livePrice || 0);
      const consensusDirection = String(body?.consensusDirection || 'HOLD');
      const confidence = Number(body?.confidence || 60);
      const scenarioPrompt = String(body?.scenarioPrompt || 'Baseline Market Conditions');
      const res = await geminiBackendClient.synthesizeDebateVerdict({
        symbol,
        timeframe,
        livePrice,
        consensusDirection,
        confidence,
        scenarioPrompt,
        fallbackSummary: String(body?.fallbackSummary || ''),
      });
      return NextResponse.json({
        success: true,
        data: res.data,
        geminiTelemetry: {
          geminiPowered: res.geminiPowered,
          model: res.model,
          interactionId: res.interactionId,
          latencyMs: res.latencyMs,
          usage: res.usage,
          error: res.error,
        },
      });
    }

    return NextResponse.json({ success: false, error: `Unsupported /api/gemini action: ${action}` }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Gemini endpoint failed' },
      { status: 500 }
    );
  }
}
