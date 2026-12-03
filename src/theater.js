// The lounge, working: the VCR under the screen takes the tape you're carrying and plays
// it on the big screen, and you can sit on the couches.
//
// A YouTube video can't be drawn into the 3D scene (browser security rules), so the real
// player sits in the page *behind* the canvas, lined up with the screen by three.js's
// CSS3DRenderer. While it plays, ProjectorScreen ('video' mode, lounge.js) leaves the
// canvas see-through over the screen, so the player shows through there and anything in
// front of the screen (a wall, a couch, the tape you're carrying) still hides it.
//
// There's one player, set up empty ahead of time (prepare()): putting a tape in only
// sends it a message to load that video, paused, while the screen runs the VCR's intro
// (black, static while it auto-tracks, the tape's details); the video starts at the end
// of that. Loading, starting, the remote's rewind / pause / subtitles, the volume (fading
// as you walk away) and "the tape has ended" all go through YouTube's embed messages (the
// same ones its own iframe API sends).
//
// Nobody rewinds: take a tape out part way through and it remembers where (bookmarks.js),
// and next time it picks up from there (the intro says RESUMING AT …); the remote's ⏮
// takes it back to the start.
//
// The drive-in (drivein.js) borrows the same player: a screen is a "venue" (addVenue()),
// and putting a film on at one takes the player there, stopping whatever was on at the
// other.
import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import { DIM } from './config.js';
import { roomAt } from './layout.js';
import { easeInOut } from './util.js';
import { HeadLook } from './head-look.js';

const YT = 'https://www.youtube-nocookie.com';
const PX = 1280; // the player's width in CSS pixels (720p), scaled down to the screen
const SIT_TIME = 0.75;
const START_WAIT = 3; // after the intro, how long to wait for the picture before showing the player anyway
const THROUGH = { lounge: 1, outside: 0.1 }; // the lounge's tape, heard from each room (others: 0.5)
const MARK_EVERY = 60; // s: while a tape plays, where it's got to is saved this often (in case the page dies)
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const _look = new THREE.Matrix4();
const _hit = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Theater {
  /**
   * `parts` is what buildLounge() returned (the screen and the VCR's display);
   * `bookmarks` (bookmarks.js) remembers where each tape was stopped.
   */
  constructor({ plan, parts, canvas, bookmarks = null }) {
    this.plan = plan;
    this.bookmarks = bookmarks;
    this.L = plan.lounge;

    this.css = new CSS3DRenderer();
    this.css.domElement.id = 'theater';
    this.css.domElement.style.visibility = 'hidden';
    this.css.setSize(window.innerWidth, window.innerHeight);
    canvas.before(this.css.domElement); // underneath the canvas
    this.cssScene = new THREE.Scene();
    this.holder = document.createElement('div');
    this.holder.className = 'theater-screen';
    this.object = new CSS3DObject(this.holder);
    this.cssScene.add(this.object);
    // the screens it can play on: the lounge's, and (added later) the drive-in's
    this.venues = new Map();
    const s = this.L.screen;
    this.addVenue('lounge', {
      screen: { x: s.x - 0.025, y: s.y, z: s.z, w: s.w, h: s.h, rotY: Math.PI / 2 },
      projection: parts.projection,
      display: parts.vcr,
      room: 'lounge',
      idle: 'logo',
      // full volume in the lounge, fading with distance, fainter through the doorway, and
      // only just heard outside, through the outside wall (half, there, was the film
      // filling the lot round the store's corner)
      level: (p) => THREE.MathUtils.clamp(1 - (Math.hypot(p.x - s.x, p.z - s.z) - 3.5) / 12, 0, 1) * (THROUGH[roomAt(this.plan, p)] ?? 0.5),
    });
    this._useVenue('lounge');

    this.couches = this.L.sofas.map((so) => new THREE.Box3(new THREE.Vector3(so.x - so.depth / 2, 0, so.z - so.len / 2), new THREE.Vector3(so.x + so.depth / 2, 0.95, so.z + so.len / 2)));
    this.seat = null;
    this.head = new HeadLook(); // looking round from the couch
    this.tween = null; // { from, to, t, onDone, leaving }
    this.standing = null;

    this.video = null; // the tape that's in
    this.iframe = null;
    this.attached = false;
    this.stage = null; // 'intro' | 'starting' (asked it to play) | 'playing'
    this.cued = false; // has the player been told to load this tape?
    this.fallback = false; // it never answered, so the tape was loaded into it directly
    this.waited = 0;
    this.playing = false; // has the player said it's playing?
    this.paused = false;
    this.time = 0; // where the tape is, in seconds (as the player last said)
    this.duration = 0; // how long it is (as the player said; 0 until it does)
    this.from = 0; // where it started this time (a remembered spot, or 0)
    this.markIn = MARK_EVERY;
    this.captions = load('bb.cc') === '1'; // subtitles: off unless you've turned them on
    this.shown = false;
    this.volume = -1;
    this.heard = false; // has the player answered yet?
    this.listenIn = 0;
    this.asks = 0;
    this.onEnded = null;
    this.onPicture = null; // the video's just come up on the screen
    window.addEventListener('message', (e) => this._message(e));
    // leaving the page (or switching away): where the tape's got to, saved straight away
    const leaving = () => {
      this._mark();
      this.bookmarks?.flush();
    };
    window.addEventListener('pagehide', leaving);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && leaving());
  }

  // ------------------------------------------------------------ the VCR

  /** True when `p` is close in front of the VCR (it faces into the room). */
  nearVcr(p) {
    const v = this.L.vcr;
    const dx = p.x - v.x;
    const dz = p.z - v.z;
    return dx * v.n.x + dz * v.n.z > 0 && Math.hypot(dx, dz) < DIM.VCR_NEAR;
  }

  /**
   * Set up the player, empty, ahead of time: on a computer main.js calls this while the
   * store's still loading, so putting a tape in later only sends the player a message,
   * and nothing is added to the page while you're walking round with the mouse captured.
   * (Touchscreens wait for the first tape.)
   */
  prepare() {
    if (this.iframe) return;
    const f = document.createElement('iframe');
    f.src = this._src(null, false);
    f.title = 'The lounge screen';
    f.allow = 'autoplay; encrypted-media';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    // Nothing in it is clicked or typed into (the canvas is on top), and it mustn't take
    // the focus, which also makes the browser let go of the mouse.
    f.inert = true;
    f.tabIndex = -1;
    f.addEventListener('load', () => {
      this.heard = false; // (a new page in it: say hello again)
      this.listenIn = 0;
      this.asks = 0;
    });
    this.holder.appendChild(f);
    this.iframe = f;
    this.listenIn = Infinity; // (once it has loaded)
  }

  /**
   * A screen to play on: `screen` { x, y, z, w, h, rotY } (where the player goes),
   * `projection` (the screen mesh's modes: see ProjectorScreen), `display` (the VCR's,
   * or a stand-in), `room` (it's only shown while that room's in view), `idle` (the
   * projection's mode with nothing on), `level(p)` (how loud it is at p, 0–1).
   */
  addVenue(id, venue) {
    this.venues.set(id, { id, display: { setState() {}, counter: 0 }, ...venue });
  }

  _useVenue(id) {
    const v = this.venues.get(id);
    if (!v || v === this.venue) return;
    this.eject();
    this.venue = v;
    const s = v.screen;
    this.holder.style.width = `${PX}px`;
    this.holder.style.height = `${Math.round((PX * s.h) / s.w)}px`;
    this.object.position.set(s.x, s.y, s.z);
    this.object.rotation.set(0, s.rotY, 0);
    this.object.scale.setScalar(s.w / PX);
  }

  get projection() {
    return this.venue.projection;
  }

  get display() {
    return this.venue.display;
  }

  /**
   * Put a tape in: the VCR's intro on the screen while the player loads it, paused,
   * behind. `venue` is where ('lounge', or the drive-in's 'drivein').
   */
  insert(video, venue = 'lounge') {
    this._useVenue(venue);
    this.eject();
    this.prepare();
    this.video = video;
    this.from = this.time = this.bookmarks?.resumeAt(video.youtubeId) || 0; // (where it was stopped last time)
    this.duration = 0;
    this.markIn = MARK_EVERY;
    this.cued = false;
    if (this.heard) this._cue();
    this.stage = 'intro';
    this.playing = false;
    this.paused = false;
    this.projection.startIntro(tapeDetails(video, this.from));
    this.display.setState('load');
  }

  _src(video, autoplay, start = 0) {
    const q = new URLSearchParams({ autoplay: autoplay ? 1 : 0, controls: 0, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, disablekb: 1, enablejsapi: 1, origin: location.origin });
    if (start > 0) q.set('start', Math.floor(start));
    return `${YT}/embed/${video ? encodeURIComponent(video.youtubeId) : ''}?${q}`;
  }

  _command(func, ...args) {
    this._post({ event: 'command', func, args });
  }

  _cue() {
    this._command('cueVideoById', { videoId: this.video.youtubeId, startSeconds: Math.floor(this.from) });
    this.cued = true;
  }

  /** The intro's over: start the video. (If the player never answered, load the tape into it, playing.) */
  _start() {
    this.stage = 'starting';
    this.waited = 0;
    this.projection.setMode('wait');
    if (this.heard && this.cued) this._command('playVideo');
    else {
      this.fallback = true;
      this.iframe.src = this._src(this.video, true, this.from);
    }
  }

  /**
   * Stop the tape: the screen goes back to the bouncing logo. Where it got to is
   * remembered for next time, unless it played to the end (`finished`).
   */
  eject(finished = false) {
    if (!this.video) return;
    if (finished) this.bookmarks?.finished(this.video.youtubeId);
    else this._mark();
    if (this.fallback) this.iframe.src = this._src(null, false); // back to the empty player
    else this._command('stopVideo');
    this.video = null;
    this.stage = null;
    this.fallback = false;
    this.paused = false;
    this.projection.setMode(this.venue.idle);
    this.display.setState('idle');
  }

  /**
   * Remember where the tape's got to. Only once its picture's up and the player's been
   * telling us the time: taken out during the intro, or from a player that never answered
   * (so the time's unknown), the spot it went in at stands.
   */
  _mark() {
    if (this.video && this.stage === 'playing' && this.heard && !this.fallback) this.bookmarks?.stop(this.video.youtubeId, this.time, this.duration);
  }

  // ------------------------------------------------------------ the remote

  /** True once the tape's picture is up and the player takes orders. */
  get controllable() {
    return this.stage === 'playing' && this.heard && !this.fallback;
  }

  /** Back five seconds (what YouTube's ← key does). */
  rewind(seconds = 5) {
    if (!this.controllable) return;
    this.time = Math.max(0, this.time - seconds);
    this._command('seekTo', this.time, true);
    this.display.counter = this.time;
  }

  /** Back to the start of the tape (a resumed one, say). */
  startOver() {
    if (!this.controllable) return;
    this.time = 0;
    this._command('seekTo', 0, true);
    this.display.counter = 0;
  }

  togglePause() {
    if (!this.controllable) return;
    this.paused = !this.paused;
    this._command(this.paused ? 'pauseVideo' : 'playVideo');
    this.display.setState(this.paused ? 'pause' : 'play');
  }

  /** Subtitles on or off (remembered on this browser). */
  toggleCaptions() {
    this.captions = !this.captions;
    save('bb.cc', this.captions ? '1' : '0');
    if (this.controllable) this._applyCaptions();
  }

  _applyCaptions() {
    this._command(this.captions ? 'loadModule' : 'unloadModule', 'captions');
  }

  _post(msg) {
    this.iframe?.contentWindow?.postMessage(JSON.stringify({ id: 1, channel: 'widget', ...msg }), YT);
  }

  _message(e) {
    if (!this.iframe || e.source !== this.iframe.contentWindow) return;
    let data;
    try {
      data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    } catch {
      return;
    }
    if (!this.heard) {
      this.volume = -1; // it's listening now: send the volume again
      this.heard = true;
      if (this.video && !this.cued && !this.fallback) this._cue(); // a tape went in before it was ready
    }
    const info = data?.event === 'infoDelivery' ? data.info : null;
    if (typeof info?.currentTime === 'number' && this.stage === 'playing') this.display.counter = this.time = info.currentTime;
    if (typeof info?.duration === 'number' && info.duration > 0) this.duration = info.duration;
    const state = data?.event === 'onStateChange' ? data.info : info?.playerState;
    if (state === 1) this.playing = true;
    if ((state === 1 || state === 2) && this.stage === 'playing' && !this.fallback) {
      this.paused = state === 2; // (it can pause itself, buffering at the end, say)
      this.display.setState(this.paused ? 'pause' : 'play');
    }
    if (state === 0 && this.stage === 'playing') {
      // the end of the tape
      const video = this.video;
      this.eject(true);
      this.onEnded?.(video);
    }
  }

  // ------------------------------------------------------------ the couches

  /** The couch seat a ray points at (the one nearest where it hits), within `far` metres. */
  pickSeat(ray, far) {
    let best = null;
    this.couches.forEach((box, sofa) => {
      if (!ray.intersectBox(box, _hit)) return;
      const distance = _hit.distanceTo(ray.origin);
      if (distance > far || (best && distance >= best.distance)) return;
      let seat = null;
      for (const s of this.L.seats) if (s.sofa === sofa && (!seat || Math.abs(s.z - _hit.z) < Math.abs(seat.z - _hit.z))) seat = s;
      best = { seat, index: this.L.seats.indexOf(seat), distance };
    });
    return best;
  }

  /** Sit down: the camera eases onto the seat, facing the screen (then you can look round: `turn()`). */
  sit(seat, camera) {
    if (this.busy) return;
    this.seat = seat;
    this.standing = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
    const pos = new THREE.Vector3(seat.x, seat.y, seat.z);
    const s = this.L.screen;
    const quat = new THREE.Quaternion().setFromRotationMatrix(_look.lookAt(pos, new THREE.Vector3(s.x, s.y - 0.08, s.z), UP));
    this.tween = { from: this.standing, to: { pos, quat }, t: 0 };
  }

  /** Stand back up; `onDone` runs once the camera is back where it was. */
  stand(camera, onDone) {
    if (!this.seat) return;
    this.head.clear();
    this.tween = { from: { pos: camera.position.clone(), quat: camera.quaternion.clone() }, to: this.standing, t: 0, onDone, leaving: true };
  }

  /** Turn your head by a drag of dx, dy pixels (once you're sat down). */
  turn(dx, dy) {
    this.head.turn(dx, dy);
  }

  /** True while the couch owns the camera (sitting, or getting up / down). */
  get busy() {
    return Boolean(this.seat || this.tween);
  }

  get seated() {
    return Boolean(this.seat && !this.tween);
  }

  // ------------------------------------------------------------ every frame

  update(dt, camera) {
    const tw = this.tween;
    if (tw) {
      tw.t += dt;
      const k = easeInOut(Math.min(1, tw.t / SIT_TIME));
      camera.position.lerpVectors(tw.from.pos, tw.to.pos, k);
      camera.quaternion.slerpQuaternions(tw.from.quat, tw.to.quat, k);
      if (tw.t >= SIT_TIME) {
        this.tween = null;
        if (tw.leaving) {
          this.seat = null;
          tw.onDone?.();
        } else this.head.centre(tw.to.quat); // (centred on the screen)
      }
    } else if (this.seat) this.head.apply(camera);
    // until the player answers, keep asking it to (it ignores us until it's ready); give
    // up after ten seconds (it didn't load: blocked, say), and it just plays at full volume
    if (this.iframe && !this.heard && (this.listenIn -= dt) <= 0) {
      this._post({ event: 'listening' });
      this.listenIn = ++this.asks < 20 ? 0.5 : Infinity;
    }
    if (!this.video) {
      this.level = 0;
      return;
    }
    if (this.stage === 'intro' && this.projection.introDone) this._start();
    else if (this.stage === 'starting' && (this.playing || (this.waited += dt) >= START_WAIT)) {
      // it's playing: blip into the picture
      this.stage = 'playing';
      this.projection.setMode('blip');
      this.display.setState('play');
      this.display.counter = this.time; // (from where it resumed)
      if (this.controllable) this._applyCaptions();
      this.onPicture?.();
    }
    if (this.stage === 'playing' && !this.paused && (this.markIn -= dt) <= 0) {
      this.markIn = MARK_EVERY;
      this._mark();
    }
    const level = this.venue.level(camera.position);
    this.level = this.stage === 'playing' && !this.paused ? level : 0; // (the store's music ducks under it)
    const volume = Math.round(level * 20) * 5;
    if (volume !== this.volume && this.heard) {
      this._post({ event: 'command', func: 'setVolume', args: [volume] });
      this.volume = volume;
    }
  }

  /**
   * Keep the player lined up with the screen. `rooms` (from RoomCulling) says whether the
   * lounge could be in view; when it can't, or the picture isn't up yet, it's hidden.
   * (It's laid out even then: an iframe that isn't in the page doesn't load.)
   */
  render(camera, rooms) {
    if (!this.iframe) return;
    const shown = Boolean(this.video) && this.projection.mode === 'video' && rooms.has(this.venue.room);
    if (shown !== this.shown) {
      this.shown = shown;
      this.css.domElement.style.visibility = shown ? '' : 'hidden';
    }
    if (shown || !this.attached) this.css.render(this.cssScene, camera);
    this.attached = true;
  }

  resize(w, h) {
    this.css.setSize(w, h);
  }
}

/**
 * What the screen shows of a tape before it plays: its title, then the date it went up and
 * its length, and where it picks up from if it was stopped part way (`from`, seconds).
 */
export function tapeDetails(video, from = 0) {
  const lines = [];
  const d = video.publishedAt ? new Date(video.publishedAt) : null;
  if (d && !Number.isNaN(d.getTime())) lines.push(`PUBLISHED ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')} ${d.getUTCFullYear()}`);
  if (video.duration) lines.push(`LENGTH ${video.duration}`);
  if (from > 0) lines.push(`RESUMING AT ${counterText(from)}`);
  return { title: video.title, lines };
}

/** Seconds as the VCR's counter shows them: 0:12:34. */
export function counterText(seconds) {
  const t = Math.floor(seconds);
  return `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// localStorage can be missing or refuse (private browsing): then it just isn't remembered
function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not remembered
  }
}
