// Who joins which presence room (presence-wire.js pickRoom): never past ROOM, kept even.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickRoom, ROOM } from '../../src/presence-wire.js';

const fill = (people, leaveEvery = 0) => {
  const counts = {};
  for (let i = 0; i < people; i++) {
    const room = pickRoom(counts);
    counts[room] = (counts[room] || 0) + 1;
    if (leaveEvery && i % leaveEvery === 0) counts[room]--; // (someone leaves now and then)
  }
  return counts;
};

test('the first visitor opens the first room; under ROOM, everyone is together', () => {
  assert.equal(pickRoom({}), 'room-1');
  assert.deepEqual(fill(ROOM), { 'room-1': ROOM });
});

test('a room never holds more than ROOM', () => {
  for (const n of [ROOM + 1, 120, 301, 1000]) for (const c of Object.values(fill(n))) assert.ok(c <= ROOM);
});

test('a full room opens another, and newcomers then go to the emptiest', () => {
  const counts = { 'room-1': ROOM };
  assert.equal(pickRoom(counts), 'room-2');
  assert.equal(pickRoom({ 'room-1': 30, 'room-2': 12 }), 'room-2');
  assert.equal(pickRoom({ 'room-1': 10, 'room-2': 10 }), 'room-1'); // (a tie: the first)
});

test('a room emptied by people leaving fills up first', () => {
  assert.equal(pickRoom({ 'room-1': ROOM, 'room-2': 3, 'room-3': ROOM - 1 }), 'room-2');
});

test('1000 people make 20 full rooms', () => {
  const counts = fill(1000);
  assert.equal(Object.keys(counts).length, 20);
  assert.ok(Object.values(counts).every((c) => c === ROOM));
});

test('a few stranded in a room of their own move into the crowd once there is space', async () => {
  const { mergeInto } = await import('../../src/presence-wire.js');
  assert.equal(mergeInto('room-2', { 'room-1': ROOM, 'room-2': 1 }), null); // (no space yet)
  assert.equal(mergeInto('room-2', { 'room-1': ROOM - 1, 'room-2': 1 }), 'room-1');
  assert.equal(mergeInto('room-1', { 'room-1': ROOM - 1, 'room-2': 1 }), null); // (the big one stays)
  assert.equal(mergeInto('room-3', { 'room-1': 40, 'room-2': 45, 'room-3': 5 }), 'room-2'); // (the fullest with space)
  assert.equal(mergeInto('room-2', { 'room-1': 3, 'room-2': 3 }), 'room-1'); // (two small ones: one joins the other)
  assert.equal(mergeInto('room-1', { 'room-1': 3, 'room-2': 3 }), null); // (never both ways at once)
});
