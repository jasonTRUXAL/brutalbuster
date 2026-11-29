// Your car's radio: MP3s from public/custom/ (named in custom.json's `radio` list; see
// docs/custom.md), played in order and round again. It's in whichever car you last got
// into: the one out front turns it on as you get in; the drive-in's starts off (the film's
// on), though you can turn it on. "Mute" really pauses it. Get out and it keeps playing,
// muffled by the closed windows, fading out a few metres away; out of earshot it pauses
// itself, and picks up again if you come back while it's still on.
// It's played by an <audio> element routed into the store's sound (audio.js), so the
// sound switch and a hidden tab quieten it too.
import { clamp } from './util.js';

const HEARD = 9; // metres from the car it's audible (outside), and beyond which it stops
const MUFFLED = 0.32; // how loud it is just outside the car, through the glass

/** The manifest's `radio` list ("file.mp3" or { file, title }) as [{ url, title }]. */
export function radioTracks(list, resolve) {
  if (!Array.isArray(list)) return [];
  return list
    .map((t) => (typeof t === 'string' ? { file: t } : t || {}))
    .filter((t) => typeof t.file === 'string' && t.file.trim())
    .map((t) => ({ url: resolve(t.file.trim()), title: t.title || titleFrom(t.file) }));
}

/** "night-drive_01.mp3" -> "Night drive 01" */
export function titleFrom(file) {
  const base = file.split('/').pop().replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
  return base ? base[0].toUpperCase() + base.slice(1) : 'Radio';
}

export class CarRadio {
  constructor(tracks, audio) {
    this.tracks = tracks;
    this.audio = audio; // the store's StoreAudio
    this.index = 0;
    this.on = false; // what you want (Mute / Unmute)
    this.car = null; // the car it's playing in
    this.el = null;
    this.onChange = null;
  }

  get title() {
    return this.tracks[this.index]?.title || '';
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
    this.onChange?.({ title: this.title, on: this.on, tracks: this.tracks.length });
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
    if (ctx && this.audio.master) {
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 18000;
      ctx.createMediaElementSource(el).connect(this.filter);
      this.filter.connect(this.gain);
      this.gain.connect(this.audio.master);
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

  /** Each frame: how loud it is where you are (`inside`: you're in the car it's in). */
  update(pos, inside) {
    if (!this.el || !this.car) return;
    let level = 1;
    if (!inside) {
      const d = Math.hypot(pos.x - this.car.position.x, pos.z - this.car.position.z) - 1.2; // (from its side, roughly)
      level = MUFFLED * clamp(1 - d / HEARD, 0, 1) ** 1.5;
    }
    // out of earshot it stops; back in earshot (and still on), it carries on
    if (this.on && level <= 0 && !this.el.paused) this.el.pause();
    else if (this.on && level > 0 && this.el.paused) this._play();
    if (this.gain) {
      const t = this.audio.ctx.currentTime;
      this.gain.gain.setTargetAtTime(0.55 * level, t, 0.12);
      this.filter.frequency.setTargetAtTime(inside ? 18000 : 650, t, 0.15);
    } else this.el.volume = clamp(0.55 * level, 0, 1);
  }
}
