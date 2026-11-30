import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRICES, MACHINES, FILLER_PRIZES, customPrizes, prizePools, pickPrize, slotPrizes, Collection } from '../../src/rewards.js';

test('every play costs tokens', () => {
  assert.ok(PRICES.gacha > 0 && PRICES.droppings > 0);
});

test('the machines give stickers, pins and figurines (built-in ones until you add your own)', () => {
  assert.deepEqual(MACHINES, { 'gacha-1': 'sticker', 'gacha-2': 'pin', 'gacha-3': 'figurine', 'gacha-4': 'figurine', droppings: 'figurine' });
  const pools = prizePools([]);
  for (const [m, type] of Object.entries(MACHINES)) {
    const all = [...pools[m].regular, ...pools[m].rare];
    assert.ok(all.length && all.every((p) => p.type === type && p.filler), `${m}: built-in ${type}s`);
    assert.ok(pools[m].rare.every((p) => p.rare) && pools[m].regular.every((p) => !p.rare));
  }
  assert.equal(new Set(FILLER_PRIZES.map((p) => p.id)).size, FILLER_PRIZES.length, 'ids are unique');
});

test("your own prizes replace a machine's built-in ones, and can name their machines", () => {
  const mine = [
    { id: 'moose-sticker', name: 'Moose sticker', type: 'sticker', file: 'moose.png' },
    { id: 'gold-moose', name: 'Gold moose', type: 'figurine', file: 'moose.glb', rare: true, machines: ['droppings'] },
    { id: 'wizard', name: 'Wizard', type: 'figurine', file: 'wizard.glb', machines: ['gacha-3'] },
    { id: 'broken', type: 'figurine' }, // no file: left out
    { id: 'moose-sticker', type: 'sticker', file: 'again.png' }, // a repeated id: left out
  ];
  assert.equal(customPrizes(mine).length, 3);
  const pools = prizePools(mine);
  assert.deepEqual(pools['gacha-1'].regular.map((p) => p.id), ['moose-sticker']);
  assert.ok(pools['gacha-2'].regular.every((p) => p.filler), 'no pins of your own: the built-in ones');
  assert.deepEqual(pools['gacha-3'].regular.map((p) => p.id), ['wizard']);
  assert.ok(pools['gacha-4'].regular.every((p) => p.filler), 'the wizard is only in machine 3');
  assert.deepEqual(pools.droppings.rare.map((p) => p.id), ['gold-moose']);
  assert.deepEqual(pools.droppings.regular.map((p) => p.id), ['gold-moose'], 'only a rare one: it stands in for the regular ones too');
});

test('a capsule machine nearly always gives a regular prize, now and then a rare one', () => {
  const pool = prizePools([])['gacha-1'];
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let rare = 0;
  for (let i = 0; i < 2000; i++) if (pickPrize(pool, rand).rare) rare++;
  assert.ok(rare > 60 && rare < 280, `${rare} rare in 2000`);
});

test("Moose Droppings: each slot pays its own figurine, the jackpot a rare one, the same all day", () => {
  const pool = prizePools([]).droppings;
  const slots = [0, 1, 2, 3, 4, 5, 6, 7].map((index) => ({ index, jackpot: index === 3 }));
  const a = slotPrizes(pool, slots, 100);
  assert.deepEqual(a, slotPrizes(pool, slots, 100));
  assert.ok(a[3].rare && a.filter((_, i) => i !== 3).every((p) => !p.rare));
  assert.equal(new Set(a.filter((_, i) => i !== 3).slice(0, 4).map((p) => p.id)).size, 4, 'spread round');
});

test('your collection counts what you win, and keeps it', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const c = new Collection(storage);
  const [a, b] = FILLER_PRIZES;
  assert.equal(c.add(a, Date.UTC(2026, 10, 1)), 1);
  assert.equal(c.add(a, Date.UTC(2026, 10, 2)), 2);
  c.add(b, Date.UTC(2026, 10, 3));
  const again = new Collection(storage);
  assert.equal(again.count(a.id), 2);
  assert.deepEqual(again.list().map((it) => it.id), [b.id, a.id], 'newest first');
  again.clear();
  assert.equal(new Collection(storage).list().length, 0, 'clear() is kept');
});
