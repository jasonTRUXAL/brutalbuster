# Roadmap

Brutalbuster is a walk-in home for brutalmoose's video library. It's planned as separate areas, each stocked from its own source:

| # | Area | Source | Status |
|---|---|---|---|
| 1 | **The store** (main sales floor) | brutalmoose main channel ([youtube.com/brutalmoose](https://www.youtube.com/brutalmoose)) | ✅ Live: https://brutalbuster.com/ (test store: staging.brutalbuster.com) |
| 2 | **The lounge** (the theater room) | Plays whatever tape you bring it | Working: carry a tape to the VCR and it plays on the big screen |
| 3 | **Streams** (the streaming archive) | [moose2](https://www.youtube.com/moose2), 742 videos | Stocked: every stream on the shelves, by year (restocked daily into `public/streams.json`) |
| 4 | **Extras** | To decide (the user is compiling the list) | Room built with empty "Coming Soon" shelves and boxes, kept as is for now (plus two dumped arcade cabinets) |
| 5 | **VHS backup vault** | His VHS backup channel, possibly plus other websites for the full list | Later (it could live in Extras) |

**Proof-of-concept scope:** the store plus areas 2 and 3.

## New rooms (built 2026-11-21, branch `feature/new-rooms`)

The building now has rooms off the sales floor. They're placed relative to it, so they move with it when the channel grows:

- **Hallway → lounge and Streams.** A short hallway through the left wall, near the front (opposite the counter), opens into a wing next door. The wing's front third is the **lounge**: two couches facing a projector screen on the far wall, plus curtains, a popcorn machine, a floor lamp and blinds on the front windows. Its back two-thirds is **Streams**, through an archway under an **ON AIR** sign.
- **Extras.** A door in the back wall's right-hand corner (at the end of the right-hand aisle) leads to a back room behind the store.

What it cost the sales floor: the hallway took the front 2 bays of left-wall shelving, and the door took 2 bays of New Releases. Every tape is still shelved (the spare bays were featured filler).

The work is split into passes, each finished and approved before the next:

1. **Rooms and props** ✅ (this branch). Walls, floors, lighting and furniture, with empty "Coming Soon" shelves. No new videos. The lounge screen runs a "coming attractions" slideshow of box art.
2. **Content pipeline** ✅ (branch `feature/streams-catalog`). `store.config.json` → `areas` lists the extra catalogs. `npm run sync` writes `public/catalog.json` (sales floor) and `public/streams.json` (Streams, from moose2), both in [the catalog format](catalog-format.md). Streams is shelved by year (`aislesBy: "year"`): one aisle per year, newest first. The committed `streams.json` is the 15 newest from the RSS feed; the deploy restocks it with the full channel.
3. **Stock the Streams shelves** ✅ (branch `feature/streams-shelves`). The store loads `streams.json` alongside `catalog.json`. Each year gets a section, newest year first, starting on the centre gondola (the first thing you meet through the archway) and carrying on round the walls. Within a year, tapes run in upload order, so a playthrough reads Part One → Finale. The gondola's front end shows the latest stream and its back end a clerk's pick. The room runs further back, a bay at a time, when the catalog needs more shelf. 742 streams needed 25 bays and the standard room has 23, so it's 1.2 m deeper. Picking up, watching and **Find a tape** (a **Streams** button) work the same as on the sales floor. To keep the sales floor fast, rooms out of sight aren't drawn, and aiming only tests the tapes within reach. Extras waits for its list.
4. **A working projector** ✅ (branch `feature/lounge-vcr`). As the user specified:
   - The held-tape panel's **Watch now** (the pop-up TV) is gone. Its buttons are now **Grab** and **View on YouTube** (plus Flip and Put back).
   - **Grab** and you hold the tape: it's shown facing you, centred in the lower third of the view, and goes where you go. Grabbing another sends the first back to its shelf.
   - A VCR sits in a media cabinet under the screen. Nothing points you to it: you find it by exploring. Get near it holding a tape and it says **Insert tape**; get near it empty-handed and it says nothing.
   - Put the tape in and it starts like an old VCR, in about seven seconds (user's follow-up): a moment of black, the blue screen full of static while it auto-tracks (like the counter TV), then the tape's title, upload date and length on their own lines, and a blip into the video, which starts from the beginning then. The video is a real YouTube player lined up behind the see-through screen, so walls and furniture still hide it. It plays on as you walk round, quieter further off. A new tape sends the old one back to its shelf, as does the end of the tape.
   - With no tape in, a made-up VHS logo bounces round the screen like an idle DVD player's, changing colour at each bounce. It replaced the box-art slideshow.
   - You can sit on either couch (three seats each), but sitting does nothing else.
   - **The remote** (user's follow-up): while a tape plays, on the couch or standing at the VCR, a small panel offers back 5 seconds (YouTube's ← key), pause / play and subtitles. Keys R (← on the couch too), Space and T. Subtitles are off unless you turn them on, and the choice is remembered.
   - **Crouching** (user's follow-up): hold C on a computer, or tap the **Crouch** toggle on a phone. Your eyes drop to about a metre and you walk at half speed.

## Store life (built 2026-11-23, branch `feature/store-life`)

The user's picks from the ideas list:

- **Drop box:** carry a tape to the RETURNS box by the door and drop it in. Your rental, on time, is 1 token (five a day); late, nothing and a LATE RETURN notice; a tape you didn't rent, nothing.
- **Checkout counter:** take a tape to the register to rent it: a printed rental slip, the register's screen shows it, and it goes on the card's rental history. Empty-handed, the counter opens your membership card.
- **Rentals** (user, 2026-11-29; branch `feature/rentals`): only a rented tape goes in the lounge's VCR (otherwise it says **Visit register**). One rental at a time, due back by 11:59:59 PM the day after it's rented (`dueFor()` in `membership.js`, the visitor's clock), kept as `bb.member`'s `rental`. A tape stays in the VCR after it ends or when the drive-in starts; walk up empty-handed to eject it. With a tape in hand and one in the VCR, it takes nothing: the one in hand goes back in its gap on the shelf (if not rented) or the drop box. Your rental is in your hands when you come back. At the register with it: **Visit VCR or return box**. While carrying your rental you can't grab another tape. Overdue reminders (user's pick from the brainstorm): the register's screen goes red with OVERDUE, the clerk says so the first time you come up to the counter, and a notice if it goes overdue while you're in the store.
- **OPEN 24 HOURS:** an LED sign facing the street, so it's backwards from inside (the user's idea). It replaced the OPEN neon. No closing time anywhere. (Made neon on 2026-11-26: see HUD and polish.)
- **Time of day:** the sky, the lot and the street lamps follow the visitor's clock (dawn 5–7, day 7–17, dusk 17–20, night).
- **Seasons:** Halloween (Oct), winter holidays (1 Dec–6 Jan), Valentine's (1–14 Feb). The floor by the front is full (Moose Droppings, drop box, gates, gacha row), so the props go on the counter, the drop box and the window.

## HUD and polish (built 2026-11-26, branch `feature/hud-and-polish`)

The user's list, after the site had picked up "an over-abundance of information":

- **Hints:** one bar at the bottom of the screen holds what you're aiming at (it was a tooltip under the crosshair) and the keys (a long always-on line). It shows only once you've been still for 2 seconds; moving, looking round or turning the tape hides it. The held-tape view's hint is "Drag the box to turn it over".
- **Touchscreens:** the two halves are labelled (Walk / Look around) until both have been used; after that, the hint bar's one line.
- **Q, not Esc,** backs out (put back, stand up, close the card or slip). Esc makes the browser drop the mouse and refuse to give it straight back. Esc still works as a fallback.
- **Held-tape panel:** Copy link and Flip box are gone. The address bar is the link (now also while carrying a tape, and the live site shows `t/<id>/`, the preview page). Turning the box is a trackball drag with a little glide, and the box is about 1.6× bigger; the carried tape about 3×, half below the screen.
- **Fixes:** shelf ends flickered yellow over blue (the price-channel lip's ends shared a plane with the end upright); a tape's edge flickered between hovered and not (the aim test only tried the slid-out position).
- **OPEN 24 HOURS** is neon now (tubes with a hot core and glow; the 24 HOURS tube sputters), not LED dots.
- **Outside** (`src/outside.js`): a proper lot (stalls, wheel stops, island, lot lights, parked cars), a four-lane street with traffic both ways and a crosswalk where it stops for you, a gas station across it, and the store in the middle of a strip mall.

## Moose Droppings, prizes, your car and the drive-in (built 2026-11-28, branch `feature/moose-droppings`)

The user's list, in five stages:

1. **Lucky Hit is Moose Droppings** now (brutalmoose's name for it), more cinematic: the ball glows and leaves a trail, drifts down in about 7 seconds (slow motion for the last stretch), the camera follows it, and every nail it hits goes tink.
2. **Your own art and boards** (`public/custom/`, [custom.md](custom.md)): the capsule machines' labels and the Moose Droppings backboard (generic fillers until then), and an **admin mode** (`?admin` or `Ctrl+Shift+A`) with a board editor, art templates and a prize previewer.
3. **Prizes:** every play costs tokens (10 a capsule, 15 a drop) and wins something. Machine 1 stickers, 2 pins, 3 and 4 figurines, Moose Droppings figurines. A PNG becomes a die-cut sticker or a thick gold-edged pin; a GLB is a figurine. Only your own sets: a machine with none of its type is empty.
4. **Outside, and your car:** the front door opens onto the lot; the building has an outside; your car by the door shows your prizes (dash, seats, windows), chosen from inside it.
5. **The drive-in**, across the street beside the gas station: screen, snack bar, speaker posts, a marquee with tonight's feature (a different video each day). It plays from dusk ("SHOWTIME AT DUSK" before that) while you sit in your car there, in the store's one YouTube player.

**Ideas not built:** the drive-in's snack bar selling something for tokens; driving the car; more than one car, or choosing its colour; a whole double bill.

## HUD at the bottom, and a faster load (built 2026-11-26, branch `feature/hud-bottom-and-perf`)

- **Only the store's name stays up top.** The HUD's buttons (Find a tape, tokens, Sound, PS1, and Crouch on touch) joined the hint bar at the bottom, and show and hide with it.
- **Fixes:** endcap corners (the grey chrome posts were flush with the endcap's front: now 2 mm proud), the end boards behind them, and a hovered tape cutting into the shelf's yellow lip (it rises 4.5 cm now, not 1).
- **The door chime** rings whenever you come up to the front door, not just on Enter.
- **The debug overlay** (` or `?debug`): FPS, CPU/GPU time a frame, draw calls, memory, downloads, and the load's timeline.
- **Load:** usable in about 2.2 s instead of 3.2 s on the dev machine (production build, the live catalog). Covers' text fitting is three times faster with identical results; Streams' covers paint after the first frame; shaders compile without freezing the page; WebGL starts while files download; Streams' thumbnails trickle in (3 at a time, 8 when you head that way). Then (2026-11-27, the user's pick after a side-by-side comparison): the shelves use YouTube's 320x180 `mqdefault` thumbnails (18.4 MB for the live catalog, was 35.6 MB with `hqdefault`; the same at shelf size), and the tape in your hands loads the sharp 480x360 one. Streams' thumbnails still load in the background, not on a visit, so a link into Streams finds them there (the linked tape's shelf comes first).

## Sound (built 2026-11-23, branch `feature/ambient-sound`)

Everything is made in code with Web Audio (`src/audio.js`), as the user asked ("no audio files for now"): room tone (hum, air conditioning, street and passing cars near the windows), procedural in-store music (a mellow D-major chord loop with bass, drums and a pentatonic melody, through a ceiling-speaker filter and a small room reverb; quieter in the side rooms and ducked under a lounge tape), footsteps (carpet or tile), and one-offs: door chime, tape clicks, VCR load, drop box, receipt printer, tokens, prizes. Sound toggle on the HUD (N), remembered.

## Prize corner (built)

- **Gacha machines (4):** playable. Crank, capsule drop, open, and a pile that empties and refills. 10 tokens a play.
- **Moose Droppings:** playable. It's the Shenmue street drop board: aim, drop one slow ball, and every slot wins. 15 tokens a drop. A new board every day at midnight Pacific, picked at random (never the same twice running) from seven generated patterns and the admins' own boards, each checked by simulation. The narrow gold jackpot slot (about 4% of drops) pays a premium prize. It replaced the classic pachinko machine on 2026-10-28.
- **Tokens and the membership card** (built 2026-11-23; server-side since 2026-12-02): tokens for the day's visit with a streak bonus that tops out (10 a day, +5 per day in a row up to +25; bonuses at 7/30/100/365 days), for lounge watching (1 per 5 minutes, 12 a day max), for a night at the drive-in (10, once a day, after 5 minutes of the feature; added 2026-12-03, when the drive-in stopped counting as lounge watching), for finishing a tape in the lounge (5, three a day) and for returning a rental on time (1, five a day). New members get a 25-token welcome (the 300-token explorer head start was for testing and is retired). The card fills the screen: the card itself, streak, stamps (a cassette on days you rented), lounge time, what earns tokens, rental history, and your prizes a set at a time.
- **Prize sets** (built 2026-12-02): every prize belongs to a set of stickers, pins or figurines; some of each set's items are premium. Each machine holds one set of its type a month (random, a rotation, or fixed for some dates: the admin Games tab). Turning in one of each regular item swaps them for a premium; the jackpot pays one outright. Premium stickers are foil; pins silver, premium ones gold. The built-in Pals filler sets were removed 2026-12-03: a machine with no set of its type is empty.

## PS1 Mode (built)

Live since 2026-11-04 (commit 8ac00de). The **PS1 mode** button (or `P`, or `?ps1` in the address) draws the whole store like a 1995 PlayStation game, with the video thumbnails as the one exception. In PS1 Mode you get:

- a 240-pixel picture with chunky pixels;
- wobbly polygons;
- warping, point-sampled textures;
- 15-bit dithered colour;
- distance fog.

On box covers, box sets, posters, the standee and the held tape only the video picture is redrawn sharp on top; their design (background, title, logos, stickers) is as blocky as the rest. The counter TV is redrawn sharp whole. How it works is in `src/ps1.js` and the "PS1 Mode flags" convention in CLAUDE.md.

- **Fixed alongside it:** the picked-up tape had been drawn *under* the dark backdrop, at about 30% brightness. Now it's in front of it, in both modes.
- **Also fixed:** signs flickered into the boards behind them when polygons wobbled. Large textured surfaces are now split into tiles so the texture warp stays mild.
- **Done (2026-12-02):** the box design around each thumbnail is pixelated too, keeping only the thumbnail itself sharp. Titles on the shelf are no longer readable in PS1 Mode (the hint bar names the aimed-at tape; a held tape's title still reads).

## Accounts, the server, and your own content (built 2026-12-01 to 12-02)

- **brutalbuster.com** on Cloudflare (a Worker serving the built site, with a small API and a D1 database), and **staging.brutalbuster.com**, a private test store behind a Cloudflare sign-in. Merging to `main` updates staging; a release (Actions → Restock & deploy → Release) updates brutalbuster.com. Both restock themselves daily, and brutalbuster.com hourly when there's a new upload.
- **Sign in with Twitch, or come in as a guest.** A member's progress (tokens, prizes, car, keys) is kept with their account, so it follows them to any browser or phone; a guest's lasts until the browser closes.
- **Tokens and prizes are decided by the server** for members (one set of rules, `src/economy.js`, run by the browser for guests), with every token and prize logged. Moose Droppings drops are played on the server first and replayed in the game.
- **The membership card from Twitch:** the member's Twitch name, member since they followed brutalmoose, a member number from their Twitch account, a real barcode ("Created by Lavarinth"), and PREMIUM (Tier 2) or PLATINUM (Tier 3) MEMBER with a holographic card. No token bonus for following or subscribing (the user's call).
- **Admin mode on staging** makes the store's own content without touching the code: prize sets and items (with who made and changed each), how each machine picks its set, Moose Droppings boards and backdrops, the car radio, uploads (pictures resized, models weighed), and Publish to brutalbuster.com. See [custom.md](custom.md).

## Area notes

### Extras: the dumped arcade cabinets (2026-11-29)
- Two upright arcade cabinets, switched off, stand at odd angles in Extras (`src/cabinets.js`, placed by `dumpedCabinets()` in `layout.js`). Each has a paper note taped over its dark screen (BROKEN – ate my quarters – DO NOT KICK; OUT OF SERVICE – tech coming) and its plug on the floor.
- The marquees have no game names, so they don't read as a promise of what they'll be (the user's call).
- They were tried at the back of Streams first (three in a row facing the gondola, then two back to back on its line), but felt out of place and in the way there. The back of Streams is empty again. A streamer's desk was considered and set aside (his setup is two desks).
- Props only for now; they could be switched on later.

### 2. Theater room (the lounge)
- **Working** (pass 4 above). The screen is at `plan.lounge.screen`, the VCR and its cabinet at `plan.lounge.vcr` / `cabinet`, and the seats at `plan.lounge.seats`.
- **Technical note:** a YouTube player can't be drawn inside the 3D scene as a texture (browser security rules). The real player sits behind the canvas, lined up by three.js `CSS3DRenderer`, and the screen leaves the canvas see-through over it (see CLAUDE.md). It works the same on phones.
- **Built 2026-12-02:** eject (empty-handed at the VCR), and remembering where you stopped each tape (`src/bookmarks.js`, `bb.tapes`, saved with a member's account like the car): it resumes there, and the remote's ⏮ (`0` / `Home`) starts it over. Not built, by choice: a "rewinding…" pause.

### 3. Streaming archive (Streams)
- Built as the back two-thirds of the wing off the sales floor (see "New rooms"), with its own purple look. Stocked year by year (pass 3).
- **Source:** [moose2](https://www.youtube.com/moose2) (channel id `UCd6Tp3QcHhagsbSpyxmlzpg`), about 744 videos as of 2026-11-21. They're mostly stream recordings: full playthroughs and multi-part games ("Myst IV [Part One]" … "[Finale]"), plus shows like Play or Pass and Wiingo. Most games have their own playlist.
- **Box sets: Full Playthroughs** (2026-12-02, branch `feature/full-playthroughs`, the user's pick): the box sets are moose2's own [Full Playthroughs](https://www.youtube.com/playlist?list=PLDbUIhv7XTWQiDvzvTLprSkMhabI5YmvQ) playlist, 39 videos, each a whole game's longplay in one upload (2–11 hours). They're on a shelf of their own, the first through the archway (the gondola's near side), in the playlist's order (newest first), each box labelled **FULL PLAYTHROUGH** with an hours badge; picking one up hands you its tape. Every one is also a single tape in its year. The restock reads the playlist (`fullPlaythroughs` in `store.config.json`, written into `streams.json` as `playthroughs`).
  - They replaced the box sets guessed from titles (built 2026-11-23, `src/boxsets.js`: 110 sets of a game's nights, Part One … Finale), which missed titles that only said "PART 2" (Sonic '06). The user chose to remove those: a game's nights stay single tapes in their year, in upload order. Dropped with them: the VCR offering the next tape when one ends.
- **Shelving:** by year (decided 2026-11-21). Parts of a game were streamed back to back, so they still sit together. One section per game was considered and set aside: 30+ games plus one-offs would need about 3 times the shelf space and dozens more signs. Within a year the tapes are in upload order (oldest first), so a game's parts read in order. The years themselves run newest first.
- **As of 2026-11-21:** 742 streams, 2017–2026. 2026 has 137, 2025 has 128 and 2021 has 17.

### 4. VHS backup vault
- The full list may live partly outside YouTube. Plan: one "source adapter" per website in `scripts/lib/`, each producing the same catalog format, so the 3D store never has to care where a tape came from.
- **Waiting on:** the channel link and the other sites.

## Decisions

- **2026-12-03:** Capsule machines have no stock: the count of capsules left is gone (it was only for show, per screen, and refilled itself). A capsule holds a premium 1 time in 200. The play panel shows your tokens, the machine's set collected, and everyone's plays at it today (members', counted by the server; read afresh each time you walk up, then only your own added). A win never says ×2 (it reads like getting two); how many you own is for the collection. On a phone the play panel is a slim bar (the button, Stand up, one line of counts) and slides away while a play's on, so the prize, its name and the whole Moose Droppings stall stay in view. The coins come up from below the screen, one at a time, and go into the slot flat. A crank is a show now: coins in, a slow ratchety turn with the capsules tumbling, and the prize grows out of the capsule over GOT IT! (RARE! for a premium) and its name.
- **2026-12-02:** No token bonus for Twitch follows or subs: they dress the membership card instead (name, member since the follow, Premium and Platinum cards for Tier 2 and 3). Prizes come in sets of one type; premiums only by turning a set in or the jackpot; retired prizes stay with whoever has them, and can be deleted outright once retired. Each machine holds one set a month; the day's board and the month's sets change at midnight Pacific. The explorer head start is retired for launch.
- **2026-12-01:** The store moves to brutalbuster.com on Cloudflare, with staging.brutalbuster.com for testing and releases on approval. Sign-in is Twitch only, or Guest Mode; no carrying over what was kept in browsers during development. Graphics, sound and captions stay per device.
- **2026-11-28:** Prize machines: 1 stickers, 2 pins, 3 and 4 figurines; Moose Droppings figurines in every slot. Every play costs tokens. Custom content was published by putting files in `public/custom/` on GitHub (since 2026-12-02: admin mode on staging, then Publish). The drive-in's showtime is from dusk.
- **2026-10-06:** The main store shelves the **entire** main channel, not a subset. "My response." stays on the shelves. Playlist notes and the alternative we considered are in [channel-notes.md](channel-notes.md).
- **2026-11-04:** PS1 Mode applies to everything except the video thumbnails, as asked. The whole box front counts as "thumbnail" so titles stay readable. The choice is per browser (remembered), and off by default.
- **2026-11-21:** New rooms. A hallway opposite the counter leads to a wing that's a lounge (front third: couches, projector) and Streams (back two-thirds). A door in the back right-hand corner leads to Extras. Built in passes: rooms and props first, then content, then the working projector.
- **2026-11-21:** Streams is stocked from moose2 and shelved by year. Extras keeps its empty shelves and boxes until the user has compiled what goes in it.
- **2026-11-22:** The lounge VCR has a remote (rewind 5 s, pause / play, subtitles) on the couch or at the VCR, and you can crouch (hold C; a toggle on phones). The YouTube player is set up once while the store loads, and a tape goes in on mouse-up.
- **2026-11-22:** Likely cause found: clicking the VCR could open the Windows Start menu, and the store lost the mouse. The store asked for raw mouse input, and then the browser doesn't keep the hidden cursor in the middle of the window; looking down at the VCR walked it to the bottom of the screen, onto the taskbar. It now uses plain pointer lock.
- **2026-11-21:** The lounge works the user's way: no pop-up TV. **Grab** a tape, carry it (shown in the lower third, facing you) to the VCR you find by exploring, and it plays on the big screen. The VCR speaks up only when you bring a tape. An empty screen shows a bouncing VHS logo, and the couches are just for sitting.
