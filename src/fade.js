// The dissolve other people (people.js) and their cars (lot-cars.js) come and go by: a
// 4×4 ordered dither, the screen-door fade of the era, per instance.

/** Makes a material dissolve each instance by its `aFade` attribute (1 shown, 0 gone). */
export function addFade(material) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = `attribute float aFade;\nvarying float vFade;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFade = aFade;')}`;
    // a 4×4 ordered dither: the screen-door fade of the era
    s.fragmentShader = `varying float vFade;\nfloat bb_bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }\nfloat bb_bayer4(vec2 a) { return bb_bayer2(0.5 * a) * 0.25 + bb_bayer2(a); }\n${s.fragmentShader.replace('void main() {', 'void main() {\n\tif (vFade < 0.999 && vFade <= bb_bayer4(gl_FragCoord.xy)) discard;')}`;
  };
  return material;
}
