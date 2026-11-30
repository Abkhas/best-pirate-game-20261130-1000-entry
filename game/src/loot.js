// SALTCHART — loot.js. Floating loot: what a raked enemy sheds.
// One job: the loot table (who sheds what) and the drop/collect rules.
// A rake shreds the enemy's sail AND shakes cargo loose — the prize
// floats where the enemy was raked, and the brig collects it by sailing
// over it. Pure logic — render.js draws the pickup from here, ui.js
// reads the nearest one for the HUD line, and the record carries the
// drop + collect events. Every value is a named constant, never invented.

export const LOOT_COLLECT_RADIUS = 6; // world units — sail over it to collect
export const LOOT_MAX_ADRIFT = 6; // the sea never holds more than six prizes

// The prize table: a raked Vigilant sheds a fat purse (25 gold — she
// carries the payroll); a raked Resolute sheds less gold but a crate of
// spice she was running herself (15 gold + 1 spice). The values are the
// loot's identity — the label on the water reads them verbatim.
export const LOOT_TABLE = {
  vigilant: { gold: 25, spice: 0, label: '+25 GOLD' },
  resolute: { gold: 15, spice: 1, label: '+15 GOLD · 1 SPICE' },
};

/** Drop a prize where an enemy was raked. Returns the loot object, or
    null when the sea already holds the maximum (a rake still counts —
    the prize is lost, not invented). */
export function dropLoot(loot, enemyKey, x, z) {
  if (loot.length >= LOOT_MAX_ADRIFT) return null;
  const t = LOOT_TABLE[enemyKey] || LOOT_TABLE.vigilant;
  const prize = { x, z, gold: t.gold, spice: t.spice, label: t.label, from: enemyKey, collected: false };
  loot.push(prize);
  return prize;
}

/**
 * Collect a prize into the hold. Gold always lands; spice only fits
 * while the hold has a free slot (a full hold leaves the crate adrift —
 * the event records what was actually taken, never more).
 * Returns { gold, spice } actually taken.
 */
export function collectLoot(prize, hold) {
  const taken = { gold: prize.gold, spice: 0 };
  if (prize.spice > 0 && hold.free > 0) {
    taken.spice = Math.min(prize.spice, hold.free);
    hold.spice += taken.spice;
  }
  hold.gold += taken.gold;
  prize.collected = true;
  return taken;
}

/** The nearest uncollected prize to a point, or null. */
export function nearestLoot(loot, x, z) {
  let best = null, bd = Infinity;
  for (const l of loot) {
    if (l.collected) continue;
    const d = Math.sqrt((l.x - x) ** 2 + (l.z - z) ** 2);
    if (d < bd) { bd = d; best = l; }
  }
  return best ? { loot: best, dist: bd } : null;
}
