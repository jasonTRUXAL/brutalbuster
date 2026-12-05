// Admin mode's way to the store's own content (worker/content.js, worker/catalog.js): read
// the live list and the records behind it, change them, upload files and list them, and
// publish staging's content to brutalbuster.com. Each answers { ok, …, error }: never throws.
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

/** Copy staging's list into brutalbuster.com's draft. */
export const publishLive = () => call('publish', asJson('POST', {}));

/** Copy brutalbuster.com's live list over staging's. */
export const pullLive = () => call('pull', asJson('POST', {}));

/** The draft (a store with drafts): 'approve' (it goes live) or 'discard'. */
export const settleDraft = (how) => call(`admin/draft/${how}`, asJson('POST', {}));

/** The staff: { me, everyone, owners: [{ id, name }], staff: [{ id, login, name, role, addedBy, at }] }. */
export const loadStaff = () => call('admin/staff', { cache: 'no-store' });

/** Make a Twitch name an admin or mod (`role`), or (null) take their role away (by `id`). */
export const setStaff = (login, role, id) => (role ? call('admin/staff', asJson('POST', { login, role })) : call(`admin/staff/${encodeURIComponent(id)}`, { method: 'DELETE' }));

/** Upload a File into a folder (media-folders.js's FOLDERS): { url ('/media/…'), name, size, folder }. */
export const uploadFile = (file, folder = '') =>
  call('media', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Folder': folder }, body: file });

/** The uploaded files: { files: [{ url, name, size, at, folder, usedBy }], canDelete }. */
export const listFiles = () => call('media', { cache: 'no-store' });

/** Delete an uploaded file (its '/media/…' url): refused (409, naming them) while anything uses it. */
export const deleteFile = (url) => call(`media/${url.split('/').pop()}`, { method: 'DELETE' });

/** Admin mode's records (worker/catalog.js): everything, with who made and changed what. */
export const loadCatalog = () => call('admin/catalog', { cache: 'no-store' });

/** A change to them: `method` and `path` under api/admin/, e.g. ('POST', 'sets', { name, type }). */
export const change = (method, path, body) => call(`admin/${path}`, method === 'DELETE' ? { method } : asJson(method, body || {}));
