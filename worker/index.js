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
//
// Bindings (wrangler.jsonc): DB (D1, migrations/), ASSETS (dist/), SITE (the store's own
// address, for Twitch to send people back to: wrangler dev's request URLs name the live
// domain, so it's set, not read off the request), TWITCH_CLIENT_ID (a var) and
// TWITCH_CLIENT_SECRET (a secret: Cloudflare's dashboard, or .dev.vars locally).
// Signed in is a random id in an HttpOnly cookie; only its hash is in the database.
import { checkSave } from '../src/saves.js';
import { cookie, json, parseCookies, randomId, safeReturn, sha256 } from './http.js';
import { actions, isAdmin, savedEconomy } from './economy.js';

const SESSION = '__Host-bb_session';
const STATE = 'bb_oauth'; // (the sign-in in progress: Twitch's `state`, and where to return)
const SESSION_DAYS = 30;
const DAY = 86400000;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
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
    case '/api/me':
      return m === 'GET' ? me(request, env) : notAllowed();
    case '/api/auth/login':
      return m === 'GET' ? login(url, env) : notAllowed();
    case '/api/auth/callback':
      return m === 'GET' ? callback(request, url, env, ctx) : notAllowed();
    case '/api/auth/logout':
      return m === 'POST' ? logout(request, env) : notAllowed();
    case '/api/save':
      return m === 'PUT' ? save(request, env) : notAllowed();
    case '/api/act':
      return m === 'POST' ? act(request, url, env) : notAllowed();
    default:
      return json({ error: 'Not found' }, 404);
  }
}

const notAllowed = () => json({ error: 'Method not allowed' }, 405);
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
    `SELECT s.expires_at, u.id, u.login, u.display_name, u.avatar, u.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = ? AND s.expires_at > ?`,
  )
    .bind(hash, now)
    .first();
  if (!row) return null;
  return { hash, user: row };
}

async function me(request, env) {
  const s = await session(request, env);
  if (!s) return json({ user: null, signIn: signInReady(env) });
  const now = Date.now();
  // (a day's use or more since the last time: push the expiry back and note the visit)
  if (now - s.user.last_seen_at > DAY) {
    await env.DB.batch([
      env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id_hash = ?').bind(now + SESSION_DAYS * DAY, s.hash),
      env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now, s.user.id),
    ]);
  }
  const { results } = await env.DB.prepare('SELECT key, value FROM saves WHERE user_id = ?').bind(s.user.id).all();
  const saved = { ...Object.fromEntries(results.map((r) => [r.key, r.value])), ...(await savedEconomy(env, s.user.id)) };
  return json({
    user: { id: s.user.id, login: s.user.login, name: s.user.display_name, avatar: s.user.avatar, admin: isAdmin(env, s.user) },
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
    // (no `scope`: who you are is all this needs; the loyalty bonus will ask for more)
    state,
  });
  return redirect(auth.href, [cookie(STATE, `${state}.${encodeURIComponent(back)}`, { maxAge: 600, path: '/api/auth' })]);
}

async function callback(request, url, env, ctx) {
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
  const { access_token: token } = await tokenRes.json();
  const userRes = await fetch('https://api.twitch.tv/helix/users', {
    headers: { Authorization: `Bearer ${token}`, 'Client-Id': env.TWITCH_CLIENT_ID },
  });
  // (the token's only needed for that one question: hand it back)
  ctx.waitUntil(
    fetch('https://id.twitch.tv/oauth2/revoke', { method: 'POST', body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, token }) }).catch(() => {}),
  );
  if (!userRes.ok) {
    console.error(`Twitch users: ${userRes.status} ${await userRes.text()}`);
    return redirect(back, [clear]);
  }
  const tw = (await userRes.json()).data?.[0];
  if (!tw?.id) return redirect(back, [clear]);

  const now = Date.now();
  const id = randomId(32);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, login, display_name, avatar, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET login = excluded.login, display_name = excluded.display_name,
         avatar = excluded.avatar, last_seen_at = excluded.last_seen_at`,
    ).bind(tw.id, tw.login, tw.display_name || tw.login, tw.profile_image_url || null, now, now),
    env.DB.prepare('INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(id), tw.id, now, now + SESSION_DAYS * DAY),
    // (tidy up: sessions that ran out)
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
  ]);
  return redirect(back, [clear, cookie(SESSION, id, { maxAge: (SESSION_DAYS * DAY) / 1000 })]);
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
