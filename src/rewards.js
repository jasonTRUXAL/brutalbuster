// The prize corner's prizes: what each machine gives, picking one, and your collection.
// Pure (no three.js, no DOM): prize-models.js turns a prize into something you can see, and
// the store's Worker runs it too (economy.js).
//
// A prize is { id, name, type: 'sticker' | 'pin' | 'figurine', file?, filler? }. Prizes come
// in sets: each set is in one or more machines (for a while, or always), and those machines
// give its regular pieces. Turning in a whole set (one of each piece) swaps it for one of the
// set's premium prizes, and the Moose Droppings jackpot pays one outright: those are the
// only ways to get a premium one. Your own prizes and sets come from custom.json (docs/custom.md);
// a machine with no set of yours in it gives the store's built-in one (drawn in code).
// Every play costs tokens (PRICES), and every play wins.

export const PRICES = { gacha: 10, droppings: 15 };

/** The machines, and the kind of prize each gives (gacha 1–4 left to right, as in prizes.js). */
export const MACHINES = {
  'gacha-1': 'sticker',
  'gacha-2': 'pin',
  'gacha-3': 'figurine',
  'gacha-4': 'figurine',
  droppings: 'figurine',
};

const MASCOTS = ['tape', 'burger', 'controller', 'tv'];
const MASCOT_NAMES = { tape: 'Tape Pal', burger: 'Burger Pal', controller: 'Game Pal', tv: 'TV Pal', moose: 'Golden Moose' };
const TYPES = ['sticker', 'pin', 'figurine'];

/** The built-in prizes (their art is drawn in code: `filler` names what to draw). */
export const FILLER_PRIZES = TYPES.flatMap((type) => [
  ...MASCOTS.map((m) => ({ id: `filler-${type}-${m}`, name: `${MASCOT_NAMES[m]} ${type}`, type, filler: m })),
  { id: `filler-${type}-moose`, name: `Golden Moose ${type}`, type, filler: 'moose' },
]);

/** The built-in sets: the four Pals of each kind, turned in for the Golden Moose. */
export const FILLER_SETS = TYPES.map((type) => ({
  id: `pals-${type}`,
  name: `Store Pals ${type}s`,
  machines: Object.keys(MACHINES).filter((m) => MACHINES[m] === type),
  pieces: MASCOTS.map((m) => `filler-${type}-${m}`),
  premiums: [`filler-${type}-moose`],
  from: null,
  until: null,
  builtIn: true,
}));

const slug = (v) => String(v ?? '').trim().slice(0, 64);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Your prizes from custom.json, tidied: the ones without an id, a type or a file are left out. */
export function customPrizes(list = []) {
  const seen = new Set(FILLER_PRIZES.map((p) => p.id));
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    const id = slug(p?.id);
    const type = String(p?.type || '').toLowerCase();
    if (!id || seen.has(id) || !TYPES.includes(type) || !p.file) continue;
    seen.add(id);
    out.push({ id, name: String(p.name || id).slice(0, 60), type, file: String(p.file) });
  }
  return out;
}

/**
 * Your sets from custom.json, tidied (`prizes`: every prize there is, by id). A set needs a
 * machine, and pieces that machine gives (stickers for the sticker machine…); premiums can
 * be anything. `from` / `until` ('YYYY-MM-DD', UTC, both days included) say when it's in
 * the machine; left out, always. One that doesn't add up is left out, with the reason in
 * `problems` (admin mode shows them).
 */
export function customSets(list = [], prizes = new Map(), problems = []) {
  const seen = new Set(FILLER_SETS.map((s) => s.id));
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const id = slug(raw?.id);
    const name = String(raw?.name || id).slice(0, 60);
    const bad = (why) => problems.push(`${name || 'A set'}: ${why}`);
    if (!id || seen.has(id)) {
      bad(id ? 'that id is taken' : 'it needs an id');
      continue;
    }
    const machines = [...new Set([raw.machines, raw.machine].flat().filter((m) => m in MACHINES))];
    if (!machines.length) {
      bad('it needs a machine (gacha-1 … gacha-4, droppings)');
      continue;
    }
    if (new Set(machines.map((m) => MACHINES[m])).size > 1) {
      bad('its machines give different kinds of prize');
      continue;
    }
    const type = MACHINES[machines[0]];
    const pieces = [...new Set((Array.isArray(raw.pieces) ? raw.pieces : []).map(slug))];
    const premiums = [...new Set((Array.isArray(raw.premiums) ? raw.premiums : []).map(slug))];
    const missing = [...pieces, ...premiums].filter((p) => !prizes.has(p));
    if (missing.length) {
      bad(`no prize called ${missing.join(', ')}`);
      continue;
    }
    if (!pieces.length || pieces.some((p) => prizes.get(p).type !== type)) {
      bad(`its pieces must be ${type}s (what ${machines.join(', ')} give${machines.length > 1 ? '' : 's'})`);
      continue;
    }
    if (!premiums.length) {
      bad('it needs at least one premium prize, to turn it in for');
      continue;
    }
    const from = DATE.test(raw.from) ? raw.from : null;
    const until = DATE.test(raw.until) ? raw.until : null;
    seen.add(id);
    out.push({ id, name, machines, pieces, premiums, from, until, builtIn: false });
  }
  return out;
}

/**
 * Everything the prize corner holds, from custom.json (`{ prizes, sets }`): every prize
 * by id, and every set (yours, then the built-in ones). `problems`: what was left out, and why.
 */
export function prizeContent(custom = {}) {
  const prizes = new Map([...FILLER_PRIZES, ...customPrizes(custom?.prizes)].map((p) => [p.id, p]));
  const problems = [];
  const sets = [...customSets(custom?.sets, prizes, problems), ...FILLER_SETS];
  return { prizes, sets, problems };
}

/** True if `set` is in its machines on `date` ('YYYY-MM-DD'). */
export const setIsOn = (set, date) => (!set.from || set.from <= date) && (!set.until || date <= set.until);

/** The sets a machine has on `date`: yours that are in it then, or else its built-in one. */
export function machineSets(content, machine, date) {
  const fits = content.sets.filter((s) => s.machines.includes(machine));
  const mine = fits.filter((s) => !s.builtIn && setIsOn(s, date));
  return mine.length ? mine : fits.filter((s) => s.builtIn);
}

/**
 * Every machine's prizes on `date`: { [machine]: { regular: [...], premium: [...], sets } }:
 * the pieces of the sets it has then, and their premiums (the Moose Droppings jackpot).
 */
export function prizePools(content, date) {
  const pools = {};
  for (const machine of Object.keys(MACHINES)) {
    const sets = machineSets(content, machine, date);
    const get = (ids) => [...new Set(ids)].map((id) => content.prizes.get(id)).filter(Boolean);
    pools[machine] = { regular: get(sets.flatMap((s) => s.pieces)), premium: get(sets.flatMap((s) => s.premiums)), sets: sets.map((s) => s.id) };
  }
  return pools;
}

const pickFrom = (list, rand) => list[Math.floor(rand() * list.length) % list.length];

/** A capsule machine's prize: one of the pieces of its sets (premiums only come from turning a set in). */
export function pickPrize(pool, rand = Math.random) {
  return pickFrom(pool.regular, rand);
}

/**
 * What each of a Moose Droppings board's slots pays (the figurines standing in front of
 * them): a regular piece per slot, spread round evenly and the same all day (`day`), and a
 * premium one for the jackpot slot.
 */
export function slotPrizes(pool, slots, day) {
  const n = pool.regular.length;
  const premium = pool.premium.length ? pool.premium : pool.regular;
  let k = 0;
  return slots.map((s) => (s.jackpot ? premium[day % premium.length] : pool.regular[(day + k++) % n]));
}

/** True if `id` is some set's premium prize (shown with a star). */
export const isPremium = (content, id) => content.sets.some((s) => s.premiums.includes(id));

/** How far you are with a set: { have, of, complete, counts: { piece: count } }. */
export function setProgress(set, collection) {
  const counts = Object.fromEntries(set.pieces.map((p) => [p, collection.count(p)]));
  const have = set.pieces.filter((p) => counts[p] > 0).length;
  return { have, of: set.pieces.length, complete: have === set.pieces.length, counts };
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

  /** Take one away (turning a set in). False if there wasn't one. */
  remove(id) {
    const it = this.items[id];
    if (!it?.count) return false;
    if (--it.count <= 0) delete this.items[id];
    this._save();
    return true;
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
