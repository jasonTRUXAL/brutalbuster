// Your own pictures, prizes, sets, boards and car-radio songs: the store's live list
// (/api/custom: uploaded in admin mode on staging and published, worker/content.js), or
// where there's no API (GitHub Pages, `npm run dev`), the custom.json the site was built
// with (public/custom/: docs/custom.md says what goes where). Anything not named keeps
// what's painted in code, so the store works the same with the list empty.
import { fetchEarly } from './util.js';

// (resolved once, now: holding a tape changes the address to t/<id>/, which would throw
// out relative paths)
const BASE = new URL(`${import.meta.env.BASE_URL}custom/`, location.href);

/**
 * What loadCustom() found: the list's version, and what this visitor may do with it in
 * admin mode (src/roles.js): their role, edit (the content), drafts (this store's changes
 * are a draft first), approve (the draft), publish (staging's content to brutalbuster.com's
 * draft); draft: true if this is the draft (staff, with ?draft in the address).
 */
export const live = { version: 0, role: null, edit: false, drafts: false, approve: false, publish: false, draft: false };

/** The list, or {} if there isn't one (or it doesn't parse). */
export async function loadCustom() {
  try {
    const r = await fetchEarly(new URL(`${import.meta.env.BASE_URL}api/custom${new URLSearchParams(location.search).has('draft') ? '?draft' : ''}`, location.href), { cache: 'no-store', credentials: 'same-origin' });
    // (a static host answers with a 404, or with the store's own page)
    if (r.ok && (r.headers.get('Content-Type') || '').includes('application/json')) {
      const j = await r.json();
      Object.assign(live, { version: j.version, role: j.role || null, edit: Boolean(j.edit), drafts: Boolean(j.drafts), approve: Boolean(j.approve), publish: Boolean(j.publish), draft: Boolean(j.draft) });
      return j.custom || {};
    }
  } catch {
    // (no API: the file)
  }
  try {
    const r = await fetch(new URL('custom.json', BASE), { cache: 'no-cache' });
    if (!r.ok) return {};
    return await r.json();
  } catch (err) {
    console.warn(`[custom] custom.json: ${err.message}`);
    return {};
  }
}

/** A file named in the manifest, as a full URL (or null for none). */
export const customUrl = (file) => (file ? new URL(file, BASE).href : null);

/** An image, or null if it won't load. */
export function loadImage(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn(`[custom] couldn't load ${url}`);
      resolve(null);
    };
    img.src = url;
  });
}

/** Draw `img` to fill a w×h box at (x, y), cropping whatever doesn't fit (like CSS's cover). */
export function drawCover(ctx, img, x, y, w, h) {
  const k = Math.max(w / img.width, h / img.height);
  const sw = w / k;
  const sh = h / k;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
