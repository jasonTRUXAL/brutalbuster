// What's where in a video's thumbnail, worked out from a small greyscale copy, so a cover
// can be laid out around it: where the detail is (so a crop keeps it), and whether a
// band of big lettering runs across the top (most of the main channel's thumbnails
// lead with one: BRUTALMOOSE, BRUTALFOODS…), which a sideways sleeve turns into its spine.
// It sees edges, not words, so it's a good guess, not a reading. Pure: tested in Node.
import { COVER_LAYOUTS } from './catalog-schema.js';

/** How finely the detail is measured across. */
export const BINS = 32;

/**
 * `lum`: brightness 0–255, `W` × `H`, row by row; `box`: the picture inside any black
 * bars, `{ x0, y0, x1, y1 }` (x1, y1 exclusive); `aspect`: that picture's real width over
 * its height. Returns `{ banner, cols, aspect }`: `banner`, the fraction of the height
 * the channel's banner across the top reaches down to (0 if there isn't one), and `cols`,
 * how the detail in the picture under it is spread across (it sums to 1).
 */
export function lookAt(lum, W, H, box = { x0: 0, y0: 0, x1: W, y1: H }, aspect = 16 / 9) {
  const { x0, y0 } = box;
  const w = box.x1 - x0;
  const h = box.y1 - y0;
  const banner = findBanner(lum, W, box);
  // the detail (how much the brightness changes from pixel to pixel), in the picture
  // under the banner
  const top = Math.round(banner * h);
  const cols = new Array(BINS).fill(0);
  let total = 0;
  for (let y = top; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = (y0 + y) * W + x0 + x;
      const e = Math.abs(lum[i + 1] - lum[i]) + Math.abs(lum[i + W] - lum[i]);
      cols[Math.floor((x * BINS) / w)] += e;
      total += e;
    }
  }
  return { banner, cols: cols.map((e) => (total ? e / total : 1 / BINS)), aspect };
}

// The channel's banner: a dark strip across the top with big light lettering on it. Its
// rows are nearly all dark or light (two-tone, not a photo's in-betweens), with plenty of
// light; it starts at the top and ends where the picture starts.
const DARK = 80;
const LETTERS_DEEP = 0.17; // (the main channel's banner: 0.16–0.17 of the height, measured)
const LIGHT = 150;

function findBanner(lum, W, box) {
  const { x0, y0 } = box;
  const w = box.x1 - x0;
  const h = box.y1 - y0;
  const kind = (y) => {
    let dark = 0;
    let light = 0;
    for (let x = 0; x < w; x++) {
      const l = lum[(y0 + y) * W + x0 + x];
      if (l < DARK) dark++;
      else if (l > LIGHT) light++;
    }
    dark /= w;
    light /= w;
    if (light >= 0.3 && dark >= 0.15 && 1 - dark - light <= 0.22) return 'letters';
    if (dark >= 0.6) return 'dark'; // (the strip's margins, above and below the lettering)
    return 'picture';
  };
  // the strip's top margin, then the lettering (a stray row in it is allowed: a crossbar),
  // then its bottom margin; the picture starts after that
  let y = 0;
  while (y < h * 0.08 && kind(y) === 'dark') y++;
  const start = y;
  let end = y;
  while (y < h * 0.3) {
    if (kind(y) === 'letters') end = ++y;
    else if (y + 1 < h && kind(y + 1) === 'letters' && y > start) y++;
    else break;
  }
  const lettered = end - start;
  if (lettered < h * 0.08 || lettered > h * 0.25) return 0;
  y = end;
  while (y < end + h * 0.1 && kind(y) === 'dark') y++;
  // The lettering's always about this deep. Where the found rows stop short, the letters
  // run on over the picture (two-tone no longer), so the banner's taken to reach this far.
  return Math.max(y / h, LETTERS_DEEP);
}

/**
 * Where a window `frac` of the way across (0–1) keeps the most detail: the fraction of
 * the spare width to its left (0 = flush left, 0.5 = centred), and how much of the
 * detail it keeps.
 */
export function aim(spread, frac) {
  if (frac >= 1 || !spread) return { at: 0.5, kept: 1 };
  const n = spread.length;
  const span = frac * n;
  let best = { at: 0.5, kept: kept(spread, (n - span) / 2, span) };
  // (centre first, and only moved off it for a clear gain: a dead-centre crop of a busy
  // picture is fine)
  const steps = 24;
  for (let k = 0; k <= steps; k++) {
    const start = ((n - span) * k) / steps;
    const got = kept(spread, start, span);
    if (got > best.kept + 0.04) best = { at: k / steps, kept: got };
  }
  return best;
}

function kept(spread, start, span) {
  let sum = 0;
  for (let k = 0; k < spread.length; k++) {
    const overlap = Math.min(k + 1, start + span) - Math.max(k, start);
    if (overlap > 0) sum += spread[k] * overlap;
  }
  return sum;
}

// ---------------------------------------------------------------- choosing a layout

/** Every cover layout (covers.js draws them); the upright ones, in the order a tape's seed picks from. */
export const LAYOUTS = COVER_LAYOUTS;
const UPRIGHT = ['classic', 'bleed', 'block', 'chrome'];

/** Each upright layout's picture box on the 160 × 280 design grid: width, height. */
export const PICTURE_BOX = { classic: [144, 148], bleed: [160, 280], block: [116, 104], chrome: [136, 108] };

/**
 * How a picture fits an upright layout's box: the banner (if any) goes across its top as
 * a masthead, `mast` deep (on the design grid), and the picture under it is cropped to
 * `frac` of its width, the crop `at` (0 = flush left, 0.5 = centred), keeping `kept` of
 * its detail.
 */
export function fitPicture(look, layout) {
  const [bw, bh] = PICTURE_BOX[layout];
  const mast = look.banner ? (bw * look.banner) / look.aspect : 0;
  const picAspect = look.aspect / (1 - look.banner);
  const frac = bw / (bh - mast) / picAspect;
  return { mast, frac, ...aim(look.cols, frac) };
}

// A thumbnail's detail is "in one place" when the best crop for the boxed layout keeps at
// least this much more of it than a crop that size would on average (an evenly busy
// picture keeps only its share). Measured on the live store: about a quarter of the main
// channel's thumbnails (a game's box, a face, a title card); the rest are busy edge to
// edge, collages of products and screenshots.
const IN_ONE_PLACE = 0.12;
const BLEED_KEEPS = 0.42; // the full-bleed layout shows a third of the width: only if that third holds this much

/** How much more of the detail `layout`'s best crop keeps than its share. */
export function gain(look, layout) {
  const f = fitPicture(look, layout);
  return f.kept - f.frac;
}

/**
 * The layout for a tape: `pinned` if it names one (catalog.overrides.json's `cover`).
 * A thumbnail led by the channel's banner goes sideways (the whole picture, the banner
 * down its spine), unless its detail is in one place: then it's upright, cropped to that,
 * with the banner as a masthead. Any other is upright, as its seed picks (full-bleed only
 * if its third of the picture holds enough). Without a thumbnail (`look` null), the seed
 * alone.
 */
export function chooseLayout(look, seed, pinned) {
  if (LAYOUTS.includes(pinned)) return pinned;
  if (look?.banner) {
    if (gain(look, 'classic') < IN_ONE_PLACE) return 'sideways';
    const framed = ['classic', 'block', 'chrome']; // (full-bleed's too narrow under a masthead)
    return framed[seed % framed.length];
  }
  const first = seed % UPRIGHT.length;
  for (let k = 0; k < UPRIGHT.length; k++) {
    const layout = UPRIGHT[(first + k) % UPRIGHT.length];
    if (layout !== 'bleed' || !look || fitPicture(look, 'bleed').kept >= BLEED_KEEPS) return layout;
  }
}
