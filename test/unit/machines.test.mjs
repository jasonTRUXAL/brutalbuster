// The prize corner's machines on your screen (exploratory: docs/presence.md): one's always
// free for you, turns end with a pause, and the player at the machine you head for shuffles over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MachineRoom } from '../../src/machines.js';
import { rng } from '../../src/util.js';

const crowd = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, at: i % 4, since: i }));
const busy = (room) => room.shown.filter((id) => id !== null).length;

test('300 playing four machines: three shown, one free for you', () => {
  const room = new MachineRoom(4);
  room.update(crowd(300), 0);
  assert.equal(busy(room), 3);
});

const sideBySide = (room) => room.shown.some((id, m) => id !== null && m > 0 && room.shown[m - 1] !== null);

test('with elbow room: two shown at most, never side by side', () => {
  const room = new MachineRoom(4, { apart: true });
  room.update(crowd(300), 0);
  assert.equal(busy(room), 2);
  assert.ok(!sideBySide(room));
});

test('with elbow room, heading for a busy machine: they shuffle to one with nobody beside it', () => {
  const room = new MachineRoom(4, { apart: true });
  const players = crowd(300);
  room.update(players, 0);
  const mine = room.shown.findIndex((id) => id !== null);
  const id = room.shown[mine];
  const [e] = room.update(players, 1, mine);
  if (e.type === 'move') {
    assert.notEqual(e.machine, mine);
    assert.ok(!sideBySide(room));
  } else assert.equal(e.type, 'hide');
  assert.equal(room.shown[mine], null);
  assert.ok(e.id === id);
});

test('a turn ends: nobody new for a while, then the newest player', () => {
  const room = new MachineRoom(4);
  let players = crowd(300);
  room.update(players, 0);
  const at = room.shown.findIndex((id) => id !== null);
  const gone = room.shown[at];
  players = players.filter((p) => p.id !== gone);
  const left = room.update(players, 10);
  assert.deepEqual(left.map((e) => e.type), ['leave']);
  const wait = room.gapFor(at, gone);
  assert.ok(wait >= 15 && wait <= 45);
  // (nobody new anywhere till the pause is over, then just the one)
  assert.equal(room.update(players, 10 + wait - 1).length, 0);
  const next = room.update(players, 10 + wait + 0.1);
  assert.equal(next.length, 1);
  assert.equal(busy(room), 3);
});

test('never deserted while plenty are playing: below two shown, the next is along in seconds', () => {
  const room = new MachineRoom(4);
  let players = crowd(300);
  room.update(players, 0);
  const gone = room.shown.filter((id) => id !== null);
  players = players.filter((p) => !gone.includes(p.id));
  room.update(players, 10); // (all three at once)
  room.update(players, 18.1);
  assert.equal(busy(room), 1);
  room.update(players, 26.2);
  assert.equal(busy(room), 2);
});

test('heading for a busy machine: its player shuffles over to the nearest free one', () => {
  const room = new MachineRoom(4);
  const players = crowd(300);
  room.update(players, 0);
  const spare = room.shown.indexOf(null);
  const mine = room.shown.findIndex((id) => id !== null);
  const id = room.shown[mine];
  const events = room.update(players, 1, mine);
  assert.deepEqual(events, [{ type: 'move', id, machine: spare, from: mine }]);
  assert.equal(room.shown[mine], null);
  assert.equal(room.at(id), spare);
});

test('the only machine (Moose Droppings): its player waits unseen while you play', () => {
  const room = new MachineRoom(1, { cap: 1 });
  const players = crowd(5).map((p) => ({ ...p, at: 0 }));
  room.update(players, 0);
  assert.equal(busy(room), 1);
  assert.equal(room.update(players, 1, 0)[0].type, 'hide');
  room.update(players, 30, 0);
  assert.equal(busy(room), 0); // (nobody at yours)
  room.update(players, 31, -1); // (you're done: a pause, then someone's back)
  assert.equal(busy(room), 0);
  room.update(players, 31 + 46, -1);
  assert.equal(busy(room), 1);
});

for (const apart of [false, true]) test(`ten minutes of comings and goings${apart ? ', with elbow room' : ''}: never too many shown, nobody twice, the one you want always free`, () => {
  const r = rng(7);
  const room = new MachineRoom(4, { apart });
  let players = crowd(300);
  let next = 301;
  for (let T = 0; T < 600; T += 0.5) {
    // a few turns end and a few start every second
    players = players.filter(() => r() > 0.006);
    while (players.length < 300) players.push({ id: next, at: next % 4, since: T + next++ * 1e-6 });
    const mine = T > 200 && T < 260 ? 2 : -1;
    room.update(players, T, mine);
    const ids = room.shown.filter((id) => id !== null);
    assert.ok(ids.length <= (apart ? 2 : 3));
    if (apart) assert.ok(!sideBySide(room));
    assert.equal(new Set(ids).size, ids.length);
    if (mine >= 0) assert.equal(room.shown[mine], null);
  }
});
