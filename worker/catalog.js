// Admin mode's records of the store's own content (staff: src/roles.js; content.js
// assembles them for the game): prize sets and their items, how each machine picks its
// set, Moose Droppings boards and backdrops, and the car radio. Every change says who made
// it and when, and bumps the content version (the Worker and players' next load read it
// again). On a store with drafts (DRAFTS: brutalbuster.com) every change is to the draft
// instead (draft_*, made from the live content on the first change), which goes live when
// an owner or admin approves it.
//
//   GET    /api/admin/catalog                everything (the draft, if there is one), with who made and last changed each, and how many players hold each item
//   POST   /api/admin/draft/approve          the draft made live (owners, admins)
//   POST   /api/admin/draft/discard          the draft thrown away (owners, admins)
//   POST   /api/admin/sets                   { name, type, label?, backsplash? }
//   PUT    /api/admin/sets/<id>              { name?, label?, backsplash? }
//   DELETE /api/admin/sets/<id>              (only with no items left in it)
//   POST   /api/admin/items                  { set, name, file, premium? }
//   PUT    /api/admin/items/<id>             { name?, file?, premium? }
//   POST   /api/admin/items/<id>/retire      out of its set and the machines; players keep it
//   POST   /api/admin/items/<id>/restore
//   DELETE /api/admin/items/<id>             (only once retired) gone, out of every collection and car too (in a draft: once it's approved)
//   PUT    /api/admin/machines/<id>          { mode, sets?, set?, from?, until?, backsplash? }
//   POST   /api/admin/boards                 { name, pins, image?, date?, rotation? } (pins that passed the check)
//   PUT    /api/admin/boards/<id>   DELETE /api/admin/boards/<id>
//   POST   /api/admin/backdrops              { file, frequency }
//   PUT    /api/admin/backdrops/<id>  DELETE /api/admin/backdrops/<id>
//   PUT    /api/admin/radio                  { radio: [{ file, artist?, title? }] }
//   PUT    /api/admin/store                  { store } (src/store-settings.js: the picks, signs, standee, floor pictures)
import { json } from './http.js';
import { roleOf } from './staff.js';
import { can } from '../src/roles.js';
import { COLUMNS, TABLES, copyContent, draftRow, tables } from './content.js';
import { MACHINES, MODES, TYPES } from '../src/rewards.js';
import { FREQUENCIES, turnOf } from '../src/custom-check.js';
import { storeSettings } from '../src/store-settings.js';

const text = (v, max) => String(v ?? '').trim().slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE = /^\/media\/[0-9a-f]{32}\.(png|jpg|webp)$/;
const MODEL = /^\/media\/[0-9a-f]{32}\.glb$/;
const SONG = /^\/media\/[0-9a-f]{32}\.mp3$/;
const imageOrNone = (v) => (v && IMAGE.test(v) ? v : '');
const newId = (name) => `${text(name, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'}-${Math.random().toString(36).slice(2, 6)}`;
const bad = (error, status = 400) => json({ error }, status);

/** Bump the content version (every change does), making the `content` row if it's not there yet. */
const bump = (db, T, user, now) =>
  db.prepare(`INSERT INTO ${T.content} (id, body, version, updated_at, updated_by) VALUES ('custom', '{}', 1, ?, ?)
              ON CONFLICT (id) DO UPDATE SET version = ${T.content}.version + 1, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(now, user.id);

/** Run `writes` and bump the version, as one batch: { ok, … }. */
async function save(env, T, user, writes, answer = {}) {
  const now = Date.now();
  await env.DB.batch([...writes(now), bump(env.DB, T, user, now)]);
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
  const role = await roleOf(env, user);
  if (!can(role, 'content')) return bad('Staff only', 403);
  const [, , , kind, id, verb] = url.pathname.split('/'); // /api/admin/<kind>/<id>/<verb>
  const m = request.method;
  const body = m === 'GET' || m === 'DELETE' ? {} : (await request.json().catch(() => null)) || {};
  const by = user.id;
  const drafts = Boolean(env.DRAFTS);
  const draft = drafts ? await draftRow(env.DB) : null;

  if (kind === 'catalog' && m === 'GET') return everything(env, draft);
  if (kind === 'draft') {
    if (!drafts) return bad('This store has no drafts: changes here are live', 400);
    if (!can(role, 'approve')) return bad('Only an owner or admin can approve or discard the draft', 403);
    if (!draft) return bad('There’s no draft', 404);
    if (m === 'POST' && id === 'approve') return approve(env, user, draft);
    if (m === 'POST' && id === 'discard') return discard(env, user, draft);
    return bad('Not found', 404);
  }

  // (on a store with drafts, every change is to the draft, which is made from the live content the first time)
  if (drafts && m !== 'GET') await startDraft(env, user);
  const T = tables(drafts ? 'draft_' : '');

  if (kind === 'sets') {
    if (m === 'POST' && !id) {
      const name = text(body.name, 60);
      if (!name) return bad('Give the set a name');
      if (!TYPES.includes(body.type)) return bad('Pick its type: sticker, pin or figurine');
      const sid = newId(name);
      return save(env, T, user, (now) => [env.DB.prepare(`INSERT INTO ${T.prize_sets} (id, name, type, label, backsplash, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(sid, name, body.type, imageOrNone(body.label), imageOrNone(body.backsplash), by, now, by, now)], { id: sid });
    }
    const set = id && (await env.DB.prepare(`SELECT * FROM ${T.prize_sets} WHERE id = ?`).bind(id).first());
    if (!set) return bad('No such set', 404);
    if (m === 'PUT') {
      const name = body.name === undefined ? set.name : text(body.name, 60);
      if (!name) return bad('Give the set a name');
      const label = body.label === undefined ? set.label : imageOrNone(body.label);
      const backsplash = body.backsplash === undefined ? set.backsplash : imageOrNone(body.backsplash);
      return save(env, T, user, (now) => [env.DB.prepare(`UPDATE ${T.prize_sets} SET name = ?, label = ?, backsplash = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(name, label, backsplash, by, now, id)]);
    }
    if (m === 'DELETE') {
      const n = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${T.prize_items} WHERE set_id = ?`).bind(id).first()).n;
      if (n) return bad('Empty it first: delete its items (retire them, then delete)');
      return save(env, T, user, () => [env.DB.prepare(`DELETE FROM ${T.prize_sets} WHERE id = ?`).bind(id)]);
    }
  }

  if (kind === 'items') {
    if (m === 'POST' && !id) {
      const set = await env.DB.prepare(`SELECT * FROM ${T.prize_sets} WHERE id = ?`).bind(text(body.set, 80)).first();
      if (!set) return bad('No such set');
      const name = text(body.name, 60);
      if (!name) return bad('Give it a name');
      if (!(set.type === 'figurine' ? MODEL : IMAGE).test(body.file || '')) return bad(set.type === 'figurine' ? 'A figurine needs a GLB model' : 'It needs a picture');
      const iid = newId(name);
      return save(env, T, user, (now) => [env.DB.prepare(`INSERT INTO ${T.prize_items} (id, set_id, name, file, premium, turn, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(iid, set.id, name, body.file, body.premium ? 1 : 0, set.type === 'figurine' ? turnOf(body.turn) : 0, by, now, by, now)], { id: iid });
    }
    const item = id && (await env.DB.prepare(`SELECT i.*, s.type FROM ${T.prize_items} i JOIN ${T.prize_sets} s ON s.id = i.set_id WHERE i.id = ?`).bind(id).first());
    if (!item) return bad('No such item', 404);
    if (m === 'PUT' && !verb) {
      const name = body.name === undefined ? item.name : text(body.name, 60);
      const file = body.file === undefined ? item.file : body.file;
      if (!name) return bad('Give it a name');
      if (!(item.type === 'figurine' ? MODEL : IMAGE).test(file || '')) return bad(item.type === 'figurine' ? 'A figurine needs a GLB model' : 'It needs a picture');
      const premium = body.premium === undefined ? item.premium : body.premium ? 1 : 0;
      const turn = item.type !== 'figurine' ? 0 : body.turn === undefined ? item.turn : turnOf(body.turn);
      return save(env, T, user, (now) => [env.DB.prepare(`UPDATE ${T.prize_items} SET name = ?, file = ?, premium = ?, turn = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(name, file, premium, turn, by, now, id)]);
    }
    if (m === 'POST' && verb === 'retire') return save(env, T, user, (now) => [env.DB.prepare(`UPDATE ${T.prize_items} SET retired_at = ?, retired_by = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(now, by, by, now, id)]);
    if (m === 'POST' && verb === 'restore') return save(env, T, user, (now) => [env.DB.prepare(`UPDATE ${T.prize_items} SET retired_at = NULL, retired_by = NULL, updated_by = ?, updated_at = ? WHERE id = ?`).bind(by, now, id)]);
    if (m === 'DELETE') {
      if (!item.retired_at) return bad('Retire it first');
      // (from players' collections now, or, in a draft, once it's approved)
      const holders = drafts ? 0 : await purge(env.DB, id);
      return save(env, T, user, () => [env.DB.prepare(`DELETE FROM ${T.prize_items} WHERE id = ?`).bind(id)], { removedFrom: holders });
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
    return save(env, T, user, (now) => [
      env.DB.prepare(
        `INSERT INTO ${T.machines} (id, mode, sets, set_id, from_date, until_date, backsplash, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      return save(env, T, user, (now) => [env.DB.prepare(`INSERT INTO ${T.boards} (id, name, pins, image, date, rotation, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(bid, ...[fields(body)[0], JSON.stringify(pins), ...fields(body).slice(1)], by, now, by, now)], { id: bid });
    }
    const board = id && (await env.DB.prepare(`SELECT * FROM ${T.boards} WHERE id = ?`).bind(id).first());
    if (!board) return bad('No such board', 404);
    if (m === 'PUT') {
      const next = { name: board.name, image: board.image, date: board.date, rotation: Boolean(board.rotation), ...body };
      return save(env, T, user, (now) => [env.DB.prepare(`UPDATE ${T.boards} SET name = ?, pins = ?, image = ?, date = ?, rotation = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(fields(next)[0], pins?.length ? JSON.stringify(pins) : board.pins, ...fields(next).slice(1), by, now, id)]);
    }
    if (m === 'DELETE') return save(env, T, user, () => [env.DB.prepare(`DELETE FROM ${T.boards} WHERE id = ?`).bind(id)]);
  }

  if (kind === 'backdrops') {
    const frequency = FREQUENCIES.includes(body.frequency) ? body.frequency : 'normal';
    if (m === 'POST' && !id) {
      if (!IMAGE.test(body.file || '')) return bad('It needs a picture');
      const did = newId('backdrop');
      return save(env, T, user, (now) => [env.DB.prepare(`INSERT INTO ${T.backdrops} (id, file, frequency, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(did, body.file, frequency, by, now, by, now)], { id: did });
    }
    if (!id || !(await env.DB.prepare(`SELECT 1 FROM ${T.backdrops} WHERE id = ?`).bind(id).first())) return bad('No such backdrop', 404);
    if (m === 'PUT') return save(env, T, user, (now) => [env.DB.prepare(`UPDATE ${T.backdrops} SET frequency = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(frequency, by, now, id)]);
    if (m === 'DELETE') return save(env, T, user, () => [env.DB.prepare(`DELETE FROM ${T.backdrops} WHERE id = ?`).bind(id)]);
  }

  // the radio and the store's settings: both kept in the `content` row's body
  if ((kind === 'radio' || kind === 'store') && m === 'PUT') {
    const row = await env.DB.prepare(`SELECT body FROM ${T.content} WHERE id = 'custom'`).first();
    let misc = {};
    try {
      misc = JSON.parse(row?.body || '{}');
    } catch {
      misc = {};
    }
    if (kind === 'radio') {
      misc.radio = (Array.isArray(body.radio) ? body.radio : [])
        .filter((t) => SONG.test(t?.file || ''))
        .slice(0, 50)
        .map((t) => ({ file: t.file, ...(t.artist ? { artist: text(t.artist, 60) } : {}), ...(t.title ? { title: text(t.title, 80) } : {}) }));
    } else misc.store = storeSettings(body.store, { file: (v) => IMAGE.test(v || '') });
    const next = JSON.stringify(misc);
    return save(env, T, user, (now) => [
      env.DB.prepare(`INSERT INTO ${T.content} (id, body, version, updated_at, updated_by) VALUES ('custom', ?, 0, ?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body`).bind(next, now, by),
    ]);
  }

  return bad('Not found', 404);
}

// ------------------------------------------------------------------ drafts (DRAFTS: brutalbuster.com)

const NO_DRAFT = `NOT EXISTS (SELECT 1 FROM draft_content)`;

/**
 * The draft, made from the live content if there isn't one yet. One batch, each statement
 * guarded, so two first changes at once can't wipe each other.
 */
async function startDraft(env, user) {
  const now = Date.now();
  const writes = [];
  for (const t of TABLES) {
    const cols = COLUMNS[t].join(', ');
    writes.push(env.DB.prepare(`DELETE FROM draft_${t} WHERE ${NO_DRAFT}`), env.DB.prepare(`INSERT INTO draft_${t} (${cols}) SELECT ${cols} FROM ${t} WHERE ${NO_DRAFT}`));
  }
  writes.push(
    env.DB.prepare(
      `INSERT OR IGNORE INTO draft_content (id, body, version, updated_at, updated_by, started_by, started_at, based_on)
       SELECT 'custom', COALESCE(c.body, '{}'), COALESCE(c.version, 0), ?, ?, ?, ?, COALESCE(c.version, 0)
         FROM (SELECT 1) LEFT JOIN content c ON c.id = 'custom'`,
    ).bind(now, String(user.id), String(user.id), now),
  );
  await env.DB.batch(writes);
}

/**
 * The draft made live: the live tables replaced with it, the version bumped past both (the
 * Worker and players read it again), and prizes it deleted outright taken from players.
 */
async function approve(env, user, draft) {
  const now = Date.now();
  const { writes } = await copyContent({ db: env.DB, prefix: 'draft_' }, { db: env.DB, prefix: '' });
  const live = await env.DB.prepare(`SELECT version FROM content WHERE id = 'custom'`).first();
  const kept = new Set((await env.DB.prepare('SELECT id FROM draft_prize_items').all()).results.map((r) => r.id));
  const gone = (await env.DB.prepare('SELECT id FROM prize_items').all()).results.map((r) => r.id).filter((id) => !kept.has(id));
  writes.push(
    env.DB.prepare(
      `INSERT INTO content (id, body, version, updated_at, updated_by) VALUES ('custom', ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET body = excluded.body, version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(draft.body, Math.max(live?.version || 0, draft.version) + 1, now, String(user.id)),
    ...clearDraft(env, user, draft, 'approved', now),
  );
  await env.DB.batch(writes);
  for (const id of gone) await purge(env.DB, id);
  return json({ ok: true, removed: gone.length });
}

async function discard(env, user, draft) {
  await env.DB.batch(clearDraft(env, user, draft, 'discarded', Date.now()));
  return json({ ok: true });
}

const clearDraft = (env, user, draft, action, now) => [
  ...TABLES.map((t) => env.DB.prepare(`DELETE FROM draft_${t}`)),
  env.DB.prepare('DELETE FROM draft_content'),
  env.DB.prepare('INSERT INTO draft_log (at, by, action, started_by, changes) VALUES (?, ?, ?, ?, ?)').bind(now, String(user.id), action, draft.started_by, draft.version - draft.based_on),
];

/** Everything, for admin mode: who made and last changed each thing (Twitch names), and who holds each item. */
async function everything(env, draft) {
  const T = tables(draft ? 'draft_' : '');
  const all = async (sql) => (await env.DB.prepare(sql).all()).results;
  const [sets, items, machines, boards, backdrops, misc] = await Promise.all([
    all(`SELECT * FROM ${T.prize_sets} ORDER BY created_at`),
    all(`SELECT * FROM ${T.prize_items} ORDER BY created_at`),
    all(`SELECT * FROM ${T.machines}`),
    all(`SELECT * FROM ${T.boards} ORDER BY created_at`),
    all(`SELECT * FROM ${T.backdrops} ORDER BY created_at`),
    all(`SELECT body, version FROM ${T.content} WHERE id = 'custom'`),
  ]);
  const ids = [...new Set([...sets, ...items, ...machines, ...boards, ...backdrops, draft || {}].flatMap((r) => [r.created_by, r.updated_by, r.retired_by, r.started_by]).filter(Boolean))].slice(0, 90);
  const names = ids.length ? Object.fromEntries((await env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${ids.map(() => '?').join(', ')})`).bind(...ids).all()).results.map((u) => [u.id, u.display_name])) : {};
  const who = (id, at) => (id || at ? { by: names[id] || (id ? `#${id}` : ''), at: at || null } : null);
  const audit = (r) => ({ created: who(r.created_by, r.created_at), edited: r.updated_at && r.updated_at !== r.created_at ? who(r.updated_by, r.updated_at) : null });
  const holders = items.length
    ? (await env.DB.batch(items.map((i) => env.DB.prepare('SELECT COUNT(*) AS n FROM economy WHERE json_extract(prizes, ?) > 0').bind(`$.items."${i.id}".count`)))).map((r) => r.results[0].n)
    : [];
  let radio = [];
  let store = {};
  try {
    ({ radio = [], store = {} } = JSON.parse(misc[0]?.body || '{}'));
  } catch {
    radio = [];
  }
  return json({
    version: misc[0]?.version || 0,
    drafts: Boolean(env.DRAFTS),
    // (the draft, if there is one: who started it and when, who last changed it, how many changes)
    draft: draft ? { started: who(draft.started_by, draft.started_at), edited: who(draft.updated_by, draft.updated_at), changes: draft.version - draft.based_on } : null,
    sets: sets.map((s) => ({ id: s.id, name: s.name, type: s.type, label: s.label || '', backsplash: s.backsplash || '', ...audit(s) })),
    items: items.map((i, k) => ({ id: i.id, set: i.set_id, name: i.name, file: i.file, premium: Boolean(i.premium), turn: i.turn || 0, retired: i.retired_at ? who(i.retired_by, i.retired_at) : null, holders: holders[k], ...audit(i) })),
    machines: Object.fromEntries(machines.map((m) => [m.id, { mode: m.mode, sets: JSON.parse(m.sets || '[]'), set: m.set_id || '', from: m.from_date || '', until: m.until_date || '', backsplash: Boolean(m.backsplash), edited: who(m.updated_by, m.updated_at) }])),
    boards: boards.map((b) => ({ id: b.id, name: b.name, pins: JSON.parse(b.pins), image: b.image || '', date: b.date || '', rotation: Boolean(b.rotation), ...audit(b) })),
    backdrops: backdrops.map((b) => ({ id: b.id, file: b.file, frequency: b.frequency, ...audit(b) })),
    radio,
    store: storeSettings(store),
  });
}
