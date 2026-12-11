/**
 * lib/chartjs/plugins/TradePlanOverlayPlugin.ts
 * Chart.js Overlay Plugin for Research Engine Entry Zones, Stop Losses, Targets & S/R Levels
 * Strictly synchronized with live Chart.js market conditions.
 */

import { Chart, Plugin } from 'chart.js';
import { getQriPluginData } from '../ChartPluginRegistry';

export function createTradePlanOverlayPlugin(): Plugin {
  return {
    id: 'qriTradePlanOverlay',
    afterDatasetsDraw(chart: Chart) {
      const data = getQriPluginData(chart);
      if (!data || !data.tradePlan?.enabled) return;
      if (data.strategyOverlay?.enabled && (data.strategyOverlay.setups?.length || 0) > 0) return;

      const yScale = chart.scales.y;
      if (!yScale) return;

      const { ctx, chartArea } = chart;
      const tp = data.tradePlan;
      const dec = data.priceDecimals;

      ctx.save();
      ctx.beginPath();
      ctx.rect(
        chartArea.left,
        chartArea.top,
        chartArea.right - chartArea.left,
        chartArea.bottom - chartArea.top
      );
      ctx.clip();

      ctx.font = 'bold 9px "JetBrains Mono", monospace';

      // Precise Single-Price Entry Line (supersedes wide legacy corridor box)
      const singleEntryPrice =
        tp.entryPrice !== undefined && Number.isFinite(tp.entryPrice)
          ? tp.entryPrice
          : tp.entryMin !== undefined && tp.entryMax !== undefined
          ? Number(((tp.entryMin + tp.entryMax) / 2).toFixed(dec))
          : undefined;
      if (singleEntryPrice !== undefined) {
        const yEntry = yScale.getPixelForValue(singleEntryPrice);
        if (yEntry >= chartArea.top + 4 && yEntry <= chartArea.bottom - 4) {
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(chartArea.left + 4, yEntry);
          ctx.lineTo(chartArea.right - 4, yEntry);
          ctx.stroke();
          ctx.fillStyle = '#22d3ee';
          ctx.fillText(
            `ENTRY @ ${singleEntryPrice.toFixed(dec)}`,
            chartArea.left + 8,
            yEntry - 4 > chartArea.top + 12 ? yEntry - 4 : yEntry + 12
          );
        }
      }

      const offScreenTop: string[] = [];
      const offScreenBottom: string[] = [];

      const drawHorizontalLevel = (
        price: number | undefined,
        label: string,
        color: string,
        dashed: boolean = true
      ) => {
        if (price === undefined || !Number.isFinite(price)) return;
        const y = yScale.getPixelForValue(price);
        if (y < chartArea.top + 4) {
          offScreenTop.push(`↑ ${label} ${price.toFixed(dec)}`);
          return;
        }
        if (y > chartArea.bottom - 4) {
          offScreenBottom.push(`↓ ${label} ${price.toFixed(dec)}`);
          return;
        }

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        if (dashed) ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(chartArea.left + 4, y);
        ctx.lineTo(chartArea.right - 4, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        const textY = Math.max(chartArea.top + 14, Math.min(chartArea.bottom - 6, y - 4));
        ctx.fillText(`${label} ${price.toFixed(dec)}`, chartArea.left + 10, textY);
      };

      drawHorizontalLevel(tp.stopLoss, 'STOP LOSS', '#f43f5e', true);
      drawHorizontalLevel(tp.target1, 'TARGET 1', '#10b981', true);
      drawHorizontalLevel(tp.target2, 'TARGET 2', '#34d399', true);

      // Render compact directional badges if MT5 vertical pan/scale scrolled trade levels off-screen
      if (offScreenTop.length > 0) {
        const msg = offScreenTop.join('  •  ');
        const tw = ctx.measureText(msg).width + 12;
        const bx = Math.max(chartArea.left + 8, chartArea.right - tw - 10);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
        ctx.fillRect(bx, chartArea.top + 6, tw, 16);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, chartArea.top + 6, tw, 16);
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(msg, bx + 6, chartArea.top + 17);
      }
      if (offScreenBottom.length > 0) {
        const msg = offScreenBottom.join('  •  ');
        const tw = ctx.measureText(msg).width + 12;
        const bx = Math.max(chartArea.left + 8, chartArea.right - tw - 10);
        const by = chartArea.bottom - 22;
        ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.fillRect(bx, by, tw, 16);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.7)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, tw, 16);
        ctx.fillStyle = '#fda4af';
        ctx.fillText(msg, bx + 6, by + 11);
      }

      // Indicator telemetry HUD top-left
      const ind = data.indicators;
      const hudParts: string[] = [];
      if (ind.rsi14 !== undefined) hudParts.push(`RSI(14): ${ind.rsi14}`);
      if (ind.macdHistogram !== undefined) hudParts.push(`MACD Hist: ${ind.macdHistogram}`);
      if (ind.atr14 !== undefined) hudParts.push(`ATR(14): ${ind.atr14.toFixed(dec)}`);
      if (hudParts.length > 0) {
        const hudText = hudParts.join('  |  ');
        const tw = ctx.measureText(hudText).width + 12;
        ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
        ctx.fillRect(chartArea.left + 8, chartArea.top + 6, tw, 18);
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(chartArea.left + 8, chartArea.top + 6, tw, 18);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(hudText, chartArea.left + 14, chartArea.top + 18);
      }

      ctx.restore();
    },
  };
}
