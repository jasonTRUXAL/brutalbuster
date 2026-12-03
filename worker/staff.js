// Who's staff here (src/roles.js has what each may do): owners are the ADMINS var; admins
// and mods are the roles table, added and removed in admin mode's Staff tab.
//
//   GET    /api/admin/staff         the owners and everyone added, and who added them (owners, admins)
//   POST   /api/admin/staff         { login, role }: a Twitch name, made an admin or mod
//   DELETE /api/admin/staff/<id>    their role taken away
import { json } from './http.js';
import { can, canManage, roleFrom } from '../src/roles.js';

const bad = (error, status = 400) => json({ error }, status);

/** The role `user` has here (owner, admin, mod), or null. */
export async function roleOf(env, user) {
  if (!user) return null;
  if (roleFrom(env.ADMINS, user.id, null)) return 'owner';
  const row = await env.DB.prepare('SELECT role FROM roles WHERE user_id = ?').bind(String(user.id)).first().catch(() => null); // (before migration 0006: nobody)
  return roleFrom('', user.id, row?.role);
}

let appToken = null; // { token, until }: Twitch's app access token, for looking a name up

/** A Twitch account by its login: { id, login, name }, or null. Someone who's signed in here first; else Twitch is asked. */
async function lookUp(env, login) {
  const known = await env.DB.prepare('SELECT id, login, display_name FROM users WHERE login = ?').bind(login).first();
  if (known) return { id: known.id, login: known.login, name: known.display_name };
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) return null;
  if (!appToken || appToken.until < Date.now()) {
    const res = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET, grant_type: 'client_credentials' }),
    });
    if (!res.ok) return null;
    const t = await res.json();
    appToken = { token: t.access_token, until: Date.now() + (t.expires_in - 600) * 1000 };
  }
  const res = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(login)}`, { headers: { Authorization: `Bearer ${appToken.token}`, 'Client-Id': env.TWITCH_CLIENT_ID } });
  const tw = res.ok ? (await res.json()).data?.[0] : null;
  return tw ? { id: tw.id, login: tw.login, name: tw.display_name || tw.login } : null;
}

export async function staff(request, url, env, user) {
  const role = await roleOf(env, user);
  if (!can(role, 'staff')) return bad('Owners and admins only', 403);
  const id = url.pathname.split('/')[4]; // /api/admin/staff/<id>
  const m = request.method;

  if (m === 'GET' && !id) {
    const rows = (await env.DB.prepare('SELECT r.*, u.display_name AS adder FROM roles r LEFT JOIN users u ON u.id = r.added_by ORDER BY r.role, r.display_name').all()).results;
    const ownerIds = String(env.ADMINS || '').split(',').map((s) => s.trim()).filter((s) => s && s !== '*');
    const owners = ownerIds.length ? (await env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${ownerIds.map(() => '?').join(', ')})`).bind(...ownerIds).all()).results : [];
    const named = Object.fromEntries(owners.map((u) => [u.id, u.display_name]));
    return json({
      me: role,
      everyone: String(env.ADMINS || '').includes('*'), // (staging: everyone who gets in is an owner)
      owners: ownerIds.map((o) => ({ id: o, name: named[o] || `#${o}` })),
      staff: rows.map((r) => ({ id: r.user_id, login: r.login, name: r.display_name, role: r.role, addedBy: r.adder || `#${r.added_by}`, at: r.added_at })),
    });
  }

  if (m === 'POST' && !id) {
    const body = (await request.json().catch(() => null)) || {};
    const login = String(body.login || '').trim().replace(/^@/, '').toLowerCase().slice(0, 40);
    if (!/^[a-z0-9_]{1,25}$/.test(login)) return bad('That isn’t a Twitch name');
    if (!canManage(role, body.role)) return bad(role === 'admin' ? 'Admins can add mods; only an owner can add an admin' : 'Pick admin or mod', 403);
    const who = await lookUp(env, login);
    if (!who) return bad(`Twitch has no one called ${login}`, 404);
    if (roleFrom(env.ADMINS, who.id, null) === 'owner' && !String(env.ADMINS).includes('*')) return bad(`${who.name} is an owner already`);
    const had = await env.DB.prepare('SELECT role FROM roles WHERE user_id = ?').bind(who.id).first();
    if (had && !canManage(role, had.role)) return bad(`${who.name} is an admin: only an owner can change that`, 403);
    await env.DB.prepare(
      `INSERT INTO roles (user_id, login, display_name, role, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET login = excluded.login, display_name = excluded.display_name, role = excluded.role, added_by = excluded.added_by, added_at = excluded.added_at`,
    )
      .bind(who.id, who.login, who.name, body.role, String(user.id), Date.now())
      .run();
    return json({ ok: true, name: who.name, role: body.role });
  }

  if (m === 'DELETE' && id) {
    const had = await env.DB.prepare('SELECT role, display_name FROM roles WHERE user_id = ?').bind(id).first();
    if (!had) return bad('They aren’t staff', 404);
    if (!canManage(role, had.role)) return bad('Only an owner can take away an admin', 403);
    await env.DB.prepare('DELETE FROM roles WHERE user_id = ?').bind(id).run();
    return json({ ok: true, name: had.display_name });
  }

  return bad('Not found', 404);
}
