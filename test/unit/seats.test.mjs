// The lounge's seats on your screen (exploratory: docs/presence.md): taken seats stay taken,
// and there's always one left for you.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatPlan } from '../../src/seats.js';

const sat = (...seats) => seats.map((seat, i) => ({ id: i + 1, seat }));

test('first come, first served: a taken seat is nobody else\'s', () => {
  const plan = seatPlan([{ id: 1, seat: 2 }, { id: 2, seat: 2 }, { id: 3, seat: 0 }], 6);
  assert.equal(plan.get(1), 2);
  assert.equal(plan.get(3), 0);
  assert.notEqual(plan.get(2), 2); // (the second to want seat 2 is shown elsewhere, or not at all)
});

test('however full, one seat is always left for you', () => {
  for (let n = 0; n <= 12; n++) {
    const plan = seatPlan(sat(...Array.from({ length: n }, (_, i) => i % 6)), 6);
    assert.ok(plan.size <= 5);
    assert.equal(new Set(plan.values()).size, plan.size); // (nobody shares a seat)
  }
});

test('six seats, five taken: the empty one is yours', () => {
  const plan = seatPlan(sat(0, 1, 2, 3, 4, 5), 6);
  assert.equal(plan.size, 5);
  assert.ok(![...plan.values()].includes(5)); // (the last to sit, in the last seat, waits)
});

test('someone gets up: whoever was waiting sits down', () => {
  const all = sat(0, 1, 2, 3, 4, 5);
  const before = seatPlan(all, 6);
  assert.ok(!before.has(6));
  const after = seatPlan(all.filter((s) => s.id !== 2), 6); // (seat 1's sitter got up)
  assert.equal(after.size, 5);
  assert.equal(after.get(6), 5); // (the one who was waiting, in the seat they took)
});

test('sitting down yourself: your seat is yours, the others fill the rest', () => {
  const plan = seatPlan(sat(3, 3, 0, 1), 6, 3);
  assert.ok(![...plan.values()].includes(3));
  assert.equal(plan.size, 4);
});

test('the same on every screen', () => {
  const a = seatPlan(sat(0, 0, 0, 2), 6);
  const b = seatPlan(sat(0, 0, 0, 2), 6);
  assert.deepEqual([...a], [...b]);
});
