# Performance pass (November 2026)

A sweep of the store's load time and frame times, on branch `perf/load-and-frame`.
Nothing about how the store looks or plays was meant to change. Rendered frames were
compared with `main`'s, pixel by pixel, at six spots in normal and PS1 Mode: at most
0.25% of pixels differ by more than 2 levels out of 255, and none by more than 40. That
small remainder is black-bar trimming on a few thumbnails (see below).

## Results

Production build, the live catalogs (245 tapes on the sales floor, 745 in Streams), Edge
on the dev PC. A cold load is a fresh browser profile each time. "Enter ready" is when the
splash's Enter button comes up.

| | `main` | this branch |
|---|---|---|
| Enter ready (median of 8 cold loads) | 1.56 s | 1.50 s |
| Sales floor's thumbnails all on their covers | 3.28 s | 1.62 s |
| Time stalled (frames over 25 ms), first 8 s after Enter | 0.88 s | 0.57 s |
| With PS1 Mode left on: the first frame | 1.5 s | 0.02 s |
| With PS1 Mode left on: stalled after Enter is ready | 2.4 s | 1.0 s |
| First sight of the back of the sales floor / hallway / lounge | 183 / 541 / 280 ms | 35 / 6 / 2 ms |
| The frame after your first pick-up | ~65 ms | ~20 ms |
| Enter ready on a throttled phone connection (9 Mbps, 150 ms) | 2.67 s | 2.54 s |

With PS1 Mode left on from the last visit, the Enter button comes up later (about 0.5 s: 2.1 s, not 1.6 s),
because PS1 Mode's shaders are now compiled while the store loads. Before, they were
compiled in the first frame, a 1.5 s freeze after the button came up.

## What changed, and why

**1. Asking the graphics driver a question waits for everything queued for it.**
That was the hidden cost behind most of the load's stalls.
- The debug overlay asked for the graphics card's name at load, even when it was hidden:
  about 0.25 s. It now asks the first time it's opened.
- three.js checks each shader for errors the first time it's used, one question per shader:
  about 0.3 s over the first frame. Production builds skip the check; dev builds keep it.
- The carpet texture's noise was read back off its canvas. It's now made in memory
  (pixel-identical).

**2. Canvas uploads.** Chrome sends a canvas to an sRGB texture, the kind `toTexture()`
makes, through main memory: about 47 ms for a 2048² cover-atlas page, every time it's
repainted. Into a plain RGBA8 texture it's a copy on the graphics card: about 0.5 ms.
`CanvasTarget` (`textures.js`) does the plain copy, then decodes it into an sRGB render
target on the graphics card. The bytes stored are the canvas's own (checked: 0 differ),
and the mipmaps are made the same way, so it looks the same. The cover atlas, the box-set
art and the counter's TV use it. That removed the stalls as thumbnails streamed in, and
the half-second freeze the first time the hallway came into view.

**3. Textures ahead of first sight.** Every other texture went to the graphics card the
first time it was drawn, through the slow path above. `warmTextures()` (`main.js`) now
sends them a few at a time, starting 1.5 s after the store appears.

**4. Shaders ahead of first use.**
- The held tape's shaders compile after the first frame, so the first pick-up doesn't.
- PS1 Mode's are compiled while the store loads, when it's on from the last visit. Its
  low-res pass draws into a render target, which three.js compiles separately.

**5. Thumbnails.**
- The sales floor's thumbnails start downloading with the catalogs, while the store is
  built, and its covers are painted with them on: most once, not twice.
- Streams' covers are painted once, when their thumbnail lands, instead of art first and
  again later. If you head that way before they're in, the rest are painted straight away.
- Thumbnails are decoded off the main thread. The black-bar check reads an off-thread
  copy, on one shared little canvas, which takes it from ~0.6 ms to ~0.1 ms of main thread
  per thumbnail. This copy is resampled slightly differently, so about 2% of thumbnails are
  trimmed one row of the check's 72-row grid differently (about 2.5 px of a 180 px
  thumbnail).

**6. Off the load's critical path.**
- Streams' box-set art is painted after the first frame.
- The lounge's empty YouTube player is made just before the Enter button comes up. It's
  still made before the mouse is captured, as `theater.js` needs.
- `index.html` starts downloading the catalogs, and gets the fonts going, before the
  script has run.
- The 3D model loader (`GLTFLoader`, 42 KB) loads only when a custom figurine needs it.

**7. Small per-frame savings.**
- The aim test works out the tapes within reach once per frame, not once per ray (9×).
- The counter's TV isn't repainted from more than 18 m away, and its scanlines are drawn
  once.
- Sorting titles uses one shared `Intl.Collator`.
- The prize art's swirl writes whole pixels (pixel-identical).

## Tried and dropped
- Software (CPU) canvases for the cover atlas: slower painting and slower uploads.
- The held tape's sides through `CanvasTarget`: no measurable gain, since painting
  dominates.
- Painting covers as thumbnails land, and sending pages up while shaders compile: the
  graphics driver does one thing at a time, so it slowed the compile and the Enter button
  came later.
- Waiting for the thumbnails' painting before the Enter button: the first frame is
  smoother (0.08 s, not 0.6 s), but the button comes ~0.5 s later. The first frame's
  0.6 s now falls while the splash is still up, instead of as stalls while you walk.
- WebP thumbnails: no smaller than YouTube's JPEGs.

## Switching to and from PS1 Mode (later, 2026-11-29)
The first switch into PS1 Mode froze the store for ~1.6 s, and the first switch back to
HD or SD for another ~1.4 s, while shaders compiled. Every switch after that still cost
~80–130 ms, re-sending textures. Measured on this PC (Edge, live catalog), on main and
then on the branch:

| | before | after |
|---|---|---|
| first switch into PS1 | 1.6–1.9 s | 28–31 ms |
| first switch back to HD | 1.3–1.6 s | 6 ms |
| any later switch | 80–130 ms | 5–9 ms |

- Every material has PS1 Mode's shader from the start (`ps1.js` hooks the built-in
  material classes), with its effects switched off through its uniforms. The fog stays
  on, out of reach, outside PS1 Mode, since adding or removing fog changes every shader.
- The low-res pass's own versions of the shaders (three builds others for a render
  target) and the shrunk textures are made in the background 10 s after the load
  (`ps1.warmUp()`), one object or texture at a time, about 4 ms per step: no long tasks
  (all at once, the shaders alone held the page up for ~130 ms).
- A texture's shrunk copy is kept beside it, and switching swaps which one a material
  uses, so neither is sent to the graphics card again.
- HD and PS1 render as before: frames compared at six spots differ from main's by no more
  than run-to-run noise (a few hundred pixels at most, by 1 or 2 levels out of 255).

## Not done (ideas for later)
- **Graphics memory is about 385 MB of textures**, most of it the 12 cover pages and 2
  box-art pages (21 MB each). Halving the cover resolution would halve it, but covers
  would look softer up close. The last, part-full pages could be made shorter (~14 MB).
- **Dynamic resolution**: lowering the pixel ratio on a device that can't keep up. It's
  worth considering for low-end laptops and phones, but it's a visible change, so it's
  your call.
- **The 0.6 s first frame** (the sales floor's thumbnails going to the graphics card)
  could be spread over a few frames, at the cost of some covers showing a moment late.
