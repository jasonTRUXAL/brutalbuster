// Admin mode's uploaded files, sorted into folders (pure: the Worker and the browser both
// use it). A file's folder is a label, not part of its address: a file is still
// /media/<hash>.<ext> in R2 (so saved content keeps working and the same file uploaded
// twice is still one file). It's recorded when it's uploaded (the upload names where it
// came from: UPLOAD_FOLDERS), and for a file uploaded before folders, or with none, it's
// worked out from what uses it (uses()); anything else is in other/.
//
// uses() is also what stops a file being deleted while anything still needs it.

/** Every folder, and the upload points that put files in it. */
export const FOLDERS = [
  'prizes/models', //           Prizes > a figurine's model
  'prizes/png', //              Prizes > a sticker's or pin's picture
  'artwork/capsule', //         Prizes > a set's capsule machine label
  'artwork/moosedroppings', //  Prizes > a set's Moose Droppings backdrop; Moose Droppings > backdrops
  'artwork/moosedroppings/boards', // Moose Droppings > a board's picture (the board editor)
  'store/carpet', //            Store > Floor > Carpet
  'store/floortiles', //        Store > Floor > Floor tiles
  'store/welcomemat', //        Store > Floor > Welcome mat
  'audio/car', //               Store > Car radio
  'other',
];

/** Where each upload point puts its files (admin-content.js names its kind when it uploads). */
export const UPLOAD_FOLDERS = {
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
};

/** A folder as given (an upload's header, say), if it's one of ours, else ''. */
export const folderName = (v) => {
  const f = String(v ?? '').trim().replace(/^\/+|\/+$/g, '');
  return FOLDERS.includes(f) ? f : '';
};

const FLOOR = { carpet: ['store/carpet', 'Carpet'], tile: ['store/floortiles', 'Floor tiles'], mat: ['store/welcomemat', 'Welcome mat'] };

/**
 * What in a content list (rewards.js's shape: content.js's assemble(), or custom.json)
 * uses which file: [{ file, folder, what }], `what` said for a person ("Snowmoose, a
 * sticker in Winter"). `where` goes after each ("in the draft").
 */
export function uses(custom, where = '') {
  const out = [];
  const add = (file, folder, what) => file && out.push({ file: String(file), folder, what: where ? `${what} (${where})` : what });
  for (const s of custom?.sets || []) {
    add(s.label, 'artwork/capsule', `${s.name}’s capsule machine label`);
    add(s.backsplash, 'artwork/moosedroppings', `${s.name}’s Moose Droppings backdrop`);
    for (const i of s.items || []) {
      const model = s.type === 'figurine' || /\.glb$/i.test(i.file || '');
      add(i.file, model ? 'prizes/models' : 'prizes/png', `${i.name}, a ${s.type || 'prize'} in ${s.name}${i.retired ? ' (retired)' : ''}`);
    }
  }
  for (const b of custom?.backdrops || []) add(b.file, 'artwork/moosedroppings', 'a Moose Droppings backdrop');
  for (const b of custom?.boards || []) add(b.image, 'artwork/moosedroppings/boards', `the board ${b.name}`);
  for (const [k, [folder, name]] of Object.entries(FLOOR)) add(custom?.store?.floor?.[k], folder, `the store’s ${name.toLowerCase()}`);
  for (const t of custom?.radio || []) add(t.file, 'audio/car', `the car radio’s ${[t.artist, t.title].filter(Boolean).join(' – ') || 'song'}`);
  return out;
}

/** A file's folder: the one it was uploaded to, else what uses it says, else other. */
export function folderOf(url, uploaded, used = []) {
  return folderName(uploaded) || used.find((u) => u.file === url)?.folder || 'other';
}

/** "Used by" for a file: the distinct `what`s of the uses that name it. */
export const usedBy = (url, used) => [...new Set(used.filter((u) => u.file === url).map((u) => u.what))];

/**
 * The files list at `path` ('' the top): { folders: [{ name, path, count }], files } —
 * the folders one level down (with how many files are in them, all the way down), then the
 * files right in it. `files`: [{ folder, … }].
 */
export function browse(files, path = '') {
  const pre = path ? `${path}/` : '';
  const folders = new Map();
  const here = [];
  for (const f of files) {
    const folder = f.folder || 'other';
    if (folder === path) here.push(f);
    else if (folder.startsWith(pre)) {
      const name = folder.slice(pre.length).split('/')[0];
      folders.set(name, (folders.get(name) || 0) + 1);
    }
  }
  return {
    folders: [...folders].sort(([a], [b]) => (a === 'other') - (b === 'other') || a.localeCompare(b)).map(([name, count]) => ({ name, path: pre + name, count })),
    files: here,
  };
}
