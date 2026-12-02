// What Twitch says about a member, for their membership card: when they started following
// the channel (TWITCH_CHANNEL, a var: brutalmoose) and their subscription tier. Asked with
// the member's own token (scopes user:read:follows and user:read:subscriptions): at
// sign-in, and once a day after with the refresh token kept (sealed) in the users table.
import { seal, unseal } from './http.js';

const HELIX = 'https://api.twitch.tv/helix';
export const SCOPES = 'user:read:follows user:read:subscriptions';
const SEALED_AS = 'bb-twitch-refresh';

let channelId = null; // (looked up once per Worker)

const ask = (env, token, path) => fetch(`${HELIX}${path}`, { headers: { Authorization: `Bearer ${token}`, 'Client-Id': env.TWITCH_CLIENT_ID } });

/**
 * The member's follow and subscription: { followedAt (ms, or null), tier (0 none, 1–3) },
 * or null if Twitch couldn't be asked (a token without the scopes, Twitch down).
 */
export async function membership(env, token, userId) {
  if (!channelId) {
    const res = await ask(env, token, `/users?login=${encodeURIComponent(env.TWITCH_CHANNEL || 'brutalmoose')}`);
    channelId = res.ok ? (await res.json()).data?.[0]?.id || null : null;
    if (!channelId) return null;
  }
  const q = `broadcaster_id=${channelId}&user_id=${encodeURIComponent(userId)}`;
  const [follows, sub] = await Promise.all([ask(env, token, `/channels/followed?${q}`), ask(env, token, `/subscriptions/user?${q}`)]);
  if (!follows.ok) return null;
  const followed = (await follows.json()).data?.[0]?.followed_at;
  // (not subscribed: a 404)
  let tier = 0;
  if (sub.ok) tier = Math.round(Number((await sub.json()).data?.[0]?.tier || 0) / 1000);
  else if (sub.status !== 404) return null;
  return { followedAt: followed ? Date.parse(followed) : null, tier: Math.max(0, Math.min(3, tier)) };
}

/** A fresh access token from a sealed refresh token: { token, refresh (sealed, the new one) }, or null. */
export async function refreshed(env, sealedRefresh) {
  const refresh = sealedRefresh && (await unseal(sealedRefresh, env.TWITCH_CLIENT_SECRET, SEALED_AS));
  if (!refresh) return null;
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: refresh }),
  });
  if (!res.ok) return null;
  const t = await res.json();
  return { token: t.access_token, refresh: await sealRefresh(env, t.refresh_token) };
}

/** A refresh token, sealed for the users table. */
export const sealRefresh = (env, refresh) => (refresh ? seal(refresh, env.TWITCH_CLIENT_SECRET, SEALED_AS) : null);
