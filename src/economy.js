// Every token and prize goes through here: the rules in one place, run by the browser for a
// guest (their progress is theirs alone, and gone once the browser closes) and by the
// store's Worker for a member (worker/economy.js), so a member's tokens and prizes are only
// ever what the server worked out. The game sends actions ("visited", "watched 30 s",
// "played the pins machine") and gets back what they earned or won.
//
// Pure: the caller hands in the card (membership.js), the collection (rewards.js), the
// clock, the dice and the prize pools. That's what lets the Worker run it, and the unit
// tests drive it.
import { dayKey, dueFor } from './membership.js';
import { PRICES, MACHINES, pickPrize, slotPrizes, setProgress } from './rewards.js';
import { dayNumber, simulateDrop } from './droppings-physics.js';

/** What a visitor's game may ask for. */
export const ACTIONS = ['visit', 'watch', 'rent', 'finish', 'checkout', 'returned', 'forgetRental', 'play', 'turnIn'];
/** What admin mode's Testing tab may (admins only, on the server). */
export const ADMIN_OPS = ['tokens', 'zero', 'prizes', 'allPrizes', 'clearPrizes', 'due', 'nextDay', 'missDay', 'streakDay', 'resetToday', 'resetCard'];
export const MAX_WATCH = 120; // seconds of watching (the lounge or the drive-in) one action may claim (the game sends every 20 s or so)

const DAY = 86400000;
const text = (v, max) => String(v ?? '').slice(0, max);
/** A tape, as an action names it: only what the card keeps. */
const tape = (v) => (v && typeof v === 'object' && v.id ? { id: text(v.id, 64), title: text(v.title, 200), area: v.area ? text(v.area, 32) : null } : null);
const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Apply one action to a card and collection. `ctx`:
 *   now       the time (ms)
 *   rand      () => 0..1, for picking prizes
 *   seed      () => a uint32, for a Moose Droppings drop
 *   pools     (day) => rewards.js prizePools() for that UTC day number
 *   sets      every set there is (rewards.js prizeContent().sets), to turn in
 *   prizes    every prize there is, by id (a Map)
 *   board     (day) => that day's Moose Droppings board
 *   world     (day) => its physics world, kept to drop in again (optional: saves the Worker building it each time)
 *   admin     true if this visitor may run ADMIN_OPS
 * Returns `{ events, ...result }` (events: the tokens earned or spent, for the toasts), or
 * `{ error, events: [] }`.
 */
export function act(member, collection, action, ctx) {
  const events = [];
  const was = member.onEarn;
  member.onEarn = (e) => events.push(e);
  try {
    return { ...run(member, collection, action || {}, ctx), events };
  } finally {
    member.onEarn = was;
  }
}

function run(member, collection, a, ctx) {
  const { now } = ctx;
  switch (a.type) {
    case 'visit':
      member.visit(now);
      return {};
    case 'watch': {
      const sec = Number(a.seconds);
      if (!(sec > 0)) return {};
      member.watch(Math.min(sec, MAX_WATCH), now, a.where === 'drivein' ? 'drivein' : 'lounge');
      member.save(); // (watch() saves only now and then)
      return {};
    }
    case 'rent': {
      const v = tape(a.video);
      if (!v) return { error: 'No tape' };
      member.rent(v, now);
      return {};
    }
    case 'finish': {
      const v = tape(a.video);
      if (!v) return { error: 'No tape' };
      member.finish(v, now);
      return {};
    }
    case 'checkout': {
      const v = tape(a.video);
      if (!v) return { error: 'No tape' };
      if (member.rental) return { error: 'One rental at a time' };
      return { rental: { ...member.checkout(v, Number.isInteger(a.slot) ? a.slot : -1, now) } };
    }
    case 'returned': {
      const v = tape(a.video);
      if (!v) return { error: 'No tape' };
      const { rented, late } = member.returned(v, now);
      return { rented, late };
    }
    case 'forgetRental':
      member.forgetRental();
      return {};
    case 'play':
      return play(member, collection, a, ctx);
    case 'turnIn':
      return turnIn(collection, a, ctx);
    case 'admin':
      if (!ctx.admin) return { error: 'Admins only' };
      return adminOp(member, collection, a, ctx);
    default:
      return { error: 'Unknown action' };
  }
}

/** A play at the prize corner: pay, and win. */
function play(member, collection, a, ctx) {
  const { now } = ctx;
  const machine = String(a.machine || '');
  if (!(machine in MACHINES)) return { error: 'No such machine' };
  const droppings = machine === 'droppings';
  let pool = ctx.pools(dayNumber(new Date(now)))[machine];
  if (!pool?.regular.length) return { error: 'This machine’s empty.' };
  let landed = null;
  let seed;
  if (droppings) {
    // (today's board, as the player sees it: a day either side, for midnight UTC)
    const day = Number(a.day);
    const aim = Number(a.aim);
    if (!Number.isInteger(day) || Math.abs(day - dayNumber(new Date(now))) > 1) return { error: 'That board’s gone' };
    if (!Number.isFinite(aim)) return { error: 'Pick a spot' };
    seed = ctx.seed() >>> 0;
    const board = ctx.board(day);
    pool = ctx.pools(day)[machine]; // (what that day’s slots pay)
    landed = simulateDrop(board, aim, seed, ctx.world?.(day));
    // (never, on a checked board: nothing's charged, and they can drop again)
    if (!landed) return { error: 'It bounced out! Have another go.' };
    if (!pool?.regular.length) return { error: 'This machine’s empty.' };
    landed.prize = slotPrizes(pool, board.slots, board.day)[landed.index];
  }
  const price = PRICES[droppings ? 'droppings' : 'gacha'];
  if (!member.spend(price, droppings ? 'Moose Droppings' : `${titleCase(MACHINES[machine])} machine`, now)) return { error: 'Not enough tokens.' };
  const prize = droppings ? landed.prize : pickPrize(pool, ctx.rand);
  const count = collection.add(prize, now);
  return droppings ? { prize, count, seed, slot: landed.index, jackpot: Boolean(landed.jackpot) } : { prize, count };
}

/**
 * Turning in a set: one of each of its pieces, swapped for one of its premium prizes (any
 * set there is, even one that's left the machines). Returns { prize, count, set }.
 */
function turnIn(collection, a, ctx) {
  const set = ctx.sets.find((s) => s.id === a.set);
  if (!set) return { error: 'No such set' };
  if (!setProgress(set, collection).complete) return { error: 'You haven’t got the whole set yet' };
  const premiums = set.premiums.map((id) => ctx.prizes.get(id)).filter(Boolean);
  if (!premiums.length) return { error: 'This set has nothing to turn it in for' };
  for (const id of set.pieces) collection.remove(id);
  const prize = premiums[Math.floor(ctx.rand() * premiums.length) % premiums.length];
  return { prize, count: collection.add(prize, ctx.now), set: set.id };
}

/** Admin mode's Testing tab: set the card and collection by hand. */
function adminOp(member, collection, a, ctx) {
  const { now } = ctx;
  const s = member.state;
  const arg = a.arg;
  const visitAfter = (daysAgo, streak = s.streak) => {
    s.lastDay = dayKey(now - daysAgo * DAY, member.tz);
    s.streak = streak;
    member.visit(now);
  };
  switch (a.op) {
    case 'tokens':
      member.earn(Math.trunc(Number(arg)) || 0, 'admin', 'Admin', now);
      member.save();
      return {};
    case 'zero':
      s.tokens = 0;
      member.save();
      return {};
    case 'prizes': {
      const all = [...(ctx.prizes?.values() || [])];
      const n = Math.min(100, Math.max(0, Math.trunc(Number(arg)) || 0));
      for (let i = 0; i < n && all.length; i++) collection.add(all[Math.floor(ctx.rand() * all.length)], now);
      return {};
    }
    case 'allPrizes':
      for (const p of ctx.prizes?.values() || []) collection.add(p, now);
      return {};
    case 'clearPrizes':
      collection.clear();
      return {};
    case 'due':
      if (!s.rental) return {};
      s.rental.due = arg === 'overdue' ? now - 3600000 : arg === 'soon' ? now + 60000 : dueFor(now, member.tz);
      member.save();
      return {};
    case 'nextDay':
      visitAfter(1);
      return {};
    case 'missDay':
      visitAfter(2);
      return {};
    case 'streakDay':
      visitAfter(1, Math.max(0, (Math.trunc(Number(arg)) || 1) - 1));
      return {};
    case 'resetToday':
      s.today = null;
      member.save();
      return {};
    case 'resetCard':
      try {
        member.storage?.removeItem('bb.member');
      } catch {
        // (storage blocked)
      }
      member.load(now);
      member.save();
      member.visit(now); // (the welcome, as on a first visit)
      return {};
    default:
      return { error: 'Unknown admin action' };
  }
}
