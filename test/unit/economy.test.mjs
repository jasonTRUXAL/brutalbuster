// Tokens and prizes, decided by one set of rules (src/economy.js): what the browser runs for
// a guest and the Worker runs for a member. Also what makes the server's call stick: a
// member's day in their own time zone (the Worker runs on UTC), and a Moose Droppings drop
// that plays out the same on the server and in the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Membership, REWARDS, dayKey, dueFor, validZone } from '../../src/membership.js';
import { Collection, PRICES, prizeContent, prizePools } from '../../src/rewards.js';
import { act, ACTIONS, ADMIN_OPS, MAX_WATCH } from '../../src/economy.js';
import { BOARD, DROP_STEP, boardFor, boardDays, boardOn, createWorld, dateOf, dayNumber, drop, simulateDrop, step } from '../../src/droppings-physics.js';
import { rng } from '../../src/util.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const NOW = Date.UTC(2026, 11, 2, 18); // 2 Dec 2026, 18:00 UTC
const today = dayNumber(new Date(NOW));
const board = boardFor(today);
// (a set of each type: four pieces and a premium)
const SETS = ['sticker', 'pin', 'figurine'].map((type) => ({ id: `${type}s`, name: type, type, items: [...['a', 'b', 'c', 'd'].map((x) => ({ id: `${type}-${x}`, name: x, file: `/media/${type}-${x}.png` })), { id: `${type}-gold`, name: 'gold', file: `/media/${type}-gold.png`, premium: true }] }));
const CONTENT = prizeContent({ sets: SETS });

function setup({ tokens = 0, admin = false, tz = 'America/Chicago' } = {}) {
  const storage = memoryStorage();
  const member = new Membership({ storage, tz, random: () => 0.5 }).load(NOW);
  member.state.tokens = tokens;
  const collection = new Collection(storage);
  const r = rng(7);
  const content = CONTENT;
  const ctx = { now: NOW, rand: r, seed: () => 12345, pools: (d) => prizePools(content, dateOf(d)), sets: content.sets, prizes: content.prizes, board: (d) => (d === today ? board : boardFor(d)), admin };
  return { member, collection, ctx, storage, run: (a) => act(member, collection, a, ctx) };
}

test('a member\'s day is their own, wherever the server is', () => {
  // 03:00 UTC on 3 Dec is still the evening of 2 Dec in Chicago
  const t = Date.UTC(2026, 11, 3, 3);
  assert.equal(dayKey(t, 'UTC'), '2026-12-03');
  assert.equal(dayKey(t, 'America/Chicago'), '2026-12-02');
  assert.equal(dayKey(t, 'Asia/Tokyo'), '2026-12-03');
  // due back by 11:59:59 PM the next day, their time (Chicago is UTC-6 in December)
  assert.equal(dueFor(t, 'America/Chicago'), Date.UTC(2026, 11, 4, 5, 59, 59, 999));
  // (across the clocks going forward: 7 Mar 2026, 8 PM in Chicago; due 8 Mar 11:59 PM CDT, UTC-5)
  assert.equal(dueFor(Date.UTC(2026, 2, 8, 2), 'America/Chicago'), Date.UTC(2026, 2, 9, 4, 59, 59, 999));
  assert.ok(validZone('Europe/London'));
  for (const bad of ['Not/AZone', '', null, 5, 'x'.repeat(80)]) assert.equal(validZone(bad), false);
});

test('bookkeeping: the day\'s visit pays once, rentals one at a time', () => {
  const { run, member } = setup();
  const first = run({ type: 'visit' });
  assert.equal(first.events.reduce((n, e) => n + e.amount, 0), REWARDS.WELCOME + REWARDS.EXPLORER + REWARDS.VISIT);
  assert.deepEqual(run({ type: 'visit' }).events, []);
  const video = { id: 'abc', title: 'A tape', area: null, description: 'not kept' };
  const out = run({ type: 'checkout', video, slot: 4 });
  assert.equal(out.rental.id, 'abc');
  assert.equal(member.rental.slot, 4);
  assert.equal(run({ type: 'checkout', video: { id: 'def', title: 'Another' } }).error, 'One rental at a time');
  assert.deepEqual(run({ type: 'returned', video }).late, false);
  assert.equal(member.rental, null);
  assert.ok(!('description' in member.state.history[0]));
  assert.equal(run({ type: 'rent' }).error, 'No tape');
  assert.equal(run({ type: 'teleport' }).error, 'Unknown action');
});

test('lounge watching: one action can only claim so much', () => {
  const { run, member } = setup();
  run({ type: 'watch', seconds: 99999 });
  assert.equal(member.state.watchSec, MAX_WATCH);
  run({ type: 'watch', seconds: -5 });
  assert.equal(member.state.watchSec, MAX_WATCH);
});

test("watching says where: the drive-in's time pays its own bonus, not the lounge's", () => {
  const { run, member } = setup();
  const events = [];
  for (let i = 0; i < 10; i++) events.push(...run({ type: 'watch', seconds: 60, where: 'drivein' }).events);
  assert.deepEqual(events.map((e) => e.kind), ['drivein']);
  assert.equal(member.state.today.watchTokens, 0);
  assert.deepEqual(run({ type: 'watch', seconds: 120, where: 'anywhere' }).events, [], '(anything else is the lounge)');
  assert.equal(member.state.today.watchSec, 120);
});

test('a capsule machine: pay, and win one of its prizes', () => {
  const { run, member, collection } = setup({ tokens: 25 });
  const a = run({ type: 'play', machine: 'gacha-2' });
  assert.equal(a.prize.type, 'pin');
  assert.equal(a.count, 1);
  assert.equal(member.state.tokens, 25 - PRICES.gacha);
  assert.ok(a.events.some((e) => e.amount === -PRICES.gacha));
  run({ type: 'play', machine: 'gacha-2' });
  const broke = run({ type: 'play', machine: 'gacha-2' });
  assert.equal(broke.error, 'Not enough tokens.');
  assert.equal(member.state.tokens, 5);
  assert.equal(collection.list().reduce((n, p) => n + p.count, 0), 2);
  assert.equal(run({ type: 'play', machine: 'gacha-9' }).error, 'No such machine');
});

test('an empty machine (no set of yours) takes nothing', () => {
  const { member, collection } = setup({ tokens: 50 });
  const empty = prizeContent({});
  const ctx = { now: NOW, rand: rng(7), seed: () => 1, pools: (d) => prizePools(empty, dateOf(d)), sets: [], prizes: empty.prizes, board: () => board };
  assert.equal(act(member, collection, { type: 'play', machine: 'gacha-1' }, ctx).error, 'This machine’s empty.');
  assert.equal(act(member, collection, { type: 'play', machine: 'droppings', aim: 0, day: today }, ctx).error, 'This machine’s empty.');
  assert.equal(member.state.tokens, 50);
});

test('Moose Droppings: the drop is played here, and the game plays it the same way', () => {
  const { run, member } = setup({ tokens: 100 });
  const aim = 0.0731;
  const r = run({ type: 'play', machine: 'droppings', aim, day: today });
  assert.equal(r.seed, 12345);
  const slot = simulateDrop(board, aim, r.seed);
  assert.equal(r.slot, slot.index);
  assert.equal(r.jackpot, Boolean(slot.jackpot));
  assert.equal(member.state.tokens, 100 - PRICES.droppings);
  // (a board that's gone, or no aim: nothing's charged)
  assert.equal(run({ type: 'play', machine: 'droppings', aim, day: today - 3 }).error, 'That board’s gone');
  assert.equal(run({ type: 'play', machine: 'droppings', aim: 'left', day: today }).error, 'Pick a spot');
  assert.equal(member.state.tokens, 100 - PRICES.droppings);
});

test('turning in a set: one of each piece for a premium, and only a whole set', () => {
  const { run, collection } = setup();
  const set = CONTENT.sets.find((s) => s.id === 'pins');
  for (const id of set.pieces.slice(0, 3)) collection.add({ id, name: id, type: 'pin' });
  assert.equal(run({ type: 'turnIn', set: set.id }).error, 'You haven’t got the whole set yet');
  collection.add({ id: set.pieces[3], name: 'x', type: 'pin' });
  collection.add({ id: set.pieces[0], name: 'x', type: 'pin' }); // (a spare)
  const r = run({ type: 'turnIn', set: set.id });
  assert.equal(r.prize.id, 'pin-gold');
  assert.equal(r.set, set.id);
  assert.equal(collection.count('pin-gold'), 1);
  assert.deepEqual(set.pieces.map((id) => collection.count(id)), [1, 0, 0, 0], 'one of each used up; the spare kept');
  assert.equal(run({ type: 'turnIn', set: 'nope' }).error, 'No such set');
});

test('a seeded drop comes out the same however the game steps it, and after other drops', () => {
  for (const [i, aim] of [-0.24, -0.11, 0, 0.0731, 0.19, 0.25].entries()) {
    const seed = 1000 + i * 7919;
    const want = simulateDrop(board, aim, seed).index;
    // the game: one world for the day, earlier drops in it, stepped as the frames come
    const world = createWorld(board, 5);
    for (const x of [0.1, -0.2]) simulateDrop(board, x, 3, world);
    drop(world, aim, seed);
    let owed = 0;
    let landed = null;
    const frames = rng(seed);
    while (!landed && world.time < 30) {
      owed += 0.004 + frames() * 0.03; // (uneven frames)
      while (owed >= DROP_STEP && !landed) {
        owed -= DROP_STEP;
        const ev = step(world, DROP_STEP);
        if (ev.length) landed = ev[0];
      }
    }
    assert.equal(landed?.type, 'landed');
    assert.equal(landed.slot.index, want, `aim ${aim}`);
  }
  assert.ok(BOARD.aim >= 0.25);
});

test('the board for each day is worked out ahead, so the server needn\'t check it again', () => {
  const custom = [{ date: '2026-12-05', name: 'Mine', pins: board.pins }];
  const known = boardDays(today, 6, custom);
  assert.equal(known.days.length, 6);
  assert.equal(known.days[3].pinned, true);
  assert.ok(Number.isInteger(known.days[0].Classic));
  for (let d = today; d < today + 6; d++) {
    const ahead = boardOn(d, custom, known);
    const checked = boardFor(d, custom);
    assert.deepEqual(ahead.pins, checked.pins);
    assert.deepEqual(ahead.slots, checked.slots);
  }
  // (a day it doesn't cover: checked then and there)
  assert.deepEqual(boardOn(today + 9, custom, known).pins, boardFor(today + 9, custom).pins);
});

test('admin mode\'s Testing tab: admins only', () => {
  const { run, member } = setup();
  assert.equal(run({ type: 'admin', op: 'tokens', arg: '50' }).error, 'Admins only');
  const admin = setup({ admin: true });
  admin.run({ type: 'admin', op: 'tokens', arg: '50' });
  assert.equal(admin.member.state.tokens, 50);
  admin.run({ type: 'admin', op: 'allPrizes' });
  assert.equal(admin.collection.list().length, CONTENT.prizes.size);
  admin.run({ type: 'admin', op: 'prizes', arg: '3' });
  assert.equal(admin.collection.list().reduce((n, p) => n + p.count, 0), CONTENT.prizes.size + 3);
  admin.run({ type: 'admin', op: 'resetCard' });
  assert.equal(admin.member.state.visits, 1);
  assert.equal(member.state.tokens, 0);
  assert.ok(ACTIONS.includes('play') && ADMIN_OPS.includes('resetCard'));
});
