/**
 * public/workers/qriStreamWorker.js
 * Dedicated Web Worker for QRI Trader Institutional Streaming & Off-Main-Thread Quant Math.
 *
 * Offloads:
 *  - High-frequency WebSocket / SSE JSON frame parsing
 *  - OHLCV ring-buffer updates (<= 240 candles)
 *  - EMA(20/50/200), Wilder RSI(14), MACD(12,26,9), ATR(14) calculation
 *  - SMC Structure (BOS/CHoCH, Liquidity Sweep, Order Blocks, FVG) & ICT Single-Point Trigger
 *  - Live Quantum Vision probability & 100-point Full Matrix composite confluence calculation
 */

(function (globalScope) {
  'use strict';

  var activeSocket = null;
  var activeSse = null;
  var symbol = 'XAU/USD';
  var timeframe = '1h';
  var candleBuffer = [];
  var lastSeq = -1;
  var closed = false;

  function calcEmaSeries(closes, period) {
    if (!closes || closes.length === 0) return [];
    var k = 2 / (period + 1);
    var ema = [closes[0]];
    for (var i = 1; i < closes.length; i++) {
      ema.push(closes[i] * k + ema[i - 1] * (1 - k));
    }
    return ema;
  }

  function calcRsi(closes, period) {
    if (!closes || closes.length < period + 1) return 50;
    var gains = 0;
    var losses = 0;
    for (var i = 1; i <= period; i++) {
      var diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    var avgGain = gains / period;
    var avgLoss = losses / period;
    for (var j = period + 1; j < closes.length; j++) {
      var d = closes[j] - closes[j - 1];
      avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
      avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
    }
    if (avgLoss === 0) return 100;
    var rs = avgGain / avgLoss;
    return Number((100 - 100 / (1 + rs)).toFixed(2));
  }

  function calcAtr(candles, period) {
    if (!candles || candles.length < 2) return candles && candles[0] ? Math.max(candles[0].high - candles[0].low, candles[0].close * 0.002) : 1;
    var trs = [];
    for (var i = 1; i < candles.length; i++) {
      var c = candles[i];
      var prev = candles[i - 1];
      var tr = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
      trs.push(tr);
    }
    var slice = trs.slice(-period);
    var sum = 0;
    for (var k = 0; k < slice.length; k++) sum += slice[k];
    return slice.length > 0 ? sum / slice.length : 1;
  }

  function calcAdx14(candles) {
    if (!candles || candles.length < 16) {
      return { adx14: 24, plusDi: 22, minusDi: 20 };
    }
    var n = Math.min(28, candles.length);
    var slice = candles.slice(candles.length - n);
    var plusDm = 0, minusDm = 0, trSum = 0;
    for (var i = 1; i < slice.length; i++) {
      var cur = slice[i];
      var prev = slice[i - 1];
      var upMove = cur.high - prev.high;
      var downMove = prev.low - cur.low;
      plusDm += (upMove > downMove && upMove > 0) ? upMove : 0;
      minusDm += (downMove > upMove && downMove > 0) ? downMove : 0;
      trSum += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    }
    if (trSum <= 1e-9) return { adx14: 18, plusDi: 20, minusDi: 20 };
    var plusDi = Number(((plusDm / trSum) * 100).toFixed(2));
    var minusDi = Number(((minusDm / trSum) * 100).toFixed(2));
    var dx = (plusDi + minusDi) > 0 ? (Math.abs(plusDi - minusDi) / (plusDi + minusDi)) * 100 : 20;
    return {
      adx14: Number(Math.max(10, Math.min(75, dx)).toFixed(2)),
      plusDi: plusDi,
      minusDi: minusDi,
    };
  }

  function calcAvwapAndBands(candles, atr14) {
    if (!candles || candles.length === 0) {
      return { avwap: 0, avwapUpper: 0, avwapLower: 0, avwapSeries: [] };
    }
    var win = candles.slice(-Math.min(48, candles.length));
    var cumPv = 0, cumV = 0;
    var avwapSeries = [];
    for (var i = 0; i < candles.length; i++) {
      var startIdx = Math.max(0, candles.length - win.length);
      if (i < startIdx) {
        avwapSeries.push(candles[i].close);
        continue;
      }
      var bar = candles[i];
      var v = Math.max(1, bar.volume || 1000);
      cumPv += ((bar.high + bar.low + bar.close) / 3) * v;
      cumV += v;
      avwapSeries.push(cumPv / Math.max(1, cumV));
    }
    var lastAvwap = avwapSeries[avwapSeries.length - 1] || candles[candles.length - 1].close;
    var varianceSum = 0;
    for (var k = 0; k < win.length; k++) {
      var diff = win[k].close - lastAvwap;
      varianceSum += diff * diff;
    }
    var sigma = Math.max(Math.sqrt(varianceSum / Math.max(1, win.length)), atr14 * 0.65);
    return {
      avwap: lastAvwap,
      avwapUpper: lastAvwap + sigma,
      avwapLower: lastAvwap - sigma,
      avwapSeries: avwapSeries,
    };
  }

  function detectSmcWorker(candles) {
    if (!candles || candles.length < 6) {
      return {
        marketStructure: 'CONSOLIDATION',
        liquiditySweep: { detected: false, type: null, level: null },
        orderBlocks: [],
        fairValueGaps: [],
      };
    }
    var recent = candles.slice(-15);
    var highest = -Infinity;
    var lowest = Infinity;
    for (var i = 0; i < recent.length - 1; i++) {
      if (recent[i].high > highest) highest = recent[i].high;
      if (recent[i].low < lowest) lowest = recent[i].low;
    }
    var last = candles[candles.length - 1];
    var prevClose = candles[candles.length - 2].close;
    var liquiditySweep = { detected: false, type: null, level: null };
    var marketStructure = 'CONSOLIDATION';

    if (last.high >= highest && last.close < highest) {
      liquiditySweep = { detected: true, type: 'BUY_SIDE_SWEPT', level: highest };
      marketStructure = 'CHOCH_REVERSAL';
    } else if (last.low <= lowest && last.close > lowest) {
      liquiditySweep = { detected: true, type: 'SELL_SIDE_SWEPT', level: lowest };
      marketStructure = 'CHOCH_REVERSAL';
    } else if (candles.length >= 3) {
      var c0 = candles[candles.length - 3].close;
      var c1 = prevClose;
      var c2 = last.close;
      if (c2 > c1 && c1 > c0) marketStructure = 'BOS_BULLISH';
      else if (c2 < c1 && c1 < c0) marketStructure = 'BOS_BEARISH';
    }

    var orderBlocks = [];
    for (var j = recent.length - 2; j >= 0 && orderBlocks.length < 2; j--) {
      if (recent[j].close < recent[j].open) {
        orderBlocks.push({ type: 'BULLISH_OB', high: recent[j].high, low: recent[j].low });
        break;
      }
    }
    for (var k = recent.length - 2; k >= 0 && orderBlocks.length < 2; k--) {
      if (recent[k].close > recent[k].open) {
        orderBlocks.push({ type: 'BEARISH_OB', high: recent[k].high, low: recent[k].low });
        break;
      }
    }

    var fairValueGaps = [];
    for (var f = Math.max(2, candles.length - 10); f < candles.length; f++) {
      var b1 = candles[f - 2];
      var b2 = candles[f - 1];
      var b3 = candles[f];
      if (b3.low > b1.high && b2.close > b2.open) {
        fairValueGaps.push({ type: 'BULLISH_FVG', bottom: b1.high, top: b3.low });
      } else if (b3.high < b1.low && b2.close < b2.open) {
        fairValueGaps.push({ type: 'BEARISH_FVG', bottom: b3.high, top: b1.low });
      }
    }

    return {
      marketStructure: marketStructure,
      liquiditySweep: liquiditySweep,
      orderBlocks: orderBlocks,
      fairValueGaps: fairValueGaps.slice(-3),
    };
  }

  function computeWorkerState(packet) {
    if (Array.isArray(packet.candles) && packet.candles.length > 0) {
      candleBuffer = packet.candles.slice(-240);
    } else if (typeof packet.livePrice === 'number' && packet.livePrice > 0 && candleBuffer.length > 0) {
      var updated = candleBuffer.slice();
      var tailIdx = updated.length - 1;
      var tail = updated[tailIdx];
      updated[tailIdx] = {
        time: tail.time,
        timestamp: packet.timestamp || tail.timestamp,
        open: tail.open,
        high: Math.max(tail.high, packet.livePrice),
        low: Math.min(tail.low, packet.livePrice),
        close: packet.livePrice,
        volume: packet.volume || tail.volume || 1500,
      };
      candleBuffer = updated;
    }

    var closes = candleBuffer.map(function (c) { return c.close; });
    var liveMid = packet.mid || packet.livePrice || (closes.length > 0 ? closes[closes.length - 1] : 0);
    var liveBid = packet.bid && packet.bid > 0 ? packet.bid : liveMid;
    var liveAsk = packet.ask && packet.ask >= liveBid ? packet.ask : liveMid;

    var ema9Series = calcEmaSeries(closes, 9);
    var ema21Series = calcEmaSeries(closes, 21);
    var ema20Series = calcEmaSeries(closes, 20);
    var ema50Series = calcEmaSeries(closes, 50);
    var ema200Series = calcEmaSeries(closes, 200);
    var ema12 = calcEmaSeries(closes, 12);
    var ema26 = calcEmaSeries(closes, 26);
    var macdLineSeries = ema12.map(function (v, idx) { return v - (ema26[idx] || v); });
    var macdSignalSeries = calcEmaSeries(macdLineSeries, 9);

    var n = closes.length - 1;
    var ema9 = n >= 0 ? ema9Series[n] : liveMid;
    var ema21 = n >= 0 ? ema21Series[n] : liveMid;
    var ema20 = n >= 0 ? ema20Series[n] : liveMid;
    var ema50 = n >= 0 ? ema50Series[n] : liveMid;
    var ema200 = n >= 0 ? ema200Series[n] : liveMid;
    var macdLine = n >= 0 ? macdLineSeries[n] : 0;
    var macdSignal = n >= 0 ? macdSignalSeries[n] : 0;
    var macdHist = macdLine - macdSignal;
    var rsi14 = calcRsi(closes, 14);
    var atr14 = calcAtr(candleBuffer, 14);
    var adxRes = calcAdx14(candleBuffer);
    var avwapRes = calcAvwapAndBands(candleBuffer, atr14);

    // Bollinger Bands (20, 2) + Keltner Squeeze + Volume Z-Score
    var bbSlice = closes.slice(-20);
    var bbMid = bbSlice.length > 0 ? bbSlice.reduce(function (a, b) { return a + b; }, 0) / bbSlice.length : liveMid;
    var bbVar = bbSlice.length > 0 ? bbSlice.reduce(function (a, b) { return a + Math.pow(b - bbMid, 2); }, 0) / bbSlice.length : 0;
    var bbStd = Math.sqrt(bbVar);
    var bbUpper = bbMid + bbStd * 2.0;
    var bbLower = bbMid - bbStd * 2.0;
    var kcUpper = ema20 + atr14 * 1.5;
    var kcLower = ema20 - atr14 * 1.5;
    var bbKcSqueeze = bbUpper < kcUpper && bbLower > kcLower;
    var zScore20 = bbStd > 1e-9 ? Number(((liveMid - bbMid) / bbStd).toFixed(2)) : 0;
    var volSlice = candleBuffer.slice(-20).map(function (c) { return Math.max(1, c.volume || 1000); });
    var avgVol20 = volSlice.length > 0 ? volSlice.reduce(function (a, b) { return a + b; }, 0) / volSlice.length : 1000;
    var curVol = candleBuffer.length > 0 ? Math.max(1, candleBuffer[candleBuffer.length - 1].volume || 1000) : 1000;
    var volumeRatio = Number((curVol / Math.max(1, avgVol20)).toFixed(2));
    // Cumulative Volume Delta & Volume Profile POC inside Worker thread (off main UI thread)
    var cvdDelta = 0;
    var pocPrice = liveMid;
    var maxBucketVol = -1;
    var vpSlice = candleBuffer.slice(-60);
    for (var vi = 0; vi < vpSlice.length; vi++) {
      var vc = vpSlice[vi];
      var vRng = Math.max(vc.high - vc.low, 1e-9);
      var buyShare = Math.max(0.1, Math.min(0.9, (vc.close - vc.low) / vRng));
      var vVol = Math.max(1, vc.volume || 1000);
      cvdDelta += vVol * (buyShare * 2 - 1);
      if (vVol > maxBucketVol) {
        maxBucketVol = vVol;
        pocPrice = Number(((vc.high + vc.low + vc.close) / 3).toFixed(5));
      }
    }
    var smc = detectSmcWorker(candleBuffer);

    // Dynamic Quantum Vision Probability & 100-Point Full Matrix Calculation
    var rawScore = 50;
    if (liveMid > ema20 && ema20 > ema50) rawScore += 16;
    else if (liveMid < ema20 && ema20 < ema50) rawScore -= 16;
    if (liveMid > ema200) rawScore += 8;
    else if (liveMid < ema200) rawScore -= 8;
    if (macdHist > 0) rawScore += 9;
    else if (macdHist < 0) rawScore -= 9;
    if (rsi14 >= 55 && rsi14 <= 72) rawScore += 7;
    else if (rsi14 <= 45 && rsi14 >= 28) rawScore -= 7;
    if (smc.marketStructure === 'BOS_BULLISH' || smc.liquiditySweep.type === 'SELL_SIDE_SWEPT') rawScore += 10;
    if (smc.marketStructure === 'BOS_BEARISH' || smc.liquiditySweep.type === 'BUY_SIDE_SWEPT') rawScore -= 10;

    var bullishPct = Math.max(8, Math.min(92, Math.round(rawScore)));
    var bearishPct = 100 - bullishPct;
    var direction = bullishPct >= 58 ? 'BUY' : bearishPct >= 58 ? 'SELL' : 'HOLD';

    var swingLow = candleBuffer.length > 0 ? Math.min.apply(null, candleBuffer.slice(-14).map(function (c) { return c.low; })) : liveMid - atr14;
    var swingHigh = candleBuffer.length > 0 ? Math.max.apply(null, candleBuffer.slice(-14).map(function (c) { return c.high; })) : liveMid + atr14;
    var symUpper = (packet.symbol || symbol || 'EUR/USD').toUpperCase();
    var isGoldW = symUpper.indexOf('XAU') >= 0;
    var isJpyW = symUpper.indexOf('JPY') >= 0;
    var isIdxW = symUpper.indexOf('NIFTY') >= 0;
    var isBtcW = symUpper.indexOf('BTC') >= 0;
    var pipMultW = isGoldW ? 0.10 : isJpyW ? 0.01 : isIdxW || isBtcW ? 1.0 : 0.0001;
    var maxProxPipsW = isGoldW ? 15.0 : isIdxW ? 20.0 : isBtcW ? 12.0 : 3.5;
    var maxSpanW = maxProxPipsW * pipMultW;

    var rawTrigger = direction === 'SELL' ? liveBid : liveAsk;
    var trigDistW = Math.abs(rawTrigger - liveMid);
    var workerClamped = trigDistW > maxSpanW;
    var triggerPrice = workerClamped
      ? (rawTrigger < liveMid ? liveMid - maxSpanW * 0.9 : liveMid + maxSpanW * 0.9)
      : rawTrigger;
    var entryDistancePipsW = Number((Math.abs(triggerPrice - liveMid) / pipMultW).toFixed(2));
    var sweepPad = Math.max(atr14 * 0.45, Math.abs(liveAsk - liveBid) * 2.5);
    var slDist = direction === 'BUY'
      ? Math.max(atr14 * 1.65, triggerPrice - (swingLow - sweepPad))
      : Math.max(atr14 * 1.65, (swingHigh + sweepPad) - triggerPrice);
    var stopLoss = direction === 'SELL' ? triggerPrice + slDist : triggerPrice - slDist;
    var takeProfit = direction === 'SELL' ? triggerPrice - slDist * 3.1 : triggerPrice + slDist * 3.1;

    // 100-Point Full Matrix Composite Score dynamically responsive to live tick confluence
    var directionalAlignment = Math.abs(bullishPct - 50) * 2; // 0..84
    var fullMatrixScore = Number(Math.max(35, Math.min(98, 42 + directionalAlignment * 0.65)).toFixed(1));

    var isChochOrSweep = smc.marketStructure === 'CHOCH_REVERSAL' || smc.liquiditySweep.detected;
    var workerPriorityTag = (fullMatrixScore >= 80 && isChochOrSweep)
      ? ('PRIORITY ' + (fullMatrixScore >= 90 ? 'A+' : 'A') + ' • ' + (smc.marketStructure === 'CHOCH_REVERSAL' ? 'CHoCH' : 'RETRACEMENT'))
      : null;

    return {
      type: 'WORKER_STATE_UPDATE',
      symbol: packet.symbol || symbol,
      timeframe: packet.timeframe || timeframe,
      seq: packet.seq || 0,
      timestamp: packet.timestamp || Date.now(),
      latencyMs: typeof packet.latencyMs === 'number' ? packet.latencyMs : 8,
      bid: liveBid,
      ask: liveAsk,
      mid: liveMid,
      spreadPips: packet.spreadPips || 0,
      candles: candleBuffer,
      indicators: {
        ema9: ema9,
        ema21: ema21,
        ema20: ema20,
        ema50: ema50,
        ema200: ema200,
        ema9Series: ema9Series,
        ema21Series: ema21Series,
        ema20Series: ema20Series,
        ema50Series: ema50Series,
        ema200Series: ema200Series,
        avwap: avwapRes.avwap,
        avwapUpper: avwapRes.avwapUpper,
        avwapLower: avwapRes.avwapLower,
        avwapSeries: avwapRes.avwapSeries,
        adx14: adxRes.adx14,
        plusDi: adxRes.plusDi,
        minusDi: adxRes.minusDi,
        bbUpper: bbUpper,
        bbLower: bbLower,
        kcUpper: kcUpper,
        kcLower: kcLower,
        bbKcSqueeze: bbKcSqueeze,
        zScore20: zScore20,
        volumeRatio: volumeRatio,
        cvdDelta: Number(cvdDelta.toFixed(1)),
        pocPrice: pocPrice,
        rsi14: rsi14,
        atr14: atr14,
        macdLine: macdLine,
        macdSignal: macdSignal,
        macdHist: macdHist,
      },
      smc: smc,
      ictTrigger: {
        direction: direction,
        entryTrigger: triggerPrice,
        stopLoss: stopLoss,
        takeProfit: takeProfit,
        riskReward: 3.1,
        entryDistancePips: entryDistancePipsW,
        primaryWindowPips: maxProxPipsW,
        isClamped: workerClamped,
        priorityTag: workerPriorityTag,
      },
      quantumVision: {
        bullishPct: bullishPct,
        bearishPct: bearishPct,
        bias: bullishPct >= 55 ? 'BULLISH' : bearishPct >= 55 ? 'BEARISH' : 'NEUTRAL',
      },
      fullMatrixScore: fullMatrixScore,
      workerOffloaded: true,
    };
  }

  function closeStreams() {
    if (activeSocket) {
      try { activeSocket.close(); } catch (e) {}
      activeSocket = null;
    }
    if (activeSse) {
      try { activeSse.close(); } catch (e) {}
      activeSse = null;
    }
  }

  function connectWorkerTransport(wsUrl, sseUrl) {
    closeStreams();
    if (closed) return;

    function startSse() {
      if (closed || !sseUrl || typeof EventSource === 'undefined') return;
      try {
        activeSse = new EventSource(sseUrl);
        activeSse.onmessage = function (evt) {
          if (closed) return;
          try {
            var parsed = JSON.parse(evt.data);
            var tickData = parsed && parsed.type === 'TICK' && parsed.tick
              ? {
                  symbol: parsed.symbol,
                  timeframe: parsed.timeframe,
                  livePrice: parsed.tick.price,
                  bid: parsed.tick.bid,
                  ask: parsed.tick.ask,
                  mid: parsed.tick.price,
                  spreadPips: parsed.tick.spreadPips,
                  timestamp: parsed.timestamp,
                  latencyMs: parsed.telemetry ? parsed.telemetry.latencyMs : 12,
                }
              : parsed && parsed.type === 'SNAPSHOT' && parsed.payload
                ? {
                    symbol: parsed.payload.symbol,
                    timeframe: parsed.payload.timeframe,
                    livePrice: parsed.payload.telemetry ? parsed.payload.telemetry.currentPrice : parsed.mid || parsed.livePrice,
                    bid: parsed.bid || (parsed.payload.telemetry && parsed.payload.telemetry.bid),
                    ask: parsed.ask || (parsed.payload.telemetry && parsed.payload.telemetry.ask),
                    mid: parsed.mid || (parsed.payload.telemetry && parsed.payload.telemetry.mid),
                    spreadPips: parsed.spreadPips || (parsed.payload.telemetry && parsed.payload.telemetry.spreadPips),
                    candles: parsed.payload.candles || parsed.candles,
                    latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : 10,
                    timestamp: parsed.timestamp,
                  }
                : parsed;
            var seq = typeof tickData.seq === 'number' ? tickData.seq : lastSeq + 1;
            if (seq >= lastSeq || tickData.type === 'SNAPSHOT') {
              lastSeq = seq;
              var out = computeWorkerState(tickData);
              if (typeof postMessage === 'function') postMessage(out);
            }
          } catch (e) {}
        };
      } catch (e) {}
    }

    if (wsUrl && typeof WebSocket !== 'undefined') {
      try {
        activeSocket = new WebSocket(wsUrl);
        var opened = false;
        var timer = setTimeout(function () {
          if (!opened) {
            closeStreams();
            startSse();
          }
        }, 1200);
        activeSocket.onopen = function () {
          opened = true;
          clearTimeout(timer);
        };
        activeSocket.onmessage = function (evt) {
          if (closed) return;
          try {
            var parsed = JSON.parse(evt.data);
            var seq = typeof parsed.seq === 'number' ? parsed.seq : lastSeq + 1;
            if (seq >= lastSeq || parsed.type === 'SNAPSHOT') {
              lastSeq = seq;
              var out = computeWorkerState(parsed);
              if (typeof postMessage === 'function') postMessage(out);
            }
          } catch (e) {}
        };
        activeSocket.onerror = function () {
          clearTimeout(timer);
          if (!opened) startSse();
        };
        return;
      } catch (e) {}
    }

    startSse();
  }

  if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
    self.addEventListener('message', function (e) {
      var msg = e.data || {};
      if (msg.type === 'CONNECT') {
        closed = false;
        symbol = msg.symbol || 'XAU/USD';
        timeframe = msg.timeframe || '1h';
        lastSeq = -1;
        if (Array.isArray(msg.initialCandles) && msg.initialCandles.length > 0) {
          candleBuffer = msg.initialCandles.slice(-240);
          postMessage(computeWorkerState({ symbol: symbol, timeframe: timeframe, candles: candleBuffer }));
        }
        connectWorkerTransport(msg.wsUrl, msg.sseUrl);
      } else if (msg.type === 'INGEST_PACKET' && msg.packet) {
        postMessage(computeWorkerState(msg.packet));
      } else if (msg.type === 'CLOSE') {
        closed = true;
        closeStreams();
      }
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      computeWorkerState: computeWorkerState,
      calcEmaSeries: calcEmaSeries,
      calcRsi: calcRsi,
      calcAtr: calcAtr,
      detectSmcWorker: detectSmcWorker,
    };
  }
})(typeof self !== 'undefined' ? self : globalThis);
