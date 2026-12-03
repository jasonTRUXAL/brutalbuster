// The store's own content (src/custom-check.js, droppings-physics.js): what can be uploaded
// (a file must be what its name says), and a board saved from admin mode's editor (`checked`:
// it only saves boards that pass) used as it is, by the game and the Worker alike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaExt, sniff, MEDIA, PICTURES, MODEL_LIMITS, FREQUENCIES, turnOf } from '../../src/custom-check.js';
import { boardFor, boardOn, boardDays, dateOf, dayNumber, generateBoard } from '../../src/droppings-physics.js';
import { FREQUENCY_WEIGHTS, prizeContent } from '../../src/rewards.js';

const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

test('uploads: pictures, models and songs, and only if they are what they say', () => {
  assert.equal(mediaExt('Moose Pin.PNG'), 'png');
  assert.equal(mediaExt('wizard.glb'), 'glb');
  assert.equal(mediaExt('song.mp3'), 'mp3');
  for (const bad of ['notes.txt', 'page.html', 'script.js', 'img.svg', 'noext', '']) assert.equal(mediaExt(bad), null, bad);
  assert.ok(sniff(bytes([0x89], 'PNG\r\n'), 'png'));
  assert.ok(sniff(bytes([0xff, 0xd8, 0xff, 0xe0]), 'jpg'));
  assert.ok(sniff(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'webp'));
  assert.ok(sniff(bytes('glTF', [2, 0, 0, 0]), 'glb'));
  assert.ok(sniff(bytes('ID3', [4, 0]), 'mp3'));
  assert.ok(sniff(bytes([0xff, 0xfb, 0x90]), 'mp3'));
  assert.equal(sniff(bytes('<html>'), 'png'), false);
  assert.equal(sniff(bytes('<svg '), 'glb'), false);
  assert.ok(MEDIA.glb.max > MEDIA.png.max);
});

test('what pictures are made into, and what a model may weigh', () => {
  assert.deepEqual([PICTURES.label.w, PICTURES.label.h], [512, 736], 'the capsule label the machines paint');
  assert.deepEqual([PICTURES.backsplash.w, PICTURES.backsplash.h], [832, 784], 'the Moose Droppings board picture');
  assert.equal(PICTURES.prize.mode, 'fit', 'a prize keeps its see-through background');
  assert.ok(MODEL_LIMITS.triangles <= 20000);
  assert.deepEqual(Object.keys(FREQUENCY_WEIGHTS), FREQUENCIES);
});

test('a figurine’s turn: whole degrees, 0 to 359, 0 when it’s missing or nonsense; only figurines keep one', () => {
  assert.deepEqual([0, 90, 359, 360, -90, 450, 44.6, '180'].map(turnOf), [0, 90, 359, 0, 270, 90, 45, 180]);
  for (const bad of [undefined, null, '', 'left', NaN, Infinity]) assert.equal(turnOf(bad), 0, String(bad));
  const { prizes } = prizeContent({
    sets: [
      { id: 'figs', name: 'Figs', type: 'figurine', items: [{ id: 'wiz', file: 'wiz.glb', turn: -90 }, { id: 'old', file: 'old.glb' }] },
      { id: 'pins', name: 'Pins', type: 'pin', items: [{ id: 'pin', file: 'pin.png', turn: 90 }] },
    ],
  });
  assert.equal(prizes.get('wiz').turn, 270);
  assert.equal(prizes.get('old').turn, undefined, 'unturned items are as they were');
  assert.equal(prizes.get('pin').turn, undefined, 'a pin doesn’t turn');
});

test('a board saved from the editor is used as it is, the same in the game and on the server', () => {
  const day = dayNumber(new Date(Date.UTC(2026, 11, 25, 20)));
  const pins = generateBoard(day, 3, 'Spiral').pins;
  const mine = [{ id: 'xmas', date: dateOf(day), name: 'Xmas', pins, checked: true, rotation: false }];
  const game = boardFor(day, mine);
  assert.equal(game.pattern, 'Xmas');
  assert.equal(game.check, undefined, 'not checked again');
  const known = boardDays(day - 1, 3, []); // (worked out before the board was added)
  assert.deepEqual(boardOn(day, mine, known).pins, game.pins);
  assert.deepEqual(boardOn(day, [], known).pins, boardFor(day).pins, "without it, the day's own");
  assert.deepEqual(boardOn(day + 1, mine, known).pins, boardFor(day + 1).pins, 'not in the rotation: only on its date');
});
