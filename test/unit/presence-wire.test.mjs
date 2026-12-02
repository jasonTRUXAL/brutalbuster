// The presence wire format (exploratory: docs/presence.md) reads back what it wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, decodePos, encodePos, encodeSnap, encodeYou } from '../../src/presence-wire.js';

test('a position is 8 bytes and reads back to the centimetre', () => {
  const buf = encodePos(-12.346, 1.6, 300.2, Math.PI / 2);
  assert.equal(buf.byteLength, 8);
  assert.deepEqual(decodePos(buf), { x: -1235, y: 160, z: 30020, yaw: 64 });
});

test('positions past ±327 m are clamped, not wrapped', () => {
  assert.equal(decodePos(encodePos(500, 0, -500, 0)).x, 32767);
  assert.equal(decodePos(encodePos(500, 0, -500, 0)).z, -32768);
});

test('anything else is not a position', () => {
  assert.equal(decodePos(new ArrayBuffer(7)), null);
  assert.equal(decodePos('ping'), null);
  assert.equal(decodePos(encodeYou(3)), null);
});

test('a snapshot is 4 + 9 bytes a person and decodes to metres', () => {
  const people = [{ id: 1, x: 100, y: 160, z: -250, yaw: 128 }, { id: 65535, x: -5, y: 0, z: 0, yaw: 0 }];
  const buf = encodeSnap(41, people);
  assert.equal(buf.byteLength, 4 + 9 * 2);
  const m = decode(buf);
  assert.equal(m.type, 'snap');
  assert.equal(m.total, 41);
  assert.deepEqual(m.people.map((p) => [p.id, p.x, p.z]), [[1, 1, -2.5], [65535, -0.05, 0]]);
  assert.ok(Math.abs(m.people[0].yaw - Math.PI) < 1e-9);
});

test('who you are', () => {
  assert.deepEqual(decode(encodeYou(513)), { type: 'you', id: 513 });
});
