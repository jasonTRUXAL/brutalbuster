// Admin mode's files in folders (src/media-folders.js): where each upload point puts its
// files, how a file uploaded before folders is sorted by what uses it, and what uses a file
// (which is what stops it being deleted).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOLDERS, UPLOAD_FOLDERS, browse, folderName, folderOf, usedBy, uses } from '../../src/media-folders.js';
import { PICTURES } from '../../src/custom-check.js';
import { FLOORS } from '../../src/store-settings.js';

const f = (c, ext = 'png') => `/media/${c.repeat(32)}.${ext}`;

test('every upload point has a folder, and every folder is a real one', () => {
  assert.deepEqual(UPLOAD_FOLDERS, {
    figurine: 'prizes/models',
    prize: 'prizes/png',
    label: 'artwork/capsule',
    backsplash: 'artwork/moosedroppings',
    backdrop: 'artwork/moosedroppings',
    board: 'artwork/moosedroppings/boards',
    carpet: 'store/carpet',
    tile: 'store/floortiles',
    mat: 'store/welcomemat',
    song: 'audio/car',
  });
  for (const folder of Object.values(UPLOAD_FOLDERS)) assert.ok(FOLDERS.includes(folder), folder);
  for (const kind of Object.keys(PICTURES)) assert.ok(UPLOAD_FOLDERS[kind], `picture kind ${kind}`);
  for (const [k] of FLOORS) assert.ok(UPLOAD_FOLDERS[k], `floor ${k}`);
  assert.ok(FOLDERS.includes('other'));
});

test('a folder from an upload is one of ours or nothing', () => {
  assert.equal(folderName('prizes/png'), 'prizes/png');
  assert.equal(folderName('/audio/car/'), 'audio/car');
  for (const bad of ['', null, undefined, 'prizes', '../secrets', 'prizes/png/../x', 'PRIZES/PNG']) assert.equal(folderName(bad), '', String(bad));
});

const custom = {
  sets: [
    { id: 'w', name: 'Winter', type: 'sticker', label: f('1'), backsplash: f('2'), items: [{ id: 's', name: 'Snowmoose', file: f('3') }, { id: 'o', name: 'Old', file: f('4'), retired: true }] },
    { id: 'z', name: 'Wizards', type: 'figurine', label: '', items: [{ id: 'm', name: 'Merlin', file: f('5', 'glb') }] },
  ],
  backdrops: [{ id: 'b', file: f('6'), frequency: 'normal' }],
  boards: [{ id: 'x', name: 'Xmas', image: f('7'), pins: [] }, { id: 'y', name: 'Plain', image: '', pins: [] }],
  store: { floor: { carpet: f('8'), tile: '', mat: f('9') } },
  radio: [{ file: f('a', 'mp3'), artist: 'Car', title: 'Night Drive' }, { file: f('a', 'mp3') }],
};

test('what uses which file, said for a person, with its folder', () => {
  const u = uses(custom);
  const folder = (file) => folderOf(file, '', u);
  assert.deepEqual(
    ['1', '2', '3', '4', ['5', 'glb'], '6', '7', '8', '9', ['a', 'mp3']].map((c) => folder(Array.isArray(c) ? f(...c) : f(c))),
    ['artwork/capsule', 'artwork/moosedroppings', 'prizes/png', 'prizes/png', 'prizes/models', 'artwork/moosedroppings', 'artwork/moosedroppings/boards', 'store/carpet', 'store/welcomemat', 'audio/car'],
  );
  assert.deepEqual(usedBy(f('3'), u), ['Snowmoose, a sticker in Winter']);
  assert.deepEqual(usedBy(f('4'), u), ['Old, a sticker in Winter (retired)'], 'a retired prize still counts: players hold it');
  assert.deepEqual(usedBy(f('a', 'mp3'), u), ['the car radio’s Car – Night Drive', 'the car radio’s song']);
  assert.deepEqual(usedBy(f('b'), u), [], 'nothing uses it');
  assert.equal(u.filter((x) => !x.file).length, 0, 'empty fields aren’t uses');
  assert.deepEqual(usedBy(f('3'), uses(custom, 'in the draft')), ['Snowmoose, a sticker in Winter (in the draft)']);
  assert.deepEqual(uses({}), []);
  assert.deepEqual(uses(null), []);
});

test('a file’s folder: where it was uploaded to, else what uses it, else other', () => {
  const u = uses(custom);
  assert.equal(folderOf(f('3'), 'store/carpet', u), 'store/carpet', 'the upload’s own folder wins');
  assert.equal(folderOf(f('3'), 'nonsense', u), 'prizes/png');
  assert.equal(folderOf(f('b'), undefined, u), 'other');
});

test('browsing: the folders one level down, with counts, then the files right there', () => {
  const files = [
    { url: 1, folder: 'prizes/png' },
    { url: 2, folder: 'prizes/png' },
    { url: 3, folder: 'prizes/models' },
    { url: 4, folder: 'artwork/moosedroppings' },
    { url: 5, folder: 'artwork/moosedroppings/boards' },
    { url: 6, folder: 'other' },
    { url: 7 },
  ];
  const top = browse(files);
  assert.deepEqual(top.folders.map((d) => [d.path, d.count]), [['artwork', 2], ['prizes', 3], ['other', 2]], 'other last');
  assert.deepEqual(top.files, []);
  assert.deepEqual(browse(files, 'prizes').folders.map((d) => d.path), ['prizes/models', 'prizes/png']);
  const md = browse(files, 'artwork/moosedroppings');
  assert.deepEqual([md.folders.map((d) => d.path), md.files.map((x) => x.url)], [['artwork/moosedroppings/boards'], [4]]);
  assert.deepEqual(browse(files, 'other').files.map((x) => x.url), [6, 7]);
  assert.deepEqual(browse(files, 'prizes/p').folders, [], 'a folder isn’t the start of another’s name');
});
