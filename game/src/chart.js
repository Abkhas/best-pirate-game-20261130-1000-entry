// SALTCHART — chart.js. The charted sea: sectors the brig has sailed.
// One job: divide the sea into a grid of sectors, track which the brig
// has charted, and report the percentage against the goal. Pure logic —
// the sim never changes course for it (tracking-only), render.js draws
// nothing from it, ui.js reads the percentage for the HUD line, and the
// record carries the sectors + the percentage. Every number is a named
// constant, never invented.
//
// The grid: 4x4 = 16 square sectors, 55x55 world units each — the sea is
// 220x220, so the grid covers it exactly. The v13 route crosses five
// sectors by delivery (31%), the goal is 30%; the staged shots show
// 25% (four sectors) until the brig enters the fifth, late on the run.
// No per-sector event — only a field in the record + trace.

import { WORLD } from './world.js';

export const CHART_COLS = 4;
export const CHART_ROWS = 4;
export const CHART_SECTOR_SIZE = 55; // world units — 4 x 55 = 220, the sea
export const CHART_TOTAL = CHART_COLS * CHART_ROWS; // 16
export const CHART_GOAL_PCT = 30; // chart 30% of the sea by delivery

/** The sector id for a point, or null outside the charted sea. */
export function sectorId(x, z) {
  const col = Math.floor((x + WORLD.half) / CHART_SECTOR_SIZE);
  const row = Math.floor((z + WORLD.half) / CHART_SECTOR_SIZE);
  if (col < 0 || col >= CHART_COLS || row < 0 || row >= CHART_ROWS) return null;
  return row * CHART_COLS + col;
}

/** A fresh chart: the sectors charted, in first-visit order. */
export function makeChart() {
  return { sectors: [] };
}

/** Chart the sector a point sits in. Returns the sector id if newly charted, else null. */
export function chartSector(chart, x, z) {
  const id = sectorId(x, z);
  if (id === null) return null;
  if (chart.sectors.includes(id)) return null;
  chart.sectors.push(id);
  return id;
}

/** Sectors charted so far. */
export function chartedCount(chart) { return chart.sectors.length; }

/** Percentage of the sea charted (rounded). */
export function chartedPct(chart) {
  return Math.round((chart.sectors.length / CHART_TOTAL) * 100);
}
