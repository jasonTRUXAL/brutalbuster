#!/usr/bin/env node
// Has a channel uploaded something the live store doesn't have yet? The hourly run in
// .github/workflows/deploy.yml asks this before restocking, so a new video is on the
// shelves within the hour while a quiet hour costs nothing: it reads each channel's public
// feed (its 15 newest uploads: no API key, no quota) and the live site's catalogs.
//
//   node scripts/check-new.mjs --write public/feed-seen.json
//       what the feeds list now (the deploy publishes it with the site)
//   node scripts/check-new.mjs --site https://owner.github.io/repo/
//       prints new=true or new=false (and adds it to $GITHUB_OUTPUT, if there is one)
//
// A video counts as new if it's in a feed, not on the live site's shelves, and wasn't in
// the feeds when the site was last deployed (feed-seen.json). That last part stops a
// video the restock leaves off (a Short, a live stream, one hidden in
// catalog.overrides.json) from setting off a restock every hour; the daily restock picks
// up anything that changes later, like a premiere going public.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChannel } from './lib/youtube-parse.mjs';
import { channelFeed } from './lib/youtube-feed.mjs';
import { catalogTargets } from './lib/build-catalog.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};

/** { areaId: [youtubeId, …] } from each area's channel feed (Shorts left out). */
async function feeds(areas) {
  const out = {};
  for (const a of areas) {
    const channel = parseChannel(a.config.youtube?.channel);
    if (!channel) continue;
    const { videos } = await channelFeed(channel);
    out[a.id] = videos.filter((v) => !v.shortsLink).map((v) => v.youtubeId);
  }
  return out;
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

async function main() {
  const config = JSON.parse(readFileSync(resolve(ROOT, 'store.config.json'), 'utf8'));
  const areas = catalogTargets(config);
  const write = arg('write');
  if (write) {
    writeFileSync(resolve(ROOT, write), `${JSON.stringify(await feeds(areas))}\n`);
    console.log(`Wrote ${write}`);
    return;
  }
  const site = arg('site');
  if (!site) throw new Error('Give --write <file> or --site <the live store’s address>');
  const base = site.endsWith('/') ? site : `${site}/`;
  let isNew = false;
  let now;
  try {
    now = await feeds(areas);
  } catch (err) {
    // (YouTube's feeds have the odd bad hour: wait for the next check)
    console.warn(`Couldn't read a channel's feed (${err.message}): not restocking this hour.`);
    now = {};
  }
  const seen = await getJson(`${base}feed-seen.json`).catch(() => null);
  for (const a of areas) {
    if (!now[a.id]?.length) continue;
    const shelved = await getJson(`${base}${basename(a.out)}`)
      .then((c) => new Set(c.videos.map((v) => v.youtubeId || v.id)))
      .catch(() => null);
    const fresh = now[a.id].filter((id) => !shelved?.has(id) && !seen?.[a.id]?.includes(id));
    console.log(`${a.name}: ${fresh.length ? `new ${fresh.join(', ')}` : 'nothing new'}`);
    if (fresh.length) isNew = true;
  }
  console.log(`new=${isNew}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `new=${isNew}\n`);
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exit(1);
});
