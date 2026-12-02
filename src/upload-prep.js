// Getting a file ready to upload, in admin mode: a picture is made into exactly what it'll
// be used as (custom-check.js PICTURES: a machine label or backdrop cropped to fill, a
// sticker or pin fitted with its see-through background kept), and a figurine's model is
// weighed (triangles, textures, parts) and turned away if it's more than the store can
// carry (MODEL_LIMITS). The upload is then that file: the server only checks its kind.
import { PICTURES, MODEL_LIMITS } from './custom-check.js';

/**
 * A picture made ready for `kind` ('label', 'backsplash', 'prize'): { file (a File),
 * url (a preview), width, height, notes: [what to know] } or { error }.
 */
export async function preparePicture(file, kind) {
  const spec = PICTURES[kind];
  let img;
  try {
    img = await createImageBitmap(file);
  } catch {
    return { error: 'That picture won’t open: try a PNG, JPG or WebP' };
  }
  const notes = [];
  if (img.width < spec.min[0] || img.height < spec.min[1]) notes.push(`It’s ${img.width} × ${img.height}: smaller than ${spec.min[0]} × ${spec.min[1]}, it’ll look soft.`);
  let w = spec.w;
  let h = spec.h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (spec.mode === 'cover') {
    // (cropped from the middle to the shape it's used at)
    const k = Math.max(w / img.width, h / img.height);
    sw = w / k;
    sh = h / k;
    sx = (img.width - sw) / 2;
    sy = (img.height - sh) / 2;
    const aspect = img.width / img.height;
    if (Math.abs(aspect - w / h) > 0.08) notes.push(`Cropped to ${spec.ratio}: the edges of a ${img.width} × ${img.height} picture are trimmed.`);
  } else {
    // (made no bigger than it is, and no bigger than the most it's used at)
    const k = Math.min(1, w / img.width, h / img.height);
    w = Math.round(img.width * k);
    h = Math.round(img.height * k);
  }
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  img.close?.();
  // (a prize keeps its see-through background: PNG; the rest, WebP, much smaller)
  const type = spec.mode === 'fit' ? 'image/png' : 'image/webp';
  const blob = await canvas.convertToBlob({ type, quality: 0.9 });
  const base = file.name.replace(/\.[^.]+$/, '') || kind;
  const out = new File([blob], `${base}.${type === 'image/png' ? 'png' : 'webp'}`, { type });
  return { file: out, url: URL.createObjectURL(blob), width: w, height: h, notes };
}

/**
 * A figurine's model weighed: { ok, stats: { triangles, texture, meshes, bytes }, problems }.
 * Too heavy is refused (MODEL_LIMITS).
 */
export async function checkModel(file) {
  const L = MODEL_LIMITS;
  const problems = [];
  if (file.size > L.bytes) problems.push(`The file is ${(file.size / 1e6).toFixed(1)} MB (most: ${L.bytes / 1e6} MB)`);
  const url = URL.createObjectURL(file);
  try {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const { scene } = await new GLTFLoader().loadAsync(url);
    let triangles = 0;
    let meshes = 0;
    let texture = 0;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      meshes++;
      const g = o.geometry;
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
      for (const m of [o.material].flat()) {
        for (const v of Object.values(m || {})) if (v?.isTexture && v.image) texture = Math.max(texture, v.image.width || 0, v.image.height || 0);
      }
    });
    triangles = Math.round(triangles);
    if (!meshes) problems.push('There’s nothing to see in it');
    if (triangles > L.triangles) problems.push(`${triangles.toLocaleString()} triangles (most: ${L.triangles.toLocaleString()})`);
    if (texture > L.texture) problems.push(`A ${texture} px texture (most: ${L.texture} px)`);
    if (meshes > L.meshes) problems.push(`${meshes} separate parts (most: ${L.meshes})`);
    return { ok: !problems.length, stats: { triangles, texture, meshes, bytes: file.size }, problems };
  } catch {
    return { ok: false, stats: null, problems: ['That model won’t open: export it from Blender as glTF Binary (.glb)'] };
  } finally {
    URL.revokeObjectURL(url);
  }
}
