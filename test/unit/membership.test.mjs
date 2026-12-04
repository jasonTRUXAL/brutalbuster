// The membership card's tokens (src/membership.js): daily visits and streaks, lounge
// watching, and that it's all kept between visits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Membership, REWARDS, dueFor, streakBonus, dayKey, daysBetween } from '../../src/membership.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m };
};
const at = (day, hour = 20) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime(); // local time
const member = (storage = memoryStorage()) => new Membership({ storage, random: () => 0.5 }).load(at('2026-11-01'));
const total = (events) => events.reduce((n, e) => n + e.amount, 0);
const FIRST = REWARDS.WELCOME + REWARDS.EXPLORER + REWARDS.VISIT; // what the first visit ever pays

test('days are the visitor\'s own calendar days', () => {
  assert.equal(dayKey(at('2026-11-23', 0)), '2026-11-23');
  assert.equal(dayKey(at('2026-11-23', 23)), '2026-11-23');
  assert.equal(daysBetween('2026-02-28', '2026-03-01'), 1);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('the streak bonus grows by a step a day and tops out', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 50].map(streakBonus), [0, 5, 10, 15, 20, 25, 25, 25]);
});

test('first visit: welcome plus the day\'s visit; again that day pays nothing', () => {
  const m = member();
  assert.equal(total(m.visit(at('2026-11-01', 9))), FIRST);
  assert.deepEqual(m.visit(at('2026-11-01', 22)), []);
  assert.equal(m.state.tokens, FIRST);
  assert.equal(m.state.streak, 1);
});

test('coming back on consecutive days builds the streak; missing a day starts again', () => {
  const m = member();
  const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'];
  const paid = days.map((d) => total(m.visit(at(d))));
  assert.deepEqual(paid, [FIRST, 15, 20, 25, 30, 35, 35 + REWARDS.MILESTONES[7]]);
  assert.equal(m.state.streak, 7);
  assert.equal(total(m.visit(at('2026-11-09'))), REWARDS.VISIT); // skipped the 8th
  assert.equal(m.state.streak, 1);
  assert.equal(m.state.best, 7);
});

test('watching in the lounge: a token per 5 minutes, an hour\'s worth a day at most', () => {
  const m = member();
  m.rent({ id: 'a', title: 'Shenmue (Part 1)' }, at('2026-11-01'));
  let tokens = 0;
  for (let s = 0; s < 3 * 3600; s += 1) tokens += m.watch(1, at('2026-11-01'))?.amount || 0;
  assert.equal(tokens, REWARDS.WATCH_DAILY_CAP);
  assert.equal(Math.round(m.state.history[0].watchSec), 3 * 3600);
  assert.equal(m.watch(600, at('2026-11-02'))?.amount, 2, 'a new day, a new allowance');
});

test('the drive-in: its own bonus, once a day, apart from the lounge', () => {
  const m = member();
  m.rent({ id: 'a', title: 'Shenmue (Part 1)' }, at('2026-11-01'));
  let tokens = 0;
  for (let s = 0; s < 3600; s += 1) tokens += m.watch(1, at('2026-11-01'), 'drivein')?.amount || 0;
  assert.equal(tokens, REWARDS.DRIVEIN, 'once, however long you stay');
  assert.equal(m.state.today.watchSec, 0, "the lounge's allowance is untouched");
  assert.equal(m.state.history[0].watchSec, 0, "the drive-in's feature isn't your rental");
  assert.equal(m.watch(REWARDS.DRIVEIN_MINUTES * 60 - 1, at('2026-11-02'), 'drivein'), null, 'not before its minutes are up');
  assert.equal(m.watch(1, at('2026-11-02'), 'drivein')?.amount, REWARDS.DRIVEIN, 'a new night, a new bonus');
});

test('finishing tapes and drop-box returns pay a little, a few times a day', () => {
  const m = member();
  const v = { id: 'a', title: 'A' };
  m.rent(v, at('2026-11-01'));
  const finishes = [1, 2, 3, 4].map(() => m.finish(v, at('2026-11-01'))?.amount || 0);
  assert.deepEqual(finishes, [5, 5, 5, 0]);
  assert.equal(m.state.history[0].finished, true);
  const returns = Array.from({ length: 7 }, () => {
    m.checkout(v, 3, at('2026-11-01'));
    return m.returned(v, at('2026-11-01')).event?.amount || 0;
  });
  assert.equal(returns.reduce((a, b) => a + b, 0), REWARDS.RETURN * REWARDS.RETURN_DAILY_CAP);
});

test('rentals: due by the end of the next day; returning one you never rented pays nothing', () => {
  const m = member();
  const v = { id: 'a', title: 'A' };
  const monday8pm = new Date(2026, 10, 30, 20, 0).getTime();
  assert.equal(dueFor(monday8pm), new Date(2026, 11, 1, 23, 59, 59, 999).getTime());
  assert.equal(m.returned(v, monday8pm).rented, false, 'not rented: no tokens');
  assert.equal(m.state.tokens, 0);
  const r = m.checkout(v, 7, monday8pm);
  assert.deepEqual([r.id, r.slot], ['a', 7]);
  assert.equal(m.rental.id, 'a');
  assert.equal(m.returned({ id: 'b', title: 'B' }, monday8pm).rented, false, 'another tape');
  assert.equal(m.overdue(new Date(2026, 11, 1, 23, 59, 59).getTime()), false, 'Tuesday 11:59:59 PM: still on time');
  const back = m.returned(v, new Date(2026, 11, 1, 23, 0).getTime());
  assert.deepEqual([back.rented, back.late, back.event.amount], [true, false, REWARDS.RETURN]);
  assert.equal(m.rental, null);
});

test('rentals: a late return pays nothing and is noted on the card', () => {
  const storage = memoryStorage();
  const m = member(storage);
  const v = { id: 'a', title: 'A' };
  m.checkout(v, 2, new Date(2026, 10, 30, 9, 0).getTime());
  const again = new Membership({ storage }).load(); // (kept between visits)
  assert.equal(again.rental.id, 'a');
  const wednesday = new Date(2026, 11, 2, 0, 0, 1).getTime();
  assert.equal(again.overdue(wednesday), true);
  const back = again.returned(v, wednesday);
  assert.deepEqual([back.rented, back.late, back.event.amount], [true, true, 0]);
  assert.equal(again.state.tokens, 0);
  assert.equal(again.state.history[0].late, true);
  assert.equal(again.state.late, 1);
});

test('the card is kept between visits, and a broken or missing store is survivable', () => {
  const storage = memoryStorage();
  const m = member(storage);
  m.visit(at('2026-11-01'));
  const again = new Membership({ storage }).load(at('2026-11-02'));
  assert.equal(again.state.tokens, FIRST);
  assert.equal(again.state.memberNo, m.state.memberNo);
  storage.map.set('bb.member', '{not json');
  assert.equal(new Membership({ storage }).load().state.tokens, 0);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const p = new Membership({ storage: throwing }).load(at('2026-11-01'));
  assert.equal(total(p.visit(at('2026-11-01'))), FIRST);
});

test('spending needs enough tokens', () => {
  const m = member();
  m.visit(at('2026-11-01'));
  assert.equal(m.spend(FIRST + 1, 'too much'), false);
  assert.equal(m.spend(5, 'a capsule'), true);
  assert.equal(m.state.tokens, FIRST - 5);
});

test('the card shows today\'s count of each capped way to earn', () => {
  const m = member();
  m.visit(at('2026-11-01', 9));
  m.watch(REWARDS.WATCH_MINUTES * 60 * 3, at('2026-11-01', 10));
  m.finish({ id: 'a', title: 'A' }, at('2026-11-01', 11));
  const c = m.todayCounts(at('2026-11-01', 12));
  assert.deepEqual(c.visit, { n: 1, cap: 1 });
  assert.deepEqual(c.watch, { n: 3, cap: REWARDS.WATCH_DAILY_CAP });
  assert.deepEqual(c.finish, { n: 1, cap: REWARDS.FINISH_DAILY_CAP });
  assert.deepEqual(c.drivein, { n: 0, cap: 1 });
  // (the next day, all back to nothing)
  const next = m.todayCounts(at('2026-11-02', 9));
  assert.equal(next.visit.n + next.watch.n + next.finish.n, 0);
});

test('trying to earn past a daily cap says so, once a visit', () => {
  const m = member();
  const said = [];
  m.onCapped = (kind) => said.push(kind);
  for (let i = 0; i < REWARDS.FINISH_DAILY_CAP + 2; i++) m.finish({ id: `t${i}`, title: 'T' }, at('2026-11-01', 10));
  assert.deepEqual(said, ['finish']);
  // lounge: a full token's worth past the cap, not the first second of it
  m.watch(REWARDS.WATCH_MINUTES * 60 * REWARDS.WATCH_DAILY_CAP, at('2026-11-01', 11));
  m.watch(60, at('2026-11-01', 12));
  assert.deepEqual(said, ['finish']);
  m.watch(REWARDS.WATCH_MINUTES * 60, at('2026-11-01', 13));
  assert.deepEqual(said, ['finish', 'watch']);
  m.watch(REWARDS.WATCH_MINUTES * 60 * 2, at('2026-11-01', 14));
  assert.deepEqual(said, ['finish', 'watch']);
  // a new day, the same again
  for (let i = 0; i < REWARDS.FINISH_DAILY_CAP + 1; i++) m.finish({ id: `u${i}`, title: 'U' }, at('2026-11-02', 10));
  assert.deepEqual(said, ['finish', 'watch', 'finish']);
});
