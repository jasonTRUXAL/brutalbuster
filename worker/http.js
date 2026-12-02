// Small, pure helpers for the Worker (worker/index.js): cookies, ids, where to send
// someone back to after signing in. No bindings, so the unit tests import them directly.

/** The request's cookies, as a Map. */
export function parseCookies(header) {
  const out = new Map();
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (name && !out.has(name)) out.set(name, part.slice(i + 1).trim());
  }
  return out;
}

/** A Set-Cookie value: HttpOnly and Secure always (browsers treat localhost as secure). */
export function cookie(name, value, { maxAge, path = '/' } = {}) {
  const parts = [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'Secure', 'SameSite=Lax'];
  if (maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  return parts.join('; ');
}

/**
 * Where to go after signing in: a path on this site (with its query), else the front
 * door. Never another site (`//evil.example`, `/\evil.example`, a full URL).
 */
export function safeReturn(path) {
  const p = String(path || '');
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\') || p.length > 512) return '/';
  if ([...p].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return '/';
  return p;
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A random id, `bytes` long, base64url. */
export function randomId(bytes = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** SHA-256 of a string, as hex. */
export async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A JSON response that's never cached. */
export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}
