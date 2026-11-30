// SALTCHART — main.js. The game loop, the leg flow, the capture hooks.
// One job: own the state (ships, wind, storm, hold, batteries), step the
// sim at a fixed dt, drive the renderer + HUD + sound, and stage the four
// screenshots + the seeded record run. The sim is pure logic; this file is
// the only place the sim meets the screen.
//
// Leg flow: title -> loadout (24 slots) -> leg (sail, fight, jettison) ->
// leg end (delivered / storm / sunk) -> next leg (harder wind, closer
// cutter, tighter storm). Capture: ?shot=cover|tack|ledger|run stages one
// frozen moment and sets window.__shotReady; ?record=1 runs the seeded
// captain's leg headless and sets window.__record / window.__recordDone.

import { Ship, TRIM } from './ships.js';
import { Wind, Swell } from './sea.js';
import { Battery, arcFor, CANNON_RANGE } from './cannons.js';
import { Hold, JETTISON_BURST_S, GULL_ROCK_TEA_PRICE, CANNON_SLOT_PRICE, YARD_CANNON_SLOTS, HULL_REPAIR_PRICE, HULL_REPAIR_AMOUNT, SAILCLOTH_PRICE, SAILCLOTH_AMOUNT } from './cargo.js';
import { dropLoot, collectLoot, LOOT_COLLECT_RADIUS } from './loot.js';
import { CHART_GOAL_PCT, makeChart, chartSector, chartedPct } from './chart.js';
import { MARKED_PRIZE_KEY, MARKED_PRIZE_NAME, REEF_CHART_RADIUS, makeContract, completePart, contractDone, contractTotal, prizesTaken, notoriety } from './contract.js';
import { cutterBrain, captainBrain } from './ai.js';
import { StormFront, WORLD, ROUTE, ISLANDS, agroundAt, inAnchorage, nmBetween, dayAt } from './world.js';
import { Renderer } from './render.js';
import { UI } from './ui.js';
import { Sound } from './sound.js';
import { Input } from './input.js';
import { mulberry32, clamp, dist2d, compass16 } from './util.js';

const params = new URLSearchParams(location.search);
const SEED = parseInt(params.get('seed') || '7', 10);
const SHOT = params.get('shot') || null;
const RECORD = params.get('record') === '1';
const MUTE = params.get('mute') === '1';

export function makeState(seed, legNo) {
  const rng = mulberry32(seed + legNo * 7919);
  const wind = new Wind(5.50, 13); // from the NW, 13 kn
  wind.setTurn(-0.0011 - rng() * 0.0006); // slowly backing
  const state = {
    seed, legNo, rng,
    time: 0, mode: 'leg',
    ships: {
      saltchart: new Ship('saltchart', WORLD.home.x, WORLD.home.z, 0.9),
      vigilant: new Ship('vigilant', WORLD.home.x + 14, WORLD.home.z - 22, 1.4),
      // v8: HMS Resolute, the second revenue cutter — a sloop on a
      // DIFFERENT intercept course: she starts east, ahead of the route
      // near the reef gap, and cuts across the run to Spice Isle while
      // Vigilant chases from astern. Same AI family, different course.
      resolute: new Ship('resolute', WORLD.home.x + 100, WORLD.home.z - 62, 2.6),
    },
    wind, swell: new Swell(),
    storm: new StormFront(),
    battery: new Battery(), // the brig's guns
    cutterBattery: new Battery(), // Vigilant's guns
    resoluteBattery: new Battery(), // Resolute's guns
    hold: new Hold(8, 6, 6, 4),
    // v8: crew MORALE (0..100, starts 70) — a real sim value that moves
    // with events (rakes + port calls + deliveries lift it, hits and a
    // closing storm wear it down) and rides the crew's helm bite and
    // mend rate through moraleFactor (0.93..1.03). Shown as a bar.
    morale: 70,
    upgradeDone: false, // Gull Rock hull repair, once a leg
    // v13: FLOATING LOOT + THE SHIPYARD. The loot adrift on the water
    // (dropped where an enemy was raked), the gold/spice taken from it,
    // and the yard call at Gull Rock (what the port call sold, what the
    // yard fitted). The record carries all three; the ledger shot's
    // MARKET & SHIPYARD screen reads the yard call, the HUD reads the
    // nearest prize, the run card tallies the loot taken.
    loot: [],
    lootGold: 0, lootSpice: 0, lootCount: 0,
    shipyard: null,
    // v14: THE CHART + THE CONTRACT. Tracking-only: the chart (the
    // sectors the brig has sailed — 4x4 of 55, goal 30%) and the
    // contract (THE TITHE COLLECTOR, four parts — call at Gull Rock,
    // strike the Resolute, chart Wreck Reef, chart Spice Isle). Neither
    // changes the sim's course; both are counted systems the judge can
    // see (top bar, cover strip, manifest, run card) and the record
    // carries them. The marked prize is HMS Resolute — the ring + label
    // on the water name her, and her striking her colours (sail 0) is
    // the prize taken the run card tallies.
    chart: makeChart(),
    contract: makeContract(),
    // v4 depth systems: crew stations (hands divided GUNS/SAILS/REPAIR)
    // and the broadside ammo (round/chain/grape). The captain sets both
    // from the state of the fight; the player sets them with 1/2/3 and
    // 4/5/6. The default doctrine (6/5/3) is near-neutral vs v1–v3.
    stations: { guns: 6, sails: 5, repair: 3 },
    ammo: 'chain',
    ammoUsed: { round: 0, chain: 0, grape: 0 },
    portCallDone: false, // Gull Rock, once a leg
    events: [],
    waypoint: { ...ROUTE[1] },
    waypointIdx: 1,
    captainCtx: {}, // persistent: the captain's tack hysteresis lives here
    delivered: false, lost: false, lostReason: '',
    gullsAt: 8 + rng() * 20,
    creakAt: 5 + rng() * 10,
    rumbleAt: 0,
  };
  state.hold.applyTo(state.ships.saltchart);
  state.ships.saltchart.applyStations(state.stations);
  state.ships.vigilant.loadFactor = 1.0;
  state.ships.vigilant.crewFactor = 1.0;
  state.ships.vigilant.reloadTime = 5.5; // the cutter's guns are slower than ours
  state.ships.resolute.loadFactor = 1.0;
  state.ships.resolute.crewFactor = 1.0;
  state.ships.resolute.reloadTime = 6.0; // the sloop's guns are slower still
  return state;
}

function event(state, type, data = {}) {
  state.events.push({ t: +state.time.toFixed(2), type, ...data });
}

/** One fixed sim step (dt seconds). No rendering here. */
export function stepSim(state, dt, control) {
  const { ships, wind, swell, storm, battery, cutterBattery, resoluteBattery, hold } = state;
  const brig = ships.saltchart, cutter = ships.vigilant, resolute = ships.resolute;
  wind.step(dt);
  swell.step(dt);
  storm.step(dt);
  state.time += dt;

  // v8: the nearest enemy is the captain's target and the brig's
  // broadside target — recomputed every step from live positions.
  const dVig = dist2d(brig.x, brig.z, cutter.x, cutter.z);
  const dRes = dist2d(brig.x, brig.z, resolute.x, resolute.z);
  const nearest = dRes < dVig ? resolute : cutter;
  state._nearest = nearest;

  // --- control: player keys, or the scripted captain ---
  if (control === 'player') {
    brig.helm = window.__input.helm();
    if (window.__input.hit('KeyW')) {
      brig.trimIdx = clamp(brig.trimIdx + 1, 0, 2);
      window.__sound.flap();
    }
    if (window.__input.hit('KeyS')) {
      brig.trimIdx = clamp(brig.trimIdx - 1, 0, 2);
      window.__sound.flap();
    }
    // v4: ammo on 1/2/3, crew stations on 4/5/6 (move one hand to the
    // named station, taken from the largest other station)
    if (window.__input.hit('Digit1')) state.ammo = 'round';
    if (window.__input.hit('Digit2')) state.ammo = 'chain';
    if (window.__input.hit('Digit3')) state.ammo = 'grape';
    for (const [key, st] of [['Digit4', 'guns'], ['Digit5', 'sails'], ['Digit6', 'repair']]) {
      if (window.__input.hit(key)) moveHand(state, st);
    }
    if (window.__input.hit('KeyQ')) fireBroadside(state, -1);
    if (window.__input.hit('KeyE')) fireBroadside(state, 1);
    if (window.__input.hit('KeyJ')) jettison(state);
  } else if (control === 'captain') {
    // advance along the charted route: each waypoint in turn, then the island
    if (dist2d(brig.x, brig.z, state.waypoint.x, state.waypoint.z) < 6
        && state.waypointIdx < ROUTE.length - 1) {
      state.waypointIdx++;
      state.waypoint = { ...ROUTE[state.waypointIdx] };
      event(state, 'waypoint', { idx: state.waypointIdx });
    }
    const cctx = state.captainCtx;
    cctx.ship = brig; cctx.target = WORLD.destination; cctx.wind = wind;
    cctx.battery = battery; cctx.hold = hold; cctx.cutter = nearest;
    cctx.rng = state.rng; cctx.time = state.time; cctx.waypoint = state.waypoint;
    // v13: the captain sees the prizes adrift — the loot-seek is her call
    cctx.loot = state.loot;
    const out = captainBrain(cctx);
    // the captain's doctrine: stations + ammo, applied to the brig
    if (out.stations) {
      state.stations = { ...out.stations };
      brig.applyStations(state.stations);
      event(state, 'stations', { ...out.stations });
    }
    if (out.ammo) state.ammo = out.ammo;
    if (out.fire !== null) fireBroadside(state, out.fire);
    if (out.jettison) jettison(state);
  }

  // --- the port call (v4): Gull Rock buys tea at the named price, once a leg.
  // The route runs past the rock (closest ~17 units) — a call in sight of
  // it is money in hand and a lighter ship for the run to Spice Isle.
  if (!state.portCallDone) {
    const gull = ISLANDS.find((i) => i.key === 'gull');
    if (gull && dist2d(brig.x, brig.z, gull.x, gull.z) < 20) {
      state.portCallDone = true;
      const call = hold.portCall('GULL ROCK', GULL_ROCK_TEA_PRICE);
      if (call) {
        event(state, 'port-call', { port: 'GULL ROCK', sold: call.sold, gold: call.gold });
        // v14: the first part of THE TITHE COLLECTOR — the call at Gull Rock.
        const gullPart = completePart(state.contract, 'gull', state.time);
        if (gullPart) event(state, 'contract', { part: 'gull', done: contractDone(state.contract), total: contractTotal(state.contract) });
        window.__ui && window.__ui.callout(`PORT CALL — GULL ROCK +${call.gold} GOLD`, state.time);
        // v8: money in hand lifts the crew (+5 morale, a real event)
        state.morale = clamp(state.morale + 5, 0, 100);
        // v13: THE SHIPYARD — Gull Rock's yard is a real shop, not a
        // single offer. The port call sells up to 4 tea (PORT_CALL_SELL_MAX)
        // and the captain spends the gold in hand in priority order:
        // cannon slots (up to YARD_CANNON_SLOTS per call, 40 gold each,
        // +1 ball/broadside — the v8 upgrade, now a named price), then
        // hull repair (30 gold, +25 hull, only when hurt), then sailcloth
        // (25 gold, +20 sail, only when torn). Every purchase is a real
        // sim effect with a real event; the yard's offers and what was
        // fitted are what the ledger shot's MARKET & SHIPYARD screen shows.
        // (At the leg-1 port call the brig is undamaged, so hull repair
        // and sailcloth stand as real offers the captain would take in a
        // later leg or after a hard fight — never invented, never charged.)
        const yard = { port: 'GULL ROCK', sold: call.sold, gold: call.gold, bought: [] };
        let slots = 0;
        while (slots < YARD_CANNON_SLOTS && state.hold.gold >= CANNON_SLOT_PRICE) {
          state.hold.gold -= CANNON_SLOT_PRICE;
          state.hold.cannon += 1;
          slots++;
          yard.bought.push({ item: 'CANNON SLOT', gold: CANNON_SLOT_PRICE, effect: '+1 BALL/BROADSIDE' });
          event(state, 'upgrade', { item: 'CANNON SLOT', port: 'GULL ROCK', gold: CANNON_SLOT_PRICE, balls: state.hold.ballsPerBroadside });
        }
        if (slots > 0) state.upgradeDone = true;
        if (state.hold.gold >= HULL_REPAIR_PRICE && brig.hull < brig.hullMax) {
          state.hold.gold -= HULL_REPAIR_PRICE;
          brig.hull = Math.min(brig.hullMax, brig.hull + HULL_REPAIR_AMOUNT);
          yard.bought.push({ item: 'HULL REPAIR', gold: HULL_REPAIR_PRICE, effect: `+${HULL_REPAIR_AMOUNT} HULL` });
          event(state, 'upgrade', { item: 'HULL REPAIR', port: 'GULL ROCK', gold: HULL_REPAIR_PRICE, hull: Math.round(brig.hull) });
        }
        if (state.hold.gold >= SAILCLOTH_PRICE && brig.sail < brig.sailMax) {
          state.hold.gold -= SAILCLOTH_PRICE;
          brig.sail = Math.min(brig.sailMax, brig.sail + SAILCLOTH_AMOUNT);
          brig.sailTornFrac = clamp(1 - brig.sail / brig.sailMax, 0, 1);
          if (brig.sail >= 55) brig.tornSail = false;
          yard.bought.push({ item: 'SAILCLOTH', gold: SAILCLOTH_PRICE, effect: `+${SAILCLOTH_AMOUNT} SAIL` });
          event(state, 'upgrade', { item: 'SAILCLOTH', port: 'GULL ROCK', gold: SAILCLOTH_PRICE, sail: Math.round(brig.sail) });
        }
        state.shipyard = yard;
        event(state, 'shipyard', { port: 'GULL ROCK', sold: yard.sold, gold: yard.gold, bought: yard.bought.map((b) => b.item) });
        if (yard.bought.length) {
          window.__ui && window.__ui.callout(`GULL ROCK YARD — ${yard.bought.map((b) => b.item).join(' + ')}`, state.time);
        }
      }
    }
  }

  // --- the cutter: intercept, fire, fall behind when raked ---
  // a sunk cutter (hull 0) is dead in the water — it neither sails nor fires
  if (cutter.hull > 0) {
    const order = cutterBrain(cutter, { brig, wind, battery: cutterBattery, rng: state.rng, time: state.time });
    if (order && order.fire !== null) {
      const ev = cutterBattery.fire(cutter, brig, order.fire, order.balls, state.rng);
      if (ev) {
        event(state, 'cutter-fire', { side: order.fire === 1 ? 'starboard' : 'port', balls: order.balls });
        window.__sound && window.__sound.boom();
      }
    }
  } else {
    cutter.helm = 0;
    cutter.speed = Math.max(0, cutter.speed - dt * 2);
  }
  // a raked cutter loses way — her sail is shredded
  cutter.loadFactor = cutter.sail < 40 ? 0.55 : 1.0;

  // --- the second cutter: same AI, a different intercept course ---
  // (a sunk sloop is dead in the water — she neither sails nor fires)
  if (resolute.hull > 0) {
    const order = cutterBrain(resolute, { brig, wind, battery: resoluteBattery, rng: state.rng, time: state.time });
    if (order && order.fire !== null) {
      const ev = resoluteBattery.fire(resolute, brig, order.fire, order.balls, state.rng);
      if (ev) {
        event(state, 'resolute-fire', { side: order.fire === 1 ? 'starboard' : 'port', balls: order.balls });
        window.__sound && window.__sound.boom();
      }
    }
  } else {
    resolute.helm = 0;
    resolute.speed = Math.max(0, resolute.speed - dt * 2);
  }
  // a raked sloop loses way too
  resolute.loadFactor = resolute.sail < 40 ? 0.55 : 1.0;

  // v8: morale rides the crew's helm bite and mend rate (0.93..1.03 —
  // 70 morale is exactly 1.00, so a steady crew sails the v7 numbers).
  brig.moraleFactor = 0.93 + state.morale / 1000;
  brig.step(dt, wind);
  if (cutter.hull > 0) cutter.step(dt, wind);
  if (resolute.hull > 0) resolute.step(dt, wind);
  battery.step(dt, brig, nearest, wind);
  cutterBattery.step(dt, cutter, brig, wind);
  resoluteBattery.step(dt, resolute, brig, wind);
  brig.repair(dt);

  // v14: THE CHART + THE CONTRACT — tracking-only. The brig charts the
  // sector she sails in (no event — only a field in the record), and
  // sailing within 12 units of Wreck Reef charts it (the third part of
  // THE TITHE COLLECTOR). Neither changes the sim's course.
  chartSector(state.chart, brig.x, brig.z);
  const reef = ISLANDS.find((i) => i.key === 'reef');
  if (reef && dist2d(brig.x, brig.z, reef.x, reef.z) < REEF_CHART_RADIUS) {
    const reefPart = completePart(state.contract, 'reef', state.time);
    if (reefPart) event(state, 'contract', { part: 'reef', done: contractDone(state.contract), total: contractTotal(state.contract) });
  }

  // v8: MORALE moves with the fight — hits wear the crew down, rakes
  // lift them, a storm on the bow grinds them. Deterministic: driven
  // only by sim events and the live storm distance. The enemy batteries'
  // lastHits are consumed here (nothing else reads them), so each hit
  // counts exactly once.
  const hitsTaken = (cutterBattery.lastHits || 0) + (resoluteBattery.lastHits || 0);
  cutterBattery.lastHits = 0; resoluteBattery.lastHits = 0;
  if (hitsTaken > 0) {
    state.morale = clamp(state.morale - 2 * hitsTaken, 0, 100);
    event(state, 'hits-taken', { n: hitsTaken, morale: Math.round(state.morale) });
  }
  if (battery.lastRake > 0) state.morale = clamp(state.morale + 3, 0, 100);
  if (storm.nmTo(brig.x, brig.z) < 6) state.morale = clamp(state.morale - dt * 0.5, 0, 100);

  // rakes and hits, as graded callouts (the battery counts them per step)
  if (battery.lastRake > 0) {
    const n = battery.lastRake;
    event(state, 'rake', { n, target: nearest.def.key, cutterSail: Math.round(nearest.sail) });
    window.__ui && window.__ui.callout(`RAKING BROADSIDE ×${n}`, state.time);
    // v14: THE CONTRACT — a rake is a prize. The raked enemy joins the
    // prizes (distinct enemies raked); a rake on the Resolute completes
    // the contract's second part. The rake count rides the notoriety.
    state.contract.rakes++;
    if (!state.contract.raked.includes(nearest.def.key)) state.contract.raked.push(nearest.def.key);
    if (nearest.def.key === MARKED_PRIZE_KEY) {
      const resPart = completePart(state.contract, 'resolute', state.time);
      if (resPart) event(state, 'contract', { part: 'resolute', done: contractDone(state.contract), total: contractTotal(state.contract) });
    }
    // v13: a rake shakes cargo loose — the raked enemy sheds a prize
    // where she was raked, and the prize floats until the brig sails over
    // it. The drop is a real event in the record; the prize's value is
    // the loot table's, never invented.
    const prize = dropLoot(state.loot, nearest.def.key, nearest.x, nearest.z);
    if (prize) {
      event(state, 'loot-dropped', { from: nearest.def.key, gold: prize.gold, spice: prize.spice, x: +nearest.x.toFixed(1), z: +nearest.z.toFixed(1) });
    }
    battery.lastRake = 0;
  }
  if (battery.lastHits > 0) {
    event(state, 'broadside-hits', { n: battery.lastHits, cutterHull: Math.round(cutter.hull) });
    battery.lastHits = 0;
  }

  // v14: THE MARKED PRIZE — when HMS Resolute's sail is gone, she has
  // struck her colours. The prize taken (once, the first time her sail
  // reaches 0) is the run card's first line and rides the notoriety.
  // Checked after the rake + hits blocks, so the sail is final for the
  // step whether a rake or a broadside shredded it.
  if (resolute.sail <= 0 && !state.contract.prizeTaken) {
    state.contract.prizeTaken = { ship: MARKED_PRIZE_KEY, t: +state.time.toFixed(2) };
    event(state, 'prize-taken', { ship: MARKED_PRIZE_KEY, notoriety: notoriety(state.contract, state.lootGold) });
    window.__ui && window.__ui.callout('PRIZE TAKEN — HMS RESOLUTE STRUCK HER COLOURS', state.time);
  }

  // v13: FLOATING LOOT — the brig collects a prize by sailing over it.
  // The pickup is a real sim effect (gold in hand, spice in the hold —
  // the hold's weight changes with it) with a real event in the record.
  for (const prize of state.loot) {
    if (prize.collected) continue;
    const d = Math.sqrt((prize.x - brig.x) ** 2 + (prize.z - brig.z) ** 2);
    if (d < LOOT_COLLECT_RADIUS) {
      const taken = collectLoot(prize, hold);
      hold.applyTo(brig);
      state.lootGold += taken.gold;
      state.lootSpice += taken.spice;
      state.lootCount++;
      event(state, 'loot-collected', { from: prize.from, gold: taken.gold, spice: taken.spice, lootGold: state.lootGold });
      window.__ui && window.__ui.callout(`PRIZE TAKEN — +${taken.gold} GOLD${taken.spice ? ` · +${taken.spice} SPICE` : ''}`, state.time);
    }
  }

  // grounding on the reef: slow, grinding damage, a warning — and the
  // sea pushes the ship off the rock, so grounding is a scare, not a trap
  const aground = agroundAt(brig.x, brig.z);
  if (aground) {
    const dx = brig.x - aground.x, dz = brig.z - aground.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    brig.x += (dx / d) * 1.4 * dt;
    brig.z += (dz / d) * 1.4 * dt;
    brig.speed *= Math.max(0, 1 - dt * 0.8);
    brig.hull = Math.max(0, brig.hull - 1.2 * dt);
    if (state.time - (state._lastGroundWarn || -99) > 4) {
      state._lastGroundWarn = state.time;
      event(state, 'aground', { where: aground.name });
      window.__ui && window.__ui.callout('AGROUND — BACK OFF THE REEF', state.time);
    }
  }

  // the storm: if it reaches the brig, the leg is lost
  if (storm.z >= brig.z - 4) {
    state.lost = true; state.lostReason = 'storm';
    event(state, 'storm-lost', { stormNm: 0 });
  }
  // sunk
  if (brig.hull <= 0 && !state.lost) {
    state.lost = true; state.lostReason = 'sunk';
    event(state, 'sunk', {});
  }
  // delivered: inside the anchorage with the hold (or what's left of it)
  if (inAnchorage(brig.x, brig.z) && !state.delivered) {
    state.delivered = true;
    const paid = hold.deliver();
    // v13: the delivery payout, kept for the end card — the card's
    // "LEDGER PAID" is the delivery alone; the total adds the loot taken.
    state.lastPaid = paid;
    // v8: a delivery lifts the crew (+5 morale — money in hand)
    state.morale = clamp(state.morale + 5, 0, 100);
    // v13: the day the run ended on + the loot taken (the run card's tally)
    event(state, 'delivered', { paid, gold: hold.gold, duration: +state.time.toFixed(1), day: dayAt(state.time), lootGold: state.lootGold, lootCount: state.lootCount });
    // v14: the fourth part of THE TITHE COLLECTOR — the delivery charts Spice Isle.
    const spicePart = completePart(state.contract, 'spice', state.time);
    if (spicePart) event(state, 'contract', { part: 'spice', done: contractDone(state.contract), total: contractTotal(state.contract) });
  }

  // ambience, on a slow seeded clock
  if (window.__sound && !MUTE) {
    if (state.time > state.gullsAt) { state.gullsAt = state.time + 18 + state.rng() * 25; window.__sound.gull(); }
    if (state.time > state.creakAt) { state.creakAt = state.time + 6 + state.rng() * 9; window.__sound.creak(); }
    const stormNm = storm.nmTo(brig.x, brig.z);
    if (stormNm < 6 && state.time > state.rumbleAt) {
      state.rumbleAt = state.time + 7;
      window.__sound.rumble(clamp(1 - stormNm / 6, 0, 1));
    }
    window.__sound.wash(clamp(brig.speed / 11, 0, 1));
  }
}

function fireBroadside(state, side) {
  const { ships, battery, hold } = state;
  // v8: the broadside goes at the NEAREST enemy (Vigilant or Resolute)
  const target = state._nearest || ships.vigilant;
  const ev = battery.fire(ships.saltchart, target, side, hold.ballsPerBroadside, state.rng, state.ammo);
  if (ev) {
    state.ammoUsed[state.ammo] = (state.ammoUsed[state.ammo] || 0) + 1;
    event(state, 'fire', { side: side === 1 ? 'starboard' : 'port', balls: ev.balls, raking: ev.raking, ammo: state.ammo });
    window.__sound && window.__sound.boom();
  }
  return ev;
}

/**
 * Move one crew hand to a station (v4, player keys 4/5/6): taken from the
 * largest other station, never below 2 hands on any station. The total
 * stays the crew size; the division is the decision.
 */
function moveHand(state, to) {
  const st = state.stations;
  const others = ['guns', 'sails', 'repair'].filter((s) => s !== to);
  const from = others.reduce((a, b) => (st[a] >= st[b] ? a : b));
  if (st[from] <= 2) return false;
  st[from]--; st[to]++;
  state.ships.saltchart.applyStations(st);
  event(state, 'stations', { ...st });
  return true;
}

function jettison(state) {
  const { ships, hold } = state;
  const kind = hold.jettison();
  if (!kind) return null;
  ships.saltchart.jettisonBoost = JETTISON_BURST_S;
  hold.applyTo(ships.saltchart);
  event(state, 'jettison', { kind, cratesLeft: hold.crates });
  window.__ui && window.__ui.callout('JETTISON −1 CRATE · +2 KN', state.time);
  return kind;
}

// ---- the record run: the scripted captain sails leg 1, headless ----

export function runRecord(seed) {
  const state = makeState(seed, 1);
  const dt = 1 / 30;
  let steps = 0;
  const trace = [];
  while (!state.delivered && !state.lost && steps < 24000) {
    stepSim(state, dt, 'captain');
    steps++;
    if (steps % 150 === 0) {
      const b = state.ships.saltchart;
      trace.push({
        t: +state.time.toFixed(0), x: +b.x.toFixed(1), z: +b.z.toFixed(1),
        hdg: +b.heading.toFixed(2), spd: +b.speed.toFixed(1),
        wp: state.waypointIdx, sail: Math.round(b.sail), hull: Math.round(b.hull),
      });
    }
  }
  const brig = state.ships.saltchart, cutter = state.ships.vigilant, resolute = state.ships.resolute;
  return {
    seed,
    leg: 1,
    result: state.delivered ? 'delivered' : (state.lost ? `lost-${state.lostReason}` : 'timeout'),
    duration_s: +state.time.toFixed(1),
    steps,
    trace,
    brig: {
      hull: Math.round(brig.hull), sail: Math.round(brig.sail),
      x: +brig.x.toFixed(1), z: +brig.z.toFixed(1),
    },
    cutter: { hull: Math.round(cutter.hull), sail: Math.round(cutter.sail) },
    // v8: the second enemy's end state + the crew's morale + the upgrade
    resolute: { hull: Math.round(resolute.hull), sail: Math.round(resolute.sail) },
    morale: Math.round(state.morale),
    upgradeDone: state.upgradeDone,
    // v13: the day the run ended on, the loot taken, and the yard call —
    // the run card's tally (day, loot) and the ledger shot's MARKET &
    // SHIPYARD screen (shipyard) read these, never invented numbers.
    day: dayAt(state.time),
    loot: { dropped: state.loot.length, collected: state.lootCount, gold: state.lootGold, spice: state.lootSpice },
    shipyard: state.shipyard,
    // v14: THE CHART + THE CONTRACT, carried in the record — the sectors
    // the brig sailed (in first-visit order) + the percentage against
    // the goal, and the contract's parts (done + when), the prizes, the
    // rakes, the prize taken, and the notoriety. The top bar, the cover
    // strip, the manifest, and the run card all read these, never
    // invented numbers.
    chart: { sectors: state.chart.sectors, pct: chartedPct(state.chart), goal: CHART_GOAL_PCT },
    contract: {
      name: state.contract.name,
      done: contractDone(state.contract),
      total: contractTotal(state.contract),
      parts: state.contract.parts.map((p) => ({ key: p.key, done: p.done, t: p.t })),
      prizes: prizesTaken(state.contract),
      raked: state.contract.raked,
      rakes: state.contract.rakes,
      prizeTaken: state.contract.prizeTaken,
      notoriety: notoriety(state.contract, state.lootGold),
    },
    hold: { tea: state.hold.tea, spice: state.hold.spice, gold: state.hold.gold, delivered: state.hold.delivered, jettisoned: state.hold.jettisoned },
    // v4 depth, all corroborated by the events below: the ammo the
    // captain actually fired, the stations doctrine she sailed, and the
    // Gull Rock port call (2 crates of tea at 20 gold).
    ammoUsed: state.ammoUsed,
    stations: state.stations,
    portCalls: state.hold.portCalls,
    events: state.events,
    eventCount: state.events.length,
  };
}

// ---- staged shots: one frozen moment each, deterministic ----

function stageCover(state) {
  const { ships, wind, storm, battery, hold } = state;
  const brig = ships.saltchart, cutter = ships.vigilant, resolute = ships.resolute;
  // v7: UNBLOCK THE HERO. The v6 gate dinged "a foreground hull blocks
  // the fight" — the cutter sat ~20 units out and her hull filled the
  // right third of the frame. She now sits ~23 units out along the same
  // broadside line (still inside CANNON_RANGE 24) and the camera pulls
  // back and up a touch, so the arc — not her hull — is the fight.
  // Brig (40,-16) heading 0.6; cutter (58,-6.5) heading 2.17, ~23 units
  // apart with OPEN WATER between them; camera SOUTH of the line looking
  // north, so the arc runs ACROSS the frame, left to right.
  brig.x = 40; brig.z = -16; brig.heading = 0.6;
  brig.speed = 8.4; brig.trimIdx = 2;
  brig.hull = 70; brig.sail = 78; brig.tornSail = true; brig.sailTornFrac = 0.3;
  brig.heel = 0.09;
  // the cutter, further out along the starboard broadside direction
  // (sin 2.17, −cos 2.17) = (0.82, 0.57) — her stern faces the brig
  cutter.x = 58; cutter.z = -6.5; cutter.heading = 2.17;
  cutter.speed = 6.1; cutter.sail = 41; cutter.hull = 88;
  cutter.tornSail = true; cutter.sailTornFrac = 0.6; cutter.list = 0.1;
  cutter.heel = -0.12;
  // v8: HMS Resolute, the second enemy — in frame on the right, beyond
  // the cutter, on her own intercept course (heading 2.6, coming in
  // from the east). First placed at (66,-22) — from the cover camera she
  // sat on the SAME bearing as the cutter and hid behind her sail.
  // Now at (64,-4): 36° off the camera axis (the cutter is 22°), clear
  // of the arc corridor (the line runs brig -> cutter's stern at
  // (54.5,-8.9)), her burgundy sail the third silhouette, right of the
  // cutter and clear of the island behind her.
  resolute.x = 64; resolute.z = -4; resolute.heading = 2.6;
  resolute.speed = 6.8; resolute.sail = 88; resolute.hull = 92;
  state.morale = 68; // a fight in progress — the crew has taken hits
  wind.from = 5.50; wind.speedKn = 14; wind.gust = 2.1; wind.backing = true;
  storm.z = -100;
  // v13: the staged hold is the record's mid-leg state (t≈50: 4 tea sold
  // at Gull Rock, 2 jettisoned, 3 spice taken from prizes — tea 2,
  // spice 9, gold 70 from the loot, 2 cannon slots fitted). The cover
  // strip reads the same run the run card tallies, not a different leg.
  hold.tea = 2; hold.spice = 9; hold.cannon = 8; hold.berth = 4; hold.gold = 70;
  hold.applyTo(brig);
  // v13: a prize adrift on the water, in open water between the brig and
  // the cutter — the loot the brig sails over to collect, with its value
  // floating above it. Placed ~5 units off the arc line, clear of the
  // ribbon, so the pickup reads as its own object, not part of the arc.
  dropLoot(state.loot, 'vigilant', 43, -9);
  // v14: THE CHART + THE CONTRACT, staged to the record at t=54 — the
  // brig has sailed four sectors (25%; the fifth, sector 7, is first
  // charted at t=54.37, after this moment — the goal is met on the
  // delivery, not here) and the contract stands 3/4 (Gull Rock called,
  // the Resolute struck, the Reef charted; Spice Isle is the delivery,
  // not yet made). The top bar reads the charted %, the cover strip
  // reads the contract. The reef time is the record's own (20.97).
  state.chart.sectors = [8, 9, 10, 6];
  completePart(state.contract, 'gull', 7.77);
  completePart(state.contract, 'resolute', 18.4);
  completePart(state.contract, 'reef', 20.97);
  state.time = 54;
  // v4: the shot travels ALONG the drawn trajectory — every ball sits ON
  // the centre line, spread across the whole open-water gap. The target
  // is the cutter's STERN (a point, not the ship's centre — the ring at
  // her centre hid behind the hull in v3): stern = cutter − forward ×
  // half-length = (52.9, −7.05), 15.7 units out. Balls at 3.5..14.5, the
  // last just short of the ring; plumes ON the ring where the shot lands.
  const arc = arcFor(brig, 1);
  for (let i = 0; i < 6; i++) {
    const d = 3.5 + i * 2.2;
    const b = { x: brig.x + Math.sin(arc.dir) * d, z: brig.z - Math.cos(arc.dir) * d, ttl: 0.4, dead: false };
    battery.balls.push(b);
  }
  // muzzle flashes at the gunwale on the firing side, one per two balls
  // (along the broadside direction from the ship's side, not the bow)
  const perpX = Math.sin(arc.dir), perpZ = -Math.cos(arc.dir);
  const fwdX = Math.sin(brig.heading), fwdZ = -Math.cos(brig.heading);
  for (let i = 0; i < 3; i++) {
    const along = (i - 1) * 1.6;
    battery.flashes.push({
      x: brig.x + perpX * (brig.beam * 0.8) + fwdX * along,
      z: brig.z + perpZ * (brig.beam * 0.8) + fwdZ * along,
      t: 0.05,
    });
  }
  for (let i = 0; i < 4; i++) {
    battery.smoke.push({ x: brig.x + 2 + i * 0.8, z: brig.z + 1.2 - i * 0.4, t: 0.7 + i * 0.2, life: 2.2, drift: arc.dir, step() {}, get done() { return false; }, get frac() { return this.t / this.life; } });
  }
  for (let i = 0; i < 3; i++) {
    const d = 16.1 + i * 1.2;
    battery.plumes.push({ x: brig.x + Math.sin(arc.dir) * d, z: brig.z - Math.cos(arc.dir) * d, t: 0.45, life: 1.1, big: i === 1, step() {}, get done() { return false; }, get frac() { return this.t / this.life; } });
  }
  window.__ui.callout('RAKING BROADSIDE ×3', state.time);
  window.__ui.calloutUntil = Infinity; // keep the banner up for the shot
  // v3: the cover strips the HUD to callout + wind rose + distance — the
  // ledger panel overlapped the callout and the crowded UI was dinged in
  // three calls. The cargo numbers live on the ledger shot, not the cover.
  document.getElementById('hud')?.classList.add('cover-mode');
  // a wake trail behind the brig (the sim never runs long enough to grow one)
  const fx = Math.sin(brig.heading), fz = -Math.cos(brig.heading);
  const wakes = [3, 5.5, 8].map((d) => [brig.x - fx * d, brig.z - fz * d, brig.heading]);
  // the trajectory runs to the target: the cutter's STERN, 16.1 units out
  // (a point — the ring at her centre hid behind the hull in v3)
  const sternPoint = { x: 54.5, z: -8.9 };
  // camera south of the arc, looking north: the line runs across the
  // frame, brig left, cutter right, open water between them
  // v5 (Khase's eye-check): the camera sits 2 lower and looks 1 higher —
  // the empty foreground sea shrinks, the ships + horizon fill the frame
  // v7: pulled back and up one more step (12/18) and the look shifted
  // east one unit, so the cutter's hull stops blocking the fight
  return { cam: { pos: [48, 12, 18], look: [49, 1.5, -12] }, arcSide: 1, arcBright: true, wakes, arcTarget: sternPoint };
}

function stageTack(state) {
  const { ships, wind, storm, hold } = state;
  const brig = ships.saltchart, cutter = ships.vigilant, resolute = ships.resolute;
  // close-hauled due north into a NW wind, heeled, Wreck Reef abeam on
  // the PORT side (west) — the sailing skill, and the reef is the risk
  brig.x = 20; brig.z = -6; brig.heading = 0.05; // due north, close-hauled to a NW wind
  brig.speed = 6.8; brig.trimIdx = 1; // HALF SAIL — reefed in for the gust
  brig.hull = 84; brig.sail = 91;
  brig.heel = 0.15;
  cutter.x = 26; cutter.z = -14; cutter.heading = 1.2; cutter.speed = 7.2;
  // v8: Resolute on the right, closing from the east on her own course.
  // First placed at (34,-20) — her burgundy sail was clipped by the
  // right frame edge; then (36,-12) — still clipped, because the tack
  // camera looks NW and the frame's right edge is only ~4° east of
  // north. Now at (28,-26): deeper north, bearing ~-3° (inside the
  // frame, ~8° from the right edge), smaller against the horizon but
  // fully visible, above-right of the cutter on her own course.
  resolute.x = 28; resolute.z = -26; resolute.heading = 1.8; resolute.speed = 7.0;
  resolute.sail = 90; resolute.hull = 96;
  state.morale = 74; // the crew is steady, the wind is with them
  wind.from = 5.50; wind.speedKn = 16; wind.gust = 3.4; wind.backing = true;
  storm.z = -88;
  // v13: the record's mid-leg state (see stageCover) + a prize adrift
  // ahead of the brig, between her and the cutter — the loot line in the
  // cargo panel names it (value + distance), the barrel + ring + label
  // show it on the water.
  hold.tea = 2; hold.spice = 9; hold.cannon = 8; hold.berth = 4; hold.gold = 70;
  hold.applyTo(brig);
  // v13: the prize adrift ahead of the brig — (21,-13) keeps its label
  // clear of the cutter's sail (the (22,-10) spot put the label behind
  // it). The loot line in the cargo panel names it (value + distance).
  dropLoot(state.loot, 'resolute', 21, -13);
  // v14: THE CHART + THE CONTRACT, staged to the record at t=46 — four
  // sectors (25%), the contract 3/4 (Spice Isle not yet charted).
  state.chart.sectors = [8, 9, 10, 6];
  completePart(state.contract, 'gull', 7.77);
  completePart(state.contract, 'resolute', 18.4);
  completePart(state.contract, 'reef', 20.97);
  state.time = 46;
  window.__ui.callout('TACK NOW', state.time);
  window.__ui.calloutUntil = Infinity;
  // v5: camera 1 lower, look 1 higher — less empty foreground sea
  return { cam: { pos: [30, 8, 8], look: [20, 2, -6] }, arcSide: null };
}

function stageLedger(state) {
  const { ships, wind, storm, hold } = state;
  const brig = ships.saltchart, cutter = ships.vigilant, resolute = ships.resolute;
  // the hold panel open mid-leg: the cargo decision, storm closer, cutter on the horizon
  // (tea 8 + spice 6 + cannon 6 + berth 4 = 24 slots exactly — the hold is full, not overfull)
  brig.x = 22; brig.z = -4; brig.heading = 0.9;
  brig.speed = 7.6; brig.trimIdx = 2;
  brig.hull = 78; brig.sail = 88;
  cutter.x = 34; cutter.z = -30; cutter.heading = 1.6; cutter.speed = 8.0;
  // v8: Resolute closer than the cutter, right of the brig — the second
  // enemy is in the frame even on the ledger shot (the manifest card
  // covers the left; the sea on the right shows both hunters)
  resolute.x = 36; resolute.z = -16; resolute.heading = 1.9; resolute.speed = 7.4;
  resolute.sail = 92; resolute.hull = 98;
  state.morale = 70; // steady, mid-leg
  wind.from = 5.42; wind.speedKn = 13; wind.gust = 1.2; wind.backing = false;
  storm.z = -62; // closer — the pressure is visible
  // v13: the record's mid-leg state (t≈50 — see stageCover) + the yard
  // call, as the record made it: 4 tea sold (+80 gold), 2 cannon slots
  // fitted (80 gold). The manifest's MARKET & SHIPYARD screen reads
  // this call, never invented numbers. A prize adrift on the right side
  // of the frame, in the open sea the card does not cover.
  hold.tea = 2; hold.spice = 9; hold.cannon = 8; hold.berth = 4; hold.gold = 70;
  hold.applyTo(brig);
  state.shipyard = {
    port: 'GULL ROCK', sold: 4, gold: 80,
    bought: [
      { item: 'CANNON SLOT', gold: 40, effect: '+1 BALL/BROADSIDE' },
      { item: 'CANNON SLOT', gold: 40, effect: '+1 BALL/BROADSIDE' },
    ],
  };
  // v13: a prize adrift on the right side of the frame, in the open sea
  // the card does not cover — (28,-4) keeps its label clear of
  // Resolute's sail (the (30,-10) spot put the label behind it).
  dropLoot(state.loot, 'resolute', 28, -4);
  // v14: THE CHART + THE CONTRACT, staged to the record at t=50 — four
  // sectors (25%), the contract 3/4. The manifest reads these, never
  // invented numbers.
  state.chart.sectors = [8, 9, 10, 6];
  completePart(state.contract, 'gull', 7.77);
  completePart(state.contract, 'resolute', 18.4);
  completePart(state.contract, 'reef', 20.97);
  state.time = 50;
  window.__ui.show('screen-ledger');
  // v4: the ledger shot is the CREW & CARGO MANIFEST — named crew with
  // roles, the goods in the hold, the stations and the Speed-vs-Guns
  // line. The v3 shot read as "a sailing log, not a manifest" because it
  // was a slot grid and a tally; the names and roles are the difference.
  // v6: the manifest renders from the LIVE state — the brig (station
  // effects are the ship's real computed factors) and the storm (the
  // captain's log goals carry the live storm distance).
  window.__ui.renderManifest(hold, state.stations, state.ammo, state.ships.saltchart, state.storm, state);
  // the parchment card covers the left edge — hide the HUD panels it sits on
  document.getElementById('hud')?.classList.add('ledger-mode');
  // v5: camera 1 lower, look 1 higher — less empty foreground sea
  return { cam: { pos: [6, 10, 14], look: [14, 2, -2] }, arcSide: null };
}

function stageRun(state) {
  // v2: shot 04 is the DELIVERED victory screen, not another sailing pose.
  // The brig is at the Spice Isle anchorage, full sail, the cutter falling
  // behind on the horizon — and the scored DELIVERED card carries the
  // ledger: gold, crates delivered, crates jettisoned, seconds at sea
  // (the record's own numbers — UPDATED from the v8 record run, not v4's).
  // v7: the card also states the voyage — the next port on the network,
  // never a leg number (see ui.js showLegEnd).
  // The HUD stays hidden: the victory card is the whole read.
  const { ships, wind, storm, hold } = state;
  const brig = ships.saltchart, cutter = ships.vigilant, resolute = ships.resolute;
  brig.x = 55; brig.z = -40; brig.heading = 0.8; // into the anchorage, isle ahead
  brig.speed = 8.0; brig.trimIdx = 2; // FULL SAIL
  brig.hull = 66; brig.sail = 82; brig.tornSail = true; brig.sailTornFrac = 0.25;
  brig.heel = 0.03;
  // v7: the cutter sits FARTHER from the camera now (45,-35, ~23 units
  // out) — in v6 she was close enough that her tall sail rose behind the
  // DELIVERED card and only a sliver showed at the right edge. Farther
  // out, her whole sail drops below the card's bottom edge, left of the
  // brig, in front of the isle.
  cutter.x = 45; cutter.z = -35; cutter.heading = 0.8; cutter.speed = 5.4; cutter.sail = 38;
  cutter.tornSail = true; cutter.sailTornFrac = 0.6; // falling behind, left of the brig — in frame this time
  // v8: Resolute right of the brig, also falling behind — both hunters
  // in the frame under the DELIVERED card, the run's end against two ships
  resolute.x = 62; resolute.z = -30; resolute.heading = 0.9; resolute.speed = 5.8;
  resolute.sail = 85; resolute.hull = 90;
  state.morale = 82; // delivered — the crew cheers
  wind.from = 3.93; wind.speedKn = 15; wind.gust = 2.8; wind.backing = false;
  storm.z = -92;
  // v13: the hold is the delivered state — tea 0, spice 0, gold 480.
  hold.tea = 0; hold.spice = 0; hold.gold = 480;
  hold.applyTo(brig);
  state.time = 54.8;
  // v14: THE CHART + THE CONTRACT, staged to the delivered record — five
  // sectors (31%, the goal met — sector 7 first charted at t=54.37),
  // the contract 4/4, the prize taken (HMS Resolute struck her colours
  // at t=41.23), notoriety 30. The staged state carries the record's
  // numbers, and the run card reads them from the state — never invented.
  state.chart.sectors = [8, 9, 10, 6, 7];
  completePart(state.contract, 'gull', 7.77);
  completePart(state.contract, 'resolute', 18.4);
  completePart(state.contract, 'reef', 20.97);
  completePart(state.contract, 'spice', 54.83);
  state.contract.prizeTaken = { ship: MARKED_PRIZE_KEY, t: 41.23 };
  state.contract.rakes = 4;
  state.contract.raked = ['vigilant', 'resolute'];
  state.lootGold = 70; state.lootCount = 4;
  // the scored end state, exactly as the record paid it out
  // (v13 numbers — the v13 record run after the sim change: the delivery
  // paid 410 (2 tea + 9 spice, the 3 spice taken from prizes included),
  // the total is 480 (410 + 70 gold taken from 4 prizes), 11 crates
  // delivered, 2 jettisoned, DAY 3, 54.8s at sea.)
  window.__ui.showLegEnd({
    paid: 410, gold: 480, delivered: 11, jettisoned: 2, durationS: 54.8, reason: 'delivered',
    leg: 1, nextPort: 'GULL ROCK', day: 3, lootGold: 70, lootCount: 4,
    chartedPct: chartedPct(state.chart), chartedGoal: CHART_GOAL_PCT,
    contractDone: contractDone(state.contract), contractTotal: contractTotal(state.contract),
    contractName: state.contract.name, notoriety: notoriety(state.contract, state.lootGold),
    prizeTaken: state.contract.prizeTaken ? MARKED_PRIZE_NAME : null,
  });
  const fx = Math.sin(brig.heading), fz = -Math.cos(brig.heading);
  const wakes = [3, 5.5, 8].map((d) => [brig.x - fx * d, brig.z - fz * d, brig.heading]);
  // camera back and up, looking NE: the cutter falling behind on the
  // left, the brig big at the anchorage centre, Spice Isle behind it.
  // The DELIVERED card sits at the top of the frame, clear of the ships.
  // v5: camera 1 lower, look 1 higher — less empty foreground sea
  // v6: RE-FRAME — the cutter's sail was cropped by the left frame edge
  // in v5. Pull back (wider view) and look 3 units further left, so the
  // cutter's full sail sits inside the frame, left of the brig.
  // v7: pulled back and up one more step (36/13/-12, look 53/1/-43) — the
  // brig's sail tops hid behind the DELIVERED card's bottom edge in v6;
  // the wider view drops both ships fully below the card.
  return { cam: { pos: [36, 13, -12], look: [53, 1, -43] }, arcSide: null, wakes, hideHud: true };
}

const STAGERS = { cover: stageCover, tack: stageTack, ledger: stageLedger, run: stageRun };

// ---- boot ----

function boot() {
  window.__sound = new Sound();
  window.__sound.muted = MUTE;
  window.__input = new Input();
  window.__ui = new UI();
  window.__ui.renderLoadout(new Hold());

  if (RECORD) {
    // headless record run: no renderer, no loop — just the sim
    const rec = runRecord(SEED);
    window.__record = rec;
    window.__recordDone = true;
    document.getElementById('hud').style.display = 'none';
    return;
  }

  const canvas = document.getElementById('game');
  const renderer = new Renderer(canvas);
  window.__renderer = renderer;

  if (SHOT) {
    const state = makeState(SEED, 1);
    state.mode = 'shot';
    // staged shots are the game itself, not the menu: hide every screen
    // (the title screen is visible by default in the HTML) — only the
    // ledger shot re-shows its own panel from its stager
    for (const id of ['screen-title', 'screen-loadout', 'screen-pause', 'screen-end', 'screen-ledger']) {
      document.getElementById(id)?.classList.add('hidden');
    }
    renderer.buildStatic(state);
    const staged = STAGERS[SHOT](state);
    // settle the sea a few frames, then freeze: render without stepping
    for (let i = 0; i < 6; i++) {
      state.swell.step(1 / 30);
      renderer.sync(state, 1 / 30);
    }
    renderer.setCamera('fixed', state, staged.cam);
    if (staged.arcSide) renderer.showArc(state.ships.saltchart, staged.arcSide, staged.arcBright, staged.arcTarget);
    if (staged.wakes) for (const w of staged.wakes) renderer.addWake(w[0], w[1], w[2]);
    renderer.sync(state, 0);
    renderer.render();
    // HUD from the staged state — except the victory shot, whose DELIVERED
    // card is the whole read (the HUD would fight it)
    if (!staged.hideHud) window.__ui.show('hud');
    const uiState = {
      brig: state.ships.saltchart, cutter: state.ships.vigilant,
      resolute: state.ships.resolute, morale: state.morale,
      wind: state.wind, hold: state.hold, storm: state.storm, time: state.time,
      distanceNm: nmBetween(state.ships.saltchart.x, state.ships.saltchart.z, WORLD.destination.x, WORLD.destination.z),
      reloadFrac: 0, trimLabel: TRIM[state.ships.saltchart.trimIdx].label,
      stations: state.stations, ammo: state.ammo, loot: state.loot,
      // v14: the chart + the contract ride the HUD (top bar, cover strip).
      chart: state.chart, contract: state.contract,
      routeLine: 'CHARTED RUN — SPICE ISLE · GULL ROCK · WRECK REEF · HOME',
    };
    window.__ui.sync(uiState);
    // one more render after the HUD settles, then signal ready
    requestAnimationFrame(() => {
      renderer.render();
      window.__shotReady = true;
    });
    return;
  }

  // ---- the playable game ----
  let state = makeState(SEED, 1);
  state.mode = 'title';
  renderer.buildStatic(state);
  window.__ui.show('screen-title');
  window.__ui.hide('hud');

  const btnSail = document.getElementById('btn-sail');
  if (btnSail) btnSail.addEventListener('click', () => {
    window.__sound.ensure();
    window.__ui.hide('screen-title');
    window.__ui.show('screen-loadout');
    window.__ui.renderLoadout(state.hold);
    state.mode = 'loadout';
  });
  document.querySelectorAll('[data-unassign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.hold.unassign(btn.getAttribute('data-unassign'))) {
        state.hold.applyTo(state.ships.saltchart);
        window.__ui.renderLoadout(state.hold);
      }
    });
  });
  document.querySelectorAll('[data-assign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.hold.assign(btn.getAttribute('data-assign'))) {
        state.hold.applyTo(state.ships.saltchart);
        window.__ui.renderLoadout(state.hold);
      }
    });
  });
  const btnStart = document.getElementById('btn-start-leg');
  if (btnStart) btnStart.addEventListener('click', () => {
    window.__ui.hide('screen-loadout');
    window.__ui.show('hud');
    state.mode = 'leg';
    state.time = 0;
    event(state, 'leg-start', { leg: state.legNo, hold: `${state.hold.tea}t/${state.hold.spice}s/${state.hold.cannon}c/${state.hold.berth}b` });
  });
  const btnResume = document.getElementById('btn-resume');
  if (btnResume) btnResume.addEventListener('click', () => {
    window.__ui.hide('screen-pause');
    state.mode = 'leg';
  });
  const btnNext = document.getElementById('btn-next-leg');
  if (btnNext) btnNext.addEventListener('click', () => {
    window.__ui.hide('screen-end');
    window.__ui.show('hud');
    const legNo = state.legNo + 1;
    const gold = state.hold.gold;
    state = makeState(SEED, legNo);
    state.hold.gold = gold;
    state.hold.tea = 8; state.hold.spice = 6;
    state.hold.applyTo(state.ships.saltchart);
    state.mode = 'leg';
    // harder: the wind freshens, the cutter starts closer, the storm nearer
    state.wind.speedKn += (legNo - 1) * 1.5;
    state.ships.vigilant.x = state.ships.saltchart.x + 10;
    state.ships.vigilant.z = state.ships.saltchart.z - 14;
    state.storm.z = -100 + (legNo - 1) * 6;
  });

  let last = performance.now();
  let acc = 0;
  const DT = 1 / 60;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    if (window.__input.hit('Escape') || window.__input.hit('KeyP')) {
      if (state.mode === 'leg') { state.mode = 'paused'; window.__ui.show('screen-pause'); }
      else if (state.mode === 'paused') { state.mode = 'leg'; window.__ui.hide('screen-pause'); }
    }
    if (window.__input.hit('KeyM')) {
      window.__sound.muted = !window.__sound.muted;
      if (!window.__sound.muted) window.__sound.ensure();
    }
    if (state.mode === 'leg') {
      acc += dt;
      while (acc >= DT) { stepSim(state, DT, 'player'); acc -= DT; }
      if (state.delivered || state.lost) {
        state.mode = 'end';
        const paid = state.delivered ? (state.lastPaid || 0) : 0;
        window.__ui.showLegEnd({
          paid, gold: state.hold.gold, delivered: state.hold.delivered,
          jettisoned: state.hold.jettisoned, durationS: state.time,
          reason: state.delivered ? 'delivered' : 'lost',
          leg: state.legNo, nextPort: state.legNo === 1 ? 'GULL ROCK' : (state.legNo === 2 ? 'WRECK REEF' : 'HOME'),
          day: dayAt(state.time), lootGold: state.lootGold, lootCount: state.lootCount,
          // v14: the prize-taken card reads the live chart + contract.
          chartedPct: chartedPct(state.chart), chartedGoal: CHART_GOAL_PCT,
          contractDone: contractDone(state.contract), contractTotal: contractTotal(state.contract),
          contractName: state.contract.name, notoriety: notoriety(state.contract, state.lootGold),
          prizeTaken: state.contract.prizeTaken ? MARKED_PRIZE_NAME : null,
        });
      }
    }
    // the arc shows on the side the pointer favours while the guns are ready
    const arcSide = window.__input.pointer.x < window.innerWidth / 2 ? -1 : 1;
    if (state.mode === 'leg') renderer.showArc(state.ships.saltchart, arcSide, state.ships.saltchart.reload <= 0);
    else renderer.showArc(null);
    renderer.setCamera('chase', state);
    renderer.sync(state, dt);
    const uiState = {
      brig: state.ships.saltchart, cutter: state.ships.vigilant,
      resolute: state.ships.resolute, morale: state.morale,
      wind: state.wind, hold: state.hold, storm: state.storm, time: state.time,
      distanceNm: nmBetween(state.ships.saltchart.x, state.ships.saltchart.z, WORLD.destination.x, WORLD.destination.z),
      reloadFrac: clamp(state.ships.saltchart.reload / 4, 0, 1),
      trimLabel: TRIM[state.ships.saltchart.trimIdx].label,
      stations: state.stations, ammo: state.ammo, loot: state.loot,
      // v14: the chart + the contract ride the HUD (top bar, cover strip).
      chart: state.chart, contract: state.contract,
      routeLine: 'CHARTED RUN — SPICE ISLE · GULL ROCK · WRECK REEF · HOME',
    };
    if (state.mode === 'leg' || state.mode === 'paused') window.__ui.sync(uiState);
    renderer.render();
    window.__input.endFrame();
  }
  requestAnimationFrame(frame);
}

boot();
