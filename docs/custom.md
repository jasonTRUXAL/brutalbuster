# Your own art, prizes, boards and radio

## The easy way: admin mode on staging

1. Open **staging.brutalbuster.com**, sign in with Twitch, and press **Ctrl+Shift+A**.
2. **Store** tab: upload your files (PNG, JPG or WebP pictures up to 5 MB, GLB models up to
   10 MB, MP3s up to 20 MB), pick the machines' art, and add songs to the car radio.
   **Prizes** tab: preview a picture or model as a prize, then **Add to the store**; make a
   set from the prizes and **Add to the store**. **Moose Droppings board** tab: draw a
   board, check it, pick its date and **Add to the store**.
3. **Reload** staging to see it all in the store and try it.
4. Happy with it? **Store → Publish to brutalbuster.com** (press twice). Players see it on
   their next load; nothing needs deploying.

What you add is kept in the store's database (the same list as `custom.json` below:
Store → "Everything, as it's kept" shows and edits it), and the files in Cloudflare R2.
Once a list's been saved, it's used instead of `custom.json`.

## By hand: custom.json

Where there's no admin mode (a copy of the site without its server, or before anything's
been saved), the store uses the files in the repo:

1. On GitHub, open the repo's **`public/custom/`** folder, then **Add file → Upload files**,
   and drop your files in. Commit.
2. Open **`public/custom/custom.json`** there, press the pencil (Edit), and name the files
   (examples below). Commit.
3. The deploy runs on that push; a couple of minutes later it's in the store.

Anything you leave empty keeps the store's own painted art, so the file can stay as it is.
**Admin mode** (`?admin` in the address) helps make these: templates to paint over, a board
editor, and a preview of prizes before you upload them. Nothing you do there changes the
live store until you upload the files.

## Art

```json
"art": {
  "gacha": ["stickers-label.png", "pins-label.png", "", ""],
  "droppingsBoard": "my-board.png"
}
```

| What | Where | Size (pixels) |
|---|---|---|
| `gacha` | the four capsule machines' labels, left to right as you face them from the door: stickers, pins, figurines, figurines | 512 × 736 (portrait, about 2 : 3) |
| `droppingsBoard` | the picture on the Moose Droppings board, behind the nails (the wood, title and prize slots stay) | 832 × 784 (nearly square) |

Other sizes work: the picture is scaled to fill and the edges that don't fit are cropped.
PNG or JPG. Keep them under about 1 MB each.

## Car radio

Your car's radio plays MP3s from this folder, in the order listed, then round again:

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
display) pauses it, and **Next** skips to the next song. Get out and it keeps playing,
muffled, for a few metres. Keep songs to a few MB each (an MP3 at 128 kbps is about 1 MB a
minute): they're only downloaded when the radio's first turned on. An empty list means no radio.

## Moose Droppings boards

The board changes every day by itself. To set one by hand for a particular day (a holiday,
a stream night), make it in **admin mode** (`?admin`, or Ctrl+Shift+A):

1. **Moose Droppings board**: start from today's board, one of the patterns, or nothing.
   Click to put a nail in or take one out; click along the top to drop a test ball.
   **Mirror** copies the left half to the right.
2. **Check the board**: it's played 84 times, the way every daily board is. It has to pass
   (every ball lands, every slot can be won, the jackpot is rare but possible).
3. **Try it at the stall** puts it on the stall in your browser tab (just yours) to play.
4. Give it a name and a date, **Copy for custom.json**, and paste it into the `boards` list:

```json
"boards": [
  { "date": "2026-12-25", "name": "Christmas", "pins": [[0.12, 0.3], [-0.05, 0.28]] }
]
```

On that date (UTC, like the daily boards) it replaces the day's own board. A board in the
file that doesn't pass the check is skipped and the day's own is used.

## Prizes and sets

Every play in the prize corner costs tokens (10 a capsule, 15 a Moose Droppings drop:
`PRICES` in `src/rewards.js`) and wins a prize, kept in your collection (the membership
card shows it, a set at a time). Prizes come in **sets**:

- A set is in one or more machines, always or between two dates, and those machines give
  its **pieces** (one at random each play; on Moose Droppings, each slot pays the piece
  standing in front of it).
- Collect one of each piece and you can **turn the set in** on the membership card: the
  pieces are used up and you get one of the set's **premium** prizes. The Moose Droppings
  jackpot slot pays a premium outright. Those are the only ways to get one.
- A machine with none of your sets in it gives the store's built-in one: the four Pals,
  turned in for the Golden Moose.

| Machine | Its pieces are |
|---|---|
| Capsule machine 1 (`gacha-1`) | stickers |
| Capsule machine 2 (`gacha-2`) | pins |
| Capsule machines 3 and 4 (`gacha-3`, `gacha-4`) | figurines |
| Moose Droppings (`droppings`) | figurines |

Name every prize once in `prizes`, then put it in sets in `sets`:

```json
"prizes": [
  { "id": "ryo", "name": "Ryo", "type": "figurine", "file": "ryo.glb" },
  { "id": "nozomi", "name": "Nozomi", "type": "figurine", "file": "nozomi.glb" },
  { "id": "ryo-gold", "name": "Gold Ryo", "type": "figurine", "file": "ryo-gold.glb" },
  { "id": "moose-pin", "name": "Moose pin", "type": "pin", "file": "moose-pin.png" }
],
"sets": [
  { "id": "shenmue", "name": "Shenmue", "machine": "gacha-3", "pieces": ["ryo", "nozomi"], "premiums": ["ryo-gold"], "from": "2026-12-01", "until": "2026-12-31" },
  { "id": "moose-pins", "name": "Moose pins", "machine": "gacha-2", "pieces": ["moose-pin"], "premiums": ["ryo-gold"] }
]
```

- **Stickers and pins: a PNG with a see-through background** (a drawing, cut out). The
  store traces round it: a white die-cut border for a sticker; for a pin, a gold border,
  thickness and bevelled edges. Square-ish, about 512 to 1024 pixels.
- **Figurines: a GLB model** (glTF; Blender exports it: File → Export → glTF 2.0, format
  "glTF Binary"). It's scaled to stand on a little base. Keep it under about 2 MB and 20,000
  triangles, with textures 1024 px or smaller.
- A set's **pieces** must be what its machine gives (figurines for machines 3, 4 and Moose
  Droppings); its **premiums** can be anything (turn in pins for a figurine). `machine`
  can be `machines`, a list, for one set in several machines of the same kind.
- `from` / `until` (optional): the first and last day it's in the machines (UTC). Leave them
  out and it's always in. A set that's left the machines can still be turned in by anyone
  holding its pieces.
- A set that doesn't add up (a prize it names isn't in `prizes`, a sticker in the figurine
  machine, no premiums) is left out; admin mode's Prizes tab says which and why.

Admin mode's **Prizes** tab shows what a file will look like as a prize before you upload
it and copies its entry, shows which sets each machine has today, and makes a set: pick the
machine, tick its pieces and premiums, set the dates, and copy it into `sets`.
