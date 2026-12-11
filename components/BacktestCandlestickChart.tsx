'use client';

import React, { useMemo, useState } from 'react';
import { Candle, CurrencyPair } from '@/lib/types';
import { calculateEMA } from '@/lib/indicators';
import { formatInstrumentPrice, getSymbolDecimals } from '@/lib/marketData';

export interface PlottedReplayTrade {
  scenarioName: string;
  barIndex: number;
  exitBarIndex?: number;
  action: 'BUY' | 'SELL' | 'NO_TRADE';
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio?: number;
  pnlUsd: number;
  outcome: 'WIN' | 'LOSS' | 'SCRATCH';
}

interface BacktestCandlestickChartProps {
  pair: CurrencyPair;
  tvSymbol: string;
  dataSource: string;
  candles: Candle[];
  scenarios: PlottedReplayTrade[];
  selectedTradeIndex?: number | null;
  onSelectTrade?: (scenarioIdx: number) => void;
}

export const BacktestCandlestickChart: React.FC<BacktestCandlestickChartProps> = ({
  pair,
  tvSymbol,
  dataSource,
  candles,
  scenarios,
  selectedTradeIndex = null,
  onSelectTrade,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const dec = getSymbolDecimals(pair);

  const visibleStart = Math.max(0, candles.length - 140);
  const displayBars = useMemo(() => candles.slice(visibleStart), [candles, visibleStart]);

  const closes = useMemo(() => displayBars.map((c) => c.close), [displayBars]);
  const ema20 = useMemo(() => (closes.length >= 2 ? calculateEMA(closes, 20) : []), [closes]);
  const ema50 = useMemo(() => (closes.length >= 2 ? calculateEMA(closes, 50) : []), [closes]);

  const executedTrades = useMemo(
    () =>
      scenarios
        .map((sc, originalIdx) => ({ ...sc, originalIdx }))
        .filter((sc) => sc.action === 'BUY' || sc.action === 'SELL'),
    [scenarios]
  );

  const focusedTrade =
    selectedTradeIndex !== null && scenarios[selectedTradeIndex] && scenarios[selectedTradeIndex].action !== 'NO_TRADE'
      ? { ...scenarios[selectedTradeIndex], originalIdx: selectedTradeIndex }
      : executedTrades[executedTrades.length - 1] || null;

  if (displayBars.length === 0) {
    return (
      <div className="h-[360px] flex items-center justify-center bg-terminal-950 border border-terminal-border rounded-xl text-xs font-mono text-slate-400">
        No historical candlestick bars loaded yet. Run Historical Replay above to plot TradingView OHLCV candlesticks.
      </div>
    );
  }

  const allValues = [
    ...displayBars.flatMap((b) => [b.high, b.low]),
    ...(focusedTrade ? [focusedTrade.stopLoss, focusedTrade.takeProfit, focusedTrade.entryPrice].filter((v) => v > 0) : []),
  ];
  const minRaw = Math.min(...allValues);
  const maxRaw = Math.max(...allValues);
  const padY = Math.max((maxRaw - minRaw) * 0.08, 1e-5);
  const yMin = minRaw - padY;
  const yMax = maxRaw + padY;
  const ySpan = Math.max(1e-6, yMax - yMin);

  const viewW = 960;
  const viewH = 380;
  const padL = 14;
  const padR = 82;
  const padT = 18;
  const padB = 26;
  const plotW = viewW - padL - padR;
  const plotH = viewH - padT - padB;
  const stepX = plotW / Math.max(1, displayBars.length);
  const bodyW = Math.max(2.5, Math.min(10, stepX * 0.64));

  const getX = (barIdxGlobal: number) => padL + (barIdxGlobal - visibleStart) * stepX + stepX / 2;
  const getY = (price: number) => padT + ((yMax - price) / ySpan) * plotH;

  const buildEmaPath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${(padL + i * stepX + stepX / 2).toFixed(1)} ${getY(v).toFixed(1)}`).join(' ');

  const activeBar = hoveredIdx !== null ? displayBars[hoveredIdx] : displayBars[displayBars.length - 1];

  return (
    <div className="bg-terminal-950 border border-terminal-border rounded-xl overflow-hidden shadow-lg font-mono">
      {/* TradingView-style OHLCV Inspector Strip */}
      <div className="px-3 py-2 bg-terminal-900 border-b border-terminal-border flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-bold text-white">{tvSymbol}</span>
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px]">
            {dataSource || 'TRADINGVIEW_YAHOO_OHLCV'}
          </span>
          {activeBar && (
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-300">
              <span className="text-slate-400">{activeBar.time}</span>
              <span>O <strong className="text-white">{formatInstrumentPrice(pair, activeBar.open)}</strong></span>
              <span>H <strong className="text-emerald-400">{formatInstrumentPrice(pair, activeBar.high)}</strong></span>
              <span>L <strong className="text-rose-400">{formatInstrumentPrice(pair, activeBar.low)}</strong></span>
              <span>C <strong className="text-cyan-300">{formatInstrumentPrice(pair, activeBar.close)}</strong></span>
              <span>Vol <strong className="text-amber-300">{activeBar.volume}</strong></span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 text-[10px]">
          <span className="text-cyan-400">— EMA 20</span>
          <span className="text-amber-400">— EMA 50</span>
          <span className="text-emerald-400">▲ BUY / TP</span>
          <span className="text-rose-400">▼ SELL / SL</span>
        </div>
      </div>

      {/* Candlestick SVG Canvas */}
      <div className="w-full overflow-hidden p-1.5">
        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          className="w-full h-[350px] select-none block"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Price Grid & Scale */}
          {[0.12, 0.31, 0.5, 0.69, 0.88].map((ratio) => {
            const y = padT + ratio * plotH;
            const px = yMax - ratio * ySpan;
            return (
              <g key={ratio}>
                <line x1={padL} y1={y} x2={viewW - padR} y2={y} stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
                <text x={viewW - padR + 6} y={y + 3} fill="#94a3b8" fontSize="10" fontFamily="monospace">
                  {px.toFixed(dec)}
                </text>
              </g>
            );
          })}

          {/* Focused Trade Structural Entry / SL / TP Zones */}
          {focusedTrade && focusedTrade.barIndex >= visibleStart && (() => {
            const xStart = Math.max(padL, getX(focusedTrade.barIndex));
            const xEnd = Math.min(viewW - padR, getX(focusedTrade.exitBarIndex ?? focusedTrade.barIndex + 8));
            const yEntry = getY(focusedTrade.entryPrice);
            const ySl = focusedTrade.stopLoss > 0 ? getY(focusedTrade.stopLoss) : yEntry;
            const yTp = focusedTrade.takeProfit > 0 ? getY(focusedTrade.takeProfit) : yEntry;
            return (
              <g opacity="0.9">
                {focusedTrade.takeProfit > 0 && (
                  <rect
                    x={xStart}
                    y={Math.min(yEntry, yTp)}
                    width={Math.max(18, xEnd - xStart)}
                    height={Math.max(2, Math.abs(yTp - yEntry))}
                    fill="rgba(16, 185, 129, 0.12)"
                  />
                )}
                {focusedTrade.stopLoss > 0 && (
                  <rect
                    x={xStart}
                    y={Math.min(yEntry, ySl)}
                    width={Math.max(18, xEnd - xStart)}
                    height={Math.max(2, Math.abs(ySl - yEntry))}
                    fill="rgba(244, 63, 94, 0.12)"
                  />
                )}
                <line x1={xStart} y1={yEntry} x2={xEnd + 18} y2={yEntry} stroke="#38bdf8" strokeDasharray="4 2" strokeWidth="1.2" />
                {focusedTrade.stopLoss > 0 && (
                  <line x1={xStart} y1={ySl} x2={xEnd + 18} y2={ySl} stroke="#f43f5e" strokeDasharray="4 2" strokeWidth="1.2" />
                )}
                {focusedTrade.takeProfit > 0 && (
                  <line x1={xStart} y1={yTp} x2={xEnd + 18} y2={yTp} stroke="#10b981" strokeDasharray="4 2" strokeWidth="1.2" />
                )}
              </g>
            );
          })()}

          {/* EMA Overlays */}
          {ema20.length >= 2 && <path d={buildEmaPath(ema20)} fill="none" stroke="#22d3ee" strokeWidth="1.35" opacity="0.85" />}
          {ema50.length >= 2 && <path d={buildEmaPath(ema50)} fill="none" stroke="#f59e0b" strokeWidth="1.35" opacity="0.85" />}

          {/* Candlesticks */}
          {displayBars.map((c, idx) => {
            const cx = padL + idx * stepX + stepX / 2;
            const yHigh = getY(c.high);
            const yLow = getY(c.low);
            const yOpen = getY(c.open);
            const yClose = getY(c.close);
            const bull = c.close >= c.open;
            const color = bull ? '#10b981' : '#f43f5e';
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(2, Math.abs(yClose - yOpen));
            const isHovered = hoveredIdx === idx;
            return (
              <g key={c.timestamp || idx} onMouseEnter={() => setHoveredIdx(idx)} className="cursor-crosshair">
                <rect x={cx - stepX / 2} y={padT} width={Math.max(4, stepX)} height={plotH} fill="transparent" />
                {isHovered && (
                  <line x1={cx} y1={padT} x2={cx} y2={padT + plotH} stroke="#334155" strokeDasharray="2 2" strokeWidth="1" />
                )}
                <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.2" />
                <rect x={cx - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} rx="0.5" />
              </g>
            );
          })}

          {/* Executed Backtest Entry & Outcome Markers */}
          {executedTrades.map((tr) => {
            if (tr.barIndex < visibleStart || tr.barIndex >= candles.length) return null;
            const bar = candles[tr.barIndex];
            const cx = getX(tr.barIndex);
            const isBuy = tr.action === 'BUY';
            const yPos = isBuy ? Math.min(viewH - padB - 10, getY(bar.low) + 14) : Math.max(padT + 12, getY(bar.high) - 12);
            const badgeColor = tr.outcome === 'WIN' ? '#10b981' : tr.outcome === 'LOSS' ? '#f43f5e' : '#eab308';
            const isSelected = focusedTrade?.originalIdx === tr.originalIdx;
            return (
              <g
                key={`${tr.originalIdx}-${tr.barIndex}`}
                className="cursor-pointer"
                onClick={() => onSelectTrade?.(tr.originalIdx)}
              >
                <circle cx={cx} cy={getY(tr.entryPrice)} r={isSelected ? 4.5 : 3} fill={badgeColor} stroke="#0f172a" strokeWidth="1.2" />
                <text
                  x={cx}
                  y={yPos}
                  textAnchor="middle"
                  fill={isBuy ? '#34d399' : '#fb7185'}
                  fontSize="11"
                  fontWeight="bold"
                >
                  {isBuy ? '▲' : '▼'}
                </text>
              </g>
            );
          })}

          {/* Bottom Time Labels */}
          {[0, 0.25, 0.5, 0.75, 0.99].map((ratio) => {
            const idx = Math.min(displayBars.length - 1, Math.floor(ratio * (displayBars.length - 1)));
            const bar = displayBars[idx];
            if (!bar) return null;
            const cx = padL + idx * stepX + stepX / 2;
            const label = bar.time.length > 16 ? bar.time.slice(11, 16) : bar.time.slice(0, 12);
            return (
              <text key={ratio} x={cx} y={viewH - 8} textAnchor="middle" fill="#64748b" fontSize="9" fontFamily="monospace">
                {label}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
