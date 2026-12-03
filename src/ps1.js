// PS1 Mode: an optional look that draws the store like a mid-90s console game.
// The world is rendered into a 240-pixel-high picture (240 wide on a portrait phone)
// and blown up with hard pixel edges.
// Vertices snap to that pixel grid (the wobble), textures are mapped without
// perspective correction (the warp) and are shrunk and point-sampled, and every
// pixel is dithered down to 15-bit colour the way the PlayStation wrote its
// framebuffer. Distance fog stands in for the short draw distance.
//
// Snapping shifts each polygon by up to half a pixel, which is enough for a sign to
// sink into the board a few mm behind it. Materials flagged `userData.decal = true`
// (and the thumbnails, which are decals too) get a small depth offset while it's on.
// A decal laid on another decal (a poster on its lit panel) sets `userData.decal = 2`,
// for twice the offset. The offset grows with how steeply a surface is seen, so paint on
// the ground isn't a decal: it's drawn straight after the ground, without a depth test
// (the road paint in outside.js).
//
// The video thumbnails are the exception. Materials flagged
// `userData.thumbnail = true` (the counter TV, the radio's display) keep their full-size
// textures and are drawn a second time at full resolution, depth-tested against the
// low-res picture, so they stay recognisable while the store around them goes polygonal.
// A box's sleeve (the shelves' covers and box sets, the held tape's front and back, the
// posters and the standee) is flagged `userData.thumbnail = 'masked'`: only the video's
// picture on it is drawn again sharp, and its design (background, title, logos, stickers)
// stays as the low-res pass drew it. Where the picture is comes in the texture's alpha,
// painted by covers.js (maskedSleeve): 1 over the picture, a step less over the design.
//
// Every material has the PS1 shader from the start, and shared uniforms switch the
// effects, so HD and SD run the same shaders with everything disabled. The fog stays set
// too (out of reach outside PS1 Mode), because adding or removing it changes every
// shader. Only the low-res pass's versions (three builds others for a render target) are
// left, and main.js compiles those in the background after the load.
import * as THREE from 'three';
import { makeCanvas } from './util.js';

export const PS1 = {
  LINES: 240, // pixels along the screen's shorter side, like the PS1's 240 lines
  TEX_TEXELS: 256 * 128, // texel budget per texture (aspect ratio kept), a typical PS1 page
  TEX_MAX: 1024, // longest side of a shrunk texture
  TEX_MIN: 48, // shortest side kept, so sign lettering stays readable
  FOG: { color: 0x0b0a1c, near: 8, far: 36 },
};

// Shared by every patched material. Values change per pass; three re-uploads them
// on each render() call.
const BLANK = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
BLANK.needsUpdate = true;
const U = {
  uPsSnap: { value: new THREE.Vector2() }, // low-res grid in pixels; 0 = no snapping
  uPsAffine: { value: 0 }, // 1 = affine (PS1) texture mapping
  uPsOut: { value: 0 }, // 1 while drawing into the low-res target: tone map, sRGB and dither in-shader
  uPsExposure: { value: 1 },
  uPsDepth: { value: BLANK }, // the low-res depth, for the sharp thumbnail pass
  uPsDepthOn: { value: 0 },
  uPsView: { value: new THREE.Vector3(1, 1, 1) }, // screen width, height, screen px per low-res px
  uPsClip: { value: new THREE.Vector2(0.1, 100) }, // camera near, far
};

// ------------------------------------------------------------ shader patches

const VERT_DECL = /* glsl */ `
uniform vec2 uPsSnap;
uniform float uPsAffine;
#if defined( USE_MAP ) && ! defined( PS1_THUMB )
varying float vPsW;
#endif`;

const VERT_SNAP = /* glsl */ `
if ( uPsSnap.x > 0.0 && gl_Position.w > 0.0 ) {
	vec2 psGrid = uPsSnap * 0.5;
	gl_Position.xy = floor( gl_Position.xy / gl_Position.w * psGrid + 0.5 ) / psGrid * gl_Position.w;
}
#if defined( USE_MAP ) && ! defined( PS1_THUMB )
// affine mapping: interpolate uv * w and w, divide per pixel (= no perspective correction)
vPsW = mix( 1.0, gl_Position.w, uPsAffine );
vMapUv *= vPsW;
#endif`;

const FRAG_DECL = /* glsl */ `
uniform float uPsOut;
uniform float uPsExposure;
#if defined( USE_MAP ) && ! defined( PS1_THUMB )
uniform float uPsAffine;
#endif
#if defined( USE_MAP ) && ! defined( PS1_THUMB )
varying float vPsW;
#endif
#ifdef PS1_THUMB
uniform sampler2D uPsDepth;
uniform float uPsDepthOn;
uniform vec3 uPsView;
uniform vec2 uPsClip;
float psViewDepth( float z ) { return uPsClip.x * uPsClip.y / ( uPsClip.y - z * ( uPsClip.y - uPsClip.x ) ); }
#endif
// three.js's ACES filmic curve. Three only tone maps when drawing to the screen.
vec3 psACES( vec3 color ) {
	const mat3 inM = mat3( vec3( 0.59719, 0.07600, 0.02840 ), vec3( 0.35458, 0.90834, 0.13383 ), vec3( 0.04823, 0.01566, 0.83777 ) );
	const mat3 outM = mat3( vec3( 1.60475, -0.10208, -0.00327 ), vec3( -0.53108, 1.10813, -0.07276 ), vec3( -0.07367, -0.00605, 1.07602 ) );
	color = inM * ( color * uPsExposure / 0.6 );
	vec3 a = color * ( color + 0.0245786 ) - 0.000090537;
	vec3 b = color * ( 0.983729 * color + 0.4329510 ) + 0.238081;
	return saturate( outM * ( a / b ) );
}
// The PlayStation's 4x4 dither table, applied as it cut 24-bit colour down to 15 bits.
vec3 psDither( vec3 c ) {
	const float table[ 16 ] = float[ 16 ]( -4.0, 0.0, -3.0, 1.0, 2.0, -2.0, 3.0, -1.0, -3.0, 1.0, -4.0, 0.0, 3.0, -1.0, 2.0, -2.0 );
	ivec2 p = ivec2( mod( gl_FragCoord.xy, 4.0 ) );
	return clamp( floor( ( c * 255.0 + table[ p.y * 4 + p.x ] ) / 8.0 ), 0.0, 31.0 ) / 31.0;
}`;

// Thumbnail pass: skip any pixel the low-res picture has something in front of.
// The slack covers the depth change across one low-res pixel.
const FRAG_DEPTH_TEST = /* glsl */ `
#ifdef PS1_THUMB
float psSelf = psViewDepth( gl_FragCoord.z );
float psSlack = 0.004 + psSelf * 0.002 + fwidth( psSelf ) * uPsView.z;
if ( uPsDepthOn > 0.5 && psSelf > psViewDepth( texture2D( uPsDepth, gl_FragCoord.xy / uPsView.xy ).x ) + psSlack ) discard;
#endif`;

const FRAG_MAP = /* glsl */ `
#if defined( USE_MAP ) && ! defined( PS1_THUMB )
	// (vPsW is 1 when affine mapping is off, but interpolated it can be a hair off: skip it)
	diffuseColor *= texture2D( map, uPsAffine > 0.5 ? vMapUv / vPsW : vMapUv );
#else
	#include <map_fragment>
	#if defined( USE_MAP ) && defined( PS1_MASK )
	// a sleeve's design (alpha under 1): in the sharp pass, keep the low-res pass's pixels
	if ( uPsDepthOn > 0.5 && sampledDiffuseColor.a < 0.998 ) discard;
	#endif
#endif`;

const FRAG_OUT = /* glsl */ `
if ( uPsOut > 0.5 ) {
	#ifdef PS1_TONE
	gl_FragColor.rgb = psACES( gl_FragColor.rgb );
	#endif
	gl_FragColor = sRGBTransferOETF( vec4( max( gl_FragColor.rgb, 0.0 ), gl_FragColor.a ) );
}`;

const FRAG_DITHER = /* glsl */ `
if ( uPsOut > 0.5 ) gl_FragColor.rgb = psDither( gl_FragColor.rgb );`;

const VERT_EDITS = [
  ['#include <common>', VERT_DECL, 'after'],
  ['#include <project_vertex>', VERT_SNAP, 'after'],
];
const FRAG_EDITS = [
  ['#include <common>', FRAG_DECL, 'after'],
  ['#include <clipping_planes_fragment>', FRAG_DEPTH_TEST, 'after'],
  ['#include <map_fragment>', FRAG_MAP, 'replace'],
  ['#include <colorspace_fragment>', FRAG_OUT, 'after'],
  ['#include <dithering_fragment>', FRAG_DITHER, 'after'],
];

/**
 * Add the PS1 effects to a built-in material's shader (as passed to onBeforeCompile).
 * Returns the anchors it couldn't find, which means three.js changed its shader chunks.
 */
export function injectPS1(shader, { thumb = false, mask = false, tone = true } = {}) {
  const missing = [];
  const apply = (src, edits) =>
    edits.reduce((s, [anchor, code, how]) => {
      if (!s.includes(anchor)) {
        missing.push(anchor);
        return s;
      }
      return s.replace(anchor, how === 'replace' ? code : `${anchor}\n${code}`);
    }, src);
  const defs = (thumb ? '#define PS1_THUMB\n' : '') + (thumb && mask ? '#define PS1_MASK\n' : '');
  shader.vertexShader = defs + apply(shader.vertexShader, VERT_EDITS);
  shader.fragmentShader = defs + (tone ? '#define PS1_TONE\n' : '') + apply(shader.fragmentShader, FRAG_EDITS);
  Object.assign(shader.uniforms, U);
  return missing;
}

// Every built-in material is compiled with the PS1 effects in it from the start, so
// switching PS1 Mode on or off never needs a new shader (it used to freeze the store for
// over a second each way). Outside PS1 Mode the uniforms are all off and the shaders
// draw exactly what three's own do. It's done on the material classes, not per material,
// so materials made at any time are covered, the held tape's included. A material's own
// onBeforeCompile (the tapes' atlas cells) still runs, first: assigning one stores it.
// (Custom ShaderMaterials, sprites and points draw as they are.)
const own = new WeakMap(); // material -> its own onBeforeCompile
const none = THREE.Material.prototype.onBeforeCompile;
let warned = false;

function compilePS1(shader, renderer) {
  (own.get(this) ?? none).call(this, shader, renderer);
  const { thumbnail } = this.userData;
  const missing = injectPS1(shader, { thumb: Boolean(thumbnail), mask: thumbnail === 'masked', tone: this.toneMapped });
  if (missing.length && !warned) {
    warned = true;
    console.warn(`PS1 Mode: three.js shader chunks changed; missing ${missing.join(', ')}`);
  }
}

for (const Mat of [THREE.MeshBasicMaterial, THREE.MeshStandardMaterial, THREE.MeshLambertMaterial, THREE.MeshPhongMaterial]) {
  Object.defineProperty(Mat.prototype, 'onBeforeCompile', {
    configurable: true,
    get: () => compilePS1,
    set(fn) {
      own.set(this, fn);
    },
  });
  // (three's default key is the onBeforeCompile's source text: the material's own)
  Mat.prototype.customProgramCacheKey = function () {
    return `${(own.get(this) ?? none).toString()}|ps1:${this.userData.thumbnail === 'masked' ? 'masked' : this.userData.thumbnail ? 'thumb' : 'world'}:${this.toneMapped ? 1 : 0}`;
  };
}

// ------------------------------------------------------------ textures

/** Size of a texture once shrunk to PS1 proportions. Never enlarges. */
export function crunchSize(w, h) {
  const k = Math.min(1, Math.max(Math.sqrt(PS1.TEX_TEXELS / (w * h)), PS1.TEX_MIN / Math.min(w, h)), PS1.TEX_MAX / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

// ------------------------------------------------------------ decals

const lifted = new Map(); // material -> its original polygon offset

function lift(mat) {
  if (lifted.has(mat) || !(mat.userData.decal || mat.userData.thumbnail)) return;
  lifted.set(mat, { polygonOffset: mat.polygonOffset, polygonOffsetFactor: mat.polygonOffsetFactor, polygonOffsetUnits: mat.polygonOffsetUnits });
  mat.addEventListener('dispose', unlist);
  const layer = Math.max(1, Number(mat.userData.decal) || 1);
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2 * layer; // in low-res pixels' worth of depth slope: covers the snap
  mat.polygonOffsetUnits = -2 * layer;
}

function unliftAll() {
  for (const [mat, orig] of lifted) Object.assign(mat, orig);
  lifted.clear();
}

const unlist = (e) => lifted.delete(e.target);

// A texture's shrunk copy is made once and kept (on the graphics card too), and a
// material's map is swapped to it while PS1 Mode is on, so switching back and forth
// doesn't send any texture again. A texture repainted since gets a new copy.
const copies = new WeakMap(); // texture -> { copy, version }
const swapped = new Map(); // material -> its own map, while it shows the copy

function shrunk(tex) {
  const had = copies.get(tex);
  if (had && had.version === tex.version) return had.copy;
  const img = tex.image;
  if (!img?.width || !img.height) return null; // not loaded yet; try again next frame
  const [w, h] = crunchSize(img.width, img.height);
  let pic = img;
  if (w !== img.width || h !== img.height) {
    pic = makeCanvas(w, h);
    const ctx = pic.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
  }
  const copy = had?.copy ?? tex.clone();
  if (!had) tex.addEventListener('dispose', () => copy.dispose());
  copy.source = new THREE.TextureSource(pic); // (a clone shares the original's picture)
  // Point-sampled. The PS1 had no mipmaps either, but without them distant signs
  // dissolve into noise, so keep (point-sampled) mip levels.
  copy.magFilter = THREE.NearestFilter;
  copy.minFilter = THREE.NearestMipmapNearestFilter;
  copy.generateMipmaps = true;
  copy.anisotropy = 1;
  copy.needsUpdate = true;
  copies.set(tex, { copy, version: tex.version });
  return copy;
}

function crunch(mat) {
  let tex = mat.map;
  if (!tex || tex.isRenderTargetTexture) return; // (a CanvasTarget: thumbnails only)
  const orig = swapped.get(mat);
  if (orig && tex === copies.get(orig)?.copy) {
    if (copies.get(orig).version === orig.version) return; // (showing its copy)
    tex = orig; // (repainted since)
  }
  const copy = shrunk(tex); // (given a new map meanwhile, it's that one's copy)
  if (!copy) return;
  swapped.set(mat, tex);
  mat.map = copy;
}

function uncrunchAll() {
  for (const [mat, orig] of swapped) if (mat.map === copies.get(orig)?.copy) mat.map = orig;
  swapped.clear();
}

// ------------------------------------------------------------ the renderer

/** Size of the low-res picture for a screen: PS1.LINES on the shorter side, even numbers. */
export function lowResSize(screenW, screenH) {
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return screenW >= screenH ? [even((PS1.LINES * screenW) / screenH), PS1.LINES] : [PS1.LINES, even((PS1.LINES * screenH) / screenW)];
}

const BLIT_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const BLIT_FRAG = 'uniform sampler2D tLow; varying vec2 vUv; void main() { gl_FragColor = texture2D( tLow, vUv ); }';

const _clear = new THREE.Color();
const FOG_OFF = [1e9, 2e9]; // (nothing is that far: the fog's factor is exactly 0)

export class PS1Mode {
  /** `scene` is the store: it gets the fog, and its textures are shrunk up front. */
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.enabled = false;
    this.target = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthTexture: new THREE.DepthTexture(2, 2),
    });
    this.blit = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { tLow: { value: this.target.texture } },
        vertexShader: BLIT_VERT,
        fragmentShader: BLIT_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.blit.frustumCulled = false;
    this.blitScene = new THREE.Scene();
    this.blitScene.add(this.blit);
    this.blitCamera = new THREE.Camera();
    this.fog = new THREE.Fog(PS1.FOG.color, ...FOG_OFF);
    scene.fog = this.fog;
    this.materials = []; // everything drawn this frame (from the last sweep)
    this._buf = new THREE.Vector2();
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    [this.fog.near, this.fog.far] = on ? [PS1.FOG.near, PS1.FOG.far] : FOG_OFF;
    if (on) {
      this._sweep(this.scene);
      U.uPsAffine.value = 1;
    } else {
      uncrunchAll();
      unliftAll();
      U.uPsSnap.value.set(0, 0);
      U.uPsAffine.value = 0;
      U.uPsOut.value = 0;
    }
  }

  /**
   * Compile the shaders the low-res pass uses (drawing into a render target, three.js
   * builds other versions of them: no tone mapping, linear colour) and the blow-up's, as
   * renderer.compileAsync().
   */
  compileAsync(scene, camera) {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    const done = r.compileAsync(scene, camera); // (the programs are made now; the promise only waits)
    r.setRenderTarget(prev);
    return Promise.all([done, r.compileAsync(this.blitScene, this.blitCamera)]);
  }

  /**
   * What compileAsync() does, plus making the shrunk textures and sending them to the
   * graphics card, in the background: a few milliseconds at a time (all at once, the
   * shaders alone held the page up for ~130 ms), one object's materials or one texture
   * per step. `parts` is [[scene, camera], …]. Afterwards, the first switch to PS1 Mode
   * has nothing left to do.
   */
  warmUp(parts) {
    const r = this.renderer;
    const jobs = [() => r.compile(this.blitScene, this.blitCamera)];
    const mats = new Set();
    const texs = new Set();
    for (const [scene, camera] of parts) {
      scene.traverse((o) => {
        const fresh = [].concat(o.material || []).filter((m) => !mats.has(m));
        if (!fresh.length) return;
        jobs.push(() => {
          const prev = r.getRenderTarget();
          r.setRenderTarget(this.target);
          r.compile(o, camera, scene); // (just this object, with the scene's lights and fog)
          r.setRenderTarget(prev);
        });
        for (const m of fresh) {
          mats.add(m);
          const t = m.map;
          if (!t || m.userData.thumbnail || t.isRenderTargetTexture || texs.has(t)) continue;
          texs.add(t);
          jobs.push(() => {
            const copy = shrunk(t);
            if (copy) r.initTexture(copy);
          });
        }
      });
    }
    jobs.reverse();
    const slice = () => {
      const end = performance.now() + 4;
      while (jobs.length && performance.now() < end) jobs.pop()();
      if (jobs.length) setTimeout(slice, 30);
    };
    slice();
  }

  /** Draw the store: low-res world, blown up, then the thumbnails sharp on top. */
  render(scene, camera) {
    this._fit();
    this._sweep(scene);
    this._lowPass(scene, camera, false);
    this._blit(true);
    this._thumbPass(scene, camera);
  }

  /**
   * Draw an overlay scene (the held tape) over the store. `backdrop` (the dimmer) is
   * drawn first at full resolution; `subject` goes through the PS1 passes.
   */
  renderOverlay(scene, camera, { backdrop, subject }) {
    const r = this.renderer;
    this._fit();
    this._sweep(scene);
    r.clearDepth();
    subject.visible = false;
    r.render(scene, camera);
    subject.visible = true;
    backdrop.visible = false;
    this._lowPass(scene, camera, true);
    this._blit(false);
    this._thumbPass(scene, camera);
    backdrop.visible = true;
  }

  /** Match the low-res target to the screen's shape. */
  _fit() {
    const buf = this.renderer.getDrawingBufferSize(this._buf);
    const [w, h] = lowResSize(buf.x, buf.y);
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    U.uPsSnap.value.set(w, h);
    U.uPsView.value.set(buf.x, buf.y, buf.y / h);
    U.uPsExposure.value = this.renderer.toneMappingExposure;
  }

  /** Lift new decals, shrink new textures, and list what's drawn this frame. */
  _sweep(scene) {
    const list = this.materials;
    list.length = 0;
    // (sprites too, like the Moose Droppings ball's glow: anything not on this list is
    // drawn again in the thumbnail pass, over everything, walls included)
    scene.traverseVisible((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        lift(m);
        if (!m.userData.thumbnail) crunch(m);
        list.push(m);
      }
    });
  }

  _lowPass(scene, camera, transparent) {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    if (transparent) {
      r.getClearColor(_clear);
      const alpha = r.getClearAlpha();
      r.setClearColor(0x000000, 0);
      r.clear();
      r.setClearColor(_clear, alpha);
    } else {
      r.clear();
    }
    U.uPsOut.value = 1;
    r.render(scene, camera);
    U.uPsOut.value = 0;
    r.setRenderTarget(null);
  }

  /**
   * Blow the low-res picture up onto the screen. The store's is copied as it is, alpha
   * and all (it's opaque except where the lounge screen is clear for the video, and that
   * has to stay see-through); an overlay's is blended over what's there.
   */
  _blit(store) {
    this.blit.material.blending = store ? THREE.NoBlending : THREE.NormalBlending;
    this.renderer.render(this.blitScene, this.blitCamera);
  }

  /** Redraw only the thumbnail materials at full resolution. */
  _thumbPass(scene, camera) {
    const r = this.renderer;
    const hidden = [];
    for (const m of this.materials) {
      if (!m.userData.thumbnail && m.visible) {
        m.visible = false;
        hidden.push(m);
      }
    }
    if (hidden.length < this.materials.length) {
      U.uPsDepth.value = this.target.depthTexture;
      U.uPsDepthOn.value = 1;
      U.uPsClip.value.set(camera.near, camera.far);
      const bg = scene.background;
      scene.background = null; // a colour background would clear the screen
      r.clearDepth();
      r.render(scene, camera);
      scene.background = bg;
      U.uPsDepth.value = BLANK; // never leave the target's own depth bound while drawing into it
      U.uPsDepthOn.value = 0;
    }
    for (const m of hidden) m.visible = true;
  }
}
