// Your own pictures, prizes, boards and car-radio songs, from files uploaded to public/custom/ and named in
// public/custom/custom.json (docs/custom.md says what goes where). Anything not named
// keeps what's painted in code, so the store works the same with the file empty.
// The site is static: "uploading" is adding the files to that folder on GitHub (Add file →
// Upload files), and the next deploy puts them in the store. Admin mode (?admin) helps
// make them.
import { fetchEarly } from './util.js';

// (resolved once, now: holding a tape changes the address to t/<id>/, which would throw
// out relative paths)
const BASE = new URL(`${import.meta.env.BASE_URL}custom/`, location.href);

/** The manifest, or {} if there isn't one (or it doesn't parse). */
export async function loadCustom() {
  try {
    const r = await fetchEarly(new URL('custom.json', BASE), { cache: 'no-cache' });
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
