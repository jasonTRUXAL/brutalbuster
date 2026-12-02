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
  - **Limits:** 200 people per room, and 4 messages a second per socket. A socket that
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

The floating light read like a ghost, so these mock-ups draw other customers as people
instead. Open the store with `?people` for them (`src/people.js`, `src/security-cam.js`). The
crowd is made up (`fakeCrowd()`), not from the presence room yet.

- **Low-poly shoppers.** Blocky PS1-era figures: a shirt colour and a skin tone per
  person, legs that swing when walking. They're three instanced meshes (shirts, heads,
  legs), so three draw calls whatever the crowd. Their shading is baked in, so they look the
  same in HD and PS1 Mode. `?people=shoppers&crowd=40` shows a busy store with shoppers
  only.
- **Members as a prize figurine.** A member appears life-size (1.5 m) as one of the
  prize figurines. In the mock-up these are the built-in filler mascots, so a burger and a
  game controller walk the aisles; the real ones would be the uploaded figurines. A real
  version would let members pick which of their own figurines to be.
- **Holding a tape.** Someone browsing holds a VHS box with the tape's real cover, out to
  the side and turned towards the aisle, so passers-by can read it. At true size it's small
  from more than a couple of metres away.
- **The gap on the shelf.** The tape they're holding is missing from your shelf too
  (`tapes.hide()`). Turn off either with `&hold=0` or `&gaps=0`.
- **The security monitor.** A beige CRT on the counter by the register. It cycles five
  grainy top-down cameras (sales floor, lounge, Streams, Extras, the lot), with every
  customer as a blip and a tick for the way they face, a blinking REC, the time and
  "CUSTOMERS 025". It's one 320×240 canvas, repainted 8 times a second only when you're
  within 9 m.

Found while making them:

- **You can walk through other customers.** Bumping into each other would need positions
  much more often than twice a second. A shopper within about a metre of you should fade
  out.
- **Some figurines are odd at life size,** like the controller. A member's figurine may
  need a rule (say, at most 1.6 m tall and at least 0.5 m wide), or a choice of small
  (knee-high, walking beside where they'd be) or life-size.
- **The monitor's sales-floor camera is narrow** for the sample store, which is taller
  than it is wide. Two cameras, front and back halves, would fill the screen better.

## Cars in the lot

**How many fit now** (counted from `outside.js` and `drivein.js`):

| Where | Stalls | Parked there now (decoration) |
|---|---|---|
| Front lot, two rows | 46: one is yours, and about 5 by the door are kept clear for the view out, so ~40 | about 1 in 3 at random (~15) |
| The row behind the gas station | 13 | ~45% (~6) |
| The drive-in, 4 rows | 59: one is your drive-in car, so 58 | ~30% (~17) |
| The gas station's pump | 1 | 1 |
| **Total for other customers** | **~110** | |

**Your car stays where it is.** Your car's stall is the same stall for everyone, but each
player only ever sees their *own* car in it. So the reserved stall is never given to
anybody else: in your store your car's there, in theirs theirs is. Nobody's car competes
for it, and nobody else's car piles up in front of the door.

**Everyone else's cars fill the other stalls in a fixed order:**
1. The front lot, nearest the door first (skipping the stalls kept clear for the view).
2. The back row behind the gas station.
3. The street, along the far curb.
4. When that's full, a **LOT FULL** sign on the driveway. The count on the monitor keeps
   going.

Each customer keeps their stall while they're in the store, so cars don't shuffle about,
and it empties when they leave. Customers who are at the drive-in park at the drive-in
instead, in its own order, with its own reserved spot for your drive-in car.

**It costs no extra messages.** The room already hands out a number per person (the order
they joined), and every browser maps that number to the same stall. With only the head
count, a browser can still fill the first N stalls. Nobody can tell whose car is whose,
and when someone leaves, the last car in the order goes instead.

**To decide:**
- **Do the decorative cars go?** Swapping them for real ones makes an empty lot honest:
  at 3 AM, just your car. Keeping two or three "staff cars" by the side stops the store
  ever looking closed.
- **Parked cars are solid** (they have colliders). The live ones need colliders that come
  and go with them; one per stall, switched on and off, keeps it simple.
- **Members' decorated cars.** Showing a member's dash and seat prizes (`bb.car`) on their
  car would be a nice later stage. It's a few more bytes once, when they arrive.

## If it goes ahead

Matching how the store's been built so far (props → working → rewards):

1. **Head count**, shown in the world (the parking lot or the register). Free-plan safe
   at any traffic the store's likely to see.
2. **Floating lights**, from this prototype:
   - rooms of about 64 with a store-wide count;
   - nearest-32 snapshots;
   - a look pass (glow, maybe a faint trail, how they read in PS1 Mode).
3. **Shared things:** gaps on the shelf, "all copies rented", watching together.
