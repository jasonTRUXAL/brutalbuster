// Your car's radio: MP3s from public/custom/ (named in custom.json's `radio` list; see
// docs/custom.md), shuffled each load and played round again in that order. It's in
// whichever car you last got into: the one out front turns it on as you get in; the
// drive-in's starts off (the film's on), though you can turn it on. "Mute" really pauses
// it. Get out and it keeps playing, muffled by the closed windows, fading out a few
// metres away; out of earshot it pauses itself, and picks up again if you come back
// while it's still on.
// It's played by an <audio> element through the store's audio context (audio.js), so the
// sound switch and a hidden tab quieten it too, but straight to the speakers, round the
// store's compressor (it flattened finished songs: the radio sounded far quieter than a
// tape in the lounge). Its volume is a step of VOLUMES, kept on the device (bb.radioVol).
// The radio's display (RadioDisplay) scrolls the artist and song, like a car stereo's
// LCD, and shows the volume for a moment when it's changed.
import * as THREE from 'three';
import { clamp } from './util.js';

const HEARD = 9; // metres from the car it's audible (outside), and beyond which it stops
const MUFFLED = 0.2; // how loud it is just outside the car, through the glass (any louder and it filled the lot)
export const VOLUMES = [25, 50, 75, 100]; // the volume button's steps (percent)
export const DEFAULT_VOLUME = 75;
const VOL_KEY = 'bb.radioVol';
const SHOW_VOL = 1.6; // seconds the display shows VOL after it's changed

/** The step after `v` (round from 100 to 25); anything unknown goes to the default. */
export function nextVolume(v) {
  const i = VOLUMES.indexOf(v);
  return i < 0 ? DEFAULT_VOLUME : VOLUMES[(i + 1) % VOLUMES.length];
}

/** A saved volume, if it's one of the steps; otherwise the default. */
export function parseVolume(v) {
  const n = Number(v);
  return VOLUMES.includes(n) ? n : DEFAULT_VOLUME;
}

/**
 * The tracks in a new order (Fisher-Yates). Deliberately not seeded like the store's other
 * randomness: a different running order each load is the point, and it changes nothing
 * that's drawn or tested.
 */
export function shuffled(list, random = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const loadVol = () => {
  try {
    return localStorage.getItem(VOL_KEY);
  } catch {
    return null; // (private browsing: not remembered)
  }
};
const saveVol = (v) => {
  try {
    localStorage.setItem(VOL_KEY, String(v));
  } catch {
    // (not remembered)
  }
};

/** The manifest's `radio` list ("file.mp3" or { file, artist, title }) as [{ url, artist, title }]. */
export function radioTracks(list, resolve) {
  if (!Array.isArray(list)) return [];
  return list
    .map((t) => (typeof t === 'string' ? { file: t } : t || {}))
    .filter((t) => typeof t.file === 'string' && t.file.trim())
    .map((t) => ({ url: resolve(t.file.trim()), artist: typeof t.artist === 'string' ? t.artist.trim() : '', title: t.title || titleFrom(t.file) }));
}

/** "night-drive_01.mp3" -> "Night drive 01" */
export function titleFrom(file) {
  const base = file.split('/').pop().replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
  return base ? base[0].toUpperCase() + base.slice(1) : 'Radio';
}

export class CarRadio {
  constructor(tracks, audio, { shuffle = true } = {}) {
    this.tracks = shuffle ? shuffled(tracks) : tracks;
    this.audio = audio; // the store's StoreAudio
    this.index = 0;
    this.volume = parseVolume(loadVol());
    this.volShown = 0; // seconds left showing VOL on the display
    this.on = false; // what you want (Mute / Unmute)
    this.car = null; // the car it's playing in
    this.el = null;
    this.onChange = null;
  }

  /** What's on: "Artist - Title" (or just the title). */
  get title() {
    const t = this.tracks[this.index];
    if (!t) return '';
    return t.artist ? `${t.artist} - ${t.title}` : t.title;
  }

  /** What the display shows: the volume, just after it's changed, otherwise what's on. */
  get display() {
    return this.volShown > 0 ? `VOL ${this.volume}` : this.title;
  }

  /** The volume button: the next step, remembered on this device. */
  stepVolume() {
    if (!this.tracks.length) return;
    this.volume = nextVolume(this.volume);
    this.volShown = SHOW_VOL;
    saveVol(this.volume);
    this._changed();
  }

  /** You got into `car`: the radio's in there now (`play`: turn it on, or off). */
  enter(car, play) {
    if (!this.tracks.length) return;
    this.car = car;
    this._set(play);
  }

  toggle() {
    if (this.tracks.length) this._set(!this.on);
  }

  next() {
    if (!this.tracks.length) return;
    this.index = (this.index + 1) % this.tracks.length;
    this._load();
    if (this.on) this._play();
    this._changed();
  }

  _set(on) {
    this.on = on;
    if (on) this._play();
    else this.el?.pause();
    this._changed();
  }

  _changed() {
    this.onChange?.({ title: this.title, on: this.on, tracks: this.tracks.length, volume: this.volume });
  }

  /** The <audio> element and its route into the store's sound (made on first play: after a click). */
  _ensure() {
    if (this.el) return;
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.addEventListener('ended', () => this.next());
    el.addEventListener('error', () => console.warn(`[radio] couldn't play ${el.src}`));
    this.el = el;
    const ctx = this.audio?.ctx;
    if (ctx) {
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 18000;
      ctx.createMediaElementSource(el).connect(this.filter);
      this.filter.connect(this.gain);
      this.gain.connect(ctx.destination); // (round the compressor: see the top)
    } else el.volume = 0; // (no Web Audio: set straight on the element)
    this._load();
  }

  _load() {
    if (!this.el) return;
    this.el.src = this.tracks[this.index].url;
  }

  _play() {
    this._ensure();
    this.audio?.ctx?.resume?.();
    this.el.play().catch(() => {}); // (refused without a click first: it'll try again)
  }

  /**
   * Each frame: how loud it is where you are (`inside`: you're in the car it's in;
   * `indoors`: you're in the store, where it isn't heard through the walls).
   */
  update(pos, inside, indoors = false, dt = 0) {
    if (this.volShown > 0) this.volShown = Math.max(0, this.volShown - dt);
    if (!this.el || !this.car) return;
    let level = 1;
    if (indoors && !inside) level = 0;
    else if (!inside) {
      const d = Math.hypot(pos.x - this.car.position.x, pos.z - this.car.position.z) - 1.2; // (from its side, roughly)
      level = MUFFLED * clamp(1 - d / HEARD, 0, 1) ** 1.5;
    }
    // out of earshot it stops; back in earshot (and still on), it carries on
    if (this.on && level <= 0 && !this.el.paused) this.el.pause();
    else if (this.on && level > 0 && this.el.paused) this._play();
    const loud = (this.volume / 100) * level * (this.audio?.enabled === false ? 0 : 1); // (the sound switch: it's not under the store's master volume)
    if (this.gain) {
      const t = this.audio.ctx.currentTime;
      this.gain.gain.setTargetAtTime(loud, t, 0.12);
      this.filter.frequency.setTargetAtTime(inside ? 18000 : 650, t, 0.15);
    } else this.el.volume = clamp(loud, 0, 1);
  }
}

// ------------------------------------------------------------------ the display

/**
 * The display is a dot-matrix LCD, like a 90s car stereo's: a row of CELLS character
 * cells, 5×7 dots each, every dot faintly there when it's off. Text is drawn from this
 * font (each glyph's rows top to bottom, 5 bits, the leftmost dot highest), so every
 * letter sits exactly on its cell's dots.
 */
const GLYPHS = {
  A: [14, 17, 17, 17, 31, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31],
  3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0], '-': [0, 0, 0, 31, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 12, 4, 8], "'": [12, 4, 8, 0, 0, 0, 0], '"': [10, 10, 10, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 0, 0, 4], '?': [14, 17, 1, 2, 4, 0, 4], '&': [12, 18, 20, 8, 21, 18, 13],
  ':': [0, 12, 12, 0, 12, 12, 0], '/': [0, 1, 2, 4, 8, 16, 0], '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8], '+': [0, 4, 4, 31, 4, 4, 0], '#': [10, 10, 31, 10, 31, 10, 10],
  _: [0, 0, 0, 0, 0, 0, 31],
};
export const CELLS = 9; // (odd, so a short word like MUTED sits exactly in the middle)
const STEP = 0.32; // seconds per character of scrolling (it moves a whole cell at a time)
const GAP = '   '; // between the end of the text and its start coming round again

/** Text as the LCD can show it: capitals, accents dropped, anything it hasn't got as "?". */
export function lcdText(text) {
  return [...String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()].map((c) => (GLYPHS[c] ? c : '?')).join('');
}

/**
 * What the LCD shows (CELLS characters) at scrolling step `step`: nothing without a song,
 * MUTED while it's off, a title that fits in the middle, and a longer one scrolling in
 * from the right and round again.
 */
export function lcdFrame(text, on, step = 0) {
  const t = lcdText(text);
  const middle = (s) => (' '.repeat(Math.floor((CELLS - s.length) / 2)) + s).padEnd(CELLS);
  if (!t) return ' '.repeat(CELLS);
  if (!on) return middle('MUTED');
  if (t.length <= CELLS) return middle(t);
  const loop = t + GAP;
  if (step < CELLS) return (' '.repeat(CELLS) + loop).slice(step, step + CELLS);
  const i = (step - CELLS) % loop.length;
  return (loop + loop).slice(i, i + CELLS);
}

// the canvas: 384×120 (the display's 16:5), the cells centred in it
const LCD = { w: 384, h: 120, bg: '#58e08a', edge: '#3cae66', ghost: '#4fcc7c', ink: '#0b2616' };
const DOT = { w: 6, h: 11, gapX: 1, gapY: 1 }; // a dot's pitch across and down (px), and the space between dots
const CELL = 6; // dots across a cell, the space after it included
const GRID = { x: (LCD.w - (CELLS * CELL - 1) * DOT.w) / 2, y: (LCD.h - 7 * DOT.h) / 2 };

/**
 * The radio's LCD, drawn from lcdFrame(). One canvas texture, shared by every car's
 * display (it's the one radio). Flagged as a thumbnail so PS1 Mode leaves the live canvas
 * alone (it'd shrink a copy of it once) and keeps it sharp. Round the edge (and on the
 * box's sides, which sample it) the glass is a shade darker, so the screen reads as a
 * screen against the green behind it.
 */
export class RadioDisplay {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = LCD.w;
    this.canvas.height = LCD.h;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.material.userData.thumbnail = true;
    this.text = null;
    this.on = null;
    this.step = 0;
    this.clock = 0;
    this.shown = null;
    this._draw();
  }

  /** Each frame (only while a display's in view): `text` ('' for none), and whether it's playing. */
  update(dt, text, on) {
    if (text !== this.text || on !== this.on) {
      this.text = text;
      this.on = on;
      this.step = 0;
      this.clock = 0;
    } else if (on && text) {
      this.clock += dt;
      while (this.clock >= STEP) {
        this.clock -= STEP;
        this.step++;
      }
    }
    const frame = lcdFrame(this.text || '', this.on, this.step);
    if (frame !== this.shown) this._draw(frame);
  }

  _draw(frame = ' '.repeat(CELLS)) {
    this.shown = frame;
    const { ctx } = this;
    ctx.fillStyle = LCD.edge;
    ctx.fillRect(0, 0, LCD.w, LCD.h);
    ctx.fillStyle = LCD.bg;
    ctx.fillRect(5, 5, LCD.w - 10, LCD.h - 10);
    for (let c = 0; c < CELLS; c++) {
      const rows = GLYPHS[frame[c]] || GLYPHS[' '];
      for (let r = 0; r < 7; r++) {
        for (let d = 0; d < 5; d++) {
          ctx.fillStyle = rows[r] & (16 >> d) ? LCD.ink : LCD.ghost;
          ctx.fillRect(GRID.x + (c * CELL + d) * DOT.w, GRID.y + r * DOT.h, DOT.w - DOT.gapX, DOT.h - DOT.gapY);
        }
      }
    }
    this.texture.needsUpdate = true;
  }
}
