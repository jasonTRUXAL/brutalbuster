// Admin mode's way to the store's live content (worker/content.js): read and save the list,
// upload files and list them, and publish staging's list to brutalbuster.com. Each answers
// { ok, …, error }: never throws.
const API = (path) => new URL(`${import.meta.env.BASE_URL}api/${path}`, location.href);

async function call(path, init = {}) {
  try {
    const res = await fetch(API(path), { credentials: 'same-origin', ...init });
    const body = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...body } : { ok: false, status: res.status, error: body.error || `Couldn’t (${res.status})` };
  } catch {
    return { ok: false, error: 'Couldn’t reach the store' };
  }
}

const asJson = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** The live list: { custom, version, edit, publish }. */
export const loadLive = () => call('custom', { cache: 'no-store' });

/** Save the whole list over `version`: { version, custom (tidied), problems }. */
export const saveLive = (custom, version) => call('custom', asJson('PUT', { custom, version }));

/** Copy staging's list to brutalbuster.com. */
export const publishLive = () => call('publish', asJson('POST', {}));

/** Upload a File: { url ('/media/…'), name, size }. */
export const uploadFile = (file) =>
  call('media', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file });

/** The uploaded files: { files: [{ url, name, size, at }] }. */
export const listFiles = () => call('media', { cache: 'no-store' });
