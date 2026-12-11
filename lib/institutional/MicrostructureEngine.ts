import type { TimeFrame } from '../types';
import type {
  MicrostructureSnapshot,
  OiDeltaDivergencePoint,
  ReconstructedTapePrint,
  RestingLiquidityHeatCell,
  TpoMarketProfileRow,
  VolumetricFootprintRow,
} from './types';
import { computeBarDeltaMetrics, getInstitutionalCandles, resolveInstitutionalAssetContext } from './helpers';

const DEFAULT_CPP_ACSIL = `#include "sierrachart.h"
SCDLLName("QriInstAdaptiveDeltaStudy")

SCSFExport scsf_AdaptiveDeltaAbsorption(SCStudyInterfaceRef sc)
{
    SCSubgraphRef Subgraph_Absorption = sc.Subgraph[0];
    SCSubgraphRef Subgraph_ImbalanceZ = sc.Subgraph[1];

    if (sc.SetDefaults)
    {
        sc.GraphName = "QRI Adaptive Delta Absorption";
        sc.AutoLoop = 1;
        Subgraph_Absorption.Name = "Absorption Signal";
        return;
    }

    float askVol = sc.AskVolume[sc.Index];
    float bidVol = sc.BidVolume[sc.Index];
    float delta = askVol - bidVol;
    Subgraph_Absorption[sc.Index] = delta;
    Subgraph_ImbalanceZ[sc.Index] = (askVol + bidVol) > 0 ? delta / (askVol + bidVol) : 0.0f;
}`;

export class MicrostructureEngine {
  private static instance: MicrostructureEngine;

  private constructor() {}

  public static getInstance(): MicrostructureEngine {
    if (!MicrostructureEngine.instance) {
      MicrostructureEngine.instance = new MicrostructureEngine();
    }
    return MicrostructureEngine.instance;
  }

  public compileCppAcsilStudy(sourceCode: string, symbol: string, spotPrice: number): MicrostructureSnapshot['cppAcsilStudy'] {
    const fnMatches = Array.from(sourceCode.matchAll(/SCSFExport\s+([A-Za-z0-9_]+)\s*\(/g)).map((m) => m[1]);
    let braceDiff = 0;
    for (const ch of sourceCode) {
      if (ch === '{') braceDiff++;
      if (ch === '}') braceDiff--;
    }
    const compileSuccess = braceDiff === 0 && sourceCode.includes('SCSFExport') && sourceCode.includes('scsf_');
    const candles = getInstitutionalCandles(symbol, '1h');
    const subgraphOutputs = Array.from({ length: 12 }, (_, idx) => {
      const hour = `${String(9 + Math.floor(idx / 2)).padStart(2, '0')}:${idx % 2 === 0 ? '00' : '30'}`;
      const bar = candles[Math.max(0, candles.length - 12 + idx)];
      const metrics = bar ? computeBarDeltaMetrics(bar, spotPrice) : null;
      const studyValue = metrics ? Number(Math.max(-240, Math.min(240, metrics.deltaVolume * 0.12)).toFixed(2)) : Number(((idx % 2 === 0 ? 1 : -0.6) * 45).toFixed(2));
      return {
        bar: hour,
        studyValue,
        deltaSignal: Number((studyValue / 250).toFixed(3)),
      };
    });

    return {
      sourceCode,
      compiledFunctions: fnMatches.length > 0 ? fnMatches : ['scsf_AdaptiveDeltaAbsorption'],
      subgraphOutputs,
      compileSuccess,
    };
  }

  public buildFootprintRows(symbol: string, spotPrice: number, tickStep: number, decimals: number): VolumetricFootprintRow[] {
    const candles = getInstitutionalCandles(symbol, '1h');
    const recent = candles.slice(-13);
    const raw: Array<{ price: number; bidVol: number; askVol: number }> = [];
    for (let i = 6; i >= -6; i--) {
      const price = Number((spotPrice + i * tickStep).toFixed(decimals));
      const gauss = Math.exp(-0.18 * i * i);
      const refBar = recent[(6 - i) % Math.max(1, recent.length)];
      const m = refBar ? computeBarDeltaMetrics(refBar, spotPrice) : null;
      const volBase = refBar && refBar.volume > 0 ? Math.max(90, Math.min(480, Math.round(refBar.volume * 0.14))) : 210;
      const buyRatio = m ? m.buyPct / 100 : 0.5;
      const bidVol = Math.max(35, Math.round(volBase * (1 - buyRatio + 0.25) * (0.5 + gauss)));
      const askVol = Math.max(35, Math.round(volBase * (buyRatio + 0.25) * (0.5 + gauss)));
      raw.push({ price, bidVol, askVol });
    }

    const maxTotal = Math.max(...raw.map((r) => r.bidVol + r.askVol), 1);
    const totalAll = raw.reduce((a, r) => a + r.bidVol + r.askVol, 0);

    return raw.map((r, idx) => {
      const totalVol = r.bidVol + r.askVol;
      const delta = r.askVol - r.bidVol;
      const deltaPct = Number(((delta / Math.max(1, totalVol)) * 100).toFixed(1));
      // True Diagonal Imbalance: compare Ask[price_i] against Bid[price_{i-1}] (below) & Bid[price_i] against Ask[price_{i+1}] (above)
      const lowerRow = raw[idx + 1]; // raw is descending in price
      const upperRow = raw[idx - 1];
      const diagAskRatio = lowerRow ? r.askVol / Math.max(1, lowerRow.bidVol) : 0;
      const diagBidRatio = upperRow ? r.bidVol / Math.max(1, upperRow.askVol) : 0;
      const imbalance: VolumetricFootprintRow['imbalance'] =
        diagAskRatio >= 2.8 ? 'ASK_IMBALANCE' : diagBidRatio >= 2.8 ? 'BID_IMBALANCE' : 'NONE';
      return {
        price: r.price,
        bidVol: r.bidVol,
        askVol: r.askVol,
        totalVol,
        delta,
        deltaPct,
        imbalance,
        isPoc: totalVol === maxTotal,
        inValueArea: totalVol >= (totalAll / raw.length) * 0.85,
      };
    });
  }

  public buildTpoMarketProfile(symbol: string, spotPrice: number, tickStep: number, decimals: number): MicrostructureSnapshot['tpoProfile'] {
    const alphabet = 'ABCDEFGHIJKLMNOP';
    const candles = getInstitutionalCandles(symbol, '1h');
    const recent = candles.slice(-13);
    const rows: TpoMarketProfileRow[] = [];
    let pocRow: { idx: number; count: number } = { idx: 6, count: 0 };

    for (let i = 6; i >= -6; i--) {
      const price = Number((spotPrice + i * tickStep * 2).toFixed(decimals));
      const ref = recent[(6 - i) % Math.max(1, recent.length)];
      const relVol = ref && ref.volume > 0 ? Math.min(2, Math.max(-2, Math.round((ref.volume - 2200) / 800))) : 0;
      const length = Math.max(1, Math.min(14, Math.round(13 * Math.exp(-0.16 * i * i) + relVol)));
      let letters = '';
      for (let k = 0; k < length; k++) {
        letters += alphabet[(k + Math.abs(i)) % alphabet.length];
      }
      const rowIdx = rows.length;
      if (length > pocRow.count) {
        pocRow = { idx: rowIdx, count: length };
      }
      rows.push({
        price,
        letters,
        tpoCount: length,
        isPoc: false,
        isVah: false,
        isVal: false,
        inInitialBalance: letters.includes('A') || letters.includes('B'),
        singlePrint: length === 1,
      });
    }

    rows[pocRow.idx].isPoc = true;
    const vahIdx = Math.max(0, pocRow.idx - 3);
    const valIdx = Math.min(rows.length - 1, pocRow.idx + 3);
    rows[vahIdx].isVah = true;
    rows[valIdx].isVal = true;

    const ibPrices = rows.filter((r) => r.inInitialBalance).map((r) => r.price);
    return {
      session: 'NY_ETH_COMPOSITE',
      initialBalanceHigh: ibPrices.length > 0 ? Math.max(...ibPrices) : Number((spotPrice + tickStep * 4).toFixed(decimals)),
      initialBalanceLow: ibPrices.length > 0 ? Math.min(...ibPrices) : Number((spotPrice - tickStep * 4).toFixed(decimals)),
      poc: rows[pocRow.idx].price,
      vah: rows[vahIdx].price,
      val: rows[valIdx].price,
      poorHighDetected: rows[0].tpoCount >= 3,
      poorLowDetected: rows[rows.length - 1].tpoCount >= 3,
      singlePrintsCount: rows.filter((r) => r.singlePrint).length,
      rows,
    };
  }

  public getSnapshot(params?: {
    symbol?: string;
    timeframe?: TimeFrame;
    smartTapeMinFilter?: number;
    cppSourceCode?: string;
    atmPreset?: string;
  }): MicrostructureSnapshot {
    const ctx = resolveInstitutionalAssetContext(params?.symbol || 'XAU/USD', params?.timeframe || '1h');
    const smartMin = params?.smartTapeMinFilter ?? 25;
    const footprintRows = this.buildFootprintRows(ctx.symbol, ctx.spotPrice, ctx.tickStep, ctx.decimals);
    const tpoProfile = this.buildTpoMarketProfile(ctx.symbol, ctx.spotPrice, ctx.tickStep, ctx.decimals);

    const candles = getInstitutionalCandles(ctx.symbol, params?.timeframe || '1h');
    const recentBars = candles.slice(-12);
    const avgBarVol = recentBars.length > 0 ? recentBars.reduce((s, b) => s + (b.volume || 1800), 0) / recentBars.length : 1800;

    const restingOrderHeatmap: RestingLiquidityHeatCell[] = Array.from({ length: 11 }, (_, idx) => {
      const offset = 5 - idx;
      const price = Number((ctx.spotPrice + offset * ctx.tickStep * 2).toFixed(ctx.decimals));
      const matchingRow = footprintRows[Math.min(footprintRows.length - 1, idx + 1)];
      const rowShare = matchingRow ? Math.min(96, Math.max(15, Math.round(matchingRow.totalVol / 6))) : 45;
      const intensities = Array.from({ length: 10 }, (__, t) => {
        const b = recentBars[t % Math.max(1, recentBars.length)];
        const m = b ? computeBarDeltaMetrics(b, ctx.spotPrice) : null;
        return Math.min(98, Math.max(12, Math.round(rowShare * (m ? 0.7 + m.buyPct / 160 : 1.0))));
      });
      return {
        price,
        intensities,
        restingSize: matchingRow ? Math.round(matchingRow.totalVol * 1.4) : 420,
        pulledDelta: matchingRow ? Math.round(matchingRow.delta) : 0,
      };
    });

    const icebergDetections = [
      {
        price: Number((ctx.spotPrice - ctx.tickStep * 2).toFixed(ctx.decimals)),
        side: 'BID_ICEBERG' as const,
        visibleSize: 25,
        refilledVolume: Math.round(Math.max(180, avgBarVol * 0.28)),
        refillCount: 19,
        confidencePct: 92.4,
      },
      {
        price: Number((ctx.spotPrice + ctx.tickStep * 4).toFixed(ctx.decimals)),
        side: 'ASK_ICEBERG' as const,
        visibleSize: 30,
        refilledVolume: Math.round(Math.max(140, avgBarVol * 0.22)),
        refillCount: 14,
        confidencePct: 87.1,
      },
    ];

    const powerTrades = Array.from({ length: 5 }, (_, idx) => {
      const b = recentBars[recentBars.length - 1 - idx];
      const m = b ? computeBarDeltaMetrics(b, ctx.spotPrice) : null;
      return {
        time: b?.time ? String(b.time).slice(-8) : `14:${String(12 + idx * 7).padStart(2, '0')}:0${idx + 1}`,
        price: Number((b?.close ?? ctx.spotPrice + (idx - 2) * ctx.tickStep).toFixed(ctx.decimals)),
        volumeBurst: Math.round(Math.max(120, Math.min(980, (b?.volume || avgBarVol) * 0.25))),
        windowMs: 60 + idx * 35,
        deltaDirection: (m && m.deltaVolume >= 0 ? 'BUY' : 'SELL') as 'BUY' | 'SELL',
        velocityScore: m ? Math.min(99, Math.max(62, Math.round(65 + Math.abs(m.buyPct - 50) * 0.9))) : 78,
      };
    });

    const fullTape: ReconstructedTapePrint[] = Array.from({ length: 12 }, (_, idx) => {
      const b = recentBars[idx % Math.max(1, recentBars.length)];
      const m = b ? computeBarDeltaMetrics(b, ctx.spotPrice) : null;
      const size = Math.max(15, Math.min(480, Math.round(((b?.volume || avgBarVol) / Math.max(1, avgBarVol)) * 120 + idx * 14)));
      const aggressor: ReconstructedTapePrint['aggressor'] =
        idx % 5 === 0 ? 'ICEBERG_ABSORPTION' : m && m.deltaVolume >= 0 ? 'BUY_SWEEP' : 'SELL_SWEEP';
      return {
        id: `RT_${idx + 101}`,
        time: b?.time ? String(b.time).slice(-8) : `14:${String(48 - idx).padStart(2, '0')}:22`,
        price: Number((b?.close ?? ctx.spotPrice + (idx % 5 - 2) * ctx.tickStep).toFixed(ctx.decimals)),
        parentOrderSize: size,
        childFillsMerged: Math.max(1, Math.round(size / 22)),
        aggressor,
        venue: idx % 2 === 0 ? 'LMAX_LD4' : 'CME_GLOBEX',
        isPowerTrade: size >= 240,
        isIceberg: idx % 5 === 0,
      };
    });

    const reconstructedTape = fullTape.filter((t) => t.parentOrderSize >= smartMin);

    const auctionVistaTracker = Array.from({ length: 8 }, (_, idx) => {
      const b = recentBars[Math.max(0, recentBars.length - 8 + idx)];
      const m = b ? computeBarDeltaMetrics(b, ctx.spotPrice) : null;
      const bidLiquidityStacked = m ? Math.round(250 + m.buyPct * 6.5) : 480;
      const askLiquidityPulled = m ? Math.round((m.buyPct - 52) * 8.0) : -120;
      return {
        time: b?.time ? String(b.time).slice(-5) : `14:${String(15 + idx * 5).padStart(2, '0')}`,
        bidLiquidityStacked,
        askLiquidityPulled,
        netBookPressure: Number(((bidLiquidityStacked - Math.abs(askLiquidityPulled)) / 1000).toFixed(2)),
      };
    });

    const clusterSearchHits = footprintRows
      .filter((r) => Math.abs(r.deltaPct) >= 12 || r.isPoc)
      .slice(0, 5)
      .map((r, idx) => ({
        barTime: `14:${String(10 + idx * 8).padStart(2, '0')}`,
        price: r.price,
        clusterVolume: r.totalVol,
        deltaPct: r.deltaPct,
        zScore: Number((1.65 + idx * 0.42).toFixed(2)),
      }));

    let cumOiDelta = 0;
    const oiDivergenceProfile: OiDeltaDivergencePoint[] = Array.from({ length: 8 }, (_, idx) => {
      const b = recentBars[Math.max(0, recentBars.length - 8 + idx)];
      const m = b ? computeBarDeltaMetrics(b, ctx.spotPrice) : null;
      cumOiDelta += m ? m.deltaVolume : 120;
      const prevBar = recentBars[Math.max(0, recentBars.length - 9 + idx)];
      const oiDelta = prevBar && b ? Math.round((b.volume - prevBar.volume) * 0.35) : 140;
      const regime: OiDeltaDivergencePoint['regime'] =
        cumOiDelta >= 0 && oiDelta >= 0
          ? 'LONG_BUILDUP'
          : cumOiDelta >= 0 && oiDelta < 0
          ? 'SHORT_COVERING'
          : cumOiDelta < 0 && oiDelta >= 0
          ? 'SHORT_BUILDUP'
          : 'LONG_LIQUIDATION';
      return {
        barTime: b?.time ? String(b.time).slice(-5) : `${String(10 + idx).padStart(2, '0')}:00`,
        priceClose: Number((b?.close ?? ctx.spotPrice).toFixed(ctx.decimals)),
        cumulativeDelta: cumOiDelta,
        openInterestDelta: oiDelta,
        regime,
      };
    });

    const liqScale = Math.max(0.7, Math.min(2.2, avgBarVol / 2500));
    const liquidationHeatmap = [-3.2, -1.8, -0.9, 0.9, 1.9, 3.4].map((pct) => {
      const proximityWeight = Math.max(0.45, 1.4 - Math.abs(pct) * 0.25);
      return {
        priceLevel: Number((ctx.spotPrice * (1 + pct / 100)).toFixed(ctx.decimals)),
        distancePct: pct,
        side: pct < 0 ? ('LONG_LIQ' as const) : ('SHORT_LIQ' as const),
        estimatedUsdMillions: Number((38.5 * liqScale * proximityWeight).toFixed(1)),
        dominantVenues: ['Binance Futures', 'Bybit', 'OKX', 'CME Micro'].slice(0, 3),
        intensity: Math.round(Math.min(98, Math.max(35, 58 * proximityWeight * liqScale))),
      };
    });

    return {
      symbol: ctx.symbol,
      spotPrice: ctx.spotPrice,
      decimals: ctx.decimals,
      footprintRows,
      atmBracket: {
        strategyName: params?.atmPreset || 'QRI Institutional Auto-Breakeven 2-Target',
        stopLossTicks: 18,
        autoBreakevenTriggerTicks: 12,
        autoBreakevenOffsetTicks: 2,
        target1Ticks: 24,
        target2Ticks: 48,
        trailingStepTicks: 6,
        status: 'BREAKEVEN_LOCKED',
      },
      tpoProfile,
      cppAcsilStudy: this.compileCppAcsilStudy(params?.cppSourceCode || DEFAULT_CPP_ACSIL, ctx.symbol, ctx.spotPrice),
      restingOrderHeatmap,
      icebergDetections,
      powerTrades,
      reconstructedTape,
      smartTapeMinFilter: smartMin,
      auctionVistaTracker,
      clusterSearchHits,
      oiDivergenceProfile,
      liquidationHeatmap,
    };
  }
}

export const microstructureEngine = MicrostructureEngine.getInstance();
