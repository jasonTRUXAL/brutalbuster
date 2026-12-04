// Playing a capsule-toy machine, as a little show: your tokens drop into the coin slot, the
// crank turns a slow, heavy circle in four ratchet clicks while the capsules tumble round the
// window, one drops out of the prize flap, floats up in front of you and pops open, and your
// prize grows out of it, turning, over a GOT IT! (RARE! for a premium) and its name. Which
// prize is decided as the coins go in (the arcade's `play` hook: the server, for a member),
// and it's waited for, if it isn't in yet, before the capsule opens.
import * as THREE from 'three';
import { easeInOut, easeOut, makeCanvas } from './util.js';
import { FONT } from './fonts.js';
import { BRAND } from './config.js';
import { toTexture } from './textures.js';
import { prizeModel } from './prize-models.js';

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
// coins: in the slot; turn: the crank's circle; settle: the tumbling dies down; then the capsule
const T = { coin: 1.3, coinGap: 0.8, coins: 2.15, turn: 2.0, settle: 0.45, drop: 0.5, rise: 0.55, open: 0.5, grow: 0.7 };
const COINS = 2;
const COLOR_NAMES = {
  '#ff3b3b': 'Red', '#ffb000': 'Orange', '#3ddc84': 'Green', '#29b6f6': 'Blue',
  '#b388ff': 'Purple', '#ff4fa3': 'Pink', '#ff7a00': 'Tangerine', '#ffe14d': 'Yellow',
};
const CAPSULE_R = 0.024;
const LID_GAP = 0.02; // between the prize's top and the open lid's rim, in the capsule's space
const BANNER_LAYERS = 9; // the GOT IT!'s depth: copies of it stacked behind, darker
const _v = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _e = new THREE.Euler();

/** 0 → 1 with a little overshoot past 1 on the way (a pop). */
const easeOutBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const sound = (name) => window.dispatchEvent(new CustomEvent('bb:sound', { detail: { name } }));

export class GachaGame {
  /** @param refs one entry of prizes.gachas (machine, crank, theme, pile, capsuleMeshes, size) */
  constructor(refs, hooks) {
    this.refs = refs;
    this.id = refs.id; // 'gacha-1'…: which prizes it gives (rewards.js MACHINES)
    this.kind = 'gacha';
    this.hooks = hooks;
    this.title = refs.theme.title;
    this.price = hooks.price(this);
    this.subtitle = refs.theme.line.toLowerCase();
    this.onPrize = hooks.onPrize;
    this.onChange = hooks.onChange;
    this.broke = false; // the last try didn't have the tokens
    this.state = 'idle'; // idle | coins | turning | settling | dropping | rising | opening | done
    this.t = 0;
    this.next = 0; // index into the pile of the next capsule to come out
    this.capsule = null;
    this.coins = null; // the tokens going into the slot (made on the first play)
    this.hud = null; // GOT IT! and the prize's name, under the open capsule
    this.shaken = false; // the pile's capsules are out of place (tumbling)
    this.result = null;
    this.turns = 0;
  }

  /** Crouched in front of the machine, eye level with the window and crank. On tall
   *  (phone) screens look a little lower so the machine sits above the control panel. */
  pose(aspect = 1.6) {
    const m = this.refs.machine;
    m.updateMatrixWorld();
    const ty = aspect < 1 ? 0.7 : 0.9;
    return { position: m.localToWorld(new THREE.Vector3(0, 1.0, 0.66)), target: m.localToWorld(new THREE.Vector3(0, ty, 0.12)) };
  }

  hitBox() {
    const m = this.refs.machine;
    m.updateMatrixWorld();
    const pts = [];
    for (const x of [-0.24, 0.24]) for (const y of [0, 1.46]) for (const z of [-0.22, 0.24]) pts.push(m.localToWorld(new THREE.Vector3(x, y, z)));
    return new THREE.Box3().setFromPoints(pts);
  }

  get busy() {
    return this.state !== 'idle' && this.state !== 'done';
  }

  get capsulesLeft() {
    return this.refs.pile.length - this.next;
  }

  /** Pay and turn the crank (ignored while a capsule is still on its way). */
  turn() {
    if (this.busy || this.hooks.empty(this)) return false;
    const ticket = this.hooks.play(this);
    this.broke = !ticket;
    if (this.broke) {
      this.onChange?.(this);
      return false;
    }
    this.outcome = null;
    ticket.then((o) => (this.outcome = o || { error: 'No prize' }));
    this.clearCapsule();
    this.result = null;
    this.state = 'coins';
    this.t = 0;
    this.coinFrom = null;
    this._coins().visible = true;
    this.onChange?.(this);
    return true;
  }

  /** Space / Enter while playing (or the panel's button). */
  primary(down) {
    if (down) this.turn();
  }

  exit() {
    this.clearCapsule();
    this._settlePile();
    if (this.coins) this.coins.visible = false;
    this.refs.crank.rotation.z = 0;
    this.state = 'idle';
    this.result = null;
  }

  update(dt, camera) {
    if (this.state === 'idle') return;
    const t0 = this.t;
    this.t += dt;
    const { crank, size } = this.refs;
    const front = size.front;
    const flapY = size.standH + 0.05;

    if (this.state === 'coins') {
      this._dropCoins(t0, camera);
      if (this.t >= T.coins) {
        this.coins.visible = false;
        this.state = 'turning';
        this.t = 0;
      }
    } else if (this.state === 'turning') {
      const k = Math.min(1, this.t / T.turn);
      // four heavy quarter turns, each a pull and a click; the capsules tumble harder as it goes
      const q = k * 4;
      crank.rotation.z = -(Math.floor(q) + easeInOut(Math.min(1, (q % 1) * 1.35))) * (Math.PI / 2);
      if ((t0 === 0 || Math.floor(q) > Math.floor((t0 / T.turn) * 4)) && q < 4) sound('ratchet'); // (as each quarter starts)
      this._shakePile(0.35 + 0.65 * Math.sin(k * Math.PI * 0.5), this.t);
      if (k >= 1) {
        crank.rotation.z = 0;
        sound('clunk');
        this.state = 'settling';
        this.t = 0;
      }
    } else if (this.state === 'settling') {
      const k = Math.min(1, this.t / T.settle);
      this._shakePile((1 - k) ** 2, T.turn + this.t);
      if (k >= 1) {
        this._settlePile();
        this.dispense();
        sound('thud');
        this.state = 'dropping';
        this.t = 0;
      }
    } else if (this.state === 'dropping') {
      const k = Math.min(1, this.t / T.drop);
      const c = this.capsule;
      c.position.set(0, flapY + 0.04 - easeOut(k) * 0.035 + Math.abs(Math.sin(k * Math.PI * 2.2)) * 0.012 * (1 - k), front - 0.03 + k * 0.1);
      c.rotation.x += dt * 9;
      if (k >= 1) {
        this.from = { pos: c.position.clone(), quat: c.quaternion.clone() };
        this.state = 'rising';
        this.t = 0;
      }
    } else {
      // hover the capsule in front of the camera (expressed in the machine's space): on a tall
      // (phone) screen higher up, so its name clears the control panel along the bottom
      const c = this.capsule;
      camera.getWorldDirection(_v);
      const target = this.refs.machine.worldToLocal(camera.position.clone().addScaledVector(_v, 0.3).add(_up.set(0, camera.aspect < 1 ? 0.095 : 0.045, 0)));
      if (this.state === 'rising') {
        const k = easeInOut(Math.min(1, this.t / T.rise));
        c.position.lerpVectors(this.from.pos, target, k);
        c.scale.setScalar(1 + k * 1.2);
        c.rotation.x += dt * 6 * (1 - k);
        if (k >= 1) {
          this.state = 'opening';
          this.t = 0;
          c.rotation.set(0.25, 0, 0);
        }
      } else {
        c.position.copy(target);
        c.rotation.y += dt * 0.8;
        // (it waits shut, wobbling, for the server's answer; then pops open)
        const open = c.userData.opened;
        const k = open ? easeOutBack(Math.min(1, (this.t - open) / 0.35)) : 0;
        if (!open) c.rotation.z = Math.sin(this.t * 22) * 0.06 * Math.min(1, this.t / 0.2);
        else c.rotation.z *= 0.8;
        const { top, bottom } = c.userData;
        // (once the prize is out, the lid swings right up out of its way)
        const p = c.userData.prize;
        const lift = p ? Math.min(1, (p.userData.t || 0) / 0.5) : 0;
        top.position.y = k * 0.03 + lift * (p?.userData.lidLift ?? 0.05);
        top.position.z = -lift * 0.03;
        top.rotation.x = -k * 0.6 - lift * 0.9;
        bottom.position.y = -k * 0.012;
        if (this.state === 'opening' && this.t >= T.open && this.outcome) {
          this.state = 'done';
          c.userData.opened = this.t;
          sound('pop');
          const won = this.outcome.prize ? this.outcome : null;
          this.result = { machine: this.title, color: c.userData.color, colorName: COLOR_NAMES[c.userData.color] || 'Mystery', turn: this.turns, prize: won?.prize || null, count: won?.count || 0, error: this.outcome.error || null };
          if (won) {
            this._reveal(c, won.prize);
            this._showHud(won.prize, camera.aspect >= 1);
            if (won.prize.premium) setTimeout(() => sound('rare'), 250);
          }
          this.onPrize?.({ kind: 'capsule', ...this.result });
          this.onChange?.(this);
        }
        // the prize grows up out of the open capsule, with a spin that settles into a slow turn
        if (p) {
          p.userData.t = (p.userData.t || 0) + dt;
          const g = Math.min(1, p.userData.t / T.grow);
          p.position.y = p.userData.y0 + easeOut(g) * p.userData.rise;
          p.scale.setScalar(p.userData.size * Math.max(0.001, easeOutBack(g)));
          p.rotation.y += dt * (1.4 + 9 * (1 - easeOut(g)));
        }
        if (this.hud) this._placeHud(target, camera, dt);
      }
    }
  }

  // ---------------------------------------------------------------- the coins

  /** The tokens, made once: flat gold coins, each with a ridge round its rim. */
  _coins() {
    if (this.coins) return this.coins;
    const geo = new THREE.CylinderGeometry(0.015, 0.015, 0.0026, 24);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffc61a, emissive: 0x5a3c00, metalness: 0.55, roughness: 0.32 });
    this.coins = new THREE.Group();
    for (let i = 0; i < COINS; i++) this.coins.add(new THREE.Mesh(geo, mat));
    this.coins.visible = false;
    this.refs.machine.add(this.coins);
    return this.coins;
  }

  /**
   * Each coin in turn, from your hand: up from below the view (so it never just appears),
   * tumbling, to just in front of the slot, where it's turned flat to line up with it, then
   * pushed in (a clink) and gone.
   */
  _dropCoins(t0, camera) {
    const { size, machine } = this.refs;
    const slotY = size.standH + size.bodyH / 2 + 0.1;
    const slotZ = size.front + 0.013;
    const to = [0, slotY, slotZ + 0.05];
    // where each coin comes from: 30 cm in front of you, just under the bottom of the screen
    // (whatever its shape: a phone's view is much taller), in the machine's space
    if (!this.coinFrom) {
      const half = 0.3 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      this.coinFrom = [1, -1].map((side) => {
        const p = new THREE.Vector3(side * 0.025, -half * 1.15, -0.3).applyMatrix4(camera.matrixWorld);
        return machine.worldToLocal(p).toArray();
      });
    }
    this.coins.children.forEach((coin, i) => {
      const start = i * T.coinGap;
      const k = (this.t - start) / T.coin;
      coin.visible = k > 0 && k < 1;
      if (!coin.visible) return;
      // up (quick while it's below the screen, slowing as it comes up), a beat lined up at
      // the slot, then in
      const UP = 0.62;
      const HOLD = 0.77;
      if (k < UP) {
        // a curve from below the camera (off the bottom of the screen) up to the slot's mouth
        const a = easeOut(k / UP);
        const b = 1 - a;
        const from = this.coinFrom[i];
        const via = from.map((f, j) => (f + to[j]) / 2 + (j === 1 ? 0.03 : 0)); // (a slight arc)
        coin.position.set(...from.map((f, j) => b * b * f + 2 * b * a * via[j] + a * a * to[j]));
        // face up at you as it comes, turning flat (like the slot) before it's there
        coin.rotation.set(Math.min(1, b * 1.6) * 1.2, 0, b * 0.5);
      } else {
        const a = k < HOLD ? 0 : easeInOut((k - HOLD) / (1 - HOLD));
        coin.position.set(0, slotY, slotZ + 0.05 - a * 0.075);
        coin.rotation.set(0, 0, 0);
      }
      const clink = start + T.coin * 0.93;
      if (clink > t0 && clink <= this.t) sound('coin');
    });
  }


  // ---------------------------------------------------------------- the pile, tumbling

  /** Jostle the capsules still in the window: `amp` 0..1, the higher ones hopping most. */
  _shakePile(amp, t) {
    const { pile, capsuleMeshes } = this.refs;
    const low = pile[pile.length - 1]?.y ?? 0;
    for (let i = this.next; i < pile.length; i++) {
      const c = pile[i];
      const h = 0.4 + (c.y - low) / 0.09; // (0.4 at the bottom, about 1.4 on top)
      const ph = c.index * 1.618;
      _e.set(Math.sin(t * 9 + ph) * 0.5 * amp, Math.sin(t * 7 + ph * 2) * 0.6 * amp, Math.sin(t * 11 + ph) * 0.4 * amp);
      _m.copy(c.matrix).multiply(_r.makeRotationFromEuler(_e)); // (turned about its own centre)
      _m.elements[12] += Math.sin(t * 13 + ph) * 0.006 * amp * h;
      _m.elements[13] += Math.abs(Math.sin(t * 15 + ph * 3)) * 0.014 * amp * h;
      _m.elements[14] += Math.cos(t * 12 + ph) * 0.006 * amp * h;
      capsuleMeshes.tops.setMatrixAt(c.index, _m);
      capsuleMeshes.bottoms.setMatrixAt(c.index, _m);
    }
    capsuleMeshes.tops.instanceMatrix.needsUpdate = true;
    capsuleMeshes.bottoms.instanceMatrix.needsUpdate = true;
    this.shaken = true;
    // the rattle of plastic on plastic, now and then, as hard as it's shaking
    if (amp > 0.2 && Math.random() < amp * 0.25) sound('rattle');
  }

  /** Everything still in the window back where it rests. */
  _settlePile() {
    if (!this.shaken) return;
    const { pile, capsuleMeshes } = this.refs;
    for (let i = this.next; i < pile.length; i++) {
      capsuleMeshes.tops.setMatrixAt(pile[i].index, pile[i].matrix);
      capsuleMeshes.bottoms.setMatrixAt(pile[i].index, pile[i].matrix);
    }
    capsuleMeshes.tops.instanceMatrix.needsUpdate = true;
    capsuleMeshes.bottoms.instanceMatrix.needsUpdate = true;
    this.shaken = false;
  }

  // ---------------------------------------------------------------- the prize

  /** Put the prize's model in the opened capsule (it loads once, then it's instant). */
  _reveal(capsule, prize) {
    prizeModel(prize).then((model) => {
      if (!model || this.capsule !== capsule) return;
      // (about 3 cm, before the capsule's own 2.2× while it hovers in front of you)
      model.userData.size = prize.type === 'figurine' ? 0.05 : 0.048;
      // A figurine stands on its origin (its base), a sticker or pin is centred on it: so a
      // figurine rises up out of the bowl (the open bottom half, its rim at y -0.012) and
      // ends standing on the rim, where the others rise from the capsule's middle.
      if (prize.type === 'figurine') {
        // The lid swings up out of the way: high enough to clear the figurine's real top
        // (models come in shapes: a wide one is scaled shorter), with a gap so it never
        // looks as if the head pokes into it as the capsule turns.
        Object.assign(model.userData, { y0: -0.024, rise: 0.014 });
        const top = -0.01 + new THREE.Box3().setFromObject(model).max.y * model.userData.size;
        model.userData.lidLift = Math.max(0.05, top + LID_GAP + CAPSULE_R - 0.03);
      } else Object.assign(model.userData, { y0: 0.004, rise: 0.02, lidLift: 0.05 }); // (as they always were)
      model.userData.t = 0;
      model.scale.setScalar(0.001);
      capsule.userData.prize = model;
      capsule.add(model);
    });
  }

  /**
   * Under the open capsule: GOT IT! (RARE! for a premium) in thick 3D letters that pop up and
   * rock, so you see their depth, and the prize's name under it, flat.
   */
  _showHud(prize, wide) {
    this._clearHud();
    const rare = Boolean(prize.premium);
    const hud = new THREE.Group();
    const banner = new THREE.Group();
    const tex = toTexture(bannerCanvas(rare ? 'RARE!' : 'GOT IT!', rare));
    const w = wide ? 0.19 : 0.12; // (bigger on a computer's screen; a phone's is narrow)
    const h = (w * tex.image.height) / tex.image.width;
    const geo = new THREE.PlaneGeometry(w, h);
    // the back layers first (no depth test: drawn in this order, over the machine's glass)
    for (let i = BANNER_LAYERS; i >= 0; i--) {
      const face = i === 0;
      const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, depthTest: false, depthWrite: false, toneMapped: false, color: face ? 0xffffff : rare ? 0x6a2a7a : 0x8a4a00 });
      const layer = new THREE.Mesh(geo, mat);
      layer.position.z = -i * 0.0007;
      layer.renderOrder = 20 + BANNER_LAYERS - i;
      banner.add(layer);
    }
    banner.position.y = wide ? -0.092 : -0.082;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(wide ? 0.17 : 0.13, (wide ? 0.17 : 0.13) / 6.4),
      new THREE.MeshBasicMaterial({ map: toTexture(nameCanvas(prize.name)), transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    label.position.y = wide ? -0.13 : -0.112;
    label.renderOrder = 40;
    hud.add(banner, label);
    hud.userData = { banner, label, t: 0 };
    banner.scale.setScalar(0.001);
    this.refs.machine.add(hud);
    this.hud = hud;
  }

  /** The HUD follows the hovering capsule, facing the camera; the banner pops, then rocks. */
  _placeHud(target, camera, dt) {
    const hud = this.hud;
    const { banner, label } = hud.userData;
    const t = (hud.userData.t += dt);
    hud.position.copy(target);
    this.refs.machine.getWorldQuaternion(_q).invert().multiply(camera.quaternion);
    hud.quaternion.copy(_q);
    const pop = Math.min(1, Math.max(0, (t - 0.15) / 0.45));
    banner.scale.setScalar(Math.max(0.001, easeOutBack(pop)));
    banner.rotation.set(-0.25 + Math.sin(t * 1.7) * 0.08, Math.sin(t * 1.3) * 0.45 * Math.min(1, t), Math.sin(t * 2.1) * 0.04);
    label.material.opacity = Math.min(1, Math.max(0, (t - 0.5) / 0.4));
  }

  _clearHud() {
    const hud = this.hud;
    if (!hud) return;
    hud.removeFromParent();
    const seen = new Set();
    hud.traverse((o) => {
      for (const x of [o.geometry, o.material, o.material?.map]) if (x && !seen.has(x)) seen.add(x) && x.dispose();
    });
    this.hud = null;
  }

  /** Take the top capsule off this machine's pile and drop it into the flap. */
  dispense() {
    const { pile, capsuleMeshes } = this.refs;
    if (this.next >= pile.length) {
      // empty: an attendant refills it (free play, so it never runs dry)
      for (const c of pile) {
        capsuleMeshes.tops.setMatrixAt(c.index, c.matrix);
        capsuleMeshes.bottoms.setMatrixAt(c.index, c.matrix);
      }
      this.next = 0;
    }
    const cap = pile[this.next++];
    capsuleMeshes.tops.setMatrixAt(cap.index, HIDDEN);
    capsuleMeshes.bottoms.setMatrixAt(cap.index, HIDDEN);
    capsuleMeshes.tops.instanceMatrix.needsUpdate = true;
    capsuleMeshes.bottoms.instanceMatrix.needsUpdate = true;
    this.turns++;

    const r = CAPSULE_R;
    const group = new THREE.Group();
    const top = new THREE.Mesh(
      new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: cap.color, roughness: 0.25, side: THREE.DoubleSide }), // open halves show their inside
    );
    const bottom = new THREE.Mesh(
      new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.15, side: THREE.DoubleSide }),
    );
    group.add(top, bottom);
    group.userData = { top, bottom, color: cap.color };
    group.quaternion.copy(_q.setFromAxisAngle(_v.set(1, 0, 0), 0.4));
    this.refs.machine.add(group);
    this.capsule = group;
  }

  clearCapsule() {
    this._clearHud();
    const c = this.capsule;
    if (!c) return;
    c.parent?.remove(c);
    c.userData.prize?.removeFromParent(); // (it shares its model's parts: those stay)
    c.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.capsule = null;
  }
}

/** GOT IT! / RARE!: chunky letters with a dark outline (its stacked copies are the sides). */
function bannerCanvas(text, rare) {
  const s = 4;
  const c = makeCanvas(150 * s, 40 * s);
  const ctx = c.getContext('2d');
  ctx.font = `${30 * s}px ${FONT.bungee}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const x = c.width / 2;
  const y = c.height / 2 + 2 * s;
  ctx.lineWidth = 7 * s;
  ctx.strokeStyle = '#1a1030';
  ctx.strokeText(text, x, y, c.width - 10 * s);
  const g = ctx.createLinearGradient(0, y - 14 * s, 0, y + 14 * s);
  g.addColorStop(0, rare ? '#fff2ff' : '#fff6c8');
  g.addColorStop(0.5, rare ? BRAND.magenta : BRAND.yellow);
  g.addColorStop(1, rare ? '#a23cff' : '#ff8a00');
  ctx.fillStyle = g;
  ctx.fillText(text, x, y, c.width - 10 * s);
  return c;
}

/** The prize's name, flat: white on a dark pill. */
function nameCanvas(name) {
  const s = 4;
  const c = makeCanvas(160 * s, 25 * s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(14, 10, 34, 0.82)';
  ctx.beginPath();
  ctx.roundRect(2 * s, 2 * s, c.width - 4 * s, c.height - 4 * s, 10 * s);
  ctx.fill();
  ctx.font = `${12 * s}px ${FONT.righteous}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, c.width / 2, c.height / 2 + s, c.width - 16 * s);
  return c;
}
