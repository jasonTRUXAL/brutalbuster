// Dressing your car: the tray of prizes for the spots in view (the dash's figurines, the
// seats' pins, the windows' stickers), dragged into the scene and dropped on a spot. While
// one's in hand, each spot in view is marked by a ring on the screen (a button, projected
// from the spot's place in the car); the nearest lights up, and letting go there puts it on
// show. A tap does the same in two steps (tap the prize, then a ring), for a finger or a
// keyboard. A prize already on show can be dragged off its spot: onto another to move it,
// or anywhere else to take it down. Arriving at a view, its rings light up for a moment
// (`flash()`), to show what the view is for. What's where is still CarDecor's (car.js).
import * as THREE from 'three';
import { escapeHtml } from './util.js';

const SNAP = 90; // px: how near a ring the pointer must be to drop there
const GRAB = 44; // px: how near a placed prize's spot a press must be to pick it up
const DRAG = 6; // px moved before a press counts as a drag (less is a tap)
const FLASH = 1600; // ms the rings show on arriving at a view (style.css's markFlash)
const _v = new THREE.Vector3();
const _to = new THREE.Vector3();
const _d = new THREE.Vector3();
const _ray = new THREE.Raycaster();

export class CarDresser {
  /**
   * `root`: the #car section; `canvas` and `camera`: the scene's; `known`: prize id → prize;
   * `picture(id)`: a promise of a prize's thumbnail URL; `onPlace(spotId, prizeId | null)`.
   */
  constructor({ root, canvas, camera, spots, known, picture, onPlace }) {
    Object.assign(this, { root, canvas, camera, spots, known, picture, onPlace });
    this.tray = root.querySelector('.car-tray');
    this.marks = root.querySelector('.car-marks');
    this.ghost = root.querySelector('.car-ghost');
    this.state = null; // { car, view, owned, decor }
    this.held = null; // { prizeId, from: spotId | null, pointerId, x0, y0, dragging }
    this.selected = null; // a tapped tile's prize id, waiting for a ring to be tapped
    this.near = null; // the ring the held prize would drop on
    this.flashing = null; // the timer while the rings light up on arriving at a view

    this.tray.addEventListener('pointerdown', (e) => {
      const tile = e.target.closest('.car-tile');
      if (!tile || tile.disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      this._hold({ prizeId: tile.dataset.prize, from: null }, e);
    });
    // keyboard: Enter / Space on a tile selects it, like a tap
    this.tray.addEventListener('click', (e) => {
      const tile = e.target.closest('.car-tile');
      if (tile && e.detail === 0 && !tile.disabled) this._select(this.selected === tile.dataset.prize ? null : tile.dataset.prize);
    });
    this.marks.addEventListener('click', (e) => {
      const mark = e.target.closest('.car-mark');
      if (mark && this.selected) this._drop(mark.dataset.spot, { prizeId: this.selected, from: null });
    });
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', (e) => this._release(e));
    window.addEventListener('pointercancel', (e) => this._release(e, true));
  }

  get active() {
    return Boolean(this.held || this.selected);
  }

  /** Show the tray for `view` of `car`: `owned` [{ id, name, type, count }], `decor` { spotId: prizeId }. */
  show({ car, view, owned, decor }) {
    this.state = { car, view, owned, decor };
    const here = this._here();
    const kind = here[0]?.type;
    const mine = owned.filter((p) => p.type === kind && this.known.has(p.id));
    if (this.selected && !mine.some((p) => p.id === this.selected)) this.selected = null;
    if (!mine.length) {
      const what = { figurine: 'figurines', pin: 'pins', sticker: 'stickers' }[kind];
      this.tray.innerHTML = `<p class="cp-empty">No ${what} yet.</p>`;
    } else {
      const used = {};
      for (const id of Object.values(decor)) used[id] = (used[id] || 0) + 1;
      this.tray.innerHTML = mine
        .map((p) => {
          const free = p.count - (used[p.id] || 0);
          return `<button class="car-tile${p.id === this.selected ? ' selected' : ''}" type="button" data-prize="${escapeHtml(p.id)}" title="${escapeHtml(p.name)}" aria-label="${escapeHtml(p.name)}"${free > 0 ? '' : ' disabled'}><span class="ct-pic"></span>${free > 1 ? `<b>${free}</b>` : ''}</button>`;
        })
        .join('');
      for (const tile of this.tray.querySelectorAll('.car-tile')) this._paint(tile.querySelector('.ct-pic'), tile.dataset.prize);
    }
    this.marks.innerHTML = here
      .map((s) => `<button class="car-mark${decor[s.id] ? ' on' : ''}" type="button" data-spot="${escapeHtml(s.id)}" aria-label="${escapeHtml(s.label)}" tabindex="-1"></button>`)
      .join('');
    this._showMarks();
  }

  /** Out of the car (or at the drive-in): nothing in hand, no rings. */
  hide() {
    this._stopFlash();
    this._cancel();
    this.selected = null;
    this.state = null;
    this.marks.innerHTML = '';
    this.tray.innerHTML = '';
    this._showMarks();
  }

  /**
   * A press on the scene: if it's on a prize that's on show here, pick it up (and say so,
   * so the press doesn't turn your head). A press anywhere else drops a tapped selection.
   */
  pressScene(e) {
    if (!this.state || this.held) return Boolean(this.held);
    const spot = this._nearest(e.clientX, e.clientY, GRAB, (s) => this.state.decor[s.id]);
    if (!spot) {
      if (this.selected) this._select(null);
      return false;
    }
    this._select(null);
    const holder = this.state.car.userData.spots[spot.id];
    holder.visible = false; // (it's in your hand now)
    this._hold({ prizeId: this.state.decor[spot.id], from: spot.id }, e);
    return true;
  }

  /** Light up the rings in view for a moment, then fade them (just arrived at the view). */
  flash() {
    if (!this.state) return;
    this._stopFlash();
    void this.marks.offsetWidth; // (so a second flash starts its animation over)
    this.flashing = setTimeout(() => {
      this.flashing = null;
      this._showMarks();
    }, FLASH);
    this._showMarks();
  }

  /** Each frame, while the rings are up: keep them on their spots (the view may be turning). */
  frame() {
    if (this.active || this.flashing) this._place();
  }

  // ---------------------------------------------------------------- internals

  _here() {
    return this.state ? this.spots.filter((s) => s.view === this.state.view) : [];
  }

  _paint(el, id) {
    this.picture(id)?.then((url) => {
      if (url) el.style.backgroundImage = `url(${url})`;
    });
  }

  _hold(held, e) {
    this.held = { ...held, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, dragging: false };
    this.ghost.style.backgroundImage = '';
    this._paint(this.ghost, held.prizeId);
    if (held.from) this._startDrag(e); // (off a spot, it's a drag straight away)
    this._showMarks();
  }

  _startDrag(e) {
    this.held.dragging = true;
    this.ghost.hidden = false;
    this.root.classList.add('dressing');
    this._move(e);
  }

  _move(e) {
    const h = this.held;
    if (!h || e.pointerId !== h.pointerId) return;
    if (!h.dragging) {
      if (Math.hypot(e.clientX - h.x0, e.clientY - h.y0) < DRAG) return;
      this._startDrag(e);
      return;
    }
    this.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    const spot = this._nearest(e.clientX, e.clientY, SNAP);
    this._setNear(spot?.id ?? null);
  }

  _release(e, cancelled = false) {
    const h = this.held;
    if (!h || e.pointerId !== h.pointerId) return;
    if (cancelled) return this._cancel();
    if (!h.dragging) {
      // a tap on a tile: select it (or let it go), and wait for a ring to be tapped
      this.held = null;
      this._select(this.selected === h.prizeId ? null : h.prizeId);
      return;
    }
    const to = this.near;
    this._end();
    if (to === h.from) return this._restore(h.from);
    this._drop(to, h);
  }

  /** Put `held` on `spotId` (null: nowhere, i.e. taken down), moving it off its old spot. */
  _drop(spotId, held) {
    const { from, prizeId } = held;
    this.selected = null;
    if (from) {
      this._restore(from);
      this.onPlace(from, null);
    }
    if (spotId) this.onPlace(spotId, prizeId); // (the panel's redrawn from the new decor)
    else if (!from) this._showMarks();
  }

  _restore(spotId) {
    const holder = this.state?.car.userData.spots[spotId];
    if (holder) holder.visible = true;
  }

  _cancel() {
    if (this.held?.from) this._restore(this.held.from);
    this._end();
  }

  _end() {
    this.held = null;
    this.ghost.hidden = true;
    this.root.classList.remove('dressing');
    this._setNear(null);
    this._showMarks();
  }

  _select(id) {
    this.selected = id;
    for (const t of this.tray.querySelectorAll('.car-tile')) t.classList.toggle('selected', t.dataset.prize === id);
    this._showMarks();
  }

  _setNear(id) {
    if (id === this.near) return;
    this.near = id;
    for (const m of this.marks.children) m.classList.toggle('near', m.dataset.spot === id);
  }

  _stopFlash() {
    clearTimeout(this.flashing);
    this.flashing = null;
    this.marks.classList.remove('flash');
  }

  _showMarks() {
    const on = this.active || Boolean(this.flashing);
    this.marks.hidden = !on;
    this.marks.classList.toggle('flash', Boolean(this.flashing) && !this.active); // (with a prize in hand they just stay up)
    this.marks.classList.toggle('tappable', Boolean(this.selected));
    for (const m of this.marks.children) m.tabIndex = this.selected ? 0 : -1;
    if (on) this._place();
  }

  /** Each ring over its spot, as the camera sees it (hidden if it's behind you, or behind the car). */
  _place() {
    const r = this.canvas.getBoundingClientRect();
    for (const m of this.marks.children) {
      const p = this._screen(m.dataset.spot, r);
      m.hidden = !p;
      if (p) Object.assign(m.style, { left: `${p.x}px`, top: `${p.y}px` }); // (not transform: the lit ring's scale would scale that too)
    }
  }

  /**
   * Can't the camera see the spot? It faces away (a spot's prize faces along its +z: out of
   * a window, back at you from the dash), or the car's body is in the way (glass isn't).
   */
  _blocked(holder) {
    const car = this.state.car;
    holder.getWorldPosition(_to);
    _v.set(0, 0, 1).transformDirection(holder.matrixWorld);
    if (_v.dot(_d.copy(this.camera.position).sub(_to)) <= 0) return true;
    const holders = new Set(Object.values(car.userData.spots));
    const dist = _to.distanceTo(this.camera.position);
    _ray.set(this.camera.position, _to.sub(this.camera.position).normalize());
    _ray.far = dist - 0.06; // (a few cm short: the spot's own surface doesn't count)
    for (const hit of _ray.intersectObject(car, true)) {
      if (hit.object.material?.transparent) continue; // (the windows)
      let o = hit.object;
      while (o && o !== car && !holders.has(o)) o = o.parent;
      if (o === car) return true; // (the car, not a prize on show)
    }
    return false;
  }

  _screen(spotId, r = this.canvas.getBoundingClientRect()) {
    const holder = this.state?.car.userData.spots[spotId];
    if (!holder || this._blocked(holder)) return null;
    holder.getWorldPosition(_v).project(this.camera);
    if (_v.z > 1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) return null;
    return { x: r.left + ((_v.x + 1) / 2) * r.width, y: r.top + ((1 - _v.y) / 2) * r.height };
  }

  /** The spot in view nearest (x, y) within `within` px (and passing `ok`), or null. */
  _nearest(x, y, within, ok = () => true) {
    const r = this.canvas.getBoundingClientRect();
    let best = null;
    let bestD = within;
    for (const s of this._here()) {
      if (!ok(s)) continue;
      const p = this._screen(s.id, r);
      const d = p ? Math.hypot(p.x - x, p.y - y) : Infinity;
      if (d < bestD) [best, bestD] = [s, d];
    }
    return best;
  }
}
