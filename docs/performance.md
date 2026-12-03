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

## HD vs SD (2026-12-02)
Phones now start in SD, until a setting's picked with the button (which is remembered, as
before). A phone, for this, is a touchscreen whose main pointer is a finger and whose
screen's short side is under 600 CSS px, where Android draws the line between phones and
tablets. Phones are ~360–440 (a Pixel 7 is 412, an iPhone Pro Max 430) and the smallest
iPad is 744, so every tablet and every touchscreen laptop keeps HD. Checked on emulated
devices: a Pixel 7 (either way up), an iPhone 15 Pro Max and a Galaxy S9+ start in SD; an
iPad Mini (either way up), a Galaxy Tab S4, a touchscreen laptop and a desktop start in HD.

**What SD cuts: pixels, and only pixels.** The setting is the canvas's pixel ratio: how
many pixels the store draws for each point of the page. A phone's screen has ~3 pixels per
point (2.6–3.5). HD draws 1.5 of them, SD 1, and the phone stretches the picture to fill
its screen. On a phone held sideways (915 × 412 points):

| | HD (1.5×) | SD (1×) |
|---|---|---|
| Picture drawn | 1372 × 618 = 848,000 px | 915 × 412 = 377,000 px (44% of HD) |
| Screen pixels each drawn pixel fills (at 3×) | 2 × 2 | 3 × 3 |
| Graphics memory for the picture (4× antialiasing, depth, the finished frame: ~40 bytes a pixel, estimated) | ~34 MB | ~15 MB |
| Draw calls (door / aisle / lounge / Streams) | 113 / 91 / 63 / 77 | the same |
| Triangles, textures (~392 MB), the CPU's work (~2 ms a frame) | | the same |

Every pixel costs the graphics chip its shading (lighting, textures, fog) and its
antialiasing, so that part of a frame shrinks with the pixel count, to 44%. What doesn't
shrink is everything counted per object or per triangle: the draw calls, the geometry,
the CPU's work (the store's code, culling, aiming), and the textures, which are the same
in both and the biggest use of graphics memory. SD doesn't change the scene, the covers'
resolution or what's in view, only how finely the picture is sampled.

**Measured.** Each frame stepped with `__bb.advance()`, then a one-pixel read to wait for
the graphics chip; the median of 60 frames (8 in software), over 2–3 fresh loads each; the
live catalogs; Edge in Playwright, 915 × 412 points at 3×.

| Whole frame | door | aisle | lounge | Streams |
|---|---|---|---|---|
| RTX 5070 Ti, HD | 2.3 ms | 1.9 ms | 2.0 ms | 1.8 ms |
| RTX 5070 Ti, SD | 2.3 ms | 1.9 ms | 1.9 ms | 1.9 ms |
| Software rendering (SwiftShader), HD | 280 ms | 362 ms | 287 ms | 383 ms |
| Software rendering (SwiftShader), SD | 173 ms | 201 ms | 165 ms | 214 ms |

- A desktop graphics card doesn't notice: at a phone's size it isn't limited by pixels,
  so both take ~2 ms (the debug overlay's GPU timer agreed: 2.3–3.1 ms either way).
- Software rendering, where every pixel costs, is the nearest this PC gets to a phone's
  graphics chip, which is limited mostly by how many pixels it can fill. SD's frames are
  38–45% shorter (HD takes 1.6–1.8× as long: not the full 2.25×, because the per-object
  and per-triangle work is the same in both).
- On a phone, that's headroom: a steadier 60 frames a second where HD would drop frames
  in the busiest views (the sales floor from the door, Streams), and less heat and
  battery for the same frame rate. How much a given phone gains depends on whether it's
  limited by pixels: a recent flagship may hold 60 in both.

**What SD gives up: sharpness.** Each drawn pixel covers 3 × 3 of the screen's instead of
2 × 2, so edges are softer and small type on the covers is a little blurrier: the held
tape's title and its fine print, the shelf signs from across the store. Colours, lighting
and everything else look the same. The page's own text (the held tape's details, the
buttons, the hint bar) is drawn by the browser at the screen's full sharpness in every
setting.

**Checking it on a real phone.** Open `brutalbuster.com/?debug&graphics=hd`, go in, stand
somewhere busy (just inside the front door, looking down the store) and screenshot the
overlay once its numbers settle (a few seconds). Then the same with `?debug&graphics=sd`
from the same spot. Compare the FPS, frame and GPU lines (if the GPU line says "not
measurable in this browser", the frame time, and whether it holds 60, tells the story).
`?graphics=` sets it for that visit only; the remembered choice is left alone.

## Software rendering (2026-12-03)
A tester with the same graphics card as the dev PC ran at 18 FPS: the debug overlay's
**Graphics** line said `Microsoft Basic Render Driver`, so the browser wasn't using the
card at all (hardware acceleration was off; a driver crash under another GPU-heavy program
does the same until the browser's restarted). The processor did the graphics card's job.
Measured on the dev PC with Edge forced onto that driver (`--use-angle=d3d11-warp`),
1704×1270, the live catalogs:

| | frame |
|---|---|
| The door, full resolution | 111 ms |
| The door, half resolution | 36 ms |
| The door, a third | 25 ms |
| Moose Droppings from 1.6 m | 158 ms |
| …with the whole prize corner hidden | 147 ms |

Nearly all of it is pixels, so the figurines aren't the problem (the live ones are 300 to
1,400 triangles each). `checkSoftware()` in `main.js` watches the first 3 s in the store; if
they run under 30 frames a second, it asks for the renderer's name (only then: asking waits
for the graphics driver), and if it's a software one, every setting is drawn at 0.5 and a
notice says hardware acceleration is off. With it, the dev PC went from 11.5 to 39.5 FPS on
that driver; the tester's PC is about 3x faster at it. CI's smoke tests run on `?manual`,
so they never trip it. Lounge and drive-in watching are counted by the clock now, not the
simulation's step (held to 1/20 s), which on a machine drawing 15 frames a second paid for
3/4 of the time watched.

## Not done (ideas for later)
- **Graphics memory is about 385 MB of textures**, most of it the 12 cover pages and 2
  box-art pages (21 MB each). Halving the cover resolution would halve it, but covers
  would look softer up close. The last, part-full pages could be made shorter (~14 MB).
- **Dynamic resolution**: lowering the pixel ratio on a device that can't keep up. It's
  worth considering for low-end laptops and phones, but it's a visible change, so it's
  your call.
- **The 0.6 s first frame** (the sales floor's thumbnails going to the graphics card)
  could be spread over a few frames, at the cost of some covers showing a moment late.
