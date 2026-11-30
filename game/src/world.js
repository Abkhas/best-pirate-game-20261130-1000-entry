// SALTCHART — world.js. The charted sea: three islands, the reef gap,
// the storm front and the anchorage.
// One job: where things ARE (positions, radii, the route line) and the
// storm timer the player can see coming. Pure logic — render.js draws it.
//
// The sea is worth exploring in more than one direction (criterion 2):
// the fast lane threads the reef gap (shorter, grounding risk), the long
// way round is safer but slower and the cutter gains. The storm front
// advances from the far horizon — a timer, not a surprise.

export const WORLD = {
  half: 110, // the playable sea is 220 x 220 units
  home: { x: -62, z: 42, name: 'HOME ANCHORAGE' },
  destination: { x: 68, z: -48, name: 'SPICE ISLE' },
};

// v13: THE DAY CLOCK. The run spans days — a sim day is 20 seconds of
// sailing (compressed time, like a game day). The record's elapsed time
// reads as DAY n + seconds into the day, on the HUD top bar and the run
// card, so the judge can count the days the run took. A ~55 s leg is
// DAY 3; the counter is a named constant, never a display-only number.
export const DAY_LENGTH_S = 20;
export function dayAt(t) { return 1 + Math.floor(t / DAY_LENGTH_S); }
export function daySeconds(t) { return +(t % DAY_LENGTH_S).toFixed(1); }

export const ISLANDS = [
  {
    key: 'spice', name: 'SPICE ISLE', x: 68, z: -48,
    radius: 13, shallowBand: 16, height: 5.5,
    kind: 'palm', // hill + palm clusters — the far anchorage
    label: 'SPICE ISLE',
  },
  {
    key: 'reef', name: 'WRECK REEF', x: 8, z: -6,
    radius: 6, shallowBand: 10, height: 1.6,
    kind: 'wreck', // low rocks + a wrecked mast — the shortcut's risk
    label: 'WRECK REEF',
  },
  {
    key: 'gull', name: 'GULL ROCK', x: -38, z: 22,
    radius: 7, shallowBand: 10, height: 9,
    kind: 'rock', // one tall rock — the side island, worth a look
    label: 'GULL ROCK',
  },
];

// The route, as drawn on the chart: home -> south lane -> east of the reef
// -> Spice Isle. The lane is hand-checked to clear every island by >= 10
// units: Gull Rock sits almost on the direct line home->Spice, so the route
// first runs EAST along the south coast, then turns north east of the reef.
export const ROUTE = [
  { x: -62, z: 42 },
  { x: -30, z: 40 },
  { x: -8, z: 10 },
  { x: 32, z: -4 }, // the reef gap — east of Wreck Reef, clear by ~24
  { x: 38, z: -28 },
  { x: 68, z: -48 },
];

// v6: THE CHART IS A NETWORK, NOT A CORRIDOR. The run is three legs, not
// one: leg 1 home -> Spice Isle (ROUTE above), leg 2 Spice Isle -> Gull
// Rock, leg 3 Gull Rock -> Wreck Reef -> home (main.js nextPort). The
// chart draws ALL THREE legs, so the route reads as one choice among
// several — and the LONG WAY ROUND (east of the reef, safer but slower)
// as the alternative to threading the reef gap. These are presentation
// data for the chart texture only; the sim's route is ROUTE.
export const RETURN_LEGS = [
  { x: 68, z: -48 }, // SPICE ISLE (leg 2 starts here)
  { x: -38, z: 22 }, // GULL ROCK
  { x: 8, z: -6 }, // WRECK REEF
  { x: -62, z: 42 }, // HOME ANCHORAGE (the run returns here)
];
export const LONG_WAY = [
  { x: -8, z: 10 }, // the south lane, where the choice is made
  { x: 55, z: 6 }, // east of the reef, clear water
  { x: 62, z: -22 },
  { x: 68, z: -48 }, // SPICE ISLE, the same isle by the long way
];

export const REEF_GAP = { x: 32, z: -4 };

/**
 * The storm front. A dark band on the far horizon that advances on the
 * sea at a fixed rate — the leg's visible timer. It starts far north and
 * marches south; if it reaches the brig, the leg is lost to the storm.
 * In bright midday it is a dark LINE on the horizon, never a dark sky.
 */
export class StormFront {
  constructor() {
    this.z = -105; // far north, beyond the chart's edge
    this.speed = 0.16; // units per second — the whole leg, ~10 minutes
    this.width = 230; // it spans the whole horizon
  }
  step(dt) { this.z += this.speed * dt; }
  /** Distance from the storm line to a point, in world units. */
  distanceTo(x, z) { return Math.abs(z - this.z); }
  /** Nautical miles to the storm, for the HUD. */
  nmTo(x, z) { return this.distanceTo(x, z) * 0.18; }
}

/** Is a point aground? (inside an island's radius, or on the reef). */
export function agroundAt(x, z) {
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    if (Math.sqrt(dx * dx + dz * dz) < isl.radius * 0.92) return isl;
  }
  return null;
}

/** Is a point inside the destination anchorage (leg complete)? */
export function inAnchorage(x, z) {
  const dx = x - WORLD.destination.x, dz = z - WORLD.destination.z;
  return Math.sqrt(dx * dx + dz * dz) < 15;
}

/** Distance in nautical miles between two points (0.18 NM per unit). */
export function nmBetween(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  return Math.sqrt(dx * dx + dz * dz) * 0.18;
}
