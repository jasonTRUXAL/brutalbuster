// What can be uploaded for the store's own content (worker/content.js keeps the files,
// admin mode prepares them): which kinds of file, how big, and what pictures are made into
// and models may weigh. Pure: the browser and the Worker share it.

/** The kinds of file that can be uploaded: by extension, their type and size limit. */
export const MEDIA = {
  png: { type: 'image/png', max: 5e6 },
  jpg: { type: 'image/jpeg', max: 5e6 },
  jpeg: { type: 'image/jpeg', max: 5e6 },
  webp: { type: 'image/webp', max: 5e6 },
  glb: { type: 'model/gltf-binary', max: 10e6 },
  mp3: { type: 'audio/mpeg', max: 20e6 },
};

const ascii = (bytes, at, text) => [...text].every((ch, i) => bytes[at + i] === ch.charCodeAt(0));

/** True if a file's first bytes are what its extension says (a PNG starts \x89PNG…). */
export function sniff(bytes, ext) {
  const b = bytes;
  switch (ext) {
    case 'png':
      return b[0] === 0x89 && ascii(b, 1, 'PNG');
    case 'jpg':
    case 'jpeg':
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case 'webp':
      return ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP');
    case 'glb':
      return ascii(b, 0, 'glTF');
    case 'mp3':
      // (an ID3 tag, or straight into an MPEG audio frame)
      return ascii(b, 0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    default:
      return false;
  }
}

/** A file's extension, lower case, if it's one that can be uploaded (else null). */
export function mediaExt(name) {
  const ext = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return ext && MEDIA[ext] ? ext : null;
}

/** How often a Moose Droppings backdrop comes up, against the others (rewards.js backdropFor). */
export const FREQUENCIES = ['more', 'normal', 'less', 'rare'];
export const FREQUENCY_NAMES = { more: 'More often', normal: 'Normal', less: 'Less often', rare: 'Rare' };

/**
 * What each kind of picture is made into before it's uploaded (admin mode resizes it in the
 * browser): its size in pixels, and how: `cover` crops to fill exactly, `fit` keeps all of
 * it within (a prize's see-through background stays). `min`: smaller than this looks soft.
 */
export const PICTURES = {
  label: { w: 512, h: 736, mode: 'cover', min: [384, 552], what: 'Capsule machine label', ratio: 'about 7:10, portrait' },
  backsplash: { w: 832, h: 784, mode: 'cover', min: [624, 588], what: 'Moose Droppings backdrop', ratio: 'nearly square (about 1.06:1)' },
  prize: { w: 1024, h: 1024, mode: 'fit', min: [256, 256], what: 'Sticker or pin', ratio: 'square-ish, with a see-through background' },
  // the floor (admin mode's Store tab): patterns that repeat edge to edge
  carpet: { w: 512, h: 512, mode: 'cover', min: [256, 256], what: 'Carpet', ratio: 'square: one repeat is 2 m of carpet' },
  tile: { w: 256, h: 256, mode: 'cover', min: [128, 128], what: 'Floor tiles', ratio: 'square: repeats every 60 cm (the store’s own is four tiles)' },
  mat: { w: 768, h: 480, mode: 'cover', min: [384, 240], what: 'Welcome mat', ratio: '8:5, landscape (reads the right way up as you come in the door)' },
};

/**
 * The most a figurine's model may ask of the store (prize-models.js shows it on a little
 * base, and in your car: one too heavy slows everything). Checked in the browser before
 * it's uploaded (admin.js).
 */
export const MODEL_LIMITS = { triangles: 20000, texture: 2048, meshes: 24, bytes: 4e6 };

/**
 * A figurine's turn, as it's kept: whole degrees about its upright axis, 0 to 359 (anything
 * else, or nothing, is 0). Set in admin mode to face an uploaded model forwards.
 */
export function turnOf(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
}
