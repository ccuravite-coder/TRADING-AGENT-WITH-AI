import { NextResponse } from 'next/server';
import { unifiedKnowledgeStore } from '@/lib/knowledge/UnifiedKnowledgeStore';
import { postgresHybridStore } from '@/lib/db/postgresHybridStore';
import { institutionalKnowledgeRepository } from '@/lib/strategy-platform/InstitutionalKnowledgeRepository';
import { strategyRegistry } from '@/lib/strategyRegistry';
import { diagnosticReasoningEngine } from '@/lib/diagnosticReasoningEngine';
import { invalidCriteriaMemoryManager } from '@/lib/invalidCriteriaMemory';
import { NewsMemoryStorageManager } from '@/lib/newsMemoryStorage';
import { scalpingEngine } from '@/lib/scalpingEngine';
import { stateLatchingEngine } from '@/lib/stateLatchingEngine';
import { mt5BridgeEngine } from '@/lib/mt5/MT5BridgeEngine';
import { unifiedLedgerService } from '@/lib/ledger/UnifiedLedgerService';
import { JournalStorageManager } from '@/lib/journalStorage';
import { BrowserStorageManager } from '@/lib/browserStorage';
import { knowledgeEngine } from '@/lib/knowledge/KnowledgeEngine';
import { clearLockedVisionSetups } from '@/lib/research/VisionStrategiesEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    unifiedKnowledgeStore.wipeAll();
    await postgresHybridStore.wipeAllAsync();
    institutionalKnowledgeRepository.wipeAll();
    strategyRegistry.wipeAll();
    diagnosticReasoningEngine.wipeAll();
    invalidCriteriaMemoryManager.wipeAll();
    NewsMemoryStorageManager.wipeAll();
    scalpingEngine.wipeAll();
    stateLatchingEngine.purgeAllLatches(true);
    mt5BridgeEngine.wipeHistory();
    unifiedLedgerService.resetLedger();
    await JournalStorageManager.wipeAllJournals();
    BrowserStorageManager.resetAll();
    clearLockedVisionSetups();

    const kbStats = knowledgeEngine.getTotalStats();
    const hybridDiag = postgresHybridStore.getDiagnosticsSync();
    const ledger = unifiedLedgerService.getSnapshot();
    const journals = JournalStorageManager.getJournals();

    return NextResponse.json({
      success: true,
      wipedAt: new Date().toISOString(),
      verification: {
        knowledgeBase: kbStats,
        hybridStore: hybridDiag,
        ledger: {
          accountBalance: ledger.accountBalance,
          equity: ledger.equity,
          closedTradesCount: ledger.closedTrades.length,
          enforcementEventsCount: ledger.enforcementEvents.length,
        },
        journalsCount: journals.length,
        invalidCriteriaCount: invalidCriteriaMemoryManager.getActiveCount(),
        diagnosticRulesCount: diagnosticReasoningEngine.getDynamicRules().length,
        registryStrategiesCount: strategyRegistry.getRegistryStats().totalStrategies,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'System wipe failed' },
      { status: 500 }
    );
  }
}
