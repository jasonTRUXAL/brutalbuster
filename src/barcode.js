// A real barcode for the membership card: Code 128 (set B: letters in either case, digits,
// punctuation), so a phone's camera reads what it says. Pure: the bar and space widths,
// drawn by the card (ui.js).

// The widths (in modules) of each symbol's bar, space, bar, space, bar, space: value 0 to
// 105, from the Code 128 standard (checked against Wikipedia's table, Dec 2026).
const WIDTHS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
  '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
  '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
  '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'
).split(' ');
const START_B = 104;
const STOP = '2331112'; // (the stop symbol and its closing bar)

/**
 * The bar and space widths for `text` in Code 128 set B, bars first: [2, 1, 1, 2, …],
 * start, data, check symbol and stop. Throws on a character set B hasn't got.
 */
export function code128(text) {
  const values = [...String(text)].map((ch) => {
    const v = ch.charCodeAt(0) - 32;
    if (v < 0 || v > 95) throw new Error(`Code 128 B can't hold ${JSON.stringify(ch)}`);
    return v;
  });
  // (the check symbol: the start's value plus each symbol's value times its place, mod 103)
  const check = values.reduce((sum, v, i) => sum + v * (i + 1), START_B) % 103;
  return [START_B, ...values, check]
    .map((v) => WIDTHS[v])
    .concat(STOP)
    .join('')
    .split('')
    .map(Number);
}

/** The barcode as an SVG (bars in `currentColor`), with the quiet zone round it a scanner needs. */
export function barcodeSvg(text, { height = 30, quiet = 10 } = {}) {
  const widths = code128(text);
  let x = quiet;
  let bars = '';
  widths.forEach((w, i) => {
    if (i % 2 === 0) bars += `M${x} 0h${w}v${height}h-${w}z`;
    x += w;
  });
  return `<svg viewBox="0 0 ${x + quiet} ${height}" preserveAspectRatio="none" aria-hidden="true"><path d="${bars}" fill="currentColor"/></svg>`;
}
