import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bookmarks, parseMarks, stopAt, KEY, MAX_TAPES, MIN_RESUME } from '../../src/bookmarks.js';
import { SAVE_KEYS } from '../../src/saves.js';
import { tapeDetails, counterText } from '../../src/theater.js';

/** A localStorage-shaped store that counts its writes. */
function memory(init = {}) {
  const data = new Map(Object.entries(init));
  return {
    writes: 0,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem(k, v) {
      this.writes++;
      data.set(k, String(v));
    },
    removeItem(k) {
      this.writes++;
      data.delete(k);
    },
  };
}

test('stopped part way: remembered to the second', () => {
  assert.deepEqual(stopAt({}, 'abc', 754.9, 3600), { abc: 754 });
});

test('barely started, or all but finished: from the beginning next time', () => {
  assert.deepEqual(stopAt({ abc: 500 }, 'abc', MIN_RESUME - 1, 3600), {}, 'a few seconds in');
  assert.deepEqual(stopAt({ abc: 500 }, 'abc', 3590, 3600), {}, 'into the credits');
  assert.deepEqual(stopAt({}, 'abc', 3560, 3600), { abc: 3560 }, 'before the last 30 s');
  assert.deepEqual(stopAt({}, 'short', 55, 60), {}, 'a short one: the last tenth');
  assert.deepEqual(stopAt({}, 'abc', 754, 0), { abc: 754 }, 'length unknown: kept');
});

test('the newest stop goes last, and the oldest are forgotten past the limit', () => {
  let marks = {};
  for (let i = 0; i < MAX_TAPES + 5; i++) marks = stopAt(marks, `v${i}`, 100 + i, 0);
  const ids = Object.keys(marks);
  assert.equal(ids.length, MAX_TAPES);
  assert.equal(ids[0], 'v5');
  marks = stopAt(marks, 'v5', 300, 0); // (stopped again: now the newest)
  assert.equal(Object.keys(marks).at(-1), 'v5');
  assert.equal(marks.v5, 300);
});

test('stored marks are read defensively', () => {
  assert.deepEqual(parseMarks('{"a":12,"b":"x","c":-3,"d":null}'), { a: 12 });
  assert.deepEqual(parseMarks('nope'), {});
  assert.deepEqual(parseMarks('[1,2]'), {});
  assert.deepEqual(parseMarks(null), {});
});

test('Bookmarks: kept in the game storage as bb.tapes, written only on a change', () => {
  const storage = memory();
  const b = new Bookmarks(storage);
  assert.equal(b.resumeAt('abc'), 0);
  b.stop('abc', 754, 3600);
  b.stop('abc', 754.4, 3600); // (the same second: no write)
  assert.equal(storage.writes, 1);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), { abc: 754 });
  assert.equal(new Bookmarks(storage).resumeAt('abc'), 754, 'read back next visit');
  b.finished('abc');
  assert.equal(storage.getItem(KEY), null, 'played to the end: forgotten (and the key removed)');
  assert.equal(b.resumeAt('abc'), 0);
});

test('Bookmarks: storage that refuses, or none, still works for the visit', () => {
  const b = new Bookmarks({
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  });
  b.stop('abc', 100, 0);
  assert.equal(b.resumeAt('abc'), 100);
  const none = new Bookmarks(null);
  none.stop('x', 50, 0);
  none.flush();
  assert.equal(none.resumeAt('x'), 50);
});

test('saved with a member account, like the car', () => {
  assert.ok(SAVE_KEYS.includes(KEY));
});

test('the intro says where a resumed tape picks up', () => {
  const video = { title: 'A tape', publishedAt: '2021-03-04T00:00:00Z', duration: '1:02:33' };
  assert.deepEqual(tapeDetails(video).lines, ['PUBLISHED MAR 04 2021', 'LENGTH 1:02:33']);
  assert.deepEqual(tapeDetails(video, 754).lines, ['PUBLISHED MAR 04 2021', 'LENGTH 1:02:33', 'RESUMING AT 0:12:34']);
  assert.equal(counterText(3725.9), '1:02:05');
});
