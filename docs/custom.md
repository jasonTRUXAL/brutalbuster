# Your own prizes, games, boards, backdrops and radio

Everything here is made in **admin mode** (sign in with Twitch, press **Ctrl+Shift+A**),
on brutalbuster.com as a draft, or on staging.brutalbuster.com and published from there into
brutalbuster.com's draft. Players see a draft once an owner or admin approves it.

## Staff

Admin mode is only for staff (`src/roles.js`); for anyone else, Ctrl+Shift+A does nothing.

| | Content (prizes, games, boards, radio) | Approve the draft | Testing tab | Add or remove mods | Add or remove admins |
|---|---|---|---|---|---|
| **Owner** (`ADMINS` in `wrangler.jsonc`) | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Admin** | ✓ | ✓ | ✓ | ✓ | |
| **Mod** | ✓ (as a draft) | | | | |

Owners and admins add people in the **Staff** tab by their Twitch name (they needn't have
signed in yet); it takes effect the next time the store loads for them. Each store
(brutalbuster.com, staging) has its own list. On staging everyone who gets past Cloudflare
Access is an owner.

## Drafts (brutalbuster.com)

On brutalbuster.com every change goes into the **draft**, made from the live content the
first time. A bar over the tabs says what's in it (how many changes, who started it, who
changed it last). **Preview it in the store** reloads the store built from the draft, in
your browser only (prizes won while previewing still come from the live sets). An owner or
admin can **Approve** it (press twice: it replaces the live content, and players see it on
their next visit) or **Discard** it. A prize deleted outright in a draft is taken out of
players' collections only when the draft is approved. Every approval and discard is logged
(the `draft_log` table).

## Prizes

**Prizes** tab: every set is a box of its items, like the membership card.

- **+ New set**: its name and its type (stickers, pins or figurines: every item in it is
  that type). Optionally its **capsule machine label** (512 × 736 px, about 7:10, portrait)
  and its **Moose Droppings backdrop** (832 × 784 px, nearly square). Pictures are cropped
  and resized for you; smaller than three quarters of those sizes, they look soft.
- **+** in a set adds an item: its picture (a PNG with a see-through background, at least
  256 px across; it's shrunk to 1024 px if bigger) or, for a figurine, its model (a GLB:
  in Blender, File → Export → glTF 2.0, format "glTF Binary"). A model heavier than
  20,000 triangles, 2048 px textures, 24 parts or 4 MB is turned away, so nothing slows the
  store down. Tick **Premium** for the ones you get by turning the set in.
- A figurine uploaded facing the wrong way: turn it in the editor till it faces you (drag
  the picture, or use the slider or ⟲ ⟳ for a quarter turn), then **Save**. It faces that
  way everywhere: in the collection, the capsule, Moose Droppings and your car.
- Click an item to edit it (its file, name, premium or not, a figurine's turn). It shows
  its file, who made it and when, who last changed it, and how many players have one.
- **Retire** takes an item out of its set and the machines; players keep theirs. **Bring it
  back** undoes that. Once it's retired, **Delete for good** removes it outright, from
  every player's collection and car too (it asks first, saying how many players have one).
- A set can be deleted once it has no items.

Premium stickers are foil (a rainbow sheen as they turn); pins are silver, premium ones gold.
One of each regular item turns in for one of the set's premiums; the Moose Droppings jackpot
pays a premium outright, and one capsule in 200 holds one (`PREMIUM_CHANCE` in rewards.js).

## Games

**Games** tab: each machine holds one set of its type a month (Pacific time: it changes at
midnight on the 1st). Pick a machine, then how it chooses:

- **Random each month**: from the sets of its type, never last month's again, and never the
  same as another machine of its kind (machines 3, 4 and Moose Droppings all take figurines),
  as long as there are enough sets.
- **Rotate each month, in this order**: your list, round and round (↑ ↓ to reorder).
- **This set, for these dates**: from a start date to an end date; after it, random.

Below, what it has this month: its art, its set, and what it gives (Moose Droppings: and its
jackpot). With no sets of its type, a machine is empty: it can't be played.
Moose Droppings has one more setting: **Override daily backsplash image with prize set
image** (its set's backdrop, if it has one, instead of the day's).

## Moose Droppings

A new board comes every day at midnight Pacific, picked at random (never the same twice
running) from seven generated patterns and your boards in the rotation. Each generated one
is tested first: 84 test balls, every one must land, every slot be winnable, and the jackpot
rare (12% or less) but reachable.

**Moose Droppings** tab:

1. Draw a board: start from today's, a pattern, or nothing. Click to add or take out a nail;
   click along the top to drop a test ball. **Mirror** copies the left half to the right.
2. **Check the board**: the same test. It has to pass to be saved.
3. **Try it at the stall** puts it on the stall in your own browser tab to play.
4. Name it, and optionally **pin it to a date** (that day it's the board), **leave it out of
   the daily rotation**, and give it **its own backdrop**. **Save to your boards**.

**Your boards** lists them (open one in the editor to change it, or delete it).
**Backdrops**: the pictures behind the nails when a board hasn't its own, one a day at
random. Upload them (832 × 784 px, nearly square) and set how often each **appears: More
often, Normal, Less often or Rare**. Which backdrop shows: the prize set's (if the Games tab
says so), else the day's board's own, else one of these, else the store's painted one.

## Car radio

Your car's radio plays its MP3s shuffled (a new order each time the store's loaded), then round again in that order. In admin mode it's **Store → Car radio** (upload an MP3, then add it with its artist and title). In `custom.json`:

```json
"radio": [
  { "file": "radio-1.mp3", "artist": "Car", "title": "Night Drive" },
  { "file": "my-song.mp3", "artist": "Someone", "title": "My Song" },
  "another-song.mp3"
]
```

The radio's display scrolls the artist and title ("CAR - NIGHT DRIVE"); `artist` can be left
out. A plain file name works too: the title shown is made from it (`another-song.mp3` shows as
"Another song"). The two that come with the store (`radio-1.mp3`, `radio-2.mp3`) are
placeholders, made in code; take them out of the list (and the folder) once you have your own.

It comes on when you get into your car out front; at the drive-in it starts muted, so it
doesn't talk over the film. **Mute** (on the panel, or the left button under the radio's
display) pauses it, **Vol** (the middle button) steps the volume through 25, 50, 75 and 100
(75 to start; the display shows it for a moment, and it's remembered on that device), and
**Next** skips to the next song. Get out and it keeps playing,
muffled, for a few metres. Keep songs to a few MB each (an MP3 at 128 kbps is about 1 MB a
minute): they're only downloaded when the radio's first turned on. An empty list means no radio.

## The store itself

At the top of the **Store** tab, **The store** (`src/store-settings.js`), saved together with
its **Save**:

- **Endcaps**: the tapes for the **Staff Pick**, **Must See** and **Clerk Pick** endcaps (type a
  title, pick it from the list, **Add**). Where the store has more than one endcap of a name,
  each takes the next tape on its list; with none, it gets one at random, as the others do.
  The first stream on the Clerk Pick list goes on Streams' Clerk Pick.
- **Cardboard standee** by the door: the **Newest release**, the **Most popular** (the most
  viewed: the catalog's `views`, fetched at each restock) or the first **Staff pick**. Either
  of the last two falls back to the newest.
- **Signs**: the two lines under the counter, and each season's banner over the door (empty
  keeps the store's own; try a season with `?season=halloween`, `winter` or `valentine`).
- **Floor**: pictures for the **carpet** (one square repeats every 2 m), the **floor tiles**
  (one square repeats every 60 cm: the store's own has four tiles in it) and the **welcome mat** (8:5). Draw the carpet and tiles to repeat edge to
  edge. **The store's own** goes back to the painted ones.

In `custom.json`:

```json
"store": {
  "picks": { "staff": ["dQw4w9WgXcQ"], "mustSee": [], "clerk": [] },
  "standee": "newest",
  "counter": ["RENTALS · RETURNS", "PAY HERE"],
  "seasons": { "halloween": ["", ""], "winter": ["", ""], "valentine": ["", ""] },
  "floor": { "carpet": "my-carpet.png", "tile": "", "mat": "" }
}
```

## Store

The rest of the **Store** tab: the car radio and every file uploaded. On staging, for owners and admins,
also **Publish to brutalbuster.com's draft** (press twice): everything here (prizes, sets,
games, boards, backdrops, radio) replaces brutalbuster.com's draft, for an owner or admin to
approve there; and **Copy from brutalbuster.com**, which replaces staging's content with what
brutalbuster.com's players have now, to work from.

### Files

Every uploaded file, in folders by where it was uploaded from (`src/media-folders.js`).
Click a folder to open it, and a name in the path above to go back up. Each file shows
what uses it.

| Uploaded from | Folder |
|---|---|
| Prizes > a figurine's model | `prizes/models/` |
| Prizes > a sticker's or pin's picture | `prizes/png/` |
| Prizes > a set's capsule machine label | `artwork/capsule/` |
| Prizes > a set's Moose Droppings backdrop, and Moose Droppings > backdrops | `artwork/moosedroppings/` |
| Moose Droppings > a board's picture (the board editor) | `artwork/moosedroppings/boards/` |
| Store > Floor > Carpet, Floor tiles, Welcome mat | `store/carpet/`, `store/floortiles/`, `store/welcomemat/` |
| Store > Car radio | `audio/car/` |
| anything else | `other/` |

A folder is a label kept with the file in R2 (its `folder` metadata), not part of its
address: a file is still `/media/<hash>.<ext>`, so nothing saved changes, and the same file
uploaded twice is still one file (in the folder it was last uploaded to). A file uploaded
before folders goes in the folder of whatever uses it, worked out each time the list is
read; one nothing uses is in `other/`.

Owners and admins can **Delete** a file (press twice); mods can't, because a deletion can't
wait in a draft and both stores share the files. A file anything still uses can't be
deleted: the store says what (a prize, retired or not, a set's art, a backdrop, a board, the
floor, the radio), in the live content, the draft, and on staging brutalbuster.com's live
content and draft too. brutalbuster.com can't see staging's content, so deleting there
doesn't check it. Every deletion is logged, with who did it (`media_log`, migrations/0010).

## Where there's no server: custom.json

A copy of the site without its server (GitHub Pages, `npm run dev`) reads
`public/custom/custom.json` instead, in the same shape the server hands the game:

```json
{
  "sets": [
    { "id": "hospital", "name": "Two Point Hospital", "type": "pin", "label": "hospital-label.png",
      "items": [
        { "id": "toilet", "name": "Toilet", "file": "toilet.png" },
        { "id": "gold-toilet", "name": "Gold Toilet", "file": "gold-toilet.png", "premium": true }
      ] }
  ],
  "machines": { "gacha-2": { "mode": "fixed", "set": "hospital", "from": "2026-12-01", "until": "2026-12-31" } },
  "boards": [{ "id": "xmas", "name": "Christmas", "date": "2026-12-25", "pins": [[0.12, 0.3]], "rotation": false }],
  "backdrops": [{ "id": "stars", "file": "stars.png", "frequency": "more" }],
  "radio": [{ "file": "radio-1.mp3", "artist": "Car", "title": "Night Drive" }]
}
```

An item can also have `"turn"`: for a figurine, the degrees to turn its model about its
upright axis (clockwise from above, 0 to 359) so it faces forwards. Files named there are in `public/custom/`. A board there that doesn't pass the check is
skipped. Admin mode's **Art templates** tab has the store's own art at the right sizes to
paint over.
