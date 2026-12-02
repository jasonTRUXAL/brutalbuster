// The store's own content, live: prize sets and items, how each machine picks its set,
// Moose Droppings boards and backdrops (their tables, migrations/0005; edited by admins in
// admin mode: catalog.js) and the car radio (the `content` row, which also keeps the
// version every change bumps). Assembled here into the one list the game and the economy
// read (rewards.js has its shape); until anything's been saved, a store uses the
// custom.json it was built with. Files are in R2 (MEDIA, one bucket both stores share: a
// file's name is its contents' hash, so the same file is the same object). Publish (on
// staging) copies it all to brutalbuster.com through PROD_DB, a binding only staging has.
//
//   GET  /api/custom        the live list, its version, and what this visitor may do with it
//   POST /api/publish       staging's content to brutalbuster.com (admins, on staging)
//   POST /api/media         upload a file (admins): its bytes, named by X-File-Name
//   GET  /api/media         the uploaded files (admins)
//   GET  /media/<file>      an uploaded file (anyone)
import { MEDIA, mediaExt, sniff } from '../src/custom-check.js';
import { json } from './http.js';
import { isAdmin } from './economy.js';

const ID = 'custom';
export const TABLES = ['prize_sets', 'prize_items', 'machines', 'boards', 'backdrops'];

/** The version every change bumps (0: nothing saved yet): cheap, for knowing when to read the list again. */
export async function contentVersion(env) {
  const row = await env.DB.prepare('SELECT version FROM content WHERE id = ?').bind(ID).first();
  return row?.version || 0;
}

/** The live list, assembled from a database's tables (`db`: this store's, or brutalbuster.com's). */
export async function assemble(db) {
  const [sets, items, machines, boards, backdrops, misc] = (
    await db.batch([
      db.prepare('SELECT * FROM prize_sets ORDER BY created_at'),
      db.prepare('SELECT * FROM prize_items ORDER BY created_at'),
      db.prepare('SELECT * FROM machines'),
      db.prepare('SELECT * FROM boards ORDER BY created_at'),
      db.prepare('SELECT * FROM backdrops ORDER BY created_at'),
      db.prepare('SELECT body, version FROM content WHERE id = ?').bind(ID),
    ])
  ).map((r) => r.results);
  let body = {};
  try {
    body = JSON.parse(misc[0]?.body || '{}');
  } catch {
    body = {};
  }
  return {
    version: misc[0]?.version || 0,
    custom: {
      sets: sets.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        label: s.label || '',
        backsplash: s.backsplash || '',
        items: items.filter((i) => i.set_id === s.id).map((i) => ({ id: i.id, name: i.name, file: i.file, premium: Boolean(i.premium), retired: Boolean(i.retired_at) })),
      })),
      machines: Object.fromEntries(
        machines.map((m) => [m.id, { mode: m.mode, sets: JSON.parse(m.sets || '[]'), set: m.set_id || '', from: m.from_date || '', until: m.until_date || '', backsplash: Boolean(m.backsplash) }]),
      ),
      boards: boards.map((b) => ({ id: b.id, name: b.name, pins: JSON.parse(b.pins), image: b.image || '', date: b.date || '', rotation: Boolean(b.rotation), checked: true })),
      backdrops: backdrops.map((b) => ({ id: b.id, file: b.file, frequency: b.frequency })),
      radio: Array.isArray(body.radio) ? body.radio : [],
    },
  };
}

/** The live list and its version: this store's, or (version 0) the custom.json built in. */
export async function liveContent(env, url) {
  if (await contentVersion(env)) return assemble(env.DB);
  try {
    const res = await env.ASSETS.fetch(new URL('/custom/custom.json', url));
    return { custom: res.ok ? await res.json() : {}, version: 0 };
  } catch {
    return { custom: {}, version: 0 };
  }
}

export async function getContent(url, env, user) {
  const live = await liveContent(env, url);
  const admin = Boolean(user && isAdmin(env, user) && env.MEDIA);
  return json({ ...live, edit: admin, publish: admin && Boolean(env.PROD_DB) });
}

/**
 * Staging's content to brutalbuster.com: every table replaced, and the version bumped (its
 * Worker reads the list again). A prize staging has deleted outright is taken out of
 * brutalbuster.com's players' collections too (`purge`: catalog.js).
 */
export async function publish(env, user, purge) {
  if (!user || !isAdmin(env, user)) return json({ error: 'Admins only' }, 403);
  if (!env.PROD_DB) return json({ error: 'Publishing is from staging' }, 400);
  // (brutalbuster.com gets these tables with the release that brings this code)
  const ready = await env.PROD_DB.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'prize_items'`).first();
  if (!ready) return json({ error: 'brutalbuster.com can take this once it’s had the release with it in' }, 409);
  const rows = {};
  for (const t of [...TABLES, 'content']) rows[t] = (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results;
  if (!rows.content.length) return json({ error: 'Nothing saved here yet' }, 400);
  const kept = new Set(rows.prize_items.map((i) => i.id));
  const gone = (await env.PROD_DB.prepare('SELECT id FROM prize_items').all()).results.map((r) => r.id).filter((id) => !kept.has(id));
  const before = (await env.PROD_DB.prepare('SELECT version FROM content WHERE id = ?').bind(ID).first())?.version || 0;
  const writes = [];
  for (const t of [...TABLES, 'content']) {
    writes.push(env.PROD_DB.prepare(`DELETE FROM ${t}`));
    for (const row of rows[t]) {
      const cols = Object.keys(row);
      writes.push(env.PROD_DB.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => row[c])));
    }
  }
  // (its version past whatever it had, so its Worker and players see the new list)
  writes.push(env.PROD_DB.prepare('UPDATE content SET version = ? WHERE id = ?').bind(Math.max(before, rows.content[0].version) + 1, ID));
  await env.PROD_DB.batch(writes);
  for (const id of gone) await purge(env.PROD_DB, id);
  return json({ ok: true, removed: gone.length });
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
  headers.set('Access-Control-Allow-Origin', '*'); // (pictures are drawn on canvases, which need it to read them back)
  headers.set('Accept-Ranges', 'bytes');
  if (range && obj.range) {
    const { offset = 0, length = obj.size - offset } = obj.range;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    return new Response(obj.body, { status: 206, headers });
  }
  return new Response(obj.body, { headers });
}
