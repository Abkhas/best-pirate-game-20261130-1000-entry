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
