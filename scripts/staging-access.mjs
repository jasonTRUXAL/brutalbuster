// Getting a script past staging's sign-in (Cloudflare Access), with a service token: a key
// Access gives to automated tools. Its two halves live in `.env.staging` at the repo root
// (git-ignored, like every .env.*), or in the environment:
//
//   CF_ACCESS_CLIENT_ID=...
//   CF_ACCESS_CLIENT_SECRET=...
//
// The token goes only to staging itself, never to anywhere else a page loads from (YouTube's
// thumbnails, fonts): `accessFor(url)` gives the headers for a URL on staging and nothing
// for any other, and `withAccess(context)` adds them to a Playwright context's requests to
// staging only. Nothing here prints them.
import fs from 'node:fs';

export const STAGING = 'staging.brutalbuster.com';

function load() {
  const env = { CF_ACCESS_CLIENT_ID: process.env.CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET: process.env.CF_ACCESS_CLIENT_SECRET };
  try {
    const file = new URL('../.env.staging', import.meta.url);
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(CF_ACCESS_CLIENT_ID|CF_ACCESS_CLIENT_SECRET)\s*=\s*(.*?)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    // (no file: the environment, or nothing)
  }
  return env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET ? { 'CF-Access-Client-Id': env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': env.CF_ACCESS_CLIENT_SECRET } : null;
}

const headers = load();

/** Whether there's a token to use. */
export const hasAccess = Boolean(headers);

/** The headers for `url` if it's on staging (and there's a token), else none. */
export function accessFor(url) {
  return headers && new URL(url).hostname === STAGING ? { ...headers } : {};
}

/**
 * Adds the token to a Playwright browser context's requests to staging, and only those.
 * (A page's WebSocket can't be given headers: it rides on the sign-in cookie Access sets
 * on the first page load instead.)
 */
export async function withAccess(context) {
  if (!headers) return false;
  await context.route(`https://${STAGING}/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...headers } }));
  return true;
}
