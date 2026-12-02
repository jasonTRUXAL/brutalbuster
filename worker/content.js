// The store's own content, live: the list of art, prizes, sets, boards and radio songs
// (custom.json's shape) kept in D1 (`content`), and the files uploaded for it kept in R2
// (MEDIA, one bucket both stores share: a file's name is its contents' hash, so the same
// file is the same object). Admin mode edits staging's list and uploads files; Publish
// copies staging's list to brutalbuster.com (PROD_DB, a binding only staging has). Until
// a list's been saved, a store uses the custom.json it was built with.
//
//   GET  /api/custom        the live list, its version, and what this visitor may do with it
//   PUT  /api/custom        save it (admins): { custom, version }
//   POST /api/publish       staging's list to brutalbuster.com (admins, on staging)
//   POST /api/media         upload a file (admins): its bytes, named by X-File-Name
//   GET  /api/media         the uploaded files (admins)
//   GET  /media/<file>      an uploaded file (anyone)
import { checkCustom, MEDIA, mediaExt, sniff } from '../src/custom-check.js';
import { json } from './http.js';
import { isAdmin } from './economy.js';

const ID = 'custom';

/** The live list and its version: the saved one, or (version 0) the custom.json built in. */
export async function liveContent(env, url) {
  const row = await env.DB.prepare('SELECT body, version FROM content WHERE id = ?').bind(ID).first();
  if (row) return { custom: JSON.parse(row.body), version: row.version };
  try {
    const res = await env.ASSETS.fetch(new URL('/custom/custom.json', url));
    return { custom: res.ok ? await res.json() : {}, version: 0 };
  } catch {
    return { custom: {}, version: 0 };
  }
}

/** Just the version (0: none saved yet): cheap, for knowing when to read the list again. */
export async function contentVersion(env) {
  const row = await env.DB.prepare('SELECT version FROM content WHERE id = ?').bind(ID).first();
  return row?.version || 0;
}

export async function getContent(url, env, user) {
  const live = await liveContent(env, url);
  const admin = Boolean(user && isAdmin(env, user) && env.MEDIA);
  return json({ ...live, edit: admin, publish: admin && Boolean(env.PROD_DB) });
}

export async function putContent(request, env, user) {
  if (!user || !isAdmin(env, user)) return json({ error: 'Admins only' }, 403);
  const body = await request.json().catch(() => null);
  const { custom, problems } = checkCustom(body?.custom);
  if (!custom) return json({ error: problems[0] }, 400);
  const now = Date.now();
  const version = Number(body.version) || 0;
  // (saved over what it was read as, or not at all: two admins at once)
  const saved = version
    ? await env.DB.prepare('UPDATE content SET body = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ? AND version = ?').bind(JSON.stringify(custom), now, user.id, ID, version).run()
    : await env.DB.prepare('INSERT OR IGNORE INTO content (id, body, version, updated_at, updated_by) VALUES (?, ?, 1, ?, ?)').bind(ID, JSON.stringify(custom), now, user.id).run();
  if (!saved.meta.changes) return json({ error: 'Someone else saved a change first: load it again' }, 409);
  return json({ ok: true, version: version + 1, custom, problems });
}

export async function publish(env, user) {
  if (!user || !isAdmin(env, user)) return json({ error: 'Admins only' }, 403);
  if (!env.PROD_DB) return json({ error: 'Publishing is from staging' }, 400);
  const row = await env.DB.prepare('SELECT body FROM content WHERE id = ?').bind(ID).first();
  if (!row) return json({ error: 'Nothing saved here yet' }, 400);
  const now = Date.now();
  // (brutalbuster.com gets the `content` table with the release that brings this code; until then there's nowhere to put it)
  const ready = await env.PROD_DB.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'content'`).first();
  if (!ready) return json({ error: 'brutalbuster.com can take this once it’s had the release with uploads in it' }, 409);
  await env.PROD_DB.prepare(
    `INSERT INTO content (id, body, version, updated_at, updated_by) VALUES (?, ?, 1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = content.version + 1, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(ID, row.body, now, user.id)
    .run();
  return json({ ok: true });
}

// ------------------------------------------------------------------ files

export async function upload(request, env, user) {
  if (!user || !isAdmin(env, user)) return json({ error: 'Admins only' }, 403);
  if (!env.MEDIA) return json({ error: 'No file storage here' }, 503);
  const name = decodeURIComponent(request.headers.get('X-File-Name') || '').slice(0, 120);
  const ext = mediaExt(name);
  if (!ext) return json({ error: 'PNG, JPG or WebP pictures, GLB models and MP3s only' }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MEDIA[ext].max) return json({ error: `Too big: up to ${MEDIA[ext].max / 1e6} MB for a .${ext}` }, 413);
  if (!sniff(bytes, ext)) return json({ error: `That isn't a .${ext} file inside` }, 415);
  // (named by what's in it: the same file twice is one file, and its address never changes)
  const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = `${hex.slice(0, 32)}.${ext === 'jpeg' ? 'jpg' : ext}`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: MEDIA[ext].type }, customMetadata: { name, by: String(user.id) } });
  return json({ ok: true, url: `/media/${key}`, name, size: bytes.length });
}

export async function listMedia(env, user) {
  if (!user || !isAdmin(env, user)) return json({ error: 'Admins only' }, 403);
  if (!env.MEDIA) return json({ files: [] });
  const files = [];
  let cursor;
  do {
    const page = await env.MEDIA.list({ cursor, include: ['customMetadata'], limit: 1000 });
    for (const o of page.objects) files.push({ url: `/media/${o.key}`, name: o.customMetadata?.name || o.key, size: o.size, at: o.uploaded });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  files.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return json({ files });
}

/** GET /media/<file>: an uploaded file, cached for good (its name is its contents). */
export async function serveMedia(request, url, env) {
  const key = url.pathname.slice('/media/'.length);
  if (!env.MEDIA || !/^[0-9a-f]{32}\.(png|jpg|webp|glb|mp3)$/.test(key)) return new Response('Not found', { status: 404 });
  const range = request.headers.get('Range');
  const obj = await env.MEDIA.get(key, range ? { range: request.headers } : {});
  if (!obj) return new Response('Not found', { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Access-Control-Allow-Origin', '*'); // (pictures are drawn on canvases: covers.js-style pixel reads)
  headers.set('Accept-Ranges', 'bytes');
  if (range && obj.range) {
    const { offset = 0, length = obj.size - offset } = obj.range;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    return new Response(obj.body, { status: 206, headers });
  }
  return new Response(obj.body, { headers });
}
