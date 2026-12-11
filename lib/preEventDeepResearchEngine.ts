import Parser from 'rss-parser';
import { realTimeNewsEngine } from './newsEngine';
import { macroCalendarIngestionEngine } from './macroCalendarIngestionEngine';
import { findPdfRuleForCatalyst } from './macroPdfRuleBank';
import { LiveMarketFeedManager } from './liveMarketFeed';
import { unifiedMtfValidationEngine } from './unifiedMtfValidationEngine';
import type {
  CurrencyPair,
  LiveOnlineProbeResult,
  PreEventDeepResearchScan,
} from './types';

// ============================================================================
// 🌐 PRE-EVENT LIVE DEEP RESEARCH SCANNER
// Actively polls verified central bank portals, Forex Factory JSON calendar,
// and institutional financial RSS wires immediately ahead of high-impact releases.
// Zero Math.random() / zero synthetic latency or fake headlines.
// ============================================================================

interface ProbeTargetSpec {
  id: string;
  name: string;
  domain: string;
  url: string;
  category: LiveOnlineProbeResult['category'];
  kind: 'RSS' | 'FF_JSON';
}

const VALIDATED_PROBE_TARGETS: ProbeTargetSpec[] = [
  {
    id: 'fed-press',
    name: 'Federal Reserve FOMC & Policy Statements',
    domain: 'federalreserve.gov',
    url: 'https://www.federalreserve.gov/feeds/press_all.xml',
    category: 'CENTRAL_BANK',
    kind: 'RSS',
  },
  {
    id: 'fed-speeches',
    name: 'Federal Reserve Governors Speeches',
    domain: 'federalreserve.gov',
    url: 'https://www.federalreserve.gov/feeds/speeches.xml',
    category: 'CENTRAL_BANK',
    kind: 'RSS',
  },
  {
    id: 'ecb-press',
    name: 'European Central Bank Official Dispatches',
    domain: 'ecb.europa.eu',
    url: 'https://www.ecb.europa.eu/rss/press.html',
    category: 'CENTRAL_BANK',
    kind: 'RSS',
  },
  {
    id: 'boe-news',
    name: 'Bank of England MPC & Policy Feed',
    domain: 'bankofengland.co.uk',
    url: 'https://www.bankofengland.co.uk/rss/news',
    category: 'CENTRAL_BANK',
    kind: 'RSS',
  },
  {
    id: 'boj-whatsnew',
    name: 'Bank of Japan Policy Releases',
    domain: 'boj.or.jp',
    url: 'https://www.boj.or.jp/en/rss/whatsnew.xml',
    category: 'CENTRAL_BANK',
    kind: 'RSS',
  },
  {
    id: 'rbi-press',
    name: 'Reserve Bank of India (RBI) Press Releases',
    domain: 'rbi.org.in',
    url: 'https://rbi.org.in/rss/PressReleases.xml',
    category: 'CENTRAL_BANK',
    kind: 'RSS',
  },
  {
    id: 'forexfactory-json',
    name: 'Forex Factory Live Weekly Calendar Feed',
    domain: 'nfs.faireconomy.media',
    url: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
    category: 'INSTITUTIONAL_CALENDAR',
    kind: 'FF_JSON',
  },
  {
    id: 'marketwatch-wire',
    name: 'MarketWatch Real-Time Headlines',
    domain: 'marketwatch.com',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines',
    category: 'FINANCIAL_WIRE',
    kind: 'RSS',
  },
  {
    id: 'fxstreet-news',
    name: 'FXStreet Institutional FX & Gold Wire',
    domain: 'fxstreet.com',
    url: 'https://www.fxstreet.com/rss/news',
    category: 'FINANCIAL_WIRE',
    kind: 'RSS',
  },
  {
    id: 'investing-macro',
    name: 'Investing.com Economy & Central Bank News',
    domain: 'investing.com',
    url: 'https://www.investing.com/rss/news_14.rss',
    category: 'FINANCIAL_WIRE',
    kind: 'RSS',
  },
];

const HAWKISH_TERMS = [
  'hike',
  'hawkish',
  'higher for longer',
  'sticky inflation',
  're-accelerate',
  'hotter',
  'above forecast',
  'tightening',
  'restrictive',
  'beat consensus',
  'surge',
  'upside risk',
  'supercore',
  'oer rises',
  'yields jump',
  'resilient labor',
];

const DOVISH_TERMS = [
  'rate cut',
  'dovish',
  'disinflation',
  'cooling',
  'slowdown',
  'soften',
  'below forecast',
  'easing cycle',
  'recession',
  'miss consensus',
  'downward revision',
  'contraction',
  'unemployment rises',
  'yields fall',
  'pivot',
  'accommodative',
];

function scoreHawkishDovish(text: string): { hawkish: number; dovish: number; score: number } {
  const lower = text.toLowerCase();
  let hawkish = 0;
  let dovish = 0;
  for (const term of HAWKISH_TERMS) {
    if (lower.includes(term)) hawkish += 1;
  }
  for (const term of DOVISH_TERMS) {
    if (lower.includes(term)) dovish += 1;
  }
  const total = hawkish + dovish;
  const score = total > 0 ? Number(((hawkish - dovish) / Math.max(2, total)).toFixed(2)) : 0;
  return { hawkish, dovish, score };
}

function buildRelevanceKeywords(symbol: CurrencyPair, catalystTitle: string, currency: string): string[] {
  const baseTerms = catalystTitle
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'rate', 'price', 'index'].includes(w));

  const symLower = symbol.toLowerCase();
  const extra: string[] = [currency.toLowerCase()];
  if (symLower.includes('xau') || symLower.includes('xag')) {
    extra.push('gold', 'silver', 'bullion', 'yield', 'fed', 'cpi', 'dollar', 'fomc', 'inflation');
  }
  if (symLower.includes('eur')) extra.push('eur', 'ecb', 'euro', 'lagarde', 'hicp', 'dollar');
  if (symLower.includes('gbp')) extra.push('gbp', 'boe', 'pound', 'sterling', 'uk', 'services');
  if (symLower.includes('jpy')) extra.push('jpy', 'boj', 'yen', 'ueda', 'jgb', 'japan');
  if (symLower.includes('wti') || symLower.includes('brent')) extra.push('oil', 'crude', 'opec', 'eia', 'energy');
  if (symLower.includes('nifty') || symLower.includes('inr') || symLower.includes('bank') || symLower.includes('reliance')) {
    extra.push('india', 'rbi', 'nifty', 'rupee', 'repo');
  }
  if (symLower.includes('btc') || symLower.includes('eth')) extra.push('bitcoin', 'crypto', 'etf', 'liquidity', 'fed');
  if (symLower.includes('usd') && !symLower.includes('inr')) extra.push('usd', 'dollar', 'fed', 'fomc', 'cpi', 'payroll', 'nfp', 'treasury');

  return Array.from(new Set([...baseTerms, ...extra]));
}

export class PreEventDeepResearchEngine {
  private static instance: PreEventDeepResearchEngine;
  private rssParser: Parser;
  private cachedScanByKey = new Map<string, { timestamp: number; scan: PreEventDeepResearchScan }>();

  private constructor() {
    this.rssParser = new Parser({
      timeout: 2400,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; QRI-Institutional-Research/2.0)',
        Accept: 'application/rss+xml, application/xml, text/xml, application/json',
      },
    });
  }

  public static getInstance(): PreEventDeepResearchEngine {
    if (!PreEventDeepResearchEngine.instance) {
      PreEventDeepResearchEngine.instance = new PreEventDeepResearchEngine();
    }
    return PreEventDeepResearchEngine.instance;
  }

  public getCachedScan(symbol: CurrencyPair, catalystId: string): PreEventDeepResearchScan | undefined {
    const entry = this.cachedScanByKey.get(`${symbol}:${catalystId}`);
    if (!entry) return undefined;
    if (Date.now() - entry.timestamp > 120_000) return undefined;
    return entry.scan;
  }

  /**
   * Executes real parallel HTTP/RSS polling across Central Banks, Forex Factory,
   * and institutional wires right before generating a pre-event predictive report.
   */
  public async executePreEventScan(
    symbol: CurrencyPair,
    catalystId: string,
    options?: { bypassCache?: boolean }
  ): Promise<PreEventDeepResearchScan> {
    const cacheKey = `${symbol}:${catalystId}`;
    const existing = this.cachedScanByKey.get(cacheKey);
    if (!options?.bypassCache && existing && Date.now() - existing.timestamp < 25_000) {
      return existing.scan;
    }

    const pdfRule = findPdfRuleForCatalyst(catalystId);
    const keywords = buildRelevanceKeywords(symbol, pdfRule.title, pdfRule.currency);
    const scanStart = Date.now();
    const probeTelemetry: LiveOnlineProbeResult[] = [];
    const collectedHeadlines: PreEventDeepResearchScan['relevantHeadlines'] = [];
    let liveFfCalendarMatch: PreEventDeepResearchScan['calendarEventStatus'] | undefined;
    let totalHeadlinesScanned = 0;

    if (typeof window === 'undefined') {
      // Refresh unified RSS & Calendar pipelines concurrently with direct central bank & wire probes
      const [, probeResults] = await Promise.all([
        Promise.allSettled([
          realTimeNewsEngine.fetchLiveRssForSymbol(symbol),
          macroCalendarIngestionEngine.refreshMultiPortalAggregation(),
        ]),
        Promise.all(
          VALIDATED_PROBE_TARGETS.map(async (target) => {
            const t0 = performance.now();
            if (target.kind === 'FF_JSON') {
              try {
                const res = await fetch(target.url, {
                  signal: AbortSignal.timeout(2400),
                headers: { Accept: 'application/json' },
                cache: 'no-store',
              });
              const latencyMs = Math.max(1, Math.round(performance.now() - t0));
              if (!res.ok) {
                return {
                  probe: {
                    id: target.id,
                    name: target.name,
                    domain: target.domain,
                    url: target.url,
                    category: target.category,
                    status: 'HTTP_ERROR' as const,
                    httpStatus: res.status,
                    latencyMs,
                    itemsFetched: 0,
                    relevantMatchedCount: 0,
                  },
                  headlines: [],
                };
              }
              const items = (await res.json()) as Array<{
                title?: string;
                country?: string;
                date?: string;
                impact?: string;
                forecast?: string;
                previous?: string;
                actual?: string;
              }>;
              const arr = Array.isArray(items) ? items : [];
              const matchedItems = arr.filter((ev) => {
                const combined = `${ev.title || ''} ${ev.country || ''}`.toLowerCase();
                return keywords.some((k) => combined.includes(k));
              });

              const exactMatch =
                matchedItems.find((ev) => (ev.impact || '').toLowerCase() === 'high') || matchedItems[0];
              if (exactMatch && !liveFfCalendarMatch) {
                const parsedMs = exactMatch.date ? Date.parse(exactMatch.date) : NaN;
                const secs = Number.isFinite(parsedMs) ? Math.round((parsedMs - Date.now()) / 1000) : undefined;
                liveFfCalendarMatch = {
                  title: exactMatch.title || pdfRule.title,
                  date: exactMatch.date || new Date().toISOString(),
                  forecast: exactMatch.forecast || undefined,
                  previous: exactMatch.previous || undefined,
                  actual: exactMatch.actual || undefined,
                  secondsUntilRelease: secs,
                };
              }

              return {
                probe: {
                  id: target.id,
                  name: target.name,
                  domain: target.domain,
                  url: target.url,
                  category: target.category,
                  status: 'HTTP_200_LIVE' as const,
                  httpStatus: res.status,
                  latencyMs,
                  itemsFetched: arr.length,
                  relevantMatchedCount: matchedItems.length,
                  topHeadline: exactMatch ? `${exactMatch.country || ''} ${exactMatch.title || ''} (Fcst: ${exactMatch.forecast || 'TBD'})`.trim() : undefined,
                },
                headlines: [],
              };
            } catch (err: any) {
              const latencyMs = Math.max(1, Math.round(performance.now() - t0));
              const isTimeout = String(err?.name || '').includes('Timeout') || String(err?.message || '').includes('aborted');
              return {
                probe: {
                  id: target.id,
                  name: target.name,
                  domain: target.domain,
                  url: target.url,
                  category: target.category,
                  status: isTimeout ? ('TIMEOUT' as const) : ('UNREACHABLE' as const),
                  latencyMs,
                  itemsFetched: 0,
                  relevantMatchedCount: 0,
                },
                headlines: [],
              };
            }
          }

          // RSS Central Bank or Financial Wire probe
          try {
            const parsed = await this.rssParser.parseURL(target.url);
            const latencyMs = Math.max(1, Math.round(performance.now() - t0));
            const items = (parsed.items || []).slice(0, 15);
            const matched = items
              .map((it) => {
                const title = (it.title || '').trim();
                const snippet = (it.contentSnippet || it.content || '').replace(/<[^>]+>/g, '').trim();
                const full = `${title} ${snippet}`.toLowerCase();
                const isRel =
                  keywords.some((k) => full.includes(k)) ||
                  target.category === 'CENTRAL_BANK';
                if (!title || !isRel) return null;
                const tone = scoreHawkishDovish(`${title} ${snippet}`);
                const sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
                  tone.score > 0.1 ? 'BULLISH' : tone.score < -0.1 ? 'BEARISH' : 'NEUTRAL';
                return {
                  title,
                  source: target.name,
                  domain: target.domain,
                  url: it.link || target.url,
                  publishedAt: it.isoDate || it.pubDate || new Date().toISOString(),
                  sentiment,
                  sentimentScore: tone.score,
                  hawkishScore: tone.hawkish,
                  dovishScore: tone.dovish,
                };
              })
              .filter((x): x is NonNullable<typeof x> => Boolean(x));

            return {
              probe: {
                id: target.id,
                name: target.name,
                domain: target.domain,
                url: target.url,
                category: target.category,
                status: 'HTTP_200_LIVE' as const,
                httpStatus: 200,
                latencyMs,
                itemsFetched: items.length,
                relevantMatchedCount: matched.length,
                topHeadline: matched[0]?.title || items[0]?.title?.trim(),
              },
              headlines: matched,
            };
          } catch (err: any) {
            const latencyMs = Math.max(1, Math.round(performance.now() - t0));
            const isTimeout = String(err?.name || '').includes('Timeout') || String(err?.message || '').includes('timeout');
            return {
              probe: {
                id: target.id,
                name: target.name,
                domain: target.domain,
                url: target.url,
                category: target.category,
                status: isTimeout ? ('TIMEOUT' as const) : ('HTTP_ERROR' as const),
                latencyMs,
                itemsFetched: 0,
                relevantMatchedCount: 0,
              },
              headlines: [],
            };
            }
          })
        ),
      ]);

      for (const r of probeResults) {
        probeTelemetry.push(r.probe);
        totalHeadlinesScanned += r.probe.itemsFetched;
        collectedHeadlines.push(...r.headlines);
      }
    }

    // Merge real-time news engine items & deduplicate by headline title
    const wireArticles = realTimeNewsEngine.scrapeNewsForSymbol(symbol, 'HIGH_TO_LOW', 'ALL');
    for (const art of wireArticles.slice(0, 12)) {
      const tone = scoreHawkishDovish(`${art.title} ${art.summary || ''}`);
      collectedHeadlines.push({
        title: art.title,
        source: art.source,
        domain: art.sourceDomain,
        url: art.url || `https://${art.sourceDomain}`,
        publishedAt: art.publishedTime,
        sentiment: art.sentiment,
        sentimentScore: art.sentimentScore || tone.score,
        hawkishScore: tone.hawkish,
        dovishScore: tone.dovish,
      });
    }

    const dedupedHeadlines = collectedHeadlines
      .filter((h, i, arr) => arr.findIndex((x) => x.title.toLowerCase() === h.title.toLowerCase()) === i)
      .slice(0, 18);

    // If no FF calendar match came from JSON, query local merged institutional calendar
    if (!liveFfCalendarMatch) {
      const merged = macroCalendarIngestionEngine.getMergedCalendar({
        todayOnly: false,
        limit: 40,
      });
      const calHit = merged.events.find((e) => {
        const lower = `${e.name} ${e.region}`.toLowerCase();
        return keywords.some((k) => lower.includes(k));
      });
      if (calHit) {
        const rawActual = calHit.actual !== undefined ? String(calHit.actual) : '';
        liveFfCalendarMatch = {
          title: calHit.name,
          date: calHit.date,
          forecast: calHit.forecast !== undefined ? String(calHit.forecast) : undefined,
          previous: calHit.previous !== undefined ? String(calHit.previous) : undefined,
          actual: rawActual && !/pending|tbd/i.test(rawActual) ? rawActual : undefined,
          secondsUntilRelease: calHit.secondsUntilRelease,
        };
      }
    }

    const totalHawk = dedupedHeadlines.reduce((sum, h) => sum + h.hawkishScore, 0);
    const totalDov = dedupedHeadlines.reduce((sum, h) => sum + h.dovishScore, 0);
    const hawkishVsDovishBalance =
      totalHawk + totalDov > 0
        ? Number(((totalHawk - totalDov) / (totalHawk + totalDov)).toFixed(2))
        : 0;

    const avgWireSent =
      dedupedHeadlines.length > 0
        ? Number(
            (
              dedupedHeadlines.reduce((sum, h) => sum + h.sentimentScore, 0) / dedupedHeadlines.length
            ).toFixed(2)
          )
        : 0;

    const centralBankTone: PreEventDeepResearchScan['centralBankTone'] =
      hawkishVsDovishBalance >= 0.45
        ? 'AGGRESSIVELY_HAWKISH'
        : hawkishVsDovishBalance >= 0.15
        ? 'HAWKISH'
        : hawkishVsDovishBalance <= -0.45
        ? 'DEEPLY_DOVISH'
        : hawkishVsDovishBalance <= -0.15
        ? 'DOVISH'
        : 'NEUTRAL';

    // Cross-asset expectation vs live MTF chart divergence delta
    const mtfGate = unifiedMtfValidationEngine.evaluateAndGate(symbol, '1h');
    const chartDirSign = mtfGate.unifiedDirection === 'BUY' ? 1 : mtfGate.unifiedDirection === 'SELL' ? -1 : 0;
    const expectationDivergenceDelta = Number(Math.abs(avgWireSent - chartDirSign * 0.5).toFixed(2));

    const crossAssetParityAlerts: string[] = [];
    const xauPrice = LiveMarketFeedManager.getCanonicalPrice('XAU/USD');
    const eurPrice = LiveMarketFeedManager.getCanonicalPrice('EUR/USD');
    const jpyPrice = LiveMarketFeedManager.getCanonicalPrice('USD/JPY');
    const wtiPrice = LiveMarketFeedManager.getCanonicalPrice('WTI_CRUDE');
    if (xauPrice > 0 && eurPrice > 0) {
      crossAssetParityAlerts.push(
        `Canonical Spot Sync: XAU/USD=${xauPrice}, EUR/USD=${eurPrice}${jpyPrice ? `, USD/JPY=${jpyPrice}` : ''}${wtiPrice ? `, WTI=${wtiPrice}` : ''}`
      );
    }
    if (mtfGate.conflictDetected) {
      crossAssetParityAlerts.push(
        `Unified MTF Gatekeeper Divergence: ${mtfGate.conflictReason || 'Lower timeframe opposes higher timeframe structure.'}`
      );
    } else {
      crossAssetParityAlerts.push(
        `Unified MTF Alignment: ${mtfGate.alignedCount}/${mtfGate.totalTimeframes} frames ${mtfGate.status} @ ${mtfGate.agreementRatio}%`
      );
    }

    const scan: PreEventDeepResearchScan = {
      scannedAt: scanStart,
      scannedAtIso: new Date(scanStart).toISOString(),
      symbol,
      catalystId: pdfRule.id,
      catalystTitle: pdfRule.title,
      totalSourcesProbed: probeTelemetry.length,
      liveSourcesSucceeded: probeTelemetry.filter((p) => p.status === 'HTTP_200_LIVE').length,
      totalLiveHeadlinesAnalyzed: Math.max(totalHeadlinesScanned, dedupedHeadlines.length),
      relevantHeadlines: dedupedHeadlines,
      probeTelemetry,
      aggregatedWireSentiment: avgWireSent,
      hawkishVsDovishBalance,
      centralBankTone,
      expectationDivergenceDelta,
      crossAssetParityAlerts,
      calendarMatchFound: Boolean(liveFfCalendarMatch),
      calendarEventStatus: liveFfCalendarMatch,
    };

    this.cachedScanByKey.set(cacheKey, { timestamp: Date.now(), scan });
    return scan;
  }
}

export const preEventDeepResearchEngine = PreEventDeepResearchEngine.getInstance();
