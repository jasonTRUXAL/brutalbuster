// The membership card from Twitch: a real barcode (Code 128, src/barcode.js) that reads
// "Created by Lavarinth", a member number from the Twitch account with a check digit
// (membership.js), and the refresh token kept sealed (worker/http.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { code128, barcodeSvg } from '../../src/barcode.js';
import { memberNumber, luhn, cardNumber } from '../../src/membership.js';
import { seal, unseal } from '../../worker/http.js';

// Code 128's symbols as Wikipedia's table gives them (value 0, 1, 2, 104 Start B, Stop):
// enough to read a code back independently of how it was made.
const KNOWN = { '212222': 0, '222122': 1, '211214': 104 };

/** Read a Code 128 B barcode back: its widths, six to a symbol, the stop's seven last. */
function read(widths) {
  const symbols = [];
  for (let i = 0; i < widths.length - 7; i += 6) symbols.push(widths.slice(i, i + 6).join(''));
  return { symbols, stop: widths.slice(-7).join('') };
}

test('the barcode is real Code 128 B: start, the text, a check symbol, stop', () => {
  const text = 'Created by Lavarinth';
  const w = code128(text);
  const { symbols, stop } = read(w);
  assert.equal(stop, '2331112');
  assert.equal(KNOWN[symbols[0]], 104, 'Start B');
  assert.equal(symbols.length, text.length + 2, 'start, 20 characters, check');
  for (const s of symbols) assert.equal([...s].reduce((a, b) => a + Number(b), 0), 11, 'every symbol is 11 modules');
  assert.equal(w.reduce((a, b) => a + b, 0), 11 * (text.length + 2) + 13);
  // (' ' is value 0, '!' value 1: their symbols, and the check symbol, worked by hand)
  const two = read(code128(' !')).symbols;
  assert.equal(KNOWN[two[1]], 0);
  assert.equal(KNOWN[two[2]], 1);
  assert.equal(two[3], '121223', 'the check symbol: (104 + 0·1 + 1·2) % 103 = 3, whose widths are 121223');
  assert.throws(() => code128('é'));
  assert.match(barcodeSvg(text), /^<svg viewBox="0 0 275 30"/, '255 modules and a quiet zone either side');
});

test('a member number: when they followed, their Twitch id, a check digit', () => {
  const no = memberNumber('25121723', Date.UTC(2016, 7, 14));
  assert.equal(no.length, 15);
  assert.ok(no.startsWith('1608'), 'followed in August 2016');
  assert.equal(no.slice(4, 14), '0025121723');
  // (a whole number passes Luhn's check: its own check digit is 0)
  assert.equal(luhn(no), '0');
  assert.notEqual(memberNumber('25121724', Date.UTC(2016, 7, 14)), no, 'another person, another number');
  assert.equal(cardNumber(no), '1608 002512 17237');
  assert.equal(cardNumber('18902900'), '1890 2900', 'a guest\'s');
  assert.equal(luhn('7992739871'), '3', 'the textbook example');
});

test('a sealed token reads back only with the same secret, and not if it was touched', async () => {
  const sealed = await seal('refresh-me', 'secret-a', 'test');
  assert.ok(!sealed.includes('refresh-me'));
  assert.equal(await unseal(sealed, 'secret-a', 'test'), 'refresh-me');
  assert.equal(await unseal(sealed, 'secret-b', 'test'), null);
  assert.equal(await unseal(sealed, 'secret-a', 'other'), null);
  const touched = sealed.slice(0, -2) + (sealed.endsWith('A') ? 'BB' : 'AA');
  assert.equal(await unseal(touched, 'secret-a', 'test'), null);
  assert.notEqual(await seal('refresh-me', 'secret-a', 'test'), sealed, 'a new nonce each time');
});
