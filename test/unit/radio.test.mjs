import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radioTracks, titleFrom } from '../../src/radio.js';

const resolve = (f) => `/custom/${f}`;

test('radio tracks: file names or { file, title }, blanks and junk skipped', () => {
  const t = radioTracks(['night-drive_01.mp3', { file: 'b.mp3', artist: ' Car ', title: 'Bee' }, '', { title: 'no file' }, null, 7], resolve);
  assert.deepEqual(t, [
    { url: '/custom/night-drive_01.mp3', artist: '', title: 'Night drive 01' },
    { url: '/custom/b.mp3', artist: 'Car', title: 'Bee' },
  ]);
});

test('radio tracks: no list, no radio', () => {
  assert.deepEqual(radioTracks(undefined, resolve), []);
  assert.deepEqual(radioTracks({}, resolve), []);
});

test('titles from file names', () => {
  assert.equal(titleFrom('songs/slow-rewind.mp3'), 'Slow rewind');
  assert.equal(titleFrom('.mp3'), 'Radio');
});
