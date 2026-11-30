// SALTCHART — util.js. Deterministic randomness + small math helpers.
// One job: every random draw in the game comes from a seeded generator, so a
// leg replays byte-identical from its seed. No Math.random() anywhere in the
// sim or in the factories that build the world.

/** mulberry32 — a small fast seeded PRNG. Returns a function yielding [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a short string into a uint32 seed (for naming a seed from a word). */
export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
export function lerp(a, b, t) { return a + (b - a) * t; }

/** Smallest signed angle from a to b, in (-PI, PI]. */
export function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Distance between two {x, z} points. */
export function dist2d(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Compass point (16-wind) for a heading in radians (0 = north, clockwise). */
export function compass16(rad) {
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
               'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  let deg = (rad * 180 / Math.PI) % 360;
  if (deg < 0) deg += 360;
  return pts[Math.round(deg / 22.5) % 16];
}

/** Format a speed in knots with one decimal, no unit. */
export function kn(v) { return v.toFixed(1); }
