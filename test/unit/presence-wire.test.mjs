// The presence wire format (exploratory: docs/presence.md) reads back what it wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATE, MAX_SNAP, decode, decodePos, encodePos, encodeSnap, encodeYou, tapeKey } from '../../src/presence-wire.js';
import { hash } from '../../src/util.js';

test('me, now, is 13 bytes and reads back to the centimetre, with what I am doing and my look', () => {
  const tape = tapeKey('dQw4w9WgXcQ');
  const buf = encodePos(-12.346, 300.2, Math.PI / 2, STATE.HOLD, tape, 40001);
  assert.equal(buf.byteLength, 13);
  assert.deepEqual(decodePos(buf), { x: -1235, z: 30020, yaw: 64, state: STATE.HOLD, arg: tape, look: 40001 });
});

test('a tape on the wire is its video id hash (the same as util.js hash), whatever shelf it is on', () => {
  for (const id of ['dQw4w9WgXcQ', 'a', 'moose2-stream-123']) assert.equal(tapeKey(id), hash(id));
  assert.notEqual(tapeKey('a'), tapeKey('b'));
});

test('positions past ±327 m are clamped, not wrapped', () => {
  assert.equal(decodePos(encodePos(500, -500, 0)).x, 32767);
  assert.equal(decodePos(encodePos(500, -500, 0)).z, -32768);
});

test('anything else is not a position (nor a state the room does not know)', () => {
  assert.equal(decodePos(new ArrayBuffer(8)), null);
  assert.equal(decodePos('ping'), null);
  assert.equal(decodePos(encodeYou(3)), null);
  assert.equal(decodePos(encodePos(0, 0, 0, 99)), null);
});

test('a snapshot is 4 + 16 bytes a person and decodes to metres, states and ages', () => {
  const people = [
    { id: 1, x: 100, z: -250, yaw: 128, state: STATE.HOLD, arg: 4000000000, look: 7, age: 95.6 },
    { id: 65535, x: -5, z: 0, yaw: 0, state: STATE.SIT, arg: 4, look: 65535, age: 1e9 },
  ];
  const buf = encodeSnap(41, people);
  assert.equal(buf.byteLength, 4 + 16 * 2);
  const m = decode(buf);
  assert.equal(m.type, 'snap');
  assert.equal(m.total, 41);
  assert.deepEqual(m.people.map((p) => [p.id, p.x, p.z, p.state, p.arg, p.look, p.age]), [
    [1, 1, -2.5, STATE.HOLD, 4000000000, 7, 96],
    [65535, -0.05, 0, STATE.SIT, 4, 65535, 65535],
  ]);
  assert.ok(Math.abs(m.people[0].yaw - Math.PI) < 1e-9);
});

test('a snapshot carries at most MAX_SNAP people (the rest are counted)', () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, x: 0, z: 0, yaw: 0, state: 0, arg: 0, look: i, age: 0 }));
  const m = decode(encodeSnap(200, many));
  assert.equal(m.people.length, MAX_SNAP);
  assert.equal(m.total, 200);
});

test('who you are', () => {
  assert.deepEqual(decode(encodeYou(513)), { type: 'you', id: 513 });
});
