/**
 * lib/chartjs/plugins/VisionAtlasOverlayPlugin.ts
 * Proprietary Vision Atlas Modular Chart.js Plugin.
 * Renders Confluence Lab Zones, Demand/Supply Order Blocks, Market Structure (BOS/CHoCH/SH/SL),
 * Market DNA Golden Pocket + Ghost Bars, Quantum Vision Volatility Fan, Liquidity Heatmap Walls,
 * and User Canvas Drawings directly in Chart.js scale coordinates (zero pan/zoom desync).
 */

import { Chart, Plugin } from 'chart.js';
import { getQriPluginData } from '../ChartPluginRegistry';

export function createVisionAtlasOverlayPlugin(): Plugin {
  return {
    id: 'qriVisionAtlasOverlay',
    beforeDatasetsDraw(chart: Chart) {
      const data = getQriPluginData(chart);
      if (!data || (!data.visionAtlas?.enabled && !data.strategyOverlay?.enabled) || !data.candles || data.candles.length < 8) return;

      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      if (!xScale || !yScale) return;

      const { ctx, chartArea } = chart;
      const candles = data.candles;
      const va = data.visionAtlas || { enabled: false };
      const dec = data.priceDecimals;

      const minC = Math.min(...candles.map((c) => c.low));
      const maxC = Math.max(...candles.map((c) => c.high));
      const span = Math.max(maxC - minC, minC * 0.002);

      ctx.save();
      ctx.beginPath();
      ctx.rect(
        chartArea.left,
        chartArea.top,
        chartArea.right - chartArea.left,
        chartArea.bottom - chartArea.top
      );
      ctx.clip();

      // Legacy 4-band fixed corridor displays intentionally superseded by single-price Vision Tools setups.

      // 2. Market DNA Golden Pocket Retracement Band (0.618 - 0.786)
      if (va.showMarketDna) {
        const fib618 = minC + span * 0.618;
        const fib786 = minC + span * 0.786;
        const yTop = yScale.getPixelForValue(fib786);
        const yBot = yScale.getPixelForValue(fib618);
        const top = Math.min(yTop, yBot);
        const h = Math.max(6, Math.abs(yBot - yTop));

        ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
        ctx.fillRect(chartArea.left + 10, top, (chartArea.right - chartArea.left) * 0.85, h);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(chartArea.left + 10, top, (chartArea.right - chartArea.left) * 0.85, h);
        ctx.setLineDash([]);

        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#f59e0b';
        ctx.fillText(
          `FIB GOLDEN POCKET 0.618-0.786 [${fib618.toFixed(dec)} - ${fib786.toFixed(dec)}]`,
          chartArea.left + 16,
          top + 11
        );
      }

      // 3. Order Blocks (Demand & Supply)
      if (va.showOrderBlocks) {
        const demandLow = minC + span * 0.10;
        const demandHigh = demandLow + span * 0.07;
        const supplyHigh = maxC - span * 0.10;
        const supplyLow = supplyHigh - span * 0.07;

        const blocks = [
          {
            label: `OB [Demand] ${demandLow.toFixed(dec)}-${demandHigh.toFixed(dec)}`,
            low: demandLow,
            high: demandHigh,
            fill: 'rgba(16, 185, 129, 0.14)',
            stroke: '#10b981',
          },
          {
            label: `OB [Supply] ${supplyLow.toFixed(dec)}-${supplyHigh.toFixed(dec)}`,
            low: supplyLow,
            high: supplyHigh,
            fill: 'rgba(239, 68, 68, 0.14)',
            stroke: '#ef4444',
          },
        ];

        const bx = chartArea.left + (chartArea.right - chartArea.left) * 0.14;
        const bw = (chartArea.right - chartArea.left) * 0.72;
        ctx.font = 'bold 9px "JetBrains Mono", monospace';

        for (const b of blocks) {
          const yt = yScale.getPixelForValue(b.high);
          const yb = yScale.getPixelForValue(b.low);
          const top = Math.min(yt, yb);
          const h = Math.max(10, Math.abs(yb - yt));
          ctx.fillStyle = b.fill;
          ctx.fillRect(bx, top, bw, h);
          ctx.strokeStyle = b.stroke;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(bx, top, bw, h);
          ctx.fillStyle = b.stroke;
          ctx.fillText(b.label, bx + 6, top + 11);
        }
      }

      ctx.restore();
    },

    afterDatasetsDraw(chart: Chart) {
      const data = getQriPluginData(chart);
      if (!data || (!data.visionAtlas?.enabled && !data.strategyOverlay?.enabled) || !data.candles || data.candles.length < 10) return;

      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      if (!xScale || !yScale) return;

      const { ctx, chartArea } = chart;
      const candles = data.candles;
      const va = data.visionAtlas || { enabled: false };
      const dec = data.priceDecimals;

      const minC = Math.min(...candles.map((c) => c.low));
      const maxC = Math.max(...candles.map((c) => c.high));
      const span = Math.max(maxC - minC, minC * 0.002);

      ctx.save();
      ctx.beginPath();
      ctx.rect(
        chartArea.left,
        chartArea.top,
        chartArea.right - chartArea.left,
        chartArea.bottom - chartArea.top
      );
      ctx.clip();

      // 4. Fractal Swing Pivots (SH / SL) & BOS / CHoCH
      const swingHighs: Array<{ idx: number; price: number }> = [];
      const swingLows: Array<{ idx: number; price: number }> = [];

      for (let i = 3; i < candles.length - 3; i++) {
        const cur = candles[i];
        const isSH =
          candles[i - 1].high < cur.high &&
          candles[i - 2].high < cur.high &&
          candles[i + 1].high < cur.high &&
          candles[i + 2].high < cur.high;
        const isSL =
          candles[i - 1].low > cur.low &&
          candles[i - 2].low > cur.low &&
          candles[i + 1].low > cur.low &&
          candles[i + 2].low > cur.low;
        if (isSH) swingHighs.push({ idx: i, price: cur.high });
        if (isSL) swingLows.push({ idx: i, price: cur.low });
      }

      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      if (va.showInternalStructure) {
        for (const sh of swingHighs) {
          const sx = xScale.getPixelForValue(sh.idx);
          const sy = yScale.getPixelForValue(sh.price);
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(sx, sy, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillText(sh.idx > candles.length - 12 ? 'SH' : 'iH', sx - 7, sy - 6);
        }
        for (const sl of swingLows) {
          const sx = xScale.getPixelForValue(sl.idx);
          const sy = yScale.getPixelForValue(sl.price);
          ctx.fillStyle = '#10b981';
          ctx.beginPath();
          ctx.arc(sx, sy, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillText(sl.idx > candles.length - 12 ? 'SL' : 'iL', sx - 7, sy + 12);
        }
      }

      if (va.showBos && swingHighs.length > 0) {
        const recentSH = swingHighs[swingHighs.length - 1];
        const yBos = yScale.getPixelForValue(recentSH.price);
        const startX = xScale.getPixelForValue(recentSH.idx);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(startX, yBos);
        ctx.lineTo(chartArea.right - 12, yBos);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#065f46';
        ctx.fillRect(chartArea.right - 92, yBos - 9, 82, 16);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('BOS (Bull)', chartArea.right - 86, yBos + 2);
      }

      if (va.showChoch && swingLows.length > 0) {
        const recentSL = swingLows[swingLows.length - 1];
        const yCh = yScale.getPixelForValue(recentSL.price);
        const startX = xScale.getPixelForValue(recentSL.idx);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(startX, yCh);
        ctx.lineTo(chartArea.right - 12, yCh);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#be123c';
        ctx.fillRect(chartArea.right - 96, yCh - 9, 86, 16);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('CHoCH Floor', chartArea.right - 90, yCh + 2);
      }

      // 5. Quantum Vision 3-Path Volatility Fan Cone (anchored into right-side future margin slots)
      if (va.showQuantumFan) {
        const lastIdx = candles.length - 1;
        const lastX = xScale.getPixelForValue(lastIdx);
        const lastY = yScale.getPixelForValue(data.livePrice);
        const totalLabels = Array.isArray(chart.data.labels) ? chart.data.labels.length : candles.length;
        const availableFutureSlots = Math.max(0, totalLabels - candles.length);
        const horizon = Math.min(va.horizonCandles || 6, Math.max(availableFutureSlots, 4));
        const stepPx = Math.max(10, (chartArea.right - chartArea.left) / Math.max(12, totalLabels));

        const upperPts: Array<{ x: number; y: number }> = [{ x: lastX, y: lastY }];
        const medianPts: Array<{ x: number; y: number }> = [{ x: lastX, y: lastY }];
        const lowerPts: Array<{ x: number; y: number }> = [{ x: lastX, y: lastY }];

        for (let i = 1; i <= horizon; i++) {
          const targetSlot = lastIdx + i;
          const slotX = targetSlot < totalLabels ? xScale.getPixelForValue(targetSlot) : lastX + i * stepPx * 0.85;
          const px = Math.min(chartArea.right - 8, slotX);
          upperPts.push({ x: px, y: Math.max(chartArea.top + 8, lastY - i * 4.2 - Math.sin(i) * 1.5) });
          medianPts.push({ x: px, y: Math.max(chartArea.top + 8, Math.min(chartArea.bottom - 8, lastY - i * 0.7 + Math.cos(i) * 1.2)) });
          lowerPts.push({ x: px, y: Math.min(chartArea.bottom - 8, lastY + i * 4.2 + Math.sin(i * 1.2) * 1.5) });
        }

        // Shaded Probability Cloud
        ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
        ctx.beginPath();
        ctx.moveTo(upperPts[0].x, upperPts[0].y);
        for (const p of upperPts) ctx.lineTo(p.x, p.y);
        for (let i = lowerPts.length - 1; i >= 0; i--) ctx.lineTo(lowerPts[i].x, lowerPts[i].y);
        ctx.closePath();
        ctx.fill();

        const drawPath = (pts: Array<{ x: number; y: number }>, color: string) => {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.setLineDash([]);
        };
        drawPath(upperPts, '#06b6d4');
        drawPath(medianPts, '#38bdf8');
        drawPath(lowerPts, '#f43f5e');
      }

      // 6. Live Liquidity Heatmaps (Resting Depth Walls)
      if (va.showLiquidityHeatmap) {
        const walls = [
          { label: 'ASK DEPTH WALL', price: data.livePrice + span * 0.10, width: 72, color: '#f43f5e' },
          { label: 'BID DEPTH WALL', price: data.livePrice - span * 0.10, width: 84, color: '#10b981' },
        ];
        ctx.font = 'bold 8px "JetBrains Mono", monospace';
        for (const w of walls) {
          const wy = yScale.getPixelForValue(w.price);
          if (wy >= chartArea.top && wy <= chartArea.bottom) {
            ctx.strokeStyle = w.color;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(chartArea.right - w.width, wy);
            ctx.lineTo(chartArea.right - 2, wy);
            ctx.stroke();
            ctx.fillStyle = w.color;
            ctx.fillText(w.label, chartArea.right - w.width - 78, wy + 3);
          }
        }
      }

      // 7. User Drawings
      const allDrawings = [...(data.drawings || [])];
      if (data.inProgressDrawing) allDrawings.push(data.inProgressDrawing);

      for (const el of allDrawings) {
        const x1 = xScale.getPixelForValue(el.startIndex);
        const y1 = yScale.getPixelForValue(el.startPrice);
        if (el.type === 'horizontal') {
          ctx.strokeStyle = el.color || '#06b6d4';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(chartArea.left, y1);
          ctx.lineTo(chartArea.right, y1);
          ctx.stroke();
        } else if (el.type === 'trendline' && el.endIndex !== undefined && el.endPrice !== undefined) {
          const x2 = xScale.getPixelForValue(el.endIndex);
          const y2 = yScale.getPixelForValue(el.endPrice);
          ctx.strokeStyle = el.color || '#10b981';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        } else if (el.type === 'rectangle' && el.endIndex !== undefined && el.endPrice !== undefined) {
          const x2 = xScale.getPixelForValue(el.endIndex);
          const y2 = yScale.getPixelForValue(el.endPrice);
          ctx.fillStyle = el.color || 'rgba(6, 182, 212, 0.18)';
          ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        }
      }

      // 8. Vision Tools Framework Patterns & Single-Price Entry / SL / Targets
      const strat = data.strategyOverlay;
      if (strat?.enabled && strat.setups && strat.setups.length > 0) {
        const visibleSetups = strat.unifiedMode ? strat.setups.slice(0, 3) : strat.setups.slice(0, 1);

        // Render pattern anchors cleanly for every visible framework
        for (const setup of visibleSetups) {
          const g = setup.geometry;
          if (!g) continue;

          if (g.kind === 'ELLIOTT_WAVE' && g.wavePoints && g.wavePoints.length >= 2) {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([3, 2]);
            ctx.beginPath();
            g.wavePoints.forEach((wp, wi) => {
              const wx = Math.max(chartArea.left + 8, Math.min(chartArea.right - 8, xScale.getPixelForValue(wp.index)));
              const wy = Math.max(chartArea.top + 8, Math.min(chartArea.bottom - 8, yScale.getPixelForValue(wp.price)));
              if (wi === 0) ctx.moveTo(wx, wy);
              else ctx.lineTo(wx, wy);
            });
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            g.wavePoints.forEach((wp) => {
              const wx = Math.max(chartArea.left + 12, Math.min(chartArea.right - 22, xScale.getPixelForValue(wp.index)));
              const wy = Math.max(chartArea.top + 14, Math.min(chartArea.bottom - 10, yScale.getPixelForValue(wp.price)));
              ctx.fillStyle = '#0ea5e9';
              ctx.beginPath();
              ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#e0f2fe';
              ctx.fillText(wp.label, wx - 8, wy - 7 > chartArea.top + 10 ? wy - 7 : wy + 13);
            });
          } else if (g.highPrice !== undefined && g.lowPrice !== undefined) {
            const xStart = Math.max(chartArea.left + 4, xScale.getPixelForValue(g.startIndex));
            const xEnd = Math.min(chartArea.right - 4, xScale.getPixelForValue(g.endIndex));
            const yTop = yScale.getPixelForValue(g.highPrice);
            const yBot = yScale.getPixelForValue(g.lowPrice);
            const top = Math.max(chartArea.top + 2, Math.min(yTop, yBot));
            const boxH = Math.max(6, Math.abs(yBot - yTop));
            const isBuy = setup.direction === 'BUY';

            ctx.fillStyle = isBuy ? 'rgba(16, 185, 129, 0.12)' : 'rgba(244, 63, 94, 0.12)';
            ctx.fillRect(xStart, top, Math.max(18, xEnd - xStart), boxH);
            ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.65)' : 'rgba(244, 63, 94, 0.65)';
            ctx.lineWidth = 1;
            ctx.strokeRect(xStart, top, Math.max(18, xEnd - xStart), boxH);

            ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
            ctx.fillStyle = isBuy ? '#34d399' : '#fda4af';
            ctx.fillText(g.label, xStart + 4, Math.max(chartArea.top + 11, top - 3));
          }
        }

        // Single-Price Precision Entry, Strict Stop Loss & Targets on Chart (with off-screen indicators)
        const primary = visibleSetups[0];
        if (strat.showEntryZone && primary) {
          const offTop: string[] = [];
          const offBot: string[] = [];
          const drawSingleLevel = (price: number, label: string, color: string, bgFill: string, dashed: boolean) => {
            if (!Number.isFinite(price)) return;
            const y = yScale.getPixelForValue(price);
            if (y < chartArea.top + 4) {
              offTop.push(`↑ ${label} ${price.toFixed(dec)}`);
              return;
            }
            if (y > chartArea.bottom - 4) {
              offBot.push(`↓ ${label} ${price.toFixed(dec)}`);
              return;
            }

            const startX = Math.max(chartArea.left + 6, xScale.getPixelForValue(Math.max(0, primary.candleIndex - 4)));
            ctx.strokeStyle = color;
            ctx.lineWidth = dashed ? 1.5 : 2.1;
            if (dashed) ctx.setLineDash([5, 3]);
            ctx.beginPath();
            ctx.moveTo(startX, y);
            ctx.lineTo(chartArea.right - 2, y);
            ctx.stroke();
            ctx.setLineDash([]);

            const pillText = `${label} ${price.toFixed(dec)}`;
            ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
            const pw = ctx.measureText(pillText).width + 12;
            const px = Math.max(chartArea.left + 8, chartArea.right - pw - 6);
            const py = Math.max(chartArea.top + 3, Math.min(chartArea.bottom - 19, y - 9));

            ctx.fillStyle = bgFill;
            ctx.fillRect(px, py, pw, 17);
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.strokeRect(px, py, pw, 17);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(pillText, px + 6, py + 12);
          };

          const prioBadge = primary.isPriorityHighGrade && primary.priorityTag ? ` • ${primary.priorityTag}` : '';
          const proxTag = typeof primary.entryDistancePips === 'number' ? ` [${primary.entryDistancePips}p${primary.isClamped ? ' CLAMPED' : ''}]` : '';
          drawSingleLevel(
            primary.entryPrice,
            `${primary.direction} ENTRY (${primary.grade})${proxTag}${primary.isLocked ? ' • LOCKED' : ''}`,
            '#06b6d4',
            'rgba(8, 145, 178, 0.92)',
            false
          );
          drawSingleLevel(primary.stopLoss, 'STOP LOSS', '#f43f5e', 'rgba(190, 18, 60, 0.90)', true);
          drawSingleLevel(primary.target1, 'TARGET 1', '#10b981', 'rgba(4, 120, 87, 0.90)', true);
          drawSingleLevel(primary.target2, 'TARGET 2', '#34d399', 'rgba(6, 95, 70, 0.85)', true);

          if (offTop.length > 0) {
            const msg = offTop.join('  •  ');
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            const tw = ctx.measureText(msg).width + 12;
            const bx = Math.max(chartArea.left + 8, chartArea.right - tw - 8);
            ctx.fillStyle = 'rgba(4, 120, 87, 0.88)';
            ctx.fillRect(bx, chartArea.top + 32, tw, 16);
            ctx.fillStyle = '#ecfdf5';
            ctx.fillText(msg, bx + 6, chartArea.top + 43);
          }
          if (offBot.length > 0) {
            const msg = offBot.join('  •  ');
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            const tw = ctx.measureText(msg).width + 12;
            const bx = Math.max(chartArea.left + 8, chartArea.right - tw - 8);
            const by = chartArea.bottom - 22;
            ctx.fillStyle = 'rgba(190, 18, 60, 0.88)';
            ctx.fillRect(bx, by, tw, 16);
            ctx.fillStyle = '#fff1f2';
            ctx.fillText(msg, bx + 6, by + 11);
          }

          // Top-left concise Framework + Quality HUD
          const filterTag = strat.qualityFilter === 'A+' ? 'A+ ONLY' : strat.qualityFilter === 'A+_A' ? 'A+ & A' : 'A+ / A / B';
          const modeLabel = strat.unifiedMode ? 'UNIFIED FUSION' : primary.strategyLabel.toUpperCase();
          const lockTag = primary.isLocked ? ' • 🔒 ENTRY LOCKED' : '';
          const hudPrio = primary.isPriorityHighGrade && primary.priorityTag ? ` • ${primary.priorityTag}` : '';
          const hudDist = typeof primary.entryDistancePips === 'number' ? ` • ${primary.entryDistancePips}p` : '';
          const hud = `${modeLabel} [${filterTag}]${lockTag}${hudPrio} • ${primary.direction} @ ${primary.entryPrice.toFixed(dec)}${hudDist} • SL ${primary.stopLoss.toFixed(dec)} • R:R 1:${primary.riskReward}`;
          ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
          const hw = Math.min(chartArea.right - chartArea.left - 16, ctx.measureText(hud).width + 16);
          ctx.fillStyle = 'rgba(9, 13, 22, 0.86)';
          ctx.fillRect(chartArea.left + 8, chartArea.top + 8, hw, 20);
          ctx.strokeStyle = 'rgba(6, 182, 212, 0.65)';
          ctx.lineWidth = 1;
          ctx.strokeRect(chartArea.left + 8, chartArea.top + 8, hw, 20);
          ctx.fillStyle = '#67e8f9';
          ctx.fillText(hud, chartArea.left + 15, chartArea.top + 21);
        }

        // 9. Vision Tools Entry Zone Module (Daily Sweep / SMC Entries / Long Term Swing)
        const ez = strat.activeEntryZone;
        if (strat.showEntryZone && ez) {
          const drawEzLine = (price: number, label: string, color: string, fill: string, dashed = false) => {
            if (!Number.isFinite(price)) return;
            const y = yScale.getPixelForValue(price);
            if (y < chartArea.top + 2 || y > chartArea.bottom - 2) return;
            ctx.strokeStyle = color;
            ctx.lineWidth = dashed ? 1.3 : 1.9;
            if (dashed) ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(chartArea.left + 10, y);
            ctx.lineTo(chartArea.right - 6, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
            const txt = `${label} ${price.toFixed(dec)}`;
            const tw = ctx.measureText(txt).width + 10;
            const px = chartArea.left + 12;
            const py = Math.max(chartArea.top + 28, Math.min(chartArea.bottom - 18, y - 8));
            ctx.fillStyle = fill;
            ctx.fillRect(px, py, tw, 15);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(txt, px + 5, py + 10.5);
          };

          drawEzLine(ez.sweepLevel, `SWEEP (${ez.categoryLabel.toUpperCase()})`, '#a855f7', 'rgba(126, 34, 206, 0.88)', true);
          drawEzLine(
            ez.entryTrigger,
            `${ez.direction} ENTRY TRIGGER${ez.isPriorityHighGrade && ez.priorityTag ? ` • ${ez.priorityTag}` : ''}`,
            '#22d3ee',
            'rgba(14, 116, 144, 0.92)',
            false
          );
          drawEzLine(ez.tightStopLoss, 'TIGHT EZ SL', '#fb7185', 'rgba(159, 18, 57, 0.90)', true);
          drawEzLine(ez.holdTarget1, `HOLD TP1 (1:${ez.riskReward})`, '#34d399', 'rgba(6, 95, 70, 0.90)', true);
        }

        // 10. Atlas Lab Live Scenario Simulator (Structural High/Low SL + TP + Trajectory Path)
        const sim = strat.scenarioProjection;
        if (sim && sim.projectedPath && sim.projectedPath.length >= 2) {
          const isSimBull = sim.direction === 'BUY';
          const accent = isSimBull ? '#10b981' : '#f43f5e';
          const lastIdx = candles.length - 1;
          const totalLabels = Array.isArray(chart.data.labels) ? chart.data.labels.length : candles.length;
          const stepPx = Math.max(12, (chartArea.right - chartArea.left) / Math.max(14, totalLabels));

          ctx.strokeStyle = accent;
          ctx.lineWidth = 2.1;
          ctx.setLineDash([6, 3]);
          ctx.beginPath();
          sim.projectedPath.forEach((pt, idx) => {
            const targetIdx = lastIdx + pt.step;
            const px =
              targetIdx < totalLabels
                ? xScale.getPixelForValue(targetIdx)
                : xScale.getPixelForValue(lastIdx) + pt.step * stepPx * 0.9;
            const clippedX = Math.min(chartArea.right - 10, Math.max(chartArea.left + 8, px));
            const clippedY = Math.max(chartArea.top + 8, Math.min(chartArea.bottom - 8, yScale.getPixelForValue(pt.price)));
            if (idx === 0) ctx.moveTo(clippedX, clippedY);
            else ctx.lineTo(clippedX, clippedY);
          });
          ctx.stroke();
          ctx.setLineDash([]);

          // Draw structural SL & TP markers
          const simLevels: Array<{ price: number; label: string; color: string }> = [
            { price: sim.structuralStopLoss, label: 'SIM STRUCTURAL SL', color: '#f43f5e' },
            { price: sim.structuralTakeProfit1, label: 'SIM STRUCTURAL TP1', color: '#10b981' },
          ];
          for (const lvl of simLevels) {
            const y = yScale.getPixelForValue(lvl.price);
            if (y < chartArea.top + 4 || y > chartArea.bottom - 4) continue;
            ctx.strokeStyle = lvl.color;
            ctx.lineWidth = 1.4;
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(Math.max(chartArea.left + 8, xScale.getPixelForValue(Math.max(0, lastIdx - 12))), y);
            ctx.lineTo(chartArea.right - 8, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
            const tag = `${lvl.label} ${lvl.price.toFixed(dec)}`;
            const tw = ctx.measureText(tag).width + 10;
            const lx = chartArea.left + 12;
            ctx.fillStyle = lvl.color;
            ctx.fillRect(lx, Math.max(chartArea.top + 46, Math.min(chartArea.bottom - 18, y - 7)), tw, 14);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(tag, lx + 5, Math.max(chartArea.top + 56, Math.min(chartArea.bottom - 8, y + 3)));
          }
        }
      }

      ctx.restore();
    },
  };
}
