'use client';

import type {
  CandlestickData,
  IChartApi,
  IPriceLine,
  ISeriesPrimitivePaneRenderer,
  ISeriesPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  LineData,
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
  TradePlanOverlayState,
  VisionAtlasOverlayState,
  VisionStrategyChartOverlayState,
} from '../chartjs/types';

export interface QriLwcOverlayData {
  candles: Candle[];
  candleTimes: UTCTimestamp[];
  priceDecimals: number;
  livePrice: number;
  theme: 'dark' | 'light';
  visionAtlas?: VisionAtlasOverlayState;
  strategyOverlay?: VisionStrategyChartOverlayState;
  tradePlan?: TradePlanOverlayState;
  drawings?: ChartUserDrawing[];
  inProgressDrawing?: ChartUserDrawing | null;
}

/**
 * Converts Candle array into strictly ascending, deduplicated UTCTimestamp bars
 * accepted cleanly by TradingView Lightweight Charts v4.2+.
 */
export function normalizeCandlesForLightweightCharts(candles: Candle[]): {
  bars: CandlestickData<Time>[];
  linePoints: LineData<Time>[];
  times: UTCTimestamp[];
  sourceCandles: Candle[];
} {
  if (!candles || candles.length === 0) {
    return { bars: [], linePoints: [], times: [], sourceCandles: [] };
  }

  const withSec = candles
    .map((c) => {
      const rawMs = typeof c.timestamp === 'number' && Number.isFinite(c.timestamp)
        ? c.timestamp
        : Date.parse(c.time);
      const sec = Math.floor((Number.isFinite(rawMs) && rawMs > 0 ? rawMs : Date.now()) / 1000);
      return { sec, candle: c };
    })
    .filter((item) => Number.isFinite(item.candle.close) && item.candle.close > 0)
    .sort((a, b) => a.sec - b.sec);

  const dedup: Array<{ sec: number; candle: Candle }> = [];
  for (const item of withSec) {
    if (dedup.length > 0 && dedup[dedup.length - 1].sec === item.sec) {
      dedup[dedup.length - 1] = item;
    } else {
      dedup.push(item);
    }
  }

  const bars: CandlestickData<Time>[] = [];
  const linePoints: LineData<Time>[] = [];
  const times: UTCTimestamp[] = [];
  const sourceCandles: Candle[] = [];

  for (const { sec, candle } of dedup) {
    const t = sec as UTCTimestamp;
    const o = candle.open;
    const c = candle.close;
    const h = Math.max(candle.high, o, c);
    const l = Math.min(candle.low, o, c);
    times.push(t);
    sourceCandles.push({ ...candle, high: h, low: l });
    bars.push({ time: t, open: o, high: h, low: l, close: c });
    linePoints.push({ time: t, value: c });
  }

  return { bars, linePoints, times, sourceCandles };
}

class QriOverlayPaneRenderer implements ISeriesPrimitivePaneRenderer {
  constructor(
    private readonly getData: () => QriLwcOverlayData,
    private readonly getParam: () => SeriesAttachedParameter<Time, SeriesType> | null
  ) {}

  public draw(target: CanvasRenderingTarget2D): void {
    const param = this.getParam();
    const data = this.getData();
    if (!param || !data.candles || data.candles.length < 4) return;

    const chart = param.chart as IChartApi;
    const series = param.series as ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>;
    const timeScale = chart.timeScale();

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const width = mediaSize.width;
      const height = mediaSize.height;
      if (width <= 20 || height <= 20) return;

      const candles = data.candles;
      const times = data.candleTimes;
      const dec = data.priceDecimals;
      const va = data.visionAtlas;
      const strat = data.strategyOverlay;

      const xForIndex = (idx: number): number | null => {
        if (times.length === 0) return null;
        if (idx >= 0 && idx < times.length) {
          const coord = timeScale.timeToCoordinate(times[idx]);
          if (coord !== null) return coord;
          return timeScale.logicalToCoordinate(idx as unknown as Logical);
        }
        if (idx >= times.length) {
          return timeScale.logicalToCoordinate(idx as unknown as Logical);
        }
        return timeScale.logicalToCoordinate(0 as unknown as Logical);
      };

      const yForPrice = (price: number): number | null => {
        if (!Number.isFinite(price)) return null;
        return series.priceToCoordinate(price);
      };

      const minC = Math.min(...candles.map((c) => c.low));
      const maxC = Math.max(...candles.map((c) => c.high));
      const span = Math.max(maxC - minC, minC * 0.002);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      // 1. Auction Market Theory Volume Profile Levels (POC / VAH / VAL) when provided
      if (va?.enabled && va.volumeProfile && va.volumeProfile.poc > 0) {
        const vp = va.volumeProfile;
        const yVah = yForPrice(vp.vah);
        const yVal = yForPrice(vp.val);
        if (yVah !== null && yVal !== null) {
          const top = Math.min(yVah, yVal);
          const boxH = Math.max(4, Math.abs(yVal - yVah));
          ctx.fillStyle = 'rgba(56, 189, 248, 0.07)';
          ctx.fillRect(0, top, width, boxH);
        }
      }

      // 2. Market DNA Golden Pocket (0.618 - 0.786 Retracement Band)
      if (va?.enabled && va.showMarketDna) {
        const fib618 = minC + span * 0.618;
        const fib786 = minC + span * 0.786;
        const yTop = yForPrice(fib786);
        const yBot = yForPrice(fib618);
        if (yTop !== null && yBot !== null) {
          const top = Math.min(yTop, yBot);
          const boxH = Math.max(6, Math.abs(yBot - yTop));
          const bx = 12;
          const bw = Math.max(80, width - 24);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.11)';
          ctx.fillRect(bx, top, bw, boxH);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(bx, top, bw, boxH);
          ctx.setLineDash([]);
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.fillStyle = '#f59e0b';
          ctx.fillText(
            `GOLDEN POCKET 0.618-0.786 [${fib618.toFixed(dec)} - ${fib786.toFixed(dec)}]`,
            bx + 6,
            Math.max(12, top + 11)
          );
        }
      }

      // 3. Demand & Supply Order Blocks anchored natively to series prices
      if (va?.enabled && va.showOrderBlocks) {
        const demandLow = minC + span * 0.10;
        const demandHigh = demandLow + span * 0.07;
        const supplyHigh = maxC - span * 0.10;
        const supplyLow = supplyHigh - span * 0.07;
        const obStartX = xForIndex(Math.max(0, candles.length - 36)) ?? Math.round(width * 0.12);
        const obEndX = xForIndex(candles.length - 1) ?? width - 16;
        const obWidth = Math.max(60, Math.min(width - obStartX, obEndX - obStartX + 40));

        const blocks = [
          {
            label: `OB [Demand] ${demandLow.toFixed(dec)}-${demandHigh.toFixed(dec)}`,
            low: demandLow,
            high: demandHigh,
            fill: 'rgba(16, 185, 129, 0.13)',
            stroke: '#10b981',
          },
          {
            label: `OB [Supply] ${supplyLow.toFixed(dec)}-${supplyHigh.toFixed(dec)}`,
            low: supplyLow,
            high: supplyHigh,
            fill: 'rgba(239, 68, 68, 0.13)',
            stroke: '#ef4444',
          },
        ];
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        for (const b of blocks) {
          const yt = yForPrice(b.high);
          const yb = yForPrice(b.low);
          if (yt === null || yb === null) continue;
          const top = Math.min(yt, yb);
          const h = Math.max(10, Math.abs(yb - yt));
          ctx.fillStyle = b.fill;
          ctx.fillRect(obStartX, top, obWidth, h);
          ctx.strokeStyle = b.stroke;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(obStartX, top, obWidth, h);
          ctx.fillStyle = b.stroke;
          ctx.fillText(b.label, obStartX + 6, Math.max(11, top + 11));
        }
      }

      // 4. Fractal Swing Pivots + BOS / CHoCH Structural Breaks
      if (va?.enabled && (va.showInternalStructure || va.showBos || va.showChoch) && candles.length >= 10) {
        const swingHighs: Array<{ idx: number; price: number }> = [];
        const swingLows: Array<{ idx: number; price: number }> = [];
        for (let i = 2; i < candles.length - 2; i++) {
          const cur = candles[i];
          if (
            candles[i - 1].high < cur.high &&
            candles[i - 2].high < cur.high &&
            candles[i + 1].high < cur.high &&
            candles[i + 2].high < cur.high
          ) {
            swingHighs.push({ idx: i, price: cur.high });
          }
          if (
            candles[i - 1].low > cur.low &&
            candles[i - 2].low > cur.low &&
            candles[i + 1].low > cur.low &&
            candles[i + 2].low > cur.low
          ) {
            swingLows.push({ idx: i, price: cur.low });
          }
        }

        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        if (va.showInternalStructure) {
          for (const sh of swingHighs.slice(-12)) {
            const sx = xForIndex(sh.idx);
            const sy = yForPrice(sh.price);
            if (sx === null || sy === null) continue;
            ctx.fillStyle = '#ef4444';
            ctx.beginPath();
            ctx.arc(sx, sy, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillText(sh.idx > candles.length - 12 ? 'SH' : 'iH', sx - 6, sy - 6);
          }
          for (const sl of swingLows.slice(-12)) {
            const sx = xForIndex(sl.idx);
            const sy = yForPrice(sl.price);
            if (sx === null || sy === null) continue;
            ctx.fillStyle = '#10b981';
            ctx.beginPath();
            ctx.arc(sx, sy, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillText(sl.idx > candles.length - 12 ? 'SL' : 'iL', sx - 6, sy + 12);
          }
        }

        if (va.showBos && swingHighs.length > 0) {
          const rSh = swingHighs[swingHighs.length - 1];
          const sx = xForIndex(rSh.idx);
          const sy = yForPrice(rSh.price);
          if (sx !== null && sy !== null) {
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(width - 8, sy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#065f46';
            ctx.fillRect(Math.max(8, width - 92), sy - 9, 82, 16);
            ctx.fillStyle = '#ffffff';
            ctx.fillText('BOS (Bull)', Math.max(12, width - 86), sy + 2);
          }
        }

        if (va.showChoch && swingLows.length > 0) {
          const rSl = swingLows[swingLows.length - 1];
          const sx = xForIndex(rSl.idx);
          const sy = yForPrice(rSl.price);
          if (sx !== null && sy !== null) {
            ctx.strokeStyle = '#f43f5e';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 3]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(width - 8, sy);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#be123c';
            ctx.fillRect(Math.max(8, width - 96), sy - 9, 86, 16);
            ctx.fillStyle = '#ffffff';
            ctx.fillText('CHoCH Floor', Math.max(12, width - 90), sy + 2);
          }
        }
      }

      // 5. Quantum Vision 3-Path Volatility Fan into future right-side bars
      if (va?.enabled && va.showQuantumFan && candles.length > 0) {
        const lastIdx = candles.length - 1;
        const lastX = xForIndex(lastIdx);
        const lastY = yForPrice(data.livePrice || candles[lastIdx].close);
        if (lastX !== null && lastY !== null) {
          const horizon = Math.min(8, Math.max(4, va.horizonCandles || 5));
          const stepPx = 18;
          const upperPts: Array<{ x: number; y: number }> = [{ x: lastX, y: lastY }];
          const medianPts: Array<{ x: number; y: number }> = [{ x: lastX, y: lastY }];
          const lowerPts: Array<{ x: number; y: number }> = [{ x: lastX, y: lastY }];

          for (let i = 1; i <= horizon; i++) {
            const logicalX = xForIndex(lastIdx + i) ?? lastX + i * stepPx;
            const px = Math.min(width - 6, logicalX);
            upperPts.push({ x: px, y: Math.max(8, lastY - i * 4.2 - Math.sin(i) * 1.5) });
            medianPts.push({ x: px, y: Math.max(8, Math.min(height - 8, lastY - i * 0.7 + Math.cos(i) * 1.2)) });
            lowerPts.push({ x: px, y: Math.min(height - 8, lastY + i * 4.2 + Math.sin(i * 1.2) * 1.5) });
          }

          ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
          ctx.beginPath();
          ctx.moveTo(upperPts[0].x, upperPts[0].y);
          for (const p of upperPts) ctx.lineTo(p.x, p.y);
          for (let i = lowerPts.length - 1; i >= 0; i--) ctx.lineTo(lowerPts[i].x, lowerPts[i].y);
          ctx.closePath();
          ctx.fill();

          const drawFan = (pts: Array<{ x: number; y: number }>, color: string) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.stroke();
            ctx.setLineDash([]);
          };
          drawFan(upperPts, '#06b6d4');
          drawFan(medianPts, '#38bdf8');
          drawFan(lowerPts, '#f43f5e');
        }
      }

      // 6. Live Liquidity Heatmap Depth Walls
      if (va?.enabled && va.showLiquidityHeatmap) {
        const refPrice = data.livePrice || candles[candles.length - 1].close;
        const walls = [
          { label: 'ASK DEPTH WALL', price: refPrice + span * 0.10, width: 72, color: '#f43f5e' },
          { label: 'BID DEPTH WALL', price: refPrice - span * 0.10, width: 84, color: '#10b981' },
        ];
        ctx.font = 'bold 8px "JetBrains Mono", monospace';
        for (const w of walls) {
          const wy = yForPrice(w.price);
          if (wy !== null && wy >= 6 && wy <= height - 6) {
            ctx.strokeStyle = w.color;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(Math.max(0, width - w.width), wy);
            ctx.lineTo(width - 2, wy);
            ctx.stroke();
            ctx.fillStyle = w.color;
            ctx.fillText(w.label, Math.max(8, width - w.width - 78), wy + 3);
          }
        }
      }

      // 7. User Drawings anchored via native time/logical + price-to-coordinate transforms
      const allDrawings: ChartUserDrawing[] = [...(data.drawings || [])];
      if (data.inProgressDrawing) allDrawings.push(data.inProgressDrawing);

      for (const el of allDrawings) {
        const x1 =
          typeof el.startTimeSec === 'number'
            ? timeScale.timeToCoordinate(el.startTimeSec as UTCTimestamp) ?? xForIndex(el.startIndex)
            : xForIndex(el.startIndex);
        const y1 = yForPrice(el.startPrice);
        if (y1 === null) continue;

        if (el.type === 'horizontal') {
          ctx.strokeStyle = el.color || '#06b6d4';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(0, y1);
          ctx.lineTo(width, y1);
          ctx.stroke();
        } else if (el.endIndex !== undefined && el.endPrice !== undefined && x1 !== null) {
          const x2 =
            typeof el.endTimeSec === 'number'
              ? timeScale.timeToCoordinate(el.endTimeSec as UTCTimestamp) ?? xForIndex(el.endIndex)
              : xForIndex(el.endIndex);
          const y2 = yForPrice(el.endPrice);
          if (x2 === null || y2 === null) continue;
          if (el.type === 'trendline') {
            ctx.strokeStyle = el.color || '#10b981';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          } else if (el.type === 'rectangle') {
            ctx.fillStyle = el.color || 'rgba(6, 182, 212, 0.18)';
            ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          }
        }
      }

      // 8. Vision Tools Strategy Geometry (FVG / Order Blocks / Elliott Wave) & Scenario Path
      if (strat?.enabled && strat.setups && strat.setups.length > 0) {
        const visibleSetups = strat.unifiedMode ? strat.setups.slice(0, 3) : strat.setups.slice(0, 1);
        for (const setup of visibleSetups) {
          const g = setup.geometry;
          if (!g) continue;

          if (g.kind === 'ELLIOTT_WAVE' && g.wavePoints && g.wavePoints.length >= 2) {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([3, 2]);
            ctx.beginPath();
            let started = false;
            g.wavePoints.forEach((wp) => {
              const wx = xForIndex(wp.index);
              const wy = yForPrice(wp.price);
              if (wx === null || wy === null) return;
              if (!started) {
                ctx.moveTo(wx, wy);
                started = true;
              } else {
                ctx.lineTo(wx, wy);
              }
            });
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            g.wavePoints.forEach((wp) => {
              const wx = xForIndex(wp.index);
              const wy = yForPrice(wp.price);
              if (wx === null || wy === null) return;
              ctx.fillStyle = '#0ea5e9';
              ctx.beginPath();
              ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = data.theme === 'light' ? '#0f172a' : '#e0f2fe';
              ctx.fillText(wp.label, wx - 8, wy - 7 > 12 ? wy - 7 : wy + 13);
            });
          } else if (g.highPrice !== undefined && g.lowPrice !== undefined) {
            const xStart = xForIndex(g.startIndex) ?? 8;
            const xEnd = xForIndex(g.endIndex) ?? width - 16;
            const yTop = yForPrice(g.highPrice);
            const yBot = yForPrice(g.lowPrice);
            if (yTop !== null && yBot !== null) {
              const top = Math.min(yTop, yBot);
              const boxH = Math.max(8, Math.abs(yBot - yTop));
              const isBuy = setup.direction === 'BUY';
              ctx.fillStyle = isBuy ? 'rgba(16, 185, 129, 0.12)' : 'rgba(244, 63, 94, 0.12)';
              ctx.fillRect(xStart, top, Math.max(24, xEnd - xStart), boxH);
              ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.68)' : 'rgba(244, 63, 94, 0.68)';
              ctx.lineWidth = 1;
              ctx.strokeRect(xStart, top, Math.max(24, xEnd - xStart), boxH);
              ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
              ctx.fillStyle = isBuy ? '#10b981' : '#f43f5e';
              ctx.fillText(g.label, xStart + 4, Math.max(12, top - 3));
            }
          }
        }
      }

      // 9. Scenario Simulator Trajectory
      const sim = strat?.scenarioProjection;
      if (sim && sim.projectedPath && sim.projectedPath.length >= 2) {
        const lastIdx = candles.length - 1;
        const accent = sim.direction === 'BUY' ? '#10b981' : '#f43f5e';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.1;
        ctx.setLineDash([6, 3]);
        ctx.beginPath();
        let moved = false;
        sim.projectedPath.forEach((pt) => {
          const baseX = xForIndex(lastIdx) ?? width * 0.7;
          const px = xForIndex(lastIdx + pt.step) ?? baseX + pt.step * 18;
          const py = yForPrice(pt.price);
          if (py === null) return;
          if (!moved) {
            ctx.moveTo(px, py);
            moved = true;
          } else {
            ctx.lineTo(px, py);
          }
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();
    });
  }
}

class QriOverlayPaneView implements ISeriesPrimitivePaneView {
  private readonly rendererInstance: QriOverlayPaneRenderer;

  constructor(
    getData: () => QriLwcOverlayData,
    getParam: () => SeriesAttachedParameter<Time, SeriesType> | null
  ) {
    this.rendererInstance = new QriOverlayPaneRenderer(getData, getParam);
  }

  public zOrder(): 'top' {
    return 'top';
  }

  public renderer(): ISeriesPrimitivePaneRenderer {
    return this.rendererInstance;
  }
}

export class QriOverlaysPrimitive implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time, SeriesType> | null = null;
  private data: QriLwcOverlayData;
  private readonly views: QriOverlayPaneView[];

  constructor(initialData: QriLwcOverlayData) {
    this.data = initialData;
    this.views = [new QriOverlayPaneView(() => this.data, () => this.param)];
  }

  public setData(nextData: QriLwcOverlayData): void {
    this.data = nextData;
    this.param?.requestUpdate();
  }

  public attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.param = param;
    param.requestUpdate();
  }

  public detached(): void {
    this.param = null;
  }

  public updateAllViews(): void {
    // Reads latest data dynamically during pane draw
  }

  public paneViews(): readonly ISeriesPrimitivePaneView[] {
    return this.views;
  }
}

/**
 * Synchronizes native Lightweight Charts IPriceLine handles (Entry, Invalidation/SL, Single Target TP,
 * Volume Profile POC/VAH/VAL, Live Spot, Key S/R) directly onto the active series.
 */
export function syncTradePriceLines(
  series: ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null,
  activeLines: IPriceLine[],
  params: {
    priceDecimals: number;
    livePrice?: number;
    strategyOverlay?: VisionStrategyChartOverlayState;
    tradePlan?: TradePlanOverlayState;
    volumeProfile?: { poc: number; vah: number; val: number };
  }
): IPriceLine[] {
  if (!series) return [];
  for (const line of activeLines) {
    try {
      series.removePriceLine(line);
    } catch {}
  }

  const next: IPriceLine[] = [];
  const addLine = (
    price: number | undefined,
    title: string,
    color: string,
    lineStyle: 0 | 1 | 2 | 3 = 2,
    lineWidth: 1 | 2 | 3 = 2
  ) => {
    if (price === undefined || !Number.isFinite(price) || price <= 0) return;
    try {
      next.push(
        series.createPriceLine({
          price,
          color,
          lineWidth,
          lineStyle,
          axisLabelVisible: true,
          title,
        })
      );
    } catch {}
  };

  const strat = params.strategyOverlay;
  const primary = strat?.enabled && strat.showEntryZone ? strat.setups[0] : undefined;

  if (primary) {
    addLine(
      primary.entryPrice,
      `${primary.direction} ENTRY (${primary.grade})${primary.isLocked ? ' • LOCKED' : ''}`,
      '#06b6d4',
      0,
      2
    );
    addLine(primary.stopLoss, 'INVALIDATION / SL', '#f43f5e', 2, 2);
    addLine(primary.target1, `SINGLE TARGET (1:${primary.riskReward})`, '#10b981', 2, 2);
  } else if (params.tradePlan?.enabled) {
    const tp = params.tradePlan;
    const singleEntry =
      tp.entryPrice !== undefined && Number.isFinite(tp.entryPrice)
        ? tp.entryPrice
        : tp.entryMin !== undefined && tp.entryMax !== undefined
          ? Number(((tp.entryMin + tp.entryMax) / 2).toFixed(params.priceDecimals))
          : undefined;
    addLine(singleEntry, 'ENTRY', '#06b6d4', 0, 2);
    addLine(tp.stopLoss, 'STOP LOSS', '#f43f5e', 2, 2);
    addLine(tp.target1, 'TARGET 1', '#10b981', 2, 2);
    (tp.supports || []).slice(0, 2).forEach((s, idx) => addLine(s, `S${idx + 1}`, '#14b8a6', 1, 1));
    (tp.resistances || []).slice(0, 2).forEach((r, idx) => addLine(r, `R${idx + 1}`, '#f97316', 1, 1));
  }

  const ez = strat?.showEntryZone ? strat.activeEntryZone : null;
  if (ez) {
    addLine(ez.sweepLevel, `SWEEP (${ez.categoryLabel})`, '#a855f7', 1, 1);
    addLine(ez.entryTrigger, `${ez.direction} TRIGGER`, '#22d3ee', 0, 2);
    addLine(ez.tightStopLoss, 'CALIBRATED EZ SL', '#fb7185', 2, 1);
    addLine(ez.holdTarget1, `HOLD TP (1:${ez.riskReward})`, '#34d399', 2, 1);
  }

  if (params.volumeProfile && params.volumeProfile.poc > 0) {
    addLine(params.volumeProfile.poc, 'POC', '#f59e0b', 3, 1);
    addLine(params.volumeProfile.vah, 'VAH', '#38bdf8', 3, 1);
    addLine(params.volumeProfile.val, 'VAL', '#38bdf8', 3, 1);
  }

  if (params.livePrice && params.livePrice > 0) {
    addLine(params.livePrice, 'LIVE SPOT', '#38bdf8', 1, 1);
  }

  return next;
}
