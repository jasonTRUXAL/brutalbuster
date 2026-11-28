// The time of day and the season (src/calendar.js), from the visitor's local clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phaseFor, seasonFor, featureFor, localDay, showtime } from '../../src/calendar.js';

const at = (month, day, hour = 12) => new Date(2026, month - 1, day, hour, 0, 0);

test('the sky follows the local hour', () => {
  assert.deepEqual([0, 5, 6, 7, 12, 16, 17, 19, 20, 23].map((h) => phaseFor(at(6, 1, h))), ['night', 'dawn', 'dawn', 'day', 'day', 'day', 'dusk', 'dusk', 'night', 'night']);
});

test('decorations by the calendar, including over New Year', () => {
  assert.equal(seasonFor(at(9, 30)), null);
  assert.equal(seasonFor(at(10, 1)), 'halloween');
  assert.equal(seasonFor(at(10, 31)), 'halloween');
  assert.equal(seasonFor(at(11, 1)), null);
  assert.equal(seasonFor(at(12, 1)), 'winter');
  assert.equal(seasonFor(at(12, 31)), 'winter');
  assert.equal(seasonFor(at(1, 6)), 'winter');
  assert.equal(seasonFor(at(1, 7)), null);
  assert.equal(seasonFor(at(2, 14)), 'valentine');
  assert.equal(seasonFor(at(2, 15)), null);
});

test("the drive-in: one feature all day, a different one each day, through the whole list", () => {
  const videos = Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, youtubeId: `yt${i}` }));
  videos.push({ id: 'sample', youtubeId: null }); // (a display copy: never shown)
  const at = (d, h) => new Date(2026, 10, d, h, 0);
  assert.equal(featureFor(videos, at(20, 9)), featureFor(videos, at(20, 23)), 'the same all day');
  assert.equal(featureFor(videos, at(20, 23)), featureFor([...videos].reverse(), at(20, 23)), 'whatever order the catalog is in');
  const month = new Set();
  for (let d = 0; d < 30; d++) month.add(featureFor(videos, new Date(2026, 0, 1 + d, 20)).id);
  assert.equal(month.size, 30, 'thirty nights, thirty films');
  assert.ok(!month.has('sample'));
  assert.equal(featureFor([], at(20, 20)), null);
  assert.equal(localDay(at(21, 0)) - localDay(at(20, 23)), 1, 'a new day at local midnight');
  assert.deepEqual(['dawn', 'day', 'dusk', 'night'].map(showtime), [false, false, true, true]);
});
