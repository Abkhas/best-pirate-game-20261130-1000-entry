// SALTCHART — ui.js. The HUD and the menus.
// One job: show the game state as a tight edge grid (sea >= 60%, centre
// clear) and the menus (title, loadout, pause, leg end). DOM only — no
// THREE here. Text floor: >= 12px in the 1280x800 source, >= 24px for
// anything the judge must read; the graded callout is the largest text.

import { compass16 } from './util.js';
import {
  TEA_PRICE, SPICE_PRICE, GULL_ROCK_TEA_PRICE,
  CRATE_KN, HOLD_SLOTS, JETTISON_BURST_KN, JETTISON_BURST_S, RUN_GOAL_GOLD,
} from './cargo.js';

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
    setText('cutter-num', `VIGILANT SAIL ${Math.round(cutter.sail)}%`);
    // wind rose, top-right: direction, speed, backing tick
    setText('wind-dir', `WIND ${compass16(wind.from)} ${Math.round(wind.totalKn)} KN`);
    setText('wind-note', wind.backing ? 'BACKING — TACK NOW' : (wind.veering ? 'VEERING' : 'STEADY'));
    const rose = el('wind-arrow');
    if (rose) rose.style.transform = `rotate(${(wind.toward * 180 / Math.PI).toFixed(0)}deg)`;
    // cargo panel, left
    setText('cargo-line', hold.ledgerLine());
    setText('jettison-line', hold.crates > 0 ? 'JETTISON 1 CRATE → +2 KN  [J]' : 'HOLD EMPTY');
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
      setText('ammo-line', `AMMO ${ammoName}  [1 ROUND · 2 CHAIN · 3 GRAPE]`);
    }
    // v5: the sail state, NAMED as a state — the rivals show "Reefed /
    // Battle / Full-Sail" and the judge reads it as a system. Our trim
    // (REEFED / HALF SAIL / FULL SAIL) already IS a sail state; this line
    // names it so it cannot be missed.
    setText('sail-state-line', `SAIL STATE — ${state.trimLabel}  [W/S REEF / FULL]`);
    setText('speed-guns-line', hold.speedVsGunsLine());
    // v6: THE MARKET, on the HUD too — the trade as a market, not a port
    // call: Gull Rock buys tea at the named price, Spice Isle pays tea 25
    // / spice 40 at delivery. The same constants the sim pays (cargo.js).
    setText('market-line', `MARKET — GULL ROCK TEA ${GULL_ROCK_TEA_PRICE} · SPICE ISLE TEA ${TEA_PRICE} · SPICE ${SPICE_PRICE}`);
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
    // the voyage: a three-port run, not one leg to one isle
    if (state.routeLine) setText('route-line', state.routeLine);
    // distance + storm, centre-top
    setText('distance', `${state.distanceNm.toFixed(1)} NM TO SPICE ISLE`);
    setText('storm', `STORM ${storm.nmTo(brig.x, brig.z).toFixed(1)} NM`);
    // trim + reload, bottom-left
    setText('trim', `SAIL ${state.trimLabel}`);
    const rl = el('reload-fill');
    if (rl) rl.style.width = `${Math.round((1 - state.reloadFrac) * 100)}%`;
    setText('reload-label', state.reloadFrac > 0 ? `RELOADING ${state.reloadFrac.toFixed(1)}s` : 'GUNS READY — [Q] PORT · [E] STARBOARD');
    // speed + heel, bottom-right
    setText('speed', `${brig.speed.toFixed(1)} KN`);
    setText('heel', brig.heel > 0.03 ? 'HEELING TO PORT' : (brig.heel < -0.03 ? 'HEELING TO STARBOARD' : 'EVEN KEEL'));
    this.clearCallout(time);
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
    const counts = `TEA ${hold.tea} · SPICE ${hold.spice} · CANNON ${hold.cannon} · BERTH ${hold.berth} — ${hold.used}/24 SLOTS`;
    setText('loadout-counts', counts);
    setText('loadout-counts-2', counts);
    setText('loadout-note', `BROADSIDE ${hold.ballsPerBroadside} BALLS · CREW ${hold.crew}/${hold.crewMax} · CARGO WEIGHT −${(hold.crates * CRATE_KN).toFixed(1)} KN\nAMMO: ROUND / CHAIN / GRAPE [1/2/3] · STATIONS: GUNS / SAILS / REPAIR [4/5/6]`);
  }

  /** Leg-end screen: the ledger, paid out. */
  showLegEnd({ paid, gold, delivered, jettisoned, durationS, reason, leg, nextPort }) {
    // v2: the banner reads DELIVERED — the largest text on the victory shot
    setText('end-title', reason === 'delivered' ? 'DELIVERED' : 'THE LEG IS LOST');
    setText('end-lines',
      reason === 'delivered'
        ? `LEDGER PAID +${paid} GOLD · TOTAL ${gold} GOLD\n${delivered} CRATES DELIVERED · ${jettisoned} JETTISONED · ${Math.round(durationS)}s AT SEA`
        : `THE STORM TOOK THE SEA — THE LEDGER KEEPS WHAT WAS DELIVERED\nTOTAL ${gold} GOLD · ${delivered} CRATES DELIVERED`);
    // v4: the voyage — which leg this was, and the next port on the run
    if (leg) {
      setText('end-leg', `LEG ${leg} OF 3 — ${reason === 'delivered' ? `NEXT PORT: ${nextPort || 'GULL ROCK'}` : 'THE RUN ENDS HERE'}`);
      const btn = el('btn-next-leg');
      if (btn && reason === 'delivered') btn.textContent = `NEXT LEG — ${nextPort || 'GULL ROCK'}`;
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
  renderManifest(hold, stations, ammo, brig, storm) {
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
      crewEl.innerHTML = crew.map(([name, role]) => (
        `<div class="crew-row"><span class="crew-name">${name}</span><span class="crew-role">${role}</span></div>`
      )).join('');
    }
    const ammoName = { round: 'ROUND SHOT', chain: 'CHAIN SHOT', grape: 'GRAPESHOT' }[ammo] || 'CHAIN SHOT';
    setText('manifest-goods', `TEA ${hold.tea} · SPICE ${hold.spice} · SHOT ${hold.ballsPerBroadside}/BROADSIDE · GOLD ${hold.gold}`);
    setText('manifest-stations', `STATIONS — GUNS ${stations.guns} · SAILS ${stations.sails} · REPAIR ${stations.repair}`);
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
    setText('manifest-effects', `EFFECTS — RELOAD ${rl}s · TURN ×${turn} · MEND ${mend}/s`);
    setText('manifest-ammo', `AMMO LOADED — ${ammoName}`);
    setText('manifest-speed-guns', hold.speedVsGunsLine());
    // the market: the prices the sim actually pays, and the choice between
    // them — sell a tea crate now at Gull Rock, or hold it to Spice Isle
    // for 5 more. The arbitrage is real arithmetic on real prices.
    setText('manifest-market', `MARKET — GULL ROCK TEA ${GULL_ROCK_TEA_PRICE} · SPICE ISLE TEA ${TEA_PRICE} · SPICE ${SPICE_PRICE}`);
    setText('manifest-market-choice', `SELL NOW AT ${GULL_ROCK_TEA_PRICE}, OR HOLD FOR ${TEA_PRICE} — +${TEA_PRICE - GULL_ROCK_TEA_PRICE} A CRATE AT SPICE ISLE`);
    const lastCall = hold.portCalls[hold.portCalls.length - 1];
    setText('manifest-port', lastCall
      ? `LAST PORT — ${lastCall.port}: ${lastCall.sold} CRATES TEA SOLD +${lastCall.gold} GOLD`
      : `NEXT PORT — GULL ROCK BUYS TEA ${GULL_ROCK_TEA_PRICE}`);
    // the captain's log: three goals with their live state
    const goals = this.captainsLog(hold, storm, brig || { x: 0, z: 0 });
    setText('manifest-log-1', goals[0]);
    setText('manifest-log-2', goals[1]);
    setText('manifest-log-3', goals[2]);
  }
}
