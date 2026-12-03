// A member's tokens and prizes, decided here: POST /api/act runs the game's actions
// through the same rules the browser runs for a guest (src/economy.js), on the copy kept
// in D1 (the `economy` table), and answers with what each earned or won and the card and
// collection as they now stand. Every token and prize is written to the `ledger` too.
//
// What the game can't be taken at its word on is checked or capped here: prizes and Moose
// Droppings drops are decided here (with this server's dice), lounge watching can't add up
// to more than the time that's passed, the day (for the visit and streak) is the member's
// own time zone, which may only change once a week, and admin mode's Testing tab works
// only for owners and admins (src/roles.js, worker/staff.js).
import { Membership, validZone } from '../src/membership.js';
import { Collection, prizeContent, prizePools } from '../src/rewards.js';
import { act, ACTIONS, MAX_WATCH } from '../src/economy.js';
import { boardOn, createWorld, dateOf, dayNumber } from '../src/droppings-physics.js';
import { json } from './http.js';
import { can } from '../src/roles.js';
import { roleOf } from './staff.js';
import { contentVersion, liveContent } from './content.js';

const MAX_ACTIONS = 20;
const ZONE_HOLD = 7 * 86400000; // how long before the time zone can change again
const CONTENT_TTL = 300000; // custom.json and the board days, re-read every 5 minutes

/** A member's card and collection as the browser keeps them ({ 'bb.member': json, 'bb.prizes': json }), or {}. */
export async function savedEconomy(env, userId) {
  const row = await env.DB.prepare('SELECT member, prizes FROM economy WHERE user_id = ?').bind(userId).first();
  return row ? { 'bb.member': row.member, 'bb.prizes': row.prizes } : {};
}

// ------------------------------------------------------------------ what the store holds

let content = null;

/**
 * The prizes, sets and Moose Droppings boards: from the live list (content.js; read again
 * whenever its version changes) and the build's board-days.json.
 */
async function storeContent(env, url) {
  const version = await contentVersion(env);
  if (content && content.version === version && Date.now() - content.at < CONTENT_TTL) return content;
  const days = await env.ASSETS.fetch(new URL('/board-days.json', url))
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  const { custom } = await liveContent(env, url);
  const boards = Array.isArray(custom?.boards) ? custom.boards : [];
  const boardCache = new Map();
  const worlds = new Map();
  const poolCache = new Map();
  const prizes = prizeContent(custom || {});
  content = {
    at: Date.now(),
    version,
    prizes: prizes.prizes,
    sets: prizes.sets,
    pools(day) {
      if (!poolCache.has(day)) poolCache.set(day, prizePools(prizes, dateOf(day)));
      return poolCache.get(day);
    },
    board(day) {
      if (!boardCache.has(day)) boardCache.set(day, boardOn(day, boards, days));
      return boardCache.get(day);
    },
    // (a drop starts afresh from its seed, so the day's world can be dropped in again and again)
    world(day) {
      if (!worlds.has(day)) worlds.set(day, createWorld(this.board(day)));
      return worlds.get(day);
    },
  };
  return content;
}

// ------------------------------------------------------------------ POST /api/act

/** In-memory storage for Membership and Collection to read and write. */
function memory(values) {
  const m = new Map(Object.entries(values));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    get: (k) => m.get(k),
  };
}

const random = () => crypto.getRandomValues(new Uint32Array(1))[0];

export async function actions(request, url, env, user) {
  const body = await request.json().catch(() => null);
  const list = Array.isArray(body?.actions) ? body.actions : null;
  if (!list?.length || list.length > MAX_ACTIONS) return json({ error: `Send 1 to ${MAX_ACTIONS} actions` }, 400);
  const store = await storeContent(env, url);
  // (the Testing tab's ops: owners and admins; asked only when one's sent)
  const admin = list.some((a) => a?.type === 'admin') && can(await roleOf(env, user), 'testing');

  // (two tabs at once: whoever saves second starts again from the first one's result)
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    await env.DB.prepare(`INSERT OR IGNORE INTO economy (user_id, member, prizes, version, updated_at) VALUES (?, 'null', '{"items":{}}', 0, ?)`).bind(user.id, now).run();
    const row = await env.DB.prepare('SELECT member, prizes, tz, tz_at, watch_at, version FROM economy WHERE user_id = ?').bind(user.id).first();

    let tz = row.tz;
    let tzAt = row.tz_at;
    if (validZone(body.tz) && body.tz !== tz && (!tz || now - (tzAt || 0) > ZONE_HOLD)) {
      tz = body.tz;
      tzAt = now;
    }
    const storage = memory({ 'bb.member': row.member, 'bb.prizes': row.prizes });
    const member = new Membership({ storage, tz: tz || 'UTC', random: () => random() / 4294967296 }).load(now);
    const collection = new Collection(storage);
    const ctx = { now, rand: () => random() / 4294967296, seed: random, pools: (d) => store.pools(d), sets: store.sets, board: (d) => store.board(d), world: (d) => store.world(d), prizes: store.prizes, admin };

    // lounge watching: no more than the time since it was last counted (and a little over)
    let budget = row.watch_at ? Math.min(MAX_WATCH * 5, (now - row.watch_at) / 1000 + 10) : 60;
    let watchAt = row.watch_at;
    const results = [];
    const ledger = [];
    const played = []; // [machine, day] for each play that won (the day's count)
    for (const raw of list) {
      const a = raw && typeof raw === 'object' ? { ...raw } : {};
      if (!ACTIONS.includes(a.type) && a.type !== 'admin') {
        results.push({ error: 'Unknown action', events: [] });
        continue;
      }
      if (a.type === 'watch') {
        a.seconds = Math.max(0, Math.min(Number(a.seconds) || 0, budget));
        budget -= a.seconds;
        watchAt = now;
      }
      const r = act(member, collection, a, ctx);
      for (const e of r.events) if (e.amount) ledger.push([e.kind, e.amount, e.note || null]);
      if (r.set) ledger.push(['turnin', 0, r.set]);
      if (r.prize) ledger.push(['prize', 0, r.prize.id]);
      if (r.prize && a.type === 'play') played.push([String(a.machine), dayNumber(new Date(now))]);
      results.push(r);
    }

    const saved = await env.DB.prepare(
      `UPDATE economy SET member = ?, prizes = ?, tz = ?, tz_at = ?, watch_at = ?, version = version + 1, updated_at = ?
        WHERE user_id = ? AND version = ?`,
    )
      .bind(storage.get('bb.member') ?? 'null', storage.get('bb.prizes') ?? '{"items":{}}', tz, tzAt, watchAt, now, user.id, row.version)
      .run();
    if (!saved.meta.changes) continue;
    if (ledger.length) {
      await env.DB.batch([
        ...ledger.map(([kind, amount, note]) => env.DB.prepare('INSERT INTO ledger (user_id, at, kind, amount, note) VALUES (?, ?, ?, ?, ?)').bind(user.id, now, kind, amount, note)),
        ...played.map(([machine, day]) => env.DB.prepare('INSERT INTO machine_plays (machine, day, plays) VALUES (?, ?, 1) ON CONFLICT (machine, day) DO UPDATE SET plays = plays + 1').bind(machine, day)),
      ]);
    }
    return json({ results, save: { 'bb.member': storage.get('bb.member'), 'bb.prizes': storage.get('bb.prizes') } });
  }
  return json({ error: 'Busy: try again' }, 409);
}

// ------------------------------------------------------------------ GET /api/plays

/** Today's plays at each machine (the store's day, Pacific): { day, plays: { [machine]: n } }. */
export async function playsToday(env) {
  const day = dayNumber(new Date());
  const { results } = await env.DB.prepare('SELECT machine, plays FROM machine_plays WHERE day = ?').bind(day).all();
  return json({ day, plays: Object.fromEntries(results.map((r) => [r.machine, r.plays])) });
}
