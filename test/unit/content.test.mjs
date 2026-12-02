// The store's own content, live (src/custom-check.js): what can be uploaded (a file must
// be what its name says), what the live list may hold, and a board saved from admin mode's
// editor (`checked`) used as it is, by the game and the Worker alike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCustom, mediaExt, sniff, MEDIA } from '../../src/custom-check.js';
import { boardFor, boardOn, boardDays, dateOf, dayNumber, generateBoard } from '../../src/droppings-physics.js';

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

test('the live list: tidied to custom.json\'s shape, with what doesn\'t add up said', () => {
  const { custom, problems } = checkCustom({
    art: { gacha: ['/media/a.png'], droppingsBoard: '/media/b.png', extra: 1 },
    prizes: [{ id: 'dot', name: 'Dot', type: 'sticker', file: '/media/a.png' }],
    sets: [{ id: 'dots', name: 'Dots', machine: 'gacha-1', pieces: ['dot'], premiums: ['nope'] }],
    boards: [{ date: '2026-12-25', name: 'Xmas', pins: [[0.1, 0.2]], checked: true }, { date: 'soon', pins: [] }],
    radio: ['/media/s.mp3', { file: '/media/t.mp3', title: 'T' }, { title: 'no file' }],
    sneaky: '<script>',
  });
  assert.deepEqual(custom.art.gacha, ['/media/a.png', '', '', '']);
  assert.equal(custom.boards.length, 1);
  assert.equal(custom.boards[0].checked, true);
  assert.deepEqual(custom.radio, [{ file: '/media/s.mp3' }, { file: '/media/t.mp3', title: 'T' }]);
  assert.ok(!('sneaky' in custom));
  assert.match(problems.join(' | '), /needs a date/);
  assert.match(problems.join(' | '), /no prize called nope/);
  assert.equal(checkCustom(null).custom.prizes.length, 0);
  assert.equal(checkCustom({ prizes: [{ id: 'x', name: 'x'.repeat(300000) }] }).custom, null, 'too big');
});

test('a board saved from the editor is used as it is, the same in the game and on the server', () => {
  const day = dayNumber(new Date(Date.UTC(2026, 11, 25)));
  const pins = generateBoard(day, 3).pins;
  const mine = [{ date: dateOf(day), name: 'Xmas', pins, checked: true }];
  const game = boardFor(day, mine);
  assert.equal(game.pattern, 'Xmas');
  assert.equal(game.check, undefined, 'not checked again');
  const known = boardDays(day - 1, 3, []); // (worked out before the board was added)
  assert.deepEqual(boardOn(day, mine, known).pins, game.pins);
  assert.deepEqual(boardOn(day, [], known).pins, boardFor(day).pins, 'without it, the day\'s own');
});
