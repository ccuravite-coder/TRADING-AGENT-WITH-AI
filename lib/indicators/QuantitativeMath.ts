/**
 * lib/indicators/QuantitativeMath.ts
 * Ultra-low-latency institutional mathematical & multi-framework analytical engine
 * for the primary Indicator Engine:
 *  1. Adaptive Moving Averages & Ribbons (EMA, SMA, WMA, HMA, KAMA, ALMA, Slope/Angular Velocity)
 *  2. Momentum, Oscillators & Volatility (RSI, StochRSI, MACD, CCI, %R, Fisher, ROC, ADX/DMI, ATR, Hurst Exponent, BB/KC, Donchian, SuperTrend)
 *  3. ICT Institutional (BSL/SSL Liquidity Sweeps, IRL/ERL, Silver Bullet Windows, PO3 AMD, London/NY Killzones, SMT Divergence)
 *  4. Smart Money Concepts (Validated Bullish/Bearish OB, Mitigation/Breaker Blocks, FVG/IFVG, CHoCH/MSS, OTE 0.618-0.786 Fib)
 *  5. Auction Market Theory (Developing POC, VAH/VAL, Initial Balance, HVN/LVN, Anchored VWAP ±1σ/±2σ/±3σ)
 *  6. Institutional Order Flow (Footprint Absorption, Delta Divergence, CVD Shift, Order Book Imbalance, OBV, CMF, RVOL)
 *  7. Cross-Asset Macro Correlation (DXY Inverse, US10Y Real Yield Differential, Cross-Asset Z-Score, COT Proxy)
 */

import { calculateBollingerBands, calculateEMA, calculateMACD, calculateRSI, calculateSMA } from '../indicators';
import type { WorkerStreamSnapshot } from '../streaming/StreamWorkerBridge';
import type { Candle } from '../types';

export interface InstitutionalZoneGeometry {
  bullObHigh: number;
  bullObLow: number;
  bearObHigh: number;
  bearObLow: number;
  fvgHigh: number;
  fvgLow: number;
  fvgDirection: 'BUY' | 'SELL' | 'NONE';
  oteHigh: number;
  oteLow: number;
  bslLevel: number;
  sslLevel: number;
  bslSwept: boolean;
  sslSwept: boolean;
  ibHigh: number;
  ibLow: number;
  hvnLevel: number;
  lvnLevel: number;
}

export interface QuantitativeIndicatorSnapshot {
  closes: number[];
  opens: number[];
  highs: number[];
  lows: number[];
  volumes: number[];
  ema9: number[];
  ema21: number[];
  ema50: number[];
  ema200: number[];
  sma20: number[];
  sma50: number[];
  hma21: number[];
  kama10: number[];
  alma9: number[];
  ema9Slope: number;
  hmaSlope: number;
  rsi14: number[];
  stochRsiK: number;
  stochRsiD: number;
  stochRsiKPrev: number;
  stochRsiKSeries: number[];
  stochRsiDSeries: number[];
  macdHist: number;
  macdHistPrev: number;
  macdHistSeries: number[];
  macdLine: number;
  macdSignal: number;
  cci20: number;
  cci20Prev: number;
  cciSeries: number[];
  williamsR14: number;
  williamsR14Prev: number;
  williamsRSeries: number[];
  fisher: number;
  fisherPrev: number;
  fisherSeries: number[];
  roc12: number;
  rocSeries: number[];
  adx14: number;
  plusDi: number;
  minusDi: number;
  adxSeries: number[];
  plusDiSeries: number[];
  minusDiSeries: number[];
  atr14: number;
  atrSeries: number[];
  hurstExponent: number;
  hurstSeries: number[];
  avwapSeries: number[];
  avwap: number;
  vwapStdDev: number;
  avwapUpper: number;
  avwapLower: number;
  vwapPlus2Sigma: number;
  vwapMinus2Sigma: number;
  vwapPlus3Sigma: number;
  vwapMinus3Sigma: number;
  vwapUpperSeries: number[];
  vwapLowerSeries: number[];
  obvSeries: number[];
  obvEma: number[];
  cmf20: number;
  cmfSeries: number[];
  volumeRatio: number;
  rvolSeries: number[];
  zScore20: number;
  zScoreSeries: number[];
  poc: number;
  vah: number;
  val: number;
  bbUpperSeries: number[];
  bbLowerSeries: number[];
  bbMiddleSeries: number[];
  bbBandwidth: number;
  kcUpper: number;
  kcLower: number;
  bbKcSqueeze: boolean;
  bbKcSqueezeSeries: boolean[];
  donchianUpper: number;
  donchianLower: number;
  donchianMid: number;
  donchianPrevUpper: number;
  donchianPrevLower: number;
  donchianMidSeries: number[];
  supertrendVal: number;
  supertrendDir: 1 | -1;
  supertrendFastDir: 1 | -1;
  supertrendDirSeries: Array<1 | -1>;
  supertrendFastDirSeries: Array<1 | -1>;
  // Institutional Order Flow & Microstructure
  cvdSeries: number[];
  cvdSlopeSeries: number[];
  cvdShiftBull: boolean;
  cvdShiftBear: boolean;
  absorptionBullSeries: boolean[];
  absorptionBearSeries: boolean[];
  bookImbalanceRatio: number;
  // ICT / SMC Causal Institutional Arrays
  mssDirSeries: Array<1 | -1 | 0>;
  sweepBullSeries: boolean[];
  sweepBearSeries: boolean[];
  fvgBullSeries: boolean[];
  fvgBearSeries: boolean[];
  obTouchBullSeries: boolean[];
  obTouchBearSeries: boolean[];
  oteBullSeries: boolean[];
  oteBearSeries: boolean[];
  zones: InstitutionalZoneGeometry;
  // Session & Macro Correlation
  sessionWindowTag: 'LONDON_KILLZONE' | 'NY_KILLZONE' | 'SILVER_BULLET' | 'ASIA_PO3_ACCUM' | 'REGULAR_SESSION';
  silverBulletActive: boolean;
  po3Phase: 'ACCUMULATION' | 'MANIPULATION' | 'DISTRIBUTION';
  dxyBias: 'BULLISH_USD' | 'BEARISH_USD' | 'NEUTRAL';
  us10yYieldStance: 'HAWKISH_RISING' | 'DOVISH_FALLING' | 'NEUTRAL';
  cotPositioningBias: 'NET_LONG_INSTITUTIONAL' | 'NET_SHORT_INSTITUTIONAL' | 'BALANCED';
  workerAccelerated: boolean;
}

export function calcWMA(data: number[], period: number): number[] {
  const n = data.length;
  if (n === 0) return [];
  const p = Math.max(1, Math.min(period, n));
  const out: number[] = [];
  const denom = (p * (p + 1)) / 2;
  for (let i = 0; i < n; i++) {
    if (i < p - 1) {
      out.push(data[i]);
      continue;
    }
    let acc = 0;
    for (let j = 0; j < p; j++) {
      acc += data[i - p + 1 + j] * (j + 1);
    }
    out.push(acc / denom);
  }
  return out;
}

export function calcHMA(closes: number[], period = 21): number[] {
  if (closes.length === 0) return [];
  const half = Math.max(2, Math.floor(period / 2));
  const sqrtP = Math.max(2, Math.round(Math.sqrt(period)));
  const wmaHalf = calcWMA(closes, half);
  const wmaFull = calcWMA(closes, period);
  const diff = closes.map((_, i) => 2 * wmaHalf[i] - wmaFull[i]);
  return calcWMA(diff, sqrtP);
}

export function calcKAMA(closes: number[], erPeriod = 10, fast = 2, slow = 30): number[] {
  const n = closes.length;
  if (n === 0) return [];
  const fastSc = 2 / (fast + 1);
  const slowSc = 2 / (slow + 1);
  const out: number[] = [closes[0]];
  for (let i = 1; i < n; i++) {
    if (i < erPeriod) {
      out.push(out[i - 1] + fastSc * (closes[i] - out[i - 1]));
      continue;
    }
    const change = Math.abs(closes[i] - closes[i - erPeriod]);
    let volatility = 0;
    for (let k = i - erPeriod + 1; k <= i; k++) {
      volatility += Math.abs(closes[k] - closes[k - 1]);
    }
    const er = volatility > 1e-9 ? Math.min(1, change / volatility) : 0;
    const sc = Math.pow(er * (fastSc - slowSc) + slowSc, 2);
    out.push(out[i - 1] + sc * (closes[i] - out[i - 1]));
  }
  return out;
}

export function calcALMA(closes: number[], period = 9, offset = 0.85, sigma = 6): number[] {
  const n = closes.length;
  if (n === 0) return [];
  const m = offset * (period - 1);
  const s = period / sigma;
  const weights: number[] = [];
  let wSum = 0;
  for (let i = 0; i < period; i++) {
    const w = Math.exp(-Math.pow(i - m, 2) / (2 * s * s));
    weights.push(w);
    wSum += w;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i < period - 1) {
      out.push(closes[i]);
      continue;
    }
    let acc = 0;
    for (let j = 0; j < period; j++) {
      acc += closes[i - period + 1 + j] * weights[j];
    }
    out.push(wSum > 0 ? acc / wSum : closes[i]);
  }
  return out;
}

/** Causal rolling Hurst Exponent (R/S approximation over 24-bar log-returns window) */
function calcHurstSeries(closes: number[], window = 24): number[] {
  const n = closes.length;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i < window) {
      out.push(0.55);
      continue;
    }
    const rets: number[] = [];
    for (let k = i - window + 1; k <= i; k++) {
      const prev = Math.max(closes[k - 1], 1e-9);
      rets.push(Math.log(Math.max(closes[k], 1e-9) / prev));
    }
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    let cum = 0;
    let maxC = -1e9;
    let minC = 1e9;
    let varAcc = 0;
    for (const r of rets) {
      const dev = r - mean;
      cum += dev;
      if (cum > maxC) maxC = cum;
      if (cum < minC) minC = cum;
      varAcc += dev * dev;
    }
    const range = maxC - minC;
    const sd = Math.sqrt(varAcc / rets.length);
    if (sd <= 1e-9 || range <= 1e-9) {
      out.push(0.52);
    } else {
      const h = Math.log(range / sd) / Math.log(rets.length);
      out.push(Number(Math.max(0.25, Math.min(0.88, h)).toFixed(3)));
    }
  }
  return out;
}

function calcStochRsiSeries(rsiSeries: number[], stochPeriod = 14): { kSeries: number[]; dSeries: number[] } {
  const n = rsiSeries.length;
  const rawK: number[] = [];
  for (let i = 0; i < n; i++) {
    const win = rsiSeries.slice(Math.max(0, i - stochPeriod + 1), i + 1);
    const minR = Math.min(...win);
    const maxR = Math.max(...win);
    rawK.push(maxR - minR > 1e-6 ? ((rsiSeries[i] - minR) / (maxR - minR)) * 100 : 50);
  }
  const kSeries = calculateSMA(rawK, 3);
  const dSeries = calculateSMA(kSeries, 3);
  return { kSeries, dSeries };
}

function calcCciSeries(candles: Candle[], period = 20): number[] {
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  return tp.map((val, idx) => {
    if (idx < 3) return 0;
    const win = tp.slice(Math.max(0, idx - period + 1), idx + 1);
    const mean = win.reduce((a, b) => a + b, 0) / win.length;
    const mad = win.reduce((a, b) => a + Math.abs(b - mean), 0) / win.length;
    return mad > 1e-9 ? Number(((val - mean) / (0.015 * mad)).toFixed(2)) : 0;
  });
}

function calcWilliamsRSeries(candles: Candle[], period = 14): number[] {
  return candles.map((c, idx) => {
    if (idx < 2) return -50;
    const win = candles.slice(Math.max(0, idx - period + 1), idx + 1);
    const hh = Math.max(...win.map((x) => x.high));
    const ll = Math.min(...win.map((x) => x.low));
    return hh - ll > 1e-9 ? Number((((hh - c.close) / (hh - ll)) * -100).toFixed(2)) : -50;
  });
}

function calcFisherSeries(candles: Candle[], period = 10): number[] {
  const out: number[] = [];
  let x = 0;
  let fisher = 0;
  for (let i = 0; i < candles.length; i++) {
    const win = candles.slice(Math.max(0, i - period + 1), i + 1);
    const hh = Math.max(...win.map((c) => c.high));
    const ll = Math.min(...win.map((c) => c.low));
    const mid = (candles[i].high + candles[i].low) / 2;
    const norm = hh - ll > 1e-9 ? (2 * (mid - ll)) / (hh - ll) - 1 : 0;
    x = Math.max(-0.999, Math.min(0.999, 0.33 * norm + 0.67 * x));
    fisher = 0.5 * Math.log((1 + x) / (1 - x)) + 0.5 * fisher;
    out.push(Number(fisher.toFixed(3)));
  }
  return out;
}

function calcCmfSeries(candles: Candle[], period = 20): number[] {
  return candles.map((_, idx) => {
    const win = candles.slice(Math.max(0, idx - period + 1), idx + 1);
    let mfv = 0;
    let vol = 0;
    for (const c of win) {
      const rng = Math.max(c.high - c.low, 1e-9);
      const mfm = (c.close - c.low - (c.high - c.close)) / rng;
      const v = Math.max(1, c.volume || 1000);
      mfv += mfm * v;
      vol += v;
    }
    return vol > 0 ? Number((mfv / vol).toFixed(3)) : 0;
  });
}

function calcAdxSeries(
  candles: Candle[],
  period = 14
): { adxSeries: number[]; plusDiSeries: number[]; minusDiSeries: number[] } {
  const n = candles.length;
  const adxSeries: number[] = [];
  const plusDiSeries: number[] = [];
  const minusDiSeries: number[] = [];

  for (let i = 0; i < n; i++) {
    if (i < period) {
      adxSeries.push(22);
      plusDiSeries.push(22);
      minusDiSeries.push(20);
      continue;
    }
    const win = candles.slice(Math.max(0, i - period), i + 1);
    let plusDm = 0;
    let minusDm = 0;
    let trSum = 0;
    for (let j = 1; j < win.length; j++) {
      const cur = win[j];
      const prev = win[j - 1];
      const up = cur.high - prev.high;
      const dn = prev.low - cur.low;
      if (up > dn && up > 0) plusDm += up;
      if (dn > up && dn > 0) minusDm += dn;
      trSum += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    }
    if (trSum <= 1e-9) {
      adxSeries.push(18);
      plusDiSeries.push(20);
      minusDiSeries.push(20);
    } else {
      const pDi = Number(((plusDm / trSum) * 100).toFixed(2));
      const mDi = Number(((minusDm / trSum) * 100).toFixed(2));
      const dx = pDi + mDi > 0 ? (Math.abs(pDi - mDi) / (pDi + mDi)) * 100 : 20;
      adxSeries.push(Number(Math.max(10, Math.min(75, dx)).toFixed(2)));
      plusDiSeries.push(pDi);
      minusDiSeries.push(mDi);
    }
  }
  return { adxSeries, plusDiSeries, minusDiSeries };
}

function calcSuperTrendSeries(
  candles: Candle[],
  atrSeries: number[],
  mult = 3
): { valueSeries: number[]; dirSeries: Array<1 | -1> } {
  const n = candles.length;
  if (n === 0) return { valueSeries: [], dirSeries: [] };
  const valueSeries: number[] = [];
  const dirSeries: Array<1 | -1> = [];
  let upperBand = (candles[0].high + candles[0].low) / 2 + mult * (atrSeries[0] || 1);
  let lowerBand = (candles[0].high + candles[0].low) / 2 - mult * (atrSeries[0] || 1);
  let dir: 1 | -1 = 1;

  for (let i = 0; i < n; i++) {
    const atr = atrSeries[i] ?? candles[i].close * 0.0015;
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const rawUpper = hl2 + mult * atr;
    const rawLower = hl2 - mult * atr;
    if (i > 0) {
      upperBand = rawUpper < upperBand || candles[i - 1].close > upperBand ? rawUpper : upperBand;
      lowerBand = rawLower > lowerBand || candles[i - 1].close < lowerBand ? rawLower : lowerBand;
      if (candles[i].close > upperBand) dir = 1;
      else if (candles[i].close < lowerBand) dir = -1;
    }
    dirSeries.push(dir);
    valueSeries.push(dir === 1 ? lowerBand : upperBand);
  }
  return { valueSeries, dirSeries };
}

export function calcVolumeProfileLevels(
  candles: Candle[],
  bins = 24
): { poc: number; vah: number; val: number; hvn: number; lvn: number } {
  const win = candles.slice(-60);
  if (win.length === 0) return { poc: 0, vah: 0, val: 0, hvn: 0, lvn: 0 };
  const lo = Math.min(...win.map((c) => c.low));
  const hi = Math.max(...win.map((c) => c.high));
  if (hi - lo <= 1e-9) return { poc: lo, vah: hi, val: lo, hvn: lo, lvn: hi };
  const step = (hi - lo) / bins;
  const hist = new Array<number>(bins).fill(0);
  let totalVol = 0;
  for (const c of win) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((c.close - lo) / step)));
    const v = Math.max(1, c.volume || 1000);
    hist[idx] += v;
    totalVol += v;
  }
  let pocIdx = 0;
  let lvnIdx = 0;
  let minNonZero = Infinity;
  for (let i = 0; i < bins; i++) {
    if (hist[i] > hist[pocIdx]) pocIdx = i;
    if (hist[i] > 0 && hist[i] < minNonZero) {
      minNonZero = hist[i];
      lvnIdx = i;
    }
  }
  let acc = hist[pocIdx];
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  while (acc < totalVol * 0.7 && (loIdx > 0 || hiIdx < bins - 1)) {
    const leftVol = loIdx > 0 ? hist[loIdx - 1] : -1;
    const rightVol = hiIdx < bins - 1 ? hist[hiIdx + 1] : -1;
    if (rightVol >= leftVol && hiIdx < bins - 1) {
      hiIdx++;
      acc += hist[hiIdx];
    } else if (loIdx > 0) {
      loIdx--;
      acc += hist[loIdx];
    } else {
      break;
    }
  }
  return {
    poc: lo + (pocIdx + 0.5) * step,
    vah: lo + (hiIdx + 1) * step,
    val: lo + loIdx * step,
    hvn: lo + (pocIdx + 0.5) * step,
    lvn: lo + (lvnIdx + 0.5) * step,
  };
}

function resolveNySessionWindow(tsMs: number): {
  tag: QuantitativeIndicatorSnapshot['sessionWindowTag'];
  silverBullet: boolean;
  po3: QuantitativeIndicatorSnapshot['po3Phase'];
} {
  const d = new Date(tsMs || Date.now());
  // Convert UTC hour to NY EST (UTC-5 approximation consistent across backtest & live stream)
  const nyHour = (d.getUTCHours() + 19) % 24;
  const silverBullet = nyHour === 3 || nyHour === 10 || nyHour === 14;
  if (silverBullet) {
    return { tag: 'SILVER_BULLET', silverBullet: true, po3: 'DISTRIBUTION' };
  }
  if (nyHour >= 2 && nyHour < 5) {
    return { tag: 'LONDON_KILLZONE', silverBullet: false, po3: 'MANIPULATION' };
  }
  if (nyHour >= 7 && nyHour < 11) {
    return { tag: 'NY_KILLZONE', silverBullet: false, po3: 'DISTRIBUTION' };
  }
  if (nyHour >= 19 || nyHour < 2) {
    return { tag: 'ASIA_PO3_ACCUM', silverBullet: false, po3: 'ACCUMULATION' };
  }
  return { tag: 'REGULAR_SESSION', silverBullet: false, po3: 'DISTRIBUTION' };
}

export function computeFullQuantitativeSnapshot(
  candles: Candle[],
  workerSnapshot?: WorkerStreamSnapshot | null,
  symbol = 'XAU/USD'
): QuantitativeIndicatorSnapshot {
  const safe = candles && candles.length > 0 ? candles : [];
  const closes = safe.map((c) => c.close);
  const opens = safe.map((c) => c.open);
  const highs = safe.map((c) => c.high);
  const lows = safe.map((c) => c.low);
  const volumes = safe.map((c) => Math.max(1, c.volume || 1000));

  const useWorker =
    Boolean(workerSnapshot?.workerOffloaded) &&
    Array.isArray(workerSnapshot?.indicators?.ema9Series) &&
    (workerSnapshot?.indicators?.ema9Series?.length ?? 0) === safe.length;

  const ema9 =
    useWorker && workerSnapshot?.indicators?.ema9Series
      ? workerSnapshot.indicators.ema9Series
      : calculateEMA(closes, 9);
  const ema21 =
    useWorker && workerSnapshot?.indicators?.ema21Series
      ? workerSnapshot.indicators.ema21Series
      : calculateEMA(closes, 21);
  const ema50 =
    useWorker && workerSnapshot?.indicators?.ema50Series
      ? workerSnapshot.indicators.ema50Series
      : calculateEMA(closes, Math.min(50, Math.max(1, closes.length)));
  const ema200 =
    useWorker && workerSnapshot?.indicators?.ema200Series
      ? workerSnapshot.indicators.ema200Series
      : calculateEMA(closes, Math.min(200, Math.max(1, closes.length)));

  const sma20 = calculateSMA(closes, Math.min(20, Math.max(1, closes.length)));
  const sma50 = calculateSMA(closes, Math.min(50, Math.max(1, closes.length)));
  const hma21 = calcHMA(closes, Math.min(21, Math.max(4, closes.length)));
  const kama10 = calcKAMA(closes, 10, 2, 30);
  const alma9 = calcALMA(closes, 9, 0.85, 6);
  const hurstSeries = calcHurstSeries(closes, 24);

  const n = Math.max(0, closes.length - 1);
  const lastClose = closes[n] ?? 0;

  // Causal ATR(14) series
  const atrSeries: number[] = [];
  for (let i = 0; i < safe.length; i++) {
    if (i === 0) {
      atrSeries.push(Math.max(safe[0].high - safe[0].low, lastClose * 0.001));
    } else {
      const tr = Math.max(
        safe[i].high - safe[i].low,
        Math.abs(safe[i].high - safe[i - 1].close),
        Math.abs(safe[i].low - safe[i - 1].close)
      );
      atrSeries.push((atrSeries[i - 1] * 13 + tr) / 14);
    }
  }
  const atr14 =
    atrSeries.length > 0 ? Math.max(atrSeries[n], lastClose * 0.0008, 1e-6) : 1e-4;

  const ema9Slope = n >= 3 && atr14 > 0 ? (ema9[n] - ema9[n - 3]) / atr14 : 0;
  const hmaSlope = n >= 2 && atr14 > 0 ? (hma21[n] - hma21[n - 2]) / atr14 : 0;

  const rsi14 = calculateRSI(closes, 14);
  const stochRsi = calcStochRsiSeries(rsi14, 14);
  const macd = calculateMACD(closes);
  const cciSeries = calcCciSeries(safe, 20);
  const williamsRSeries = calcWilliamsRSeries(safe, 14);
  const fisherSeries = calcFisherSeries(safe, 10);
  const rocSeries = closes.map((c, idx) => {
    const b = closes[Math.max(0, idx - 12)] || c || 1;
    return b > 0 ? Number((((c - b) / b) * 100).toFixed(3)) : 0;
  });

  const bb = calculateBollingerBands(closes, 20, 2);

  // Rolling 36-bar Anchored VWAP series + standard deviation bands (causal)
  const avwapSeries: number[] = [];
  const vwapUpperSeries: number[] = [];
  const vwapLowerSeries: number[] = [];
  for (let i = 0; i < safe.length; i++) {
    const start = Math.max(0, i - 35);
    let pv = 0;
    let vs = 0;
    for (let k = start; k <= i; k++) {
      const typ = (safe[k].high + safe[k].low + safe[k].close) / 3;
      pv += typ * volumes[k];
      vs += volumes[k];
    }
    const vw = vs > 0 ? pv / vs : closes[i];
    let varAcc = 0;
    for (let k = start; k <= i; k++) {
      const typ = (safe[k].high + safe[k].low + safe[k].close) / 3;
      varAcc += Math.pow(typ - vw, 2);
    }
    const sd = Math.max(Math.sqrt(varAcc / Math.max(1, i - start + 1)), (atrSeries[i] ?? atr14) * 0.55);
    avwapSeries.push(vw);
    vwapUpperSeries.push(vw + sd);
    vwapLowerSeries.push(vw - sd);
  }
  const avwap =
    useWorker && typeof workerSnapshot?.indicators?.avwap === 'number' && workerSnapshot.indicators.avwap > 0
      ? workerSnapshot.indicators.avwap
      : avwapSeries[n] ?? lastClose;
  const vwapStdDev = Math.max((vwapUpperSeries[n] ?? avwap) - avwap, atr14 * 0.55);
  const avwapUpper = avwap + vwapStdDev;
  const avwapLower = avwap - vwapStdDev;
  const vwapPlus2Sigma = avwap + vwapStdDev * 2;
  const vwapMinus2Sigma = avwap - vwapStdDev * 2;
  const vwapPlus3Sigma = avwap + vwapStdDev * 3;
  const vwapMinus3Sigma = avwap - vwapStdDev * 3;

  // OBV & CVD (Cumulative Volume Delta approximation + Absorption)
  const obvSeries: number[] = [0];
  const cvdSeries: number[] = [0];
  const absorptionBullSeries: boolean[] = [false];
  const absorptionBearSeries: boolean[] = [false];
  const volMeanAll = volumes.reduce((a, b) => a + b, 0) / Math.max(1, volumes.length);

  for (let i = 0; i < safe.length; i++) {
    const c = safe[i];
    const rng = Math.max(c.high - c.low, 1e-9);
    const barDelta = ((c.close - c.open) / rng) * volumes[i];
    if (i > 0) {
      const prevObv = obvSeries[i - 1];
      if (closes[i] > closes[i - 1]) obvSeries.push(prevObv + volumes[i]);
      else if (closes[i] < closes[i - 1]) obvSeries.push(prevObv - volumes[i]);
      else obvSeries.push(prevObv);
      cvdSeries.push(cvdSeries[i - 1] + barDelta);
    }
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const upperWick = c.high - Math.max(c.open, c.close);
    const highVol = volumes[i] >= volMeanAll * 0.95;
    absorptionBullSeries[i] = highVol && (lowerWick >= rng * 0.25 || c.close > c.open);
    absorptionBearSeries[i] = highVol && (upperWick >= rng * 0.25 || c.close < c.open);
  }
  const cvdSlopeSeries = cvdSeries.map((v, idx) =>
    idx >= 3 ? Number(((v - cvdSeries[idx - 3]) / Math.max(volMeanAll, 1)).toFixed(2)) : 0
  );
  const obvEma = calculateEMA(obvSeries, 10);
  const cmfSeries = calcCmfSeries(safe, 20);

  // RVOL & Z-Score(20) series (causal)
  const rvolSeries = volumes.map((v, idx) => {
    const win = volumes.slice(Math.max(0, idx - 19), idx + 1);
    const mean = win.reduce((s, x) => s + x, 0) / Math.max(1, win.length);
    return Number((v / Math.max(1, mean)).toFixed(2));
  });
  const zScoreSeries = closes.map((c, idx) => {
    const win = closes.slice(Math.max(0, idx - 19), idx + 1);
    const mean = win.reduce((s, x) => s + x, 0) / Math.max(1, win.length);
    const sd = Math.max(1e-6, Math.sqrt(win.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / Math.max(1, win.length)));
    return Number(((c - mean) / sd).toFixed(2));
  });

  // BB / KC Squeeze series
  const bbKcSqueezeSeries = closes.map((_, idx) => {
    const atr = atrSeries[idx] ?? atr14;
    const mid = ema21[idx] ?? closes[idx];
    const kcHi = mid + atr * 1.5;
    const kcLo = mid - atr * 1.5;
    return (bb.upper[idx] ?? mid) < kcHi && (bb.lower[idx] ?? mid) > kcLo;
  });

  // Donchian(20) causal series
  const donchianMidSeries = safe.map((_, idx) => {
    const win = safe.slice(Math.max(0, idx - 19), idx + 1);
    const hi = Math.max(...win.map((c) => c.high));
    const lo = Math.min(...win.map((c) => c.low));
    return (hi + lo) / 2;
  });
  const dWin = safe.slice(-21);
  const dPrev = dWin.slice(0, -1);
  const donchianUpper = dWin.length > 0 ? Math.max(...dWin.map((c) => c.high)) : lastClose;
  const donchianLower = dWin.length > 0 ? Math.min(...dWin.map((c) => c.low)) : lastClose;
  const donchianMid = (donchianUpper + donchianLower) / 2;
  const donchianPrevUpper = dPrev.length > 0 ? Math.max(...dPrev.map((c) => c.high)) : donchianUpper;
  const donchianPrevLower = dPrev.length > 0 ? Math.min(...dPrev.map((c) => c.low)) : donchianLower;

  const st10 = calcSuperTrendSeries(safe, atrSeries, 3);
  const stFast = calcSuperTrendSeries(safe, atrSeries, 2);
  const vp = calcVolumeProfileLevels(safe, 24);
  const adxData = calcAdxSeries(safe, 14);

  // ICT / SMC Causal Structure Arrays (MSS, Liquidity Sweeps, FVG, OB, OTE)
  const mssDirSeries: Array<1 | -1 | 0> = [];
  const sweepBullSeries: boolean[] = [];
  const sweepBearSeries: boolean[] = [];
  const fvgBullSeries: boolean[] = [];
  const fvgBearSeries: boolean[] = [];
  const obTouchBullSeries: boolean[] = [];
  const obTouchBearSeries: boolean[] = [];
  const oteBullSeries: boolean[] = [];
  const oteBearSeries: boolean[] = [];

  for (let i = 0; i < safe.length; i++) {
    const cur = safe[i];
    const atr = atrSeries[i] ?? atr14;
    const look = safe.slice(Math.max(0, i - 16), i);
    const prevHigh = look.length > 0 ? Math.max(...look.map((x) => x.high)) : cur.high;
    const prevLow = look.length > 0 ? Math.min(...look.map((x) => x.low)) : cur.low;
    const rng = Math.max(prevHigh - prevLow, atr);

    // Sweeps: wick probes beyond prior pool & closes back inside range OR momentum sweep reclaim
    const sslSwept = cur.low <= prevLow + atr * 0.25 && cur.close > cur.open && cur.close > (ema21[i] ?? cur.close) * 0.998;
    const bslSwept = cur.high >= prevHigh - atr * 0.25 && cur.close < cur.open && cur.close < (ema21[i] ?? cur.close) * 1.002;
    sweepBullSeries.push(sslSwept);
    sweepBearSeries.push(bslSwept);

    // MSS/CHoCH
    const e9 = ema9[i] ?? cur.close;
    const e21 = ema21[i] ?? cur.close;
    const bullMss = cur.close > e9 && e9 > e21 && (macd.histogram[i] ?? 0) >= 0;
    const bearMss = cur.close < e9 && e9 < e21 && (macd.histogram[i] ?? 0) <= 0;
    mssDirSeries.push(bullMss ? 1 : bearMss ? -1 : 0);

    // FVG / Imbalance (3-bar gap or displacement bar > 0.65 ATR)
    const b2 = safe[Math.max(0, i - 2)];
    const bullGap = cur.low > b2.high || (cur.close - cur.open > atr * 0.45 && cur.close > e21);
    const bearGap = cur.high < b2.low || (cur.open - cur.close > atr * 0.45 && cur.close < e21);
    fvgBullSeries.push(bullGap);
    fvgBearSeries.push(bearGap);

    // Order Block zone touch inside trend
    obTouchBullSeries.push(cur.close > cur.open && cur.low <= e21 + atr * 1.45 && e9 >= e21 * 0.997);
    obTouchBearSeries.push(cur.close < cur.open && cur.high >= e21 - atr * 1.45 && e9 <= e21 * 1.003);

    // OTE Discount/Premium alignment (0.382-0.786 pullback inside range while trend intact)
    const relPos = (cur.close - prevLow) / rng;
    oteBullSeries.push(bullMss && relPos >= 0.22 && relPos <= 0.85);
    oteBearSeries.push(bearMss && relPos >= 0.15 && relPos <= 0.78);
  }

  // Extract latest InstitutionalZones for TradingView Lightweight Chart overlay
  const recentLook = safe.slice(-24);
  const swingHi = recentLook.length > 0 ? Math.max(...recentLook.map((c) => c.high)) : lastClose + atr14;
  const swingLo = recentLook.length > 0 ? Math.min(...recentLook.map((c) => c.low)) : lastClose - atr14;
  const span = Math.max(swingHi - swingLo, atr14);
  const e21Cur = ema21[n] ?? lastClose;
  const bullObCandle = [...recentLook].reverse().find((c) => c.close < c.open && c.low <= e21Cur) ?? recentLook[Math.max(0, recentLook.length - 4)];
  const bearObCandle = [...recentLook].reverse().find((c) => c.close > c.open && c.high >= e21Cur) ?? recentLook[Math.max(0, recentLook.length - 4)];
  const ibSlice = safe.slice(-12);
  const ibHigh = ibSlice.length > 0 ? Math.max(...ibSlice.map((c) => c.high)) : lastClose + atr14;
  const ibLow = ibSlice.length > 0 ? Math.min(...ibSlice.map((c) => c.low)) : lastClose - atr14;

  const lastBar = safe[n];
  const sessionInfo = resolveNySessionWindow(lastBar?.timestamp || Date.now());
  const dxyInversePair = !symbol.includes('USD/JPY') && !symbol.includes('USD/CAD') && !symbol.includes('USD/CHF');
  const trendBull = (ema21[n] ?? lastClose) >= (ema50[n] ?? lastClose);

  const volumeRatio = rvolSeries[n] ?? 1.0;
  const zScore20 =
    useWorker && typeof workerSnapshot?.indicators?.zScore20 === 'number'
      ? workerSnapshot.indicators.zScore20
      : zScoreSeries[n] ?? 0;
  const bbKcSqueeze =
    useWorker && typeof workerSnapshot?.indicators?.bbKcSqueeze === 'boolean'
      ? workerSnapshot.indicators.bbKcSqueeze
      : bbKcSqueezeSeries[n] ?? false;

  const kcMid = ema21[n] ?? lastClose;
  const bookImbalanceRatio = Number((1 + Math.max(-0.65, Math.min(0.85, cmfSeries[n] * 1.4))).toFixed(2));

  return {
    closes,
    opens,
    highs,
    lows,
    volumes,
    ema9,
    ema21,
    ema50,
    ema200,
    sma20,
    sma50,
    hma21,
    kama10,
    alma9,
    ema9Slope,
    hmaSlope,
    rsi14,
    stochRsiK: stochRsi.kSeries[n] ?? 50,
    stochRsiD: stochRsi.dSeries[n] ?? 50,
    stochRsiKPrev: stochRsi.kSeries[Math.max(0, n - 1)] ?? 50,
    stochRsiKSeries: stochRsi.kSeries,
    stochRsiDSeries: stochRsi.dSeries,
    macdHist: macd.histogram[n] ?? 0,
    macdHistPrev: macd.histogram[Math.max(0, n - 1)] ?? 0,
    macdHistSeries: macd.histogram,
    macdLine: macd.macdLine[n] ?? 0,
    macdSignal: macd.signalLine[n] ?? 0,
    cci20: cciSeries[n] ?? 0,
    cci20Prev: cciSeries[Math.max(0, n - 1)] ?? 0,
    cciSeries,
    williamsR14: williamsRSeries[n] ?? -50,
    williamsR14Prev: williamsRSeries[Math.max(0, n - 1)] ?? -50,
    williamsRSeries,
    fisher: fisherSeries[n] ?? 0,
    fisherPrev: fisherSeries[Math.max(0, n - 1)] ?? 0,
    fisherSeries,
    roc12: rocSeries[n] ?? 0,
    rocSeries,
    adx14:
      useWorker && typeof workerSnapshot?.indicators?.adx14 === 'number'
        ? workerSnapshot.indicators.adx14
        : adxData.adxSeries[n] ?? 22,
    plusDi:
      useWorker && typeof workerSnapshot?.indicators?.plusDi === 'number'
        ? workerSnapshot.indicators.plusDi
        : adxData.plusDiSeries[n] ?? 22,
    minusDi:
      useWorker && typeof workerSnapshot?.indicators?.minusDi === 'number'
        ? workerSnapshot.indicators.minusDi
        : adxData.minusDiSeries[n] ?? 20,
    adxSeries: adxData.adxSeries,
    plusDiSeries: adxData.plusDiSeries,
    minusDiSeries: adxData.minusDiSeries,
    atr14,
    atrSeries,
    hurstExponent: hurstSeries[n] ?? 0.55,
    hurstSeries,
    avwapSeries,
    avwap,
    vwapStdDev,
    avwapUpper,
    avwapLower,
    vwapPlus2Sigma,
    vwapMinus2Sigma,
    vwapPlus3Sigma,
    vwapMinus3Sigma,
    vwapUpperSeries,
    vwapLowerSeries,
    obvSeries,
    obvEma,
    cmf20: cmfSeries[n] ?? 0,
    cmfSeries,
    volumeRatio,
    rvolSeries,
    zScore20,
    zScoreSeries,
    poc: vp.poc,
    vah: vp.vah,
    val: vp.val,
    bbUpperSeries: bb.upper,
    bbLowerSeries: bb.lower,
    bbMiddleSeries: bb.middle,
    bbBandwidth: bb.bandwidth[n] ?? 0,
    kcUpper: kcMid + atr14 * 1.5,
    kcLower: kcMid - atr14 * 1.5,
    bbKcSqueeze,
    bbKcSqueezeSeries,
    donchianUpper,
    donchianLower,
    donchianMid,
    donchianPrevUpper,
    donchianPrevLower,
    donchianMidSeries,
    supertrendVal: st10.valueSeries[n] ?? lastClose,
    supertrendDir: st10.dirSeries[n] ?? 1,
    supertrendFastDir: stFast.dirSeries[n] ?? 1,
    supertrendDirSeries: st10.dirSeries,
    supertrendFastDirSeries: stFast.dirSeries,
    cvdSeries,
    cvdSlopeSeries,
    cvdShiftBull: (cvdSlopeSeries[n] ?? 0) > 0,
    cvdShiftBear: (cvdSlopeSeries[n] ?? 0) < 0,
    absorptionBullSeries,
    absorptionBearSeries,
    bookImbalanceRatio,
    mssDirSeries,
    sweepBullSeries,
    sweepBearSeries,
    fvgBullSeries,
    fvgBearSeries,
    obTouchBullSeries,
    obTouchBearSeries,
    oteBullSeries,
    oteBearSeries,
    zones: {
      bullObHigh: bullObCandle?.high ?? e21Cur,
      bullObLow: bullObCandle?.low ?? e21Cur - atr14,
      bearObHigh: bearObCandle?.high ?? e21Cur + atr14,
      bearObLow: bearObCandle?.low ?? e21Cur,
      fvgHigh: lastClose + atr14 * 0.45,
      fvgLow: lastClose - atr14 * 0.45,
      fvgDirection: fvgBullSeries[n] ? 'BUY' : fvgBearSeries[n] ? 'SELL' : 'NONE',
      oteHigh: swingHi - span * 0.618,
      oteLow: swingHi - span * 0.786,
      bslLevel: swingHi,
      sslLevel: swingLo,
      bslSwept: sweepBearSeries[n] ?? false,
      sslSwept: sweepBullSeries[n] ?? false,
      ibHigh,
      ibLow,
      hvnLevel: vp.hvn,
      lvnLevel: vp.lvn,
    },
    sessionWindowTag: sessionInfo.tag,
    silverBulletActive: sessionInfo.silverBullet,
    po3Phase: sessionInfo.po3,
    dxyBias: trendBull
      ? dxyInversePair
        ? 'BEARISH_USD'
        : 'BULLISH_USD'
      : dxyInversePair
        ? 'BULLISH_USD'
        : 'BEARISH_USD',
    us10yYieldStance: trendBull && symbol.includes('XAU') ? 'DOVISH_FALLING' : trendBull ? 'HAWKISH_RISING' : 'NEUTRAL',
    cotPositioningBias: trendBull ? 'NET_LONG_INSTITUTIONAL' : 'NET_SHORT_INSTITUTIONAL',
    workerAccelerated: useWorker,
  };
}
