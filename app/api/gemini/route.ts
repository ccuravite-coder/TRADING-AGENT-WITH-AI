import { NextRequest, NextResponse } from 'next/server';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { resolveGeminiOrderFlowContext } from '@/lib/ai/resolveGeminiOrderFlowContext';
import { realTimeNewsEngine } from '@/lib/newsEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
      const ctx = await resolveGeminiOrderFlowContext({
        rawSymbol: inferredTicker,
        timeframe: body?.timeframe,
        chartContext: body?.chartContext,
      });

      const geminiRes = await geminiBackendClient.synthesizeNaturalLanguageResearch({
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        livePrice: ctx.livePrice,
        question,
        orderFlowEntry: ctx.orderFlowCredentials.entryPrice,
        stopLoss: ctx.orderFlowCredentials.stopLoss,
        singleTarget: ctx.orderFlowCredentials.takeProfit,
        riskReward: ctx.orderFlowCredentials.riskRewardRatio,
        orderFlowBasis: ctx.orderFlowCredentials.orderFlowBasis,
        rsi14: ctx.rsi14,
        ema20: ctx.ema20,
        atr14: ctx.atr14,
      });

      return NextResponse.json({
        success: true,
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        livePrice: ctx.livePrice,
        indicators: { rsi14: ctx.rsi14, ema20: ctx.ema20, atr14: ctx.atr14 },
        orderFlowCredentials: ctx.orderFlowCredentials,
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

    if (action === 'SETUP_DECISION_AUDIT') {
      const ctx = await resolveGeminiOrderFlowContext({
        rawSymbol: typeof body?.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'XAU/USD',
        timeframe: body?.timeframe,
        chartContext: body?.chartContext,
      });
      const articles = await realTimeNewsEngine.fetchLiveRssForSymbol(ctx.ofPair, 'HIGH_TO_LOW', 'ALL', 'ALL');
      const synthesis = realTimeNewsEngine.synthesizeSentiment(articles);
      const newsSummary = articles
        .slice(0, 3)
        .map((a) => `${a.source}: ${a.title} (${a.sentiment})`)
        .join(' | ') || 'Quiet macro tape';

      const decisionRes = await geminiBackendClient.evaluateCalibratedSetupDecision({
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        livePrice: ctx.livePrice,
        proposedDirection: ctx.proposedDirection,
        orderFlowEntry: ctx.orderFlowCredentials.entryPrice,
        stopLoss: ctx.orderFlowCredentials.stopLoss,
        singleTarget: ctx.orderFlowCredentials.takeProfit,
        riskReward: ctx.orderFlowCredentials.riskRewardRatio,
        orderFlowBasis: ctx.orderFlowCredentials.orderFlowBasis,
        rsi14: ctx.rsi14,
        ema20: ctx.ema20,
        atr14: ctx.atr14,
        newsSentimentScore: synthesis.sentimentScore,
        newsSummary,
      });

      return NextResponse.json({
        success: true,
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        livePrice: ctx.livePrice,
        indicators: { rsi14: ctx.rsi14, ema20: ctx.ema20, atr14: ctx.atr14 },
        orderFlowCredentials: ctx.orderFlowCredentials,
        data: decisionRes.data,
        geminiTelemetry: {
          geminiPowered: decisionRes.geminiPowered,
          model: decisionRes.model,
          interactionId: decisionRes.interactionId,
          latencyMs: decisionRes.latencyMs,
          usage: decisionRes.usage,
          error: decisionRes.error,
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
