// Staff and drafts (src/roles.js, worker/staff.js, worker/catalog.js, worker/content.js):
// who may do what, and on a store with drafts, that a change waits in the draft until an
// owner or admin approves it. The Worker's code runs against a real SQLite database with
// the migrations applied (node:sqlite, through a small stand-in for D1). And the prize
// corner's count of the day's plays, kept as members play.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { can, canManage, roleFrom } from '../../src/roles.js';
import { roleOf, staff } from '../../worker/staff.js';
import { catalog } from '../../worker/catalog.js';
import { deleteMedia, getContent, listMedia, publish, pull, upload } from '../../worker/content.js';
import { actions, playsToday } from '../../worker/economy.js';

/** A D1-shaped database (prepare/bind/first/all/run, batch as one transaction) over node:sqlite, migrations applied. */
function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync('migrations').sort()) db.exec(fs.readFileSync(`migrations/${f}`, 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { ...r, meta: { changes: Number(r.changes) } };
    },
    _run: () => (/^\s*(SELECT|WITH)/i.test(sql) ? { results: db.prepare(sql).all(...args) } : (db.prepare(sql).run(...args), { results: [] })),
  });
  return {
    raw: db,
    prepare: (sql) => stmt(sql),
    async batch(list) {
      db.exec('BEGIN');
      try {
        const out = list.map((s) => s._run());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

const OWNER = { id: '1' };
const ADMIN = { id: '2' };
const MOD = { id: '3' };
const PLAYER = { id: '4' };
const PIC = `/media/${'a'.repeat(32)}.png`;

function store(vars = {}) {
  const DB = d1();
  for (const [u, login] of [[OWNER, 'owner'], [ADMIN, 'boss'], [MOD, 'helper'], [PLAYER, 'player']]) {
    DB.raw.prepare('INSERT INTO users (id, login, display_name, created_at, last_seen_at) VALUES (?, ?, ?, 0, 0)').run(u.id, login, login);
  }
  DB.raw.prepare(`INSERT INTO roles VALUES ('2', 'boss', 'boss', 'admin', '1', 0), ('3', 'helper', 'helper', 'mod', '1', 0)`).run();
  return { DB, ADMINS: '1', MEDIA: {}, ...vars };
}

const call = async (fn, env, user, method, path, body) => {
  const url = new URL(`https://x${path}`);
  const req = new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const res = await fn(req, url, env, user);
  return { status: res.status, ...(await res.json()) };
};
const admin = (env, user, method, path, body) => call(catalog, env, user, method, `/api/admin/${path}`, body);
const count = (env, table) => env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('roles: owners do everything, admins all but admins, mods only the content', () => {
  assert.equal(roleFrom('25121723, 42', '42', null), 'owner');
  assert.equal(roleFrom('*', '42', null), 'owner');
  assert.equal(roleFrom('25121723', '42', 'mod'), 'mod');
  assert.equal(roleFrom('25121723', '42', 'owner'), null, 'owner only comes from the var');
  assert.equal(roleFrom('', '42', null), null);
  for (const what of ['content', 'approve', 'files', 'testing', 'staff']) assert.ok(can('owner', what) && can('admin', what), what);
  assert.ok(can('mod', 'content'));
  for (const what of ['approve', 'files', 'testing', 'staff']) assert.equal(can('mod', what), false, what);
  for (const what of ['content', 'testing']) assert.equal(can(null, what), false, what);
  assert.ok(canManage('owner', 'admin') && canManage('owner', 'mod') && canManage('admin', 'mod'));
  assert.equal(canManage('admin', 'admin'), false);
  assert.equal(canManage('mod', 'mod'), false);
  assert.equal(canManage('owner', 'owner'), false);
});

test('a role comes from the var or the roles table', async () => {
  const env = store();
  assert.deepEqual(await Promise.all([OWNER, ADMIN, MOD, PLAYER, null].map((u) => roleOf(env, u))), ['owner', 'admin', 'mod', null, null]);
});

test('with drafts, a mod’s change waits in the draft till an admin approves it', async () => {
  const env = store({ DRAFTS: '1' });
  const made = await admin(env, MOD, 'POST', 'sets', { name: 'Winter', type: 'sticker' });
  assert.equal(made.ok, true);
  await admin(env, MOD, 'POST', 'items', { set: made.id, name: 'Snowmoose', file: PIC });
  assert.equal(count(env, 'prize_sets'), 0, 'players see nothing yet');
  assert.equal(count(env, 'draft_prize_sets'), 1);
  const cat = await admin(env, MOD, 'GET', 'catalog');
  assert.equal(cat.sets[0].name, 'Winter', 'staff see the draft');
  assert.equal(cat.draft.changes, 2);
  assert.equal(cat.draft.started.by, 'helper');

  // the store's list: live for players, the draft for staff who ask for it
  const list = async (user, q = '') => (await getContent(new URL(`https://x/api/custom${q}`), { ...env, ASSETS: { fetch: async () => new Response('{}') } }, user)).json();
  assert.equal((await list(PLAYER, '?draft')).draft, undefined);
  assert.equal((await list(MOD, '?draft')).custom.sets[0].items[0].name, 'Snowmoose');
  const modView = await list(MOD);
  assert.deepEqual([modView.edit, modView.drafts, modView.approve], [true, true, false]);

  assert.equal((await admin(env, MOD, 'POST', 'draft/approve')).status, 403, 'a mod can’t approve');
  assert.equal((await admin(env, PLAYER, 'GET', 'catalog')).status, 403, 'a player can’t see it');
  const ok = await admin(env, ADMIN, 'POST', 'draft/approve');
  assert.equal(ok.ok, true);
  assert.equal(count(env, 'prize_sets'), 1);
  assert.equal(count(env, 'prize_items'), 1);
  assert.equal(count(env, 'draft_prize_sets'), 0, 'the draft is gone');
  assert.equal(env.DB.raw.prepare('SELECT action, changes FROM draft_log').get().action, 'approved');
  assert.ok(env.DB.raw.prepare(`SELECT version FROM content`).get().version > 0, 'the live version moved on');
  assert.equal((await admin(env, MOD, 'GET', 'catalog')).draft, null);
});

test('a prize deleted in a draft leaves players’ collections alone till it’s approved', async () => {
  const env = store({ DRAFTS: '1' });
  const set = await admin(env, OWNER, 'POST', 'sets', { name: 'Old', type: 'pin' });
  const item = await admin(env, OWNER, 'POST', 'items', { set: set.id, name: 'Gone', file: PIC });
  await admin(env, OWNER, 'POST', 'draft/approve');
  env.DB.raw.prepare(`INSERT INTO economy (user_id, member, prizes, version, updated_at) VALUES ('4', 'null', ?, 0, 0)`).run(JSON.stringify({ items: { [item.id]: { count: 1 } } }));
  await admin(env, MOD, 'POST', `items/${item.id}/retire`);
  await admin(env, MOD, 'DELETE', `items/${item.id}`);
  const held = () => JSON.parse(env.DB.raw.prepare(`SELECT prizes FROM economy`).get().prizes).items[item.id];
  assert.ok(held(), 'still theirs while it’s a draft');
  assert.equal(count(env, 'prize_items'), 1);
  await admin(env, ADMIN, 'POST', 'draft/discard');
  assert.ok(held(), 'discarded: nothing changed');
  await admin(env, MOD, 'POST', `items/${item.id}/retire`);
  await admin(env, MOD, 'DELETE', `items/${item.id}`);
  const r = await admin(env, ADMIN, 'POST', 'draft/approve');
  assert.equal(r.removed, 1);
  assert.equal(held(), undefined);
});

test('without drafts (staging), changes are live straight away', async () => {
  const env = store();
  await admin(env, MOD, 'POST', 'sets', { name: 'Now', type: 'sticker' });
  assert.equal(count(env, 'prize_sets'), 1);
  assert.equal(count(env, 'draft_prize_sets'), 0);
  assert.equal((await admin(env, OWNER, 'POST', 'draft/approve')).status, 400);
});

test('staging publishes into brutalbuster.com’s draft, and copies its live content back', async () => {
  const prod = store({ DRAFTS: '1' });
  const staging = store({ PROD_DB: prod.DB });
  await admin(staging, OWNER, 'POST', 'sets', { name: 'From staging', type: 'figurine' });
  assert.equal((await publish(staging, MOD)).status, 403, 'mods don’t publish');
  assert.equal((await (await publish(staging, ADMIN)).json()).ok, true);
  assert.equal(count(prod, 'prize_sets'), 0, 'not live there yet');
  assert.equal((await admin(prod, ADMIN, 'GET', 'catalog')).sets[0].name, 'From staging');
  await admin(prod, ADMIN, 'POST', 'draft/approve');
  assert.equal(count(prod, 'prize_sets'), 1);

  await admin(prod, MOD, 'POST', 'sets', { name: 'Made live', type: 'pin' });
  await admin(prod, ADMIN, 'POST', 'draft/approve');
  assert.equal((await (await pull(staging, OWNER)).json()).ok, true);
  assert.deepEqual(staging.DB.raw.prepare('SELECT name FROM prize_sets ORDER BY name').all().map((r) => r.name), ['From staging', 'Made live']);
});

test('a figurine’s turn is kept with it, through the draft, publishing and the live list', async () => {
  const GLB = `/media/${'b'.repeat(32)}.glb`;
  const prod = store({ DRAFTS: '1' });
  const staging = store({ PROD_DB: prod.DB });
  const set = await admin(staging, OWNER, 'POST', 'sets', { name: 'Figs', type: 'figurine' });
  const fig = await admin(staging, OWNER, 'POST', 'items', { set: set.id, name: 'Wizard', file: GLB, turn: -90 });
  const plain = await admin(staging, OWNER, 'POST', 'items', { set: set.id, name: 'Plain', file: GLB });
  const turns = async (env) => Object.fromEntries((await admin(env, OWNER, 'GET', 'catalog')).items.map((i) => [i.name, i.turn]));
  assert.deepEqual(await turns(staging), { Wizard: 270, Plain: 0 });
  await admin(staging, OWNER, 'PUT', `items/${fig.id}`, { turn: 180 });
  await admin(staging, OWNER, 'PUT', `items/${plain.id}`, { name: 'Still plain' });
  assert.deepEqual(await turns(staging), { Wizard: 180, 'Still plain': 0 }, 'an edit that leaves it out keeps it');

  await publish(staging, OWNER);
  assert.deepEqual(await turns(prod), { Wizard: 180, 'Still plain': 0 }, 'in brutalbuster.com’s draft');
  await admin(prod, MOD, 'PUT', `items/${fig.id}`, { turn: 45 });
  await admin(prod, ADMIN, 'POST', 'draft/approve');
  const live = await (await getContent(new URL('https://x/api/custom'), { ...prod, ASSETS: { fetch: async () => new Response('{}') } }, PLAYER)).json();
  assert.deepEqual(live.custom.sets[0].items.map((i) => [i.name, i.turn]), [['Wizard', 45], ['Still plain', 0]]);

  // (brutalbuster.com without the migration yet, between a merge and the release: it says so)
  const behind = store({ DRAFTS: '1' });
  behind.DB.raw.exec('ALTER TABLE draft_prize_items DROP COLUMN turn');
  assert.equal((await publish({ ...staging, PROD_DB: behind.DB }, OWNER)).status, 409);
  assert.equal((await pull({ ...staging, PROD_DB: behind.DB }, OWNER)).status, 409);

  const pins = await admin(staging, OWNER, 'POST', 'sets', { name: 'Pins', type: 'pin' });
  await admin(staging, OWNER, 'POST', 'items', { set: pins.id, name: 'Flat', file: PIC, turn: 90 });
  assert.equal((await turns(staging)).Flat, 0, 'only figurines turn');
});

test('the staff list: owners add admins and mods, admins only mods, mods nothing', async () => {
  const env = store();
  const add = (user, login, role) => call(staff, env, user, 'POST', '/api/admin/staff', { login, role });
  assert.equal((await add(MOD, 'player', 'mod')).status, 403);
  assert.equal((await call(staff, env, MOD, 'GET', '/api/admin/staff')).status, 403);
  assert.equal((await add(ADMIN, 'player', 'admin')).status, 403, 'an admin can’t make an admin');
  assert.equal((await add(ADMIN, 'player', 'mod')).ok, true);
  assert.equal(await roleOf(env, PLAYER), 'mod');
  assert.equal((await call(staff, env, ADMIN, 'DELETE', '/api/admin/staff/2')).status, 403, 'nor remove one');
  assert.equal((await add(OWNER, 'player', 'admin')).ok, true);
  assert.equal(await roleOf(env, PLAYER), 'admin');
  assert.equal((await add(ADMIN, 'player', 'mod')).status, 403, 'nor take an admin down to mod');
  assert.equal((await call(staff, env, OWNER, 'DELETE', '/api/admin/staff/4')).ok, true);
  assert.equal(await roleOf(env, PLAYER), null);
  const list = await call(staff, env, ADMIN, 'GET', '/api/admin/staff');
  assert.deepEqual(list.staff.map((s) => [s.name, s.role]), [['boss', 'admin'], ['helper', 'mod']]);
  assert.equal(list.owners[0].name, 'owner');
  assert.equal((await add(OWNER, 'not a name!', 'mod')).status, 400);
});

test('a member’s plays are counted for the day, machine by machine', async () => {
  const env = { ...store(), ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
  const set = await admin(env, OWNER, 'POST', 'sets', { name: 'Stickers', type: 'sticker' });
  await admin(env, OWNER, 'POST', 'items', { set: set.id, name: 'Moose', file: PIC });
  const play = { type: 'play', machine: 'gacha-1' };
  const today = async () => (await call((req, url, e) => playsToday(e), env, null, 'GET', '/api/plays')).plays;
  const r = await call(actions, env, OWNER, 'POST', '/api/act', { actions: [{ type: 'admin', op: 'tokens', arg: 100 }, play, play] });
  assert.ok(r.results[1].prize && r.results[2].prize, JSON.stringify(r.results));
  assert.deepEqual(await today(), { 'gacha-1': 2 });
  // someone else playing meanwhile adds to the same count: it's everyone's, not yours
  await call(actions, env, ADMIN, 'POST', '/api/act', { actions: [{ type: 'admin', op: 'tokens', arg: 100 }, play, play, play] });
  await call(actions, env, OWNER, 'POST', '/api/act', { actions: [play] });
  await call(actions, env, PLAYER, 'POST', '/api/act', { actions: [play] }); // (no tokens: not played, not counted)
  assert.deepEqual(await today(), { 'gacha-1': 6 });
});

/** An R2-shaped bucket in memory (put, head, delete, list with customMetadata). */
function bucket() {
  const objs = new Map();
  return {
    objs,
    put: async (key, bytes, o = {}) => void objs.set(key, { key, size: bytes.length, uploaded: new Date(objs.size * 1000), customMetadata: o.customMetadata || {} }),
    head: async (key) => objs.get(key) || null,
    delete: async (key) => void objs.delete(key),
    list: async () => ({ objects: [...objs.values()], truncated: false }),
  };
}
const ASSETS = { fetch: async () => new Response('{}') };
const media = async (env, user, method, file) => {
  const url = new URL(`https://x/api/media${file ? `/${file.split('/').pop()}` : ''}`);
  const res = await (method === 'GET' ? listMedia(env, user, url) : deleteMedia(url, env, user));
  return { status: res.status, ...(await res.json()) };
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const put = async (env, user, name, folder, bytes = PNG) =>
  (await upload(new Request('https://x/api/media', { method: 'POST', headers: { 'X-File-Name': name, ...(folder ? { 'X-File-Folder': folder } : {}) }, body: bytes }), env, user)).json();

test('files: kept in the folder they were uploaded to, or sorted by what uses them', async () => {
  const env = store({ MEDIA: bucket(), ASSETS });
  const pin = await put(env, MOD, 'pin.png', 'prizes/png');
  assert.equal(pin.folder, 'prizes/png');
  assert.equal(env.MEDIA.objs.get(pin.url.slice(7)).customMetadata.folder, 'prizes/png', 'a label kept with it; its address is still its hash');
  assert.match(pin.url, /^\/media\/[0-9a-f]{32}\.png$/);
  const old = await put(env, MOD, 'old.png', 'not/a/folder', Uint8Array.from([...PNG, 9]));
  assert.equal(old.folder, 'other');
  const set = await admin(env, OWNER, 'POST', 'sets', { name: 'Winter', type: 'sticker', label: old.url });
  assert.equal(set.ok, true);
  const list = await media(env, MOD, 'GET');
  const byName = Object.fromEntries(list.files.map((f) => [f.name, f]));
  assert.equal(byName['old.png'].folder, 'artwork/capsule', 'one from before folders goes where what uses it says');
  assert.deepEqual(byName['old.png'].usedBy, ['Winter’s capsule machine label']);
  assert.deepEqual([list.canDelete, (await media(env, OWNER, 'GET')).canDelete], [false, true], 'mods don’t delete');
  assert.equal((await media(env, PLAYER, 'GET')).status, 403);
});

test('files: owners and admins delete one nothing uses, and it’s logged; not one still in use, live or in a draft', async () => {
  const env = store({ MEDIA: bucket(), ASSETS, DRAFTS: '1' });
  const a = await put(env, OWNER, 'a.png', 'prizes/png');
  const b = await put(env, OWNER, 'b.png', 'prizes/png', Uint8Array.from([...PNG, 7]));
  const set = await admin(env, OWNER, 'POST', 'sets', { name: 'Pins', type: 'pin' });
  await admin(env, OWNER, 'POST', 'items', { set: set.id, name: 'Moose pin', file: a.url });
  await admin(env, OWNER, 'POST', 'draft/approve');
  await admin(env, MOD, 'POST', 'backdrops', { file: b.url, frequency: 'normal' }); // (only in the draft)

  assert.equal((await media(env, MOD, 'DELETE', a.url)).status, 403, 'not mods');
  const live = await media(env, ADMIN, 'DELETE', a.url);
  assert.equal(live.status, 409);
  assert.match(live.error, /Moose pin, a pin in Pins/);
  const draft = await media(env, OWNER, 'DELETE', b.url);
  assert.equal(draft.status, 409);
  assert.match(draft.error, /Moose Droppings backdrop \(in the draft\)/);
  assert.equal(env.MEDIA.objs.size, 2, 'both still there');

  await admin(env, ADMIN, 'POST', 'draft/discard');
  const gone = await media(env, ADMIN, 'DELETE', b.url);
  assert.deepEqual([gone.ok, gone.name], [true, 'b.png']);
  assert.equal(env.MEDIA.objs.size, 1);
  assert.deepEqual({ ...env.DB.raw.prepare('SELECT by, action, file, name, folder FROM media_log').get() }, { by: '2', action: 'deleted', file: b.url, name: 'b.png', folder: 'prizes/png' });
  assert.equal((await media(env, ADMIN, 'DELETE', b.url)).status, 404);
  assert.equal((await media(env, ADMIN, 'DELETE', '/media/../../etc')).status, 404);
});

test('files: on staging, brutalbuster.com’s content counts too (both stores share the files)', async () => {
  const prod = store({ DRAFTS: '1' });
  const staging = store({ MEDIA: bucket(), ASSETS, PROD_DB: prod.DB });
  const song = await put(staging, OWNER, 'song.mp3', 'audio/car', Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 1]));
  await admin(prod, OWNER, 'PUT', 'radio', { radio: [{ file: song.url, title: 'Theme' }] });
  const r = await media(staging, OWNER, 'DELETE', song.url);
  assert.equal(r.status, 409);
  assert.match(r.error, /in brutalbuster\.com’s draft/);
  await admin(prod, OWNER, 'POST', 'draft/approve');
  assert.match((await media(staging, OWNER, 'DELETE', song.url)).error, /Theme \(on brutalbuster\.com\)/);
});
