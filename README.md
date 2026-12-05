# Brutalbuster

A walk-in, first-person 1990s video rental store that runs in the browser. Every tape on the shelves is a video from one YouTube channel — VHS transfers of public-domain and otherwise unavailable tapes — shelved by genre, face-out, with procedurally generated box art built from each video's thumbnail.

Walk the aisles, pick a box up off the shelf and turn it over to read the back. **View on YouTube** opens it there, or **Grab** it, rent it at the register, then carry it to the VCR in the lounge and watch it on the big screen.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:5173. The repo ships with a **sample catalog** of 71 made-up tapes so the store isn't empty; none of them are linked to real videos yet.

## Stocking the shelves from the YouTube channel

1. Put the channel in `store.config.json` → `youtube.channel`. Any of these work: `"@TheirHandle"`, `"https://www.youtube.com/@TheirHandle"`, or a `UC…` channel ID.
2. *(Recommended)* Get a free YouTube Data API key:
   - https://console.cloud.google.com → create a project
   - **APIs & Services → Library** → enable **YouTube Data API v3**
   - **Credentials → Create credentials → API key**
   - Copy `.env.example` to `.env` and paste the key after `YOUTUBE_API_KEY=`
3. Run:

   ```bash
   npm run sync
   ```

   This rewrites `public/catalog.json` with every public upload on the channel: title, description, runtime, publish date and thumbnail. Shorts and live streams are skipped. The new catalog is checked against the [catalog format](docs/catalog-format.md) before it's written; if it fails, the old one is kept.

   It also restocks the other areas listed under `areas` in `store.config.json`, each from its own channel into its own file. Right now that's **Streams**, from [moose2](https://www.youtube.com/moose2), into `public/streams.json`, shelved by the year each stream went up. `npm run sync -- --area streams` restocks just that one. If one area fails, its old file is kept and the others still update.

Without an API key the sync still works, but it falls back to the channel's public RSS feed, which only lists the **15 newest** uploads. The key is used at build time only and never reaches the browser.

To preview a catalog before replacing the live one, write it somewhere else and load it with `?catalog=`:

```bash
npm run sync -- --out public/_preview.json
# then open http://localhost:5173/?catalog=_preview.json   (dev server only)
```

### How tapes get sorted into aisles

For each video, in this order:

1. **Manual override.** Copy `catalog.overrides.example.json` to `catalog.overrides.json` and key entries by YouTube video ID. You can set `aisle`, `title`, `year`, `description`, `cover` (to pin the front cover's layout when the automatic pick gets it wrong: `classic`, `bleed`, `block`, `chrome` or `sideways`), or `hidden: true`.
2. **The channel's own playlists.** A playlist whose name matches one of the configured aisles' keywords goes to that aisle (so "Horror Tapes" goes to *Horror*). Otherwise the playlist name becomes an aisle of its own.
3. **Keywords** in the title and tags, using the `match` lists under `aisles` in `store.config.json`.
4. Anything else goes to the default aisle, `Rare Finds`.

Aisle colours come from `store.config.json`. Years are pulled from the title or the first line of the description (for example "Aerobics Tape (1987)"), since the upload date isn't when the tape was made.

### Branding

The store name, subtitle and tagline are under `store` in `store.config.json`. They appear on the neon sign, splash screen and box art. Run `npm run sync` after changing them.

## Controls

| | Desktop | Phone / tablet |
|---|---|---|
| Walk | `W A S D` / arrow keys (`Shift` to hurry) | drag on the left half |
| Look | mouse | drag on the right half |
| Pick up a tape | click (or `E`) | tap it |
| Turn the box over | drag it (a flick keeps it spinning a moment); a quick click or `Space` turns it round | drag it; tap to turn it round |
| Take it with you | `G` or **Grab** | **Grab** |
| Watch it on YouTube | **View on YouTube** | **View on YouTube** |
| Share it | copy the address bar (it's a link to the tape in your hands) | the same |
| Put it back | `Q` or **Put back** | **Put back** |
| Return a tape you're carrying | walk up to the **RETURNS** box by the door, click (or `E`) | walk up to it, tap |
| Put a tape you're carrying (not rented) back on its shelf | aim at its gap, click (or `E`) | tap |
| Rent it at the counter (a rental slip) | walk up to the register, click (or `E`) | walk up to it, tap |
| Put your rental in the lounge's VCR | walk up to it holding it, click (or `E`) | walk up to it, tap |
| Take the tape out of the VCR | walk up to it empty-handed, click (or `E`) | walk up to it, tap |
| Sit on a couch | aim at it and click (or `E`) | tap it |
| The VCR's remote (on the couch, or at the VCR, once a tape's playing) | `0` (or `Home`) from the start, `R` back 5 seconds (`←` too on the couch), `Space` pause / play, `T` subtitles, or its buttons | its buttons |
| Crouch | hold `C` | **Crouch** (tap again to stand) |
| Find a title | `F` | **Find a tape** |
| Your membership card | `M`, or the token count (in the bar at the bottom) | the token count |
| Play a prize-corner machine | aim at it and click (or `E`) | tap it |
| Turn the gacha crank | `Space`, or **Turn the crank** | **Turn the crank** |
| Moose Droppings: aim, then drop | aim with the mouse or `←` `→`; `Space` or click to drop | drag the **Drop spot** slider; tap **Drop** |
| Stand back up | `Q`, **Stand up**, or start walking | **Stand up** |
| Get in your car (out front, or at the drive-in) | aim at it and click (or `E`) | tap it |
| In your car: dashboard / front seats / back seat / back shelf / windows | `1` to `5`, or the tabs | the tabs |
| In your car: look around | drag | drag |
| Get out of the car | `Q` or **Get out** | **Get out** |
| Close the card or the rental slip | `Q` | **Close** |
| Admin mode (board editor, art templates: docs/custom.md) | `Ctrl+Shift+A`, or `?admin` in the address | `?admin` |
| Graphics: HD, SD or PS1 | `P`, or the **HD** / **SD** / **PS1** button | the same button |
| Sound on / off | `N`, or **Sound** | **Sound** |

`Q` backs out of things rather than `Esc`: on `Esc` the browser lets go of the mouse and won't let the store take it straight back, so you'd have to click to look around again. `Esc` still works (it just leaves the mouse free), and it closes the store directory, whose search box has the keyboard.

**Hints stay out of the way.** Apart from the store's name in the corner, everything is in one bar at the bottom of the screen: what you're aiming at, the keys, and the buttons (**Find a tape**, your tokens, **Sound**, the graphics setting (**HD**), and **Crouch** on a touchscreen). It shows only once you've stood still for two seconds (`HINT_DELAY` in `src/main.js`); moving or looking round puts it away. On a phone or tablet the two halves of the screen are labelled (**Walk** on the left, **Look around** on the right) until you've used both; after that, standing still brings up a one-line reminder instead.

**The debug overlay.** `` ` `` (the key left of 1), or `?debug` in the address, shows how the store is running on that machine: frames per second and frame times, how long the store's own code takes a frame (CPU) and the GPU (where the browser can time it), draw calls and triangles, memory (the JS heap, and roughly what's on the graphics card), the screen and graphics card, what's been downloaded, and how long each step of loading took. It's in the live site too (`src/debug.js`).

If the browser won't allow pointer lock (some embedded frames block it), the store switches to drag-to-look automatically.

**Sound.** Everything you hear is made in code as you play (`src/audio.js`, Web Audio, no sound files): the fluorescent hum and the air conditioning, the street by the windows (with the odd passing car), in-store music through the ceiling speakers (quieter in the side rooms, and ducked while a tape plays in the lounge), footsteps on the carpet and the tiles by the door, and the door chime (when you walk in, and whenever you come back up to the door), tape clicks, the VCR loading a tape, the drop box, the receipt printer, tokens and prizes. It starts when you click Enter, goes quiet while the tab is hidden, and **Sound** (or `N`) turns it off, remembered on that browser.

**The store front.** The store is open 24 hours: a neon **OPEN 24 HOURS** sign hangs in the window facing the street, so from inside it reads back to front (its 24 HOURS tube sputters now and then). Out of the window is the parking lot: two rows of striped stalls with wheel stops and a few parked cars, a planted island with the lot's lights, and beyond it a four-lane street with traffic both ways, then a gas station, more shops and the drive-in. The store is the middle of a strip mall, with shops either side of it and a sidewalk along them and round the lot (`src/outside.js`). The sky outside follows your own clock (dawn, day, dusk and night): after dark the lamps, shop windows and headlights come on. **Renting.** To watch a tape in the lounge you rent it first: take it to the register, which prints a rental slip, and it stays in your hands (one rental at a time). It's due back by 11:59 PM the day after you rent it. Watch it, take it out of the VCR (walk up to it empty-handed), and drop it through the **RETURNS** box by the door: on time, that's a token (five times a day); late, no tokens and a **LATE RETURN** notice (marked LATE on your card). Once it's overdue the register's screen turns red (**OVERDUE**), and the clerk reminds you when you come up to the counter. Come back to the store with a tape out and it's in your hands when you walk in. A tape you haven't rented can go back in its gap on the shelf, or through the drop box (no tokens). The VCR won't take a tape you haven't rented (**Visit register**), or one while there's a tape in it. Walk up to the counter empty-handed and the clerk asks for your membership card. Decorations go up by the calendar: Halloween in October, the winter holidays from 1 December to 6 January, and Valentine's from 1 to 14 February. `?time=day|dusk|dawn|night` and `?season=halloween|winter|valentine|none` in the address preview them.

**Membership card and tokens.** The token count in the bar at the bottom (or `M`) opens your membership card: your member number, a stamp for each day you came in, your streak, your time in the lounge and your rental history (✓ for tapes watched to the end). You earn tokens for:

- coming in each day: 10, plus 5 more for each day in a row, up to +25 (so 35 a day from day 6). Miss a day and the streak starts again. One-off bonuses at 7, 30, 100 and 365 days in a row;
- watching in the lounge: 1 every 5 minutes a tape plays, up to 12 a day;
- a night at the drive-in: 10, once a day, after 5 minutes of the feature (its own bonus: the lounge's watching tokens are for the lounge);
- watching a tape to the end in the lounge: 5, three times a day;
- returning your rental through the drop box on time: 1, five times a day (late, or a tape you didn't rent: nothing).

The card is kept in that browser (`localStorage`), so clearing browsing data resets it. The rules are in `src/membership.js` (`REWARDS`).

**Tape links.** While a tape's in your hands (held, or carried round after **Grab**) the address bar is a link to it: `…/t/<id>/` on the live site, so just copy the address to share it. Opening it puts the visitor in front of that tape with it in their hands. The build writes the `t/` pages, one per tape (`scripts/tape-pages.mjs`), so chat apps and social sites show the tape's title and thumbnail when the link is pasted; each forwards to `?tape=<id>`, which works too (and is what the dev server shows, since it has no `t/` pages).

### Graphics: HD, SD and PS1 Mode

The graphics button in the bar at the bottom (or `P`) steps through three settings, and the choice is remembered on that browser:

- **HD** (the default on computers and tablets): the sharpest, drawn at up to 1.75× the screen's pixels (1.5× on a phone or tablet).
- **SD** (the default on phones): drawn at the screen's own pixels, less than half HD's work for the graphics chip, a little softer. What it saves and what it gives up is in [`docs/performance.md`](docs/performance.md#hd-vs-sd-2026-12-02).
- **PS1**: PS1 Mode, below.

`?graphics=hd`, `?graphics=sd` or `?graphics=ps1` in the address sets it for one visit (`?ps1` and `?ps1=0` still work too). A phone, for this, is a touchscreen whose short side is under 600 points (every phone; no tablet); it starts in SD until a setting's picked with the button.

If the browser isn't using a graphics card (its hardware acceleration is off, or the graphics driver has crashed and Windows' Basic Render Driver has taken over), every setting is drawn at half resolution, and a notice says why. That's noticed only when the first few seconds in the store run under 30 frames a second.

**PS1 Mode** draws the store like a 1995 PlayStation game: a 240-line picture with chunky pixels, wobbly polygons, warping and point-sampled textures, the console's 15-bit dithered colour, and distance fog. The video thumbnails are left alone: box covers, posters, the standee, the counter TV and the tape in your hands are drawn again at full resolution on top, so you can still tell every tape apart.

### The prize corner

The prize corner is by the entrance: four capsule-toy (gacha) machines along the front window, and a Moose Droppings stall (the street drop board from Shenmue) in the corner. Click one and the camera crouches down to the gacha, or steps you up to the stall's table. Once you're there, only the machine's own button (or `Space` / `Enter`) plays it: a click anywhere else does nothing, so a stray click never spends tokens on another go.

- **Every play costs tokens and wins a prize** (10 tokens a capsule, 15 a drop). Machine 1 gives stickers, machine 2 pins, machines 3 and 4 figurines, and Moose Droppings figurines. Your prizes are on your membership card. The prizes are only the sets you add (a machine with no set of its kind is empty): see [docs/custom.md](docs/custom.md).
- **Gacha:** the crank turns, a capsule drops out, floats up and pops open, and your prize rises out of it. Each machine's pile shrinks as you play and refills when empty.
- **Moose Droppings** (brutalmoose's name for Shenmue's drop board): pick a spot along the top, let go, and one glowing ball drifts down through the nails into a prize slot, about 7 seconds, slowing right down for the last stretch, with the camera sliding down the board after it (square to the board, so it doesn't swing about) and then onto the prize rising over its slot, and a tink for every nail it hits. Each slot pays the figurine standing in front of it; the narrow gold slot is the jackpot (about 4% of drops), a rare one.
- **Board of the day:** the nail pattern (Classic, Diamonds, Chevrons, Spiral, Zigzag, Moose, Scatter), the slot order and the jackpot's position change every day (UTC), the same for everyone. A chalkboard on the table shows today's board number. Before a board is used, the game plays it by simulation and rejects it if any ball could get stuck, any slot couldn't be won, or the jackpot is too easy. A fixed, tested Classic board stands in if no variant passes. The unit tests check a full year of boards ahead of time.

Every win also fires a `bb:prize` browser event, with the prize.

### Outside: your car and the drive-in

The front door is locked when you first come in, so you see the store before the lot: the store's keys are on the lounge's media cabinet, beside the VCR. Click them to take them (**KEYS ACQUIRED**), then click the door to unlock it. Try it without the keys and it rattles: **It's locked.** Once unlocked it stays that way in your browser, and the door opens (the glass doors swing out as you come up to them) onto the parking lot. You can walk the lot, and cross the street at the crosswalk beside the driveway, where the cars stop for you (it's the only way over). Woods close in either side of the lot, and the drive-in has a row of trees along the street. Don't wander too far.

- **Your car** is parked by the door. Click it to get in. It's life size, with five views, **Dash**, **Seats**, **Back seat**, **Shelf** and **Windows**: figurines stand on the dash and the parcel shelf under the back window, pins go on the seat backs and headrests, stickers in the windows and on the back bumper (24 spots in all). Each view shows a tray of the prizes you've won that go there: drag one into the car and rings come up on the spots in view; let go near one and it's put there (or tap the prize, then a ring). Drag a prize that's on show onto another ring to move it, or anywhere else to take it down. One of a prize can only be in one spot at a time. Drag the scene to look around. What's where is remembered on that browser.
- **The drive-in**, across the street beside the gas station (over the crosswalk, then in at the gate, straight on from the driveway): a giant screen, a snack bar, rows of speaker posts, and a marquee by the sidewalk with **tonight's feature**: one of the channel's videos, a different one every day (by your own calendar day), going through every video before any comes round again. Showtime is from dusk (5 pm by your clock) through the night; before that the marquee and the screen say **SHOWTIME AT DUSK**. At showtime, get in your car (front row, middle: it's dressed like the one out front). You sit back low in the driver's seat, so the whole screen shows under the roof, and you can drag to look around. The film starts with a countdown leader, then plays on the big screen. The remote works there too (`R`, `Space`, `T`, `←`). It keeps playing while you walk round the lot, quieter the further you go from your car, and stops when you go back into the store. There's one video player for the whole store, so putting a tape in the lounge's VCR stops the drive-in's film, and the other way round.

### The rooms off the sales floor

- **The lounge.** A hallway in the left wall, near the front (under the pink **LOUNGE** sign), leads to a living-room-style lounge: two couches facing a projector screen, with curtains, a popcorn machine and a floor lamp. There's a VCR in the cabinet under the screen, its clock blinking 12:00. Pick a tape up anywhere in the store, **Grab** it (it rides along at the bottom of your view), and rent it at the register, and walk up to the VCR: it asks for the tape. Put it in and the VCR starts it the old way, in about seven seconds: black, then the blue screen full of static while it auto-tracks, then the tape's title, the date it went up and its length, and a blip into the video. It keeps playing while you walk round (fainter as you go). The tape stays in the VCR, playing or finished, until you take it out (walk up to the VCR empty-handed). With nothing in, a VHS logo bounces round the screen. You can sit on either couch (three seats each). Once a tape's playing, a little remote shows up while you're on the couch or standing at the VCR: back 5 seconds (what YouTube's ← key does), pause / play, and subtitles on or off (remembered on that browser). The VCR's display follows the tape's counter, and shows ❚❚ while it's paused.
- **Streams.** Through the archway at the back of the lounge (under the **ON AIR** sign) is Streams: every stream from [moose2](https://www.youtube.com/moose2), shelved by the year it went up, newest year first. Within a year the tapes run in the order they were uploaded, so a playthrough's parts read left to right, Part One to Finale. The first shelf through the archway is **Full Playthroughs**: brutalmoose's own playlist of that name on moose2, each a whole game's longplay in one video, as box sets two tapes wide in the playlist's order. Each box says **FULL PLAYTHROUGH**, with the game's name and a badge saying how many hours it runs. Pick one up and you're holding its tape (the same video is also a single tape in its year). **Find a tape** and tape links go to the single copy. The restock reads the playlist (its id is `fullPlaythroughs` in `store.config.json`). Then the gondola in the middle (this year and last), and round the walls. The gondola's front end shows the latest stream. Pick up, turn over and grab work the same as on the sales floor, and **Find a tape** has a **Streams** button.
- **Extras.** A door in the back right-hand corner, past New Releases, leads to the Extras back room.

Extras has empty **Coming Soon** shelves (and a few boxes of stock) until its videos are chosen. See [docs/roadmap.md](docs/roadmap.md).

## How the store is built

The building sizes itself to the catalog. `src/layout.js` picks the number and length of aisles needed to hold every title, then fills them:

- **Genre aisles** use double-sided gondolas plus the side walls, and run in a snake so neighbouring genres share an aisle. Titles are alphabetical, with copies side by side like a real rental store (up to four per title).
- **The back wall is New Releases**: the newest uploads, several copies each.
- **Endcaps** each spotlight one random tape.
- **Leftover shelf space** becomes themed sections (Staff Picks, Cult Corner, Late Night…) stocked with a random mix of the catalog.
- **The other rooms** (hallway, lounge, Streams, Extras) are placed relative to the sales floor, so they move with it as it grows. Streams also runs further back, a bay at a time, when its own catalog needs more shelf.
- **Rooms out of sight aren't drawn.** A room off the sales floor is only drawn while a doorway leading to it is in view, so the wing costs nothing from the front door.

Everything is generated in code. There are no 3D models or image files: box art, carpet, signage and neon are all painted on `<canvas>`. All covers are packed into a few texture atlases and drawn with GPU instancing, so even a few thousand tapes take only a handful of draw calls.

**Loading.** The sales floor's covers are painted before you can enter; the other rooms' (Streams) are painted a few at a time once the store's on screen. Shaders compile without freezing the page (`compileAsync`), and WebGL starts while the fonts and catalogs download. Thumbnails are YouTube's 320x180 ones on the shelves (half the download of the 480x360 ones, and the same at that size); the tape you pick up loads the sharper one. The sales floor's load first, twelve at a time; the other rooms' follow three at a time, and eight at a time once you head that way. The debug overlay's timeline shows each step.

```
src/
  main.js        app state machine, render loop, picking
  catalog-schema.js  the catalog.json contract (shared with the sync script)
  layout.js      floor-plan solver: store size, shelf runs, which tape goes where, the other rooms and every wall
  store.js       the sales floor: room, shelving, signs, checkout counter, entrance, lights
  outside.js     the view out of the front window: parking lot, strip mall, street and traffic, crosswalk
  rooms.js       the rooms off it: hallway, lounge and Streams wing, Extras back room
  lounge.js      the lounge: couches, projector, screen (bouncing logo / blue PLAY / clear), the VCR
  fixtures.js    building blocks shared by both: batching, walls, floors, shelving, signs, posters
  tapes.js       instanced VHS cases + cover sleeves
  atlas.js       cover texture atlas
  covers.js      box art generator (front, back, spine) + thumbnail loading
  textures.js    carpet, ceiling tiles, signs, neon
  inspect.js     the picked-up tape (fly-in animation, turning it over) and the one you're carrying
  ps1.js         PS1 Mode: low-res render, shader patches, sharp thumbnail pass
  controls.js    first-person movement, collision, touch joystick
  crt.js         the TV above the counter
  prizes.js      prize-corner props: gacha machines and the Moose Droppings stall
  arcade.js      hit-testing machines, crouch/sit camera, routing input to a game
  gacha.js       gacha play: crank, capsule drop and open
  droppings.js    Moose Droppings play: aiming, the drop, landing and the prize
  droppings-physics.js  board of the day + 2D ball physics + the daily check (pure, unit tested)
  theater.js     the lounge working: the VCR, the YouTube player lined up behind the screen, the couches
  ui.js          splash, HUD, details panel, the couch's Stand up, directory
  debug.js       the debug overlay (` or ?debug): frame times, draw calls, memory, the load timeline
scripts/
  sync-youtube.mjs   builds public/catalog.json from the channel (network + files)
  lib/               parsing and shelving rules (pure, unit tested)
  check-catalog.mjs  validates a catalog file
test/
  unit/          node --test: catalog contract, YouTube parsing, layout invariants, PS1 shader patches
  smoke/         Playwright: loads the real store and walks the core flows
```

## Development and tests

```bash
npm run check
```

This runs everything: lint, the catalog check, unit tests, a production build, and browser smoke tests that open the store headlessly (using the Edge or Chrome already installed) and pick up, turn over, find and play a tape. It takes about 30 seconds. `npm run check:fast` skips the build and browser tests. GitHub runs the full check on every push.

[CLAUDE.md](CLAUDE.md) explains how the code is organised for anyone, human or AI, working on it.

## Putting it online

It's a static site: `npm run build` produces a `dist/` folder you can host anywhere.

**The live store is [brutalbuster.com](https://brutalbuster.com/)**, on Cloudflare: the build is the static files of a Worker named `brutalbuster` (`wrangler.jsonc`). `www.brutalbuster.com` redirects to it. The old address, [jasontruxal.github.io/brutalbuster](https://jasontruxal.github.io/brutalbuster/), is deployed from the same build while the store moves.

**Staging and releases.** There are two stores, each a Worker with its own accounts database:

| | Address | Runs | Updated |
|---|---|---|---|
| **Staging** (the test store) | [staging.brutalbuster.com](https://staging.brutalbuster.com/), behind a Cloudflare Access sign-in | `main` | on every push to `main` |
| **Production** (the real one) | [brutalbuster.com](https://brutalbuster.com/) | the `production` branch | on a release |

Merging to `main` puts a change on staging only. Once it looks right there, **release** it by moving `production` up to `main`, which deploys brutalbuster.com straight away: `git push origin main:production`, or **Actions → Restock & deploy → Run workflow**, tick **Release**, **Run workflow** (it only ever moves forward, so a fix committed straight to `production` has to be merged into `main` first). GitHub Pages catches up at the next daily restock. Restocking doesn't wait for releases: the daily run rebuilds both stores from YouTube, each from its own code, and the hourly check restocks brutalbuster.com. Staging's Worker is `wrangler.jsonc`'s `env.staging` (`brutalbuster-staging`, database `brutalbuster-staging`); to deploy it by hand, `npx wrangler deploy --env staging`.

**Automatic restocking** (already set up in `.github/workflows/deploy.yml`):

1. Push this folder to a GitHub repository (branch `main`).
2. **Settings → Pages → Source: GitHub Actions.**
3. **Settings → Secrets and variables → Actions → New repository secret:** `YOUTUBE_API_KEY`, and `CLOUDFLARE_API_TOKEN` (a Cloudflare API token from the **Edit Cloudflare Workers** template, for brutalbuster.com's account and zone). Without the Cloudflare token the deploy still publishes to GitHub Pages and leaves a warning.
4. The workflow deploys staging on every push and **re-syncs the channels daily**. Every hour it also checks the channels' public feeds (no API quota) and restocks straight away if there's a new upload (`scripts/check-new.mjs`), so a new video is on the shelves within the hour without anyone touching the code. GitHub can run a scheduled job up to half an hour late, and pauses scheduled jobs in a repository with no commits for 60 days. You can also trigger it by hand from the Actions tab.

To try the build on Cloudflare's runtime locally: `npm run build`, then `npx wrangler d1 migrations apply brutalbuster --local` (once, and after a new migration), then `npm run preview:cf` (http://localhost:8787).

**Accounts (Sign in with Twitch).** The store's Worker (`worker/`) signs members in with Twitch and keeps their progress in a D1 database (`migrations/`); guests' progress lasts until the browser closes. It needs a Twitch app (dev.twitch.tv/console, with the redirect URLs `https://brutalbuster.com/api/auth/callback`, `https://staging.brutalbuster.com/api/auth/callback` and `http://localhost:8787/api/auth/callback`): its Client ID goes in `wrangler.jsonc` (`TWITCH_CLIENT_ID`), its secret in Cloudflare for each Worker (Workers & Pages → brutalbuster, and brutalbuster-staging → Settings → Variables and Secrets → `TWITCH_CLIENT_SECRET`) and, to sign in locally, in a git-ignored `.dev.vars` file (`TWITCH_CLIENT_SECRET=…`). Without them the store works as before, with everyone a guest. The deploy token also needs **D1 Edit**, to apply new migrations. Signing in asks Twitch to let the store see who you follow and your subscriptions (only for `TWITCH_CHANNEL`, brutalmoose): the membership card shows your Twitch name, member since you followed, and PREMIUM or PLATINUM MEMBER for a Tier 2 or 3 sub.

**Your own content** (prize sets and items, how each machine picks its set, Moose Droppings boards and backdrops, the car radio) is made in admin mode by staff (owners, admins and mods), as a draft on brutalbuster.com that an owner or admin approves, or on staging and published into that draft (docs/custom.md): files go to Cloudflare R2 (the `brutalbuster-media` bucket), the records to the database.

**Tokens and prizes are the server's call** for members: the game sends what happened (a visit, a rental, a play at a machine) to `POST /api/act`, and the Worker works out what it earns or wins with the same rules the game uses for guests (`src/economy.js`), keeps the result, and logs every token and prize (the `ledger` table). Admin mode's Testing tab works only for owners (their Twitch user ids in `ADMINS`, `wrangler.jsonc`; staging lets everyone) and the admins they add. To play as a member with the dev hooks: `npm run preview:cf` in one terminal, `BB_API=http://localhost:8787 npm run dev` in another.

## What's next

- **The lounge VCR.** Take a tape out part way through and it picks up there next time (the intro says RESUMING AT …; ⏮ on the remote starts it over). Kept with a member's account (`bb.tapes`), or a guest's session. No "rewinding…" pause (decided 2026-12-02).
- **Stock Extras** once its list is ready.
- Ambient store audio (fluorescent hum, muzak, the clack of a case).
- A rentals counter that remembers what you've watched.
