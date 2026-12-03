// Turning your head while you sit (a lounge couch, your car's free look, the drive-in): a
// direction to face (`centre()`, the screen or the road ahead) and how far you've turned from
// it, dragged round within the reach of a seated head. Shared by CarSeat and the theater.
import * as THREE from 'three';

const SPEED = 0.0035; // radians per pixel dragged
/** How far you can turn from the centre (radians): left / right, up, down. */
export const HEAD = {
  seat: { yaw: 1.4, up: 0.6, down: 0.8 }, // about 80° each way, 35° up, 45° down: a head turned on a still body
  car: { yaw: 2.0, up: 0.6, down: 0.9 }, // a little more in your car: a look over your shoulder at the back seat
};
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class HeadLook {
  constructor() {
    this.base = null; // the centre ({ yaw, pitch }), once you're sat down
    this.limits = HEAD.seat;
    this.yaw = 0;
    this.pitch = 0;
  }

  /** Sat down facing `quat`: that's the centre, and you're looking straight at it. */
  centre(quat, limits = HEAD.seat) {
    _e.setFromQuaternion(quat, 'YXZ');
    this.base = { yaw: _e.y, pitch: _e.x };
    this.limits = limits;
    this.yaw = 0;
    this.pitch = 0;
  }

  /** Getting up (or moving to another view): stop steering the camera. */
  clear() {
    this.base = null;
  }

  /** Turn by a drag of dx, dy pixels. */
  turn(dx, dy) {
    if (!this.base) return;
    const l = this.limits;
    this.yaw = clamp(this.yaw - dx * SPEED, -l.yaw, l.yaw);
    // (and never past straight up or down, whatever the centre's pitch)
    const lo = Math.max(-l.down, -1.45 - this.base.pitch);
    const hi = Math.min(l.up, 1.45 - this.base.pitch);
    this.pitch = clamp(this.pitch - dy * SPEED, lo, hi);
  }

  /** Point the camera where you're looking (nothing until you're sat down). */
  apply(camera) {
    if (this.base) camera.quaternion.setFromEuler(_e.set(this.base.pitch + this.pitch, this.base.yaw + this.yaw, 0, 'YXZ'));
  }
}
