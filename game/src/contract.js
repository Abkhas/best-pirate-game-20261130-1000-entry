// SALTCHART — contract.js. The contract: a job with four parts.
// One job: name the four parts of THE TITHE COLLECTOR, track which are
// done (and when), count the prizes taken and the rakes, and compute the
// notoriety. Pure logic — the sim never changes course for it
// (tracking-only), ui.js reads the progress for the HUD + manifest +
// run card, and the record carries the parts + the notoriety. Every
// number is a named constant or a sim count, never invented.
//
// The four parts, in the order the v13 record completes them: call at
// Gull Rock (the port call), strike the Resolute (the first rake on
// her), chart Wreck Reef (sail within 12 units), chart Spice Isle (the
// delivery). The marked prize is HMS Resolute — the ring + label on the
// water name her, and her striking her colours (sail 0) is the prize
// taken the run card tallies.
//
// Notoriety: prizes x10 + rakes x2 + loot gold / 25 (floored). The v13
// record: 2 prizes, 4 rakes, 70 loot gold -> 20 + 8 + 2 = 30. The
// TIDECHART record (the SPEC for this family) scores 32 the same way:
// 2 prizes, 4 rakes, 108 loot gold -> 20 + 8 + 4 = 32.

export const CONTRACT_NAME = 'THE TITHE COLLECTOR';
export const CONTRACT_PARTS = [
  { key: 'gull', short: 'GULL ROCK' }, // the port call
  { key: 'resolute', short: 'RESOLUTE' }, // the first rake on her
  { key: 'reef', short: 'REEF' }, // sail within 12 units of Wreck Reef
  { key: 'spice', short: 'SPICE' }, // the delivery at Spice Isle
];
export const MARKED_PRIZE_KEY = 'resolute'; // HMS Resolute is the marked prize
export const MARKED_PRIZE_NAME = 'HMS RESOLUTE';
export const REEF_CHART_RADIUS = 12; // within 12 units of Wreck Reef charts it
export const PRIZE_NOTORIETY = 10; // notoriety per prize taken
export const RAKE_NOTORIETY = 2; // notoriety per rake
export const LOOT_NOTORIETY_DIVISOR = 25; // notoriety per 25 loot gold (floored)

/** A fresh contract: the four parts, none done, no prizes, no rakes. */
export function makeContract() {
  return {
    name: CONTRACT_NAME,
    parts: CONTRACT_PARTS.map((p) => ({ key: p.key, short: p.short, done: false, t: null })),
    raked: [], // enemy keys raked, in first-rake order — the prizes
    prizeTaken: null, // { ship, t } when the marked prize struck her colours
    rakes: 0, // rake events (each broadside that raked, not each ball)
  };
}

/** Complete a part (idempotent — the first completion wins). Returns the part if newly done, else null. */
export function completePart(contract, key, t) {
  const part = contract.parts.find((p) => p.key === key);
  if (!part || part.done) return null;
  part.done = true;
  part.t = +t.toFixed(2);
  return part;
}

/** Parts done / total. */
export function contractDone(contract) {
  return contract.parts.filter((p) => p.done).length;
}
export function contractTotal(contract) { return contract.parts.length; }

/** Prizes taken: distinct enemies raked. */
export function prizesTaken(contract) { return contract.raked.length; }

/** Notoriety: prizes x10 + rakes x2 + loot gold / 25 (floored). */
export function notoriety(contract, lootGold) {
  return prizesTaken(contract) * PRIZE_NOTORIETY
    + contract.rakes * RAKE_NOTORIETY
    + Math.floor(lootGold / LOOT_NOTORIETY_DIVISOR);
}
