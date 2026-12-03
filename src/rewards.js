// The prize corner's prizes: what each machine gives, picking one, and your collection.
// Pure (no three.js, no DOM): prize-models.js turns a prize into something you can see, and
// the store's Worker runs it too (economy.js).
//
// Prizes come in sets. A set has a type (sticker, pin or figurine) and items of that type,
// some of them premium; it may have its own capsule-machine label and Moose Droppings
// backdrop. Each month (Pacific time) every machine holds one set of its type, chosen the
// way admin mode's Games tab says: at random, in a rotation, or a set fixed for some dates
// (machineSet()). A machine gives its set's regular items; one of each can be turned in for
// one of its premium items, and the Moose Droppings jackpot pays a premium outright: the
// only ways to a premium. A machine with no set of yours gives the store's built-in one.
// Every play costs tokens (PRICES), and every play wins.
//
// What the store holds comes from the live list (worker/content.js assembles it from its
// tables; custom.json where there's no server): { sets: [{ id, name, type, label?,
// backsplash?, items: [{ id, name, file, premium?, retired?, turn? }] }], machines: { [machine]:
// { mode, sets, set, from, until, backsplash } } }. A retired item is out of its set and
// the machines, but whoever has one keeps it. A figurine's `turn` (degrees) faces its model
// forwards (prize-models.js turns it).
import { turnOf } from './custom-check.js';

export const PRICES = { gacha: 10, droppings: 15 };

/** The machines, and the kind of prize each gives (gacha 1–4 left to right, as in prizes.js). */
export const MACHINES = {
  'gacha-1': 'sticker',
  'gacha-2': 'pin',
  'gacha-3': 'figurine',
  'gacha-4': 'figurine',
  droppings: 'figurine',
};
export const TYPES = ['sticker', 'pin', 'figurine'];
/** The store's own clock: the month's sets and the day's board change at midnight here. */
export const STORE_ZONE = 'America/Los_Angeles';

const MASCOTS = ['tape', 'burger', 'controller', 'tv'];
const MASCOT_NAMES = { tape: 'Tape Pal', burger: 'Burger Pal', controller: 'Game Pal', tv: 'TV Pal', moose: 'Golden Moose' };

/** The built-in prizes (their art is drawn in code: `filler` names what to draw). */
export const FILLER_PRIZES = TYPES.flatMap((type) => [
  ...MASCOTS.map((m) => ({ id: `filler-${type}-${m}`, name: `${MASCOT_NAMES[m]} ${type}`, type, filler: m, set: `pals-${type}` })),
  { id: `filler-${type}-moose`, name: `Golden Moose ${type}`, type, filler: 'moose', premium: true, set: `pals-${type}` },
]);

/** The built-in sets: the four Pals of each kind, turned in for the Golden Moose. */
export const FILLER_SETS = TYPES.map((type) => ({
  id: `pals-${type}`,
  name: `Store Pals ${type}s`,
  type,
  machines: Object.keys(MACHINES).filter((m) => MACHINES[m] === type),
  pieces: MASCOTS.map((m) => `filler-${type}-${m}`),
  premiums: [`filler-${type}-moose`],
  label: '',
  backsplash: '',
  builtIn: true,
}));

const slug = (v) => String(v ?? '').trim().slice(0, 64);
const text = (v, max) => String(v ?? '').slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MODES = ['random', 'rotate', 'fixed'];

/**
 * Everything the prize corner holds, from the live list: every prize by id (retired ones
 * too: they're still in collections), every set (yours, then the built-in ones), how each
 * machine chooses, and `problems`: what was left out, and why.
 */
export function prizeContent(custom = {}) {
  const prizes = new Map(FILLER_PRIZES.map((p) => [p.id, p]));
  const problems = [];
  const sets = [];
  const seen = new Set(FILLER_SETS.map((x) => x.id));
  for (const raw of Array.isArray(custom?.sets) ? custom.sets : []) {
    const id = slug(raw?.id);
    const type = String(raw?.type || '').toLowerCase();
    if (!id || seen.has(id) || !TYPES.includes(type)) {
      problems.push(`${raw?.name || 'A set'}: ${!id ? 'it needs an id' : seen.has(id) ? 'that id is taken' : 'it needs a type'}`);
      continue;
    }
    seen.add(id);
    const set = { id, name: text(raw.name || id, 60), type, label: text(raw.label, 300), backsplash: text(raw.backsplash, 300), machines: Object.keys(MACHINES).filter((m) => MACHINES[m] === type), pieces: [], premiums: [], builtIn: false };
    for (const it of Array.isArray(raw.items) ? raw.items : []) {
      const iid = slug(it?.id);
      if (!iid || prizes.has(iid) || !it.file) {
        problems.push(`${set.name}: an item ${iid ? `(${iid}) ${prizes.has(iid) ? 'has an id that’s taken' : 'has no file'}` : 'has no id'}`);
        continue;
      }
      const prize = { id: iid, name: text(it.name || iid, 60), type, file: text(it.file, 300), premium: Boolean(it.premium), retired: Boolean(it.retired), set: id };
      if (type === 'figurine' && turnOf(it.turn)) prize.turn = turnOf(it.turn);
      prizes.set(iid, prize);
      if (!prize.retired) (prize.premium ? set.premiums : set.pieces).push(iid);
    }
    sets.push(set);
  }
  sets.push(...FILLER_SETS);
  const machines = {};
  for (const m of Object.keys(MACHINES)) {
    const c = custom?.machines?.[m] || {};
    machines[m] = {
      mode: MODES.includes(c.mode) ? c.mode : 'random',
      sets: (Array.isArray(c.sets) ? c.sets : []).map(slug),
      set: slug(c.set),
      from: DATE.test(c.from) ? c.from : '',
      until: DATE.test(c.until) ? c.until : '',
      backsplash: Boolean(c.backsplash),
    };
  }
  const backdrops = (Array.isArray(custom?.backdrops) ? custom.backdrops : []).filter((b) => b?.file).map((b) => ({ id: slug(b.id), file: text(b.file, 300), frequency: b.frequency in FREQUENCY_WEIGHTS ? b.frequency : 'normal' }));
  return { prizes, sets, machines, backdrops, problems };
}

/** How much more often one backdrop comes up than another (admin mode's More often … Rare). */
export const FREQUENCY_WEIGHTS = { more: 4, normal: 2, less: 1, rare: 0.35 };

/**
 * The Moose Droppings backdrop on `day`, first of: its set's own (if the machine's set to
 * use it), the day's board's own, one of your backdrops (picked by `day`, the more often
 * ones more often), or '' (the store's painted one).
 */
export function backdropFor(content, board, day, pools) {
  if (content.machines.droppings?.backsplash) {
    const set = content.sets.find((s) => s.id === pools?.droppings?.set);
    if (set?.backsplash) return set.backsplash;
  }
  if (board?.image) return board.image;
  const list = content.backdrops || [];
  if (!list.length) return '';
  const total = list.reduce((n, b) => n + FREQUENCY_WEIGHTS[b.frequency], 0);
  let at = (seedOf(`backdrop-${day}`) / 4294967296) * total;
  for (const b of list) if ((at -= FREQUENCY_WEIGHTS[b.frequency]) < 0) return b.file;
  return list.at(-1).file;
}

/** A set that can be in a machine: one of yours, its type, with something to give. */
const usable = (content, machine) => content.sets.filter((s) => !s.builtIn && s.type === MACHINES[machine] && s.pieces.length);

/** Months since Jan 2000, from 'YYYY-MM-DD' (or 'YYYY-MM'). */
const monthIndex = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 - 2000 * 12;
const monthOf = (index) => `${2000 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;

/** A seeded shuffle (the same for everyone, all month). */
function shuffled(list, seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const seedOf = (str) => [...str].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5);

/** What a machine's set is by its own setting on `date`, or null (then: random). */
function chosen(content, machine, date) {
  const c = content.machines[machine];
  const ok = new Set(usable(content, machine).map((s) => s.id));
  if (c.mode === 'fixed' && ok.has(c.set) && (!c.from || c.from <= date) && (!c.until || date <= c.until)) return c.set;
  if (c.mode === 'rotate') {
    const list = c.sets.filter((id) => ok.has(id));
    if (list.length) return list[monthIndex(date) % list.length];
  }
  return null;
}

/** The random sets for a type's machines in a month (raw: without last month's to dodge). */
function randomPicks(content, type, month, dodge = null) {
  const machines = Object.keys(MACHINES).filter((m) => MACHINES[m] === type);
  const date = monthOf(month);
  const taken = new Set(machines.map((m) => chosen(content, m, date)).filter(Boolean));
  const random = machines.filter((m) => !chosen(content, m, date));
  let pool = content.sets.filter((s) => !s.builtIn && s.type === type && s.pieces.length).map((s) => s.id);
  // (not the sets other machines are showing, if there are enough without them)
  const free = pool.filter((id) => !taken.has(id));
  if (free.length) pool = free;
  if (!pool.length) return {};
  const order = shuffled(pool.sort(), seedOf(`${type}-${month}`));
  // the order turned round so no machine has last month's set again, if that's possible
  let best = 0;
  for (let s = 0; s < order.length && dodge; s++) {
    if (random.every((m, i) => order[(i + s) % order.length] !== dodge[m] || order.length === 1)) {
      best = s;
      break;
    }
  }
  return Object.fromEntries(random.map((m, i) => [m, order[(i + best) % order.length]]));
}

/**
 * The set in `machine` on `date` ('YYYY-MM-DD', Pacific): its own setting (a fixed set for
 * those dates, or this month's in its rotation), else one picked at random for the month,
 * not last month's and not one another machine of its kind has, if it can help it; else
 * the built-in set of its type.
 */
export function machineSet(content, machine, date) {
  const own = chosen(content, machine, date);
  if (own) return own;
  const type = MACHINES[machine];
  // (each month dodges the one before as it actually was: worked forward from Jan 2026)
  let picks = null;
  for (let m = monthIndex('2026-01'); m <= monthIndex(date); m++) picks = randomPicks(content, type, m, picks);
  return picks?.[machine] || `pals-${type}`;
}

/**
 * Every machine's prizes on `date` (Pacific): { [machine]: { set, sets: [set], regular,
 * premium } }: its set's regular items, and its premium ones (the Moose Droppings jackpot).
 */
export function prizePools(content, date) {
  const byId = new Map(content.sets.map((s) => [s.id, s]));
  const pools = {};
  for (const machine of Object.keys(MACHINES)) {
    const set = byId.get(machineSet(content, machine, date));
    const get = (ids) => ids.map((id) => content.prizes.get(id)).filter(Boolean);
    pools[machine] = { set: set.id, sets: [set.id], regular: get(set.pieces), premium: get(set.premiums) };
  }
  return pools;
}

const pickFrom = (list, rand) => list[Math.floor(rand() * list.length) % list.length];

/** A capsule machine's prize: one of its set's regular items (premiums only come from turning a set in). */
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

/** True if `id` is a premium prize. */
export const isPremium = (content, id) => Boolean(content.prizes.get(id)?.premium);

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
