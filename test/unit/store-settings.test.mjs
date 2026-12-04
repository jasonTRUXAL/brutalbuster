// Admin mode's Store tab (src/store-settings.js): what's kept is made safe, the standee
// picks its tape, and the endcaps take their picks (layout.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storeSettings, standeePick, signLines, MAX_PICKS, SIGN_LINE } from '../../src/store-settings.js';
import { planStore } from '../../src/layout.js';
import { catalogOf } from './helpers.mjs';

test('settings: every field there, anything odd dropped', () => {
  const empty = storeSettings(undefined);
  assert.deepEqual(empty.picks, { staff: [], mustSee: [], clerk: [] });
  assert.equal(empty.standee, 'newest');
  assert.deepEqual(empty.counter, ['', '']);
  assert.deepEqual(empty.floor, { carpet: '', tile: '', mat: '' });
  const s = storeSettings(
    {
      picks: { staff: ['abc', 'abc', '<script>', ...Array.from({ length: 30 }, (_, i) => `v${i}`)], clerk: 'nope' },
      standee: 'everything',
      counter: ['x'.repeat(80), '  PAY   HERE  '],
      seasons: { winter: ['SNOW'] },
      floor: { carpet: '/media/0123456789abcdef0123456789abcdef.png', tile: 'http://elsewhere/x.png' },
    },
    { file: (v) => /^\/media\//.test(v || '') },
  );
  assert.equal(s.picks.staff[0], 'abc');
  assert.equal(s.picks.staff.length, MAX_PICKS);
  assert.ok(!s.picks.staff.includes('<script>'));
  assert.deepEqual(s.picks.clerk, []);
  assert.equal(s.standee, 'newest');
  assert.equal(s.counter[0].length, SIGN_LINE);
  assert.equal(s.counter[1], 'PAY HERE');
  assert.deepEqual(s.seasons.winter, ['SNOW', '']);
  assert.equal(s.floor.carpet, '/media/0123456789abcdef0123456789abcdef.png');
  assert.equal(s.floor.tile, '');
});

test('a sign keeps the store\'s own words until it has some of its own', () => {
  assert.deepEqual(signLines(['', ''], ['A', 'B']), ['A', 'B']);
  assert.deepEqual(signLines(['HELLO', ''], ['A', 'B']), ['HELLO']);
});

test('the standee: newest, most viewed, or the first staff pick', () => {
  const videos = [
    { id: 'a', publishedAt: '2026-01-01', views: 50 },
    { id: 'b', publishedAt: '2026-03-01', views: 10 },
    { id: 'c', publishedAt: '2026-02-01', views: 900 },
  ];
  assert.equal(standeePick(videos, storeSettings({})).video.id, 'b');
  assert.equal(standeePick(videos, storeSettings({ standee: 'popular' })).video.id, 'c');
  assert.equal(standeePick(videos, storeSettings({ standee: 'popular' })).flag, 'MOST POPULAR');
  assert.equal(standeePick(videos.map(({ views: _views, ...v }) => v), storeSettings({ standee: 'popular' })).video.id, 'b'); // (no counts: the newest)
  assert.equal(standeePick(videos, storeSettings({ standee: 'staff', picks: { staff: ['gone', 'a'] } })).video.id, 'a');
  assert.equal(standeePick(videos, storeSettings({ standee: 'staff' })).flag, 'NEWEST RELEASE');
});

test('endcaps take their picks, in turn; the rest stay as they were', () => {
  const catalog = catalogOf(400, 6);
  const before = planStore(catalog);
  const [a, b] = catalog.videos;
  const after = planStore(catalog, { picks: { staff: [a.id, b.id], mustSee: ['not-a-tape'] } });
  const staff = after.endcapSections.filter((s) => s.label === 'Staff Pick');
  assert.ok(staff.length >= 1);
  staff.forEach((s, i) => assert.equal(s.items[0].id, [a.id, b.id][i % 2]));
  // (a pick that isn't in the store: the random one, as before)
  const must = (p) => p.endcapSections.filter((s) => s.label === 'Must See').map((s) => s.items[0].id);
  assert.deepEqual(must(after), must(before));
  assert.equal(after.slots.length, before.slots.length);
});
