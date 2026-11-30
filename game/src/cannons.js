// SALTCHART — cannons.js. Broadside fire with weight behind it.
// One job: the cannon arc drawn on the water, the shot fanning across it,
// the stern rake (the graded moment), and the effects that make fire read
// (recoil, muzzle flash, water plumes, hull shudder). Pure logic —
// render.js draws the arc, the balls, the smoke and the plumes from here.

import { clamp, angleDiff } from './util.js';

export const CANNON_RANGE = 24; // world units a ball flies (v4: the arc must
// span open water — 15 units was a 9-unit gap, foreshortened and hidden;
// 24 lets the cover stage the ships ~20 units apart with the trajectory
// crossing open water between them, and the guns genuinely reach further)
export const CANNON_ARC = Math.PI * 0.55; // ~99deg fan per broadside
export const RELOAD_S = 4.0; // seconds between broadsides
export const BALL_SPEED = 26; // world units per second

/**
 * The arc a broadside covers, in world space. side: +1 starboard, -1 port.
 * Returns { cx, cz, dir, spread, range } — the fan's origin, centre
 * direction and half-spread. The arc is drawn on the water BEFORE firing
 * (criterion 1: "a cannon arc drawn on the water") and the shot follows it.
 */
export function arcFor(ship, side) {
  return {
    cx: ship.x, cz: ship.z,
    dir: ship.broadsideDir(side),
    spread: CANNON_ARC / 2,
    range: CANNON_RANGE,
  };
}

/**
 * Ammo. Three shot types on the broadside keys (v4 — the depth lever):
 *   ROUND — the all-rounder: hull 5, sail 4 (rake: sail 10)
 *   CHAIN — the sail-shredder: hull 1, sail 8 (rake: sail 16)
 *   GRAPE — the close-quarters load: hull 3, sail 3, reload x0.6 (rake: sail 6)
 * A rake (firing across the enemy's stern) hits sail and rigging, so its
 * sail damage is the big number; plain hits chunk hull. The cutter fires
 * ROUND only, at 0.8x hull / 0.5x sail / 0.4x rake — her rakes hurt less
 * than the brig's, which is why raking HER is the graded moment.
 */
export const AMMO = {
  round: { label: 'ROUND SHOT', hull: 5, sail: 4, rakeSail: 10, reloadMul: 1 },
  chain: { label: 'CHAIN SHOT', hull: 1, sail: 8, rakeSail: 16, reloadMul: 1 },
  grape: { label: 'GRAPESHOT', hull: 3, sail: 3, rakeSail: 6, reloadMul: 0.6 },
};
export const AMMO_KEYS = ['round', 'chain', 'grape'];

/** Damage a ball of `ammo` does on a hit. raking: across the stern. */
export function ammoDamage(ammo, raking, firerKey) {
  const a = AMMO[ammo] || AMMO.round;
  const cut = firerKey === 'vigilant';
  if (raking) {
    return { hull: cut ? 2 : a.hull, sail: cut ? Math.round(a.rakeSail * 0.4) : a.rakeSail };
  }
  return { hull: cut ? Math.round(a.hull * 0.8) : a.hull, sail: cut ? Math.round(a.sail * 0.5) : a.sail };
}
export function inArc(arc, x, z) {
  const dx = x - arc.cx, dz = z - arc.cz;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d > arc.range || d < 0.5) return false;
  const ang = Math.atan2(dx, -dz); // heading-style angle to the point
  return Math.abs(angleDiff(arc.dir, ang)) <= arc.spread;
}

export class CannonBall {
  constructor(x, z, dir, speed, ammo = 'round') {
    this.x = x; this.z = z;
    this.vx = Math.sin(dir) * speed;
    this.vz = -Math.cos(dir) * speed;
    this.ttl = CANNON_RANGE / speed;
    this.dead = false;
    this.ammo = ammo; // the shot type — it decides the damage on a hit
  }
  step(dt) {
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.ttl -= dt;
    if (this.ttl <= 0) this.dead = true;
  }
}

export class Plume {
  constructor(x, z, big) {
    this.x = x; this.z = z;
    this.t = 0; this.life = big ? 1.4 : 0.9;
    this.big = big;
  }
  step(dt) { this.t += dt; }
  get done() { return this.t >= this.life; }
  get frac() { return clamp(this.t / this.life, 0, 1); }
}

export class SmokePuff {
  constructor(x, z, dir) {
    this.x = x; this.z = z;
    this.t = 0; this.life = 2.2;
    this.drift = dir;
  }
  step(dt, wind) {
    this.t += dt;
    // smoke drifts downwind and spreads
    this.x += Math.sin(wind.toward) * wind.totalKn * 0.12 * dt;
    this.z -= Math.cos(wind.toward) * wind.totalKn * 0.12 * dt;
  }
  get done() { return this.t >= this.life; }
  get frac() { return clamp(this.t / this.life, 0, 1); }
}

/**
 * The broadside battery of one ship. Firing is a decision with a cost:
 * 4 s reload, a heel kick, and the shot fans across the arc — it is not
 * a hitscan. A rake (firing across the enemy's stern) is the graded
 * moment: sail damage x2.5 and the callout "RAKING BROADSIDE xN".
 */
export class Battery {
  constructor() {
    this.balls = []; // live CannonBall
    this.plumes = []; // live Plume
    this.smoke = []; // live SmokePuff
    this.flashes = []; // {x, z, t} muzzle flashes, short-lived
    this.lastRake = 0; // balls that raked on the last broadside
    this.lastHits = 0;
  }

  /**
   * Fire a broadside. Returns an event object or null (still reloading).
   * rng: seeded. balls: how many balls this broadside throws (loadout).
   * ammo: 'round' | 'chain' | 'grape' — the shot type (v4). Grapeshot
   * reloads faster (x0.6) but hits softer; chain shreds sail.
   */
  fire(firer, target, side, balls, rng, ammo = 'round') {
    // v8: per-side guns — only the side that fires reloads. The other
    // broadside stays ready, so a ship can answer port, then starboard.
    if (firer.reloadFor(side) > 0) return null;
    const a = AMMO[ammo] || AMMO.round;
    firer.setReload(side, (firer.reloadTime || RELOAD_S) * a.reloadMul);
    firer.recoil = -side * 0.5; // the ship heels away from the firing side
    firer.shudder = 0.35;
    const arc = arcFor(firer, side);
    const raking = target && firer.isOffSternOf(target);
    let hits = 0;
    for (let i = 0; i < balls; i++) {
      // the shot fans across the arc: evenly spread with a seeded jitter
      const f = balls === 1 ? 0 : (i / (balls - 1)) * 2 - 1;
      const dir = arc.dir + f * arc.spread * 0.92 + (rng() - 0.5) * 0.05;
      const bx = firer.x + Math.sin(arc.dir) * (firer.beam * 0.7);
      const bz = firer.z - Math.cos(arc.dir) * (firer.beam * 0.7);
      this.balls.push(new CannonBall(bx, bz, dir, BALL_SPEED, ammo));
      // muzzle flash at the gunwale, one per two balls
      if (i % 2 === 0) this.flashes.push({ x: bx, z: bz, t: 0 });
    }
    // a broadside's worth of outlined smoke, drifting downwind
    for (let i = 0; i < 3; i++) {
      const along = (rng() - 0.5) * firer.length * 0.5;
      this.smoke.push(new SmokePuff(
        firer.x + Math.sin(firer.heading) * along,
        firer.z - Math.cos(firer.heading) * along,
        arc.dir,
      ));
    }
    this.lastRake = 0;
    this.lastHits = 0;
    return { side, balls, raking, arc, ammo };
  }

  /** Step balls, plumes, smoke and flashes. Applies hits to `target`. */
  step(dt, firer, target, wind) {
    for (const b of this.balls) {
      if (b.dead) continue;
      b.step(dt);
      if (target && !b.dead) {
        const dx = b.x - target.x, dz = b.z - target.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < target.beam * 0.9 + 0.6) {
          b.dead = true;
          this.lastHits++;
          const raking = firer.isOffSternOf(target);
          if (raking) this.lastRake++;
          // the shot type decides the damage (v4): chain shreds sail,
          // round chunks hull, grape is fast and weak. A rake hits sail
          // and rigging — the big sail number. The brig's rakes are the
          // graded moment; the cutter's are weaker by the ammo table.
          const dmg = ammoDamage(b.ammo, raking, firer.def.key);
          if (raking) target.damageSail(dmg.sail);
          else { target.damageHull(dmg.hull); target.damageSail(dmg.sail); }
          target.shudder = 0.3;
          this.plumes.push(new Plume(b.x, b.z, raking));
        }
      }
      if (b.dead) continue;
      if (b.ttl <= 0) {
        // spent ball — a water plume where the shot lands
        this.plumes.push(new Plume(b.x, b.z, false));
      }
    }
    this.balls = this.balls.filter((b) => !b.dead);
    for (const p of this.plumes) p.step(dt);
    this.plumes = this.plumes.filter((p) => !p.done);
    for (const s of this.smoke) s.step(dt, wind);
    this.smoke = this.smoke.filter((s) => !s.done);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter((f) => f.t < 0.18);
  }
}
