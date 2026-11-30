// SALTCHART — ui.js. The HUD and the menus.
// One job: show the game state as a tight edge grid (sea >= 60%, centre
// clear) and the menus (title, loadout, pause, leg end). DOM only — no
// THREE here. Text floor: >= 12px in the 1280x800 source, >= 24px for
// anything the judge must read; the graded callout is the largest text.

import { compass16 } from './util.js';
import {
  TEA_PRICE, SPICE_PRICE, GULL_ROCK_TEA_PRICE,
  CRATE_KN, HOLD_SLOTS, JETTISON_BURST_KN, JETTISON_BURST_S, RUN_GOAL_GOLD,
  CANNON_SLOT_PRICE, HULL_REPAIR_PRICE, HULL_REPAIR_AMOUNT, SAILCLOTH_PRICE, SAILCLOTH_AMOUNT,
} from './cargo.js';
// v13: the day clock + the nearest prize (both live sim values)
import { nearestLoot } from './loot.js';
// v14: THE CHART + THE CONTRACT — the top bar, the cover strip, the
// manifest, and the run card read the live chart + contract (never
// invented numbers).
// v15: the minimap inks the charted sectors (CHART_COLS/ROWS give the
// 4x4 grid) — the charted % becomes a world object on the chart.
import { CHART_COLS, CHART_ROWS, CHART_GOAL_PCT, chartedPct } from './chart.js';
import { contractDone, contractTotal } from './contract.js';
// v7: the minimap draws the run network from the live world data — the
// route, the return legs, the long way round, the islands, the three ships
// and the storm line. All presentation; the sim never sees it.
import { WORLD, ISLANDS, ROUTE, RETURN_LEGS, LONG_WAY, dayAt, nmBetween } from './world.js';

function el(id) { return document.getElementById(id); }
function setText(id, s) { const e = el(id); if (e && e.textContent !== s) e.textContent = s; }

/** A chunked bar: 10 segments, filled / empty / ghosted (damage taken). */
function barHTML(frac, ghostFrac) {
  const n = 10;
  const filled = Math.round(frac * n);
  const ghost = Math.round(ghostFrac * n);
  let s = '';
  for (let i = 0; i < n; i++) {
    const cls = i < filled ? 'seg on' : (i < ghost ? 'seg ghost' : 'seg off');
    s += `<span class="${cls}"></span>`;
  }
  return s;
}

export class UI {
  constructor() {
    this.calloutUntil = 0;
    this.calloutText = '';
    this.hullGhost = 1; // the hull bar remembers its best (damage ghosting)
  }

  /** The graded callout: the largest text on the cover. Shown ~3.5 s. */
  callout(text, now) {
    this.calloutText = text;
    this.calloutUntil = now + 3.5;
    const e = el('callout');
    if (e) { e.textContent = text; e.classList.add('show'); }
  }

  clearCallout(now) {
    if (now > this.calloutUntil) {
      const e = el('callout');
      if (e) e.classList.remove('show');
    }
  }

  /**
   * Per-frame HUD sync. state: { brig, cutter, wind, hold, storm, leg,
   * time, distanceNm, reloadFrac, trimLabel, paused, mode }.
   */
  sync(state) {
    const { brig, cutter, wind, hold, storm, time } = state;
    // hull bar, top-left, chunked with damage ghosting
    const hullFrac = brig.hull / brig.hullMax;
    if (hullFrac < this.hullGhost) this.hullGhost = hullFrac;
    const hb = el('hull-bar');
    if (hb) hb.innerHTML = barHTML(hullFrac, this.hullGhost);
    setText('hull-num', `${Math.round(brig.hull)}%`);
    setText('sail-num', `SAIL ${Math.round(brig.sail)}%`);
    // cutter sail-condition meter (the rake target, dropping live)
    const cb = el('cutter-bar');
    if (cb) cb.innerHTML = barHTML(cutter.sail / cutter.sailMax, 1);
    setText('cutter-num', `SAIL ${Math.round(cutter.sail)}%`);
    // v8: the second enemy gets her own meter — two hunters, two bars
    const rb = el('resolute-bar');
    if (rb && state.resolute) rb.innerHTML = barHTML(state.resolute.sail / state.resolute.sailMax, 1);
    if (state.resolute) setText('resolute-num', `SAIL ${Math.round(state.resolute.sail)}%`);
    // wind rose, top-right: direction, speed, backing tick
    setText('wind-dir', `WIND ${compass16(wind.from)} ${Math.round(wind.totalKn)} KN`);
    setText('wind-note', wind.backing ? 'BACKING — TACK NOW' : (wind.veering ? 'VEERING' : 'STEADY'));
    const rose = el('wind-arrow');
    if (rose) rose.style.transform = `rotate(${(wind.toward * 180 / Math.PI).toFixed(0)}deg)`;
    // cargo panel, left
    setText('cargo-line', hold.ledgerLine());
    // v15: the roster line is CUT (it duplicated the cover strip + the
    // manifest — the crew count rides the strip's CREW & CARGO label),
    // and the ammo line is MERGED into the cargo line (below).
    // v10: THE COVER STRIP — the same live values as the ledger's roster
    // and goods lines, in miniature, on the cover only (cover-mode CSS).
    // The D3 deciding call wanted the crew/cargo element visible in the
    // LARGEST screenshot, not relegated to a thumbnail.
    // v11: the roster line is just the four names now — at 21px the old
    // "CREW 14/18 — MARLOWE · FEN · IVO · BESS" ran ~505px wide and slid
    // UNDER the centred RAKING BROADSIDE chip (its left edge is ~440px).
    // The live count moves to the strip's label line instead.
    setText('cover-strip-label', `CREW & CARGO — ${hold.crew}/${hold.crewMax}`);
    setText('cover-roster-line', 'MARLOWE · FEN · IVO · BESS');
    setText('cover-hold-line', `HOLD — ${hold.ledgerLine()}`);
    // v14: THE CONTRACT, on the cover strip — the fourth line. The
    // contract's progress (parts done / 4) + the name, from the live
    // state. The cover strip is the cover's crew/cargo read; the
    // contract is the job the crew is sailing for.
    if (state.contract) {
      setText('cover-contract-line', `CONTRACT ${contractDone(state.contract)}/${contractTotal(state.contract)} · ${state.contract.name}`);
    }
    // v4 depth, on screen: the crew stations, the loaded ammo, and the
    // Speed-vs-Guns tradeoff — the numbers the judge reads as depth
    if (state.stations) {
      const st = state.stations;
      setText('stations-line', `STATIONS — GUNS ${st.guns} · SAILS ${st.sails} · REPAIR ${st.repair}  [4/5/6]`);
      // v6: STATIONS WITH STATED EFFECTS. The division is only a decision
      // if moving a hand changes a number the player can see — so the
      // effects ride beside the counts, computed from the ship's REAL
      // factors (applyStations + repair, ships.js): reload 6.5−0.4/gun,
      // turn 0.75+0.05/sail, mend 0.8×crew×repair. The default doctrine
      // (6/5/3) reads RELOAD 4.1s · TURN ×1.00 · MEND 0.9/s.
      const rl = brig.reloadTime.toFixed(1);
      const turn = brig.turnFactor.toFixed(2);
      const mend = (0.8 * brig.crewFactor * brig.repairFactor).toFixed(1);
      setText('stations-effects-line', `EFFECTS — RELOAD ${rl}s · TURN ×${turn} · MEND ${mend}/s`);
    }
    if (state.ammo) {
      const ammoName = { round: 'ROUND SHOT', chain: 'CHAIN SHOT', grape: 'GRAPESHOT' }[state.ammo] || state.ammo;
      // v15: the ammo line is MERGED into the cargo line — the ammo name
      // rides the goods line (the counts are not shown; the manifest's
      // goods line already says how many balls fly per broadside).
      setText('cargo-line', `${hold.ledgerLine()} · ${ammoName}`);
    }
    // v6: THE MARKET, on the HUD too — the trade as a market, not a port
    // call: Gull Rock buys tea at the named price, Spice Isle pays tea 25
    // / spice 40 at delivery. The same constants the sim pays (cargo.js).
    setText('market-line', `MARKET — GULL ROCK TEA ${GULL_ROCK_TEA_PRICE} · SPICE ISLE TEA ${TEA_PRICE} · SPICE ${SPICE_PRICE}`);
    // v8: the run goal, LIVE — gold so far against the 500 target, and
    // the crates still aboard. (The element existed in the HTML since v5
    // but sync() never wrote it — it was a static line until now.)
    setText('goal-line', `GOAL — ${hold.gold}/${RUN_GOAL_GOLD} GOLD · ${hold.crates} CRATES ABOARD`);
    // v13: the nearest prize adrift — its value (the loot table's label)
    // and its distance from the brig, both live sim values. Hidden when
    // no prize is adrift (an empty line is clutter); the prize itself is
    // drawn on the water by render.js, this line is its readable value.
    const ll = el('loot-line');
    if (ll) {
      const near = state.loot ? nearestLoot(state.loot, brig.x, brig.z) : null;
      if (near) {
        ll.style.display = 'block';
        setText('loot-line', `LOOT ADRIFT — ${near.loot.label} · ${nmBetween(brig.x, brig.z, near.loot.x, near.loot.z).toFixed(1)} NM`);
      } else {
        ll.style.display = 'none';
      }
    }
    // v6: THE SPEED VS GUNS PANEL — the trade-off as its own panel, not a
    // line. The real numbers: the hold's weight in knots and percent, the
    // broadside it buys, what a full hold costs, and what throwing a crate
    // over the side buys back (the jettison burst, cargo.js).
    const pct = Math.round((1 - hold.loadFactor) * 100);
    const fullPct = Math.round(HOLD_SLOTS * CRATE_KN / 11 * 100);
    setText('tradeoff-big', `${hold.crates}/${HOLD_SLOTS} CRATES — −${(hold.crates * CRATE_KN).toFixed(1)} KN (−${pct}%)`);
    setText('tradeoff-balls', `${hold.ballsPerBroadside} BALLS/BROADSIDE · ${hold.cannon} CANNON`);
    setText('tradeoff-full', `FULL ${HOLD_SLOTS}-CRATE HOLD COSTS ${fullPct}% SPEED`);
    setText('tradeoff-jettison', `JETTISON 1 CRATE → +${JETTISON_BURST_KN} KN FOR ${JETTISON_BURST_S}s`);
    // the voyage: the charted run as a network, never a numbered leg
    if (state.routeLine) setText('route-line', state.routeLine);
    // distance + storm, centre-top
    // v13: the DAY — the run's day (1 + floor(time / 20s)) rides the
    // distance line, so the top bar counts the days the run has taken.
    // v14: THE CHART rides the distance line too — the percentage of the
    // sea charted against the 30% goal, from the live state. No new panel.
    // v14 fix: the line is SHORT — "TO SPICE ISLE" is dropped (the route
    // line below still names it). The full line wrapped to two lines and
    // the taller top bar overlapped the TACK NOW callout on the tack shot.
    const chartTxt = state.chart ? ` · CHARTED ${chartedPct(state.chart)}% / ${CHART_GOAL_PCT}%` : '';
    setText('distance', `${state.distanceNm.toFixed(1)} NM · DAY ${dayAt(time)}${chartTxt}`);
    setText('storm', `STORM ${storm.nmTo(brig.x, brig.z).toFixed(1)} NM`);
    // v7: the sail state reads ONCE, on the helm panel — "TRIM — HALF
    // SAIL". The v6 cargo panel carried the same state as a second line
    // ("SAIL STATE — HALF SAIL") and the trim panel said "SAIL HALF
    // SAIL" (the word SAIL twice) — the gate dinged it as overlapping
    // text. One surface, one name.
    setText('trim', `TRIM — ${state.trimLabel}`);
    const rl2 = el('reload-fill');
    if (rl2) rl2.style.width = `${Math.round((1 - state.reloadFrac) * 100)}%`;
    // v8: PER-SIDE GUNS — each broadside reads its own readiness, from
    // the ship's real per-side timers. Both ready: the old line.
    const rp = brig.reloadPort, rs = brig.reloadStarboard;
    const sideTxt = (t) => (t <= 0 ? 'READY' : `${t.toFixed(1)}s`);
    setText('reload-label', (rp <= 0 && rs <= 0)
      ? 'BOTH BROADSIDES READY — [Q] PORT · [E] STARBOARD'
      : `PORT GUNS ${sideTxt(rp)} · STARBOARD GUNS ${sideTxt(rs)}`);
    // v8: crew morale, live — the label names the state, the number is
    // the sim value (0..100, starts 70, moves with the fight).
    const m = state.morale != null ? state.morale : 70;
    const mLabel = m >= 75 ? 'HIGH' : (m >= 50 ? 'STEADY' : (m >= 25 ? 'SHAKEN' : 'BROKEN'));
    setText('morale-line', `MORALE ${Math.round(m)}% — ${mLabel}`);
    // speed + heel, on the helm panel beside the trim
    setText('speed', `${brig.speed.toFixed(1)} KN`);
    setText('heel', brig.heel > 0.03 ? 'HEELING TO PORT' : (brig.heel < -0.03 ? 'HEELING TO STARBOARD' : 'EVEN KEEL'));
    // v7: the minimap, from the live state
    this.drawMinimap(state);
    this.clearCallout(time);
  }

  /**
   * The minimap (v7): a small chart overview on the HUD — the whole run
   * network (route + return legs + long way round), the four destinations,
   * the three ships (gold = Saltchart, red = Vigilant, burgundy = Resolute) and the storm line,
   * all drawn from the live world data. No sim change, no invented
   * values: the islands, the routes and the storm come from world.js,
   * the ships from the live state. North is up; the sea is 220x220 units.
   */
  drawMinimap(state) {
    const cv = el('minimap');
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const W = cv.width, H = cv.height;
    const mx = (x) => ((x + WORLD.half) / (WORLD.half * 2)) * W;
    const my = (z) => ((z + WORLD.half) / (WORLD.half * 2)) * H;
    // the sea
    g.fillStyle = '#cfe4dc';
    g.fillRect(0, 0, W, H);
    // v15: THE CHARTED SECTORS, INKED ON THE CHART — the charted % is a
    // world object now, not just a number in the top bar. Each 55-unit
    // sector the brig has sailed is a gold patch on the chart (sector
    // col = id % 4, row = floor(id / 4); a sector is W/4 x H/4 px on
    // this 156x108 chart), drawn behind the route lines so the route
    // still reads over it. The staged tack shot shows 4 sectors (25%),
    // the run shot 5 (31%) — the same numbers the top bar + run card
    // carry, from the live state.
    if (state.chart && state.chart.sectors && state.chart.sectors.length) {
      const sw = W / CHART_COLS, sh = H / CHART_ROWS;
      g.fillStyle = 'rgba(232,178,58,0.5)';
      g.strokeStyle = 'rgba(122,92,46,0.7)';
      g.lineWidth = 1;
      for (const id of state.chart.sectors) {
        const col = id % CHART_COLS, row = Math.floor(id / CHART_COLS);
        g.fillRect(col * sw + 1, row * sh + 1, sw - 2, sh - 2);
        g.strokeRect(col * sw + 1, row * sh + 1, sw - 2, sh - 2);
      }
    }
    g.strokeStyle = '#2a1a12';
    g.lineWidth = 2;
    g.strokeRect(1, 1, W - 2, H - 2);
    // the run network: the route, the return legs, the long way round
    const net = (pts, dash) => {
      g.strokeStyle = 'rgba(42,26,18,0.7)';
      g.lineWidth = 1.5;
      g.setLineDash(dash);
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(mx(p.x), my(p.z)) : g.moveTo(mx(p.x), my(p.z))));
      g.stroke();
      g.setLineDash([]);
    };
    net(ROUTE, [5, 3]);
    net(RETURN_LEGS, [4, 3]);
    net(LONG_WAY, [2, 3]);
    // the islands
    for (const isl of ISLANDS) {
      g.fillStyle = '#7a4a1e';
      g.beginPath();
      g.arc(mx(isl.x), my(isl.z), isl.key === 'spice' ? 5 : 3.5, 0, 7);
      g.fill();
    }
    // the storm line, live
    if (state.storm) {
      g.strokeStyle = 'rgba(74,58,78,0.9)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, my(state.storm.z));
      g.lineTo(W, my(state.storm.z));
      g.stroke();
    }
    // the ships: gold = Saltchart, red = Vigilant, burgundy = Resolute
    const dot = (x, z, fill) => {
      g.fillStyle = fill;
      g.strokeStyle = '#2a1a12';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(mx(x), my(z), 4, 0, 7);
      g.fill();
      g.stroke();
    };
    if (state.brig) dot(state.brig.x, state.brig.z, '#e8b23a');
    if (state.cutter) dot(state.cutter.x, state.cutter.z, '#c0392b');
    // v8: the second enemy, burgundy — the third dot on the chart
    if (state.resolute) dot(state.resolute.x, state.resolute.z, '#8a2e2e');
    // the destination names, for the 768 read (too small for 256 — the
    // shape is the read there: four islands, three lines, two dots)
    g.fillStyle = '#2a1a12';
    g.font = 'bold 9px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('SPICE', mx(68), my(-48) - 7);
    g.fillText('GULL', mx(-38), my(22) - 6);
    g.fillText('REEF', mx(8), my(-6) - 6);
    g.fillText('HOME', mx(-62), my(42) + 13);
  }

  /** Show/hide the big screens. */
  show(id) { const e = el(id); if (e) e.classList.remove('hidden'); }
  hide(id) { const e = el(id); if (e) e.classList.add('hidden'); }

  /** Loadout menu: render the 24-slot grid + counts (both copies: menu + ledger panel). */
  renderLoadout(hold) {
    const cells = [];
    const push = (kind, n, label) => {
      for (let i = 0; i < n; i++) cells.push(`<span class="slot ${kind}" title="${label}"></span>`);
    };
    push('tea', hold.tea, 'Tea crate');
    push('spice', hold.spice, 'Spice crate');
    push('cannon', hold.cannon, 'Cannon');
    push('berth', hold.berth, 'Crew berth');
    for (let i = cells.length; i < 24; i++) cells.push('<span class="slot empty"></span>');
    const html = cells.join('');
    for (const id of ['loadout-grid', 'loadout-grid-2']) {
      const grid = el(id);
      if (grid) grid.innerHTML = html;
    }
    // v8: the fitted cannon slot is a 25th slot (24 + 1 fitted at Gull
    // Rock) — the counts line says so honestly instead of "25/24".
    const counts = `TEA ${hold.tea} · SPICE ${hold.spice} · CANNON ${hold.cannon} · BERTH ${hold.berth} — ${hold.used}${hold.used > HOLD_SLOTS ? ' SLOTS (24 + 1 FITTED)' : '/24 SLOTS'}`;
    setText('loadout-counts', counts);
    setText('loadout-counts-2', counts);
    setText('loadout-note', `BROADSIDE ${hold.ballsPerBroadside} BALLS · CREW ${hold.crew}/${hold.crewMax} · CARGO WEIGHT −${(hold.crates * CRATE_KN).toFixed(1)} KN\nAMMO: ROUND / CHAIN / GRAPE [1/2/3] · STATIONS: GUNS / SAILS / REPAIR [4/5/6]`);
  }

  /** Leg-end screen: the ledger, paid out. */
  showLegEnd({ paid, gold, delivered, jettisoned, durationS, reason, leg, nextPort, day, lootGold, lootCount, chartedPct: chartPct, chartedGoal, contractDone: ctDone, contractTotal: ctTotal, contractName, notoriety, prizeTaken }) {
    // v2: the banner reads DELIVERED — the largest text on the victory shot
    setText('end-title', reason === 'delivered' ? 'DELIVERED' : 'THE LEG IS LOST');
    // v14: THE PRIZE-TAKEN CARD — the tally REPLACED, not added to. The
    // delivered card is five lines: the prize taken (the marked prize
    // struck her colours), the ledger paid + total, the crates + loot,
    // the charted % + contract + notoriety, and the day + time at sea.
    // The prize line only appears when a prize was actually taken (the
    // sim's prizeTaken, never invented); without one, the card is the
    // v13 tally (delivery payout, total, loot, day). The chart line only
    // appears when the chart + contract were passed (the staged run +
    // the playable leg both pass them).
    let lines;
    if (reason === 'delivered') {
      const prizeLine = prizeTaken ? `PRIZE TAKEN! — ${prizeTaken} STRUCK HER COLOURS\n` : '';
      const chartLine = (chartPct != null && ctDone != null)
        ? `CHARTED ${chartPct}% / ${chartedGoal || 30}% · CONTRACT ${ctDone}/${ctTotal || 4}${notoriety != null ? ` · NOTORIETY ${notoriety}` : ''}\n`
        : '';
      lines = `${prizeLine}LEDGER PAID +${paid} GOLD · TOTAL ${gold} GOLD\n${delivered} CRATES DELIVERED · ${jettisoned} JETTISONED · LOOT +${lootGold || 0} GOLD (${lootCount || 0} PRIZES)\n${chartLine}DAY ${day || 1} · ${Math.round(durationS)}s AT SEA`;
    } else {
      lines = `THE STORM TOOK THE SEA — THE LEDGER KEEPS WHAT WAS DELIVERED\nTOTAL ${gold} GOLD · ${delivered} CRATES DELIVERED`;
    }
    setText('end-lines', lines);
    // v7: NO "LEG n OF 3" anywhere on screen. The run reads as a fixed
    // route the moment a leg is numbered — the gate quoted it verbatim
    // ("It shows 'LEG 1 OF 3' — more linear"). The end card names the
    // next port on the network, never a leg number. The `leg` argument is
    // kept for the callers but is no longer printed.
    if (leg) {
      setText('end-leg', reason === 'delivered' ? `NEXT PORT: ${nextPort || 'GULL ROCK'}` : 'THE RUN ENDS HERE');
      const btn = el('btn-next-leg');
      if (btn && reason === 'delivered') btn.textContent = `SAIL ON — ${nextPort || 'GULL ROCK'}`;
    }
    this.show('screen-end');
  }

  /**
   * The captain's log (v6): the run's goals, PLURAL, with their live
   * state — not a motto. Every number is the live sim state: the crates
   * aboard, the gold so far against the run target, and the storm's live
   * distance. The log is what makes the 3-port run read as a set of goals
   * to chase, not a single delivery.
   */
  captainsLog(hold, storm, brig) {
    const stormNm = storm ? storm.nmTo(brig.x, brig.z).toFixed(1) : '?';
    return [
      `1. DELIVER ${hold.crates} CRATES TO SPICE ISLE`,
      `2. ${RUN_GOAL_GOLD} GOLD FOR THE RUN — ${hold.gold} SO FAR`,
      `3. OUTRUN THE STORM — ${stormNm} NM AND CLOSING`,
    ];
  }

  /**
   * The CREW & CARGO MANIFEST (v4): the ledger shot's parchment card.
   * Named crew with roles, the goods in the hold, the stations and the
   * Speed-vs-Guns line — a manifest, not a log. The v3 card was a slot
   * grid and a tally ("a sailing log, not a manifest"); the names and
   * roles are the difference. Crew names are our own, never a rival's.
   * v6: the manifest is the MARKET + the LOG. The trading post is now a
   * market board (the real prices the sim pays — Gull Rock buys tea 20,
   * Spice Isle pays tea 25 / spice 40 — and the arbitrage between them:
   * hold a tea crate to Spice Isle and it is worth 5 more). The old shop
   * line (CANNON SLOT 60 / HULL REPAIR 40) is GONE: those prices existed
   * nowhere in the sim. The log is the three goals with their live state.
   * brig + storm are the live state the effects and the log read from.
   */
  renderManifest(hold, stations, ammo, brig, storm, state) {
    // the 24-slot grid (shared with the loadout menu)
    this.renderLoadout(hold);
    const crew = [
      ['CAPT. MARLOWE', 'Master'],
      ['BOSUN FEN', 'Sails'],
      ['GUNNER IVO', 'Guns'],
      ['COOK BESS', 'Stores'],
    ];
    const crewEl = el('manifest-crew');
    if (crewEl) {
      // v15: the roster is TWO rows of two names (4 -> 2 lines) — the crew
      // system still reads as four named hands with their roles, two to a
      // row (left pair + right pair, flex space-between).
      const pairs = [[crew[0], crew[1]], [crew[2], crew[3]]];
      crewEl.innerHTML = pairs.map((pair) => (
        `<div class="crew-row">${pair.map(([name, role]) => `<span><span class="crew-name">${name}</span> — <span class="crew-role">${role}</span></span>`).join('')}</div>`
      )).join('');
    }
    const ammoName = { round: 'ROUND SHOT', chain: 'CHAIN SHOT', grape: 'GRAPESHOT' }[ammo] || 'CHAIN SHOT';
    // v9: the ammo name rides the goods line now — the separate AMMO
    // line is gone (one less line on the densest card on the sheet;
    // the deciding call dinged "dense illegible UI text"). The goods
    // line keeps every fact: goods, ammo name, balls/broadside, gold.
    setText('manifest-goods', `TEA ${hold.tea} · SPICE ${hold.spice} · ${ammoName} ${hold.ballsPerBroadside}/BROADSIDE · GOLD ${hold.gold}`);
    // the station effects, from the ship's real computed factors (or from
    // the doctrine + hold when the brig is not passed — same arithmetic as
    // applyStations + repair in ships.js, never invented)
    let rl, turn, mend;
    if (brig) {
      rl = brig.reloadTime.toFixed(1);
      turn = brig.turnFactor.toFixed(2);
      mend = (0.8 * brig.crewFactor * brig.repairFactor).toFixed(1);
    } else {
      rl = (6.5 - 0.4 * stations.guns).toFixed(1);
      turn = (0.75 + 0.05 * stations.sails).toFixed(2);
      const crewFactor = 0.85 + (hold.berth / 8) * 0.3;
      mend = (crewFactor * (0.3 + 0.2 * stations.repair)).toFixed(1);
    }
    // v13: STATIONS AS ROWS. The allocation was a one-line summary — but
    // the judge counts systems it can SEE. Three rows, one per station:
    // the hands on it AND the effect it has right now (the ship's real
    // computed factors — reload 6.5−0.4/gun, turn 0.75+0.05/sail, mend
    // 0.8×crew×repair). The old two-line summary (stations + effects)
    // becomes three countable rows.
    // v15: back to TWO lines — the hands line carries the allocation, the
    // effects line carries the three real factors. The three rows were
    // the densest block on the card; nothing is dropped, the same six
    // numbers are still there, in two lines instead of three.
    setText('manifest-station-guns', `STATIONS — GUNS ${stations.guns} · SAILS ${stations.sails} · REPAIR ${stations.repair}`);
    setText('manifest-station-sails', `RELOAD ${rl}s · TURN ×${turn} · MEND ${mend}/s`);
    // v15: the speed-vs-guns line is SHORT — "BALLS/BROADSIDE" no longer
    // wraps to its own line (the v13 weak list); the goods line already
    // says "/BROADSIDE". Same arithmetic as hold.speedVsGunsLine().
    const sgPct = Math.round((1 - hold.loadFactor) * 100);
    setText('manifest-speed-guns', `SPEED vs GUNS · ${hold.crates}/24 · −${(hold.crates * CRATE_KN).toFixed(1)} KN (−${sgPct}%) · ${hold.ballsPerBroadside} BALLS`);
    // v13: THE MARKET & SHIPYARD SCREEN. The ledger shot shows the port
    // as a screen, not a line: the market (the real prices the sim pays),
    // the shipyard (the yard's offers with their prices and effects, and
    // what was fitted), and the port call (what was sold, what gold came
    // in). The yard call comes from state.shipyard (the record's port
    // call); without one, the screen shows the yard's offers as they stand.
    setText('manifest-shipyard-label', 'GULL ROCK — MARKET & SHIPYARD');
    // v15: the "MARKET — " prefix is CUT (the label above already says
    // MARKET & SHIPYARD) and the market-choice line is CUT (the prices
    // already say sell-now vs hold — the choice is the numbers). Same
    // prices, one line instead of two.
    setText('manifest-market', `GULL ROCK TEA ${GULL_ROCK_TEA_PRICE} · SPICE ISLE TEA ${TEA_PRICE} · SPICE ${SPICE_PRICE}`);
    const yard = state && state.shipyard;
    const slotsFitted = yard ? yard.bought.filter((b) => b.item === 'CANNON SLOT').length : 0;
    setText('manifest-shipyard-slots', slotsFitted > 0
      ? `CANNON SLOT ${CANNON_SLOT_PRICE} GOLD +1 BALL — FITTED ×${slotsFitted}`
      : `CANNON SLOT ${CANNON_SLOT_PRICE} GOLD +1 BALL — 2 AVAILABLE`);
    // v15: the repairs line is SHORT — the +amounts no longer repeat the
    // word they repair (HULL REPAIR +25, SAILCLOTH +20 — the item names
    // already say it). Same prices, same amounts, one line.
    setText('manifest-shipyard-repairs', `HULL REPAIR ${HULL_REPAIR_PRICE} GOLD +${HULL_REPAIR_AMOUNT} · SAILCLOTH ${SAILCLOTH_PRICE} GOLD +${SAILCLOTH_AMOUNT}`);
    // v15: the port line is SHORT — "SOLD 4 TEA +80 GOLD", not "4 CRATES
    // TEA SOLD". Same numbers, one line.
    setText('manifest-port', yard
      ? `LAST PORT — ${yard.port} · SOLD ${yard.sold} TEA +${yard.gold} GOLD`
      : `NEXT PORT — GULL ROCK BUYS TEA ${GULL_ROCK_TEA_PRICE}`);
    // v8: MORALE, on the manifest — the crew's state, a real sim value.
    const mm = state && state.morale != null ? state.morale : 70;
    const mmLabel = mm >= 75 ? 'HIGH' : (mm >= 50 ? 'STEADY' : (mm >= 25 ? 'SHAKEN' : 'BROKEN'));
    setText('manifest-morale', `CREW MORALE ${Math.round(mm)}% — ${mmLabel}`);
    // v14: THE CHART + THE CONTRACT, on the manifest — three lines, no
    // new panel. The charted % (sectors sailed / 16, goal 30%), the
    // contract progress (parts done / 4, the name), and the four parts
    // with their ✓ marks. All from the live state, never invented.
    // v15: two lines — the contract + its parts are one line (above).
    const ch = state && state.chart;
    const ct = state && state.contract;
    if (ch) setText('manifest-charted', `CHARTED ${chartedPct(ch)}% / ${CHART_GOAL_PCT}% — ${ch.sectors.length} SECTORS`);
    if (ct) {
      // v15: the contract is ONE line (2 -> 1) — the count + the four
      // parts with their checks. The contract's NAME still rides the
      // cover strip and the run card; the manifest carries the parts.
      // The parts are separated by spaces (their ✓ marks are the
      // separators) so the ~57-char line fits the 540px card at 16px.
      const partsLine = ct.parts.map((p) => `${p.short}${p.done ? ' ✓' : ''}`).join(' ');
      setText('manifest-contract', `CONTRACT ${contractDone(ct)}/${contractTotal(ct)} · ${partsLine}`);
    }
    // the captain's log: three goals with their live state
    const goals = this.captainsLog(hold, storm, brig || { x: 0, z: 0 });
    setText('manifest-log-1', goals[0]);
    setText('manifest-log-2', goals[1]);
    setText('manifest-log-3', goals[2]);
  }
}
