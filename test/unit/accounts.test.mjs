// Accounts: what a save may hold (src/saves.js), and the Worker's pure helpers
// (worker/http.js): cookies, ids, and never sending someone off-site after signing in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSave, SAVE_KEYS, SERVER_KEYS, MAX_VALUE } from '../../src/saves.js';
import { parseCookies, cookie, safeReturn, randomId, sha256 } from '../../worker/http.js';

test('a save holds only the progress keys, as text, not too big', () => {
  assert.deepEqual(checkSave({ set: { 'bb.car': '{}' }, remove: ['bb.frontDoor'] }), { set: { 'bb.car': '{}' }, remove: ['bb.frontDoor'] });
  assert.match(checkSave({ set: { 'bb.graphics': 'hd' } }).error, /unknown key/);
  // (tokens and prizes are the server's to change: economy.js)
  for (const key of SERVER_KEYS) assert.match(checkSave({ set: { [key]: '{}' } }).error, /unknown key/);
  assert.match(checkSave({ set: { 'bb.car': 5 } }).error, /isn't text/);
  assert.match(checkSave({ set: { 'bb.car': 'x'.repeat(MAX_VALUE + 1) } }).error, /too big/);
  assert.match(checkSave({ remove: ['nope'] }).error, /unknown key/);
  assert.match(checkSave({}).error, /nothing/);
  assert.match(checkSave(null).error, /not an object/);
  assert.match(checkSave([]).error, /not an object/);
  // (set and removed at once: the set wins)
  assert.deepEqual(checkSave({ set: { 'bb.car': '{}' }, remove: ['bb.car'] }), { set: { 'bb.car': '{}' }, remove: [] });
  assert.ok(SAVE_KEYS.includes('bb.car') && SAVE_KEYS.includes('bb.frontDoor'));
  assert.ok(SERVER_KEYS.includes('bb.member') && SERVER_KEYS.includes('bb.prizes'));
});

test('cookies: read, and written HttpOnly, Secure and SameSite=Lax', () => {
  const c = parseCookies('a=1; __Host-bb_session=abc.def ; b=x=y');
  assert.equal(c.get('a'), '1');
  assert.equal(c.get('__Host-bb_session'), 'abc.def');
  assert.equal(c.get('b'), 'x=y');
  assert.equal(parseCookies(null).size, 0);
  assert.equal(cookie('s', 'v', { maxAge: 60 }), 's=v; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=60');
  assert.equal(cookie('s', '', { maxAge: 0, path: '/api/auth' }), 's=; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
});

test('after signing in, back to a page on this site and never another', () => {
  assert.equal(safeReturn('/?tape=abc'), '/?tape=abc');
  assert.equal(safeReturn('/t/abc/'), '/t/abc/');
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example/', 'evil', '', null, '/\nx', `/${'a'.repeat(600)}`]) {
    assert.equal(safeReturn(bad), '/', String(bad));
  }
});

test('session ids are random and stored only as a hash', async () => {
  const a = randomId();
  assert.match(a, /^[\w-]{43}$/);
  assert.notEqual(a, randomId());
  assert.equal(await sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
