/**
 * lib/charts/LightweightChartPrimitives.ts
 * Ultra-low-latency TradingView Lightweight Charts (v4.2+) primitive & IPriceLine engine.
 *
 * Binds Supply/Demand zones, Order Blocks, Fair Value Gaps (FVGs), Auction Market Value Areas
 * (POC/VAH/VAL), BOS/CHoCH markers, Quantum Probability Fans, Liquidity Heatmap depth bands,
 * Vision Strategy setups, and User Drawings directly to native `priceToCoordinate` &
 * `logicalToCoordinate` APIs for zero coordinate drift across zoom, pan, or timeframe swaps.
 */

import type {
  CandlestickData,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitivePaneRenderer,
  ISeriesPrimitivePaneView,
  LineData,
  LineStyle,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Candle } from '../types';
import type {
  ChartUserDrawing,
  IndicatorEngineOverlayState,
  QriChartJsPluginData,
  TradePlanOverlayState,
  VisionStrategyChartOverlayState,
} from '../chartjs/types';

export interface LwNormalizedSeriesData {
  candles: Candle[];
  candlestickData: CandlestickData<Time>[];
  lineData: LineData<Time>[];
  times: UTCTimestamp[];
}

/**
 * Guarantees strictly ascending, unique UTC second timestamps for Lightweight Charts.
 */
export function normalizeCandlesForLwCharts(rawCandles: Candle[]): LwNormalizedSeriesData {
  if (!rawCandles || rawCandles.length === 0) {
    return { candles: [], candlestickData: [], lineData: [], times: [] };
  }

  const withSec = rawCandles
    .map((c) => {
      const ms =
        typeof c.timestamp === 'number' && Number.isFinite(c.timestamp)
          ? c.timestamp
          : Date.parse(c.time) || Date.now();
      const sec = Math.floor(ms / 1000);
      return { c, sec };
    })
    .filter(
      (row) =>
        Number.isFinite(row.sec) &&
        Number.isFinite(row.c.open) &&
        Number.isFinite(row.c.high) &&
        Number.isFinite(row.c.low) &&
        Number.isFinite(row.c.close)
    )
    .sort((a, b) => a.sec - b.sec);

  // Deduplicate identical bar timestamps by keeping the latest OHLCV quote for that timestamp
  const dedupMap = new Map<number, Candle>();
  for (const row of withSec) {
    dedupMap.set(row.sec, {
      ...row.c,
      timestamp: row.sec * 1000,
    });
  }

  const sortedEntries = Array.from(dedupMap.entries()).sort((a, b) => a[0] - b[0]);
  const candles: Candle[] = [];
  const candlestickData: CandlestickData<Time>[] = [];
  const lineData: LineData<Time>[] = [];
  const times: UTCTimestamp[] = [];

  for (const [sec, candle] of sortedEntries) {
    const utc = sec as UTCTimestamp;
    const t = utc as Time;
    candles.push(candle);
    times.push(utc);
    candlestickData.push({
      time: t,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    });
    lineData.push({
      time: t,
      value: candle.close,
    });
  }

  return { candles, candlestickData, lineData, times };
}

interface ComputedOverlayGeometry {
  orderBlocks: Array<{
    kind: 'DEMAND' | 'SUPPLY';
    startIdx: number;
    endIdx: number;
    high: number;
    low: number;
    label: string;
  }>;
  fvgs: Array<{
    kind: 'BULL_FVG' | 'BEAR_FVG';
    startIdx: number;
    endIdx: number;
    top: number;
    bottom: number;
  }>;
  bosEvents: Array<{
    kind: 'BOS' | 'CHOCH';
    side: 'BULL' | 'BEAR';
    startIdx: number;
    endIdx: number;
    price: number;
    label: string;
  }>;
  volumeProfile: {
    poc: number;
    vah: number;
    val: number;
    bands: Array<{ price: number; weight: number; side: 'BID' | 'ASK' }>;
  } | null;
}

function computeInstitutionalGeometry(candles: Candle[]): ComputedOverlayGeometry {
  const empty: ComputedOverlayGeometry = {
    orderBlocks: [],
    fvgs: [],
    bosEvents: [],
    volumeProfile: null,
  };
  if (candles.length < 10) return empty;

  const n = candles.length;
  let atrSum = 0;
  for (let i = Math.max(1, n - 14); i < n; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    atrSum += Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
  }
  const atr = Math.max(atrSum / Math.max(1, Math.min(14, n - 1)), candles[n - 1].close * 0.0015);

  const orderBlocks: ComputedOverlayGeometry['orderBlocks'] = [];
  const fvgs: ComputedOverlayGeometry['fvgs'] = [];
  const bosEvents: ComputedOverlayGeometry['bosEvents'] = [];

  const scanStart = Math.max(2, n - 64);
  for (let i = scanStart; i < n - 1; i++) {
    const prev = candles[i - 1];
    const next = candles[i + 1];

    // Fair Value Gaps (unmitigated recent zones)
    if (prev.high < next.low && next.low - prev.high >= atr * 0.14) {
      const stillOpen = candles.slice(i + 2).every((b) => b.low > prev.high);
      if (stillOpen) {
        fvgs.push({
          kind: 'BULL_FVG',
          startIdx: i - 1,
          endIdx: n - 1,
          top: next.low,
          bottom: prev.high,
        });
      }
    } else if (prev.low > next.high && prev.low - next.high >= atr * 0.14) {
      const stillOpen = candles.slice(i + 2).every((b) => b.high < prev.low);
      if (stillOpen) {
        fvgs.push({
          kind: 'BEAR_FVG',
          startIdx: i - 1,
          endIdx: n - 1,
          top: prev.low,
          bottom: next.high,
        });
      }
    }

    // Order Blocks (last opposite candle preceding strong displacement)
    const cur = candles[i];
    const nextBody = Math.abs(next.close - next.open);
    if (cur.close < cur.open && next.close > next.open && nextBody >= atr * 0.85 && next.close > cur.high) {
      orderBlocks.push({
        kind: 'DEMAND',
        startIdx: i,
        endIdx: n + 3,
        high: cur.high,
        low: cur.low,
        label: 'OB+ Demand',
      });
    } else if (cur.close > cur.open && next.close < next.open && nextBody >= atr * 0.85 && next.close < cur.low) {
      orderBlocks.push({
        kind: 'SUPPLY',
        startIdx: i,
        endIdx: n + 3,
        high: cur.high,
        low: cur.low,
        label: 'OB- Supply',
      });
    }
  }

  // Structural BOS / CHoCH breaks across recent swing pivots
  let swingHiIdx = Math.max(0, n - 40);
  let swingLoIdx = Math.max(0, n - 40);
  for (let i = Math.max(2, n - 45); i < n - 6; i++) {
    const c = candles[i];
    if (c.high >= candles[i - 1].high && c.high >= candles[i + 1].high && c.high >= candles[swingHiIdx].high) {
      swingHiIdx = i;
    }
    if (c.low <= candles[i - 1].low && c.low <= candles[i + 1].low && c.low <= candles[swingLoIdx].low) {
      swingLoIdx = i;
    }
  }
  const hiBreakIdx = candles.findIndex((c, idx) => idx > swingHiIdx && c.close > candles[swingHiIdx].high);
  if (hiBreakIdx > swingHiIdx) {
    bosEvents.push({
      kind: hiBreakIdx >= n - 8 ? 'CHOCH' : 'BOS',
      side: 'BULL',
      startIdx: swingHiIdx,
      endIdx: hiBreakIdx,
      price: candles[swingHiIdx].high,
      label: hiBreakIdx >= n - 8 ? 'CHoCH ↑' : 'BOS ↑',
    });
  }
  const loBreakIdx = candles.findIndex((c, idx) => idx > swingLoIdx && c.close < candles[swingLoIdx].low);
  if (loBreakIdx > swingLoIdx) {
    bosEvents.push({
      kind: loBreakIdx >= n - 8 ? 'CHOCH' : 'BOS',
      side: 'BEAR',
      startIdx: swingLoIdx,
      endIdx: loBreakIdx,
      price: candles[swingLoIdx].low,
      label: loBreakIdx >= n - 8 ? 'CHoCH ↓' : 'BOS ↓',
    });
  }

  // Auction Market Theory Value Area + Depth Profile
  const vpSlice = candles.slice(-72);
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of vpSlice) {
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
  }
  const span = Math.max(hi - lo, atr * 0.5);
  const binsCount = 18;
  const step = span / binsCount;
  const bins = new Array<number>(binsCount).fill(0);
  let maxBin = 0;
  let pocIdx = 0;
  let totalVol = 0;
  for (const c of vpSlice) {
    const typ = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    const bi = Math.min(binsCount - 1, Math.max(0, Math.floor((typ - lo) / step)));
    bins[bi] += vol;
    totalVol += vol;
    if (bins[bi] > maxBin) {
      maxBin = bins[bi];
      pocIdx = bi;
    }
  }
  let vaVol = bins[pocIdx];
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  while (vaVol < totalVol * 0.7 && (loIdx > 0 || hiIdx < binsCount - 1)) {
    const downV = loIdx > 0 ? bins[loIdx - 1] : 0;
    const upV = hiIdx < binsCount - 1 ? bins[hiIdx + 1] : 0;
    if (upV >= downV && hiIdx < binsCount - 1) {
      hiIdx++;
      vaVol += upV;
    } else if (loIdx > 0) {
      loIdx--;
      vaVol += downV;
    } else break;
  }
  const lastPrice = candles[n - 1].close;
  const bands = bins.map((v, i) => {
    const price = lo + (i + 0.5) * step;
    return {
      price,
      weight: maxBin > 0 ? v / maxBin : 0,
      side: (price >= lastPrice ? 'ASK' : 'BID') as 'ASK' | 'BID',
    };
  });

  return {
    orderBlocks: orderBlocks.slice(-4),
    fvgs: fvgs.slice(-4),
    bosEvents,
    volumeProfile: {
      poc: lo + (pocIdx + 0.5) * step,
      vah: lo + (hiIdx + 1) * step,
      val: lo + loIdx * step,
      bands,
    },
  };
}

class QriOverlayPaneRenderer implements ISeriesPrimitivePaneRenderer {
  constructor(
    private readonly data: QriChartJsPluginData | null,
    private readonly geometry: ComputedOverlayGeometry,
    private readonly chart: IChartApi | null,
    private readonly series: ISeriesApi<SeriesType, Time> | null
  ) {}

  private toX(idx: number, width: number): number | null {
    if (!this.chart || !this.data) return null;
    const timeScale = this.chart.timeScale();
    const coord = timeScale.logicalToCoordinate(idx as Logical);
    if (coord !== null) return coord;

    const lastIdx = Math.max(0, this.data.candles.length - 1);
    const lastX = timeScale.logicalToCoordinate(lastIdx as Logical);
    if (lastX === null) return null;
    const prevX = timeScale.logicalToCoordinate(Math.max(0, lastIdx - 1) as Logical);
    const barSpacing = prevX !== null && lastX > prevX ? lastX - prevX : 10;
    const extrapolated = lastX + (idx - lastIdx) * barSpacing;
    if (!Number.isFinite(extrapolated)) return null;
    return Math.min(width + 200, Math.max(-200, extrapolated));
  }

  private toY(price: number): number | null {
    if (!this.series || !Number.isFinite(price)) return null;
    const y = this.series.priceToCoordinate(price);
    return y !== null && Number.isFinite(y) ? y : null;
  }

  public drawBackground(target: CanvasRenderingTarget2D): void {
    const data = this.data;
    if (!data || data.candles.length < 4 || !this.chart || !this.series) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      const isDark = data.theme === 'dark';
      const va = data.visionAtlas;
      const n = data.candles.length;

      ctx.save();

      // 1. Auction Market Theory Value Area (VAH..VAL) translucent band
      if (va?.enabled && va.showLabZones && this.geometry.volumeProfile) {
        const yVah = this.toY(this.geometry.volumeProfile.vah);
        const yVal = this.toY(this.geometry.volumeProfile.val);
        if (yVah !== null && yVal !== null) {
          const top = Math.min(yVah, yVal);
          const h = Math.max(2, Math.abs(yVal - yVah));
          ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.055)' : 'rgba(2, 132, 199, 0.05)';
          ctx.fillRect(0, top, width, h);
        }
      }

      // 2. Liquidity Heatmap Profile (right-edge orderbook depth strip)
      if (va?.enabled && va.showLiquidityHeatmap && this.geometry.volumeProfile) {
        for (const b of this.geometry.volumeProfile.bands) {
          if (b.weight < 0.25) continue;
          const y = this.toY(b.price);
          if (y === null || y < 0 || y > height) continue;
          const barW = Math.round(b.weight * Math.min(72, width * 0.08));
          ctx.fillStyle =
            b.side === 'ASK'
              ? `rgba(244, 63, 94, ${(0.12 + b.weight * 0.24).toFixed(2)})`
              : `rgba(16, 185, 129, ${(0.12 + b.weight * 0.24).toFixed(2)})`;
          ctx.fillRect(width - barW - 4, y - 4, barW, 8);
        }
      }

      // 3. Fair Value Gaps (FVGs)
      if (va?.enabled && (va.showLabZones || va.showOrderBlocks || va.showInternalStructure)) {
        for (const fvg of this.geometry.fvgs) {
          const x1 = this.toX(fvg.startIdx, width);
          const x2 = this.toX(fvg.endIdx, width);
          const y1 = this.toY(fvg.top);
          const y2 = this.toY(fvg.bottom);
          if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
          const rectX = Math.max(0, Math.min(x1, x2));
          const rectW = Math.max(12, Math.abs(x2 - x1));
          const rectY = Math.min(y1, y2);
          const rectH = Math.max(3, Math.abs(y2 - y1));
          ctx.fillStyle =
            fvg.kind === 'BULL_FVG'
              ? isDark
                ? 'rgba(16, 185, 129, 0.14)'
                : 'rgba(16, 185, 129, 0.12)'
              : isDark
                ? 'rgba(244, 63, 94, 0.14)'
                : 'rgba(244, 63, 94, 0.12)';
          ctx.fillRect(rectX, rectY, rectW, rectH);
        }
      }

      // 4. Institutional Supply / Demand Order Blocks
      if (va?.enabled && (va.showOrderBlocks || va.showLabZones)) {
        for (const ob of this.geometry.orderBlocks) {
          const x1 = this.toX(ob.startIdx, width);
          const x2 = this.toX(ob.endIdx, width);
          const y1 = this.toY(ob.high);
          const y2 = this.toY(ob.low);
          if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
          const rectX = Math.max(0, Math.min(x1, x2));
          const rectW = Math.max(24, Math.min(width - rectX, Math.abs(x2 - x1)));
          const rectY = Math.min(y1, y2);
          const rectH = Math.max(4, Math.abs(y2 - y1));
          ctx.fillStyle =
            ob.kind === 'DEMAND'
              ? isDark
                ? 'rgba(34, 197, 94, 0.16)'
                : 'rgba(22, 163, 74, 0.12)'
              : isDark
                ? 'rgba(239, 68, 68, 0.16)'
                : 'rgba(220, 38, 38, 0.12)';
          ctx.fillRect(rectX, rectY, rectW, rectH);
          ctx.strokeStyle =
            ob.kind === 'DEMAND' ? 'rgba(16, 185, 129, 0.55)' : 'rgba(244, 63, 94, 0.55)';
          ctx.lineWidth = 1;
          ctx.strokeRect(rectX, rectY, rectW, rectH);
        }
      }

      // 5. Quantum Future Probability Fan
      if (va?.enabled && va.showQuantumFan) {
        const last = data.candles[n - 1];
        const prev = data.candles[Math.max(0, n - 10)];
        const drift = (last.close - prev.close) * 0.25;
        const horizon = Math.max(4, Math.min(18, va.horizonCandles || 6));
        const xStart = this.toX(n - 1, width);
        const xEnd = this.toX(n - 1 + horizon, width);
        const yStart = this.toY(last.close);
        const atrEst = Math.max(Math.abs(last.high - last.low), last.close * 0.0025);
        const yEndUpper = this.toY(last.close + drift + atrEst * 1.45);
        const yEndLower = this.toY(last.close + drift - atrEst * 1.45);
        if (
          xStart !== null &&
          xEnd !== null &&
          yStart !== null &&
          yEndUpper !== null &&
          yEndLower !== null
        ) {
          ctx.beginPath();
          ctx.moveTo(xStart, yStart);
          ctx.lineTo(xEnd, yEndUpper);
          ctx.lineTo(xEnd, yEndLower);
          ctx.closePath();
          ctx.fillStyle = isDark ? 'rgba(6, 182, 212, 0.11)' : 'rgba(8, 145, 178, 0.09)';
          ctx.fill();
        }
      }

      // 6. User-Drawn Rectangles
      const allDrawings = [...(data.drawings || [])];
      if (data.inProgressDrawing) allDrawings.push(data.inProgressDrawing);
      for (const d of allDrawings) {
        if (d.type !== 'rectangle') continue;
        const x1 = this.toX(d.startIndex, width);
        const y1 = this.toY(d.startPrice);
        const x2 = this.toX(d.endIndex ?? d.startIndex + 6, width);
        const y2 = this.toY(d.endPrice ?? d.startPrice);
        if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(6, Math.abs(x2 - x1));
        const rh = Math.max(6, Math.abs(y2 - y1));
        ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = d.color || '#06b6d4';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(rx, ry, rw, rh);
      }

      ctx.restore();
    });
  }

  public draw(target: CanvasRenderingTarget2D): void {
    const data = this.data;
    if (!data || data.candles.length < 4 || !this.chart || !this.series) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      const isDark = data.theme === 'dark';
      const va = data.visionAtlas;
      const dec = Math.min(8, Math.max(0, data.priceDecimals || 2));
      const n = data.candles.length;

      ctx.save();
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

      // 1. AMT POC + VAH/VAL crisp lines
      if (va?.enabled && va.showLabZones && this.geometry.volumeProfile) {
        const vp = this.geometry.volumeProfile;
        const levels: Array<{ price: number; label: string; color: string; dash: number[] }> = [
          { price: vp.vah, label: `VAH ${vp.vah.toFixed(dec)}`, color: 'rgba(56, 189, 248, 0.55)', dash: [4, 4] },
          { price: vp.poc, label: `POC ${vp.poc.toFixed(dec)}`, color: 'rgba(245, 158, 11, 0.85)', dash: [6, 3] },
          { price: vp.val, label: `VAL ${vp.val.toFixed(dec)}`, color: 'rgba(56, 189, 248, 0.55)', dash: [4, 4] },
        ];
        for (const lvl of levels) {
          const y = this.toY(lvl.price);
          if (y === null) continue;
          ctx.beginPath();
          ctx.setLineDash(lvl.dash);
          ctx.strokeStyle = lvl.color;
          ctx.lineWidth = 1;
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = lvl.color;
          ctx.fillText(lvl.label, 8, Math.max(12, y - 3));
        }
      }

      // 2. BOS / CHoCH structural break lines
      if (va?.enabled && (va.showBos || va.showChoch || va.showLabZones)) {
        for (const ev of this.geometry.bosEvents) {
          if (ev.kind === 'BOS' && !va.showBos && !va.showLabZones) continue;
          if (ev.kind === 'CHOCH' && !va.showChoch && !va.showLabZones) continue;
          const x1 = this.toX(ev.startIdx, width);
          const x2 = this.toX(ev.endIdx, width);
          const y = this.toY(ev.price);
          if (x1 === null || x2 === null || y === null) continue;
          const color = ev.side === 'BULL' ? '#10b981' : '#f43f5e';
          ctx.beginPath();
          ctx.setLineDash(ev.kind === 'CHOCH' ? [3, 3] : [6, 4]);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = color;
          ctx.fillText(ev.label, Math.min(width - 56, (x1 + x2) * 0.5 - 16), y - 4);
        }
      }

      // 2b. Structural Swing Trendline Confluence & Liquidity Sweep Overlay
      if (va?.enabled && (va.showMarketStructure !== false || va.showLabZones)) {
        const recentStart = Math.max(0, n - 45);
        const recentSlice = data.candles.slice(recentStart);
        if (recentSlice.length >= 10) {
          let firstLowIdx = 0;
          let secondLowIdx = Math.floor(recentSlice.length / 2);
          let firstHiIdx = 0;
          let secondHiIdx = Math.floor(recentSlice.length / 2);
          const midCut = Math.max(4, Math.floor(recentSlice.length * 0.55));
          for (let k = 1; k < midCut; k++) {
            if (recentSlice[k].low < recentSlice[firstLowIdx].low) firstLowIdx = k;
            if (recentSlice[k].high > recentSlice[firstHiIdx].high) firstHiIdx = k;
          }
          for (let k = midCut; k < recentSlice.length - 1; k++) {
            if (recentSlice[k].low < recentSlice[secondLowIdx].low) secondLowIdx = k;
            if (recentSlice[k].high > recentSlice[secondHiIdx].high) secondHiIdx = k;
          }
          const primaryDir = data.strategyOverlay?.setups?.[0]?.direction;
          const isBull =
            primaryDir === 'BUY' ||
            (!primaryDir && data.candles[n - 1].close >= data.candles[recentStart].close);
          const idxA = recentStart + (isBull ? firstLowIdx : firstHiIdx);
          const idxB = recentStart + (isBull ? secondLowIdx : secondHiIdx);
          const pxA = isBull ? data.candles[idxA].low : data.candles[idxA].high;
          const pxB = isBull ? data.candles[idxB].low : data.candles[idxB].high;
          const x1 = this.toX(idxA, width);
          const y1 = this.toY(pxA);
          const x2 = this.toX(idxB, width);
          const y2 = this.toY(pxB);
          const xExt = this.toX(n - 1, width);
          if (x1 !== null && y1 !== null && x2 !== null && y2 !== null && xExt !== null && x2 > x1) {
            const slope = (y2 - y1) / (x2 - x1);
            const yExt = y2 + slope * (xExt - x2);
            ctx.beginPath();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = isBull ? 'rgba(34, 211, 238, 0.72)' : 'rgba(251, 146, 60, 0.72)';
            ctx.lineWidth = 1.4;
            ctx.moveTo(x1, y1);
            ctx.lineTo(xExt, yExt);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = isBull ? 'rgba(34, 211, 238, 0.85)' : 'rgba(251, 146, 60, 0.85)';
            ctx.fillText('TRENDLINE CONFLUENCE', Math.max(8, x2 - 20), Math.max(12, y2 - 6));
          }
        }
      }

      // 3. Vision Strategy Overlay Geometry (Primary Setup & Projected Scenario)
      const so = data.strategyOverlay;
      if (so?.enabled) {
        const primary = so.setups?.[0];
        if (primary?.geometry) {
          const g = primary.geometry;
          if (g.kind === 'TIME_DILATION' && g.timeDilationMarkers && g.timeDilationMarkers.length > 0) {
            ctx.beginPath();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = '#a855f7';
            ctx.lineWidth = 1.9;
            let tdStarted = false;
            for (const tm of g.timeDilationMarkers) {
              const px = this.toX(tm.index, width);
              const py = this.toY(tm.price);
              if (px === null || py === null) continue;
              if (!tdStarted) {
                ctx.moveTo(px, py);
                tdStarted = true;
              } else {
                ctx.lineTo(px, py);
              }
            }
            ctx.stroke();
            ctx.setLineDash([]);
            for (const tm of g.timeDilationMarkers) {
              const px = this.toX(tm.index, width);
              const py = this.toY(tm.price);
              if (px === null || py === null) continue;
              // Draw cycle-count vertical tick & reversal exhaustion halo
              ctx.beginPath();
              ctx.strokeStyle = tm.kind === 'REVERSAL_EXHAUSTION' ? '#f59e0b' : 'rgba(168, 85, 247, 0.55)';
              ctx.setLineDash([2, 3]);
              ctx.moveTo(px, 8);
              ctx.lineTo(px, height - 8);
              ctx.stroke();
              ctx.setLineDash([]);

              ctx.beginPath();
              ctx.fillStyle = tm.kind === 'REVERSAL_EXHAUSTION' ? '#f59e0b' : '#a855f7';
              ctx.arc(px, py, tm.kind === 'REVERSAL_EXHAUSTION' ? 5.5 : 3.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = isDark ? '#e9d5ff' : '#4c1d95';
              ctx.fillText(tm.label, Math.max(6, px - 18), Math.max(14, py - 10));
            }
          } else if (g.wavePoints && g.wavePoints.length >= 2) {
            ctx.beginPath();
            ctx.strokeStyle = primary.direction === 'BUY' ? '#22d3ee' : '#fb7185';
            ctx.lineWidth = 1.8;
            let started = false;
            for (const pt of g.wavePoints) {
              const px = this.toX(pt.index, width);
              const py = this.toY(pt.price);
              if (px === null || py === null) continue;
              if (!started) {
                ctx.moveTo(px, py);
                started = true;
              } else {
                ctx.lineTo(px, py);
              }
              ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
              ctx.fillText(pt.label, px - 6, py - 6);
            }
            ctx.stroke();
          } else if (g.highPrice && g.lowPrice) {
            const x1 = this.toX(g.startIndex, width);
            const x2 = this.toX(Math.max(g.endIndex, n - 1), width);
            const y1 = this.toY(g.highPrice);
            const y2 = this.toY(g.lowPrice);
            if (x1 !== null && x2 !== null && y1 !== null && y2 !== null) {
              const ry = Math.min(y1, y2);
              const rh = Math.max(4, Math.abs(y2 - y1));
              ctx.strokeStyle = primary.direction === 'BUY' ? '#10b981' : '#f43f5e';
              ctx.lineWidth = 1.4;
              ctx.strokeRect(Math.min(x1, x2), ry, Math.max(20, Math.abs(x2 - x1)), rh);
              ctx.fillStyle = primary.direction === 'BUY' ? '#10b981' : '#f43f5e';
              ctx.fillText(g.label, Math.max(8, Math.min(x1, x2) + 4), ry - 4);
            }
          }
        }

        if (so.scenarioProjection?.projectedPath?.length) {
          ctx.beginPath();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle =
            so.scenarioProjection.direction === 'BUY' ? '#22d3ee' : '#f43f5e';
          ctx.lineWidth = 2;
          const xStart = this.toX(n - 1, width);
          const yStart = this.toY(data.candles[n - 1].close);
          if (xStart !== null && yStart !== null) {
            ctx.moveTo(xStart, yStart);
            for (const stepPt of so.scenarioProjection.projectedPath) {
              const px = this.toX(n - 1 + stepPt.step, width);
              const py = this.toY(stepPt.price);
              if (px !== null && py !== null) ctx.lineTo(px, py);
            }
            ctx.stroke();
          }
          ctx.setLineDash([]);
        }

        if (so.showEntryZone && so.activeEntryZone) {
          const ez = so.activeEntryZone;
          const ySweep = this.toY(ez.sweepLevel);
          if (ySweep !== null) {
            ctx.beginPath();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = ez.direction === 'BUY' ? '#10b981' : '#f43f5e';
            ctx.lineWidth = 1.2;
            ctx.moveTo(0, ySweep);
            ctx.lineTo(width, ySweep);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = ez.direction === 'BUY' ? '#10b981' : '#f43f5e';
            ctx.fillText(`SWEEP ${ez.structuralAnchorLabel} @ ${ez.sweepLevel.toFixed(dec)}`, 8, Math.max(12, ySweep - 4));
          }
        }
      }

      // 3B. Indicator Engine Real-Time Institutional Zones (OB, FVG, OTE, BSL/SSL, AVWAP ±1σ & Confluence Label)
      const indOv = data.indicatorOverlay;
      if (indOv?.enabled) {
        const zones = indOv.primarySignal?.zones || indOv.zones;
        const startZoneX = this.toX(Math.max(0, n - 24), width) ?? 80;
        const endZoneX = width - 4;
        const boxW = Math.max(40, endZoneX - startZoneX);

        if (zones) {
          // Validated Bullish / Bearish Order Block shaded zone
          const obHi = indOv.primarySignal?.direction === 'SELL' ? zones.bearObHigh : zones.bullObHigh;
          const obLo = indOv.primarySignal?.direction === 'SELL' ? zones.bearObLow : zones.bullObLow;
          const isSell = indOv.primarySignal?.direction === 'SELL';
          const yOb1 = this.toY(obHi);
          const yOb2 = this.toY(obLo);
          if (yOb1 !== null && yOb2 !== null) {
            const ry = Math.min(yOb1, yOb2);
            const rh = Math.max(4, Math.abs(yOb2 - yOb1));
            ctx.fillStyle = isSell ? 'rgba(244, 63, 94, 0.14)' : 'rgba(168, 85, 247, 0.14)';
            ctx.fillRect(startZoneX, ry, boxW, rh);
            ctx.strokeStyle = isSell ? 'rgba(244, 63, 94, 0.65)' : 'rgba(168, 85, 247, 0.65)';
            ctx.lineWidth = 1;
            ctx.strokeRect(startZoneX, ry, boxW, rh);
            ctx.fillStyle = isSell ? '#fb7185' : '#c084fc';
            ctx.fillText(
              `${isSell ? 'BEAR OB / SUPPLY' : 'BULL OB / DEMAND'} (${obLo.toFixed(dec)}-${obHi.toFixed(dec)})`,
              startZoneX + 4,
              Math.max(12, ry - 3)
            );
          }

          // Fair Value Gap / OTE Fib (0.618 - 0.786) Imbalance Zone
          const yOte1 = this.toY(zones.oteHigh);
          const yOte2 = this.toY(zones.oteLow);
          if (yOte1 !== null && yOte2 !== null) {
            const ry = Math.min(yOte1, yOte2);
            const rh = Math.max(3, Math.abs(yOte2 - yOte1));
            ctx.fillStyle = 'rgba(34, 211, 238, 0.09)';
            ctx.fillRect(startZoneX, ry, boxW, rh);
            ctx.fillStyle = 'rgba(34, 211, 238, 0.85)';
            ctx.fillText('OTE 0.618-0.786 / FVG', startZoneX + 4, ry + Math.min(rh, 11));
          }

          // BSL / SSL Institutional Liquidity Pool Dashed Lines
          const yBsl = this.toY(zones.bslLevel);
          if (yBsl !== null) {
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
            ctx.lineWidth = 1;
            ctx.moveTo(startZoneX, yBsl);
            ctx.lineTo(endZoneX, yBsl);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#fbbf24';
            ctx.fillText(`BSL LIQUIDITY ${zones.bslLevel.toFixed(dec)}`, startZoneX + 4, Math.max(12, yBsl - 4));
          }
          const ySsl = this.toY(zones.sslLevel);
          if (ySsl !== null) {
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
            ctx.lineWidth = 1;
            ctx.moveTo(startZoneX, ySsl);
            ctx.lineTo(endZoneX, ySsl);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#34d399';
            ctx.fillText(`SSL LIQUIDITY ${zones.sslLevel.toFixed(dec)}`, startZoneX + 4, Math.min(height - 6, ySsl + 11));
          }
        }

        // Top-Left Confluence Overlay HUD Badge directly on Canvas
        if (indOv.primarySignal) {
          const ps = indOv.primarySignal;
          const badge = `[${ps.calibratedStrategyCode}] ${ps.direction} • ${ps.grade} (${ps.confluenceScore}/100) • 2P WR ${ps.calibratedWinRatePct}% • RR 1:${ps.riskReward}`;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
          ctx.fillRect(8, 8, Math.min(width - 16, ctx.measureText(badge).width + 14), 18);
          ctx.fillStyle = ps.direction === 'BUY' ? '#34d399' : '#fb7185';
          ctx.fillText(badge, 14, 20);
        }
      }

      // 4. Interactive Trendline & Horizontal Drawings
      const allDrawings = [...(data.drawings || [])];
      if (data.inProgressDrawing) allDrawings.push(data.inProgressDrawing);
      for (const d of allDrawings) {
        if (d.type === 'horizontal') {
          const y = this.toY(d.startPrice);
          if (y === null) continue;
          ctx.beginPath();
          ctx.strokeStyle = d.color || '#f59e0b';
          ctx.lineWidth = 1.6;
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
          ctx.fillStyle = d.color || '#f59e0b';
          ctx.fillText(d.startPrice.toFixed(dec), width - 72, Math.max(12, y - 4));
        } else if (d.type === 'trendline') {
          const x1 = this.toX(d.startIndex, width);
          const y1 = this.toY(d.startPrice);
          const x2 = this.toX(d.endIndex ?? d.startIndex, width);
          const y2 = this.toY(d.endPrice ?? d.startPrice);
          if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
          ctx.beginPath();
          ctx.strokeStyle = d.color || '#06b6d4';
          ctx.lineWidth = 1.8;
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }

      ctx.restore();
    });
  }
}

class QriOverlayPaneView implements ISeriesPrimitivePaneView {
  private rendererInstance: QriOverlayPaneRenderer | null = null;

  public update(
    data: QriChartJsPluginData | null,
    geometry: ComputedOverlayGeometry,
    chart: IChartApi | null,
    series: ISeriesApi<SeriesType, Time> | null
  ): void {
    this.rendererInstance = new QriOverlayPaneRenderer(data, geometry, chart, series);
  }

  public zOrder(): 'normal' {
    return 'normal';
  }

  public renderer(): ISeriesPrimitivePaneRenderer | null {
    return this.rendererInstance;
  }
}

export class QriInstitutionalOverlayPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate?: () => void;
  private _data: QriChartJsPluginData | null = null;
  private _geometry: ComputedOverlayGeometry = {
    orderBlocks: [],
    fvgs: [],
    bosEvents: [],
    volumeProfile: null,
  };
  private readonly _paneView = new QriOverlayPaneView();

  public attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
    this.updateAllViews();
  }

  public detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = undefined;
  }

  public setData(data: QriChartJsPluginData): void {
    this._data = data;
    this._geometry = computeInstitutionalGeometry(data.candles);
    this.updateAllViews();
    this._requestUpdate?.();
  }

  public updateAllViews(): void {
    this._paneView.update(this._data, this._geometry, this._chart, this._series);
  }

  public paneViews(): readonly ISeriesPrimitivePaneView[] {
    return [this._paneView];
  }
}

export interface ManagedPriceLineSpec {
  id: string;
  price: number;
  title: string;
  color: string;
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: LineStyle;
}

/**
 * Synchronizes native Lightweight Charts `IPriceLine` handles without duplicate creations.
 */
export function syncNativePriceLines(
  series: ISeriesApi<SeriesType, Time> | null,
  lineMap: Map<string, IPriceLine>,
  specs: ManagedPriceLineSpec[]
): void {
  if (!series) return;
  const activeIds = new Set(specs.map((s) => s.id));

  for (const [id, line] of lineMap.entries()) {
    if (!activeIds.has(id)) {
      try {
        series.removePriceLine(line);
      } catch {}
      lineMap.delete(id);
    }
  }

  for (const spec of specs) {
    if (!Number.isFinite(spec.price) || spec.price <= 0) continue;
    const existing = lineMap.get(spec.id);
    const options = {
      price: spec.price,
      color: spec.color,
      lineWidth: spec.lineWidth ?? 2,
      lineStyle: spec.lineStyle ?? (0 as LineStyle),
      axisLabelVisible: true,
      title: spec.title,
    };
    if (existing) {
      existing.applyOptions(options);
    } else {
      const created = series.createPriceLine(options);
      lineMap.set(spec.id, created);
    }
  }
}

/**
 * Builds deduplicated single-target Trade Plan / Vision Setup native IPriceLine specs.
 */
export function buildSetupPriceLineSpecs(params: {
  strategyOverlay?: VisionStrategyChartOverlayState;
  indicatorOverlay?: IndicatorEngineOverlayState;
  tradePlan?: TradePlanOverlayState;
  showLevels?: boolean;
  liveBid?: number;
  liveAsk?: number;
}): ManagedPriceLineSpec[] {
  const { strategyOverlay, indicatorOverlay, tradePlan, showLevels = true, liveBid, liveAsk } = params;
  const specs: ManagedPriceLineSpec[] = [];

  if (
    typeof liveBid === 'number' &&
    typeof liveAsk === 'number' &&
    Number.isFinite(liveBid) &&
    Number.isFinite(liveAsk) &&
    liveBid > 0 &&
    liveAsk >= liveBid
  ) {
    specs.push(
      {
        id: 'live_bid',
        price: liveBid,
        title: 'BID',
        color: '#10b981',
        lineWidth: 1,
        lineStyle: 1 as LineStyle,
      },
      {
        id: 'live_ask',
        price: liveAsk,
        title: 'ASK',
        color: '#ef4444',
        lineWidth: 1,
        lineStyle: 1 as LineStyle,
      }
    );
  }

  if (!showLevels) return specs;

  const primary = strategyOverlay?.enabled ? strategyOverlay.setups?.[0] : undefined;
  if (indicatorOverlay?.enabled && indicatorOverlay.primarySignal) {
    const sig = indicatorOverlay.primarySignal;
    specs.push(
      {
        id: 'ind_entry',
        price: sig.entryPrice,
        title: `IND ENTRY (${sig.direction})`,
        color: '#a855f7',
        lineWidth: 2,
        lineStyle: 0 as LineStyle,
      },
      {
        id: 'ind_sl',
        price: sig.currentStopLoss,
        title: `IND SL${sig.lockedProfitR > 0 ? ` (+${sig.lockedProfitR}R)` : ''}`,
        color: '#f43f5e',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      },
      {
        id: 'ind_tp',
        price: sig.singleTarget,
        title: `IND TARGET (${sig.riskReward}R)`,
        color: '#10b981',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      }
    );
  }
  if (primary) {
    specs.push(
      {
        id: 'strategy_entry',
        price: primary.entryPrice,
        title: `${primary.isLocked ? '🔒' : ''}${primary.strategyId.toUpperCase()} ENTRY`,
        color: primary.direction === 'BUY' ? '#22d3ee' : '#f43f5e',
        lineWidth: 2,
        lineStyle: 0 as LineStyle,
      },
      {
        id: 'strategy_invalidation',
        price: primary.stopLoss,
        title: 'INVALIDATION (SL)',
        color: '#ef4444',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      },
      {
        id: 'strategy_target1',
        price: primary.target1,
        title: `TARGET (${primary.riskReward}R)`,
        color: '#10b981',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      }
    );
  } else if (strategyOverlay?.showEntryZone && strategyOverlay.activeEntryZone) {
    const ez = strategyOverlay.activeEntryZone;
    specs.push(
      {
        id: 'ez_entry',
        price: ez.entryTrigger,
        title: `ZONE ENTRY (${ez.category.toUpperCase()})`,
        color: ez.direction === 'BUY' ? '#22d3ee' : '#f43f5e',
        lineWidth: 2,
        lineStyle: 0 as LineStyle,
      },
      {
        id: 'ez_sl',
        price: ez.tightStopLoss,
        title: 'ZONE INVALIDATION',
        color: '#ef4444',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      },
      {
        id: 'ez_tp',
        price: ez.holdTarget1,
        title: `ZONE TARGET (${ez.riskReward}R)`,
        color: '#10b981',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      }
    );
  } else if (tradePlan?.enabled) {
    const planEntry = tradePlan.entryPrice || tradePlan.entryMin;
    if (planEntry && planEntry > 0) {
      specs.push({
        id: 'plan_entry',
        price: planEntry,
        title: 'AI ENTRY',
        color: '#06b6d4',
        lineWidth: 2,
        lineStyle: 0 as LineStyle,
      });
    }
    const slPrice = tradePlan.stopLoss || tradePlan.invalidationLevel;
    if (slPrice && slPrice > 0) {
      specs.push({
        id: 'plan_sl',
        price: slPrice,
        title: 'INVALIDATION (SL)',
        color: '#ef4444',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      });
    }
    if (tradePlan.target1 && tradePlan.target1 > 0) {
      specs.push({
        id: 'plan_tp',
        price: tradePlan.target1,
        title: 'TARGET',
        color: '#10b981',
        lineWidth: 2,
        lineStyle: 2 as LineStyle,
      });
    }
    (tradePlan.supports || []).slice(0, 2).forEach((s, idx) => {
      if (Number.isFinite(s) && s > 0) {
        specs.push({
          id: `plan_sup_${idx}`,
          price: s,
          title: `SUP ${idx + 1}`,
          color: 'rgba(16, 185, 129, 0.75)',
          lineWidth: 1,
          lineStyle: 1 as LineStyle,
        });
      }
    });
    (tradePlan.resistances || []).slice(0, 2).forEach((r, idx) => {
      if (Number.isFinite(r) && r > 0) {
        specs.push({
          id: `plan_res_${idx}`,
          price: r,
          title: `RES ${idx + 1}`,
          color: 'rgba(244, 63, 94, 0.75)',
          lineWidth: 1,
          lineStyle: 1 as LineStyle,
        });
      }
    });
  }

  return specs;
}
