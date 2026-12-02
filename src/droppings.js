// Playing Moose Droppings (brutalmoose's name for Shenmue's street drop board): slide
// the cup along the drop rail, let go, and watch one ball drift down through today's
// nails into a prize slot. Every slot wins something (the narrow gold slot is the
// jackpot). Each landing calls onPrize, same as the gacha machines.
// Letting go asks the arcade's `play` hook for the drop (the server, for a member): it
// takes the tokens, plays the drop itself (droppings-physics.js simulateDrop) and answers
// with its seed and prize. The ball's released once that's in, and falls the same way.
// It's played for drama: the ball glows and leaves a trail, the camera follows it down,
// it slows right down for the last stretch into the slots, and every nail it hits tinks.
import * as THREE from 'three';
import { BOARD, DROP_STEP, createWorld, drop, step } from './droppings-physics.js';
import { clamp, makeCanvas } from './util.js';
import { toTexture } from './textures.js';
import { prizeModel } from './prize-models.js';

const AIM_SPEED = 0.28; // m/s when steering with the arrow keys
const SHOW_RESULT = 2.6; // seconds the landed ball stays before a fresh one appears
const PACE = 0.7; // the fall runs at this share of real time...
const SLOW_MO = 0.45; // ...and this, over the last stretch into the slots (settling in one is real time)
const SLOW_FROM = BOARD.field.y0 + 0.03;
const SIM_STEP = DROP_STEP; // the physics always runs in steps this long (as the server plays it)
const TRAIL = 14; // ghost balls behind it
const FOLLOW = 0.42; // how far the camera moves in toward the ball (share of the way)
const THEME_NAMES = { tape: 'Tape Pals', snack: 'Snack Pals', game: 'Game Pals', tv: 'TV Pals', rare: 'Jackpot' };

const _ray = new THREE.Raycaster();
const _plane = new THREE.Plane();
const _hit = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ballAt = new THREE.Vector3();
const _look = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** A soft round glow (for the ball's halo and its trail). */
function glowTexture() {
  const S = 64;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,240,190,0.6)');
  g.addColorStop(1, 'rgba(255,220,140,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c);
}

export class DroppingsGame {
  /** @param refs prizes.droppings (stall, board, boardGroup, holder, ball, glow) */
  constructor(refs, hooks, seed = Date.now()) {
    const { onPrize, onChange } = hooks;
    this.refs = refs;
    this.id = 'droppings';
    this.hooks = hooks;
    this.board = refs.board;
    this.kind = 'droppings';
    this.title = 'MOOSE DROPPINGS';
    this.price = hooks.price(this);
    this.subtitle = `Today's board #${refs.board.number} · ${refs.board.pattern}`;
    this.onPrize = onPrize;
    this.onChange = onChange;
    this.broke = false;
    this.world = createWorld(refs.board, seed >>> 0);
    this.state = 'aim'; // aim | waiting (for the drop's answer) | falling | landed
    this.aim = 0;
    this.aimDir = 0;
    this.t = 0;
    this.result = null;
    this.stats = { drops: 0, jackpots: 0 };
    this.message = 'Pick your spot, then drop.';
    this.zoom = 0; // 0: standing at the table; 1: the camera's moved in after the ball
    this.clock = 0; // game time, for spacing out the tinks
    this.lastTink = -1;
    this.simLeft = 0; // physics time owed (the fall runs slower than real time)
    this.prev = { x: 0, y: 0 }; // the ball one physics step ago, to draw it in between
    this._buildGlow();
    this.setAim(0);
  }

  /** The ball's halo (always on, so you can find it) and the trail it leaves as it falls. */
  _buildGlow() {
    const map = glowTexture();
    const sprite = (opacity, size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xffe9a8, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      s.scale.setScalar(size);
      return s;
    };
    this.halo = sprite(0.95, BOARD.ball * 9);
    this.refs.ball.add(this.halo);
    // a ball of its own, lit up: the shared one's metal reads grey against the board
    this.refs.ball.material = this.refs.ball.material.clone();
    this.refs.ball.material.emissive.set(0x8a8070);
    this.trail = [];
    for (let i = 0; i < TRAIL; i++) {
      const s = sprite(0, BOARD.ball * 3.2);
      s.visible = false;
      this.refs.boardGroup.add(s);
      this.trail.push(s);
    }
    this.trailAt = [];
  }

  /** Standing at the table, eyes level with the board. On wide screens the board sits left
   *  of centre (the panel is on the right); on tall phone screens look lower so it sits
   *  above the panel. */
  pose(aspect = 1.6) {
    const s = this.refs.stall;
    s.updateMatrixWorld();
    const wide = aspect > 1.1;
    const eye = wide ? new THREE.Vector3(0.1, 1.3, 0.62) : new THREE.Vector3(0, 1.36, 1.2);
    const target = wide ? new THREE.Vector3(0.18, 1.18, -0.22) : new THREE.Vector3(0, 0.92, -0.22);
    return { position: s.localToWorld(eye), target: s.localToWorld(target) };
  }

  hitBox() {
    const s = this.refs.stall;
    s.updateMatrixWorld();
    const pts = [];
    for (const x of [-0.52, 0.52]) for (const y of [0, 1.75]) for (const z of [-0.4, 0.3]) pts.push(s.localToWorld(new THREE.Vector3(x, y, z)));
    return new THREE.Box3().setFromPoints(pts);
  }

  get busy() {
    return this.state === 'falling' || this.state === 'waiting';
  }

  get aimRange() {
    return BOARD.aim;
  }

  setAim(x) {
    if (this.busy) return;
    this.aim = clamp(x, -BOARD.aim, BOARD.aim);
    this.refs.holder.position.x = this.aim;
    if (this.state === 'aim') this.refs.ball.position.set(this.aim, BOARD.dropY, BOARD.ball + 0.002);
  }

  /** Arrow keys: -1 / 0 / +1. */
  steer(dir) {
    this.aimDir = dir;
  }

  /** Aim with the mouse: wherever the pointer crosses the board's face. */
  pointer(ndc, camera) {
    if (this.busy) return;
    const g = this.refs.boardGroup;
    g.updateMatrixWorld();
    _n.set(0, 0, 1).transformDirection(g.matrixWorld);
    _plane.setFromNormalAndCoplanarPoint(_n, g.getWorldPosition(_hit));
    _ray.setFromCamera(ndc, camera);
    if (!_ray.ray.intersectPlane(_plane, _hit)) return;
    this.setAim(g.worldToLocal(_hit).x);
  }

  /** Space / click / the Drop button. */
  primary(down) {
    if (down) this.letGo();
  }

  letGo() {
    if (this.busy) return false;
    const ticket = this.hooks.play(this, { aim: this.aim, day: this.board.day });
    this.broke = !ticket;
    if (this.broke) {
      this.onChange?.(this);
      return false;
    }
    if (this.state === 'landed') this.reset();
    this.state = 'waiting';
    this.result = null;
    this.message = 'Here it goes…';
    this.onChange?.(this);
    const asked = (this.asked = {});
    ticket.then((o) => this.asked === asked && this._release(o || { error: 'No drop' }));
    return true;
  }

  /** The drop's answer is in: let go of the ball (with the drop's own seed), or say why not. */
  _release(outcome) {
    if (this.state !== 'waiting') return;
    if (outcome.error) {
      this.state = 'aim';
      this.message = outcome.error;
      this.setAim(this.aim);
      this.onChange?.(this);
      return;
    }
    this.outcome = outcome;
    const b = drop(this.world, this.aim, outcome.seed);
    this.prev.x = b.x;
    this.prev.y = b.y;
    this.simLeft = 0;
    this.world.hits.length = 0;
    this.state = 'falling';
    this.stats.drops++;
    this.onChange?.(this);
  }

  reset() {
    this.state = 'aim';
    this.refs.glow.material.opacity = 0;
    this.setAim(this.aim);
    this.message = 'Pick your spot, then drop.';
    this.onChange?.(this);
  }

  exit() {
    this.aimDir = 0; // a ball already falling (or asked for) still lands, and still counts
  }

  /** `focused`: you're settled at this machine (the camera's the game's to move). */
  update(dt, camera, focused = false) {
    if (this.aimDir && !this.busy) this.setAim(this.aim + this.aimDir * AIM_SPEED * dt);
    this.halo.material.opacity = 0.8 + Math.sin(performance.now() / 180) * 0.15;

    this.clock += dt;
    if (this.state === 'falling') {
      const b = this.world.balls[0];
      const pace = !b || b.y < BOARD.slots.y1 ? 1 : b.y < SLOW_FROM ? SLOW_MO : PACE;
      this.simLeft += dt * pace;
      const events = [];
      while (this.simLeft >= SIM_STEP && this.state === 'falling' && !events.length) {
        this.simLeft -= SIM_STEP;
        if (b) {
          this.prev.x = b.x;
          this.prev.y = b.y;
        }
        events.push(...step(this.world, SIM_STEP));
      }
      for (const e of events) {
        if (e.type === 'landed') this.land(e.slot, e.ball);
        else {
          // shouldn't happen on a checked board; hand the ball back rather than strand it
          this.state = 'aim';
          this.message = 'It bounced out! Have another go.';
          this.setAim(this.aim);
          this.onChange?.(this);
        }
      }
      if (b && this.state === 'falling') {
        // (in between the last two physics steps, so the slow parts glide rather than tick)
        const k = this.simLeft / SIM_STEP;
        this.refs.ball.position.set(this.prev.x + (b.x - this.prev.x) * k, this.prev.y + (b.y - this.prev.y) * k, BOARD.ball + 0.002);
        this.refs.ball.rotation.z -= (b.vx / BOARD.ball) * dt * pace;
      }
      this._tinks();
    } else if (this.state === 'landed') {
      this.t += dt;
      this.refs.glow.material.opacity = 0.35 + Math.sin(this.t * 8) * 0.2;
      if (this.t > SHOW_RESULT) this.reset();
    }
    this._updateTrail();
    this._updateReveal(dt);
    if (focused) this._follow(dt, camera);
    else this.zoom = 0;
  }

  /** The prize rises up the board from the slot it landed in, turning, for a moment. */
  _reveal(slot, prize) {
    const shown = (this.shown = { at: performance.now() });
    prizeModel(prize).then((model) => {
      if (!model || this.shown !== shown) return;
      this.refs.boardGroup.add(model);
      model.position.set((slot.x0 + slot.x1) / 2, BOARD.slots.y1 + 0.03, 0.05);
      model.scale.setScalar(0.001);
      shown.model = model;
    });
  }

  _updateReveal(dt) {
    const m = this.shown?.model;
    if (!m) return;
    const t = (this.shown.t = (this.shown.t || 0) + dt);
    const k = Math.min(1, t / 0.7);
    m.scale.setScalar(0.09 * (1 - (1 - k) ** 3));
    m.position.y = BOARD.slots.y1 + 0.03 + k * 0.1;
    m.rotation.y += dt * 1.8;
    if (this.state !== 'landed') {
      m.removeFromParent();
      this.shown = null;
    }
  }

  /** A tink for each nail the ball hit (no more than one every 35 ms: a rattle, not a buzz). */
  _tinks() {
    const hits = this.world.hits;
    for (const h of hits) {
      if (this.clock - this.lastTink < 0.035) continue;
      this.lastTink = this.clock;
      const strength = Math.min(1, h.speed / 0.6);
      window.dispatchEvent(new CustomEvent('bb:sound', { detail: { name: 'nail', strength, pitch: (h.y - BOARD.field.y0) / (BOARD.field.y1 - BOARD.field.y0) } }));
    }
    hits.length = 0;
  }

  /** Ghosts of where the ball's just been, fading out. */
  _updateTrail() {
    const p = this.refs.ball.position;
    if (this.state === 'falling') {
      this.trailAt.unshift(p.clone());
      this.trailAt.length = Math.min(this.trailAt.length, TRAIL * 2);
    } else if (this.trailAt.length) this.trailAt.pop(); // (it shrinks away once the ball's still)
    this.trail.forEach((s, i) => {
      const at = this.trailAt[i * 2];
      s.visible = Boolean(at);
      if (!at) return;
      s.position.copy(at);
      s.material.opacity = 0.45 * (1 - i / TRAIL);
      s.scale.setScalar(BOARD.ball * (3.2 - (2 * i) / TRAIL));
    });
  }

  /**
   * The camera eases in after the ball as it falls and looks where it goes, then eases
   * back once it's landed. (On a tall screen it keeps the ball in the top half, above the
   * panel.)
   */
  _follow(dt, camera) {
    const wanted = this.state === 'falling' || (this.state === 'landed' && this.t < SHOW_RESULT - 0.6) ? 1 : 0;
    this.zoom += (wanted - this.zoom) * (1 - Math.exp(-dt * 2.2));
    const home = this.pose(camera.aspect);
    const ball = this.refs.ball.position;
    this.refs.ball.getWorldPosition(_ballAt);
    const z = this.zoom;
    camera.position.copy(home.position).lerp(_ballAt, FOLLOW * z);
    // look a little to the ball's right on a wide screen (it sits left of the panel), a
    // little below it on a tall one (it sits above the panel)
    const wide = camera.aspect > 1.1;
    _look.set(ball.x + (wide ? 0.08 : 0), ball.y - (wide ? 0 : 0.1), ball.z);
    this.refs.boardGroup.localToWorld(_look);
    _look.lerpVectors(home.target, _look, z);
    camera.up.copy(UP);
    camera.lookAt(_look);
  }

  land(slot, ball) {
    this.state = 'landed';
    this.t = 0;
    this.refs.ball.position.set(ball.x, ball.y, BOARD.ball + 0.002);
    const glow = this.refs.glow;
    glow.position.x = (slot.x0 + slot.x1) / 2;
    glow.scale.x = slot.x1 - slot.x0;
    glow.material.color.set(slot.jackpot ? 0xffd84a : 0xfff1b0);
    if (slot.jackpot) this.stats.jackpots++;
    // (the prize is the drop's answer; it played out the same here, so it's this slot's)
    const won = this.outcome?.prize ? this.outcome : null;
    if (this.outcome && this.outcome.slot !== slot.index) console.warn(`[droppings] landed in slot ${slot.index}, the drop said ${this.outcome.slot}`);
    this.result = { slot: slot.index, theme: slot.theme, themeName: THEME_NAMES[slot.theme], jackpot: slot.jackpot, prize: won?.prize || null, count: won?.count || 0 };
    this.message = slot.jackpot ? '★ JACKPOT! ★' : 'A winner!';
    if (won) this._reveal(slot, won.prize);
    this.onPrize?.({ kind: 'moose-droppings', machine: this.title, board: this.board.number, ...this.result });
    this.onChange?.(this);
  }
}
