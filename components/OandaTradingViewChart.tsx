'use client';

import React, { useEffect, useRef, useState, memo } from 'react';
import { Candle, CurrencyPair, TimeFrame } from '@/lib/types';
import { OANDA_TRADINGVIEW_MAP, getSymbolDecimals, formatInstrumentPrice } from '@/lib/marketData';
import { calculateEMA } from '@/lib/indicators';
import { AlertCircle, RefreshCw } from 'lucide-react';

export interface OandaTradingViewChartProps {
  symbol: CurrencyPair;
  timeframe?: TimeFrame | string;
  candles?: Candle[];
  theme?: 'dark' | 'light';
  height?: number;
  containerIdPrefix?: string;
}

const getTimeframeInterval = (tf?: string): string => {
  if (!tf) return '60';
  const lower = tf.toLowerCase();
  if (lower === '1m') return '1';
  if (lower === '5m') return '5';
  if (lower === '15m') return '15';
  if (lower === '30m') return '30';
  if (lower === '1h') return '60';
  if (lower === '4h') return '240';
  if (lower === '1d') return 'D';
  if (lower === '1w') return 'W';
  return '60';
};

function OandaTradingViewChartComponent({
  symbol,
  timeframe = '1h',
  candles = [],
  theme = 'dark',
  height = 460,
  containerIdPrefix = 'oanda',
}: OandaTradingViewChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [retryNonce, setRetryNonce] = useState(0);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const tvSymbol = OANDA_TRADINGVIEW_MAP[symbol] || 'OANDA:EURUSD';
  const isNseBlockedByTvWidget = tvSymbol.startsWith('NSE:');
  const interval = getTimeframeInterval(timeframe);

  useEffect(() => {
    if (isNseBlockedByTvWidget) {
      setIsLoading(false);
      setLoadError(false);
      return;
    }
    let isMounted = true;
    setIsLoading(true);
    setLoadError(false);

    if (!containerRef.current) return;

    // Clear previous widget safely
    containerRef.current.innerHTML = '';

    const initWidget = () => {
      if (!isMounted || !containerRef.current) return;
      try {
        if (typeof (window as any).TradingView !== 'undefined') {
          const detectedTimezone =
            typeof Intl !== 'undefined'
              ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC'
              : 'Etc/UTC';
          new (window as any).TradingView.widget({
            autosize: true,
            symbol: tvSymbol,
            interval: interval,
            timezone: detectedTimezone,
            theme: theme === 'light' ? 'light' : 'dark',
            style: '1',
            locale: 'en',
            toolbar_bg: theme === 'light' ? '#f8fafc' : '#090d16',
            enable_publishing: false,
            allow_symbol_change: true,
            container_id: containerRef.current.id,
            hide_side_toolbar: false,
            studies: [
              'RSI@tv-basicstudies',
              'MASimple@tv-basicstudies',
              'BollingerBands@tv-basicstudies',
            ],
          });
          setIsLoading(false);
        } else {
          setLoadError(true);
          setIsLoading(false);
        }
      } catch (err) {
        if (isMounted) {
          setLoadError(true);
          setIsLoading(false);
        }
      }
    };

    // Check if script is already present
    const existingScript = document.getElementById('tradingview-widget-script');
    if (existingScript && typeof (window as any).TradingView !== 'undefined') {
      initWidget();
    } else {
      const script = document.createElement('script');
      script.id = 'tradingview-widget-script';
      script.src = 'https://s3.tradingview.com/tv.js';
      script.type = 'text/javascript';
      script.async = true;
      script.onload = () => {
        initWidget();
      };
      script.onerror = () => {
        if (isMounted) {
          setLoadError(true);
          setIsLoading(false);
        }
      };
      document.head.appendChild(script);
    }

    return () => {
      isMounted = false;
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [tvSymbol, theme, interval, retryNonce]);

  const sanitizedId = `tv_widget_${containerIdPrefix}_${tvSymbol.replace(/[^a-zA-Z0-9]/g, '_')}`;

  const handleRetry = () => {
    setLoadError(false);
    setIsLoading(true);
    setRetryNonce(prev => prev + 1);
  };

  const isEmbeddedVision = containerIdPrefix === 'vision';
  const decimals = getSymbolDecimals(symbol);
  const safeBars = candles && candles.length > 0 ? candles : [];
  const latestBar = safeBars.length > 0 ? safeBars[safeBars.length - 1] : null;
  const activeBar = hoveredIdx !== null && safeBars[hoveredIdx] ? safeBars[hoveredIdx] : latestBar;

  const renderNseLiveChart = () => {
    const viewW = 860;
    const viewH = Math.max(300, height - 38);
    const padL = 16;
    const padR = 78;
    const padT = 22;
    const padB = 28;
    const plotW = viewW - padL - padR;
    const plotH = viewH - padT - padB;
    const displayBars = safeBars.slice(-80);
    const highs = displayBars.map((c) => c.high);
    const lows = displayBars.map((c) => c.low);
    const minP = highs.length > 0 ? Math.min(...lows) : 0;
    const maxP = highs.length > 0 ? Math.max(...highs) : 1;
    const span = Math.max(Math.pow(10, -decimals) * 10, maxP - minP);
    const yMin = minP - span * 0.08;
    const yMax = maxP + span * 0.08;
    const ySpan = Math.max(1e-6, yMax - yMin);
    const getY = (p: number) => padT + ((yMax - p) / ySpan) * plotH;
    const closes = displayBars.map((c) => c.close);
    const ema20 = closes.length >= 2 ? calculateEMA(closes, Math.min(20, closes.length)) : [];
    const ema50 = closes.length >= 2 ? calculateEMA(closes, Math.min(50, closes.length)) : [];
    const stepX = displayBars.length > 0 ? plotW / displayBars.length : plotW;
    const bodyW = Math.max(3, Math.min(12, stepX * 0.65));

    const buildPath = (arr: number[]) =>
      arr
        .map((val, idx) => `${idx === 0 ? 'M' : 'L'} ${padL + idx * stepX + stepX / 2} ${getY(val)}`)
        .join(' ');

    const isLight = theme === 'light';
    const lastClose = latestBar?.close ?? 0;

    return (
      <div className={`relative w-full ${isLight ? 'bg-white text-slate-900' : 'bg-[#0b101b] text-slate-100'}`}>
        {/* NSE OHLCV Live Header Strip */}
        <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b text-[11px] font-mono ${
          isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-[#101726] border-terminal-border/70 text-slate-300'
        }`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-orange-400">{symbol}</span>
            <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-500/30 text-[10px] font-bold">
              NSE LIVE OHLCV
            </span>
            {activeBar && (
              <span className="flex items-center gap-2 text-[10px]">
                <span>O <strong className={isLight ? 'text-slate-900' : 'text-white'}>{formatInstrumentPrice(symbol, activeBar.open)}</strong></span>
                <span>H <strong className="text-emerald-400">{formatInstrumentPrice(symbol, activeBar.high)}</strong></span>
                <span>L <strong className="text-rose-400">{formatInstrumentPrice(symbol, activeBar.low)}</strong></span>
                <span>C <strong className={isLight ? 'text-slate-900' : 'text-white'}>{formatInstrumentPrice(symbol, activeBar.close)}</strong></span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            <span className="text-cyan-400">EMA 20</span>
            <span className="text-amber-400">EMA 50</span>
            <span className="text-slate-500">• {displayBars.length} bars</span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          style={{ height: `${height - 38}px` }}
          className="w-full select-none block"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Price Gridlines */}
          {[0.15, 0.35, 0.55, 0.75, 0.9].map((ratio) => {
            const y = padT + ratio * plotH;
            const px = yMax - ratio * ySpan;
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  y1={y}
                  x2={viewW - padR}
                  y2={y}
                  stroke={isLight ? '#e2e8f0' : '#1e293b'}
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text
                  x={viewW - padR + 6}
                  y={y + 3}
                  fill={isLight ? '#475569' : '#94a3b8'}
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {px.toFixed(decimals)}
                </text>
              </g>
            );
          })}

          {/* EMA Overlays */}
          {ema20.length >= 2 && (
            <path d={buildPath(ema20)} fill="none" stroke="#22d3ee" strokeWidth="1.5" opacity="0.85" />
          )}
          {ema50.length >= 2 && (
            <path d={buildPath(ema50)} fill="none" stroke="#f59e0b" strokeWidth="1.5" opacity="0.85" />
          )}

          {/* Live Candlesticks */}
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
            return (
              <g
                key={c.timestamp || idx}
                onMouseEnter={() => setHoveredIdx(idx)}
                className="cursor-crosshair"
              >
                <rect
                  x={cx - stepX / 2}
                  y={padT}
                  width={Math.max(4, stepX)}
                  height={plotH}
                  fill="transparent"
                />
                <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.25" />
                <rect
                  x={cx - bodyW / 2}
                  y={bodyTop}
                  width={bodyW}
                  height={bodyH}
                  fill={color}
                  rx="0.5"
                />
              </g>
            );
          })}

          {/* Live Current Spot Price Horizontal Line & Scale Tag */}
          {lastClose > 0 && (
            <g>
              <line
                x1={padL}
                y1={getY(lastClose)}
                x2={viewW - padR}
                y2={getY(lastClose)}
                stroke="#38bdf8"
                strokeDasharray="4 3"
                strokeWidth="1.25"
              />
              <rect
                x={viewW - padR + 2}
                y={getY(lastClose) - 9}
                width={padR - 6}
                height={18}
                rx="3"
                fill="#0284c7"
              />
              <text
                x={viewW - padR + 6}
                y={getY(lastClose) + 4}
                fill="#ffffff"
                fontSize="10"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {lastClose.toFixed(decimals)}
              </text>
            </g>
          )}
        </svg>
      </div>
    );
  };

  return (
    <div className={`w-full overflow-hidden ${
      isEmbeddedVision ? 'bg-transparent' : 'bg-terminal-950 rounded-xl border border-terminal-border/80 shadow-xl'
    }`}>
      {!isEmbeddedVision && (
        <div className="flex flex-wrap items-center justify-between px-3 py-1.5 bg-terminal-900 border-b border-terminal-border text-xs font-mono gap-1">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-white font-bold text-[11px] sm:text-xs">
              {isNseBlockedByTvWidget ? 'TRADINGVIEW INDIA / YAHOO NSE LIVE FEED' : 'OANDA / TRADINGVIEW LIVE FEED'}
            </span>
            <span className="text-slate-400 text-[10px] sm:text-[11px] hidden xs:inline">• {tvSymbol}</span>
            <span className="px-1.5 py-0.2 rounded bg-terminal-800 text-cyan-300 text-[10px] font-bold border border-terminal-border">
              {timeframe.toUpperCase()}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[9px] sm:text-[10px] text-cyan-400 uppercase tracking-widest flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
              STREAMING
            </span>
          </div>
        </div>
      )}

      {isNseBlockedByTvWidget ? (
        renderNseLiveChart()
      ) : loadError ? (
        <div className="h-72 sm:h-[460px] flex flex-col items-center justify-center p-6 text-center text-xs font-mono text-slate-400 space-y-3">
          <AlertCircle className="w-8 h-8 text-amber-400" />
          <p className="max-w-md text-slate-300">
            External TradingView widget is unable to connect (offline or blocked by ad-blocker). 
            You can still switch to the algorithmic <strong className="text-indigo-400">Apex Swarm Matrix</strong> chart above.
          </p>
          <button
            onClick={handleRetry}
            className="px-3 py-1.5 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-cyan-400 border border-terminal-border flex items-center gap-1.5 font-bold transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Loading Widget</span>
          </button>
        </div>
      ) : (
        <div
          id={sanitizedId}
          ref={containerRef}
          style={{ height: `${height}px` }}
          className="w-full min-h-[320px] sm:min-h-[460px]"
        />
      )}
    </div>
  );
}

export const OandaTradingViewChart = memo(OandaTradingViewChartComponent);
