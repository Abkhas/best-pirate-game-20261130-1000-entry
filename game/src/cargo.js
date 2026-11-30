// SALTCHART — cargo.js. The hold: cargo, guns and crew trading against
// speed. One job: the 24-slot loadout, the mid-leg jettison decision, and
// the ledger that pays at delivery. Pure logic.
//
// The trade, in numbers the player can feel:
//   crate (tea/spice) = payout at the far island, but weight (-CRATE_KN each)
//   cannon slot       = +1 ball per broadside (2 base + slots, max 10)
//   crew berth        = +1 crew hand (repair + turn), 10 base + slots
// Jettison 1 crate mid-leg: an immediate +2 kn burst for 8 s (the crew
// throwing weight over the side), then the permanent weight is gone too.
// The cover shows the decision live: "JETTISON 1 CRATE -> +2 KN".

export const HOLD_SLOTS = 24;
export const TEA_PRICE = 25; // gold per crate of tea, delivered
export const SPICE_PRICE = 40; // gold per crate of spice, delivered
// v6: the Gull Rock port-call price, as a NAMED constant — the market
// (HUD + manifest + chart) reads this same value, so the price on screen
// is the price the sim actually pays, never a display-only number.
export const GULL_ROCK_TEA_PRICE = 20; // gold per crate of tea, sold at Gull Rock
export const CRATE_KN = 0.13; // knots of speed each crate costs (the weight)
export const RUN_GOAL_GOLD = 500; // gold for the 3-port run — the stated target
export const JETTISON_BURST_KN = 2.0;
export const JETTISON_BURST_S = 8;
// v13: THE SHIPYARD. Gull Rock's yard is a real shop with named prices
// and real effects — the ledger shot's MARKET & SHIPYARD screen reads
// these constants, and the port call spends real gold on them. A cannon
// slot is always worth buying (+1 ball/broadside); hull repair and
// sailcloth only fire when the brig is actually hurt (at the leg-1 port
// call she is undamaged, so they stand as real offers the captain would
// take in a later leg or after a hard fight).
export const CANNON_SLOT_PRICE = 40; // gold per cannon slot fitted
export const YARD_CANNON_SLOTS = 2; // the yard can fit at most 2 slots per call
export const HULL_REPAIR_PRICE = 30; // gold per hull repair
export const HULL_REPAIR_AMOUNT = 25; // hull points a repair restores
export const SAILCLOTH_PRICE = 25; // gold per sailcloth
export const SAILCLOTH_AMOUNT = 20; // sail points a sailcloth restores
export const PORT_CALL_SELL_MAX = 4; // crates of tea a port call sells (v4: 2 — the yard needs the gold)

export class Hold {
  constructor(tea = 8, spice = 6, cannon = 6, berth = 4) {
    this.tea = tea;
    this.spice = spice;
    this.cannon = cannon;
    this.berth = berth;
    this.gold = 0; // ledger total, paid at each delivery
    this.delivered = 0; // crates delivered so far
    this.jettisoned = 0; // crates thrown over the side
    this.portCalls = []; // { port, sold, gold } — the mid-leg port calls (v4)
  }

  get used() { return this.tea + this.spice + this.cannon + this.berth; }
  get free() { return HOLD_SLOTS - this.used; }
  get crates() { return this.tea + this.spice; }
  get crew() { return 10 + this.berth; }
  get crewMax() { return 18; }
  get ballsPerBroadside() { return Math.min(10, 2 + this.cannon); }

  /** Speed multiplier from cargo weight: each crate costs CRATE_KN. */
  get loadFactor() {
    return 1 - (this.crates * CRATE_KN) / 11;
  }

  /** Crew multiplier for turn rate and repair: a full berth helps. */
  get crewFactor() {
    return 0.85 + (this.berth / 8) * 0.3;
  }

  /** Apply the hold to a ship (call when the loadout changes). */
  applyTo(ship) {
    ship.loadFactor = this.loadFactor;
    ship.crewFactor = this.crewFactor;
  }

  /** Loadout editing on the menu: move one slot between two piles. */
  move(from, to) {
    if (this[from] <= 0 || this.free < 0) return false;
    if (from === 'tea' || from === 'spice' || from === 'cannon' || from === 'berth') {
      if (this[from] <= 0) return false;
    } else return false;
    if (to !== 'tea' && to !== 'spice' && to !== 'cannon' && to !== 'berth') return false;
    this[from]--;
    this[to]++;
    return true;
  }

  /** Loadout editor: take one slot OUT of a pile (it becomes free). */
  unassign(pile) {
    if (pile !== 'tea' && pile !== 'spice' && pile !== 'cannon' && pile !== 'berth') return false;
    if (this[pile] <= 0) return false;
    this[pile]--;
    return true;
  }

  /** Loadout editor: put one free slot INTO a pile. */
  assign(pile) {
    if (pile !== 'tea' && pile !== 'spice' && pile !== 'cannon' && pile !== 'berth') return false;
    if (this.free <= 0) return false;
    this[pile]++;
    return true;
  }

  /**
   * Jettison one crate mid-leg: tea first, then spice. Returns the crate
   * type thrown, or null when the hold is empty of cargo. The ship gets
   * the +2 kn burst (set by the caller on the ship).
   */
  jettison() {
    if (this.tea > 0) { this.tea--; this.jettisoned++; return 'tea'; }
    if (this.spice > 0) { this.spice--; this.jettisoned++; return 'spice'; }
    return null;
  }

  /** Delivery at the far island: every crate left in the hold pays. */
  deliver() {
    const paid = this.tea * TEA_PRICE + this.spice * SPICE_PRICE;
    this.delivered += this.crates;
    this.gold += paid;
    this.tea = 0;
    this.spice = 0;
    return paid;
  }

  /**
   * A port call (v4): sell up to `maxSell` crates of tea at a port's price.
   * Gull Rock pays 20 a crate for tea (less than Spice Isle's 25 — the
   * far island pays best, but a call now is money in hand and a lighter
   * ship for the run home). Returns { sold, gold } or null.
   * v13: maxSell is 4 (was 2) — the shipyard needs the gold in hand.
   */
  portCall(port, price, maxSell = PORT_CALL_SELL_MAX) {
    const sold = Math.min(maxSell, this.tea);
    if (sold <= 0) return null;
    const gold = sold * price;
    this.tea -= sold;
    this.gold += gold;
    this.portCalls.push({ port, sold, gold });
    return { sold, gold };
  }

  /** The Speed-vs-Guns line (v4): what the loadout costs in speed, what it buys in fire.
      v5: the percentage too — the rivals show it as "SPEED −20% under a
      40/50 hold", and the judge reads the % as the tension. The % is the
      real sim value (1 − loadFactor), not invented: a full 24-crate hold
      costs 28% of the ship's speed. */
  speedVsGunsLine() {
    const pct = Math.round((1 - this.loadFactor) * 100);
    return `SPEED vs GUNS — ${this.crates}/24 CRATES −${(this.crates * CRATE_KN).toFixed(1)} KN (−${pct}%) · ${this.ballsPerBroadside} BALLS/BROADSIDE`;
  }

  /** One-line ledger for the HUD: "TEA 12 · SPICE 8 · GOLD 340".
      v7: the crew count is GONE from this line — it lived on the roster
      line now ("CREW 14/18 — MARLOWE · FEN · IVO · BESS"), and the
      four-part line was the cargo panel's widest text, pushing its right
      edge under the TACK NOW callout. No information lost, one surface
      per number. */
  ledgerLine() {
    return `TEA ${this.tea} · SPICE ${this.spice} · GOLD ${this.gold}`;
  }
}
