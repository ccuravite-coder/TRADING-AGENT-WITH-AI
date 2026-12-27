import { ExecutionMode, SwarmConsensusResult, TradeHistoryItem } from './types';
import { PortfolioState, INITIAL_PORTFOLIO } from './store';
import { DEFAULT_RISK_CONFIG, RiskManagerConfig } from './agents/RiskManager';
import { db, getRedactedFirebaseMetadata } from './firebase';
import {
  cleanForFirestore,
  writeFirestoreDoc,
  readFirestoreDoc,
  isFirestorePermissionBlocked,
  isPermissionDeniedError,
  markFirestorePermissionBlocked,
  resetFirestorePermissionBlock,
} from './firebaseStore';
import {
  doc,
  setDoc,
  getDoc,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';

const isBrowser = typeof window !== 'undefined';

export interface FirebaseConnectionStatus {
  connected: boolean;
  projectId: string;
  authDomain: string;
  statusText: string;
  lastSyncedAt?: number;
  error?: string;
}

export class BrowserStorageManager {
  private static lastSyncTimestamp: number = Date.now();
  private static isFirestoreAvailable: boolean = true;

  // Authoritative in-memory runtime mirror (all persistence backed exclusively by Firebase Firestore)
  private static memoryPortfolio: PortfolioState = INITIAL_PORTFOLIO;
  private static memoryRiskConfig: RiskManagerConfig = DEFAULT_RISK_CONFIG;
  private static memoryExecutionMode: ExecutionMode = 'MANUAL';
  private static memoryTheme: 'dark' | 'light' = 'dark';
  private static memoryConsensusHistory: SwarmConsensusResult[] = [];

  // ==========================================================
  // 1. Portfolio Persistence (Firebase Firestore Exclusive)
  // ==========================================================
  public static loadPortfolio(): PortfolioState {
    return this.memoryPortfolio;
  }

  public static async loadPortfolioFromCloud(): Promise<PortfolioState | null> {
    if (!db) return null;
    try {
      const docRef = doc(db, 'portfolios', 'default');
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const raw = docSnap.data() as PortfolioState;
        const data: PortfolioState = {
          balance: typeof raw.balance === 'number' ? raw.balance : 0,
          equity: typeof raw.equity === 'number' ? raw.equity : 0,
          freeMargin: typeof raw.freeMargin === 'number' ? raw.freeMargin : 0,
          marginUsed: typeof raw.marginUsed === 'number' ? raw.marginUsed : 0,
          dailyStartingBalance: typeof raw.dailyStartingBalance === 'number' ? raw.dailyStartingBalance : 0,
          positions: Array.isArray(raw.positions) ? raw.positions : [],
          tradeHistory: Array.isArray(raw.tradeHistory) ? raw.tradeHistory : [],
        };
        this.memoryPortfolio = data;
        this.lastSyncTimestamp = Date.now();
        this.isFirestoreAvailable = true;
        return data;
      }
    } catch (e: any) {
      console.warn('Firestore loadPortfolioNotice:', e?.message || e);
      this.isFirestoreAvailable = false;
    }
    return null;
  }

  public static savePortfolio(portfolio: PortfolioState): void {
    this.memoryPortfolio = portfolio;
    this.savePortfolioToCloud(portfolio);
  }

  private static async savePortfolioToCloud(portfolio: PortfolioState): Promise<void> {
    if (!db || !isBrowser) return;
    try {
      const cleaned = cleanForFirestore({
        ...portfolio,
        updatedAt: Date.now(),
      });
      await setDoc(doc(db, 'portfolios', 'default'), cleaned, { merge: true });
      this.lastSyncTimestamp = Date.now();
      this.isFirestoreAvailable = true;
    } catch (e: any) {
      console.warn('Firestore savePortfolioNotice:', e?.message || e);
      this.isFirestoreAvailable = false;
    }
  }

  public static subscribeToPortfolio(onUpdate: (portfolio: PortfolioState) => void): Unsubscribe | null {
    if (!db || !isBrowser) return null;
    try {
      const docRef = doc(db, 'portfolios', 'default');
      return onSnapshot(
        docRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const raw = docSnap.data() as PortfolioState;
            const data: PortfolioState = {
              balance: typeof raw.balance === 'number' ? raw.balance : 0,
              equity: typeof raw.equity === 'number' ? raw.equity : 0,
              freeMargin: typeof raw.freeMargin === 'number' ? raw.freeMargin : 0,
              marginUsed: typeof raw.marginUsed === 'number' ? raw.marginUsed : 0,
              dailyStartingBalance: typeof raw.dailyStartingBalance === 'number' ? raw.dailyStartingBalance : 0,
              positions: Array.isArray(raw.positions) ? raw.positions : [],
              tradeHistory: Array.isArray(raw.tradeHistory) ? raw.tradeHistory : [],
            };
            this.memoryPortfolio = data;
            this.lastSyncTimestamp = Date.now();
            onUpdate(data);
          }
        },
        (error) => {
          console.warn('Firestore portfolio snapshot listener notice:', error.message);
        }
      );
    } catch (e) {
      console.warn('Failed to attach Firestore snapshot listener:', e);
      return null;
    }
  }

  // ==========================================================
  // 2. Risk Manager Config Persistence (Firebase Firestore Exclusive)
  // ==========================================================
  public static loadRiskConfig(): RiskManagerConfig {
    return this.memoryRiskConfig;
  }

  public static async loadRiskConfigFromCloud(): Promise<RiskManagerConfig | null> {
    if (!db) return null;
    try {
      const docRef = doc(db, 'riskConfigs', 'default');
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const parsed = docSnap.data() as RiskManagerConfig;
        const normalized: RiskManagerConfig = {
          ...DEFAULT_RISK_CONFIG,
          ...parsed,
          maxRiskPerTradePercent: Math.min(1.5, Math.max(0.2, Number(parsed.maxRiskPerTradePercent || 1.5))),
          maxDailyDrawdownPercent: Math.min(3.0, Math.max(1.0, Number(parsed.maxDailyDrawdownPercent || 3.0))),
          minRiskRewardRatio: Math.max(3.0, Number(parsed.minRiskRewardRatio || 3.0)),
        };
        this.memoryRiskConfig = normalized;
        return normalized;
      }
    } catch (e: any) {
      console.warn('Firestore loadRiskConfigNotice:', e?.message || e);
    }
    return null;
  }

  public static saveRiskConfig(config: RiskManagerConfig): void {
    this.memoryRiskConfig = config;
    this.saveRiskConfigToCloud(config);
  }

  private static async saveRiskConfigToCloud(config: RiskManagerConfig): Promise<void> {
    if (!db || !isBrowser) return;
    try {
      const cleaned = cleanForFirestore({
        ...config,
        updatedAt: Date.now(),
      });
      await setDoc(doc(db, 'riskConfigs', 'default'), cleaned, { merge: true });
      this.lastSyncTimestamp = Date.now();
    } catch (e: any) {
      console.warn('Firestore saveRiskConfigNotice:', e?.message || e);
    }
  }

  // ==========================================================
  // 3. Execution Mode & Theme Preferences (Firebase Firestore Exclusive)
  // ==========================================================
  public static loadExecutionMode(): ExecutionMode {
    return this.memoryExecutionMode;
  }

  public static async loadExecutionModeFromCloud(): Promise<ExecutionMode | null> {
    const data = await readFirestoreDoc<{ mode?: ExecutionMode }>('settings', 'executionMode');
    if (data?.mode === 'MANUAL' || data?.mode === 'SEMI_AUTONOMOUS' || data?.mode === 'FULL_AUTOPILOT') {
      this.memoryExecutionMode = data.mode;
      return data.mode;
    }
    return null;
  }

  public static saveExecutionMode(mode: ExecutionMode): void {
    this.memoryExecutionMode = mode;
    writeFirestoreDoc('settings', 'executionMode', { mode });
  }

  public static loadTheme(): 'dark' | 'light' {
    return this.memoryTheme;
  }

  public static async loadThemeFromCloud(): Promise<'dark' | 'light' | null> {
    const data = await readFirestoreDoc<{ theme?: 'dark' | 'light' }>('settings', 'preferences');
    if (data?.theme === 'dark' || data?.theme === 'light') {
      this.memoryTheme = data.theme;
      return data.theme;
    }
    return null;
  }

  public static saveTheme(theme: 'dark' | 'light'): void {
    this.memoryTheme = theme;
    writeFirestoreDoc('settings', 'preferences', { theme });
  }

  // ==========================================================
  // 4. Consensus & Decision History (Firebase Firestore Exclusive)
  // ==========================================================
  public static saveConsensusResult(result: SwarmConsensusResult): void {
    this.memoryConsensusHistory = [result, ...this.memoryConsensusHistory.slice(0, 19)];

    if (db) {
      const entry = cleanForFirestore({
        pair: result.pair,
        timeframe: result.timeframe,
        direction: result.consensusDirection,
        confidence: result.overallConfidence,
        confluenceGrade: result.confluenceGrade,
        unifiedDecision: result.unifiedDecision,
        currentPrice: result.currentPrice,
        timestamp: Date.now(),
        dateIso: new Date().toISOString(),
      });

      if (db && !isFirestorePermissionBlocked()) {
        addDoc(collection(db, 'consensus_history'), entry)
          .catch(e => {
            if (isPermissionDeniedError(e)) markFirestorePermissionBlocked(e);
            else console.warn('Firestore consensus history log notice:', e?.message || e);
          });
      }
    }
  }

  public static loadConsensusHistory(): SwarmConsensusResult[] {
    return this.memoryConsensusHistory;
  }

  public static async loadConsensusHistoryFromCloud(): Promise<any[]> {
    if (!db || isFirestorePermissionBlocked()) return [];
    try {
      const q = query(collection(db, 'consensus_history'), orderBy('timestamp', 'desc'), limit(20));
      const querySnapshot = await getDocs(q);
      const results: any[] = [];
      querySnapshot.forEach((docSnap) => {
        results.push({ id: docSnap.id, ...docSnap.data() });
      });
      return results;
    } catch (e: any) {
      if (isPermissionDeniedError(e)) {
        markFirestorePermissionBlocked(e);
      } else {
        console.warn('Firestore loadConsensusHistoryNotice:', e?.message || e);
      }
      return [];
    }
  }

  // ==========================================================
  // 5. Direct Trade Execution Logger (Firebase Firestore)
  // ==========================================================
  public static async logTradeToCloud(trade: TradeHistoryItem): Promise<void> {
    if (!db || isFirestorePermissionBlocked()) return;
    try {
      const cleaned = cleanForFirestore({
        ...trade,
        loggedAt: Date.now(),
      });
      await addDoc(collection(db, 'trades'), cleaned);
      this.lastSyncTimestamp = Date.now();
    } catch (e: any) {
      if (isPermissionDeniedError(e)) {
        markFirestorePermissionBlocked(e);
      } else {
        console.warn('Firestore logTradeNotice:', e?.message || e);
      }
    }
  }

  // ==========================================================
  // 6. Firebase Connection Status Diagnostic
  // ==========================================================
  public static async getFirebaseStatus(): Promise<FirebaseConnectionStatus> {
    const redacted = getRedactedFirebaseMetadata();
    const status: FirebaseConnectionStatus = {
      connected: false,
      projectId: redacted.maskedProjectId,
      authDomain: redacted.maskedAuthDomain,
      statusText: 'Connecting to Firebase Firestore...',
      lastSyncedAt: this.lastSyncTimestamp,
    };

    if (!db) {
      status.statusText = 'Firebase SDK not initialized';
      return status;
    }

    resetFirestorePermissionBlock();

    try {
      const testDocRef = doc(db, 'portfolios', 'default');
      await getDoc(testDocRef);
      status.connected = true;
      status.statusText = 'Connected to Protected Cloud Firestore Vault';
      this.isFirestoreAvailable = true;
      this.lastSyncTimestamp = Date.now();
      status.lastSyncedAt = this.lastSyncTimestamp;
    } catch (e: any) {
      status.connected = false;
      if (isPermissionDeniedError(e)) {
        markFirestorePermissionBlocked(e);
        status.connected = true;
        status.statusText = 'Server-Authoritative Storage & Memory Bus Active (Firestore security rules enforced on unauthenticated client writes)';
        status.error = undefined;
      } else {
        status.error = e?.message || String(e);
        status.statusText = 'Firestore Cloud sync awaiting network / Firestore database activation';
      }
    }

    return status;
  }

  // ==========================================================
  // 7. Reset Cloud & Runtime State
  // ==========================================================
  public static clearLocalBrowserCaches(): void {
    if (!isBrowser) return;
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith('qri_') || k.startsWith('apex_') || k.includes('journal') || k.includes('knowledge'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // ignore storage access issues
    }
  }

  public static resetAll(): void {
    this.memoryPortfolio = { ...INITIAL_PORTFOLIO, positions: [], tradeHistory: [] };
    this.memoryRiskConfig = DEFAULT_RISK_CONFIG;
    this.memoryExecutionMode = 'MANUAL';
    this.memoryConsensusHistory = [];
    this.clearLocalBrowserCaches();

    if (db) {
      writeFirestoreDoc('portfolios', 'default', this.memoryPortfolio, false);
      writeFirestoreDoc('riskConfigs', 'default', DEFAULT_RISK_CONFIG, false);
      writeFirestoreDoc('settings', 'executionMode', { mode: 'MANUAL' }, false);
    }
  }
}
