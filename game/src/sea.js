// SALTCHART — sea.js. The sea and the wind.
// One job: the living water (swell the ships ride without losing control)
// and the living wind (gusts, backing/veering — the wind IS the game).
// Pure logic — no THREE here; render.js reads this state and draws it.

import { clamp, lerp } from './util.js';

/**
 * Wind. `from` is the direction the wind blows FROM (radians, 0 = north,
 * clockwise). Speed in knots. The wind slowly backs (turns counter-
 * clockwise) or veers, and gusts roll through on a ~9 s cycle.
 * Backing is the sailor's warning: when the wind backs past your lane,
 * you tack or lose it — the cover's "TACK NOW" tick is this, live.
 */
export class Wind {
  constructor(seedFrom, seedSpeedKn) {
    this.from = seedFrom;
    this.speedKn = seedSpeedKn;
    this.gust = 0; // current gust, knots, added to the base speed
    this.backing = false; // true while the wind is turning counter-clockwise
    this.veering = false;
    this.t = 0;
    this._turnRate = 0; // rad/s of slow backing/veering, re-rolled per leg
    this._gustPhase = 0;
  }

  /** Re-roll the slow turn for a new leg (seeded by the caller). */
  setTurn(rateRadPerSec) { this._turnRate = rateRadPerSec; }

  step(dt) {
    this.t += dt;
    // slow backing / veering: a few degrees a minute, the lane drifting
    const before = this.from;
    this.from += this._turnRate * dt;
    this.backing = this._turnRate < -0.0004;
    this.veering = this._turnRate > 0.0004;
    void before;
    // gusts: a smooth swell of pressure, 0..+4 kn, on a ~9 s cycle
    this._gustPhase += dt * (Math.PI * 2 / 9);
    this.gust = (Math.sin(this._gustPhase) * 0.5 + 0.5) * 3.2
              + Math.sin(this._gustPhase * 2.7) * 0.8;
    this.gust = clamp(this.gust, 0, 4);
  }

  /** Total wind right now, knots. */
  get totalKn() { return this.speedKn + this.gust; }

  /** Streak direction on the water (the direction the wind blows TOWARD). */
  get toward() { return this.from + Math.PI; }
}

/**
 * Swell. Two sine trains crossing at an angle — the ship rides the sum
 * without the swell taking control: the amplitude is small, the period
 * long, and the ship's own heel dominates the read.
 */
export class Swell {
  constructor() {
    this.t = 0;
    this.amp = 0.28; // metres of wave height at the crest
  }

  step(dt) { this.t += dt; }

  heightAt(x, z) {
    const t = this.t;
    return Math.sin(x * 0.11 + t * 0.9) * 0.16
         + Math.sin(z * 0.13 - t * 0.7 + x * 0.05) * 0.12;
  }

  /** Slope of the water under a point, for pitch/roll. */
  slopeAt(x, z) {
    const e = 0.6;
    const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return { sx: hx / (2 * e), sz: hz / (2 * e) };
  }
}

/**
 * Depth model: how deep the water is at a point. Shallows (turquoise over
 * sand) ring the islands and the reef; deep channels (dark blue) run
 * between them. 0 = beach, 1 = deep water. render.js colours the sea
 * from this, so the chart and the water agree.
 */
export function depthAt(x, z, islands) {
  let d = 1;
  for (const isl of islands) {
    const dx = x - isl.x, dz = z - isl.z;
    const r = Math.sqrt(dx * dx + dz * dz);
    const shallow = 1 - clamp((r - isl.radius) / isl.shallowBand, 0, 1);
    d = Math.min(d, 1 - shallow * 0.85);
  }
  return clamp(d, 0.05, 1);
}

/** Lerp between two RGB colours, for the sea shader's shallow/deep blend. */
export function seaColor(depth, out) {
  // v5 SUNSET: deep teal, rich and dark — the v4 sea read "flat low-poly
  // teal" / "washed-out" against Galeward's apricot sky and deep teal.
  // deep channel #084678 (dark teal, blue-dominant) -> rich teal shallow
  // #1878a5 -> sand fringe #e8d9a0. The blue-dominant mix matters: under
  // the warm sunset light a green-dominant teal shifts to OLIVE GREEN
  // (the v5 first three passes) — the sea must stay TEAL, not green.
  // v5 fix 4: the yellow parchment wash + sand + warm fog were also
  // greening the sea, so the wash is cut (see chartTexture) and the fog
  // cooled (see the Renderer constructor).
  const deep = [0x08, 0x46, 0x78];
  const shal = [0x18, 0x78, 0xa5];
  const sand = [0xe8, 0xd9, 0xa0];
  let a, b, t;
  if (depth > 0.55) { a = shal; b = deep; t = (depth - 0.55) / 0.45; }
  else { a = sand; b = shal; t = depth / 0.55; }
  out[0] = Math.round(lerp(a[0], b[0], t));
  out[1] = Math.round(lerp(a[1], b[1], t));
  out[2] = Math.round(lerp(a[2], b[2], t));
  return out;
}
