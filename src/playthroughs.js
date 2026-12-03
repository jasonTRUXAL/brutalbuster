// Streams' box sets: brutalmoose's own "Full Playthroughs" playlist on moose2, each
// entry a whole game's longplay edited into one video. The restock writes the playlist's
// order into streams.json (`playthroughs`, docs/catalog-format.md); each entry is a box
// labelled Full Playthrough, on a shelf of its own in that order, holding its one tape
// (the same video is shelved as a single tape in its year too). They replaced sets
// guessed from stream titles, which missed games whose titles only said "PART 2".
// Pure (no DOM, no three.js): the layout and the unit tests both use it.

/** What the shelf and the boxes are called. */
export const PLAYTHROUGHS = { label: 'Full Playthroughs', badge: 'Full Playthrough', color: '#ffc61a' };

const FULL = /full\s+playthroughs?!?/i;

/**
 * A playthrough's title, for its box: without "| Full Playthrough" (the box says that
 * already), emoji or trademark signs.
 *   "⚔️ Peasant's Quest 🔥| Full Playthrough" → "Peasant's Quest"
 *   "Christmas Stories: Enchanted Express [FULL PLAYTHROUGH]" → "Christmas Stories: Enchanted Express"
 *   "Dark Arcana: The Carnival (2012) | Full Playthrough + Bonus Story" → "Dark Arcana: The Carnival (2012)"
 */
export function boxTitle(title) {
  const t = String(title)
    .replace(new RegExp(`\\s*[[(]\\s*${FULL.source}\\s*[\\])]`, 'gi'), '')
    .replace(new RegExp(`\\s*(?:\\||\\s[-–—])\\s*${FULL.source}.*$`, 'i'), '')
    .replace(/\p{Extended_Pictographic}|️|‍|[™®]/gu, '')
    .replace(/\s*[|–—-]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t || String(title).trim();
}

/**
 * The box sets for an area (`area.playthroughs`: its videos, in the playlist's order):
 * [{ id, title, videos: [video] }].
 */
export function playthroughSets(area) {
  return (area?.playthroughs || []).map((v) => ({ id: `pt-${v.id}`, title: boxTitle(v.title), videos: [v] }));
}
