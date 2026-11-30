// SALTCHART — ai.js. The two captains who are not the player.
// One job: HMS Vigilant's pursuit (an intercept course, firing when in
// range, falling behind when raked) and the scripted captain who sails
// the leg for the record run and the demo. Pure logic — no THREE.
//
// The cutter must be beatable two ways: rake her stern (her sail shreds
// and she falls behind) or outrun her downwind with a light hold. She is
// not a damage sponge: her sail is 100 and a rake takes 9 a ball.

import { angleDiff, clamp, dist2d } from './util.js';
import { CANNON_RANGE } from './cannons.js';
import { ISLANDS } from './world.js';

/**
 * Sail close-hauled on the favoured tack. The two close-hauled courses
 * are wind ± 0.79 rad; the favoured one points nearer the waypoint, and
 * the choice is STICKY (hysteresis 0.35) — without the stickiness the
 * captain flips tack every step when the waypoint is dead upwind and the
 * ship wobbles in irons forever (the v4 record's lost-storm: the helm
 * oscillated ±1 every step, heading frozen at −0.55, while the storm
 * closed in). Shared by the in-irons recovery and the close-hauled leg.
 */
function sailCloseHauled(ctx, ship, toWp, wind) {
  const leftCourse = wind.from - 0.79, rightCourse = wind.from + 0.79;
  const leftErr = Math.abs(angleDiff(leftCourse, toWp));
  const rightErr = Math.abs(angleDiff(rightCourse, toWp));
  if (!ctx._tack) ctx._tack = leftErr < rightErr ? -1 : 1;
  if (ctx._tack === -1 && rightErr + 0.35 < leftErr) ctx._tack = 1;
  if (ctx._tack === 1 && leftErr + 0.35 < rightErr) ctx._tack = -1;
  ship.helm = steerToward(ship, wind.from + ctx._tack * 0.79);
}

/**
 * Steer a ship toward a desired heading. Returns the helm value (-1..1).
 * A simple proportional helm: hard over when far off course, easing as
 * the bow comes round. Deterministic — no noise in the helm itself.
 */
export function steerToward(ship, desiredHeading) {
  const d = angleDiff(ship.heading, desiredHeading);
  return clamp(d * 1.6, -1, 1);
}

/**
 * Obstacle avoidance: if the ship is inside an island's safety circle
 * (radius + 7), steer for a point on that circle on the waypoint's side.
 * The route is hand-checked to clear the islands, but a tack can swing
 * the ship sideways — this keeps a tack from grinding the ship aground.
 * Returns the (possibly replaced) waypoint.
 */
export function avoidTarget(ship, wp) {
  for (const isl of ISLANDS) {
    const d = dist2d(ship.x, ship.z, isl.x, isl.z);
    const R = isl.radius + 8;
    if (d >= R) continue;
    // two candidate points on the circle, either side of the island
    const vx = ship.x - isl.x, vz = ship.z - isl.z;
    const vl = Math.sqrt(vx * vx + vz * vz) || 1;
    const nx = vx / vl, nz = vz / vl;
    // perpendiculars of the island->ship direction
    const c1 = { x: isl.x + -nz * R, z: isl.z + nx * R };
    const c2 = { x: isl.x + nz * R, z: isl.z + -nx * R };
    const d1 = dist2d(c1.x, c1.z, wp.x, wp.z);
    const d2 = dist2d(c2.x, c2.z, wp.x, wp.z);
    return d1 < d2 ? c1 : c2;
  }
  return wp;
}

/**
 * Vigilant's brain. Called once per sim step.
 * ctx: { brig, wind, battery, rng, time }.
 * Sets cutter.helm and fires when the geometry is right.
 */
export function cutterBrain(cutter, ctx) {
  const { brig, battery, rng } = ctx;
  const d = dist2d(cutter.x, cutter.z, brig.x, brig.z);
  // intercept: aim at a point ahead of the brig, not at the brig itself
  const closing = clamp(d / 20, 0.2, 1);
  const lead = closing * 4;
  const px = brig.x + Math.sin(brig.heading) * brig.speed * 0.55 * lead;
  const pz = brig.z - Math.cos(brig.heading) * brig.speed * 0.55 * lead;
  const desired = Math.atan2(px - cutter.x, -(pz - cutter.z));
  cutter.helm = steerToward(cutter, desired);
  // a raked cutter loses way: her sail is shredded, she cannot close
  // (the speed penalty is applied in main.js from sail condition).
  // fire when the brig is inside the arc and the guns are loaded
  // v8: per-side guns — fire the READY side whose arc holds the brig
  // (the other side may still be loading from its last broadside).
  if (d < CANNON_RANGE * 0.95) {
    const toBrig = Math.atan2(brig.x - cutter.x, -(brig.z - cutter.z));
    const star = Math.abs(angleDiff(cutter.broadsideDir(1), toBrig));
    const port = Math.abs(angleDiff(cutter.broadsideDir(-1), toBrig));
    const arcHalf = Math.PI * 0.55 / 2;
    const ready = [];
    if (cutter.reloadFor(1) <= 0 && star < arcHalf) ready.push([star, 1]);
    if (cutter.reloadFor(-1) <= 0 && port < arcHalf) ready.push([port, -1]);
    if (ready.length) {
      ready.sort((a, b) => a[0] - b[0]);
      const balls = 2 + Math.floor(rng() * 2); // 2..3 balls — she is thrifty
      return { fire: ready[0][1], balls };
    }
  }
  return null;
}

/**
 * The scripted captain — the AI that sails the leg for the record run.
 * Policy, in priority order:
 *   0. crew stations + ammo (v4): the doctrine. Damage control when the
 *      hull is hurt (hands to REPAIR); all hands to the GUNS when the
 *      cutter is in range; otherwise the balanced doctrine. Ammo: chain
 *      while her sail is up (shred it and she falls behind), round to
 *      pound the hull once her sail is down, grape at knife range for
 *      the fast follow-up. The doctrine is a function of state only —
 *      the record run stays deterministic.
 *   1. if in irons (head to wind), tack: turn 90deg to the favoured tack
 *   2. if the cutter is abeam and the guns are loaded, fire the near side
 *   3. if the cutter is close and closing and we are slow, jettison a crate
 *   4. otherwise steer for the destination, favouring the fast lane
 *      through the reef gap when the wind allows, the long way round when
 *      it does not.
 * ctx: { ship, target, wind, battery, hold, cutter, rng, time }.
 * Returns { jettison: bool, fire: side|null, stations, ammo }.
 */
export function captainBrain(ctx) {
  const { ship, target, wind, cutter, hold } = ctx;
  const out = { jettison: false, fire: null, stations: null, ammo: null };
  const dCutter = dist2d(ship.x, ship.z, cutter.x, cutter.z);

  // 0. the doctrine: stations + ammo, from the state of the fight
  const doctrine = ship.hull < 60
    ? { guns: 4, sails: 4, repair: 6 } // damage control
    : (dCutter < 12 ? { guns: 8, sails: 4, repair: 2 } : { guns: 6, sails: 5, repair: 3 });
  if (!ctx._stations
      || ctx._stations.guns !== doctrine.guns
      || ctx._stations.sails !== doctrine.sails
      || ctx._stations.repair !== doctrine.repair) {
    ctx._stations = { ...doctrine };
    out.stations = { ...doctrine };
  }
  out.ammo = dCutter < 7 ? 'grape' : (cutter.sail > 45 ? 'chain' : 'round');
  // The immediate target: the current route waypoint, run through the
  // obstacle avoider. Avoidance is STICKY: once the captain commits to
  // going around an island, the avoid point is fixed until the ship
  // reaches it or clears the island — recomputing it every step from the
  // ship's own position chases a point that orbits the island, and the
  // ship turns in circles around the rock forever.
  let wp = ctx.waypoint || target;
  if (ctx._avoid) {
    const a = ctx._avoid;
    const dIsl = dist2d(ship.x, ship.z, a.ix, a.iz);
    const dTgt = dist2d(ship.x, ship.z, a.x, a.z);
    if (dTgt < 4 || dIsl > a.R + 6) ctx._avoid = null;
    else wp = { x: a.x, z: a.z };
  }
  if (!ctx._avoid) {
    const av = avoidTarget(ship, wp); // a NEW object when avoiding, wp itself when not
    if (av !== wp) {
      const isl = ISLANDS.find((i) => dist2d(ship.x, ship.z, i.x, i.z) < i.radius + 8);
      if (isl) ctx._avoid = { x: av.x, z: av.z, ix: isl.x, iz: isl.z, R: isl.radius + 8 };
      wp = av;
    }
  }
  const toWp = Math.atan2(wp.x - ship.x, -(wp.z - ship.z));
  const windRel = Math.abs(angleDiff(ship.heading, wind.from));

  // 1. in irons — tack through the wind onto the favoured tack. The
  // favoured tack is the close-hauled course that points nearer the
  // waypoint, chosen STICKY (same hysteresis as the close-hauled leg) —
  // the old code chose between toWp ± PI/2 by closeness to the heading,
  // which flips every step when the waypoint is dead upwind.
  if (windRel < 0.30) {
    sailCloseHauled(ctx, ship, toWp, wind);
    return out;
  }

  // 2. the cutter is abeam and still afloat — fire the near side
  // v8: per-side guns — the near side may still be loading from its last
  // broadside; the other side answers if its arc holds the target.
  if (cutter.hull > 0 && dCutter < CANNON_RANGE * 0.9) {
    const toCutter = Math.atan2(cutter.x - ship.x, -(cutter.z - ship.z));
    const star = Math.abs(angleDiff(ship.broadsideDir(1), toCutter));
    const port = Math.abs(angleDiff(ship.broadsideDir(-1), toCutter));
    const arcHalf = Math.PI * 0.55 / 2;
    const ready = [];
    if (ship.reloadFor(1) <= 0 && star < arcHalf) ready.push([star, 1]);
    if (ship.reloadFor(-1) <= 0 && port < arcHalf) ready.push([port, -1]);
    if (ready.length) {
      ready.sort((a, b) => a[0] - b[0]);
      out.fire = ready[0][1];
      return out;
    }
  }

  // 3. the cutter is on us and we are slow — throw weight over the side.
  // Capped at 3 crates a leg and never below 4 crates left: throwing the
  // whole hold over the side is a death spiral, not a decision.
  if (dCutter < 9 && ship.speed < 6.5 && hold.crates > 4 && (ctx._jettisons || 0) < 3 && ship.jettisonBoost <= 0) {
    out.jettison = true;
    ctx._jettisons = (ctx._jettisons || 0) + 1;
  }

  // 4. steer for the waypoint. While avoiding, steer DIRECTLY at the
  // avoid point (the close-hauled tack logic would otherwise override it
  // and sail into the rock). Otherwise, if the direct course is
  // head-to-wind, sail the close-hauled angle on the tack that keeps us
  // nearer the waypoint (hysteresis 0.35 rad, so no oscillation).
  // v13: THE PRIZE DETOUR. A floating prize within 16 units is worth
  // steering for — but only when the nearest hunter is not close enough
  // to punish the turn (dCutter > 10) and the captain is not committed
  // to an island avoid (the avoid point wins; the prize waits). The
  // prize is real gold/goods, and the detour is a decision: time against
  // treasure, weighed every step from the live state.
  if (!ctx._avoid && dCutter > 10 && ctx.loot) {
    let best = null, bd = 16;
    for (const l of ctx.loot) {
      if (l.collected) continue;
      const d = dist2d(ship.x, ship.z, l.x, l.z);
      if (d < bd) { bd = d; best = l; }
    }
    if (best) wp = { x: best.x, z: best.z };
  }
  const directRel = Math.abs(angleDiff(toWp, wind.from));
  if (ctx._avoid) {
    // v8: the avoid point can sit HEAD-TO-WIND — steering DIRECTLY at
    // it then leaves the ship in irons against the reef (the first v8
    // record ground on Wreck Reef for 35 s: slow, sail-shredded, the
    // grounding push shoving her off while she could make no way).
    // Sail close-hauled toward the avoid point when it is upwind.
    if (directRel < 0.79) sailCloseHauled(ctx, ship, toWp, wind);
    else ship.helm = steerToward(ship, toWp);
  } else if (directRel < 0.79) {
    sailCloseHauled(ctx, ship, toWp, wind);
  } else {
    ctx._tack = 0;
    ship.helm = steerToward(ship, toWp);
  }
  return out;
}
