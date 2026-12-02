import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRICES, MACHINES, FILLER_PRIZES, FILLER_SETS, customPrizes, prizeContent, prizePools, machineSets, setIsOn, isPremium, pickPrize, slotPrizes, setProgress, Collection } from '../../src/rewards.js';

test('every play costs tokens', () => {
  assert.ok(PRICES.gacha > 0 && PRICES.droppings > 0);
});

test('the machines give stickers, pins and figurines: the built-in sets until you add your own', () => {
  assert.deepEqual(MACHINES, { 'gacha-1': 'sticker', 'gacha-2': 'pin', 'gacha-3': 'figurine', 'gacha-4': 'figurine', droppings: 'figurine' });
  const pools = prizePools(prizeContent({}), '2026-12-02');
  for (const [m, type] of Object.entries(MACHINES)) {
    const p = pools[m];
    assert.equal(p.regular.length, 4, `${m}: the four Pals`);
    assert.ok([...p.regular, ...p.premium].every((x) => x.type === type && x.filler), `${m}: built-in ${type}s`);
    assert.deepEqual(p.premium.map((x) => x.filler), ['moose'], `${m}: the Golden Moose is the premium`);
  }
  assert.equal(new Set(FILLER_PRIZES.map((p) => p.id)).size, FILLER_PRIZES.length, 'ids are unique');
  assert.equal(FILLER_SETS.length, 3);
});

const MINE = {
  prizes: [
    { id: 'ryo', name: 'Ryo', type: 'figurine', file: 'ryo.glb' },
    { id: 'nozomi', name: 'Nozomi', type: 'figurine', file: 'nozomi.glb' },
    { id: 'ryo-gold', name: 'Gold Ryo', type: 'figurine', file: 'ryo-gold.glb' },
    { id: 'moose-pin', name: 'Moose pin', type: 'pin', file: 'moose.png' },
    { id: 'broken', type: 'figurine' }, // no file: left out
    { id: 'ryo', type: 'figurine', file: 'again.glb' }, // a repeated id: left out
  ],
  sets: [
    { id: 'shenmue', name: 'Shenmue', machine: 'gacha-3', pieces: ['ryo', 'nozomi'], premiums: ['ryo-gold'], from: '2026-12-01', until: '2026-12-31' },
    { id: 'pins-for-figures', name: 'Pin set', machines: ['gacha-2'], pieces: ['moose-pin'], premiums: ['ryo-gold'] }, // (a premium of another kind: fine)
    { id: 'wrong-kind', name: 'Wrong', machine: 'gacha-1', pieces: ['ryo'], premiums: ['ryo-gold'] },
    { id: 'no-premium', name: 'Nothing to win', machine: 'gacha-3', pieces: ['ryo'] },
    { id: 'ghost', name: 'Ghosts', machine: 'gacha-3', pieces: ['casper'], premiums: ['ryo-gold'] },
    { id: 'nowhere', name: 'Nowhere', pieces: ['ryo'], premiums: ['ryo-gold'] },
  ],
};

test('your sets: pieces a machine gives, premiums to turn them in for; ones that don\'t add up are left out, with why', () => {
  assert.equal(customPrizes(MINE.prizes).length, 4);
  const c = prizeContent(MINE);
  assert.deepEqual(c.sets.filter((s) => !s.builtIn).map((s) => s.id), ['shenmue', 'pins-for-figures']);
  assert.equal(c.problems.length, 4);
  assert.match(c.problems.join(' | '), /must be stickers/);
  assert.match(c.problems.join(' | '), /at least one premium/);
  assert.match(c.problems.join(' | '), /no prize called casper/);
  assert.match(c.problems.join(' | '), /needs a machine/);
  assert.ok(isPremium(c, 'ryo-gold') && !isPremium(c, 'ryo'));
});

test('sets come and go on their dates; a machine with none of yours in has its built-in one', () => {
  const c = prizeContent(MINE);
  const on = prizePools(c, '2026-12-15');
  assert.deepEqual(on['gacha-3'].sets, ['shenmue']);
  assert.deepEqual(on['gacha-3'].regular.map((p) => p.id), ['ryo', 'nozomi']);
  assert.deepEqual(on['gacha-3'].premium.map((p) => p.id), ['ryo-gold']);
  assert.deepEqual(on['gacha-4'].sets, ['pals-figurine'], 'the set is only in machine 3');
  assert.deepEqual(on['gacha-2'].sets, ['pins-for-figures']);
  for (const date of ['2026-11-30', '2027-01-01']) assert.deepEqual(prizePools(c, date)['gacha-3'].sets, ['pals-figurine'], date);
  assert.deepEqual(prizePools(c, '2026-12-31')['gacha-3'].sets, ['shenmue'], 'both days included');
  assert.ok(machineSets(c, 'gacha-3', '2026-12-15').every((s) => setIsOn(s, '2026-12-15')));
});

test('a capsule machine gives only pieces, never a premium', () => {
  const pool = prizePools(prizeContent({}), '2026-12-02')['gacha-1'];
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const got = new Set();
  for (let i = 0; i < 2000; i++) got.add(pickPrize(pool, rand).id);
  assert.deepEqual([...got].sort(), pool.regular.map((p) => p.id).sort());
});

test('Moose Droppings: each slot pays its own piece, the jackpot a premium, the same all day', () => {
  const pool = prizePools(prizeContent({}), '2026-12-02').droppings;
  const slots = [0, 1, 2, 3, 4, 5, 6, 7].map((index) => ({ index, jackpot: index === 3 }));
  const a = slotPrizes(pool, slots, 100);
  assert.deepEqual(a, slotPrizes(pool, slots, 100));
  assert.equal(a[3].filler, 'moose');
  assert.ok(a.filter((_, i) => i !== 3).every((p) => p.filler !== 'moose'));
  assert.equal(new Set(a.filter((_, i) => i !== 3).slice(0, 4).map((p) => p.id)).size, 4, 'spread round');
});

test('how far you are with a set', () => {
  const data = new Map();
  const c = new Collection({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
  const set = FILLER_SETS[0];
  assert.deepEqual(setProgress(set, c), { have: 0, of: 4, complete: false, counts: Object.fromEntries(set.pieces.map((p) => [p, 0])) });
  for (const id of set.pieces) c.add({ id, name: id, type: 'sticker' });
  c.add({ id: set.pieces[0], name: 'again', type: 'sticker' });
  assert.equal(setProgress(set, c).complete, true);
  assert.equal(c.remove(set.pieces[0]), true);
  assert.equal(c.count(set.pieces[0]), 1);
  assert.equal(c.remove(set.pieces[1]), true);
  assert.equal(c.count(set.pieces[1]), 0);
  assert.equal(c.remove(set.pieces[1]), false);
  assert.ok(!c.list().some((it) => it.id === set.pieces[1]), 'gone from the list at none');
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
