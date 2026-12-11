import type { CurrencyPair, TimeFrame } from '../types';
import type { InstitutionalDebateEnrichment, InstitutionalOverviewPayload } from './types';
import { unifiedMtfValidationEngine } from '../unifiedMtfValidationEngine';
import { executionBridgeEngine } from './ExecutionBridgeEngine';
import { microstructureEngine } from './MicrostructureEngine';
import { fundamentalMacroEngine } from './FundamentalMacroEngine';
import { technicalScreenerEngine } from './TechnicalScreenerEngine';
import { optionsDerivativesEngine } from './OptionsDerivativesEngine';
import { cryptoOnChainEngine } from './CryptoOnChainEngine';
import { alternativeDataEngine } from './AlternativeDataEngine';
import { quantBacktestEngine } from './QuantBacktestEngine';
import { journalRiskAuditEngine } from './JournalRiskAuditEngine';
import { resolveInstitutionalAssetContext } from './helpers';
import { geminiStructureReasoningEngine } from '../ai/GeminiStructureReasoningEngine';

export class InstitutionalHubService {
  private static instance: InstitutionalHubService;

  private constructor() {}

  public static getInstance(): InstitutionalHubService {
    if (!InstitutionalHubService.instance) {
      InstitutionalHubService.instance = new InstitutionalHubService();
    }
    return InstitutionalHubService.instance;
  }

  /**
   * Computes additive enrichment payload connecting Execution Bridge, Zero Gamma,
   * Novelty News, Alt Data Alpha, and On-Chain SOPR into Seven-Agent Debate & PDF Tear Sheets
   * without mutating any existing Debate or MT5 state.
   */
  public getDebateEnrichment(symbol: string = 'XAU/USD', timeframe: TimeFrame = '1h'): InstitutionalDebateEnrichment {
    const ctx = resolveInstitutionalAssetContext(symbol, timeframe);
    const mtfGate = unifiedMtfValidationEngine.evaluateAndGate(ctx.symbol as CurrencyPair, timeframe);
    const exec = executionBridgeEngine.getSnapshot({ symbol: ctx.symbol, timeframe });
    const opts = optionsDerivativesEngine.getSnapshot({ symbol: ctx.symbol, timeframe });
    const alt = alternativeDataEngine.getSnapshot({ symbol: ctx.symbol, timeframe });
    const onchain = cryptoOnChainEngine.getSnapshot({ asset: ctx.symbol });

    const scoreSignals =
      (alt.compositeAltAlphaScore >= 68 ? 1 : -1) +
      (opts.spotPrice >= opts.zeroGammaFlipLevel ? 1 : -1) +
      (onchain.soprMetrics.entityAdjustedSopr >= 1.0 ? 1 : -1);

    let institutionalCompositeBias: InstitutionalDebateEnrichment['institutionalCompositeBias'] = 'NEUTRAL';
    if (!mtfGate.conflictDetected && mtfGate.authorized) {
      if (mtfGate.unifiedDirection === 'BUY') {
        institutionalCompositeBias =
          scoreSignals >= 1 || mtfGate.agreementRatio >= 83 ? 'STRONG_BULLISH' : 'BULLISH';
      } else if (mtfGate.unifiedDirection === 'SELL') {
        institutionalCompositeBias =
          scoreSignals <= -1 || mtfGate.agreementRatio >= 83 ? 'STRONG_BEARISH' : 'BEARISH';
      }
    }

    return {
      symbol: ctx.symbol,
      spotPrice: mtfGate.lockedSpotPrice || ctx.spotPrice,
      institutionalCompositeBias,
      confidenceBoost: mtfGate.conflictDetected ? 0 : Number((alt.compositeAltAlphaScore * 0.08).toFixed(1)),
      zeroGammaFlipLevel: opts.zeroGammaFlipLevel,
      dealerGammaRegime: opts.gammaRegime,
      slippageBps: exec.slippageEstimate.totalSlippageBps,
      altDataAlphaScore: alt.compositeAltAlphaScore,
      newsNoveltyEns: alt.newsNoveltyScores[0]?.ensNoveltyScore ?? 75,
      soprSignal: `aSOPR ${onchain.soprMetrics.entityAdjustedSopr} / MVRV-Z ${onchain.soprMetrics.mvrvZScore}`,
      summaryBulletPoints: [
        `Unified MTF Gatekeeper (${timeframe}): ${mtfGate.status} (${mtfGate.alignedCount}/${mtfGate.totalTimeframes} aligned @ ${mtfGate.agreementRatio}%)`,
        `FIX 5.0 SP2 / MT5 Bridge: ${exec.slippageEstimate.totalSlippageBps} bps modeled L2 slippage across ${exec.smartRouting.length} venues`,
        `Dealer Gamma Regime: ${opts.gammaRegime} (Zero Gamma Flip @ ${opts.zeroGammaFlipLevel})`,
        `Alt Data & Novelty: Composite Alpha ${alt.compositeAltAlphaScore}/100 (RavenPack ENS ${alt.newsNoveltyScores[0]?.ensNoveltyScore})`,
        `On-Chain & Macro: aSOPR=${onchain.soprMetrics.entityAdjustedSopr}, Funding Arb up to ${Math.max(...onchain.fundingArbitrageMatrix.map((f) => f.annualizedFundingPct))}% APR`,
      ],
    };
  }

  public getFullOverview(symbol: string = 'XAU/USD', timeframe: TimeFrame = '1h'): InstitutionalOverviewPayload {
    const ctx = resolveInstitutionalAssetContext(symbol, timeframe);
    return {
      symbol: ctx.symbol,
      timeframe: ctx.timeframe,
      spotPrice: ctx.spotPrice,
      mt5BridgeStatus: 'PRESERVED_AND_ACTIVE',
      debateEnrichment: this.getDebateEnrichment(ctx.symbol, ctx.timeframe),
      execution: executionBridgeEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      microstructure: microstructureEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      macro: fundamentalMacroEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      screener: technicalScreenerEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      options: optionsDerivativesEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      crypto: cryptoOnChainEngine.getSnapshot({ asset: ctx.symbol }),
      altData: alternativeDataEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      quant: quantBacktestEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      riskAudit: journalRiskAuditEngine.getSnapshot({ symbol: ctx.symbol, timeframe }),
      geminiStructureParity: geminiStructureReasoningEngine.peekSynchronizedEvaluation(ctx.symbol, ctx.timeframe),
    };
  }

  public async getLiveOverview(symbol: string = 'XAU/USD', timeframe: TimeFrame = '1h'): Promise<InstitutionalOverviewPayload> {
    const base = this.getFullOverview(symbol, timeframe);
    const withTimeout = <T,>(promise: Promise<T>, fallback: T, ms: number = 1800): Promise<T> =>
      Promise.race([
        promise.catch(() => fallback),
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const peekParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(base.symbol, timeframe);
    const [liveExecution, liveCrypto, structureParity] = await Promise.all([
      withTimeout(executionBridgeEngine.getLiveSnapshot({ symbol: base.symbol, timeframe }), base.execution, 1800),
      withTimeout(cryptoOnChainEngine.getLiveSnapshot({ asset: base.symbol }), base.crypto, 1800),
      withTimeout(
        geminiStructureReasoningEngine.getSynchronizedEvaluation({ symbol: base.symbol, timeframe }),
        peekParity,
        1800
      ),
    ]);
    return {
      ...base,
      spotPrice: structureParity.wsSsot.mid || liveExecution.spotPrice || base.spotPrice,
      execution: liveExecution,
      crypto: liveCrypto,
      geminiStructureParity: structureParity,
    };
  }
}

export const institutionalHubService = InstitutionalHubService.getInstance();
