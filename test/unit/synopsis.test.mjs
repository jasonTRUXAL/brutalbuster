// The held tape's blurb: a YouTube description less its links, sponsor read and sign-off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synopsis } from '../../src/catalog.js';

test('the sponsor read, chapters, links and sign-off come out; the blurb stays', () => {
  const d = `Get a FREE Caraway Mini Fry Pan with your 3rd box of HelloFresh, with code BRUTALMOOSECRWY https://bit.ly/4x1AFIv!

Chef Ian is back and he's happier than ever (?)
Comparing Wendy's foods with Burger King's foods in this episode of brutalfoods.

special thanks go @HotDad for singing and gyrating

0:00 intro
2:09 coke-off
24:42 song time w/ @HotDad

My second channel » https://www.youtube.com/moose2
Support me on Patreon » http://www.patreon.com/brutalmoose

Background music provided by Epidemic Sound.`;
  assert.equal(synopsis(d), "Chef Ian is back and he's happier than ever (?)\nComparing Wendy's foods with Burger King's foods in this episode of brutalfoods.");
});

test('empty headings go, and nothing left is empty', () => {
  assert.equal(synopsis('A new game that\'s all the rage.\n\nOTHER LINKS'), "A new game that's all the rage.");
  assert.equal(synopsis('OTHER LINKS\n\nhttps://example.com'), '');
  assert.equal(synopsis(), '');
});
