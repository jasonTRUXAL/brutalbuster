// Getting a script past staging's sign-in (Cloudflare Access), with a service token: a key
// Access gives to automated tools. Its two halves live in `.env.staging` at the repo root
// (git-ignored, like every .env.*; in a git worktree, the main checkout's will do), or in
// the environment:
//
//   CF_ACCESS_CLIENT_ID=...
//   CF_ACCESS_CLIENT_SECRET=...
//
// The token goes only to staging itself, never to anywhere else a page loads from (YouTube's
// thumbnails, fonts): `accessFor(url)` gives the headers for a URL on staging and nothing
// for any other, and `withAccess(context)` lets a Playwright context in. Nothing here
// prints them. Staging is a production build: no `window.__bb`, so a test drives it like a
// person (Enter as guest, keys, dragging to look) and reads the ` debug overlay (?debug).
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const STAGING = 'staging.brutalbuster.com';
const KEYS = ['CF_ACCESS_CLIENT_ID', 'CF_ACCESS_CLIENT_SECRET'];

function load() {
  const env = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  // (this checkout's .env.staging, or the main checkout's, from a git worktree)
  const here = fileURLToPath(new URL('..', import.meta.url));
  let main = here;
  try {
    const common = execSync('git rev-parse --git-common-dir', { cwd: here, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    main = path.dirname(path.resolve(here, common));
  } catch {
    // (not a git checkout)
  }
  for (const dir of new Set([here, main])) {
    let text = '';
    try {
      text = fs.readFileSync(path.join(dir, '.env.staging'), 'utf8');
    } catch {
      continue; // (no file there)
    }
    for (const line of text.split(/\r?\n/)) {
      const eq = line.indexOf('=');
      const key = line.slice(0, eq).trim();
      if (eq > 0 && KEYS.includes(key) && !env[key]) env[key] = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    }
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
 * Lets a Playwright browser context into staging, the token never in the browser itself:
 * its requests to staging (and only those) get it added on their way out, and its presence
 * WebSocket, which a page can't give headers to (and Access sets no cookie for a service
 * token), is opened from here, in Node, with the token, and relayed to the page. (Don't
 * use `extraHTTPHeaders` for this: the browser would send the token everywhere, YouTube
 * and Google Fonts included.)
 */
export async function withAccess(context) {
  if (!headers) return false;
  await context.route(`https://${STAGING}/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...headers } }));
  await context.routeWebSocket(`wss://${STAGING}/api/presence`, (ws) => {
    const up = new WebSocket(`wss://${STAGING}/api/presence`, { headers });
    up.binaryType = 'arraybuffer';
    const queue = [];
    up.onopen = () => {
      for (const m of queue.splice(0)) up.send(m);
    };
    up.onmessage = (e) => ws.send(typeof e.data === 'string' ? e.data : Buffer.from(e.data));
    up.onclose = () => ws.close();
    up.onerror = () => {};
    ws.onMessage((m) => (up.readyState === WebSocket.OPEN ? up.send(m) : queue.push(m)));
    ws.onClose(() => up.close());
  });
  return true;
}
