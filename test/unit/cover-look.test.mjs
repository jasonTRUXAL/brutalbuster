import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAt, aim, fitPicture, gain, chooseLayout, LAYOUTS } from '../../src/cover-look.js';
import { validateCatalog } from '../../src/catalog-schema.js';
import { normalizeCatalog } from '../../src/catalog.js';

// Pictures the size covers.js looks at (96 × 72), made up of brightness 0–255.
const W = 96;
const H = 72;

function noise(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** A picture: `busy(x, y)` says where it's busy (random), the rest is flat grey. */
function picture({ banner = 0, busy = () => true, seed = 1 } = {}) {
  const r = noise(seed);
  const lum = new Uint8Array(W * H);
  const rows = Math.round(banner * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let l;
      if (y < rows) {
        // the banner: a black strip, its top row a margin, with white letters on it
        l = y > 0 && x % 6 < 3 ? 240 : 10;
      } else l = busy(x, y) ? Math.floor(r() * 256) : 120;
      lum[y * W + x] = l;
    }
  }
  return lum;
}

test('finds the banner across the top, and no banner in a busy picture', () => {
  const look = lookAt(picture({ banner: 0.18 }), W, H);
  assert.ok(look.banner >= 0.17 && look.banner <= 0.2, `banner ${look.banner}`);
  assert.equal(lookAt(picture(), W, H).banner, 0);
  // a photo with a bright sky isn't lettering
  const sky = picture({ busy: (x, y) => y > 20 });
  for (let i = 0; i < 20 * W; i++) sky[i] = 200;
  assert.equal(lookAt(sky, W, H).banner, 0);
});

test('a banner whose letters run on over the picture still reaches the lettering\'s usual depth', () => {
  const look = lookAt(picture({ banner: 0.11 }), W, H);
  assert.equal(look.banner, 0.17);
});

test('the detail is measured under the banner, and sums to 1', () => {
  const look = lookAt(picture({ banner: 0.18, busy: (x) => x < 30 }), W, H);
  const sum = look.cols.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(look.cols.slice(0, 9).reduce((a, b) => a + b, 0) > 0.9, 'the left third holds the detail');
});

test('aim: centred for an even picture, moved to where the detail is', () => {
  const even = new Array(32).fill(1 / 32);
  assert.equal(aim(even, 0.5).at, 0.5);
  const left = even.map((_, k) => (k < 8 ? 1 / 8 : 0));
  const a = aim(left, 0.5);
  assert.equal(a.at, 0);
  assert.ok(a.kept > 0.99);
  assert.deepEqual(aim(even, 1), { at: 0.5, kept: 1 });
});

test('fitPicture: the banner becomes a masthead the width of the box', () => {
  const look = { banner: 0.17, cols: new Array(32).fill(1 / 32), aspect: 16 / 9 };
  const f = fitPicture(look, 'classic');
  assert.ok(Math.abs(f.mast - (144 * 0.17) / (16 / 9)) < 1e-9);
  assert.ok(f.frac > 0 && f.frac < 1);
  assert.equal(fitPicture({ ...look, banner: 0 }, 'classic').mast, 0);
});

test('chooseLayout: busy banner thumbnails go sideways; one subject stays upright', () => {
  const busy = lookAt(picture({ banner: 0.18 }), W, H);
  assert.equal(chooseLayout(busy, 7), 'sideways');
  const subject = lookAt(picture({ banner: 0.18, busy: (x) => x > 36 && x < 60 }), W, H);
  assert.ok(gain(subject, 'classic') > 0.12);
  for (let seed = 0; seed < 6; seed++) assert.ok(['classic', 'block', 'chrome'].includes(chooseLayout(subject, seed)));
});

test('chooseLayout: without a banner, the seed picks an upright one (full-bleed only if it keeps enough)', () => {
  const busy = lookAt(picture(), W, H);
  const seen = new Set();
  for (let seed = 0; seed < 8; seed++) seen.add(chooseLayout(busy, seed));
  assert.ok(!seen.has('sideways'));
  assert.ok(!seen.has('bleed'), 'an evenly busy picture loses too much at full bleed');
  const middle = lookAt(picture({ busy: (x) => x > 38 && x < 58 }), W, H);
  assert.equal(chooseLayout(middle, 1), 'bleed');
  // no thumbnail: the seed alone
  assert.equal(chooseLayout(null, 1), 'bleed');
  assert.equal(chooseLayout(null, 4), 'classic');
});

test('chooseLayout: a pinned layout wins; an unknown one is ignored', () => {
  const busy = lookAt(picture({ banner: 0.18 }), W, H);
  for (const layout of LAYOUTS) assert.equal(chooseLayout(busy, 0, layout), layout);
  assert.equal(chooseLayout(busy, 0, 'diagonal'), 'sideways');
});

test('the catalog can pin a cover layout, and rejects one that isn\'t', () => {
  const cat = {
    schemaVersion: 1,
    aisles: [{ id: 'rare-finds', name: 'Rare Finds' }],
    videos: [
      { id: 'a', youtubeId: null, title: 'A', aisle: 'rare-finds', cover: 'sideways' },
      { id: 'b', youtubeId: null, title: 'B', aisle: 'rare-finds' },
    ],
  };
  assert.deepEqual(validateCatalog(cat).errors, []);
  const n = normalizeCatalog(cat);
  assert.equal(n.videos[0].cover, 'sideways');
  assert.equal(n.videos[1].cover, null);
  cat.videos[1].cover = 'diagonal';
  assert.match(validateCatalog(cat).errors.join('\n'), /cover "diagonal"/);
});
