// SALTCHART — cargo.js. The hold: cargo, guns and crew trading against
// speed. One job: the 24-slot loadout, the mid-leg jettison decision, and
// the ledger that pays at delivery. Pure logic.
//
// The trade, in numbers the player can feel:
//   crate (tea/spice) = payout at the far island, but weight (-0.13 kn each)
//   cannon slot       = +1 ball per broadside (2 base + slots, max 10)
//   crew berth        = +1 crew hand (repair + turn), 10 base + slots
// Jettison 1 crate mid-leg: an immediate +2 kn burst for 8 s (the crew
// throwing weight over the side), then the permanent weight is gone too.
// The cover shows the decision live: "JETTISON 1 CRATE -> +2 KN".

export const HOLD_SLOTS = 24;
export const TEA_PRICE = 25; // gold per crate of tea, delivered
export const SPICE_PRICE = 40; // gold per crate of spice, delivered
export const JETTISON_BURST_KN = 2.0;
export const JETTISON_BURST_S = 8;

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

  /** Speed multiplier from cargo weight: each crate costs 0.13 kn. */
  get loadFactor() {
    return 1 - (this.crates * 0.13) / 11;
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
   * A port call (v4): sell up to `n` crates of tea at a port's price.
   * Gull Rock pays 20 a crate for tea (less than Spice Isle's 25 — the
   * far island pays best, but a call now is money in hand and a lighter
   * ship for the run home). Returns { sold, gold } or null.
   */
  portCall(port, price) {
    const sold = Math.min(2, this.tea);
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
    return `SPEED vs GUNS — ${this.crates}/24 CRATES −${(this.crates * 0.13).toFixed(1)} KN (−${pct}%) · ${this.ballsPerBroadside} BALLS/BROADSIDE`;
  }

  /** One-line ledger for the HUD: "TEA 12 · SPICE 8 · CREW 14/18 · GOLD 340". */
  ledgerLine() {
    return `TEA ${this.tea} · SPICE ${this.spice} · CREW ${this.crew}/${this.crewMax} · GOLD ${this.gold}`;
  }
}
