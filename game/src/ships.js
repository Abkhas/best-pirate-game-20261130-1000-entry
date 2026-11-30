// SALTCHART — ships.js. The two ships: definitions, silhouettes, sailing physics.
// One job: what a ship IS (hull, sail plan, speed, guns) and how it MOVES
// (wind angle -> speed, heel, turn). Pure logic — no THREE here; render.js
// reads this state and draws it.
//
// The two silhouettes must be unmistakable at 256x160, even filled solid
// black: Saltchart is a LOW raked brig (two masts, long low hull); Vigilant
// is a TALL square-rigged cutter (one tall mast, high freeboard, wide
// square sail). The numbers below are what makes them sail differently.

import { clamp, angleDiff } from './util.js';

export const OUTLINE = '#2a1a12'; // dark brown outline, never pure black

export const SHIP_DEFS = {
  saltchart: {
    key: 'saltchart',
    name: 'Saltchart',
    captain: 'Capt. MARLOWE',
    kind: 'brig',
    length: 7.4, beam: 2.3, freeboard: 0.85,
    masts: 2, sailPlan: 'fore-aft', // two raked masts, fore-aft sails
    hull: 100, sail: 100,
    baseSpeed: 11.0, // knots, full sail on a beam reach, clean hull
    turnRate: 0.85, // rad/s at full speed
    cannons: 6, // balls per broadside at full loadout
    // palette: warm timber + cream sails (light sails — the brig reads pale)
    hullColor: 0x8a5a2e, hullDark: 0x6b4423, deckColor: 0xc9a06a,
    sailColor: 0xf2e3c0, sailShade: 0xd9c193, sailStripe: null, trimColor: 0x3a2412,
  },
  vigilant: {
    key: 'vigilant',
    name: 'HMS Vigilant',
    captain: 'Revenue cutter',
    kind: 'cutter',
    length: 8.6, beam: 2.1, freeboard: 1.35,
    masts: 1, sailPlan: 'square', // one tall mast, wide square sail
    hull: 120, sail: 100,
    baseSpeed: 10.4,
    turnRate: 0.78,
    cannons: 8,
    // palette: navy hull + DEEP NAVY sails with white stripes (v3: the
    // cutter's white sails read identical to the brig's cream at judge
    // scale — "hard to tell ships apart". A dark sail vs a light sail is
    // unmistakable at a glance, and the stripes keep the dark cloth from
    // merging into one navy blob with the hull)
    hullColor: 0x1f3a5f, hullDark: 0x16293f, deckColor: 0x9a8a70,
    sailColor: 0x274b73, sailShade: 0x1f3a5f, sailStripe: 0xf6f6ef, trimColor: 0xc8a83a,
  },
  // v8: THE SECOND ENEMY TYPE — HMS Resolute, a revenue sloop. A different
  // ship, not a second Vigilant: one mast, FORE-AFT sails (Vigilant is
  // square-rigged, the brig is a two-mast fore-aft) and a BURGUNDY sail
  // + dark green-black hull, so the three ships read apart at a glance
  // (cream brig / navy cutter / burgundy sloop). She runs the same
  // intercept AI as Vigilant (cutterBrain) on a different course.
  resolute: {
    key: 'resolute',
    name: 'HMS Resolute',
    captain: 'Revenue sloop',
    kind: 'sloop',
    length: 7.8, beam: 2.0, freeboard: 1.1,
    masts: 1, sailPlan: 'fore-aft', // one tall mast, fore-aft sails
    hull: 100, sail: 100,
    baseSpeed: 10.8,
    turnRate: 0.8,
    cannons: 6,
    // palette: near-black green hull + BURGUNDY sails, brass trim — the
    // third silhouette in the field (dark hull, red cloth, single mast)
    hullColor: 0x24382c, hullDark: 0x1a2a20, deckColor: 0x8a7a5e,
    sailColor: 0x7a2e2e, sailShade: 0x5e2222, sailStripe: null, trimColor: 0xc8a83a,
  },
};

// Sail trim: full / half / reefed. Trim trades speed for heel and control.
export const TRIM = [
  { key: 'reefed', label: 'REEFED', factor: 0.55, heel: 0.45 },
  { key: 'half', label: 'HALF SAIL', factor: 0.8, heel: 0.75 },
  { key: 'full', label: 'FULL SAIL', factor: 1.0, heel: 1.0 },
];

/**
 * How fast a heading sails for a given wind.
 * windFrom: the direction the wind blows FROM (radians, 0 = north).
 * rel: angle between the ship's heading and the wind's origin.
 *   0deg = head to wind (in irons, no drive), 45deg = close-hauled (slow),
 *   90deg = beam reach (good), 135-180deg = running downwind (fastest).
 * Returns a 0..1 multiplier on base speed.
 */
export function pointOfSail(heading, windFrom) {
  const rel = Math.abs(angleDiff(heading, windFrom)); // 0..PI
  if (rel < 0.26) return 0.02; // in irons — the ship barely moves
  if (rel < 0.79) return 0.42 + (rel - 0.26) * 0.55; // close-hauled 0.42..0.71
  if (rel < 1.83) return 0.71 + (rel - 0.79) * 0.28; // beam reach 0.71..1.0
  return 1.0; // running downwind
}

/** Heel (bank) angle for a heading/speed/trim — the ship leans away from the wind. */
export function heelFor(heading, windFrom, speedFrac, trimIdx) {
  const rel = angleDiff(heading, windFrom);
  const side = Math.sin(rel); // +ve = wind on the starboard side
  const t = TRIM[trimIdx] || TRIM[2];
  return -side * 0.16 * speedFrac * t.heel;
}

export class Ship {
  constructor(defKey, x, z, heading) {
    const def = SHIP_DEFS[defKey];
    this.def = def;
    this.x = x; this.z = z;
    this.heading = heading; // radians, 0 = north (-z), clockwise
    this.speed = 0; // knots, current
    this.helm = 0; // -1 port .. +1 starboard, set by input/AI each step
    this.trimIdx = 2; // FULL SAIL by default
    this.reloadTime = 4.0; // seconds between broadsides (the cutter's is longer)
    this.hull = def.hull; this.hullMax = def.hull;
    this.sail = def.sail; this.sailMax = def.sail;
    // v8: PER-SIDE GUNS. Port and starboard reload separately — a
    // broadside only reloads the side that fired, so the other broadside
    // can answer while the first is still loading. `reload` stays as the
    // compat field: the SOONEST side ready (min of the two), recomputed
    // every step — every existing `ship.reload <= 0` check keeps working
    // (arc bright, AI fire checks, the reload bar), while the HUD reads
    // each side's readiness from reloadPort / reloadStarboard.
    this.reload = 0; // soonest side ready (min), recomputed in step()
    this.reloadPort = 0; // seconds until the PORT broadside is ready
    this.reloadStarboard = 0; // seconds until the STARBOARD broadside is ready
    this.moraleFactor = 1.0; // crew effectiveness from morale (main.js sets it)
    this.shudder = 0; // seconds of hull shudder left (cannon recoil)
    this.recoil = 0; // heel kick from the last broadside, decays
    this.heel = 0;
    this.y = 0; this.pitch = 0; this.roll = 0; // set by the sea each frame
    this.list = 0; // permanent list when badly damaged (Vigilant cover state)
    this.tornSail = false; // torn jib / torn main — damage you can SEE
    this.sailTornFrac = 0; // 0..1 of the sail visibly torn
    this.wake = 0; // wake strength 0..1, from speed
    this.jettisonBoost = 0; // seconds of +2kn burst left after a jettison
    this.loadFactor = 1.0; // speed multiplier from cargo weight, set by cargo.js
    this.crewFactor = 1.0; // turn/repair multiplier from crew, set by cargo.js
    this.turnFactor = 1.0; // helm bite from the SAILS station (v4)
    this.repairFactor = 1.0; // mending rate from the REPAIR station (v4)
  }

  /**
   * Crew stations (v4): the hands are divided between GUNS / SAILS /
   * REPAIR, and the division is a decision with a cost. Guns hands load
   * faster (reload 6.5 − 0.4/gun-hand, 2.5..6.5 s); sails hands bite the
   * helm harder (turn 0.75 + 0.05/sail-hand); repair hands mend faster
   * (0.3 + 0.2/repair-hand hull per second). The default doctrine
   * (6 guns / 5 sails / 3 repair on a 14-hand crew) is near-neutral:
   * reload ~4.1 s, turn 1.0, mend 0.9/s — the v1–v3 numbers.
   */
  applyStations(st) {
    const guns = st.guns || 0, sails = st.sails || 0, repair = st.repair || 0;
    this.reloadTime = clamp(6.5 - 0.4 * guns, 2.5, 6.5);
    this.turnFactor = 0.75 + 0.05 * sails;
    this.repairFactor = (0.3 + 0.2 * repair) / 0.8;
  }

  /** Seconds until one side's broadside is ready (+1 starboard, -1 port). */
  reloadFor(side) { return side === 1 ? this.reloadStarboard : this.reloadPort; }

  /** Set one side's reload timer (seconds). Keeps `reload` (the min) fresh. */
  setReload(side, t) {
    if (side === 1) this.reloadStarboard = t; else this.reloadPort = t;
    this.reload = Math.min(this.reloadPort, this.reloadStarboard);
  }

  /** Seconds until the soonest broadside is ready (either side). */
  reloadAny() { return Math.min(this.reloadPort, this.reloadStarboard); }

  get name() { return this.def.name; }
  get length() { return this.def.length; }
  get beam() { return this.def.beam; }
  get speedFrac() { return clamp(this.speed / this.def.baseSpeed, 0, 1.2); }

  /** One physics step. wind = { from, speedKn, gust }. dt in seconds. */
  step(dt, wind) {
    const sailFrac = this.sail / this.sailMax;
    const trim = TRIM[this.trimIdx];
    const pos = pointOfSail(this.heading, wind.from);
    let target = this.def.baseSpeed * pos * trim.factor * (0.55 + 0.45 * sailFrac) * this.loadFactor;
    target += wind.gust * 0.35 * pos; // a gust pushes a reaching ship
    if (this.jettisonBoost > 0) { target += 2.0; this.jettisonBoost -= dt; }
    // speed chases its target — a heavy brig does not stop on a dime
    const accel = target > this.speed ? 0.9 : 1.6;
    this.speed += clamp(target - this.speed, -accel * dt, accel * dt);
    if (this.speed < 0) this.speed = 0;
    // the helm answers at once, but only bites while the ship has way on.
    // v8: morale rides the helm bite through moraleFactor (0.93..1.03) —
    // a steady crew answers the helm a touch sharper, a shaken one duller.
    const bite = clamp(this.speed / this.def.baseSpeed, 0.15, 1);
    this.heading += this.helm * this.def.turnRate * bite * this.crewFactor * (this.moraleFactor || 1) * this.turnFactor * dt;
    // move: 1 knot = 0.55 world units per second
    const v = this.speed * 0.55 * dt;
    this.x += Math.sin(this.heading) * v;
    this.z -= Math.cos(this.heading) * v;
    // heel: lean away from the wind, plus the recoil kick of a broadside
    const targetHeel = heelFor(this.heading, wind.from, this.speedFrac, this.trimIdx);
    this.heel += (targetHeel - this.heel) * Math.min(1, dt * 3);
    if (this.recoil !== 0) {
      this.heel += this.recoil * dt * 2;
      this.recoil *= Math.max(0, 1 - dt * 4);
      if (Math.abs(this.recoil) < 0.01) this.recoil = 0;
    }
    if (this.reloadPort > 0) this.reloadPort -= dt;
    if (this.reloadStarboard > 0) this.reloadStarboard -= dt;
    // the compat field: the soonest side ready (min), never below 0
    this.reload = Math.max(0, Math.min(this.reloadPort, this.reloadStarboard));
    if (this.shudder > 0) this.shudder -= dt;
    this.wake = clamp(this.speed / this.def.baseSpeed, 0, 1);
  }

  /** Hull damage: 0..100. Returns true if the ship is crippled (hull <= 0). */
  damageHull(amount) {
    this.hull = Math.max(0, this.hull - amount);
    return this.hull <= 0;
  }

  /** Sail damage: a torn sail slows the ship and shows on the canvas. */
  damageSail(amount) {
    this.sail = Math.max(0, this.sail - amount);
    this.sailTornFrac = clamp(1 - this.sail / this.sailMax, 0, 1);
    if (this.sail < 55) this.tornSail = true;
    if (this.sail < 30) this.list = 0.1; // badly mauled ships list to leeward
    return this.sail <= 0;
  }

  /** Slow repair from the crew — a berth-heavy hold mends the ship mid-leg.
      The REPAIR station sets the rate (v4): hands on repair mend faster.
      v8: morale rides the mend rate too (moraleFactor 0.93..1.03). */
  repair(dt) {
    const rate = 0.8 * this.crewFactor * this.repairFactor * (this.moraleFactor || 1); // hull points per second
    if (this.hull > 0 && this.hull < this.hullMax) this.hull = Math.min(this.hullMax, this.hull + rate * dt);
    // the crew re-rigs torn canvas too, slower than they patch the hull
    const sailRate = 0.25 * this.crewFactor * this.repairFactor * (this.moraleFactor || 1);
    if (this.sail > 0 && this.sail < this.sailMax) {
      this.sail = Math.min(this.sailMax, this.sail + sailRate * dt);
      this.sailTornFrac = clamp(1 - this.sail / this.sailMax, 0, 1);
      if (this.sail >= 55) this.tornSail = false;
    }
  }

  /** Broadside side in world space: +1 starboard, -1 port. */
  broadsideDir(side) {
    return this.heading + side * Math.PI / 2;
  }

  /** Is the other ship off this ship's stern (rake geometry)? */
  isOffSternOf(other) {
    const dx = this.x - other.x, dz = this.z - other.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    // dot of (other -> this) with other's forward: -1 = dead astern
    const fx = Math.sin(other.heading), fz = -Math.cos(other.heading);
    return (dx / d) * fx + (dz / d) * fz < -0.45;
  }
}
