// The deploy's fallback: start from the live catalogs only when they're sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preferLive } from '../../scripts/fetch-live.mjs';

const sample = JSON.parse(readFileSync(new URL('../../public/catalog.json', import.meta.url), 'utf8'));
const bigger = { ...sample, videos: [...sample.videos, { ...sample.videos[0], id: 'extra-tape', youtubeId: 'extraTape01' }] };

test('a valid live catalog with at least as many tapes replaces the committed one', () => {
  assert.equal(preferLive(sample, sample).use, true);
  assert.equal(preferLive(sample, bigger).use, true);
  assert.equal(preferLive(null, sample).use, true);
});

test('a smaller, broken or missing live catalog leaves the committed one', () => {
  assert.equal(preferLive(bigger, sample).use, false);
  assert.equal(preferLive(sample, { videos: [] }).use, false);
  assert.equal(preferLive(sample, null).use, false);
});
