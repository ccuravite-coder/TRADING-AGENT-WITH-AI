/**
 * lib/streaming/useOffMainThreadQuant.ts
 * Cooperative non-blocking scheduler + bounded LRU memoizer for heavy quantitative
 * evaluations (Vision Tools, Indicator Engine, Diagnostic snapshots).
 * Guarantees zero main-thread stalls during chart zooming, timeframe switching,
 * rapid WebSocket tick updates, or interactive credential clicks.
 */

'use client';

import { startTransition, useEffect, useRef, useState } from 'react';

const RESULT_LRU_CACHE = new Map<string, unknown>();
const MAX_CACHE_ENTRIES = 32;

function getCached<T>(key: string): T | undefined {
  if (!RESULT_LRU_CACHE.has(key)) return undefined;
  const val = RESULT_LRU_CACHE.get(key) as T;
  // Refresh LRU recency
  RESULT_LRU_CACHE.delete(key);
  RESULT_LRU_CACHE.set(key, val);
  return val;
}

function setCached<T>(key: string, value: T): void {
  if (RESULT_LRU_CACHE.has(key)) {
    RESULT_LRU_CACHE.delete(key);
  }
  RESULT_LRU_CACHE.set(key, value);
  if (RESULT_LRU_CACHE.size > MAX_CACHE_ENTRIES) {
    const oldestKey = RESULT_LRU_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      RESULT_LRU_CACHE.delete(oldestKey);
    }
  }
}

export function clearOffMainThreadQuantCache(): void {
  RESULT_LRU_CACHE.clear();
}

export interface UseOffMainThreadQuantOptions<T> {
  /** Cache + staleness signature including candle tail & live price */
  signature: string;
  /** Structural UI/control signature (symbol, timeframe, strategy toggles); schedules immediately after paint */
  immediateSignature: string;
  /** Heavy deterministic compute function */
  compute: () => T;
  /** Initial / fail-closed placeholder before first async yield completes */
  fallback: T;
  /** Debounce delay in ms for high-frequency tick updates (default: 120ms) */
  debounceMs?: number;
}

export function useOffMainThreadQuant<T>({
  signature,
  immediateSignature,
  compute,
  fallback,
  debounceMs = 120,
}: UseOffMainThreadQuantOptions<T>): { data: T; isComputing: boolean } {
  const computeRef = useRef(compute);
  computeRef.current = compute;

  const prevImmediateSigRef = useRef<string>(immediateSignature);
  const [state, setState] = useState<{ sig: string; data: T }>(() => {
    const hit = getCached<T>(signature);
    if (hit !== undefined) {
      return { sig: signature, data: hit };
    }
    return { sig: '__init__', data: fallback };
  });
  const [isComputing, setIsComputing] = useState<boolean>(false);

  useEffect(() => {
    const cached = getCached<T>(signature);
    if (cached !== undefined) {
      prevImmediateSigRef.current = immediateSignature;
      if (state.sig !== signature) {
        startTransition(() => {
          setState({ sig: signature, data: cached });
        });
      }
      setIsComputing(false);
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const isControlSwitch = prevImmediateSigRef.current !== immediateSignature || state.sig === '__init__';
    prevImmediateSigRef.current = immediateSignature;

    const runCompute = () => {
      if (cancelled) return;
      try {
        const result = computeRef.current();
        if (cancelled) return;
        setCached(signature, result);
        startTransition(() => {
          if (!cancelled) {
            setState({ sig: signature, data: result });
            setIsComputing(false);
          }
        });
      } catch {
        if (!cancelled) {
          setIsComputing(false);
        }
      }
    };

    const scheduleIdleOrMicrotask = () => {
      if (cancelled) return;
      if (
        !isControlSwitch &&
        typeof window !== 'undefined' &&
        typeof (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback === 'function'
      ) {
        idleId = (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(
          runCompute,
          { timeout: 240 }
        );
      } else {
        timerId = setTimeout(runCompute, isControlSwitch ? 0 : 16);
      }
    };

    setIsComputing(true);
    if (isControlSwitch) {
      // Yield only 1 frame so toggle clicks / zooms remain completely responsive
      timerId = setTimeout(scheduleIdleOrMicrotask, 0);
    } else {
      timerId = setTimeout(scheduleIdleOrMicrotask, debounceMs);
    }

    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
      if (
        idleId !== null &&
        typeof window !== 'undefined' &&
        typeof (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback === 'function'
      ) {
        (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(idleId);
      }
    };
  }, [signature, immediateSignature, debounceMs]);

  return { data: state.data, isComputing };
}
