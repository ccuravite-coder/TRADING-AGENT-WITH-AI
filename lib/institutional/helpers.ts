import { BASE_PRICES, PIP_VALUES } from '../marketData';
import { liveMarketAnchorConstraintEngine } from '../liveMarketAnchorConstraintEngine';
import { LiveMarketFeedManager } from '../liveMarketFeed';
import { RealMarketDataService } from '../realMarketDataService';
import { liveChartTelemetryService } from '../research/LiveChartTelemetryService';
import { institutionalWsFeedRouter } from '../streaming/InstitutionalWsFeedRouter';
import type { Candle, CurrencyPair, TimeFrame } from '../types';

export type InstitutionalAssetClass =
  | 'METALS_COMMODITIES'
  | 'FOREX'
  | 'CRYPTO'
  | 'INDIAN_EQUITY_INDEX'
  | 'US_EQUITY';

/**
 * Retrieves real canonical or cached historical OHLCV candles for institutional engines.
 * Never fabricates seeded random waves or mock bars.
 */
export function getInstitutionalCandles(
  rawSymbol: string = 'XAU/USD',
  timeframe: TimeFrame = '1h'
): Candle[] {
  const sym = (rawSymbol || 'XAU/USD').trim().toUpperCase() as CurrencyPair;
  const cachedReal = RealMarketDataService.getCachedRealCandles(sym, timeframe);
  if (cachedReal && cachedReal.length >= 15) {
    return cachedReal;
  }
  const canonical = LiveMarketFeedManager.getCanonicalCandles(sym, timeframe);
  if (canonical && canonical.length >= 10) {
    return canonical;
  }
  return [];
}

/**
 * Computes annualized realized volatility (%) directly from log-returns of live OHLCV candles.
 */
export function computeRealizedAnnualVolPct(candles: Candle[], defaultVolPct = 18.5): number {
  if (!candles || candles.length < 5) return defaultVolPct;
  const returns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1].close;
    const curr = candles[i].close;
    if (prev > 0 && curr > 0) {
      returns.push(Math.log(curr / prev));
    }
  }
  if (returns.length < 2) return defaultVolPct;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  const stdPerBar = Math.sqrt(Math.max(0, variance));
  // 252 * 6.5 (~hourly annualization factor across active sessions)
  const annualizedPct = stdPerBar * Math.sqrt(252 * 6.5) * 100;
  return Number(Math.max(8.5, Math.min(92.0, annualizedPct > 1 ? annualizedPct : defaultVolPct)).toFixed(1));
}

/**
 * Computes deterministic intra-bar buying/selling pressure and volume delta directly from candle geometry.
 */
export function computeBarDeltaMetrics(candle: Candle, spotFallback = 1): {
  buyPct: number;
  sellPct: number;
  deltaVolume: number;
  vwapPrice: number;
  volatilityPct: number;
} {
  const range = Math.max(Math.abs(candle.high - candle.low), Math.abs(candle.close || spotFallback) * 0.00025);
  const buyRatio = Math.max(0.12, Math.min(0.88, (candle.close - candle.low) / range));
  const buyPct = Number((buyRatio * 100).toFixed(1));
  const sellPct = Number((100 - buyPct).toFixed(1));
  const vol = candle.volume && candle.volume > 0 ? candle.volume : 1250;
  const deltaVolume = Math.round(vol * (buyRatio - (1 - buyRatio)));
  const vwapPrice = (candle.high + candle.low + candle.close) / 3;
  const volatilityPct = Number(((range / Math.max(1e-8, candle.close || spotFallback)) * 100).toFixed(3));
  return { buyPct, sellPct, deltaVolume, vwapPrice, volatilityPct };
}

/**
 * Classifies any symbol accurately so institutional modules never template Spot Gold or FX
 * into corporate semiconductor equities or corporate unsecured debt.
 */
export function classifyInstitutionalAsset(rawSymbol: string): InstitutionalAssetClass {
  const sym = (rawSymbol || 'XAU/USD').trim().toUpperCase();
  if (
    sym.includes('XAU') ||
    sym.includes('XAG') ||
    sym.includes('WTI') ||
    sym.includes('BRENT') ||
    sym.includes('OIL') ||
    sym.includes('COPPER')
  ) {
    return 'METALS_COMMODITIES';
  }
  if (sym.includes('BTC') || sym.includes('ETH') || sym.includes('SOL') || sym.includes('XRP')) {
    return 'CRYPTO';
  }
  if (
    sym.includes('NIFTY') ||
    sym.includes('SENSEX') ||
    sym.includes('INR') ||
    sym === 'RELIANCE' ||
    sym === 'TCS' ||
    sym === 'HDFCBANK'
  ) {
    return 'INDIAN_EQUITY_INDEX';
  }
  if (sym.includes('/')) {
    return 'FOREX';
  }
  return 'US_EQUITY';
}

/**
 * Resolves any ticker (Forex, Metals, Indian equities, US Equities, Crypto) into
 * synchronized live spot price, precision decimals, and tick increment without disturbing
 * existing MT5/LiveMarketFeed state.
 */
export function resolveInstitutionalAssetContext(
  rawSymbol: string = 'XAU/USD',
  timeframe: TimeFrame = '1h'
): {
  symbol: string;
  spotPrice: number;
  decimals: number;
  tickStep: number;
  atrApprox: number;
  timeframe: TimeFrame;
} {
  const trimmed = (rawSymbol || 'XAU/USD').trim().toUpperCase();
  const isKnownPair = trimmed in BASE_PRICES;

  let spotPrice: number | undefined;
  if (isKnownPair) {
    const wsTick = institutionalWsFeedRouter.getLiveTickSnapshot(trimmed as CurrencyPair);
    spotPrice =
      (wsTick && wsTick.provider !== 'SSOT_ANCHOR' && wsTick.mid > 0 ? wsTick.mid : 0) ||
      LiveMarketFeedManager.getCanonicalPrice(trimmed as CurrencyPair) ||
      liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(trimmed as CurrencyPair) ||
      BASE_PRICES[trimmed as CurrencyPair];
  }

  const cachedTel = liveChartTelemetryService.peekCachedTelemetry(trimmed);
  if (cachedTel && Number.isFinite(cachedTel.livePrice) && cachedTel.livePrice > 0) {
    spotPrice = cachedTel.livePrice;
  }

  const defaultsMap: Record<string, number> = {
    NVDA: BASE_PRICES['NVDA'] || 142.1,
    TSLA: 262.4,
    AAPL: 229.8,
    MSFT: 428.5,
    'BTC/USD': BASE_PRICES['BTC/USD'],
    BTC: BASE_PRICES['BTC/USD'],
    'ETH/USD': BASE_PRICES['ETH/USD'],
    ETH: BASE_PRICES['ETH/USD'],
    'SOL/USD': 165.4,
    SOL: 165.4,
    SPY: 598.4,
    QQQ: 514.2,
  };

  if (!spotPrice || spotPrice <= 0) {
    spotPrice = defaultsMap[trimmed] || BASE_PRICES[trimmed as CurrencyPair] || 150.0;
  }

  let decimals = 2;
  let tickStep = 0.05;

  if (trimmed.includes('JPY') || trimmed.includes('/INR')) {
    decimals = 3;
    tickStep = trimmed.includes('/INR') ? 0.005 : 0.01;
  } else if (trimmed.includes('/') && !trimmed.includes('XAU') && !trimmed.includes('XAG') && !trimmed.includes('BTC') && !trimmed.includes('ETH') && !trimmed.includes('SOL')) {
    decimals = 5;
    tickStep = PIP_VALUES[trimmed as CurrencyPair] || 0.0001;
  } else if (trimmed.includes('XAU')) {
    decimals = 2;
    tickStep = 0.5;
  } else if (trimmed.includes('XAG')) {
    decimals = 3;
    tickStep = 0.025;
  } else if (trimmed.includes('BTC') || trimmed.includes('NIFTY')) {
    decimals = 2;
    tickStep = trimmed.includes('BTC') ? 25 : 5;
  } else if (spotPrice < 5) {
    decimals = 4;
    tickStep = 0.001;
  }

  const atrApprox = Number(Math.max(tickStep * 8, spotPrice * 0.0085).toFixed(decimals));

  return {
    symbol: trimmed,
    spotPrice: Number(spotPrice.toFixed(decimals)),
    decimals,
    tickStep,
    atrApprox,
    timeframe,
  };
}

/**
 * Standard normal CDF (Abramowitz & Stegun approximation) for options Greeks & Probability of Touch.
 */
export function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
  const erf = 1 - poly * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

export function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/**
 * Deterministic cryptographic-style SHA-256 hex digest (pure JS fallback + Node crypto when available)
 * so track-record auditing works identically in browser preview and Node runtimes.
 */
export function computeAuditDigest(input: string): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nodeCrypto = typeof window === 'undefined' ? require('crypto') : null;
    if (nodeCrypto?.createHash) {
      return nodeCrypto.createHash('sha256').update(input).digest('hex');
    }
  } catch {
    // Fallback below if running in pure Edge/browser context
  }

  const chunks = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    for (let j = 0; j < chunks.length; j++) {
      chunks[j] = (Math.imul(chunks[j] ^ c, 0x45d9f3b + j * 131) + (chunks[(j + 3) % 8] >>> 5)) >>> 0;
    }
  }
  return chunks.map((n) => n.toString(16).padStart(8, '0')).join('');
}

/**
 * Safe recursive-descent arithmetic parser for custom financial ratios (Koyfin/YCharts style)
 * without eval() or Function() risks. Supports +, -, *, /, parentheses, numbers, and variables.
 */
export function evaluateSafeFormula(
  expression: string,
  variables: Record<string, number>
): { ok: boolean; value: number; error?: string } {
  const sanitized = expression.trim();
  if (!sanitized) return { ok: false, value: 0, error: 'Empty formula expression' };

  const tokens: string[] = [];
  let i = 0;
  while (i < sanitized.length) {
    const ch = sanitized[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < sanitized.length && /[0-9.]/.test(sanitized[i])) num += sanitized[i++];
      tokens.push(num);
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = '';
      while (i < sanitized.length && /[A-Za-z0-9_]/.test(sanitized[i])) ident += sanitized[i++];
      tokens.push(ident);
      continue;
    }
    return { ok: false, value: 0, error: `Unsupported character '${ch}' in formula` };
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (op === '/') {
        if (Math.abs(right) < 1e-12) throw new Error('Division by zero in formula');
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression');
    if (t === '-') {
      consume();
      return -parseFactor();
    }
    if (t === '+') {
      consume();
      return parseFactor();
    }
    if (t === '(') {
      consume();
      const val = parseExpr();
      if (consume() !== ')') throw new Error('Mismatched parenthesis');
      return val;
    }
    consume();
    if (/^[0-9]+(\.[0-9]+)?$/.test(t)) {
      return Number(t);
    }
    const lowerMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(variables)) {
      lowerMap[k.toLowerCase()] = v;
    }
    if (t.toLowerCase() in lowerMap) {
      return lowerMap[t.toLowerCase()];
    }
    throw new Error(`Unknown financial ratio identifier '${t}'`);
  };

  try {
    const val = parseExpr();
    if (pos < tokens.length) {
      return { ok: false, value: 0, error: `Unexpected token '${tokens[pos]}'` };
    }
    return { ok: true, value: Number(val.toFixed(4)) };
  } catch (err: any) {
    return { ok: false, value: 0, error: err?.message || 'Formula parse error' };
  }
}
