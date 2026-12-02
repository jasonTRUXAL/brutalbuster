#!/usr/bin/env node
// Before the deploy restocks from YouTube, start from what the live store has on its
// shelves. If the restock then fails (YouTube unreachable, over quota, or a result that
// fails validation, all of which `npm run sync` handles by leaving the file alone), the
// deploy ships the live catalogs again instead of the small RSS samples committed in
// public/, so a bad hour at YouTube can't shrink the store to a handful of tapes.
//
//   node scripts/fetch-live.mjs --site https://brutalbuster.com/
//
// A live catalog only replaces the committed one if it passes the catalog contract
// (src/catalog-schema.js) and holds at least as many tapes; otherwise the committed file
// stays. Never fails the job: whatever happens, the committed files are still there.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from '../src/catalog-schema.js';
import { catalogTargets } from './lib/build-catalog.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Should the live catalog replace the committed one? { use, why } */
export function preferLive(committed, live) {
  if (!live || typeof live !== 'object') return { use: false, why: 'no live catalog' };
  const { errors } = validateCatalog(live);
  if (errors.length) return { use: false, why: `the live one fails the contract (${errors[0]})` };
  const have = committed?.videos?.length ?? 0;
  if (live.videos.length < have) return { use: false, why: `the live one has fewer tapes (${live.videos.length} < ${have})` };
  return { use: true, why: `${live.videos.length} tapes` };
}

async function main() {
  const i = process.argv.indexOf('--site');
  const site = i > 0 ? process.argv[i + 1] : null;
  if (!site) throw new Error('Give --site <the live store’s address>');
  const base = site.endsWith('/') ? site : `${site}/`;
  const configFile = resolve(ROOT, 'store.config.json');
  const config = existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {};
  for (const a of catalogTargets(config)) {
    const file = resolve(ROOT, a.out);
    const url = `${base}${basename(a.out)}`;
    let live = null;
    try {
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      live = await res.json();
    } catch (err) {
      console.warn(`⚠ ${a.name}: couldn't read ${url} (${err.message}); keeping ${a.out}`);
      continue;
    }
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    const { use, why } = preferLive(committed, live);
    if (use) {
      writeFileSync(file, `${JSON.stringify(live, null, 2)}\n`);
      console.log(`✔ ${a.name}: starting from the live ${basename(a.out)} (${why})`);
    } else {
      console.warn(`⚠ ${a.name}: keeping ${a.out}: ${why}`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.warn(`⚠ ${err.message}`);
  });
}
