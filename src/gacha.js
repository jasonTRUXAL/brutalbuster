// Playing a capsule-toy machine: pay, the crank turns a full circle, a capsule drops out
// of the prize flap, floats up in front of you and splits open, and your prize rises out
// of it. Which prize is decided as you turn the crank (the arcade's `play` hook: the
// server, for a member), and it's waited for, if it isn't in yet, before the capsule opens.
import * as THREE from 'three';
import { easeInOut, easeOut } from './util.js';
import { prizeModel } from './prize-models.js';

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const T = { turn: 1.1, drop: 0.5, rise: 0.55, open: 0.5 };
const COLOR_NAMES = {
  '#ff3b3b': 'Red', '#ffb000': 'Orange', '#3ddc84': 'Green', '#29b6f6': 'Blue',
  '#b388ff': 'Purple', '#ff4fa3': 'Pink', '#ff7a00': 'Tangerine', '#ffe14d': 'Yellow',
};
const CAPSULE_R = 0.024;
const LID_GAP = 0.02; // between the prize's top and the open lid's rim, in the capsule's space
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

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
    this.state = 'idle'; // idle | turning | dropping | rising | opening | done
    this.t = 0;
    this.next = 0; // index into the pile of the next capsule to come out
    this.capsule = null;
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

  /** Turn the crank (ignored while a capsule is still on its way). */
  turn() {
    if (this.busy) return false;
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
    this.state = 'turning';
    this.t = 0;
    this.onChange?.(this);
    return true;
  }

  /** Space / Enter while playing (or the panel's button). */
  primary(down) {
    if (down) this.turn();
  }

  exit() {
    this.clearCapsule();
    this.refs.crank.rotation.z = 0;
    this.state = 'idle';
    this.result = null;
  }

  update(dt, camera) {
    if (this.state === 'idle') return;
    this.t += dt;
    const { crank, size } = this.refs;
    const front = size.front;
    const flapY = size.standH + 0.05;

    if (this.state === 'turning') {
      const k = Math.min(1, this.t / T.turn);
      // a ratchety turn: eases through four quarter clicks
      crank.rotation.z = -(Math.floor(k * 4) + easeInOut((k * 4) % 1)) * (Math.PI / 2);
      if (k >= 1) {
        crank.rotation.z = 0;
        this.dispense();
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
    } else if (this.state === 'rising' || this.state === 'opening' || this.state === 'done') {
      // hover the capsule in front of the camera (expressed in the machine's space)
      const c = this.capsule;
      camera.getWorldDirection(_v);
      const target = this.refs.machine.worldToLocal(camera.position.clone().addScaledVector(_v, 0.3).add(new THREE.Vector3(0, -0.035, 0)));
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
        const k = this.state === 'opening' ? easeOut(Math.min(1, this.t / T.open)) : 1;
        const { top, bottom, glow } = c.userData;
        // (once the prize is out, the lid swings right up out of its way)
        const lift = c.userData.prize ? Math.min(1, (c.userData.prize.userData.t || 0) / 0.5) : 0;
        top.position.y = k * 0.03 + lift * (c.userData.prize?.userData.lidLift ?? 0.05);
        top.position.z = -lift * 0.03;
        top.rotation.x = -k * 0.6 - lift * 0.9;
        bottom.position.y = -k * 0.012;
        // (the glow gives way to the prize once it's out)
        glow.scale.setScalar(c.userData.prize ? Math.max(0.001, glow.scale.x - dt * 3) : 0.2 + k * (0.9 + Math.sin(this.t * 6) * 0.08));
        // (opens once the prize is known: the server's answer, for a member)
        if (this.state === 'opening' && this.t >= T.open && this.outcome) {
          this.state = 'done';
          const won = this.outcome.prize ? this.outcome : null;
          this.result = { machine: this.title, color: c.userData.color, colorName: COLOR_NAMES[c.userData.color] || 'Mystery', turn: this.turns, prize: won?.prize || null, count: won?.count || 0, error: this.outcome.error || null };
          if (won) this._reveal(c, won.prize);
          this.onPrize?.({ kind: 'capsule', ...this.result });
          this.onChange?.(this);
        }
        // the prize rises out of the open capsule and turns
        const p = c.userData.prize;
        if (p) {
          p.userData.t = (p.userData.t || 0) + dt;
          const k2 = easeOut(Math.min(1, p.userData.t / 0.6));
          p.position.y = p.userData.y0 + k2 * p.userData.rise;
          p.scale.setScalar(p.userData.size * (0.3 + 0.7 * k2));
          p.rotation.y += dt * 1.6;
        }
      }
    }
  }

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
      model.scale.setScalar(0.001);
      capsule.userData.prize = model;
      capsule.add(model);
    });
  }

  /** Take the top capsule off this machine's pile and drop it into the flap. */
  dispense() {
    const { pile, capsuleMeshes } = this.refs;
    let restocked = false;
    if (this.next >= pile.length) {
      // empty: an attendant refills it (free play, so it never runs dry)
      for (const c of pile) {
        capsuleMeshes.tops.setMatrixAt(c.index, c.matrix);
        capsuleMeshes.bottoms.setMatrixAt(c.index, c.matrix);
      }
      this.next = 0;
      restocked = true;
    }
    const cap = pile[this.next++];
    capsuleMeshes.tops.setMatrixAt(cap.index, HIDDEN);
    capsuleMeshes.bottoms.setMatrixAt(cap.index, HIDDEN);
    capsuleMeshes.tops.instanceMatrix.needsUpdate = true;
    capsuleMeshes.bottoms.instanceMatrix.needsUpdate = true;
    this.turns++;
    this.restocked = restocked;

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
    const glow = new THREE.Mesh(new THREE.SphereGeometry(r * 0.55, 16, 10), new THREE.MeshBasicMaterial({ color: 0xfff1b0, toneMapped: false }));
    glow.scale.setScalar(0.2);
    group.add(top, bottom, glow);
    group.userData = { top, bottom, glow, color: cap.color };
    group.quaternion.copy(_q.setFromAxisAngle(_v.set(1, 0, 0), 0.4));
    this.refs.machine.add(group);
    this.capsule = group;
  }

  clearCapsule() {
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
