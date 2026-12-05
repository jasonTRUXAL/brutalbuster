// Turns raw channel data into a catalog.json object. Pure (no network, no files)
// so the shelving rules can be unit tested.
import { slug, SCHEMA_VERSION } from '../../src/catalog-schema.js';
import { findYear, trimDescription } from './youtube-parse.mjs';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Catch-all playlists say when something was uploaded, not what it is — never make them aisles.
const CATCH_ALL_PLAYLISTS = [/^(the )?latest\b/i, /^new(est)? (uploads|videos)$/i, /^popular (uploads|videos)$/i, /^(all )?uploads$/i, /^favou?rites$/i, /^liked videos$/i];

/**
 * @param {object} p
 * @param {object} p.config      store.config.json
 * @param {object} p.overrides   catalog.overrides.json, keyed by YouTube id
 * @param {{title: string, url: string}} p.channel
 * @param {Array<object>} p.videos  raw videos: { youtubeId, title, description, tags, publishedAt, duration, seconds, live, shortsLink }
 * @param {Map<string, Array<{title: string, size: number}>>} p.memberships  video id -> playlists it's in
 * @param {string[]} [p.playthroughs]  the Full Playthroughs playlist's video ids, in its order
 *                                     (`youtube.fullPlaythroughs`; Streams' box sets)
 * @param {string} [p.now]       ISO timestamp (injectable for tests)
 * @returns {{ catalog: object, skipped: number }}
 */
export function buildCatalog({ config = {}, overrides = {}, channel, videos: raw, memberships = new Map(), playthroughs = [], now = new Date().toISOString() }) {
  const yt = config.youtube || {};
  const aisleRules = (config.aisles || []).map((a) => ({
    id: slug(a.name),
    name: a.name,
    color: a.color,
    patterns: (a.match || []).map((m) => new RegExp(`\\b${escapeRe(m)}\\b`, 'i')),
  }));
  const aisles = new Map(aisleRules.map((a) => [a.id, { id: a.id, name: a.name, ...(a.color && { color: a.color }) }]));
  const ensureAisle = (name) => {
    const id = slug(name);
    if (!aisles.has(id)) aisles.set(id, { id, name });
    return id;
  };
  const ruleFor = (text) => aisleRules.find((a) => a.patterns.some((p) => p.test(text)))?.id;
  const cleanups = (yt.titleCleanup || []).map((r) => new RegExp(r, 'gi'));
  const defaultAisle = yt.defaultAisle || 'Rare Finds';
  const byYear = yt.aislesBy === 'year';
  const ignored = [...CATCH_ALL_PLAYLISTS, ...(yt.ignorePlaylists || []).map((n) => new RegExp(`^${escapeRe(n)}$`, 'i'))];
  // "Game Reviews | brutalmoose" -> "Game Reviews"; same for "Some Video - brutalmoose"
  const channelTag = channel?.title ? new RegExp(`\\s*[|:–—-]\\s*${escapeRe(channel.title)}\\s*$`, 'i') : null;
  const untag = (s) => (channelTag && s.replace(channelTag, '').trim()) || s;

  const videos = [];
  let skipped = 0;
  for (const v of raw) {
    const o = overrides[v.youtubeId] || {};
    const looksShort = v.shortsLink || /#shorts?\b/i.test(`${v.title} ${v.description}`) || (v.seconds > 0 && v.seconds <= 60);
    if (o.hidden || v.live || (yt.skipShorts !== false && looksShort && !o.aisle)) {
      skipped++;
      continue;
    }
    let title = untag(v.title);
    for (const re of cleanups) title = title.replace(re, '');
    title = title.trim() || v.title;

    // Aisle priority: manual override → the channel's own playlists (mapped onto a
    // configured aisle when the playlist name matches one) → keywords → default.
    // With `aislesBy: "year"` it's override → the year it went up → default instead.
    let aisle = o.aisle ? ensureAisle(o.aisle) : null;
    if (byYear) {
      const year = /^\d{4}/.exec(v.publishedAt || '')?.[0];
      if (!aisle && year) aisle = ensureAisle(year);
    } else {
      const lists = (memberships.get(v.youtubeId) || [])
        .filter((l) => !ignored.some((re) => re.test(l.title)))
        .map((l) => ({ ...l, title: untag(l.title) }))
        .sort((a, b) => a.size - b.size);
      if (!aisle && yt.aislesFromPlaylists !== false && lists.length) {
        aisle = lists.map((l) => ruleFor(l.title)).find(Boolean) || ensureAisle(lists[0].title);
      }
      if (!aisle) aisle = ruleFor(`${title}\n${(v.tags || []).join(' ')}`);
    }
    if (!aisle) aisle = ensureAisle(defaultAisle);

    // "Dead Grandma Tapes | Mystery Tapes" on the Mystery Tapes shelf → "Dead Grandma Tapes"
    const series = new RegExp(`\\s*[|:–—-]\\s*${escapeRe(aisles.get(aisle).name)}\\s*$`, 'i');
    if (series.test(title) && title.replace(series, '').trim()) title = title.replace(series, '').trim();

    videos.push({
      id: v.youtubeId,
      youtubeId: v.youtubeId,
      title: o.title || title,
      description: o.description ?? trimDescription(v.description),
      aisle,
      year: o.year ?? findYear(title, v.description?.split('\n')[0]),
      duration: v.duration || '',
      publishedAt: v.publishedAt || '',
      ...(Number.isInteger(v.views) && v.views >= 0 ? { views: v.views } : {}),
      ...(o.cover ? { cover: o.cover } : {}),
    });
  }

  let shelved = [...aisles.values()].filter((a) => videos.some((v) => v.aisle === a.id));
  if (byYear) {
    // newest year first, then any overridden aisles, then the default (undated) one;
    // newest video first within each
    const yearOf = (a) => (/^\d{4}$/.test(a.name) ? Number(a.name) : a.id === slug(defaultAisle) ? -2 : -1);
    shelved = shelved.sort((a, b) => yearOf(b) - yearOf(a));
    videos.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
  }

  const catalog = {
    schemaVersion: SCHEMA_VERSION,
    source: 'youtube',
    generatedAt: now,
    store: {
      ...(config.store || {}),
      channelUrl: channel.url,
      channelName: channel.title,
    },
    aisles: shelved,
    videos,
  };
  // the playlist's videos that made it onto the shelves (not hidden, Shorts or another channel's)
  const stocked = new Set(videos.map((v) => v.id));
  const boxed = [...new Set(playthroughs)].filter((id) => stocked.has(id));
  if (boxed.length) catalog.playthroughs = boxed;
  return { catalog, skipped };
}

/**
 * Every catalog to restock: the sales floor (store.config.json's top-level `youtube`
 * and `aisles`, written to public/catalog.json), plus one per entry under `areas` (for
 * example Streams → public/streams.json). An area has its own `youtube` settings (and
 * optionally `aisles`) and shares the store's branding.
 * @returns {Array<{ id: string, name: string, out: string, config: object }>}
 */
export function catalogTargets(config = {}) {
  const main = { id: 'main', name: 'Sales floor', out: 'public/catalog.json', config };
  const areas = Object.entries(config.areas || {}).map(([id, a]) => ({
    id,
    name: a.name || id,
    out: a.out || `public/${id}.json`,
    config: { store: config.store, youtube: a.youtube || {}, aisles: a.aisles || [] },
  }));
  return [main, ...areas];
}
