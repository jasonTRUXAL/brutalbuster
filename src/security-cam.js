// The security monitor on the counter (EXPLORATORY MOCK-UP: see docs/presence.md): a little
// CRT by the register cycling through grainy top-down "camera" views of the store, every
// other customer a blip, and the store's head count along the bottom. It shows where
// everyone is without putting anything in the aisles.
import * as THREE from 'three';
import { makeCanvas, rng } from './util.js';
import { FONT } from './fonts.js';
import { CanvasTarget } from './textures.js';

const W = 320;
const H = 240;
const HOLD = 5; // seconds on each camera
const FAR = 9; // metres: past this it stops repainting

export class SecurityMonitor {
  constructor(plan, register) {
    this.plan = plan;
    this.canvas = makeCanvas(W, H);
    this.ctx = this.canvas.getContext('2d');
    this.target = new CanvasTarget(this.canvas, { anisotropy: 1 });
    this.noise = rng(1993);
    this.time = 0;
    this.paintClock = 0;
    this.people = [];
    this.total = 0;
    const room = (id) => plan.rooms.find((r) => r.id === id);
    const o = plan.outside;
    this.cams = [
      { name: 'SALES FLOOR', ...room('main') },
      { name: 'LOUNGE', ...room('lounge') },
      { name: 'STREAMS', ...room('streams') },
      { name: 'EXTRAS', ...room('extras') },
      { name: 'PARKING LOT', x0: -24, x1: 24, z0: o.z0, z1: o.z0 + 30 },
    ].filter((c) => c.x0 != null);

    // the set: a beige monitor on the counter by the register, facing the customer side
    this.group = new THREE.Group();
    this.group.name = 'security monitor';
    const x = register.x + 0.02;
    const z = register.z + 0.78;
    const y = 1.04;
    const beige = new THREE.MeshBasicMaterial({ color: 0xbdb6a2 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x2a2a2e });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.46), beige);
    body.position.set(x, y + 0.2, z);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.3), beige);
    back.position.set(x + 0.28, y + 0.18, z);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.31, 0.4), dark);
    bezel.position.set(x - 0.205, y + 0.205, z);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.27), new THREE.MeshBasicMaterial({ map: this.target.texture }));
    screen.rotation.y = -Math.PI / 2;
    screen.position.set(x - 0.212, y + 0.21, z);
    screen.material.userData.decal = true;
    this.group.add(body, back, bezel, screen);
    this.position = screen.position.clone();
  }

  /** `people`: [{ x, z, yaw }] where everyone is now; `total`: the store's head count. */
  update(dt, camera, people, total) {
    this.time += dt;
    this.paintClock += dt;
    if (this.paintClock < 1 / 8 || camera.position.distanceTo(this.position) > FAR) return;
    this.paintClock = 0;
    this.people = people;
    this.total = total;
    this.paint();
    this.target.update();
  }

  paint() {
    const c = this.ctx;
    const k = Math.floor(this.time / HOLD) % this.cams.length;
    const cam = this.cams[k];
    const switching = this.time % HOLD < 0.25; // (a burst of static between cameras)
    c.fillStyle = '#0c140e';
    c.fillRect(0, 0, W, H);
    // the camera's view, fitted to the screen (a bird's-eye floor plan, as if from the ceiling)
    const pad = 10;
    const sx = (W - pad * 2) / (cam.x1 - cam.x0);
    const sz = (H - 56) / (cam.z1 - cam.z0);
    const s = Math.min(sx, sz);
    const ox = (W - (cam.x1 - cam.x0) * s) / 2 - cam.x0 * s;
    const oz = 28 + (H - 56 - (cam.z1 - cam.z0) * s) / 2 - cam.z0 * s;
    const X = (x) => ox + x * s;
    const Z = (z) => oz + z * s;
    if (!switching) {
      c.fillStyle = '#16261a';
      c.fillRect(X(cam.x0), Z(cam.z0), (cam.x1 - cam.x0) * s, (cam.z1 - cam.z0) * s);
      // shelves, counters, couches: everything solid, in the view
      c.fillStyle = '#3c5a42';
      for (const b of this.plan.colliders) {
        const x0 = Math.max(b.minX, cam.x0), x1 = Math.min(b.maxX, cam.x1);
        const z0 = Math.max(b.minZ, cam.z0), z1 = Math.min(b.maxZ, cam.z1);
        if (x1 > x0 && z1 > z0) c.fillRect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
      }
      c.strokeStyle = '#6f9a76';
      c.lineWidth = 1.5;
      c.strokeRect(X(cam.x0), Z(cam.z0), (cam.x1 - cam.x0) * s, (cam.z1 - cam.z0) * s);
      // the customers: bright blips with a tick for the way they face
      let inView = 0;
      for (const p of this.people) {
        if (p.x < cam.x0 || p.x > cam.x1 || p.z < cam.z0 || p.z > cam.z1) continue;
        inView++;
        const px = X(p.x), pz = Z(p.z);
        c.fillStyle = 'rgba(190,255,190,.25)';
        c.beginPath();
        c.arc(px, pz, 8, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#d8ffd8';
        c.beginPath();
        c.arc(px, pz, 4, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#d8ffd8';
        c.beginPath();
        c.moveTo(px, pz);
        c.lineTo(px + Math.sin(p.yaw) * 8, pz + Math.cos(p.yaw) * 8);
        c.stroke();
      }
      this.inView = inView;
    }
    // grain, scanlines and the rolling bar of a cheap CCTV camera
    const r = this.noise;
    c.fillStyle = 'rgba(200,255,200,.06)';
    for (let i = 0; i < (switching ? 2500 : 300); i++) c.fillRect(r() * W, r() * H, 1 + r() * 2, 1);
    c.fillStyle = 'rgba(0,0,0,.25)';
    for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1);
    const bar = ((this.time * 30) % (H + 60)) - 60;
    c.fillStyle = 'rgba(200,255,200,.05)';
    c.fillRect(0, bar, W, 40);
    // the on-screen text
    c.fillStyle = '#c8f0c8';
    c.font = `22px ${FONT.vt}`;
    c.textBaseline = 'top';
    c.fillText(`CAM ${k + 1}  ${cam.name}`, 10, 6);
    if (Math.floor(this.time * 1.5) % 2) {
      c.fillStyle = '#ff5040';
      c.beginPath();
      c.arc(W - 50, 16, 5, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#c8f0c8';
    c.fillText('REC', W - 40, 6);
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    c.textBaseline = 'bottom';
    c.fillText(`${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, 10, H - 4);
    c.textAlign = 'right';
    c.fillText(`CUSTOMERS ${String(this.total).padStart(3, '0')}`, W - 10, H - 4);
    c.textAlign = 'left';
  }
}
