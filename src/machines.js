// Who's shown playing at the prize corner's machines, on your screen (EXPLORATORY: see
// docs/presence.md). Pure, so it's unit-tested.
//
// However many are playing (300 on four capsule machines, say: every one of them really at a
// machine, since each plays their own copy of the game), at most one is shown at each, and:
//
// - One's always free for you: at most `cap` are shown busy (for the capsule machines, all but
//   one).
// - Elbow room (`apart`): nobody's shown at the machine next to someone else's (people are
//   wider than the capsule machines are apart), so four machines show two players at most.
// - A turn ends and the corner thins: nobody new is shown anywhere for a while (15 to 45 s,
//   seeded; only a few seconds if that left fewer than `floor` shown, so it never looks deserted
//   while plenty are playing), then the next player appears, the one who started playing most recently (so the
//   person you see crouch down really has just walked up), and the next a few seconds after.
//   So the corner turns over: people get up and go, machines stand empty, newcomers arrive.
// - Head for a machine someone's shown at and they shuffle over to a free one (the nearest),
//   still playing. With nowhere free (Moose Droppings, the only one of its kind), they're
//   just not shown there till you're done, as with everyone else who's waiting.
//
// Nobody's made up: everyone shown is someone really playing.
import { hash, rng } from './util.js';

export class MachineRoom {
  /** `count` machines, at most `cap` shown busy at once. */
  constructor(count, { cap = count - 1, apart = false, gap = [15, 45] } = {}) {
    if (apart) cap = Math.min(cap, Math.ceil(count / 2));
    const floor = Math.max(1, cap - 1);
    Object.assign(this, { count, cap, apart, floor, gap });
    this.shown = new Array(count).fill(null); // machine → id
    this.next = 0; // when the next player can be shown, anywhere
    this.mine = -1;
  }

  /** How long machine `m` stands empty after `id` gets up (seeded, so every screen agrees). */
  gapFor(m, id) {
    const [lo, hi] = this.gap;
    return lo + ((hash(`gap:${m}:${id}`) % 1000) / 1000) * (hi - lo);
  }

  /**
   * `players`: [{ id, at, since }], everyone playing these machines now (`at`: the one they
   * chose, `since`: when they started). `T`: the time. `mine`: the machine you're at or heading
   * for, or -1. Returns what happened: [{ type: 'leave' | 'arrive' | 'move' | 'hide', id,
   * machine, from }].
   */
  update(players, T, mine = -1) {
    const events = [];
    const here = new Set(players.map((p) => p.id));
    // turns that have ended: the corner thins out a while
    this.shown.forEach((id, m) => {
      if (id !== null && !here.has(id)) {
        this.shown[m] = null;
        const busy = this.shown.filter((x) => x !== null).length;
        const soon = T + 3 + (hash(`soon:${id}`) % 1000) / 200;
        this.next = busy < this.floor ? (this.next > T ? Math.min(this.next, soon) : soon) : Math.max(this.next, T + this.gapFor(m, id));
        events.push({ type: 'leave', id, machine: m });
      }
    });
    // the one you've left: a pause before anyone takes it
    if (this.mine >= 0 && this.mine !== mine) this.next = Math.max(this.next, T + this.gapFor(this.mine, 'you'));
    this.mine = mine;
    // the one you're heading for: whoever's there shuffles over to the nearest free one
    if (mine >= 0 && this.shown[mine] !== null) {
      const id = this.shown[mine];
      this.shown[mine] = null;
      let to = -1;
      for (let m = 0; m < this.count; m++) {
        if (m !== mine && this.open(m) && (to < 0 || Math.abs(m - mine) < Math.abs(to - mine))) to = m;
      }
      if (to >= 0) {
        this.shown[to] = id;
        events.push({ type: 'move', id, machine: to, from: mine });
      } else events.push({ type: 'hide', id, machine: mine });
    }
    // the newest player who isn't shown appears (one at a time; at the start, all at once: you
    // walk in on the corner as it is), up to the cap: at the machine they chose if it's free
    // (and not yours), or else at one picked by their own shuffle
    const first = this.started === undefined;
    this.started = true;
    let busy = this.shown.filter((id) => id !== null).length;
    if (busy < this.cap && (first || T >= this.next)) {
      const shown = new Set(this.shown);
      const waiting = players.filter((p) => !shown.has(p.id)).sort((a, b) => b.since - a.since || String(a.id).localeCompare(String(b.id)));
      const free = (m) => m >= 0 && m < this.count && m !== mine && this.open(m);
      for (const p of waiting) {
        if (busy >= this.cap) break;
        const m = free(p.at) ? p.at : shuffle(this.count, p.id).find(free);
        if (m === undefined) break;
        this.shown[m] = p.id;
        busy++;
        events.push({ type: 'arrive', id: p.id, machine: m });
        if (!first) {
          // (the next, 3 to 8 s after, if the corner's thin; else after a pause)
          this.next = T + (busy < this.floor ? 3 + (hash(`after:${p.id}`) % 1000) / 200 : this.gapFor(m, p.id));
          break;
        }
      }
    }
    return events;
  }

  /** Whether machine `m` is free for someone to be shown at (and, with `apart`, its neighbours too). */
  open(m) {
    if (this.shown[m] !== null) return false;
    return !this.apart || ((m === 0 || this.shown[m - 1] === null) && (m === this.count - 1 || this.shown[m + 1] === null));
  }

  /** The machine `id` is shown at, or -1. */
  at(id) {
    return this.shown.indexOf(id);
  }
}

/** The machines 0..count-1 in an order of the player's own (seeded by their id). */
function shuffle(count, id) {
  const r = rng(hash(`machine:${id}`));
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
