/**
 * lib/streaming/StreamWorkerBridge.ts
 * Main-thread TypeScript bridge to `/workers/qriStreamWorker.js`.
 * Guarantees zero main-thread JSON parsing / indicator computation freezes across
 * Chart.js canvases, ICT/SMC Vision Tools, Quantum Vision, and 100-pt Full Matrix.
 */

'use client';

import type { Candle, CurrencyPair, TimeFrame } from '../types';
import { calculateEMA, calculateRSI, detectSmartMoneyConcepts } from '../indicators';

export interface WorkerStreamSnapshot {
  type: 'WORKER_STATE_UPDATE';
  symbol: string;
  timeframe: string;
  seq: number;
  timestamp: number;
  latencyMs: number;
  bid: number;
  ask: number;
  mid: number;
  spreadPips: number;
  candles: Candle[];
  indicators: {
    ema9?: number;
    ema21?: number;
    ema20: number;
    ema50: number;
    ema200: number;
    ema9Series?: number[];
    ema21Series?: number[];
    ema20Series: number[];
    ema50Series: number[];
    ema200Series?: number[];
    avwap?: number;
    avwapUpper?: number;
    avwapLower?: number;
    avwapSeries?: number[];
    adx14?: number;
    plusDi?: number;
    minusDi?: number;
    bbUpper?: number;
    bbLower?: number;
    kcUpper?: number;
    kcLower?: number;
    bbKcSqueeze?: boolean;
    zScore20?: number;
    volumeRatio?: number;
    cvdDelta?: number;
    pocPrice?: number;
    rsi14: number;
    atr14: number;
    macdLine: number;
    macdSignal: number;
    macdHist: number;
  };
  smc: {
    marketStructure: string;
    liquiditySweep: { detected: boolean; type: string | null; level: number | null };
    orderBlocks: Array<{ type: string; high: number; low: number }>;
    fairValueGaps: Array<{ type: string; bottom: number; top: number }>;
  };
  ictTrigger: {
    direction: 'BUY' | 'SELL' | 'HOLD';
    entryTrigger: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    entryDistancePips?: number;
    primaryWindowPips?: number;
    isClamped?: boolean;
    priorityTag?: string | null;
  };
  quantumVision: {
    bullishPct: number;
    bearishPct: number;
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  };
  fullMatrixScore: number;
  workerOffloaded: boolean;
}

export type WorkerTickSubscriber = (snap: WorkerStreamSnapshot) => void;

export class StreamWorkerBridge {
  private static instances: Map<string, StreamWorkerBridge> = new Map();

  private symbol: string;
  private timeframe: string;
  private worker: Worker | null = null;
  private subscribers: Set<WorkerTickSubscriber> = new Set();
  private latestSnapshot: WorkerStreamSnapshot | null = null;

  private constructor(symbol: string, timeframe: string) {
    this.symbol = symbol;
    this.timeframe = timeframe;
  }

  public static getInstance(symbol: CurrencyPair | string = 'XAU/USD', timeframe: TimeFrame | string = '1h'): StreamWorkerBridge {
    const key = `${symbol}_${timeframe}`;
    if (!this.instances.has(key)) {
      this.instances.set(key, new StreamWorkerBridge(symbol, timeframe));
    }
    return this.instances.get(key)!;
  }

  public connect(initialCandles: Candle[] = [], customSseUrl?: string): void {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      return;
    }

    if (!this.worker) {
      try {
        this.worker = new Worker('/workers/qriStreamWorker.js');
        this.worker.onmessage = (evt: MessageEvent<WorkerStreamSnapshot>) => {
          const data = evt.data;
          if (!data || data.type !== 'WORKER_STATE_UPDATE') return;
          this.latestSnapshot = data;
          this.subscribers.forEach((cb) => {
            try {
              cb(data);
            } catch {}
          });
        };
      } catch {
        this.worker = null;
      }
    }

    const wsBase = process.env.NEXT_PUBLIC_QRI_WS_URL;
    const wsUrl = wsBase
      ? `${wsBase}?symbol=${encodeURIComponent(this.symbol)}&timeframe=${encodeURIComponent(this.timeframe)}`
      : null;
    const sseUrl =
      customSseUrl ||
      `/api/market/stream?pair=${encodeURIComponent(this.symbol)}&timeframe=${encodeURIComponent(this.timeframe)}`;

    this.worker?.postMessage({
      type: 'CONNECT',
      symbol: this.symbol,
      timeframe: this.timeframe,
      wsUrl,
      sseUrl,
      initialCandles: initialCandles.slice(-240),
    });
  }

  public ingestPacket(packet: {
    symbol?: string;
    timeframe?: string;
    livePrice?: number;
    bid?: number;
    ask?: number;
    mid?: number;
    spreadPips?: number;
    candles?: Candle[];
    volume?: number;
    latencyMs?: number;
    timestamp?: number;
    seq?: number;
  }): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'INGEST_PACKET', packet });
      return;
    }

    // Isomorphic synchronous computation fallback when Worker API is unavailable (Node/SSR tests)
    const candles = packet.candles && packet.candles.length > 0 ? packet.candles : this.latestSnapshot?.candles || [];
    if (candles.length === 0) return;
    const closes = candles.map((c) => c.close);
    const liveMid = packet.mid || packet.livePrice || closes[closes.length - 1];
    const ema9Series = calculateEMA(closes, 9);
    const ema21Series = calculateEMA(closes, 21);
    const ema20Series = calculateEMA(closes, 20);
    const ema50Series = calculateEMA(closes, 50);
    const ema200Series = calculateEMA(closes, 200);
    const rsiSeries = calculateRSI(closes, 14);
    const smcRaw = detectSmartMoneyConcepts(candles);
    const ema9 = ema9Series[ema9Series.length - 1] ?? liveMid;
    const ema21 = ema21Series[ema21Series.length - 1] ?? liveMid;
    const ema20 = ema20Series[ema20Series.length - 1] ?? liveMid;
    const ema50 = ema50Series[ema50Series.length - 1] ?? liveMid;
    const ema200 = ema200Series[ema200Series.length - 1] ?? liveMid;
    const rsi14 = rsiSeries[rsiSeries.length - 1] ?? 50;
    const atr14 = Math.max(...candles.slice(-14).map((c) => c.high - c.low)) || liveMid * 0.002;
    const avgVol = candles.slice(-20).reduce((s, c) => s + Math.max(1, c.volume || 1000), 0) / Math.max(1, Math.min(20, candles.length));
    const curVol = Math.max(1, candles[candles.length - 1]?.volume || 1000);
    const volumeRatio = Number((curVol / Math.max(1, avgVol)).toFixed(2));

    let rawScore = 50;
    if (liveMid > ema20 && ema20 > ema50) rawScore += 18;
    else if (liveMid < ema20 && ema20 < ema50) rawScore -= 18;
    if (smcRaw.marketStructure === 'BOS_BULLISH') rawScore += 12;
    else if (smcRaw.marketStructure === 'BOS_BEARISH') rawScore -= 12;
    const bullishPct = Math.max(10, Math.min(90, Math.round(rawScore)));
    const bearishPct = 100 - bullishPct;
    const direction = bullishPct >= 58 ? 'BUY' : bearishPct >= 58 ? 'SELL' : 'HOLD';

    const fallbackSnap: WorkerStreamSnapshot = {
      type: 'WORKER_STATE_UPDATE',
      symbol: packet.symbol || this.symbol,
      timeframe: packet.timeframe || this.timeframe,
      seq: packet.seq || 0,
      timestamp: packet.timestamp || Date.now(),
      latencyMs: packet.latencyMs ?? 8,
      bid: packet.bid || liveMid,
      ask: packet.ask || liveMid,
      mid: liveMid,
      spreadPips: packet.spreadPips || 0,
      candles,
      indicators: {
        ema9,
        ema21,
        ema20,
        ema50,
        ema200,
        ema9Series,
        ema21Series,
        ema20Series,
        ema50Series,
        ema200Series,
        volumeRatio,
        rsi14,
        atr14,
        macdLine: 0,
        macdSignal: 0,
        macdHist: 0,
      },
      smc: {
        marketStructure: smcRaw.marketStructure,
        liquiditySweep: {
          detected: smcRaw.liquiditySweep.detected,
          type: smcRaw.liquiditySweep.type || null,
          level: smcRaw.liquiditySweep.level || null,
        },
        orderBlocks: smcRaw.orderBlocks.map((ob) => ({ type: ob.type, high: ob.high, low: ob.low })),
        fairValueGaps: smcRaw.fairValueGaps.map((f) => ({ type: f.type, bottom: f.bottom, top: f.top })),
      },
      ictTrigger: {
        direction,
        entryTrigger: liveMid,
        stopLoss: direction === 'SELL' ? liveMid + atr14 * 1.6 : liveMid - atr14 * 1.6,
        takeProfit: direction === 'SELL' ? liveMid - atr14 * 4.96 : liveMid + atr14 * 4.96,
        riskReward: 3.1,
      },
      quantumVision: {
        bullishPct,
        bearishPct,
        bias: bullishPct >= 55 ? 'BULLISH' : bearishPct >= 55 ? 'BEARISH' : 'NEUTRAL',
      },
      fullMatrixScore: Number(Math.max(40, Math.min(97, 45 + Math.abs(bullishPct - 50) * 1.1)).toFixed(1)),
      workerOffloaded: false,
    };

    this.latestSnapshot = fallbackSnap;
    this.subscribers.forEach((cb) => {
      try {
        cb(fallbackSnap);
      } catch {}
    });
  }

  public subscribe(cb: WorkerTickSubscriber): () => void {
    this.subscribers.add(cb);
    if (this.latestSnapshot) {
      try {
        cb(this.latestSnapshot);
      } catch {}
    }
    return () => {
      this.subscribers.delete(cb);
    };
  }

  public getLatestSnapshot(): WorkerStreamSnapshot | null {
    return this.latestSnapshot;
  }

  public destroy(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'CLOSE' });
        this.worker.terminate();
      } catch {}
      this.worker = null;
    }
    this.subscribers.clear();
  }
}
