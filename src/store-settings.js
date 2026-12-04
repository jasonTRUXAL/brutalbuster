// The store's own settings, set in admin mode's Store tab: which tapes the Staff Pick, Must
// See and Clerk Pick endcaps hold, the counter's sign, what the cardboard standee by the door
// promotes, the seasons' banners, and pictures for the carpet, the floor tiles and the
// welcome mat. Kept as `store` in the content list (custom.json's shape: worker/content.js),
// beside the car radio, so drafts, approving and publishing carry it like the rest.
// Anything left empty keeps what's painted in code.
//
// Pure and shared: the Worker checks what admin mode sends with it, and the game reads it.

/** The endcaps admin mode can stock, by the label on their header (layout.js's ENDCAP_LABELS). */
export const PICKS = [
  ['staff', 'Staff Pick'],
  ['mustSee', 'Must See'],
  ['clerk', 'Clerk Pick'],
];
/** What the standee by the door can promote. */
export const STANDEE = [
  ['newest', 'Newest release'],
  ['popular', 'Most popular'],
  ['staff', 'Staff pick'],
];
/** Each season's banner over the door (seasons.js), its two lines as painted in code. */
export const SEASON_BANNERS = {
  halloween: ['SPOOKY SEASON', 'HORROR RENTALS · 2 FOR 1'],
  winter: ['HAPPY HOLIDAYS', 'FROM ALL OF US AT THE STORE'],
  valentine: ['BE MINE', 'ROM-COM NIGHT · RENT 2, CUDDLE 1'],
};
export const SEASON_NAMES = { halloween: 'Halloween', winter: 'Winter', valentine: 'Valentine’s' };
/** The sign on the counter's front, as painted in code. */
export const COUNTER_SIGN = ['RENTALS  ·  RETURNS', 'PAY HERE'];
/** The pictures that can replace the floor's (custom-check.js's PICTURES has their sizes). */
export const FLOORS = [
  ['carpet', 'Carpet'],
  ['tile', 'Floor tiles'],
  ['mat', 'Welcome mat'],
];
export const MAX_PICKS = 12;
export const SIGN_LINE = 32; // characters

const line = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, SIGN_LINE);
const lines = (v) => (Array.isArray(v) ? [line(v[0]), line(v[1])] : ['', '']);
const ids = (v) => [...new Set((Array.isArray(v) ? v : []).map((id) => String(id ?? '').trim()).filter((id) => /^[\w-]{1,64}$/.test(id)))].slice(0, MAX_PICKS);

/**
 * `raw` made safe, every field there: { picks: { staff, mustSee, clerk } (video ids),
 * counter: [line, line], standee, seasons: { halloween: [line, line], … }, floor: { carpet,
 * tile, mat } (files) }. `file(v)` says whether a picture's name will do (the Worker's is
 * stricter: its own uploads only); an empty line or file means the store's own.
 */
export function storeSettings(raw, { file = (v) => typeof v === 'string' && v.length <= 200 } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    picks: Object.fromEntries(PICKS.map(([k]) => [k, ids(r.picks?.[k])])),
    counter: lines(r.counter),
    standee: STANDEE.some(([k]) => k === r.standee) ? r.standee : 'newest',
    seasons: Object.fromEntries(Object.keys(SEASON_BANNERS).map((k) => [k, lines(r.seasons?.[k])])),
    floor: Object.fromEntries(FLOORS.map(([k]) => [k, file(r.floor?.[k]) ? r.floor[k] : ''])),
  };
}

/** A sign's two lines: the settings' own, or the ones painted in code where they're left empty. */
export const signLines = (own, fallback) => (own?.[0] || own?.[1] ? own.filter(Boolean) : fallback);

/** The standee's flag, for what it promotes. */
export const STANDEE_FLAG = { newest: 'NEWEST RELEASE', popular: 'MOST POPULAR', staff: 'STAFF PICK' };

/**
 * What the standee promotes: { video, flag }. `standee` 'newest' (the latest upload),
 * 'popular' (the most viewed, where the catalog has view counts) or 'staff' (the first
 * Staff Pick on the sales floor); either of those falls back to the newest. `videos`: the
 * sales floor's.
 */
export function standeePick(videos, settings) {
  if (!videos.length) return null;
  const newest = { video: videos.reduce((a, b) => (String(b.publishedAt) > String(a.publishedAt) ? b : a), videos[0]), flag: STANDEE_FLAG.newest };
  if (settings?.standee === 'popular') {
    const counted = videos.filter((v) => Number.isFinite(v.views));
    return counted.length ? { video: counted.reduce((a, b) => (b.views > a.views ? b : a)), flag: STANDEE_FLAG.popular } : newest;
  }
  if (settings?.standee === 'staff') {
    const byId = new Map(videos.map((v) => [v.id, v]));
    const video = (settings.picks?.staff || []).map((id) => byId.get(id)).find(Boolean);
    return video ? { video, flag: STANDEE_FLAG.staff } : newest;
  }
  return newest;
}
