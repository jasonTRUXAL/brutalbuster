// The prize corner (src/rewards.js): sets of stickers, pins or figurines, each machine
// holding one a month (at random, a rotation, or fixed for some dates), what it gives,
// premiums (1 in 200 capsules, a set turned in, the Moose Droppings jackpot), and the collection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRICES, MACHINES, prizeContent, prizePools, machineSet, backdropFor, isPremium, pickPrize, PREMIUM_CHANCE, slotPrizes, setProgress, Collection } from '../../src/rewards.js';

const item = (id, extra = {}) => ({ id, name: id, file: `/media/${id}.png`, ...extra });
const set = (id, type, n, extra = {}) => ({ id, name: id, type, items: [...Array.from({ length: n }, (_, i) => item(`${id}-${i}`)), item(`${id}-gold`, { premium: true })], ...extra });
const FIGS = ['a', 'b', 'c', 'd'].map((x) => ({ ...set(x, 'figurine', 3), items: set(x, 'figurine', 3).items.map((i) => ({ ...i, file: `/media/${i.id}.glb` })) }));

test('every play costs tokens; machines give stickers, pins and figurines', () => {
  assert.ok(PRICES.gacha > 0 && PRICES.droppings > 0);
  assert.deepEqual(MACHINES, { 'gacha-1': 'sticker', 'gacha-2': 'pin', 'gacha-3': 'figurine', 'gacha-4': 'figurine', droppings: 'figurine' });
});

test('with no sets of yours, every machine is empty', () => {
  const c = prizeContent({});
  assert.equal(c.sets.length, 0);
  assert.equal(c.prizes.size, 0);
  const pools = prizePools(c, '2026-12-02');
  for (const m of Object.keys(MACHINES)) assert.deepEqual(pools[m], { set: null, sets: [], regular: [], premium: [] });
  const slots = [0, 1, 2].map((index) => ({ index, jackpot: index === 1 }));
  assert.deepEqual(slotPrizes(pools.droppings, slots, 5), [null, null, null]);
});

test('your sets: items of the set\u2019s type, premium or not; retired ones out of the set but still known', () => {
  const c = prizeContent({ sets: [{ ...set('hosp', 'pin', 3), items: [...set('hosp', 'pin', 3).items, item('old', { retired: true })] }, { id: 'x', name: 'Typeless', items: [] }] });
  const hosp = c.sets.find((s) => s.id === 'hosp');
  assert.deepEqual(hosp.pieces, ['hosp-0', 'hosp-1', 'hosp-2']);
  assert.deepEqual(hosp.premiums, ['hosp-gold']);
  assert.equal(c.prizes.get('hosp-1').type, 'pin');
  assert.ok(isPremium(c, 'hosp-gold') && !isPremium(c, 'hosp-0'));
  assert.ok(c.prizes.get('old').retired, 'a retired item is still a prize (people have it)');
  assert.match(c.problems.join(' | '), /Typeless: it needs a type/);
});

test('a machine set to rotate goes round its list a month at a time', () => {
  const c = prizeContent({ sets: FIGS, machines: { 'gacha-3': { mode: 'rotate', sets: ['c', 'a', 'b'] } } });
  const months = ['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'].map((d) => machineSet(c, 'gacha-3', d));
  assert.deepEqual(months.slice(0, 3).sort(), ['a', 'b', 'c']);
  assert.equal(months[3], months[0], 'and round again');
  assert.equal(machineSet(c, 'gacha-3', '2026-12-01'), machineSet(c, 'gacha-3', '2026-12-31'), 'all month');
});

test('a machine fixed to a set has it for its dates, then goes back to random', () => {
  const c = prizeContent({ sets: FIGS, machines: { 'gacha-4': { mode: 'fixed', set: 'd', from: '2026-12-10', until: '2026-12-20' } } });
  assert.equal(machineSet(c, 'gacha-4', '2026-12-10'), 'd');
  assert.equal(machineSet(c, 'gacha-4', '2026-12-20'), 'd');
  for (const d of ['2026-12-09', '2026-12-21']) assert.ok(['a', 'b', 'c', 'd'].includes(machineSet(c, 'gacha-4', d)), d);
});

test('random each month: the same all month, a set of its type, not two figurine machines alike, not last month\u2019s again', () => {
  const c = prizeContent({ sets: [...FIGS, set('s1', 'sticker', 2)] });
  for (let month = 1; month <= 24; month++) {
    const date = `${2026 + Math.floor((month - 1) / 12)}-${String(((month - 1) % 12) + 1).padStart(2, '0')}`;
    const picks = ['gacha-3', 'gacha-4', 'droppings'].map((m) => machineSet(c, m, `${date}-14`));
    assert.equal(new Set(picks).size, 3, `${date}: ${picks}`);
    assert.deepEqual(picks, ['gacha-3', 'gacha-4', 'droppings'].map((m) => machineSet(c, m, `${date}-01`)), 'all month');
    if (month > 1) {
      const prev = `${2026 + Math.floor((month - 2) / 12)}-${String(((month - 2) % 12) + 1).padStart(2, '0')}-14`;
      for (const m of ['gacha-3', 'gacha-4', 'droppings']) assert.notEqual(machineSet(c, m, `${date}-14`), machineSet(c, m, prev), `${m}, ${date}`);
    }
  }
  assert.equal(machineSet(c, 'gacha-1', '2026-12-14'), 's1');
  assert.equal(machineSet(c, 'gacha-2', '2026-12-14'), null, 'no pin sets: empty');
});

test('a capsule machine gives its set\u2019s regular items; the Moose Droppings jackpot a premium', () => {
  const c = prizeContent({ sets: FIGS });
  const pools = prizePools(c, '2026-12-14');
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const got = new Set();
  let premiums = 0;
  for (let i = 0; i < 20000; i++) {
    const p = pickPrize(pools['gacha-3'], rand);
    if (p.premium) premiums++;
    else got.add(p.id);
  }
  assert.deepEqual([...got].sort(), pools['gacha-3'].regular.map((p) => p.id).sort());
  // (a premium about 1 in 200: 100 expected)
  assert.ok(premiums > 60 && premiums < 140, `${premiums} premiums in 20,000`);
  assert.equal(pickPrize(pools['gacha-3'], () => PREMIUM_CHANCE - 1e-9).premium, true);
  assert.ok(!pickPrize(pools['gacha-3'], () => PREMIUM_CHANCE).premium);
  const slots = [0, 1, 2, 3, 4, 5, 6, 7].map((index) => ({ index, jackpot: index === 3 }));
  const paid = slotPrizes(pools.droppings, slots, 100);
  assert.ok(paid[3].premium);
  assert.ok(paid.filter((_, i) => i !== 3).every((p) => !p.premium));
});

test('the Moose Droppings backdrop: its set\u2019s (if chosen), the board\u2019s own, then yours by how often', () => {
  const withArt = FIGS.map((s) => ({ ...s, backsplash: `/media/${s.id}-bg.png` }));
  const drops = [{ id: 'm', file: '/media/more.png', frequency: 'more' }, { id: 'r', file: '/media/rare.png', frequency: 'rare' }];
  const c = prizeContent({ sets: withArt, backdrops: drops, machines: { droppings: { mode: 'random', backsplash: true } } });
  const pools = prizePools(c, '2026-12-14');
  assert.equal(backdropFor(c, { image: '/media/board.png' }, 100, pools), `/media/${pools.droppings.set}-bg.png`);
  const plain = prizeContent({ sets: withArt, backdrops: drops });
  assert.equal(backdropFor(plain, { image: '/media/board.png' }, 100, pools), '/media/board.png');
  const days = Array.from({ length: 400 }, (_, d) => backdropFor(plain, {}, d, pools));
  const more = days.filter((f) => f === '/media/more.png').length;
  assert.ok(more > 300 && more < 400, `More often beats Rare: ${more} of 400`);
  assert.equal(backdropFor(prizeContent({}), {}, 1, pools), '', 'none: the store\u2019s painted one');
});

test('how far you are with a set', () => {
  const data = new Map();
  const col = new Collection({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
  const s = prizeContent({ sets: [set('st', 'sticker', 4)] }).sets[0];
  assert.equal(setProgress(s, col).complete, false);
  for (const id of s.pieces) col.add({ id, name: id, type: 'sticker' });
  assert.equal(setProgress(s, col).complete, true);
  assert.equal(col.remove(s.pieces[0]), true);
  assert.equal(col.remove(s.pieces[0]), false);
  assert.equal(setProgress(s, col).have, 3);
});

test('your collection counts what you win, and keeps it', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const c = new Collection(storage);
  const [a, b] = [...prizeContent({ sets: [set('st', 'sticker', 2)] }).prizes.values()];
  assert.equal(c.add(a, Date.UTC(2026, 10, 1)), 1);
  assert.equal(c.add(a, Date.UTC(2026, 10, 2)), 2);
  c.add(b, Date.UTC(2026, 10, 3));
  const again = new Collection(storage);
  assert.equal(again.count(a.id), 2);
  assert.deepEqual(again.list().map((it) => it.id), [b.id, a.id], 'newest first');
  again.clear();
  assert.equal(new Collection(storage).list().length, 0, 'clear() is kept');
});
