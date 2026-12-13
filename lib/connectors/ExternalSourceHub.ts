import { postgresHybridStore } from '../db/postgresHybridStore';
import type {
  ExternalConnectorConfig,
  ExternalConnectorPermissionScope,
  NormalizedExternalMetric,
} from '../strategy-platform/types';

const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\]|::1)$/i;

function validateAuthorizedHttpsEndpoint(urlString: string, allowedDomains: string[]): URL {
  const parsed = new URL(urlString);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Security policy requires HTTPS endpoint; got ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_LOCAL_HOST_REGEX.test(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`Blocked internal/private host access for security: ${host}`);
  }
  const domainAllowed = allowedDomains.some((dom) => {
    const clean = dom.toLowerCase().trim();
    return host === clean || host.endsWith(`.${clean}`);
  });
  if (!domainAllowed) {
    throw new Error(`Domain ${host} is not in connector allowedDomains [${allowedDomains.join(', ')}]`);
  }
  return parsed;
}

function readJsonPath(obj: unknown, dotPath?: string): unknown {
  if (!dotPath || !obj || typeof obj !== 'object') return obj;
  let cur: any = obj;
  for (const segment of dotPath.split('.').filter(Boolean)) {
    if (cur == null) return undefined;
    const idx = Number(segment);
    if (Array.isArray(cur) && Number.isInteger(idx)) {
      cur = cur[idx];
    } else {
      cur = cur[segment];
    }
  }
  return cur;
}

function mapSymbolToBinanceFutures(symbol: string): string {
  if (symbol.includes('BTC')) return 'BTCUSDT';
  if (symbol.includes('ETH')) return 'ETHUSDT';
  if (symbol.includes('SOL')) return 'SOLUSDT';
  if (symbol.includes('XAU')) return 'PAXGUSDT';
  return 'BTCUSDT';
}

function buildDefaultConnectors(): ExternalConnectorConfig[] {
  const now = new Date().toISOString();
  return [
    {
      connectorId: 'conn_binance_funding',
      providerName: 'Binance Futures Funding & Mark Pulse',
      category: 'ORDER_FLOW',
      authType: 'NONE',
      endpointTemplate: 'https://fapi.binance.com/fapi/v1/premiumIndex?symbol={BINANCE_SYMBOL}',
      enabled: true,
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: false,
        readOrderBook: true,
        readSentiment: true,
        readOnChain: true,
        allowLiveSync: true,
      },
      allowedDomains: ['fapi.binance.com', 'api.binance.com'],
      fieldMapping: {
        valuePath: 'lastFundingRate',
        scoreMultiplier: 100000,
        metricType: 'FUNDING_RATE',
      },
      healthStatus: 'READY',
      createdAt: now,
    },
    {
      connectorId: 'conn_yahoo_macro',
      providerName: 'Yahoo Finance Multi-Asset Volatility & Spot',
      category: 'MARKET_DATA',
      authType: 'NONE',
      endpointTemplate: 'https://query1.finance.yahoo.com/v8/finance/chart/{YAHOO_SYMBOL}?interval=1h&range=2d',
      enabled: true,
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: false,
        readOrderBook: false,
        readSentiment: false,
        readOnChain: false,
        allowLiveSync: true,
      },
      allowedDomains: ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'],
      fieldMapping: {
        valuePath: 'chart.result.0.meta.regularMarketPrice',
        scoreMultiplier: 1,
        metricType: 'VOLATILITY_SURFACE',
      },
      healthStatus: 'READY',
      createdAt: now,
    },
    {
      connectorId: 'conn_forexfactory_cal',
      providerName: 'ForexFactory Weekly Macro Calendar',
      category: 'MACRO_ECONOMIC',
      authType: 'NONE',
      endpointTemplate: 'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
      enabled: true,
      permissionScope: {
        readMarketData: false,
        readMacroCalendar: true,
        readOrderBook: false,
        readSentiment: true,
        readOnChain: false,
        allowLiveSync: true,
      },
      allowedDomains: ['nfs.faireconomy.media'],
      fieldMapping: {
        metricType: 'MACRO_YIELD',
      },
      healthStatus: 'READY',
      createdAt: now,
    },
    {
      connectorId: 'conn_fred_yields',
      providerName: 'St. Louis Fed FRED Real Yield & CPI (Permissioned)',
      category: 'MACRO_ECONOMIC',
      authType: 'QUERY_PARAM',
      endpointTemplate: 'https://api.stlouisfed.org/fred/series/observations?series_id=DGS10&file_type=json&limit=2&sort_order=desc',
      enabled: Boolean(process.env.FRED_API_KEY),
      permissionScope: {
        readMarketData: false,
        readMacroCalendar: true,
        readOrderBook: false,
        readSentiment: false,
        readOnChain: false,
        allowLiveSync: true,
      },
      allowedDomains: ['api.stlouisfed.org'],
      credentialEnvVar: 'FRED_API_KEY',
      queryParamName: 'api_key',
      fieldMapping: {
        valuePath: 'observations.0.value',
        scoreMultiplier: 5,
        metricType: 'MACRO_YIELD',
      },
      healthStatus: process.env.FRED_API_KEY ? 'READY' : 'AUTH_REQUIRED',
      createdAt: now,
    },
    {
      connectorId: 'conn_alphavantage_fx',
      providerName: 'AlphaVantage FX & Macro Sentiment (Permissioned)',
      category: 'SENTIMENT',
      authType: 'QUERY_PARAM',
      endpointTemplate: 'https://www.alphavantage.co/query?function=NEWS_SENTIMENT&topics=forex',
      enabled: Boolean(process.env.ALPHA_VANTAGE_API_KEY),
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: false,
        readOrderBook: false,
        readSentiment: true,
        readOnChain: false,
        allowLiveSync: true,
      },
      allowedDomains: ['www.alphavantage.co'],
      credentialEnvVar: 'ALPHA_VANTAGE_API_KEY',
      queryParamName: 'apikey',
      fieldMapping: {
        valuePath: 'feed.0.overall_sentiment_score',
        scoreMultiplier: 100,
        metricType: 'SENTIMENT_INDEX',
      },
      healthStatus: process.env.ALPHA_VANTAGE_API_KEY ? 'READY' : 'AUTH_REQUIRED',
      createdAt: now,
    },
    {
      connectorId: 'conn_polygon_market',
      providerName: 'Polygon.io Institutional Aggregates & Liquidity (Permissioned)',
      category: 'MARKET_DATA',
      authType: 'QUERY_PARAM',
      endpointTemplate: 'https://api.polygon.io/v2/aggs/ticker/{SYMBOL}/prev?adjusted=true',
      enabled: Boolean(process.env.POLYGON_API_KEY),
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: false,
        readOrderBook: true,
        readSentiment: false,
        readOnChain: false,
        allowLiveSync: true,
      },
      allowedDomains: ['api.polygon.io'],
      credentialEnvVar: 'POLYGON_API_KEY',
      queryParamName: 'apiKey',
      fieldMapping: {
        valuePath: 'results.0.v',
        scoreMultiplier: 0.00001,
        metricType: 'LIQUIDITY_DEPTH',
      },
      healthStatus: process.env.POLYGON_API_KEY ? 'READY' : 'AUTH_REQUIRED',
      createdAt: now,
    },
    {
      connectorId: 'conn_coingecko_onchain',
      providerName: 'CoinGecko Crypto Market & Sentiment Pulse (Permissioned)',
      category: 'SENTIMENT',
      authType: 'API_KEY_HEADER',
      endpointTemplate: 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true',
      enabled: Boolean(process.env.COINGECKO_API_KEY),
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: false,
        readOrderBook: false,
        readSentiment: true,
        readOnChain: true,
        allowLiveSync: true,
      },
      allowedDomains: ['api.coingecko.com', 'pro-api.coingecko.com'],
      credentialEnvVar: 'COINGECKO_API_KEY',
      headerName: 'x-cg-demo-api-key',
      fieldMapping: {
        valuePath: 'bitcoin.usd_24h_change',
        scoreMultiplier: 5,
        metricType: 'SENTIMENT_INDEX',
      },
      healthStatus: process.env.COINGECKO_API_KEY ? 'READY' : 'AUTH_REQUIRED',
      createdAt: now,
    },
  ];
}

export class ExternalSourceHub {
  private static instance: ExternalSourceHub;
  private initialized = false;

  private constructor() {
    this.ensureDefaults();
  }

  public static getInstance(): ExternalSourceHub {
    if (!ExternalSourceHub.instance) {
      ExternalSourceHub.instance = new ExternalSourceHub();
    }
    return ExternalSourceHub.instance;
  }

  private ensureDefaults(): void {
    if (this.initialized) return;
    this.initialized = true;
    const existingIds = new Set(postgresHybridStore.listConnectorsSync().map((c) => c.connectorId));
    for (const conn of buildDefaultConnectors()) {
      if (!existingIds.has(conn.connectorId)) {
        postgresHybridStore.upsertConnectorSync(conn);
      }
    }
  }

  public listConnectors(): ExternalConnectorConfig[] {
    this.ensureDefaults();
    return postgresHybridStore.listConnectorsSync();
  }

  public getNormalizedMetrics(symbol?: string, limit = 30): NormalizedExternalMetric[] {
    this.ensureDefaults();
    return postgresHybridStore.getExternalMetricsSync(symbol, limit);
  }

  public registerConnector(input: {
    connectorId?: string;
    providerName: string;
    category: ExternalConnectorConfig['category'];
    authType: ExternalConnectorConfig['authType'];
    endpointTemplate: string;
    allowedDomains: string[];
    permissionScope: Partial<ExternalConnectorPermissionScope>;
    credentialEnvVar?: string;
    headerName?: string;
    queryParamName?: string;
    fieldMapping: ExternalConnectorConfig['fieldMapping'];
  }): ExternalConnectorConfig {
    this.ensureDefaults();
    // Validate domain and HTTPS safety upfront
    const testUrl = input.endpointTemplate
      .replace('{SYMBOL}', 'EURUSD')
      .replace('{BINANCE_SYMBOL}', 'BTCUSDT')
      .replace('{YAHOO_SYMBOL}', 'GC=F');
    validateAuthorizedHttpsEndpoint(testUrl, input.allowedDomains);

    const id =
      input.connectorId?.trim() ||
      `conn_${input.providerName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`;

    const cfg: ExternalConnectorConfig = {
      connectorId: id,
      providerName: input.providerName,
      category: input.category,
      authType: input.authType,
      endpointTemplate: input.endpointTemplate,
      enabled: true,
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: false,
        readOrderBook: false,
        readSentiment: false,
        readOnChain: false,
        allowLiveSync: true,
        ...input.permissionScope,
      },
      allowedDomains: input.allowedDomains,
      credentialEnvVar: input.credentialEnvVar,
      headerName: input.headerName,
      queryParamName: input.queryParamName,
      fieldMapping: input.fieldMapping,
      healthStatus:
        input.authType !== 'NONE' && input.credentialEnvVar && !process.env[input.credentialEnvVar]
          ? 'AUTH_REQUIRED'
          : 'READY',
      createdAt: new Date().toISOString(),
    };
    return postgresHybridStore.upsertConnectorSync(cfg);
  }

  public updateConnectorPermissions(
    connectorId: string,
    updates: {
      enabled?: boolean;
      permissionScope?: Partial<ExternalConnectorPermissionScope>;
    }
  ): ExternalConnectorConfig | null {
    this.ensureDefaults();
    const existing = postgresHybridStore
      .listConnectorsSync()
      .find((c) => c.connectorId === connectorId);
    if (!existing) return null;

    const updated: ExternalConnectorConfig = {
      ...existing,
      enabled: typeof updates.enabled === 'boolean' ? updates.enabled : existing.enabled,
      permissionScope: {
        ...existing.permissionScope,
        ...(updates.permissionScope ?? {}),
      },
    };
    return postgresHybridStore.upsertConnectorSync(updated);
  }

  public normalizeExternalPayload(params: {
    connector: ExternalConnectorConfig;
    symbol: string;
    rawPayload: unknown;
  }): NormalizedExternalMetric {
    const { connector, symbol, rawPayload } = params;
    let score = 0;

    if (connector.connectorId === 'conn_forexfactory_cal' && Array.isArray(rawPayload)) {
      const highImpact = rawPayload.filter((e: any) => String(e?.impact).toLowerCase() === 'high');
      score = highImpact.length > 5 ? -20 : 12;
      const metric: NormalizedExternalMetric = {
        metricId: `ext_${connector.connectorId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        connectorId: connector.connectorId,
        providerName: connector.providerName,
        symbol: 'GLOBAL',
        metricType: connector.fieldMapping.metricType,
        normalizedScore: score,
        credibilityWeight: 0.88,
        normalizedPayload: {
          totalEvents: rawPayload.length,
          highImpactEvents: highImpact.length,
          sampleTitles: highImpact.slice(0, 3).map((e: any) => e.title),
        },
        ingestedAt: new Date().toISOString(),
      };
      postgresHybridStore.appendExternalMetricsSync([metric]);
      return metric;
    }

    const extracted = readJsonPath(rawPayload, connector.fieldMapping.valuePath);
    const numVal = Number(extracted);
    const mult = connector.fieldMapping.scoreMultiplier ?? 1;
    if (Number.isFinite(numVal)) {
      if (connector.fieldMapping.metricType === 'FUNDING_RATE') {
        score = Math.max(-100, Math.min(100, Number((numVal * mult).toFixed(2))));
      } else if (connector.fieldMapping.metricType === 'VOLATILITY_SURFACE') {
        score = numVal > 0 ? 18 : 0;
      } else {
        score = Math.max(-100, Math.min(100, Number((numVal * mult).toFixed(2))));
      }
    }

    const metric: NormalizedExternalMetric = {
      metricId: `ext_${connector.connectorId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      connectorId: connector.connectorId,
      providerName: connector.providerName,
      symbol,
      metricType: connector.fieldMapping.metricType,
      normalizedScore: score,
      credibilityWeight: connector.authType === 'NONE' ? 0.84 : 0.92,
      normalizedPayload: {
        extractedValue: extracted ?? null,
        rawKeys: rawPayload && typeof rawPayload === 'object' ? Object.keys(rawPayload as object).slice(0, 8) : [],
      },
      ingestedAt: new Date().toISOString(),
    };
    postgresHybridStore.appendExternalMetricsSync([metric]);
    return metric;
  }

  public async syncConnector(params: {
    connectorId: string;
    symbol: string;
    runtimeCredential?: string;
    sampleOverridePayload?: unknown;
  }): Promise<{
    success: boolean;
    connector: ExternalConnectorConfig;
    metric?: NormalizedExternalMetric;
    error?: string;
  }> {
    this.ensureDefaults();
    const connector = postgresHybridStore
      .listConnectorsSync()
      .find((c) => c.connectorId === params.connectorId);

    if (!connector) {
      throw new Error(`Unknown external connector: ${params.connectorId}`);
    }

    if (!connector.enabled || !connector.permissionScope.allowLiveSync) {
      const blocked = postgresHybridStore.upsertConnectorSync({
        ...connector,
        healthStatus: 'BLOCKED',
      });
      return {
        success: false,
        connector: blocked,
        error: `Connector ${connector.providerName} does not have live sync permission enabled.`,
      };
    }

    // If caller provides a sanctioned test/webhook payload for normalization
    if (params.sampleOverridePayload !== undefined) {
      const metric = this.normalizeExternalPayload({
        connector,
        symbol: params.symbol,
        rawPayload: params.sampleOverridePayload,
      });
      const updated = postgresHybridStore.upsertConnectorSync({
        ...connector,
        healthStatus: 'SYNCED',
        lastSyncAt: new Date().toISOString(),
      });
      return { success: true, connector: updated, metric };
    }

    const yahooSym = params.symbol.includes('XAU')
      ? 'GC=F'
      : params.symbol.includes('EUR')
      ? 'EURUSD=X'
      : params.symbol.includes('BTC')
      ? 'BTC-USD'
      : params.symbol;

    const urlStr = connector.endpointTemplate
      .replace('{SYMBOL}', encodeURIComponent(params.symbol.replace('/', '')))
      .replace('{BINANCE_SYMBOL}', encodeURIComponent(mapSymbolToBinanceFutures(params.symbol)))
      .replace('{YAHOO_SYMBOL}', encodeURIComponent(yahooSym));

    let urlObj: URL;
    try {
      urlObj = validateAuthorizedHttpsEndpoint(urlStr, connector.allowedDomains);
    } catch (err: any) {
      const blocked = postgresHybridStore.upsertConnectorSync({
        ...connector,
        healthStatus: 'BLOCKED',
      });
      return { success: false, connector: blocked, error: err.message };
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'QRI-Institutional-Ingestion/1.0',
    };

    if (connector.authType !== 'NONE') {
      const secret =
        params.runtimeCredential ||
        (connector.credentialEnvVar ? process.env[connector.credentialEnvVar] : undefined);
      if (!secret) {
        const needsAuth = postgresHybridStore.upsertConnectorSync({
          ...connector,
          healthStatus: 'AUTH_REQUIRED',
        });
        return {
          success: false,
          connector: needsAuth,
          error: `Sanctioned credential required (${connector.credentialEnvVar || 'API token'}) for ${connector.providerName}.`,
        };
      }

      if (connector.authType === 'BEARER_TOKEN') {
        headers.Authorization = `Bearer ${secret}`;
      } else if (connector.authType === 'API_KEY_HEADER') {
        headers[connector.headerName || 'X-API-Key'] = secret;
      } else if (connector.authType === 'QUERY_PARAM') {
        urlObj.searchParams.set(connector.queryParamName || 'api_key', secret);
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(urlObj.toString(), {
        method: 'GET',
        headers,
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timer);

      if (!res.ok) {
        const errored = postgresHybridStore.upsertConnectorSync({
          ...connector,
          healthStatus: res.status === 401 || res.status === 403 ? 'AUTH_REQUIRED' : 'ERROR',
        });
        return {
          success: false,
          connector: errored,
          error: `Remote provider returned HTTP ${res.status}`,
        };
      }

      const json = await res.json();
      const metric = this.normalizeExternalPayload({
        connector,
        symbol: params.symbol,
        rawPayload: json,
      });
      const synced = postgresHybridStore.upsertConnectorSync({
        ...connector,
        healthStatus: 'SYNCED',
        lastSyncAt: new Date().toISOString(),
      });
      return { success: true, connector: synced, metric };
    } catch (err: any) {
      const errored = postgresHybridStore.upsertConnectorSync({
        ...connector,
        healthStatus: 'ERROR',
      });
      return {
        success: false,
        connector: errored,
        error: err?.message || 'Connector fetch failed',
      };
    }
  }

  public async syncAllEnabledConnectors(symbol: string): Promise<{
    totalAttempted: number;
    succeededCount: number;
    metricsIngested: NormalizedExternalMetric[];
    results: Array<{ connectorId: string; providerName: string; success: boolean; error?: string }>;
  }> {
    this.ensureDefaults();
    const enabledOnes = postgresHybridStore
      .listConnectorsSync()
      .filter((c) => c.enabled && c.permissionScope.allowLiveSync);
    const metricsIngested: NormalizedExternalMetric[] = [];
    const results: Array<{ connectorId: string; providerName: string; success: boolean; error?: string }> = [];

    const settled = await Promise.all(
      enabledOnes.map((c) => this.syncConnector({ connectorId: c.connectorId, symbol }))
    );
    for (const res of settled) {
      if (res.metric) metricsIngested.push(res.metric);
      results.push({
        connectorId: res.connector.connectorId,
        providerName: res.connector.providerName,
        success: res.success,
        error: res.error,
      });
    }
    return {
      totalAttempted: enabledOnes.length,
      succeededCount: results.filter((r) => r.success).length,
      metricsIngested,
      results,
    };
  }
}

export const externalSourceHub = ExternalSourceHub.getInstance();
