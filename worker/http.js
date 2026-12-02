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

const unb64url = (text) => Uint8Array.from(atob(String(text).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** An AES-GCM key for sealing, derived from a secret (HKDF, SHA-256), for one `purpose`. */
async function sealKey(secret, purpose) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(purpose) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** `text` sealed with a key from `secret`: unreadable (and untouchable) without it. base64url. */
export async function seal(text, secret, purpose = 'bb-seal') {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(secret, purpose), new TextEncoder().encode(text)));
  const out = new Uint8Array(iv.length + box.length);
  out.set(iv);
  out.set(box, iv.length);
  return b64url(out);
}

/** What seal() sealed, or null if it was sealed with another secret or tampered with. */
export async function unseal(sealed, secret, purpose = 'bb-seal') {
  try {
    const bytes = unb64url(sealed);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await sealKey(secret, purpose), bytes.slice(12));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** A JSON response that's never cached. */
export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}
