# Catalog format (`public/catalog.json`)

Each area of the store has its own file in this format: `public/catalog.json` for the sales floor (the main channel), and one file per entry under `areas` in `store.config.json` (`public/streams.json` for Streams, from moose2). This page uses `catalog.json` for all of them. The store loads the area files listed in `AREAS` (`src/catalog.js`); an area's file is optional, and without it that room's shelves say "Coming Soon". An area's aisles are shelved in the order the file lists them, and its tapes in upload order (`publishedAt`) within each aisle.

`catalog.json` is the hand-off between the two halves of the project:

- the **content pipeline** (`npm run sync`, `scripts/`) writes it from the YouTube channel
- the **store** (`src/`) reads it at startup and builds the shelves from it

As long as both sides stick to this format, either one can change without breaking the other. The machine-checked version of these rules is `src/catalog-schema.js`. If you change the format, update this file, the validator, and its tests together.

Check any file against the rules with:

```bash
npm run check:catalog                 # every area's file
npm run check:catalog -- some/file.json
```

`npm run sync` runs the same check before writing, and leaves the existing catalog untouched if the new one fails. That way a bad or empty YouTube response can never empty the store.

## Current version: `schemaVersion: 1`

```jsonc
{
  "schemaVersion": 1,                 // required for new files; bump on breaking changes
  "source": "youtube",                // informational: "youtube" | "sample" | anything
  "generatedAt": "2026-10-06T09:17:00Z",

  "store": {                          // optional; branding shown on signs, splash, box art
    "name": "BRUTALBUSTER",
    "subtitle": "VIDEO",
    "tagline": "Be Kind, Please Rewind",
    "channelUrl": "https://www.youtube.com/@TheirHandle",   // https:// or ""
    "channelName": "Their Channel"
  },

  "aisles": [                         // one entry per genre aisle, in shelving order
    { "id": "horror", "name": "Horror", "color": "#b388ff" }
  ],

  "videos": [
    {
      "id": "dQw4w9WgXcQ",            // unique; the YouTube id for real videos
      "youtubeId": "dQw4w9WgXcQ",     // 11-char YouTube id, or null (can't be watched)
      "title": "Night of the Gravedigger",
      "description": "Shown on the back of the box…",
      "aisle": "horror",              // must match an aisles[].id
      "year": 1964,                   // production year (not upload year), or null
      "duration": "1:16:20",          // "m:ss" or "h:mm:ss", or ""
      "publishedAt": "2026-03-02T18:00:00Z",   // ISO date or ""; newest go on the New Releases wall
      "views": 81234,                 // optional; YouTube's view count, or null (the standee can promote the most viewed)
      "thumb": "https://…",           // optional; defaults to YouTube's thumbnails (320x180 mqdefault on the shelves, 480x360 hqdefault for the tape in your hands)
      "cover": "sideways",            // optional; pins the front cover's layout: classic, bleed, block,
                                      // chrome or sideways (otherwise it's picked from the thumbnail)
      "hidden": false                 // optional; true = left off the shelves
    }
  ],

  "playthroughs": ["dQw4w9WgXcQ"]     // optional; Streams' box sets: video ids, in the order of
                                      // moose2's Full Playthroughs playlist (areas' youtube.fullPlaythroughs)
}
```

## Rules

**Errors.** The store would misbehave, so the file must not be published:

- `videos` is missing or empty
- a video has no `id` or `title`, or two videos share an `id`
- `video.aisle` doesn't match any `aisles[].id`
- `youtubeId` isn't null and isn't an 11-character YouTube id
- `aisles[].id` isn't a slug, or is duplicated
- malformed `color` (`#rrggbb`), `year` (whole number 1880–2100), `duration`, `publishedAt`, `thumb` (https), `cover` (a layout's name), or `store.channelUrl` (https)
- an unsupported `schemaVersion`
- `playthroughs` isn't an array, names an id that isn't one of `videos`, or names one twice

**Warnings.** Harmless, but worth knowing about:

- `schemaVersion` missing
- videos without a `youtubeId` (expected in the sample catalog)
- aisles with no videos (the store hides them)

## Slugs

Aisle ids are slugs of the aisle name: lowercase, `&` becomes `and`, and any run of other characters becomes `-`. So `"Cartoons & Kids"` becomes `"cartoons-and-kids"`. Use `slug()` from `src/catalog-schema.js` rather than re-implementing it.

## What the store does with it

`src/catalog.js` `normalizeCatalog()` is lenient on purpose. It drops hidden and duplicate videos, gives colourless aisles a palette colour, removes empty aisles, and fills in `thumb`. It keeps the `playthroughs` that name a tape it stocked, in order (each is a **Full Playthrough** box set on a shelf of its own, `src/playthroughs.js`).

`playthroughs` is written by the sync when the area's `youtube` settings name a playlist (`"fullPlaythroughs": "PL…"`): with an API key, the whole playlist in its order; without one, its RSS feed's first 15. Only videos that made it onto the shelves are listed. The hourly check for new uploads doesn't watch the playlist, so a video added to it is boxed at the next daily restock. The validator is strict on purpose. Producers should satisfy the validator; the store tolerates anything that slips through.
