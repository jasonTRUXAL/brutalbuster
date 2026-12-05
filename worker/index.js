// The store's small server: a Cloudflare Worker in front of the static site (dist/).
// Everything but /api/* is a static file, served without reaching this code
// (wrangler.jsonc, `run_worker_first`). The API is accounts:
//
//   GET  /api/me              who's signed in, and their saved progress ({ user: null } if no one)
//   GET  /api/auth/login      off to Twitch to sign in (?return=/path to come back to)
//   GET  /api/auth/callback   Twitch sends them back here: make the account and the session
//   POST /api/auth/logout     sign out (this browser)
//   PUT  /api/save            save progress: { set: { key: value }, remove: [key] } (the car, the front door)
//   POST /api/act             tokens and prizes: the game's actions, decided here (economy.js)
//   GET  /api/plays           how many times each prize-corner machine's been played today
//   …/api/custom, /api/publish, /api/pull, /api/media(/<file>), /media/*: the store's own content (content.js)
//   …/api/admin/staff: owners, admins and mods (staff.js)
//   …/api/admin/*: admin mode's records of the content, and its draft (catalog.js)
//   GET  /api/presence        a WebSocket to a room of who else is in the store (presence.js)
//   GET  /api/presence/rooms  how many are in each room
//
// Bindings (wrangler.jsonc): DB (D1, migrations/), ASSETS (dist/), SITE (the store's own
// address, for Twitch to send people back to: wrangler dev's request URLs name the live
// domain, so it's set, not read off the request), TWITCH_CLIENT_ID (a var) and
// TWITCH_CLIENT_SECRET (a secret: Cloudflare's dashboard, or .dev.vars locally).
// Signed in is a random id in an HttpOnly cookie; only its hash is in the database.
// The membership card comes from Twitch (twitch.js): asked at sign-in, and again once a day.
import { checkSave } from '../src/saves.js';
import { cookie, json, parseCookies, randomId, safeReturn, sha256 } from './http.js';
import { actions, playsToday, savedEconomy } from './economy.js';
import { roleOf, staff } from './staff.js';
import { SCOPES, membership, refreshed, sealRefresh } from './twitch.js';
import { deleteMedia, getContent, listMedia, publish, pull, serveMedia, upload } from './content.js';
import { catalog } from './catalog.js';
import { memberNumber } from '../src/membership.js';

export { PresenceRoom } from './presence.js';
import { joinPresence, presenceRooms } from './presence.js';

const SESSION = '__Host-bb_session';
const STATE = 'bb_oauth'; // (the sign-in in progress: Twitch's `state`, and where to return)
const SESSION_DAYS = 30;
const DAY = 86400000;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/media/') && request.method === 'GET') return serveMedia(request, url, env);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await route(request, url, env, ctx);
    } catch (err) {
      console.error(`${request.method} ${url.pathname}: ${err.stack || err}`);
      return json({ error: 'Something went wrong' }, 500);
    }
  },
};

async function route(request, url, env, ctx) {
  const m = request.method;
  switch (url.pathname) {
    case '/api/presence':
      // (the lobby picks a room of up to 50: presence.js)
      return m === 'GET' && env.PRESENCE ? joinPresence(request, env) : notAllowed();
    case '/api/presence/rooms':
      return m === 'GET' && env.PRESENCE ? presenceRooms(env) : notAllowed();
    case '/api/me':
      return m === 'GET' ? me(request, env, ctx) : notAllowed();
    case '/api/auth/login':
      return m === 'GET' ? login(url, env) : notAllowed();
    case '/api/auth/callback':
      return m === 'GET' ? callback(request, url, env) : notAllowed();
    case '/api/auth/logout':
      return m === 'POST' ? logout(request, env) : notAllowed();
    case '/api/save':
      return m === 'PUT' ? save(request, env) : notAllowed();
    case '/api/act':
      return m === 'POST' ? act(request, url, env) : notAllowed();
    case '/api/plays':
      return m === 'GET' ? playsToday(env) : notAllowed();
    case '/api/custom':
      return m === 'GET' ? getContent(url, env, (await session(request, env))?.user) : notAllowed();
    case '/api/publish':
      return m === 'POST' ? jsonOnly(request) || publish(env, (await session(request, env))?.user) : notAllowed();
    case '/api/pull':
      return m === 'POST' ? jsonOnly(request) || pull(env, (await session(request, env))?.user) : notAllowed();
    case '/api/media': {
      const s = await session(request, env);
      if (m === 'GET') return listMedia(env, s?.user, url);
      // (a file's bytes as they are: never a form's type, which another site could send without asking)
      if (m === 'POST') return /^(multipart|application\/x-www-form|text\/plain)/.test(request.headers.get('Content-Type') || '') ? json({ error: 'Send the file as it is' }, 415) : upload(request, env, s?.user);
      return notAllowed();
    }
    default:
      // (a DELETE has no body, and the session cookie is SameSite: another site can't send one)
      if (url.pathname.startsWith('/api/media/')) return m === 'DELETE' ? deleteMedia(url, env, (await session(request, env))?.user) : notAllowed();
      if (url.pathname.startsWith('/api/admin/')) {
        if (m !== 'GET' && m !== 'DELETE' && jsonOnly(request)) return jsonOnly(request);
        // (a DELETE has no body; it can't come from another site's form, and the session cookie is SameSite)
        const user = (await session(request, env))?.user;
        if (!user) return json({ error: 'Not signed in' }, 401);
        return url.pathname === '/api/admin/staff' || url.pathname.startsWith('/api/admin/staff/') ? staff(request, url, env, user) : catalog(request, url, env, user);
      }
      return json({ error: 'Not found' }, 404);
  }
}

const notAllowed = () => json({ error: 'Method not allowed' }, 405);
/** null for a JSON request; else the 415 (a form on another site can't send JSON without asking first). */
const jsonOnly = (request) => ((request.headers.get('Content-Type') || '').startsWith('application/json') ? null : json({ error: 'Send JSON' }, 415));
const signInReady = (env) => Boolean(env.SITE && env.TWITCH_CLIENT_ID && env.TWITCH_CLIENT_SECRET);
const redirect = (to, cookies = []) => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};

/** The signed-in user's row (and the session's), or null. Keeps a session in use alive. */
async function session(request, env) {
  const id = parseCookies(request.headers.get('Cookie')).get(SESSION);
  if (!id) return null;
  const hash = await sha256(id);
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT s.expires_at, u.id, u.login, u.display_name, u.avatar, u.last_seen_at, u.created_at,
            u.followed_at, u.sub_tier, u.twitch_since, u.checked_at, u.refresh
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = ? AND s.expires_at > ?`,
  )
    .bind(hash, now)
    .first();
  if (!row) return null;
  return { hash, user: row };
}

async function me(request, env, ctx) {
  const s = await session(request, env);
  if (!s) return json({ user: null, signIn: signInReady(env) });
  const now = Date.now();
  // (Twitch asked again once a day, after answering: the card's up to date on the next visit)
  if (s.user.refresh && now - (s.user.checked_at || 0) > DAY && signInReady(env)) ctx.waitUntil(recheck(env, s.user, now).catch((err) => console.error(`recheck: ${err}`)));
  // (a day's use or more since the last time: push the expiry back and note the visit)
  if (now - s.user.last_seen_at > DAY) {
    await env.DB.batch([
      env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id_hash = ?').bind(now + SESSION_DAYS * DAY, s.hash),
      env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now, s.user.id),
    ]);
  }
  const { results } = await env.DB.prepare('SELECT key, value FROM saves WHERE user_id = ?').bind(s.user.id).all();
  const saved = { ...Object.fromEntries(results.map((r) => [r.key, r.value])), ...(await savedEconomy(env, s.user.id)) };
  const u = s.user;
  return json({
    user: {
      id: u.id,
      login: u.login,
      name: u.display_name,
      avatar: u.avatar,
      // admin mode: owner, admin or mod (src/roles.js), or null
      role: await roleOf(env, u),
      // the membership card: member since they followed (or, if they don't, since they signed in here)
      since: u.followed_at || u.created_at,
      following: Boolean(u.followed_at),
      tier: u.sub_tier ?? null,
      memberNo: memberNumber(u.id, u.followed_at || u.twitch_since || u.created_at),
    },
    save: saved,
    signIn: true,
  });
}

function login(url, env) {
  if (!signInReady(env)) return json({ error: 'Twitch sign-in isn’t set up' }, 503);
  const state = randomId(24);
  const back = safeReturn(url.searchParams.get('return'));
  const auth = new URL('https://id.twitch.tv/oauth2/authorize');
  auth.search = new URLSearchParams({
    response_type: 'code',
    client_id: env.TWITCH_CLIENT_ID,
    redirect_uri: `${env.SITE}/api/auth/callback`,
    // (who you are, and for the membership card: whether you follow the channel, and your sub)
    scope: SCOPES,
    state,
  });
  return redirect(auth.href, [cookie(STATE, `${state}.${encodeURIComponent(back)}`, { maxAge: 600, path: '/api/auth' })]);
}

async function callback(request, url, env) {
  const pending = parseCookies(request.headers.get('Cookie')).get(STATE) || '';
  const dot = pending.indexOf('.');
  const expected = dot > 0 ? pending.slice(0, dot) : '';
  const back = safeReturn(dot > 0 ? decodeURIComponent(pending.slice(dot + 1)) : '/');
  const clear = cookie(STATE, '', { maxAge: 0, path: '/api/auth' });
  const code = url.searchParams.get('code');
  // (turned down at Twitch, an old or forged link, or set up wrong: back to the front door)
  if (!code || !expected || url.searchParams.get('state') !== expected || !signInReady(env)) return redirect(back, [clear]);

  const tokenRes = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.TWITCH_CLIENT_ID,
      client_secret: env.TWITCH_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: `${env.SITE}/api/auth/callback`,
    }),
  });
  if (!tokenRes.ok) {
    console.error(`Twitch token exchange: ${tokenRes.status} ${await tokenRes.text()}`);
    return redirect(back, [clear]);
  }
  const { access_token: token, refresh_token: refresh } = await tokenRes.json();
  const userRes = await fetch('https://api.twitch.tv/helix/users', {
    headers: { Authorization: `Bearer ${token}`, 'Client-Id': env.TWITCH_CLIENT_ID },
  });
  if (!userRes.ok) {
    console.error(`Twitch users: ${userRes.status} ${await userRes.text()}`);
    return redirect(back, [clear]);
  }
  const tw = (await userRes.json()).data?.[0];
  if (!tw?.id) return redirect(back, [clear]);
  // the membership card: their follow and sub (kept as last known if Twitch won't say)
  const card = await membership(env, token, tw.id).catch(() => null);

  const now = Date.now();
  const id = randomId(32);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, login, display_name, avatar, created_at, last_seen_at, twitch_since, followed_at, sub_tier, checked_at, refresh)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET login = excluded.login, display_name = excluded.display_name,
         avatar = excluded.avatar, last_seen_at = excluded.last_seen_at, twitch_since = excluded.twitch_since,
         followed_at = CASE WHEN excluded.checked_at IS NULL THEN users.followed_at ELSE excluded.followed_at END,
         sub_tier = CASE WHEN excluded.checked_at IS NULL THEN users.sub_tier ELSE excluded.sub_tier END,
         checked_at = COALESCE(excluded.checked_at, users.checked_at), refresh = excluded.refresh`,
    ).bind(
      tw.id,
      tw.login,
      tw.display_name || tw.login,
      tw.profile_image_url || null,
      now,
      now,
      Date.parse(tw.created_at) || null,
      card?.followedAt ?? null,
      card ? card.tier : null,
      card ? now : null,
      await sealRefresh(env, refresh),
    ),
    env.DB.prepare('INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(id), tw.id, now, now + SESSION_DAYS * DAY),
    // (tidy up: sessions that ran out)
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
  ]);
  return redirect(back, [clear, cookie(SESSION, id, { maxAge: (SESSION_DAYS * DAY) / 1000 })]);
}

/** Ask Twitch again (once a day) for a member's follow and sub, with their refresh token. */
async function recheck(env, user, now) {
  const fresh = await refreshed(env, user.refresh);
  // (revoked at Twitch, or the app's secret changed: stop asking; the card says plain MEMBER)
  if (!fresh) return env.DB.prepare('UPDATE users SET refresh = NULL, sub_tier = NULL, checked_at = ? WHERE id = ?').bind(now, user.id).run();
  const card = await membership(env, fresh.token, user.id);
  if (!card) return env.DB.prepare('UPDATE users SET refresh = ?, checked_at = ? WHERE id = ?').bind(fresh.refresh, now, user.id).run();
  return env.DB.prepare('UPDATE users SET followed_at = ?, sub_tier = ?, refresh = ?, checked_at = ? WHERE id = ?').bind(card.followedAt, card.tier, fresh.refresh, now, user.id).run();
}

async function logout(request, env) {
  const s = await session(request, env);
  if (s) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(s.hash).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(SESSION, '', { maxAge: 0 }) });
}

async function act(request, url, env) {
  // (JSON only, as for saving)
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'Send JSON' }, 415);
  const s = await session(request, env);
  if (!s) return json({ error: 'Not signed in' }, 401);
  return actions(request, url, env, s.user);
}

async function save(request, env) {
  // (JSON only: a form on another site can't send it without asking first)
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return json({ error: 'Send JSON' }, 415);
  const s = await session(request, env);
  if (!s) return json({ error: 'Not signed in' }, 401);
  const checked = checkSave(await request.json().catch(() => null));
  if (checked.error) return json({ error: checked.error }, 400);
  const now = Date.now();
  const writes = [
    ...Object.entries(checked.set).map(([key, value]) =>
      env.DB.prepare(
        `INSERT INTO saves (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).bind(s.user.id, key, value, now),
    ),
    ...checked.remove.map((key) => env.DB.prepare('DELETE FROM saves WHERE user_id = ? AND key = ?').bind(s.user.id, key)),
  ];
  await env.DB.batch(writes);
  return json({ ok: true });
}
