import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radioTracks, titleFrom, lcdFrame, lcdText, CELLS } from '../../src/radio.js';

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

test('LCD: short words sit in the middle of the cells', () => {
  assert.equal(CELLS % 2, 1);
  assert.equal(lcdFrame('Car', true), '   CAR   ');
  assert.equal(lcdFrame('Car - Night Drive', false), '  MUTED  ');
  assert.equal(lcdFrame('', true), ' '.repeat(CELLS));
});

test('LCD: a long title scrolls in from the right, a cell at a time, and comes round again', () => {
  const t = 'Car - Night Drive';
  assert.equal(lcdFrame(t, true, 0), ' '.repeat(CELLS));
  assert.equal(lcdFrame(t, true, 1), '        C');
  assert.equal(lcdFrame(t, true, CELLS), 'CAR - NIG');
  const loop = t.length + 3;
  assert.equal(lcdFrame(t, true, CELLS + loop), lcdFrame(t, true, CELLS));
  for (let s = 0; s < 60; s++) assert.equal(lcdFrame(t, true, s).length, CELLS);
});

test('LCD: only characters it can draw', () => {
  assert.equal(lcdText('Café ~ä'), 'CAFE ?A');
});
