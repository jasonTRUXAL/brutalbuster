// The store's own content, live: prize sets and items, how each machine picks its set,
// Moose Droppings boards and backdrops (their tables, migrations/0005; edited by staff in
// admin mode: catalog.js) and the car radio (the `content` row, which also keeps the
// version every change bumps). Assembled here into the one list the game and the economy
// read (rewards.js has its shape); until anything's been saved, a store uses the
// custom.json it was built with. Files are in R2 (MEDIA, one bucket both stores share: a
// file's name is its contents' hash, so the same file is the same object).
//
// Drafts (DRAFTS, a var: brutalbuster.com): changes go into a copy of the tables
// (draft_*, migrations/0006), which staff can preview in the store (?draft) and an owner
// or admin approves (it replaces the live tables) or throws away. Staging has no drafts:
// changes there are live there, and Publish copies them all into brutalbuster.com's draft
// through PROD_DB (a binding only staging has); Copy from brutalbuster.com does the reverse,
// from its live tables.
//
//   GET  /api/custom        the live list (?draft: the draft, for staff), its version, and what this visitor may do
//   POST /api/publish       staging's content into brutalbuster.com's draft (owners, admins, on staging)
//   POST /api/pull          brutalbuster.com's live content to staging (owners, admins, on staging)
//   POST /api/media         upload a file (staff): its bytes, named by X-File-Name, its folder X-File-Folder
//   GET  /api/media         the uploaded files (staff), each with its folder and what uses it
//   DELETE /api/media/<file> delete one (owners, admins), if nothing uses it
//   GET  /media/<file>      an uploaded file (anyone)
import { MEDIA, mediaExt, sniff } from '../src/custom-check.js';
import { can } from '../src/roles.js';
import { folderName, folderOf, usedBy, uses } from '../src/media-folders.js';
import { json } from './http.js';
import { roleOf } from './staff.js';

const ID = 'custom';
/** The content's tables and their columns (the draft's are the same, named draft_…). */
export const COLUMNS = {
  prize_sets: ['id', 'name', 'type', 'label', 'backsplash', 'created_by', 'created_at', 'updated_by', 'updated_at'],
  prize_items: ['id', 'set_id', 'name', 'file', 'premium', 'turn', 'retired_at', 'retired_by', 'created_by', 'created_at', 'updated_by', 'updated_at'],
  machines: ['id', 'mode', 'sets', 'set_id', 'from_date', 'until_date', 'backsplash', 'updated_by', 'updated_at'],
  boards: ['id', 'name', 'pins', 'image', 'date', 'rotation', 'created_by', 'created_at', 'updated_by', 'updated_at'],
  backdrops: ['id', 'file', 'frequency', 'created_by', 'created_at', 'updated_by', 'updated_at'],
};
export const TABLES = Object.keys(COLUMNS);
/** The tables' names: the live ones (''), or the draft's ('draft_'). */
export const tables = (prefix = '') => Object.fromEntries([...TABLES, 'content'].map((t) => [t, prefix + t]));

/** The version every change bumps (0: nothing saved yet): cheap, for knowing when to read the list again. */
export async function contentVersion(env) {
  const row = await env.DB.prepare('SELECT version FROM content WHERE id = ?').bind(ID).first();
  return row?.version || 0;
}

/** The draft's row ({ version, based_on, started_by, started_at, updated_by, updated_at }), or null: none, or no draft tables yet. */
export const draftRow = (db) => db.prepare('SELECT * FROM draft_content WHERE id = ?').bind(ID).first().catch(() => null);

/** The list, assembled from a database's tables (`db`: this store's, or brutalbuster.com's; `prefix`: 'draft_' for the draft). */
export async function assemble(db, prefix = '') {
  const T = tables(prefix);
  const [sets, items, machines, boards, backdrops, misc] = (
    await db.batch([
      db.prepare(`SELECT * FROM ${T.prize_sets} ORDER BY created_at`),
      db.prepare(`SELECT * FROM ${T.prize_items} ORDER BY created_at`),
      db.prepare(`SELECT * FROM ${T.machines}`),
      db.prepare(`SELECT * FROM ${T.boards} ORDER BY created_at`),
      db.prepare(`SELECT * FROM ${T.backdrops} ORDER BY created_at`),
      db.prepare(`SELECT body, version FROM ${T.content} WHERE id = ?`).bind(ID),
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
        items: items.filter((i) => i.set_id === s.id).map((i) => ({ id: i.id, name: i.name, file: i.file, premium: Boolean(i.premium), turn: i.turn || 0, retired: Boolean(i.retired_at) })),
      })),
      machines: Object.fromEntries(
        machines.map((m) => [m.id, { mode: m.mode, sets: JSON.parse(m.sets || '[]'), set: m.set_id || '', from: m.from_date || '', until: m.until_date || '', backsplash: Boolean(m.backsplash) }]),
      ),
      boards: boards.map((b) => ({ id: b.id, name: b.name, pins: JSON.parse(b.pins), image: b.image || '', date: b.date || '', rotation: Boolean(b.rotation), checked: true })),
      backdrops: backdrops.map((b) => ({ id: b.id, file: b.file, frequency: b.frequency })),
      radio: Array.isArray(body.radio) ? body.radio : [],
      store: body.store && typeof body.store === 'object' ? body.store : {},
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
  const role = await roleOf(env, user);
  const edit = can(role, 'content') && Boolean(env.MEDIA);
  const drafts = Boolean(env.DRAFTS);
  // (staff previewing the draft: the store built from it, in their browser only)
  const draft = edit && drafts && url.searchParams.has('draft') && (await draftRow(env.DB));
  const list = draft ? { ...(await assemble(env.DB, 'draft_')), draft: true } : await liveContent(env, url);
  const staging = Boolean(env.PROD_DB);
  return json({ ...list, role, edit, drafts, approve: edit && drafts && can(role, 'approve'), publish: edit && staging && can(role, 'approve') });
}

/**
 * Copy one database's rows to another's (or the same one's), table for table: `from` and
 * `to` are { db, prefix }. Returns the statements (to run as one batch) and the rows read.
 */
export async function copyContent(from, to) {
  const A = tables(from.prefix);
  const B = tables(to.prefix);
  // (emptied children first, filled parents first: an item points at its set)
  const writes = [...TABLES].reverse().map((t) => to.db.prepare(`DELETE FROM ${B[t]}`));
  const rows = {};
  for (const t of TABLES) {
    const cols = COLUMNS[t].join(', ');
    if (from.db === to.db) {
      writes.push(to.db.prepare(`INSERT INTO ${B[t]} (${cols}) SELECT ${cols} FROM ${A[t]}`));
      continue;
    }
    rows[t] = (await from.db.prepare(`SELECT ${cols} FROM ${A[t]}`).all()).results;
    for (const row of rows[t]) writes.push(to.db.prepare(`INSERT INTO ${B[t]} (${cols}) VALUES (${COLUMNS[t].map(() => '?').join(', ')})`).bind(...COLUMNS[t].map((c) => row[c] ?? null)));
  }
  return { writes, rows };
}

// (and the newest column: a figurine's turn, migrations/0007)
const ready = async (db) =>
  Boolean(await db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'draft_content'`).first()) &&
  Boolean(await db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').bind('draft_prize_items', 'turn').first());

/**
 * Staging's content into brutalbuster.com's draft (over whatever draft it had), for an
 * owner or admin there to approve. Players see nothing till then.
 */
export async function publish(env, user) {
  if (!can(await roleOf(env, user), 'approve')) return json({ error: 'Owners and admins only' }, 403);
  if (!env.PROD_DB) return json({ error: 'Publishing is from staging' }, 400);
  // (brutalbuster.com gets the draft tables with the release that brings this code)
  if (!(await ready(env.PROD_DB))) return json({ error: 'brutalbuster.com can take this once it’s had the release with it in' }, 409);
  const misc = await env.DB.prepare('SELECT body FROM content WHERE id = ?').bind(ID).first();
  if (!misc) return json({ error: 'Nothing saved here yet' }, 400);
  const { writes } = await copyContent({ db: env.DB, prefix: '' }, { db: env.PROD_DB, prefix: 'draft_' });
  const live = (await env.PROD_DB.prepare('SELECT version FROM content WHERE id = ?').bind(ID).first())?.version || 0;
  const now = Date.now();
  const by = String(user.id);
  writes.push(
    env.PROD_DB.prepare('DELETE FROM draft_content'),
    env.PROD_DB.prepare('INSERT INTO draft_content (id, body, version, updated_at, updated_by, started_by, started_at, based_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(ID, misc.body, live + 1, now, by, by, now, live),
    env.PROD_DB.prepare(`INSERT INTO draft_log (at, by, action, started_by, changes) VALUES (?, ?, 'published', ?, 1)`).bind(now, by, by),
  );
  await env.PROD_DB.batch(writes);
  return json({ ok: true });
}

/** brutalbuster.com's live content to staging (over staging's), to work from what players have. */
export async function pull(env, user) {
  if (!can(await roleOf(env, user), 'approve')) return json({ error: 'Owners and admins only' }, 403);
  if (!env.PROD_DB) return json({ error: 'Copying is to staging' }, 400);
  if (!(await ready(env.PROD_DB))) return json({ error: 'brutalbuster.com needs the release with this in first' }, 409);
  const misc = await env.PROD_DB.prepare('SELECT body FROM content WHERE id = ?').bind(ID).first();
  if (!misc) return json({ error: 'brutalbuster.com has nothing saved yet' }, 400);
  const { writes } = await copyContent({ db: env.PROD_DB, prefix: '' }, { db: env.DB, prefix: '' });
  const now = Date.now();
  writes.push(
    env.DB.prepare(`INSERT INTO content (id, body, version, updated_at, updated_by) VALUES (?, ?, 1, ?, ?)
                    ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = content.version + 1, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(ID, misc.body, now, String(user.id)),
  );
  await env.DB.batch(writes);
  return json({ ok: true });
}

// ------------------------------------------------------------------ files

export async function upload(request, env, user) {
  if (!can(await roleOf(env, user), 'content')) return json({ error: 'Staff only' }, 403);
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
  // (its folder, media-folders.js: a label kept with it, not part of its address)
  const folder = folderName(request.headers.get('X-File-Folder'));
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: MEDIA[ext].type }, customMetadata: { name, by: String(user.id), ...(folder ? { folder } : {}) } });
  return json({ ok: true, url: `/media/${key}`, name, size: bytes.length, folder: folder || 'other' });
}

/**
 * Everything that uses a file, in any content that can reach it (media-folders.js's
 * uses()): this store's live list and draft, and on staging brutalbuster.com's too (both
 * stores share the files). Not staging's content when this is brutalbuster.com: it can't
 * see staging's database.
 */
export async function mediaUses(env, url) {
  const out = [];
  const draft = async (db, where) => {
    if (await draftRow(db)) out.push(...uses((await assemble(db, 'draft_')).custom, where));
  };
  out.push(...uses((await liveContent(env, url)).custom));
  await draft(env.DB, 'in the draft');
  if (env.PROD_DB) {
    const live = (await env.PROD_DB.prepare('SELECT version FROM content WHERE id = ?').bind(ID).first().catch(() => null))?.version;
    if (live) out.push(...uses((await assemble(env.PROD_DB)).custom, 'on brutalbuster.com'));
    await draft(env.PROD_DB, 'in brutalbuster.com’s draft');
  }
  return out;
}

export async function listMedia(env, user, url) {
  const role = await roleOf(env, user);
  if (!can(role, 'content')) return json({ error: 'Staff only' }, 403);
  if (!env.MEDIA) return json({ files: [] });
  const used = await mediaUses(env, url);
  const files = [];
  let cursor;
  do {
    const page = await env.MEDIA.list({ cursor, include: ['customMetadata'], limit: 1000 });
    for (const o of page.objects) {
      const file = `/media/${o.key}`;
      files.push({ url: file, name: o.customMetadata?.name || o.key, size: o.size, at: o.uploaded, folder: folderOf(file, o.customMetadata?.folder, used), usedBy: usedBy(file, used) });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  files.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return json({ files, canDelete: can(role, 'files') });
}

/** DELETE /api/media/<file>: gone for good, unless anything still uses it (then 409, naming what). Logged in media_log. */
export async function deleteMedia(url, env, user) {
  if (!can(await roleOf(env, user), 'files')) return json({ error: 'Owners and admins only' }, 403);
  if (!env.MEDIA) return json({ error: 'No file storage here' }, 503);
  const key = url.pathname.slice('/api/media/'.length);
  if (!/^[0-9a-f]{32}\.(png|jpg|webp|glb|mp3)$/.test(key)) return json({ error: 'No such file' }, 404);
  const file = `/media/${key}`;
  const obj = await env.MEDIA.head(key);
  if (!obj) return json({ error: 'No such file' }, 404);
  const used = usedBy(file, await mediaUses(env, url));
  if (used.length) return json({ error: `Still in use: ${used.join('; ')}. Take it out of ${used.length > 1 ? 'those' : 'that'} first.`, usedBy: used }, 409);
  await env.MEDIA.delete(key);
  const name = obj.customMetadata?.name || key;
  await env.DB.prepare(`INSERT INTO media_log (at, by, action, file, name, folder) VALUES (?, ?, 'deleted', ?, ?, ?)`)
    .bind(Date.now(), String(user.id), file, name, folderOf(file, obj.customMetadata?.folder))
    .run();
  return json({ ok: true, name });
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
