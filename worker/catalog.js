// Admin mode's records of the store's own content (admins only; content.js assembles them
// for the game): prize sets and their items, how each machine picks its set, Moose
// Droppings boards and backdrops, and the car radio. Every change says who made it and
// when, and bumps the content version (the Worker and players' next load read it again).
//
//   GET    /api/admin/catalog                everything, with who made and last changed each, and how many players hold each item
//   POST   /api/admin/sets                   { name, type, label?, backsplash? }
//   PUT    /api/admin/sets/<id>              { name?, label?, backsplash? }
//   DELETE /api/admin/sets/<id>              (only with no items left in it)
//   POST   /api/admin/items                  { set, name, file, premium? }
//   PUT    /api/admin/items/<id>             { name?, file?, premium? }
//   POST   /api/admin/items/<id>/retire      out of its set and the machines; players keep it
//   POST   /api/admin/items/<id>/restore
//   DELETE /api/admin/items/<id>             (only once retired) gone, out of every collection and car too
//   PUT    /api/admin/machines/<id>          { mode, sets?, set?, from?, until?, backsplash? }
//   POST   /api/admin/boards                 { name, pins, image?, date?, rotation? } (pins that passed the check)
//   PUT    /api/admin/boards/<id>   DELETE /api/admin/boards/<id>
//   POST   /api/admin/backdrops              { file, frequency }
//   PUT    /api/admin/backdrops/<id>  DELETE /api/admin/backdrops/<id>
//   PUT    /api/admin/radio                  { radio: [{ file, artist?, title? }] }
import { json } from './http.js';
import { isAdmin } from './economy.js';
import { MACHINES, MODES, TYPES } from '../src/rewards.js';
import { FREQUENCIES } from '../src/custom-check.js';

const text = (v, max) => String(v ?? '').trim().slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE = /^\/media\/[0-9a-f]{32}\.(png|jpg|webp)$/;
const MODEL = /^\/media\/[0-9a-f]{32}\.glb$/;
const SONG = /^\/media\/[0-9a-f]{32}\.mp3$/;
const imageOrNone = (v) => (v && IMAGE.test(v) ? v : '');
const newId = (name) => `${text(name, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'}-${Math.random().toString(36).slice(2, 6)}`;
const bad = (error, status = 400) => json({ error }, status);

/** Bump the content version (every change does), making the `content` row if it's not there yet. */
const bump = (db, user, now) =>
  db.prepare(`INSERT INTO content (id, body, version, updated_at, updated_by) VALUES ('custom', '{}', 1, ?, ?)
              ON CONFLICT (id) DO UPDATE SET version = content.version + 1, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(now, user.id);

/** Run `writes` and bump the version, as one batch: { ok, … }. */
async function save(env, user, writes, answer = {}) {
  const now = Date.now();
  await env.DB.batch([...writes(now), bump(env.DB, user, now)]);
  return json({ ok: true, ...answer });
}

/**
 * Take a prize out of every player's collection, and off every car (a force-deleted
 * item). `db`: this store's, or (publishing) brutalbuster.com's.
 */
export async function purge(db, id) {
  const path = `$.items."${id}"`;
  const held = (await db.prepare('SELECT user_id, prizes FROM economy WHERE json_extract(prizes, ?) IS NOT NULL').bind(path).all()).results;
  const writes = held.map((r) => {
    const p = JSON.parse(r.prizes);
    delete p.items[id];
    // (version bumped: a save under way from a tab gives way and starts again from this)
    return db.prepare('UPDATE economy SET prizes = ?, version = version + 1 WHERE user_id = ?').bind(JSON.stringify(p), r.user_id);
  });
  const cars = (await db.prepare(`SELECT user_id, value FROM saves WHERE key = 'bb.car' AND value LIKE ?`).bind(`%"${id}"%`).all()).results;
  for (const r of cars) {
    const spots = JSON.parse(r.value);
    for (const k of Object.keys(spots)) if (spots[k] === id) delete spots[k];
    writes.push(db.prepare(`UPDATE saves SET value = ? WHERE user_id = ? AND key = 'bb.car'`).bind(JSON.stringify(spots), r.user_id));
  }
  if (writes.length) await db.batch(writes);
  return held.length;
}

export async function catalog(request, url, env, user) {
  if (!user || !isAdmin(env, user)) return bad('Admins only', 403);
  const [, , , kind, id, verb] = url.pathname.split('/'); // /api/admin/<kind>/<id>/<verb>
  const m = request.method;
  const body = m === 'GET' || m === 'DELETE' ? {} : (await request.json().catch(() => null)) || {};
  const by = user.id;

  if (kind === 'catalog' && m === 'GET') return everything(env);

  if (kind === 'sets') {
    if (m === 'POST' && !id) {
      const name = text(body.name, 60);
      if (!name) return bad('Give the set a name');
      if (!TYPES.includes(body.type)) return bad('Pick its type: sticker, pin or figurine');
      const sid = newId(name);
      return save(env, user, (now) => [env.DB.prepare('INSERT INTO prize_sets (id, name, type, label, backsplash, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(sid, name, body.type, imageOrNone(body.label), imageOrNone(body.backsplash), by, now, by, now)], { id: sid });
    }
    const set = id && (await env.DB.prepare('SELECT * FROM prize_sets WHERE id = ?').bind(id).first());
    if (!set) return bad('No such set', 404);
    if (m === 'PUT') {
      const name = body.name === undefined ? set.name : text(body.name, 60);
      if (!name) return bad('Give the set a name');
      const label = body.label === undefined ? set.label : imageOrNone(body.label);
      const backsplash = body.backsplash === undefined ? set.backsplash : imageOrNone(body.backsplash);
      return save(env, user, (now) => [env.DB.prepare('UPDATE prize_sets SET name = ?, label = ?, backsplash = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(name, label, backsplash, by, now, id)]);
    }
    if (m === 'DELETE') {
      const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM prize_items WHERE set_id = ?').bind(id).first()).n;
      if (n) return bad('Empty it first: delete its items (retire them, then delete)');
      return save(env, user, () => [env.DB.prepare('DELETE FROM prize_sets WHERE id = ?').bind(id)]);
    }
  }

  if (kind === 'items') {
    if (m === 'POST' && !id) {
      const set = await env.DB.prepare('SELECT * FROM prize_sets WHERE id = ?').bind(text(body.set, 80)).first();
      if (!set) return bad('No such set');
      const name = text(body.name, 60);
      if (!name) return bad('Give it a name');
      if (!(set.type === 'figurine' ? MODEL : IMAGE).test(body.file || '')) return bad(set.type === 'figurine' ? 'A figurine needs a GLB model' : 'It needs a picture');
      const iid = newId(name);
      return save(env, user, (now) => [env.DB.prepare('INSERT INTO prize_items (id, set_id, name, file, premium, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(iid, set.id, name, body.file, body.premium ? 1 : 0, by, now, by, now)], { id: iid });
    }
    const item = id && (await env.DB.prepare('SELECT i.*, s.type FROM prize_items i JOIN prize_sets s ON s.id = i.set_id WHERE i.id = ?').bind(id).first());
    if (!item) return bad('No such item', 404);
    if (m === 'PUT' && !verb) {
      const name = body.name === undefined ? item.name : text(body.name, 60);
      const file = body.file === undefined ? item.file : body.file;
      if (!name) return bad('Give it a name');
      if (!(item.type === 'figurine' ? MODEL : IMAGE).test(file || '')) return bad(item.type === 'figurine' ? 'A figurine needs a GLB model' : 'It needs a picture');
      const premium = body.premium === undefined ? item.premium : body.premium ? 1 : 0;
      return save(env, user, (now) => [env.DB.prepare('UPDATE prize_items SET name = ?, file = ?, premium = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(name, file, premium, by, now, id)]);
    }
    if (m === 'POST' && verb === 'retire') return save(env, user, (now) => [env.DB.prepare('UPDATE prize_items SET retired_at = ?, retired_by = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(now, by, by, now, id)]);
    if (m === 'POST' && verb === 'restore') return save(env, user, (now) => [env.DB.prepare('UPDATE prize_items SET retired_at = NULL, retired_by = NULL, updated_by = ?, updated_at = ? WHERE id = ?').bind(by, now, id)]);
    if (m === 'DELETE') {
      if (!item.retired_at) return bad('Retire it first');
      const holders = await purge(env.DB, id);
      return save(env, user, () => [env.DB.prepare('DELETE FROM prize_items WHERE id = ?').bind(id)], { removedFrom: holders });
    }
  }

  if (kind === 'machines' && m === 'PUT') {
    if (!(id in MACHINES)) return bad('No such machine', 404);
    const mode = MODES.includes(body.mode) ? body.mode : 'random';
    const sets = (Array.isArray(body.sets) ? body.sets : []).map((s) => text(s, 80)).slice(0, 60);
    const from = DATE.test(body.from) ? body.from : '';
    const until = DATE.test(body.until) ? body.until : '';
    if (mode === 'fixed' && (!body.set || !from)) return bad('Pick the set and its start date');
    if (mode === 'fixed' && until && until < from) return bad('It ends before it starts');
    if (mode === 'rotate' && !sets.length) return bad('Put at least one set in the rotation');
    return save(env, user, (now) => [
      env.DB.prepare(
        `INSERT INTO machines (id, mode, sets, set_id, from_date, until_date, backsplash, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET mode = excluded.mode, sets = excluded.sets, set_id = excluded.set_id, from_date = excluded.from_date,
           until_date = excluded.until_date, backsplash = excluded.backsplash, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(id, mode, JSON.stringify(sets), text(body.set, 80), from, until, id === 'droppings' && body.backsplash ? 1 : 0, by, now),
    ]);
  }

  if (kind === 'boards') {
    const pins = Array.isArray(body.pins) ? body.pins.slice(0, 600).map((p) => [Number(p?.[0]) || 0, Number(p?.[1]) || 0]) : null;
    const fields = (b) => [text(b.name, 24) || 'Special', imageOrNone(b.image), DATE.test(b.date) ? b.date : '', b.rotation === false ? 0 : 1];
    if (m === 'POST' && !id) {
      if (!pins?.length) return bad('A board needs nails');
      const bid = newId(body.name || 'board');
      return save(env, user, (now) => [env.DB.prepare('INSERT INTO boards (id, name, pins, image, date, rotation, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(bid, ...[fields(body)[0], JSON.stringify(pins), ...fields(body).slice(1)], by, now, by, now)], { id: bid });
    }
    const board = id && (await env.DB.prepare('SELECT * FROM boards WHERE id = ?').bind(id).first());
    if (!board) return bad('No such board', 404);
    if (m === 'PUT') {
      const next = { name: board.name, image: board.image, date: board.date, rotation: Boolean(board.rotation), ...body };
      return save(env, user, (now) => [env.DB.prepare('UPDATE boards SET name = ?, pins = ?, image = ?, date = ?, rotation = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(fields(next)[0], pins?.length ? JSON.stringify(pins) : board.pins, ...fields(next).slice(1), by, now, id)]);
    }
    if (m === 'DELETE') return save(env, user, () => [env.DB.prepare('DELETE FROM boards WHERE id = ?').bind(id)]);
  }

  if (kind === 'backdrops') {
    const frequency = FREQUENCIES.includes(body.frequency) ? body.frequency : 'normal';
    if (m === 'POST' && !id) {
      if (!IMAGE.test(body.file || '')) return bad('It needs a picture');
      const did = newId('backdrop');
      return save(env, user, (now) => [env.DB.prepare('INSERT INTO backdrops (id, file, frequency, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(did, body.file, frequency, by, now, by, now)], { id: did });
    }
    if (!id || !(await env.DB.prepare('SELECT 1 FROM backdrops WHERE id = ?').bind(id).first())) return bad('No such backdrop', 404);
    if (m === 'PUT') return save(env, user, (now) => [env.DB.prepare('UPDATE backdrops SET frequency = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(frequency, by, now, id)]);
    if (m === 'DELETE') return save(env, user, () => [env.DB.prepare('DELETE FROM backdrops WHERE id = ?').bind(id)]);
  }

  if (kind === 'radio' && m === 'PUT') {
    const radio = (Array.isArray(body.radio) ? body.radio : [])
      .filter((t) => SONG.test(t?.file || ''))
      .slice(0, 50)
      .map((t) => ({ file: t.file, ...(t.artist ? { artist: text(t.artist, 60) } : {}), ...(t.title ? { title: text(t.title, 80) } : {}) }));
    const row = await env.DB.prepare(`SELECT body FROM content WHERE id = 'custom'`).first();
    let misc = {};
    try {
      misc = JSON.parse(row?.body || '{}');
    } catch {
      misc = {};
    }
    const next = JSON.stringify({ ...misc, radio });
    return save(env, user, (now) => [
      env.DB.prepare(`INSERT INTO content (id, body, version, updated_at, updated_by) VALUES ('custom', ?, 0, ?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body`).bind(next, now, by),
    ]);
  }

  return bad('Not found', 404);
}

/** Everything, for admin mode: who made and last changed each thing (Twitch names), and who holds each item. */
async function everything(env) {
  const all = async (sql) => (await env.DB.prepare(sql).all()).results;
  const [sets, items, machines, boards, backdrops, misc] = await Promise.all([
    all('SELECT * FROM prize_sets ORDER BY created_at'),
    all('SELECT * FROM prize_items ORDER BY created_at'),
    all('SELECT * FROM machines'),
    all('SELECT * FROM boards ORDER BY created_at'),
    all('SELECT * FROM backdrops ORDER BY created_at'),
    all(`SELECT body, version FROM content WHERE id = 'custom'`),
  ]);
  const ids = [...new Set([...sets, ...items, ...machines, ...boards, ...backdrops].flatMap((r) => [r.created_by, r.updated_by, r.retired_by]).filter(Boolean))].slice(0, 90);
  const names = ids.length ? Object.fromEntries((await env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${ids.map(() => '?').join(', ')})`).bind(...ids).all()).results.map((u) => [u.id, u.display_name])) : {};
  const who = (id, at) => (id || at ? { by: names[id] || (id ? `#${id}` : ''), at: at || null } : null);
  const audit = (r) => ({ created: who(r.created_by, r.created_at), edited: r.updated_at && r.updated_at !== r.created_at ? who(r.updated_by, r.updated_at) : null });
  const holders = items.length
    ? (await env.DB.batch(items.map((i) => env.DB.prepare('SELECT COUNT(*) AS n FROM economy WHERE json_extract(prizes, ?) > 0').bind(`$.items."${i.id}".count`)))).map((r) => r.results[0].n)
    : [];
  let radio = [];
  try {
    radio = JSON.parse(misc[0]?.body || '{}').radio || [];
  } catch {
    radio = [];
  }
  return json({
    version: misc[0]?.version || 0,
    sets: sets.map((s) => ({ id: s.id, name: s.name, type: s.type, label: s.label || '', backsplash: s.backsplash || '', ...audit(s) })),
    items: items.map((i, k) => ({ id: i.id, set: i.set_id, name: i.name, file: i.file, premium: Boolean(i.premium), retired: i.retired_at ? who(i.retired_by, i.retired_at) : null, holders: holders[k], ...audit(i) })),
    machines: Object.fromEntries(machines.map((m) => [m.id, { mode: m.mode, sets: JSON.parse(m.sets || '[]'), set: m.set_id || '', from: m.from_date || '', until: m.until_date || '', backsplash: Boolean(m.backsplash), edited: who(m.updated_by, m.updated_at) }])),
    boards: boards.map((b) => ({ id: b.id, name: b.name, pins: JSON.parse(b.pins), image: b.image || '', date: b.date || '', rotation: Boolean(b.rotation), ...audit(b) })),
    backdrops: backdrops.map((b) => ({ id: b.id, file: b.file, frequency: b.frequency, ...audit(b) })),
    radio,
  });
}
