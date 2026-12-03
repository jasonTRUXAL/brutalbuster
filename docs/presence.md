# Other people in the store: an investigation

*Written 2026-12-02. This is exploratory: it covers what showing other visitors could
look like, what it would cost on the free plans the store runs on now, and where it would
break. The branch `explore/presence` has a working prototype. It may be shelved, and
nothing here is live.*

## The short answer

- **It fits on what you already have.** Cloudflare's Durable Objects are the piece that
  holds a "room" of connected visitors. They're part of the Workers Free plan you're on,
  so you'd need no new service, no new account and no new bill.
- **A live head count ("12 people in the store") costs almost nothing.** It's about one
  billed request per visit, so the free daily allowance would cover around 100,000 visits
  a day. The Worker's own allowance, which sign-in and tokens already use, would run out
  first.
- **Floating lights for other visitors cost more, but still fit at today's traffic.** In
  measured tests it's 50 to 100 billed requests per visitor per hour, depending on how
  much people walk. Planning on 100, the free allowance covers about 1,000 visitor-hours
  a day. Today the store gets about 220 visitors a day. Even if each stayed half an hour,
  that's about 11% of the allowance.
- **The risk is a big day, not the bill.** If a brutalmoose video or stream sends tens of
  thousands of people at once, the free allowance runs out. The lights and the counter
  would then go dark until 00:00 UTC (4 PM Pacific). The rest of the store keeps working.
  On the $5/month Workers Paid plan, that same day costs cents, not dollars.
- **Data use is small for players.** A visitor downloads about 0.25 MB an hour with a few
  others around, and up to about 1.8 MB an hour in a crowd. One YouTube video in the
  lounge uses hundreds of times more. Cloudflare doesn't charge for bandwidth on Workers
  or Durable Objects at all.

## What it could look like

From cheapest to most involved. Each step works without the ones after it.

| Idea | What the player sees | Cost on the free plan |
|---|---|---|
| **Head count** | "Customers in store: 12" somewhere *in* the store, never on the HUD (see below) | ~1 request per visit |
| **Who's where** | "3 in the lounge", "1 at the drive-in": a count per room | the same as the head count, if counted from rooms; or the same as the lights, if counted from positions |
| **Floating lights** (the prototype) | each other visitor is a small glowing ball drifting through the aisles at chest height, one colour per person | 50–100 requests per visitor-hour (measured) |
| **Shared shelves** | a tape someone else is holding leaves a gap on *your* shelf; "all copies rented" | one message per pick-up or rental (cheap); rentals that persist would need D1 writes |
| **Watch together** | everyone on the lounge couches sees the same tape at the same moment | a few messages per tape; YouTube's embed rules apply (still undecided) |
| **Names, waves, chat** | members' Twitch names over their light, an emote, text | cheap to send, **expensive to look after**: chat needs moderation, names need opt-in |

**Keeping the HUD quiet** (CLAUDE.md): the head count belongs in the world, not on screen.
Some options:

- **The parking lot fills up.** `outside.js` already draws parked cars as instanced
  meshes, so one car per visitor in the lot costs no extra draw calls. It's the most
  "90s video store" way to say "it's busy tonight". (The parked cars are solid: each has
  a collider. So the live ones would fill stalls kept free for them, say the far row, and
  their colliders would come and go with them.)
- **The register's screen or the LED sign:** "CUSTOMERS: 12".
- **The door chime** rings softly when someone else comes in.
- **The drive-in:** a car for each person watching tonight's feature.

## How it works (the prototype)

```
browser ──8 bytes, at most twice a second, only while you walk──▶  PresenceRoom
browser ◀──one snapshot of everyone, at most twice a second────── (a Durable Object)
```

- **`worker/presence.js`, `PresenceRoom`:** one Durable Object is one room. Each
  browser keeps a WebSocket open to it, through the existing Worker at `/api/presence`.
  - It uses the **Hibernation API**, so the room sleeps when nobody's moving, and a
    sleeping room isn't billed for time. Sockets stay open while it sleeps, and the count
    is still right when it wakes.
  - It sends **one snapshot per half-second to everyone**, rather than passing on each
    move as it arrives. Messages *out* of a Durable Object are free.
  - **Keepalive pings** are answered by Cloudflare without waking the room, and they're
    free.
  - **Nothing is written to storage.** Positions live in each socket's attachment.
  - **Limits:** 50 people per room (since 2026-12-02; the prototype had one room of 200), and
    4 messages a second per socket. A socket that
    floods is closed (tested: after 13 messages).
- **`src/presence-wire.js`:** the message format, shared by both sides and unit-tested.
  Positions are whole centimetres. A position is 8 bytes; a snapshot is 4 bytes plus 9
  per person.
- **`src/presence.js`, `Presence`:** the browser side.
  - It sends where you are only when you've moved at least 8 cm, at most every 0.5 s.
    Turning on the spot doesn't count.
  - It eases each light between snapshots, so they glide.
  - All the lights are **one instanced mesh, one draw call**. The live store measured 93
    draw calls with 19 lights showing.
  - It only shows lights in rooms that are in view (`RoomCulling`).
  - It uses the same alpha-safe blending as the projector beam, so a light can float in
    front of the lounge's video.
  - It works in PS1 Mode as it is (checked: 101 draw calls there).
  - If the connection drops or is refused, the store just has no lights. It retries with
    a growing wait, capped at 5 minutes, so a dark room can't burn the Worker's own
    allowance by reconnecting in a loop.
- **`main.js`** connects only when there's an API to connect to (brutalbuster.com and
  staging), or when the address has `?presence` locally. The debug overlay gains an
  "Others" line with the count and the bytes each way.

*(A screenshot, not committed: the local store with 22 simulated visitors, the debug
overlay reading "Others 22 here". Most are behind shelves; the lights you can see are in
the aisles.)*

To try it:

1. Run `npx wrangler dev --port 8788` in the worktree.
2. Open the game with `BB_API=http://localhost:8788` and `?presence&debug`.
3. Run `node scripts/presence-bots.mjs ws://127.0.0.1:8788/api/presence 20 120 0.5` for
   some company.

## Measured

These numbers come from `scripts/presence-bots.mjs` against the room running locally in
`wrangler dev`. Each bot walks for a few seconds, then stands for a few seconds (now and
then for a minute or so, as if watching the lounge), at walking pace.

| Run | Visitors | Share of time walking | Messages up per visitor-hour | Billed requests per visitor-hour | Data down per visitor-hour |
|---|---|---|---|---|---|
| non-stop walkers | 5 | 100% (worst case) | 5,220 | 261 | 0.25 MB |
| browsing | 10 | ~38% | 1,977 | 99 | 0.5 MB |
| busy | 30 | ~15% | 1,047 | 52 | 1.3 MB |
| crowd | 150 | ~15% | 1,112 | 56 | 1.8 MB (capped at 33 shown) |
| over capacity | 210 | ~15% | 1,186 | 59 | room took 200 and refused 10 |

How to read these:

- **"Billed requests"** is messages up ÷ 20. That's Cloudflare's rule for incoming
  WebSocket messages; messages down are free.
- The theoretical worst case, someone walking non-stop at two updates a second, is 360
  billed requests an hour.
- Upload is tiny: 8 bytes a message, about 8 KB an hour.

## The free plan, in numbers

From Cloudflare's pricing and limits pages (read 2026-12-02):

| Allowance (per day, resets 00:00 UTC) | Workers Free | What presence uses it for |
|---|---|---|
| Durable Object requests | 100,000 | 1 per connection, plus 1 per 20 incoming messages |
| Durable Object duration | 13,000 GB-s | the time a room is awake, at 128 MB: **one room awake all day = 10,800 GB-s** |
| Durable Object storage | 5 GB, 5M row reads, 100k row writes | none (the prototype stores nothing) |
| Worker requests | 100,000 (**shared with sign-in, tokens, saves**) | 1 per WebSocket connection |
| Bandwidth | not charged | — |

**What happens at a limit:** that kind of request fails until 00:00 UTC. For presence,
that means no lights and no count. The game doesn't wait on presence for anything, so the
store, sign-in and tokens carry on. They use the Worker's allowance, which is counted
separately, as long as reconnecting is kept slow (it is).

### Scenarios on the free plan

These assume a 20-minute average visit, and 100 requests per visitor-hour for the lights
(the cautious end of what was measured).

| Day | Visitors | Head count only | Floating lights |
|---|---|---|---|
| today (pre-launch) | ~220 | 0.2% of the allowance | ~7% |
| a good day | 2,000 | 2% | ~67% |
| a video or stream shout-out | 20,000 | 20% | **~670%: the lights go dark a few hours in** |
| a huge day | 100,000 | ~100% | far over |

Halving the send rate (once a second, not twice) roughly halves the lights' column, with
a little more lag in how the lights glide.

**Duration:**

- A single busy room awake 24 hours uses 83% of the daily duration allowance.
- A crowd large enough to need several rooms would run out of time as well as requests.
- Staging's room draws on the same account's allowance, but only while someone's testing.

### The same on Workers Paid ($5/month)

| | Included each month | Beyond that |
|---|---|---|
| Durable Object requests | 1,000,000 | $0.15 per million |
| Durable Object duration | 400,000 GB-s | $12.50 per million GB-s |
| Worker requests | 10,000,000 | $0.30 per million |

- **The shout-out day above:** about 670,000 requests, inside the monthly 1M.
- **A month of 50,000 visitor-hours:** about 5M requests, about $0.60 over the included
  amount.
- **Duration is the line to watch:** one room awake around the clock is 324,000 GB-s a
  month, inside the included amount. Ten rooms busy all month would be about
  $37.50/month. Rooms sleeping when quiet is what keeps this low.
- Paid also lifts the Worker's 10 ms CPU cap, which already squeezes the store's
  board-checking (`board-days.json` exists because of it).
- Cloudflare lets you set spend limits on Paid.

**My recommendation:** if the lights ever go live and a big announcement is coming, move
to Paid first. For the head count alone, Free is plenty.

## Scaling past one room

*Built 2026-12-02: rooms of 50 and a lobby, as "Gaps" below describes. What follows is the
reasoning from when the prototype had one room for everyone, capped at 200.*

The prototype has **one room for everyone**, capped at 200. Past that:

- **Split into instances**, like an MMO's servers: rooms of about 50 to 100, each
  visitor seeing only the people in their own room. That's also better to look at: 500
  lights in a 10 m store would be soup.
- **Keep the head count store-wide.** Each room reports its number to one counter object
  every 15 to 30 s (a few requests a minute in total), and the counter pushes the total
  to everyone.
- **Send each person their nearest 32**, rather than the first 32. That's a little more
  work for the room each tick, but it stays well inside its time budget.
- **A soft ceiling of 1,000 messages a second** per object means a room of 200 walkers
  (400 a second) is fine. Rooms of 500 wouldn't be.

## Other ways it could be done

| Option | Free tier | Why not (or why) |
|---|---|---|
| **Durable Objects (this)** | above | **Already in the stack**, messages out are free, and it hibernates. The pick. |
| PartyKit / `partyserver` | the same: it's a library on Durable Objects | nicer API, same bill; not needed at this size |
| [Ably](https://ably.com/docs/pricing/free) | 200 connections, 6M messages/month | counts every message *delivered*: at 2 snapshots a second, a visitor receives 7,200 an hour, so the month's 6M lasts about 830 visitor-hours. Another account and key |
| [Supabase Realtime](https://supabase.com/docs/guides/realtime/pricing) | 200 connections, 2M messages/month | the same problem, smaller; another service |
| Polling the Worker + D1 | D1: 100k row writes/day | every position is a write: gone in minutes. No |
| Peer-to-peer (WebRTC) | — | still needs a server to introduce people, plus relays; complicated for floating dots |

## Things to decide or watch

- **CLAUDE.md's guardrail:** "the only server code is the Worker's `/api/*` (accounts)…
  anything else that needs a server is a separate discussion". A Durable Object is part
  of the same Worker, but it is a new kind of server work: this is that discussion.
- **Abuse:** a script could open sockets and send junk to burn the free allowance. The
  room closes floods, and a socket costs a request to reopen. A Cloudflare rate-limiting
  rule on `/api/presence` per IP would be the next step if it happens.
- **Privacy:** the lights are anonymous. An id lasts only as long as one connection, and
  nothing is stored, IP addresses included. Showing Twitch names should be the member's
  choice.
- **Moderation:** lights can't say anything, so there's nothing to moderate. Chat or
  custom names change that.
- **Not checked yet:**
  - The browser smoke tests. The lights stay off without an API, so they shouldn't
    change anything, but I didn't run them: another session's dev server held the port.
  - Real Cloudflare billing. Everything above was measured locally, and the sums use the
    published rates. Deploying a throwaway Worker to measure actual billed requests and
    duration would settle it; that needs your OK, because it goes on your account.

## How to show them (mock-ups, 2026-12-02)

Other customers are drawn as PS1-era people. Open the store with `?people` to see them
(`src/people.js`, `src/security-cam.js`, `src/lot-cars.js`). The crowd is made up
(`fakeCrowd()`); it isn't the presence room yet. `&rules=0` turns the crowd rules off, for
comparison.

**Decisions so far:**
- No prize-figurine members.
- Only the store is tracked: people fade out at the door.
- At most about 50 people shown.
- Two staff cars stay in the lot.
- People can crouch, and sit on the couches.
- A cashier NPC in a moose hat.

**The shoppers.**
- **Built:** blocky but jointed. Thighs, shins, upper arms, forearms and the head each turn
  on their own pivot. Ten instanced meshes, so ten draw calls for the whole crowd, with
  shading baked in, so they look the same in HD and PS1 Mode.
- **Poses:**
  - **Walking:** arms swing against the legs, knees lift.
  - **Standing:** breathing, a shift of weight, looking round the shelves.
  - **Holding a tape:** elbows bent, the box out in both hands, at true size.
  - **Crouching at a capsule machine:** like the player does.
  - **Sitting on a couch:** hands on their knees.
- **Faces and looks:** eyes, brows, a nose, a mouth and ears; three haircuts; a shirt,
  trouser, skin and hair colour per person.
- **Phasing:** within a foot of you they've dissolved completely. The fade starts at 0.6 m
  and is a 4×4 dither; arrivals and departures fade the same way.
- **Gaps:** the tape someone's holding is missing from your shelf too.

**The crowd rules** (who's shown; the presence room would apply them in the real thing):
- **At most 50 people.**
- **The doorway:** nobody standing about inside the door. Walking through is fine.
- **The prize corner:** one player per machine. Anyone else waiting there isn't shown.
- **The lounge:** one person per seat.
- **The till:** two queuing at most.
- **Nobody vanishes while you watch:** whoever's shown stays shown, and a freed slot goes to
  someone in a quieter part of the store, out of your view.
- **Your spot always wins.** If you take a machine or a seat someone's shown at, they've
  phased out for you, because they're within a foot.

**The cashier.** A clerk behind the till, in a teal uniform and a moose hat: a brown knit
hat with two big moose ears and stubby felt antlers.
- **What they do:** tap at the register now and then, and turn their head to follow you
  while you're near the counter.
- **Talking to them:** aiming at them from across the counter does what the till does (show
  your card, rent, and so on). They're never counted as a customer.

**The security monitor.** On the counter's back end; the tree moved to its front end.
- **The set:** a steel CCTV monitor on a low switcher, with small dark buttons 1–4 and a red
  QUAD, labelled on a brass strip.
- **The cameras:** four in-store cameras (sales floor, lounge, Streams, Extras), each really
  rendering its room.
- **The picture:** black-and-white security footage with a fish-eye lens, grain, scanlines
  and a hum bar, and `CUSTOMERS 0040` in four digits.

## Cars in the lot

**How many fit:**
- **The front lot:** 46 stalls. One is yours, and about 5 by the door are kept clear for
  the view out, so ~40.
- **The row behind the gas station:** 13 stalls.
- **The drive-in:** 58 spots. Its decorative cars stay.

**The plan** (built in the mock-up as `LotCars`):
- **The decorative cars in the lot go.** Two staff cars remain, at the far end of the front
  lot, where staff park.
- **Each customer in the store gets a car in a random stall, but the same stall on every
  screen.** Their id seeds a shuffle of the stalls, and they take the first free one. If
  two arrive at once, the room's arrival order settles it the same way everywhere.
- **Your stall is never in the list,** so your car is always where you left it and you never
  walk further.
- **When the lot's full, a newcomer simply has no car.**
- **When someone leaves, their own car dissolves out,** and the stall's free again. It costs
  next to nothing: the room sends the list of who's in the store whenever someone arrives or
  leaves, 2 bytes a person, and messages out of the room are free.
- **It's one more draw call.**
- **Not done yet:** the cars' colliders. Each stall's would come and go with its car, and the
  hidden decorative cars' colliders need removing.

**The lounge's seats** (built in the mock-up; the rule is `src/seats.js`, unit-tested):
- **A taken seat is reserved.** The first person to sit in it keeps it; nobody else is shown
  there, and the "Sit" prompt isn't offered on it.
- **There's always one left for you.** On your screen at most (seats − 1) others are seated,
  so the last free seat is yours. With six seats and five taken, the empty one is your spot.
- **The overflow waits.** Anyone who sat down when it was full on your screen waits unseen.
  When someone gets up, a waiting person takes a free seat on your screen. It's the one
  they took if it's free, or else the next in their own seeded shuffle of the seats, so it's
  the same on every screen. One seat is still kept for you.
  - Example: front centre gets up. The person who'd sat in front right while it was full now
    shows there, and front centre is your spot.
- **Sitting on the cushions:** sitters' hips rest on the seat cushion just in front of the
  back cushions, with their thighs clear of its front edge. The couch seat is 8 cm lower
  than it was, so their feet rest on the floor (within 2 cm). Your seated view hasn't
  moved: the camera's height is `DIM.SEATED_EYE`, not the cushion's.
- **What sitters get up to** (`People.sitting()`): a mood every 14 s, picked from their id
  and the clock, so every screen shows the same. They ease from one mood to the next.
  - **Watching:** they look at the screen, and some jiggle a knee.
  - **Laughing:** the head goes back and the shoulders shake.
  - **Looking round:** they look about the room.
  - **Glancing:** if you're within 5 m, they look over at you and give a small nod.
  - **Dozing:** the chin drops, the head lolls to one side, the body slumps, the eyes close
    and the mouth falls open.
  - **Shifting:** every half minute or so they shift their weight from one hip to the other,
    with a little settle.
  - **Blinking:** everyone blinks every few seconds, shoppers and the cashier too. A shut eye
    is the dozing face, one more instanced mesh (one draw call).
  - **Cost:** it's arithmetic on the joints they already have. There are at most 5 sitters,
    and there's no new geometry beyond the face.
- **The throw pillows:** each corner one is its own instance (one draw call for all four),
  put away while anyone, you included, is in its seat.

**The prize corner** (`src/machines.js`, unit-tested). There are 4 capsule machines and 1
Moose Droppings. Every player shown is someone really playing: there's no filler. Each
player has their own copy of the game, so which machine we show them at is our choice.
- **One is always free for you,** and there's elbow room: nobody is shown at the machine
  next to someone else's. So at most 2 of the 4 capsule machines show a player, with a free
  machine between them.
- **The row and the shoppers are both a little less tight:** the machines are spread as far
  as the row allows (56 cm apart, was 50). The shoppers are slimmer at the shoulders (57 cm
  across, was 66; wider than the machines are apart before).
- **Gaps between turns:** when a turn ends, nobody new is shown for 15 to 45 s. If that
  leaves fewer than 2 shown, the next comes within 3 to 8 s instead, so the corner never
  looks deserted while people are playing.
- **Who's shown next:** the player who most recently started a turn, so someone you see
  crouch down really has just walked up. They go to the machine they chose if it's free, or
  else to one from their own seeded shuffle.
- **Heading for a busy machine** (within 2.5 m, facing it): its player stands up, steps over
  to the nearest free one with nobody beside it, and crouches down again, still playing.
- **Moose Droppings** is the only one of its kind, so there's nowhere to shuffle to: its player
  dissolves while you play and comes back after a pause.
- **When a turn ends,** the player stands up, steps back and dissolves.
- **The simulation:** `?people&corner=300` puts 300 players on the capsule machines. Turns
  last 1, 3, 5 or 10 minutes, with breaks of 10–90 s, and everyone is mid-turn when you
  arrive. Over 10 minutes:
  - With elbow room, 2 machines are busy most of the time, with a free one between them.
  - After a turn ends there's 1 for a while.
  - The corner was empty once, for 7 s, when both happened to finish together.
  - Walking up to a busy machine moved its player over to a free one.
  - The counter read 334.

**The till.** The register and cashier have moved towards the middle of the counter. The
cashier's moose hat now has big felt paddle antlers with tines, as well as the ears.

## The live feed (built, 2026-12-02)

`?people` now draws the real people in the store wherever there's a presence room:
brutalbuster.com and staging, or `?presence` locally. Without a room, or with `?fake`, it
draws the made-up crowd as before.

- **What each browser sends** (`presence-wire.js`, 13 bytes, only when it changes):
  - where you are, and which way you face (sent once you've turned about 30°);
  - what you're doing: browsing; holding which tape; at which prize machine; on which seat;
    at the till; or outside / in your car (counted, never drawn);
  - your **look**: a number your browser picks once and keeps (`bb.look`, a device setting
    like the graphics). It sets your colours on everyone's screen, and it makes a
    reconnect the same person.
- **What the room sends:** a snapshot of everyone, 16 bytes a person, up to 120 people
  (`MAX_SNAP`). It adds how long each has been doing what they're doing, which is what the
  prize corner and the couches go by.
- **The store** (`People.follow()` / `sync()`):
  - Movement is eased between snapshots; someone moving is drawn walking.
  - A tape someone's holding leaves its gap on the shelf. A tape you've got yourself stays
    a gap even if someone else puts the same one back (`reserved`).
  - Someone gone from the room stays where they were for 10 s (`GRACE`: a dropped
    connection is back by then), then dissolves. Their gap fills back in.
  - People keep their place in the list, so whoever's shown stays shown.
  - Lot cars: everyone in the room gets one, inside or out, and theirs goes when they leave.
  - The monitor's CUSTOMERS counter is the room's count.
- **Tested locally:**
  - The real Worker room ran under `wrangler dev`, with 35 simulated visitors
    (`scripts/presence-bots.mjs`, which lays out the store it's pointed at from that store's
    catalogues, so they keep to its aisles and pick up its tapes).
  - Two browsers worked out the same lounge seats and machine players.
  - When the 35 visitors were replaced, the old ones stayed put for 10 s, then dissolved,
    and their shelf gaps filled back in.

**Decided (2026-12-02):**
- The free Cloudflare plan.
- No opting out: everyone in the store is shown.
- Guests show up, as well as members.

**On by default where there's a server** (brutalbuster.com and staging, decided
2026-12-02): everyone sees the real people, with the counter's security monitor and their
cars in the lot.
- `?people=0` turns it all off. With it off, nothing connects to the presence room, and the
  Christmas tree stays at the far end of the counter (it only moves for the monitor).
- `?people&fake` shows the made-up crowd; `?people&corner=300` the prize corner's simulation.
- Without a server (GitHub Pages, `npm run dev`) it's off unless `?people` asks for the
  made-up crowd; `?people&presence` uses a local room (`wrangler dev`).

**Gaps:**
- *Fixed:* more than 200 people at once. The store is now rooms of up to 50 (`ROOM`), as many
  as needed, and nobody is turned away:
  - **A lobby** (the same Durable Object class, named `lobby`) sends each newcomer to the
    emptiest room that isn't full (`pickRoom`), opening another only when every room is
    full. It keeps its list in storage, because an idle lobby is put to sleep.
  - **Everyone in a room can be shown** (people.js shows 50), so nobody's hidden for want of
    room, and who's shown only changes when someone comes or goes.
  - **Merging:** a room tells the lobby its head count on every change, and every 30 s while
    anyone's in it (an alarm: a lounge full of people watching sends nothing). The lobby
    answers with the store's total, which is what the counter shows, and whether to move:
    a few stranded in a small room move into a bigger room with space for them all
    (`mergeInto`) as soon as someone leaves it. Moving is the room closing its sockets with
    `MOVE` and the browsers rejoining at once, so the crowd simply appears.
  - **The trade-off:** two people in different rooms don't see each other.
  - **Cost:** two requests a visit (the lobby's answer and the room's), plus a report a room
    a change and every 30 s.
  - **Tested** with `wrangler dev` and simulated visitors:
    - 120 people made rooms of 50, 50 and 20, and everyone's counter read 120.
    - 3 people in a room of their own moved into the crowd about 20 s after 5 left it, and
      then saw 48.
  - `GET /api/presence/rooms` shows the lobby's counts.
- *Fixed:* tapes go over the wire as their video id's hash (`tapeKey()`, wire format with a
  32-bit argument: 13 bytes up), not a shelf slot, so a store a restock apart finds the same
  video, or shows them empty-handed if it hasn't got it.
- *Fixed:* customers' cars are solid. Each stall's footprint is in the store's colliders
  while a car's in it (`LotCars`, tested), and the decorative lot cars' go with them.

## Performance (measured, 2026-12-02)

These were measured in headless Edge with the made-up crowd: about 30 people shown, 8 of
them holding tapes. Each number is the average over 120 frames, counting the whole frame.

| Where | No people | With people |
|---|---|---|
| From the door | 106 draw calls | 120 |
| At the till | 57 | 77 |
| In the lounge | 45 | 56 |

- **CPU:** moving everyone (the crowd rules, the prize corner and the joints) takes 0.1–0.35 ms a
  frame. That's the same with 300 players at the prize corner.
- **Held tapes:** these were the biggest cost: each was its own box with 6 draw calls (60
  extra from the door). Now they're all drawn at once from the shelves' own cover pages,
  front and back: one draw call for the cases, plus one per cover page in use.
- **The security monitor:**
  - It redraws only while its screen is in view and you're within 7 m. It draws one camera
    per redraw, and in four-way split mode the cameras take turns.
  - Each camera draws only its own room; the outside isn't drawn at all. The windows are
    blown out white by day, as cheap cameras showed them.
  - From up in its corner, the sales floor is about 180 draw calls a picture, so it redraws
    5 times a second (time-lapse security recorders were choppy too).
  - That's about 190 draw calls and 2.5–3 ms each time, while you're looking at it.

## If it goes ahead

Matching how the store's been built so far (props → working → rewards):

1. **Head count**, shown in the world (the parking lot or the register). Free-plan safe
   at any traffic the store's likely to see.
2. **Floating lights**, from this prototype:
   - rooms of about 64 with a store-wide count;
   - nearest-32 snapshots;
   - a look pass (glow, maybe a faint trail, how they read in PS1 Mode).
3. **Shared things:** gaps on the shelf, "all copies rented", watching together.
