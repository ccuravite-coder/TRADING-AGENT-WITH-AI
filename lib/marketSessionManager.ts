import { CurrencyPair, MarketCloseEvent, MarketCloseEventType, MarketSegment, MarketSessionInfo, MarketSessionStatus } from './types';
import { BASE_PRICES, getMarketSegmentForSymbol } from './marketData';
import { canonicalMarketStore } from './canonicalMarketStore';

export type MarketCloseListener = (event: MarketCloseEvent) => void;

/**
 * 🏛️ MarketSessionManager: Automated Market Close & Global State Freeze Engine
 *
 * Implements an automated event listener architecture that monitors trading
 * sessions across Forex, Commodities/Metals, and Indian NSE markets.
 *
 * Upon market close (weekend, after-hours, or maintenance break), it instantly
 * triggers a GLOBAL STATE FREEZE that halts asynchronous background workers,
 * synthetic micro-tickers, and portfolio recalculators, suppressing any phantom
 * updates or pricing drift and guaranteeing absolute pricing integrity.
 */
export class MarketSessionManager {
  private static listeners: Set<MarketCloseListener> = new Set();
  private static manualFreeze: boolean = false;
  private static simulationOverride: boolean = false;
  private static frozenPrices: Map<CurrencyPair, number> = new Map();
  private static explicitlyLocked: Set<CurrencyPair> = new Set();
  private static previousStatusMap: Map<CurrencyPair, MarketSessionStatus> = new Map();
  private static heartbeatTimer: NodeJS.Timeout | null = null;
  private static isInitialized: boolean = false;

  /**
   * Calculate precise market session info for a symbol at a given date.
   */
  public static getMarketSessionInfo(pair: CurrencyPair, targetDate: Date = new Date()): MarketSessionInfo {
    const segment = getMarketSegmentForSymbol(pair);
    const utcDay = targetDate.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
    const utcHour = targetDate.getUTCHours();
    const utcMinute = targetDate.getUTCMinutes();
    const utcTimeInMinutes = utcHour * 60 + utcMinute;

    // IST time calculation (UTC + 5 hours 30 mins)
    const istOffsetMs = 330 * 60 * 1000;
    const istTime = new Date(targetDate.getTime() + istOffsetMs);
    const istTotalMinutes = utcTimeInMinutes + 330;
    const istDay = (utcDay + Math.floor(istTotalMinutes / 1440)) % 7;
    const istHour = Math.floor((istTotalMinutes / 60) % 24);
    const istMinute = istTotalMinutes % 60;
    const istTimeInMinutes = istHour * 60 + istMinute;

    let isOpen = false;
    let status: MarketSessionStatus = 'OPEN';
    let statusLabel = 'ACTIVE TRADING';
    let sessionName = 'REGULAR SESSION';
    let reason = 'Market is actively trading with real-time liquidity.';
    let nextOpenDate: Date | null = null;

    if (this.manualFreeze) {
      isOpen = false;
      status = 'MANUAL_FREEZE';
      statusLabel = 'MANUAL GLOBAL FREEZE';
      sessionName = 'EMERGENCY STATE FREEZE';
      reason = 'Global state manually frozen by risk governance or trader override.';
    } else if (segment === 'CRYPTO_EQUITIES') {
      const upper = pair.toUpperCase();
      if (upper.includes('BTC') || upper.includes('ETH')) {
        // Spot Crypto trades 24/7 continuously with zero weekend closure
        isOpen = true;
        status = 'OPEN';
        statusLabel = 'CRYPTO 24/7 LIVE';
        sessionName = 'GLOBAL CRYPTO 24/7 LIQUIDITY';
        reason = 'Spot crypto markets operate continuously 24/7/365.';
      } else {
        // US Equities (NASDAQ/NYSE regular session 14:30 - 21:00 UTC)
        const isUsWeekend = utcDay === 0 || utcDay === 6;
        const nyOpenMin = 14 * 60 + 30;
        const nyCloseMin = 21 * 60;
        if (isUsWeekend) {
          isOpen = false;
          status = 'CLOSED_WEEKEND';
          statusLabel = 'US EQUITIES WEEKEND CLOSE';
          sessionName = 'NASDAQ/NYSE WEEKEND FREEZE';
          reason = 'US equity exchanges closed for weekend. State frozen.';
          const daysUntilMon = (8 - utcDay) % 7 || 7;
          nextOpenDate = new Date(targetDate);
          nextOpenDate.setUTCDate(nextOpenDate.getUTCDate() + daysUntilMon);
          nextOpenDate.setUTCHours(14, 30, 0, 0);
        } else if (utcTimeInMinutes < nyOpenMin || utcTimeInMinutes >= nyCloseMin) {
          isOpen = false;
          status = 'CLOSED_AFTER_HOURS';
          statusLabel = 'US EQUITIES AFTER-HOURS';
          sessionName = 'NASDAQ/NYSE EXTENDED HOURS FREEZE';
          reason = 'Regular NASDAQ/NYSE session runs 14:30 - 21:00 UTC.';
          nextOpenDate = new Date(targetDate);
          if (utcTimeInMinutes >= nyCloseMin) {
            nextOpenDate.setUTCDate(nextOpenDate.getUTCDate() + (utcDay === 5 ? 3 : 1));
          }
          nextOpenDate.setUTCHours(14, 30, 0, 0);
        } else {
          isOpen = true;
          status = 'OPEN';
          statusLabel = 'NASDAQ/NYSE ACTIVE';
          sessionName = 'US REGULAR MARKET HOURS';
          reason = 'NASDAQ/NYSE cash equities active.';
        }
      }
    } else if (segment === 'INDIAN_MARKET') {
      // NSE India: Monday - Friday 09:15 to 15:30 IST (03:45 to 10:00 UTC)
      const isIsteWeekend = istDay === 0 || istDay === 6; // Sunday or Saturday
      const nseOpenMinutes = 9 * 60 + 15; // 09:15 IST
      const nseCloseMinutes = 15 * 60 + 30; // 15:30 IST

      if (isIsteWeekend) {
        isOpen = false;
        status = 'CLOSED_WEEKEND';
        statusLabel = 'NSE WEEKEND CLOSE';
        sessionName = 'NSE INDIA WEEKEND FREEZE';
        reason = 'National Stock Exchange of India (NSE) is closed for the weekend. State is frozen.';
        
        // Next open: Next Monday at 09:15 IST (03:45 UTC) computed strictly in IST shifted calendar
        const istRef = new Date(istTime.getTime());
        const daysUntilMonday = (8 - istDay) % 7 || 7;
        istRef.setUTCDate(istRef.getUTCDate() + daysUntilMonday);
        istRef.setUTCHours(9, 15, 0, 0);
        nextOpenDate = new Date(istRef.getTime() - istOffsetMs);
      } else if (istTimeInMinutes < nseOpenMinutes) {
        isOpen = false;
        status = 'CLOSED_AFTER_HOURS';
        statusLabel = 'NSE PRE-MARKET';
        sessionName = 'NSE PRE-OPEN FREEZE';
        reason = 'NSE market opens at 09:15 IST (03:45 UTC). State is frozen until open bell.';
        const istRef = new Date(istTime.getTime());
        istRef.setUTCHours(9, 15, 0, 0);
        nextOpenDate = new Date(istRef.getTime() - istOffsetMs);
      } else if (istTimeInMinutes > nseCloseMinutes) {
        isOpen = false;
        status = 'CLOSED_AFTER_HOURS';
        statusLabel = 'NSE POST-MARKET';
        sessionName = 'NSE AFTER-HOURS FREEZE';
        reason = 'NSE regular market closed at 15:30 IST. State is frozen until next business day.';
        
        // Next open: Tuesday-Friday 09:15 IST, or Monday if Friday
        const isFriday = istDay === 5;
        const addDays = isFriday ? 3 : 1;
        const istRef = new Date(istTime.getTime());
        istRef.setUTCDate(istRef.getUTCDate() + addDays);
        istRef.setUTCHours(9, 15, 0, 0);
        nextOpenDate = new Date(istRef.getTime() - istOffsetMs);
      } else {
        isOpen = true;
        status = 'OPEN';
        statusLabel = 'NSE MARKET OPEN';
        sessionName = 'NSE REGULAR HOURS (09:15 - 15:30 IST)';
        reason = 'NSE equity and derivative trading active.';
      }
    } else if (segment === 'METALS_COMMODITIES') {
      // COMEX / NYMEX Metals & Energy:
      // Opens Sunday 23:00 UTC (6:00 PM EST)
      // Closes Friday 22:00 UTC (5:00 PM EST)
      // Daily maintenance break: Mon - Thu 22:00 to 23:00 UTC
      const isWeekendClose = 
        (utcDay === 5 && utcTimeInMinutes >= 22 * 60) || // Friday after 22:00 UTC
        (utcDay === 6) ||                                // All Saturday
        (utcDay === 0 && utcTimeInMinutes < 23 * 60);    // Sunday before 23:00 UTC

      const isDailyBreak = 
        (utcDay >= 1 && utcDay <= 4) && 
        (utcTimeInMinutes >= 22 * 60 && utcTimeInMinutes < 23 * 60);

      if (isWeekendClose) {
        isOpen = false;
        status = 'CLOSED_WEEKEND';
        statusLabel = 'COMEX WEEKEND CLOSE';
        sessionName = 'METALS & CRUDE WEEKEND FREEZE';
        reason = 'Global commodity exchanges (COMEX/NYMEX) closed for weekend. State frozen.';
        
        // Next open: Sunday 23:00 UTC
        const daysUntilSunday = (7 - utcDay) % 7;
        nextOpenDate = new Date(targetDate);
        if (utcDay !== 0) {
          nextOpenDate.setUTCDate(nextOpenDate.getUTCDate() + daysUntilSunday);
        }
        nextOpenDate.setUTCHours(23, 0, 0, 0);
      } else if (isDailyBreak) {
        isOpen = false;
        status = 'CLOSED_DAILY_MAINTENANCE';
        statusLabel = 'DAILY MAINTENANCE BREAK';
        sessionName = 'COMEX DAILY SETTLEMENT BREAK';
        reason = 'Exchange daily clearing and maintenance break (22:00 - 23:00 UTC). Tickers locked.';
        nextOpenDate = new Date(targetDate);
        nextOpenDate.setUTCHours(23, 0, 0, 0);
      } else {
        isOpen = true;
        status = 'OPEN';
        statusLabel = 'COMMODITIES ACTIVE';
        sessionName = 'COMEX/NYMEX 24H LIQUIDITY';
        reason = 'Continuous spot and futures trading active.';
      }
    } else {
      // FOREX MAJORS:
      // Opens Sunday 22:00 UTC (5:00 PM EST)
      // Closes Friday 22:00 UTC (5:00 PM EST)
      // Open 24h continuously between Sunday 22:00 UTC and Friday 22:00 UTC
      const isWeekendClose = 
        (utcDay === 5 && utcTimeInMinutes >= 22 * 60) || // Friday after 22:00 UTC
        (utcDay === 6) ||                                // All Saturday
        (utcDay === 0 && utcTimeInMinutes < 22 * 60);    // Sunday before 22:00 UTC

      if (isWeekendClose) {
        isOpen = false;
        status = 'CLOSED_WEEKEND';
        statusLabel = 'GLOBAL FX WEEKEND CLOSE';
        sessionName = 'INTERBANK FX WEEKEND FREEZE';
        reason = 'Global interbank forex market is closed for the weekend. State is frozen.';
        
        // Next open: Sunday 22:00 UTC
        const daysUntilSunday = (7 - utcDay) % 7;
        nextOpenDate = new Date(targetDate);
        if (utcDay !== 0) {
          nextOpenDate.setUTCDate(nextOpenDate.getUTCDate() + daysUntilSunday);
        }
        nextOpenDate.setUTCHours(22, 0, 0, 0);
      } else {
        isOpen = true;
        status = 'OPEN';
        statusLabel = 'INTERBANK FX ACTIVE';

        // Categorize active sub-session
        if (utcHour >= 13 && utcHour <= 16) {
          sessionName = 'LONDON / NY OVERLAP (PEAK LIQUIDITY)';
        } else if (utcHour >= 8 && utcHour < 13) {
          sessionName = 'LONDON SESSION';
        } else if (utcHour > 16 && utcHour <= 21) {
          sessionName = 'NEW YORK SESSION';
        } else if (utcHour >= 0 && utcHour < 8) {
          sessionName = 'TOKYO / ASIAN SESSION';
        } else {
          sessionName = 'SYDNEY / WELLINGTON OPEN';
        }
        reason = 'Interbank multi-dealer market trading actively.';
      }
    }

    let isFrozen = !isOpen || this.manualFreeze;
    if (!this.manualFreeze && !isOpen && this.simulationOverride) {
      isOpen = true;
      isFrozen = false;
      status = 'OPEN';
      statusLabel = 'SIMULATED SESSION OVERRIDE';
      sessionName = 'TRADER SIMULATION OVERRIDE';
      reason = 'Manual trader simulation override enabled while exchange session is closed.';
    }

    // Calculate time until next open
    let secondsUntilOpen = 0;
    let nextOpenFormatted = 'Trading Active';

    if (isFrozen && nextOpenDate) {
      const diffMs = nextOpenDate.getTime() - targetDate.getTime();
      secondsUntilOpen = Math.max(0, Math.floor(diffMs / 1000));
      
      const hours = Math.floor(secondsUntilOpen / 3600);
      const minutes = Math.floor((secondsUntilOpen % 3600) / 60);
      const secs = secondsUntilOpen % 60;
      
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const openDayName = dayNames[nextOpenDate.getUTCDay()];
      const openUtcTime = `${String(nextOpenDate.getUTCHours()).padStart(2, '0')}:${String(nextOpenDate.getUTCMinutes()).padStart(2, '0')} UTC`;
      const pad = (n: number) => String(n).padStart(2, '0');
      
      nextOpenFormatted = `${openDayName} ${openUtcTime} (${hours}h ${pad(minutes)}m ${pad(secs)}s)`;
    } else if (isFrozen) {
      nextOpenFormatted = 'Manual Freeze / Paused';
    }

    const lastClosePrice = this.getFrozenPrice(pair);

    return {
      pair,
      segment,
      isOpen,
      isFrozen,
      status,
      statusLabel,
      sessionName,
      nextOpenDate: nextOpenDate ? nextOpenDate.toISOString() : undefined,
      nextOpenFormatted,
      secondsUntilOpen,
      reason,
      lastClosePrice,
    };
  }

  /**
   * Format remaining countdown given a target ISO date string or Date object.
   * Decrements with second-by-second precision.
   */
  public static formatCountdown(targetIsoDate?: string | Date): { formatted: string; secondsRemaining: number } {
    if (!targetIsoDate) {
      return { formatted: 'Manual Halt (Indefinite)', secondsRemaining: 0 };
    }
    const targetTime = typeof targetIsoDate === 'string' ? new Date(targetIsoDate).getTime() : targetIsoDate.getTime();
    if (isNaN(targetTime)) {
      return { formatted: 'Session Pending', secondsRemaining: 0 };
    }

    const diffMs = targetTime - Date.now();
    const secondsRemaining = Math.max(0, Math.floor(diffMs / 1000));

    if (secondsRemaining <= 0) {
      return { formatted: 'Opening Now...', secondsRemaining: 0 };
    }

    const targetDate = new Date(targetTime);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const openDayName = dayNames[targetDate.getUTCDay()];
    const openUtcTime = `${String(targetDate.getUTCHours()).padStart(2, '0')}:${String(targetDate.getUTCMinutes()).padStart(2, '0')} UTC`;

    const hours = Math.floor(secondsRemaining / 3600);
    const minutes = Math.floor((secondsRemaining % 3600) / 60);
    const secs = secondsRemaining % 60;
    const pad = (n: number) => String(n).padStart(2, '0');

    return {
      formatted: `${openDayName} ${openUtcTime} (${hours}h ${pad(minutes)}m ${pad(secs)}s)`,
      secondsRemaining,
    };
  }

  /**
   * Check if a market is currently open.
   */
  public static isMarketOpen(pair: CurrencyPair): boolean {
    return this.getMarketSessionInfo(pair).isOpen;
  }

  /**
   * Check if state is frozen for a market.
   */
  public static isMarketFrozen(pair: CurrencyPair): boolean {
    return this.getMarketSessionInfo(pair).isFrozen;
  }

  /**
   * Get the locked closing price for a symbol.
   */
  public static getFrozenPrice(pair: CurrencyPair): number {
    if (this.explicitlyLocked.has(pair) && this.frozenPrices.has(pair)) {
      return this.frozenPrices.get(pair)!;
    }
    const canonicalMid = canonicalMarketStore.getQuote(pair)?.mid;
    if (typeof canonicalMid === 'number' && Number.isFinite(canonicalMid) && canonicalMid > 0) {
      this.frozenPrices.set(pair, canonicalMid);
      return canonicalMid;
    }
    if (this.frozenPrices.has(pair)) {
      return this.frozenPrices.get(pair)!;
    }
    return BASE_PRICES[pair] || 1.0;
  }

  /**
   * Store the official closing price for state freezing.
   */
  public static setFrozenPrice(pair: CurrencyPair, price: number): void {
    if (price && Number.isFinite(price) && price > 0) {
      this.explicitlyLocked.add(pair);
      this.frozenPrices.set(pair, price);
    }
  }

  /**
   * Bulk lock prices upon market closure.
   */
  public static lockPrices(prices: Partial<Record<CurrencyPair, number>>): void {
    Object.entries(prices).forEach(([pair, price]) => {
      if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
        this.explicitlyLocked.add(pair as CurrencyPair);
        this.frozenPrices.set(pair as CurrencyPair, price);
      }
    });
  }

  /**
   * Toggle manual freeze mode (for emergency circuit breakers or testing).
   */
  public static setManualFreeze(frozen: boolean): void {
    if (frozen) {
      this.simulationOverride = false;
    }
    if (this.manualFreeze !== frozen) {
      this.manualFreeze = frozen;
      this.notifyAllSubscribers(frozen ? 'GLOBAL_FREEZE' : 'RESUME_TRADING');
    }
  }

  /**
   * Explicitly override a natural market closure for sandbox simulation without desyncing SSE/engine freeze checks.
   */
  public static setSimulationOverride(enabled: boolean): void {
    if (enabled) {
      this.manualFreeze = false;
    }
    if (this.simulationOverride !== enabled) {
      this.simulationOverride = enabled;
      this.notifyAllSubscribers(enabled ? 'RESUME_TRADING' : 'GLOBAL_FREEZE');
    }
  }

  public static isManualFreezeActive(): boolean {
    return this.manualFreeze;
  }

  public static isManualFreeze(): boolean {
    return this.manualFreeze;
  }

  /**
   * Automated Event Heartbeat: Monitors session boundaries every 1,000ms.
   * If any market transitions from OPEN to CLOSED, it emits MARKET_CLOSED and locks state.
   */
  public static initializeHeartbeat(): void {
    if (this.isInitialized || typeof window === 'undefined') return;
    this.isInitialized = true;

    // Run initial check and notify immediately if closed
    this.checkSessionTransitions();

    this.heartbeatTimer = setInterval(() => {
      this.checkSessionTransitions();
    }, 1000);
  }

  /**
   * Force an immediate check for session transitions across all instruments.
   */
  public static forceSessionCheck(): void {
    this.checkSessionTransitions();
  }

  /**
   * Check all symbols for status transitions and fire automated events.
   */
  private static checkSessionTransitions(): void {
    const now = new Date();
    const symbols = Object.keys(BASE_PRICES) as CurrencyPair[];

    for (const symbol of symbols) {
      const info = this.getMarketSessionInfo(symbol, now);
      const prevStatus = this.previousStatusMap.get(symbol);

      if (prevStatus === undefined) {
        this.previousStatusMap.set(symbol, info.status);
        if (info.isFrozen) {
          // Emit initial freeze event on boot if already closed
          this.emitEvent({
            type: 'MARKET_CLOSED',
            pair: symbol,
            segment: info.segment,
            isFrozen: true,
            frozenPrice: info.lastClosePrice,
            sessionInfo: info,
            timestamp: now.getTime(),
          });
        }
      } else if (prevStatus !== info.status) {
        this.previousStatusMap.set(symbol, info.status);
        const eventType: MarketCloseEventType = info.isOpen ? 'MARKET_OPENED' : 'MARKET_CLOSED';
        this.emitEvent({
          type: eventType,
          pair: symbol,
          segment: info.segment,
          isFrozen: info.isFrozen,
          frozenPrice: info.lastClosePrice,
          sessionInfo: info,
          timestamp: now.getTime(),
        });
      }
    }
  }

  /**
   * Subscribe to automated market close and freeze events.
   */
  public static subscribe(listener: MarketCloseListener): () => void {
    this.listeners.add(listener);
    this.initializeHeartbeat();

    return () => {
      this.listeners.delete(listener);
    };
  }

  private static emitEvent(event: MarketCloseEvent): void {
    this.listeners.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.error('Error in MarketCloseListener:', err);
      }
    });
  }

  private static notifyAllSubscribers(type: MarketCloseEventType): void {
    const now = new Date();
    const symbols = Object.keys(BASE_PRICES) as CurrencyPair[];
    for (const pair of symbols) {
      const info = this.getMarketSessionInfo(pair, now);
      this.emitEvent({
        type,
        pair,
        segment: info.segment,
        isFrozen: info.isFrozen,
        frozenPrice: info.lastClosePrice,
        sessionInfo: info,
        timestamp: now.getTime(),
      });
    }
  }

  /**
   * Stop automated heartbeat (for cleanup or testing).
   */
  public static destroy(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.isInitialized = false;
    this.listeners.clear();
  }
}
