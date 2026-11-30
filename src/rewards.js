// The prize corner's prizes: what each machine gives, picking one, and your collection.
// Pure (no three.js, no DOM): prize-models.js turns a prize into something you can see.
//
// A prize is { id, name, type: 'sticker' | 'pin' | 'figurine', file?, machines?, rare? }.
// Your own come from custom.json's "prizes" (a PNG for a sticker or pin, a GLB model for
// a figurine: docs/custom.md); until a machine has some of its own, it gives the store's
// built-in fillers (drawn in code). Every play costs tokens (PRICES), and every play wins.

export const PRICES = { gacha: 10, droppings: 15 };

/** The machines, and the kind of prize each gives (gacha 1–4 left to right, as in prizes.js). */
export const MACHINES = {
  'gacha-1': 'sticker',
  'gacha-2': 'pin',
  'gacha-3': 'figurine',
  'gacha-4': 'figurine',
  droppings: 'figurine',
};
const RARE_CHANCE = 0.08; // a capsule machine's chance of a rare one (Moose Droppings: its jackpot slot)

const MASCOTS = ['tape', 'burger', 'controller', 'tv'];
const MASCOT_NAMES = { tape: 'Tape Pal', burger: 'Burger Pal', controller: 'Game Pal', tv: 'TV Pal', moose: 'Golden Moose' };

/** The built-in prizes (their art is drawn in code: `filler` names what to draw). */
export const FILLER_PRIZES = [
  ...MASCOTS.map((m) => ({ id: `filler-sticker-${m}`, name: `${MASCOT_NAMES[m]} sticker`, type: 'sticker', filler: m })),
  { id: 'filler-sticker-moose', name: 'Golden Moose sticker', type: 'sticker', filler: 'moose', rare: true },
  ...MASCOTS.map((m) => ({ id: `filler-pin-${m}`, name: `${MASCOT_NAMES[m]} pin`, type: 'pin', filler: m })),
  { id: 'filler-pin-moose', name: 'Golden Moose pin', type: 'pin', filler: 'moose', rare: true },
  ...MASCOTS.map((m) => ({ id: `filler-figurine-${m}`, name: `${MASCOT_NAMES[m]} figurine`, type: 'figurine', filler: m })),
  { id: 'filler-figurine-moose', name: 'Golden Moose figurine', type: 'figurine', filler: 'moose', rare: true },
];

const TYPES = new Set(['sticker', 'pin', 'figurine']);

/** Your prizes from custom.json, tidied: the ones without an id, a type or a file are left out. */
export function customPrizes(list = []) {
  const seen = new Set();
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    const id = String(p?.id || '').trim();
    const type = String(p?.type || '').toLowerCase();
    if (!id || seen.has(id) || !TYPES.has(type) || !p.file) continue;
    seen.add(id);
    const machines = Array.isArray(p.machines) ? p.machines.filter((m) => m in MACHINES) : null;
    out.push({ id, name: String(p.name || id).slice(0, 60), type, file: String(p.file), machines: machines?.length ? machines : null, rare: Boolean(p.rare) });
  }
  return out;
}

/**
 * Every machine's prizes: { [machine]: { regular: [...], rare: [...] } }. A machine gets
 * the prizes of its kind that name it (or name no machine at all); if you've given it
 * none, it gets the built-in ones of its kind.
 */
export function prizePools(custom = []) {
  const mine = customPrizes(custom);
  const pools = {};
  for (const [machine, type] of Object.entries(MACHINES)) {
    const fits = (p) => p.type === type && (!p.machines || p.machines.includes(machine));
    const own = mine.filter(fits);
    const list = own.length ? own : FILLER_PRIZES.filter(fits);
    pools[machine] = { regular: list.filter((p) => !p.rare), rare: list.filter((p) => p.rare) };
    // (all rare, or none: then everything's in both)
    if (!pools[machine].regular.length) pools[machine].regular = pools[machine].rare;
    if (!pools[machine].rare.length) pools[machine].rare = pools[machine].regular;
  }
  return pools;
}

const pickFrom = (list, rand) => list[Math.floor(rand() * list.length) % list.length];

/** A capsule machine's prize: usually a regular one, now and then (RARE_CHANCE) a rare one. */
export function pickPrize(pool, rand = Math.random) {
  return pickFrom(rand() < RARE_CHANCE ? pool.rare : pool.regular, rand);
}

/**
 * What each of a Moose Droppings board's slots pays (the figurines standing in front of
 * them): a regular prize per slot, spread round evenly and the same all day (`day`),
 * and a rare one for the jackpot slot.
 */
export function slotPrizes(pool, slots, day) {
  const n = pool.regular.length;
  let k = 0;
  return slots.map((s) => (s.jackpot ? pool.rare[day % pool.rare.length] : pool.regular[(day + k++) % n]));
}

// ------------------------------------------------------------------ your collection

const KEY = 'bb.prizes';

/** The prizes you've won, kept in this browser (like the membership card). */
export class Collection {
  constructor(storage = null) {
    this.storage = storage;
    this.items = {}; // id -> { count, first, name, type }
    try {
      this.items = JSON.parse(storage?.getItem(KEY) || '{}').items || {};
    } catch {
      this.items = {};
    }
  }

  add(prize, now = Date.now()) {
    const it = (this.items[prize.id] ??= { count: 0, first: new Date(now).toISOString() });
    it.count++;
    it.name = prize.name;
    it.type = prize.type;
    this._save();
    return it.count;
  }

  /** Forget every prize (admin mode's Testing tab). */
  clear() {
    this.items = {};
    this._save();
  }

  _save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ items: this.items }));
    } catch {
      // (storage full or blocked: it lasts this visit)
    }
  }

  count(id) {
    return this.items[id]?.count || 0;
  }

  /** What you've got, newest kind first: [{ id, name, type, count, first }]. */
  list() {
    return Object.entries(this.items)
      .map(([id, it]) => ({ id, ...it }))
      .sort((a, b) => String(b.first).localeCompare(String(a.first)));
  }
}
