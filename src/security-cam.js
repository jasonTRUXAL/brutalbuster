// The security monitor on the counter (EXPLORATORY MOCK-UP: see docs/presence.md): a steel
// CCTV monitor on a four-camera switcher, where the tabletop tree goes in winter (the tree
// moves to the counter's front end). It shows the store's own cameras, in the store only:
// the sales floor, the lounge, Streams and Extras. A camera in each room's corner, up by
// the ceiling, really renders the room (other customers and all) into a small picture,
// which the screen turns into security footage: black and white, grain, a fish-eye lens,
// scanlines, a rolling hum bar, a torn line now and then, and the VCR's on-screen text
// (camera, REC, the date and time, the store's head count).
//
// The switcher's buttons pick a camera (1-4) or all four at once (QUAD); pressing the lit
// one again goes back to cycling through them. The feed is only drawn while the screen's in
// view and you're near (FAR), one camera at a time, 5 times a second (QUAD: the four take
// turns, twice as often): one extra pass over a room, at 384×288. The outside isn't drawn
// in it: the windows are blown out, white by day, as cheap cameras had them (`hide`).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas } from './util.js';
import { FONT } from './fonts.js';
import { DIM } from './config.js';

const W = 384;
const H = 288;
const FAR = 7; // metres: past this the feed stops
const FPS = 5; // (choppy, as time-lapse security recorders were: and the sales floor from up in its corner is ~180 draw calls a picture)
const HOLD = 6; // seconds on each camera while cycling
const BUTTONS = ['1', '2', '3', '4', 'QUAD'];
const SIT = 0.035; // metres the monitor's lowered by, onto the switcher
const LIGHT = { top: 1, side: 0.78, front: 0.9, bottom: 0.55 };

function box(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const n = g.attributes.normal;
  const c = new THREE.Color(color);
  const cols = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const k = n.getY(i) > 0.5 ? LIGHT.top : n.getY(i) < -0.5 ? LIGHT.bottom : Math.abs(n.getZ(i)) > 0.5 ? LIGHT.front : LIGHT.side;
    cols.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.deleteAttribute('uv');
  return g;
}

// the picture: the camera's view turned into worn-out security footage
const SCREEN_VERT = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SCREEN_FRAG = `uniform sampler2D feed;
uniform sampler2D overlay;
uniform float time;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 c = vUv - 0.5;
  vec2 uv = 0.5 + c * (0.92 + 0.22 * dot(c, c)); // the fish-eye lens
  float line = floor(uv.y * 288.0);
  float tear = step(0.985, hash(vec2(floor(time * 3.0), 7.0))) * step(abs(uv.y - fract(time * 0.7)), 0.04);
  uv.x += (hash(vec2(line, floor(time * 14.0))) - 0.5) * 0.004 + tear * 0.03;
  vec3 src = texture2D(feed, uv).rgb;
  float g = dot(src, vec3(0.299, 0.587, 0.114));
  g = clamp(pow(g, 0.8) * 1.25 - 0.03, 0.0, 1.0); // a cheap camera: blown highlights, muddy shadows
  g += (hash(uv * vec2(384.0, 288.0) + fract(time) * 91.0) - 0.5) * 0.16; // grain
  g *= 0.8 + 0.2 * sin(uv.y * 288.0 * 3.14159); // scanlines
  g *= 0.9 + 0.1 * sin((uv.y + time * 0.13) * 6.2832); // the hum bar, rolling up the screen
  g *= smoothstep(0.78, 0.28, length(c * vec2(1.0, 0.85))); // the tube's dark corners
  vec3 col = g * vec3(0.84, 0.94, 0.9);
  vec4 ov = texture2D(overlay, vUv);
  col = mix(col, ov.rgb, ov.a);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) col = vec3(0.0);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class SecurityMonitor {
  /** `hide`: what's left out of the feed (the outside); `phase()`: the time of day. */
  constructor(plan, { hide = [], phase = () => 'day' } = {}) {
    this.plan = plan;
    this.hide = hide;
    this.phase = phase;
    this.cell = 0; // (QUAD: whose turn it is)
    this.frustum = new THREE.Frustum();
    this.sphere = new THREE.Sphere();
    this.pv = new THREE.Matrix4();
    this.time = 0;
    this.clock = 0;
    this.due = false;
    this.mode = 'auto'; // 'auto' (cycling), 0-3 (one camera) or 'quad'
    this.total = 0;
    this.pressed = -1;
    this.pressTime = 0;

    // the cameras: up in a corner of each room, looking across it
    const room = (id) => plan.rooms.find((r) => r.id === id);
    this.cams = [
      ['SALES FLOOR', room('main')],
      ['LOUNGE', room('lounge')],
      ['STREAMS', room('streams')],
      ['EXTRAS', room('extras')],
    ].filter(([, r]) => r).map(([name, r]) => {
      const cam = new THREE.PerspectiveCamera(78, W / H, 0.1, 60);
      cam.position.set(r.x1 - 0.25, DIM.CEILING - 0.2, r.z0 + 0.25);
      cam.lookAt((r.x0 + r.x1) / 2 - (r.x1 - r.x0) * 0.1, 0.4, (r.z0 + r.z1) / 2 + (r.z1 - r.z0) * 0.12);
      return { name, room: r.id, cam };
    });
    this.target = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true });
    this.target.texture.colorSpace = THREE.LinearSRGBColorSpace;

    // the on-screen text, drawn on a canvas twice a second
    this.overlay = makeCanvas(W, H);
    this.octx = this.overlay.getContext('2d');
    this.overlayTex = new THREE.CanvasTexture(this.overlay);
    this.overlayTex.colorSpace = THREE.SRGBColorSpace;
    this.screenMat = new THREE.ShaderMaterial({
      uniforms: { feed: { value: this.target.texture }, overlay: { value: this.overlayTex }, time: { value: 0 } },
      vertexShader: SCREEN_VERT,
      fragmentShader: SCREEN_FRAG,
    });

    // ---- the set, built facing +z, then turned to face the shop floor and the till
    const { counter, W: width } = plan;
    this.group = new THREE.Group();
    this.group.name = 'security monitor';
    this.group.position.set((counter.x + width / 2) / 2, 1.04, counter.zMin + 0.3);
    this.group.rotation.y = -Math.PI * 0.75; // (half towards the till, half towards the aisle behind)
    const steel = 0x55575e;
    const dark = 0x26272b;
    const parts = [
      // the switcher: a sloped desk unit, its five big buttons on top
      box(0.5, 0.07, 0.42, 0, 0.035, -0.01, dark),
      box(0.5, 0.01, 0.43, 0, 0.071, -0.01, 0x34353a),
      box(0.4, 0.022, 0.01, 0, 0.042, 0.2055, 0x7a6a3a), // (a brass strip along the front, for the labels)
      // the monitor: a steel cabinet with a deep bezel, a tube behind
      // (no two faces in one plane, or a few mm apart: they fought, and the dark greys flickered)
      box(0.48, 0.4, 0.375, 0, 0.31, -0.0725, steel),
      box(0.488, 0.408, 0.03, 0, 0.31, 0.13, 0x3c3e44),
      box(0.36, 0.29, 0.016, -0.045, 0.32, 0.14, 0x101012), // (the screen's recess)
      box(0.3, 0.3, 0.2, 0, 0.29, -0.34, steel),
      box(0.07, 0.29, 0.01, 0.185, 0.32, 0.146, 0x2e3034), // the control strip
      box(0.035, 0.012, 0.012, 0.185, 0.17, 0.152, 0xc8281e), // the power light
    ];
    for (let i = 0; i < 7; i++) parts.push(box(0.025, 0.012, 0.22, -0.15 + i * 0.05, 0.512, -0.09, 0x1c1c1e)); // vents
    for (const y of [0.4, 0.32, 0.24]) parts.push(box(0.03, 0.03, 0.03, 0.185, y, 0.162, 0x9a9690)); // knobs
    for (const g of parts.slice(3)) g.translate(0, -SIT, 0); // (the monitor sits down on the low switcher)
    const body = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.255), this.screenMat);
    screen.position.set(-0.045, 0.32 - SIT, 0.156);
    // the buttons (instanced, so a press can sink one) and the lamp behind each
    this.buttons = new THREE.InstancedMesh(mergeGeometries([box(0.05, 0.022, 0.04, 0, 0, 0, 0xffffff), box(0.04, 0.005, 0.03, 0, 0.012, 0, 0xe8e8e8)]), new THREE.MeshBasicMaterial({ vertexColors: true }), BUTTONS.length);
    this.lamps = new THREE.InstancedMesh(box(0.016, 0.01, 0.012, 0, 0, 0, 0xffffff), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), BUTTONS.length);
    this.buttonAt = BUTTONS.map((_, i) => new THREE.Vector3(-0.16 + i * 0.08, 0.083, 0.165));
    const cream = new THREE.Color(0x5a5a60);
    const red = new THREE.Color(0x7a2a24);
    BUTTONS.forEach((_, i) => this.buttons.setColorAt(i, i === 4 ? red : cream));
    // the numbers, on a strip along the front
    const label = makeCanvas(512, 32);
    const lc = label.getContext('2d');
    lc.fillStyle = '#1a1408';
    lc.font = `bold 24px ${FONT.vt}`;
    lc.textAlign = 'center';
    lc.textBaseline = 'middle';
    BUTTONS.forEach((b, i) => lc.fillText(b, 256 + ((-0.16 + i * 0.08) / 0.4) * 512, 17));
    const labelTex = new THREE.CanvasTexture(label);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.022), new THREE.MeshBasicMaterial({ map: labelTex, transparent: true }));
    strip.position.set(0, 0.042, 0.215);
    strip.material.userData.decal = true;
    // a maker's plate under the screen
    const plate = makeCanvas(256, 32);
    const pc = plate.getContext('2d');
    pc.fillStyle = '#c8c2b2';
    pc.font = `bold 22px ${FONT.vt}`;
    pc.textBaseline = 'middle';
    pc.fillText('SENTRY-VISION  CCTV  9"', 8, 17);
    const plateTex = new THREE.CanvasTexture(plate);
    plateTex.colorSpace = THREE.SRGBColorSpace;
    const name = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.025), new THREE.MeshBasicMaterial({ map: plateTex, transparent: true }));
    name.position.set(-0.11, 0.155 - SIT, 0.152);
    name.material.userData.decal = true;
    this.group.add(body, screen, this.buttons, this.lamps, strip, name);
    this.screen = screen;
    this.boxes = BUTTONS.map(() => new THREE.Box3());
    this.placeButtons();
    this.position = screen.getWorldPosition(new THREE.Vector3());
  }

  /** The button lit (and the camera showing), as an index into BUTTONS. */
  get lit() {
    return this.mode === 'quad' ? 4 : this.mode === 'auto' ? -1 : this.mode;
  }

  get showing() {
    return this.mode === 'auto' ? Math.floor(this.time / HOLD) % this.cams.length : this.mode;
  }

  /** The rooms the feed shows now (so the people in them are drawn for it). */
  rooms() {
    return this.mode === 'quad' ? this.cams.map((c) => c.room) : [this.cams[this.showing].room];
  }

  label(i) {
    return i === 4 ? 'All cameras' : `Camera ${i + 1}: ${this.cams[i]?.name.toLowerCase() || ''}`;
  }

  press(i) {
    const k = i === 4 ? 'quad' : i;
    this.mode = this.mode === k ? 'auto' : k;
    this.pressed = i;
    this.pressTime = 0;
    this.drawOverlay(true);
  }

  placeButtons() {
    const m = new THREE.Matrix4();
    const off = new THREE.Color(0x3a1410);
    const on = new THREE.Color(0xff3a22);
    this.group.updateMatrixWorld(true);
    this.buttonAt.forEach((p, i) => {
      const sink = i === this.pressed && this.pressTime < 0.18 ? -0.01 : i === this.lit ? -0.006 : 0;
      m.makeTranslation(p.x, p.y + sink, p.z);
      this.buttons.setMatrixAt(i, m);
      m.makeTranslation(p.x, p.y - 0.004, p.z - 0.04);
      this.lamps.setMatrixAt(i, m);
      this.lamps.setColorAt(i, i === this.lit ? on : off);
      this.boxes[i].setFromCenterAndSize(p.clone().applyMatrix4(this.group.matrixWorld), new THREE.Vector3(0.075, 0.06, 0.08));
    });
    this.buttons.instanceMatrix.needsUpdate = true;
    this.lamps.instanceMatrix.needsUpdate = true;
    this.lamps.instanceColor.needsUpdate = true;
  }

  /** The button the ray's on, within `far` metres: { index, distance }, or null. */
  pick(ray, far) {
    let best = null;
    const hit = new THREE.Vector3();
    this.boxes.forEach((b, index) => {
      if (!ray.intersectBox(b, hit)) return;
      const distance = hit.distanceTo(ray.origin);
      if (distance <= far && (!best || distance < best.distance)) best = { index, distance };
    });
    return best;
  }

  update(dt, camera, total) {
    this.time += dt;
    this.pressTime += dt;
    this.total = total;
    this.screenMat.uniforms.time.value = this.time;
    this.placeButtons();
    this.clock += dt;
    // near, and the screen in view
    let near = camera.position.distanceTo(this.position) < FAR;
    if (near) {
      this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      near = this.frustum.intersectsSphere(this.sphere.set(this.position, 0.3));
    }
    // (due until it's drawn: a frame can hold more than one step of the simulation)
    if (near && this.clock >= 1 / (this.mode === 'quad' ? FPS * 2 : FPS)) {
      this.due = true;
      this.clock = 0;
    }
    if (near && Math.floor(this.time * 2) !== this.overlayTick) {
      this.overlayTick = Math.floor(this.time * 2);
      this.drawOverlay();
    }
  }

  /** Draws the feed (before the frame: the room culling is set for each camera, then put back). */
  render(renderer, scene, culling) {
    this.due = false;
    const was = renderer.getRenderTarget();
    this.target.scissorTest = true; // (a render target keeps its own scissor and viewport)
    // one camera a time: in QUAD, the next quarter's turn
    const i = (this.cell = (this.cell + 1) % this.cams.length);
    const views = this.mode === 'quad' ? [[this.cams[i], (i % 2) * W / 2, (1 - Math.floor(i / 2)) * H / 2, W / 2, H / 2]] : [[this.cams[this.showing], 0, 0, W, H]];
    // the outside left out: the windows blown out, white by day
    const shown = this.hide.map((o) => o.visible);
    for (const o of this.hide) o.visible = false;
    const bg = scene.background;
    scene.background = (this._bg ??= new THREE.Color()).set(this.phase() === 'night' ? 0x07070a : this.phase() === 'day' ? 0xe4e8e8 : 0x9a9c9e);
    for (const [c, x, y, w, h] of views) {
      this.target.viewport.set(x, y, w, h);
      this.target.scissor.set(x, y, w, h);
      renderer.setRenderTarget(this.target); // (which is when they're read)
      c.cam.aspect = w / h;
      c.cam.updateProjectionMatrix();
      // its own room only (the sales floor's camera sees every doorway, and the rooms
      // through them would triple its draw calls: a security camera's picture stops there)
      for (const [room, objects] of culling.byRoom) for (const o of objects) o.visible = room === c.room;
      culling.visible = new Set([c.room]);
      renderer.clear();
      renderer.render(scene, c.cam);
    }
    scene.background = bg;
    this.hide.forEach((o, k) => (o.visible = shown[k]));
    renderer.setRenderTarget(was);
  }

  /** The VCR's on-screen text: white with a black edge, as security tapes had it. */
  drawOverlay() {
    const c = this.octx;
    c.clearRect(0, 0, W, H);
    c.font = `26px ${FONT.vt}`;
    c.textBaseline = 'top';
    c.lineWidth = 4;
    c.lineJoin = 'round';
    const text = (s, x, y, align = 'left', size = 26) => {
      c.font = `${size}px ${FONT.vt}`;
      c.textAlign = align;
      c.strokeStyle = 'rgba(0,0,0,.85)';
      c.strokeText(s, x, y);
      c.fillStyle = '#f4f4ee';
      c.fillText(s, x, y);
    };
    if (this.mode === 'quad') {
      c.fillStyle = 'rgba(0,0,0,.9)';
      c.fillRect(W / 2 - 1, 0, 2, H);
      c.fillRect(0, H / 2 - 1, W, 2);
      this.cams.forEach((cam, i) => text(`${i + 1} ${cam.name}`, (i % 2) * (W / 2) + 10, Math.floor(i / 2) * (H / 2) + 8, 'left', 20));
    } else {
      const k = this.showing;
      text(`CAM 0${k + 1}`, 14, 12);
      text(this.cams[k].name, 14, 36, 'left', 20);
      if (this.mode === 'auto') text('SEQ', 14, 58, 'left', 18);
    }
    if (Math.floor(this.time * 2) % 2) {
      c.fillStyle = '#ff3020';
      c.beginPath();
      c.arc(W - 78, this.mode === 'quad' ? H / 2 + 20 : 25, 7, 0, Math.PI * 2);
      c.fill();
    }
    const top = this.mode === 'quad' ? H / 2 + 8 : 12;
    text('REC', W - 14, top, 'right');
    text('SP', W - 14, top + 24, 'right', 18);
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const mon = d.toLocaleString('en-US', { month: 'short' }).toUpperCase();
    const h12 = d.getHours() % 12 || 12;
    c.textBaseline = 'bottom';
    text(`${mon} ${two(d.getDate())} ${d.getFullYear()}`, 14, H - 32, 'left', 22);
    text(`${two(h12)}:${two(d.getMinutes())}:${two(d.getSeconds())} ${d.getHours() < 12 ? 'AM' : 'PM'}`, 14, H - 10, 'left', 22);
    text(`CUSTOMERS ${String(Math.min(9999, this.total)).padStart(4, '0')}`, W - 14, H - 10, 'right', 22);
    this.overlayTex.needsUpdate = true;
  }
}
