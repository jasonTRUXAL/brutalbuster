// Someone else coming in (arrivals.js): who counts as a new arrival, the rate limit, and how
// loud the door's ding is where you are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinedIn, ArrivalBell, arrivalLevel, GAP } from '../../src/arrivals.js';

test('the first snapshot after connecting is everyone already there: no arrivals', () => {
  assert.deepEqual(joinedIn([1, 2, 3], new Set(), true), []);
});

test('after it, only ids not seen before are arrivals', () => {
  assert.deepEqual(joinedIn([1, 2, 3, 4], new Set([1, 2, 3]), false), [4]);
  assert.deepEqual(joinedIn([1, 2], new Set([1, 2, 3]), false), []); // (someone left: nobody came)
});

test('a burst of arrivals dings once, then again only after GAP', () => {
  const bell = new ArrivalBell();
  assert.equal(bell.ring(100), true);
  assert.equal(bell.ring(100), false); // (two at once)
  assert.equal(bell.ring(100 + GAP - 0.1), false);
  assert.equal(bell.ring(100 + GAP), true);
});

test('the ding is loudest by the door, fainter further off and through walls', () => {
  assert.equal(arrivalLevel(0, 'main'), 1);
  assert.ok(arrivalLevel(10, 'main') < arrivalLevel(2, 'main'));
  assert.ok(arrivalLevel(10, 'streams') < arrivalLevel(10, 'main'));
  assert.ok(arrivalLevel(30, 'outside') > 0);
});
