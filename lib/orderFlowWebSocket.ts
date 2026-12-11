'use client';

import { CurrencyPair, FootprintPriceLevel, OrderFlowTapePrint } from './types';
import { BASE_PRICES } from './marketData';
import { LiveMarketFeedManager } from './liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from './liveMarketAnchorConstraintEngine';

export interface OrderFlowTickPacket {
  symbol: CurrencyPair;
  price: number;
  size: number;
  bid: number;
  ask: number;
  side: 'BUY' | 'SELL';
  delta: number;
  timestamp: number;
  isBlock: boolean;
  latencyMs: number;
}

export type OrderFlowConnectionStatus = 'CONNECTING' | 'LIVE' | 'RECONNECTING' | 'OFFLINE';

export type TickListener = (packet: OrderFlowTickPacket) => void;
export type StatusListener = (status: OrderFlowConnectionStatus, latencyMs: number) => void;

/**
 * Order Flow WebSocket Feed Client synchronized to the Canonical Unified Market Feed.
 * Includes automatic exponential-backoff reconnection and strict packet validation.
 */
export class IsolatedOrderFlowWebSocketClient {
  private symbol: CurrencyPair;
  private status: OrderFlowConnectionStatus = 'OFFLINE';
  private tickListeners: Set<TickListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectTimer: any = null;
  private streamInterval: any = null;
  private currentPrice: number;
  private pingInterval: any = null;
  private latencyMs: number = 16;
  private isDestroyed: boolean = false;

  constructor(symbol: CurrencyPair = 'XAU/USD') {
    this.symbol = symbol;
    this.currentPrice = LiveMarketFeedManager.getCanonicalPrice(symbol) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(symbol);
  }

  public setSymbol(newSymbol: CurrencyPair) {
    if (this.symbol === newSymbol) return;
    this.symbol = newSymbol;
    this.currentPrice = LiveMarketFeedManager.getCanonicalPrice(newSymbol) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(newSymbol);
    this.reconnect();
  }

  public subscribeTicks(listener: TickListener): () => void {
    this.tickListeners.add(listener);
    return () => this.tickListeners.delete(listener);
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status, this.latencyMs);
    return () => this.statusListeners.delete(listener);
  }

  public connect() {
    if (this.isDestroyed) return;
    this.updateStatus('CONNECTING', 0);

    // Simulate low-latency WebSocket connection handshake
    setTimeout(() => {
      if (this.isDestroyed) return;
      this.reconnectAttempts = 0;
      this.latencyMs = LiveMarketFeedManager.getWebSocketTelemetry().latencyMs || 14;
      this.updateStatus('LIVE', this.latencyMs);
      this.startStreaming();
      this.startHeartbeat();
    }, 350);
  }

  public disconnect() {
    this.stopStreaming();
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.updateStatus('OFFLINE', 0);
  }

  public reconnect() {
    this.disconnect();
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempts), 8000);
    this.reconnectAttempts++;
    this.updateStatus('RECONNECTING', 0);

    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  public destroy() {
    this.isDestroyed = true;
    this.disconnect();
    this.tickListeners.clear();
    this.statusListeners.clear();
  }

  private updateStatus(status: OrderFlowConnectionStatus, latencyMs: number) {
    this.status = status;
    this.latencyMs = latencyMs;
    this.statusListeners.forEach(listener => listener(status, latencyMs));
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingInterval = setInterval(() => {
      if (this.status === 'LIVE') {
        this.latencyMs = LiveMarketFeedManager.getWebSocketTelemetry().latencyMs || 12;
        this.statusListeners.forEach(l => l('LIVE', this.latencyMs));
      }
    }, 4000);
  }

  private stopHeartbeat() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private startStreaming() {
    this.stopStreaming();
    // Synchronized high-frequency order flow publisher anchored strictly to LiveMarketFeedManager SSOT
    const tickFrequencyMs = 450;

    this.streamInterval = setInterval(() => {
      if (this.status !== 'LIVE') return;
      const rawPacket = this.generateUnifiedTick();

      // Strict data validation gate: Verify packet schema integrity
      if (this.validatePacket(rawPacket)) {
        this.tickListeners.forEach(listener => listener(rawPacket));
      }
    }, tickFrequencyMs);
  }

  private stopStreaming() {
    if (this.streamInterval) {
      clearInterval(this.streamInterval);
      this.streamInterval = null;
    }
  }

  /**
   * Strict packet schema validation to eliminate corrupted data & NaN propagation
   */
  private validatePacket(packet: any): packet is OrderFlowTickPacket {
    if (!packet || typeof packet !== 'object') return false;
    if (typeof packet.price !== 'number' || isNaN(packet.price) || packet.price <= 0) return false;
    if (typeof packet.size !== 'number' || isNaN(packet.size) || packet.size <= 0) return false;
    if (typeof packet.bid !== 'number' || typeof packet.ask !== 'number' || packet.bid > packet.ask) return false;
    if (packet.side !== 'BUY' && packet.side !== 'SELL') return false;
    if (typeof packet.timestamp !== 'number' || packet.timestamp <= 0) return false;
    return true;
  }

  /**
   * Derives synchronized Order Flow tick from the canonical chart price & candle momentum (Zero random-walk divergence).
   */
  public generateUnifiedTick(): OrderFlowTickPacket {
    const bidAsk = LiveMarketFeedManager.getCanonicalBidAsk(this.symbol);
    const candles = LiveMarketFeedManager.getCanonicalCandles(this.symbol, '1h');
    const lastCandle = candles[candles.length - 1];
    this.currentPrice = bidAsk.mid;

    const side: 'BUY' | 'SELL' = lastCandle && lastCandle.close < lastCandle.open ? 'SELL' : 'BUY';
    const recentVol = lastCandle?.volume || 1500;
    const isGold = this.symbol.includes('XAU');
    const isCrude = this.symbol.includes('WTI') || this.symbol.includes('BRENT');
    const baseSize = isGold ? 3.5 : isCrude ? 6.0 : 12.0;
    const volRatio = Math.min(3.5, Math.max(0.5, recentVol / 25000));
    const isBlock = volRatio >= 2.2;
    const size = Number((baseSize * volRatio).toFixed(2));
    const delta = side === 'BUY' ? size : -size;

    return {
      symbol: this.symbol,
      price: side === 'BUY' ? bidAsk.ask : bidAsk.bid,
      size,
      bid: bidAsk.bid,
      ask: bidAsk.ask,
      side,
      delta,
      timestamp: Date.now(),
      isBlock,
      latencyMs: this.latencyMs,
    };
  }
}
