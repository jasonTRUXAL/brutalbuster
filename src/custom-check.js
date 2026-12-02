// What the store's own content may be: the live list (custom.json's shape: art, prizes,
// sets, boards, radio) that admin mode edits and the Worker keeps (worker/content.js), and
// the files uploaded for it (worker/media.js). Pure: the browser and the Worker share it.
import { prizeContent } from './rewards.js';

/** The kinds of file that can be uploaded: by extension, their type and size limit. */
export const MEDIA = {
  png: { type: 'image/png', max: 5e6 },
  jpg: { type: 'image/jpeg', max: 5e6 },
  jpeg: { type: 'image/jpeg', max: 5e6 },
  webp: { type: 'image/webp', max: 5e6 },
  glb: { type: 'model/gltf-binary', max: 10e6 },
  mp3: { type: 'audio/mpeg', max: 20e6 },
};
export const MAX_CONTENT = 256 * 1024; // characters of JSON for the whole list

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

const text = (v, max) => String(v ?? '').slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The live list, tidied: { custom, problems }. Anything that isn't the right shape is left
 * out; `problems` says what (and what prizes and sets don't add up: rewards.js).
 */
export function checkCustom(raw) {
  const problems = [];
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const gacha = list(r.art?.gacha).slice(0, 4).map((f) => text(f, 300));
  while (gacha.length < 4) gacha.push('');
  const boards = [];
  for (const b of list(r.boards)) {
    if (!DATE.test(b?.date) || !Array.isArray(b.pins)) {
      problems.push(`A board left out: it needs a date and nails`);
      continue;
    }
    boards.push({ date: b.date, name: text(b.name || 'Special', 24), pins: b.pins.slice(0, 600).map((p) => [Number(p?.[0]) || 0, Number(p?.[1]) || 0]), ...(b.checked ? { checked: true } : {}) });
  }
  const radio = list(r.radio)
    .filter((t) => (typeof t === 'string' ? t : t?.file))
    .map((t) => (typeof t === 'string' ? { file: text(t, 300) } : { file: text(t.file, 300), ...(t.artist ? { artist: text(t.artist, 60) } : {}), ...(t.title ? { title: text(t.title, 80) } : {}) }));
  const custom = {
    ...(r.help ? { help: text(r.help, 400) } : {}),
    art: { gacha, droppingsBoard: text(r.art?.droppingsBoard, 300) },
    prizes: list(r.prizes).slice(0, 500),
    sets: list(r.sets).slice(0, 200),
    boards,
    radio,
  };
  problems.push(...prizeContent(custom).problems);
  if (JSON.stringify(custom).length > MAX_CONTENT) return { custom: null, problems: ['That’s too much: keep it under 256 KB'] };
  return { custom, problems };
}
