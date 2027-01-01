// Small lit pictures of what a button makes, drawn from the same formulas as the armour itself.
import { cov, lattice, patternAt, stamp, STAMPED } from '../armour/patterns.js';
import { el } from './dom.js';

const made = new Map();
/** f(x, y): height in mm. mm: width of the picture. */
function relief(key, w, h, mm, f) {
  if (!made.has(key)) {
    const W = w * 2, H = h * 2, c = el('canvas', { width: W, height: H }), g = c.getContext('2d'), px = mm / W, hs = new Float32Array((W + 2) * (H + 2));
    for (let y = 0; y < H + 2; y++) for (let x = 0; x < W + 2; x++) hs[y * (W + 2) + x] = f((x - W / 2) * px, (H / 2 - y) * px);
    const im = g.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y + 1) * (W + 2) + x + 1, dx = (hs[o + 1] - hs[o - 1]) / (2 * px), dy = (hs[o - (W + 2)] - hs[o + W + 2]) / (2 * px), l = 1 / Math.hypot(dx, dy, 1), v = 50 + 190 * Math.max(0, (dx * 0.62 + dy * -0.72 + 0.6) * l) ** 1.2, i = (y * W + x) * 4;
      im.data.set([v * 0.98, v, v * 0.97, 255], i);
    }
    g.putImageData(im, 0, 0); made.set(key, c.toDataURL());
  }
  return el('img', { src: made.get(key), alt: '', style: `aspect-ratio:${w}/${h}` });
}
const star = (x, y, r) => { const a = Math.abs((((Math.atan2(x, y) / (Math.PI * 2)) * 5 + 10.5) % 1) - 0.5) * 2; return cov(r * (1 - 0.56 * a) - Math.hypot(x, y), 0.1); };

export function patternThumb(kind) {
  const layout = ['halved', 'quartered', 'pale', 'bend', 'saltire', 'chevron'].includes(kind), pts = STAMPED.has(kind) ? lattice(1.5, 5, 5).map(([a, b]) => [a, b - 3.03]) : [];
  return relief(`p-${kind}`, 64, 52, 5.2, (x, y) => {
    if (kind === 'smooth') return 0;
    if (STAMPED.has(kind)) { let m = 0; const r = kind === 'rivets' ? 0.3 : 0.46; for (const [a, b] of pts) m = Math.max(m, kind === 'icon' ? star(x - a, y - b, 0.62) : stamp(kind, x - a, y - b, r, 0.08)); return m * 0.42; }
    return patternAt(kind, x, layout ? y : y + 6.1, 1.4, 0.09, 3) * 0.26;
  });
}

/** A piece of the original kit, lit, from its height map. */
export async function kitThumb(store, name) {
  const key = `k-${name}`; if (made.has(key)) return made.get(key);
  const f = await store.piece(name), s = 144, c = el('canvas', { width: s, height: s }), g = c.getContext('2d'), im = g.createImageData(s, s), { n, high, cover } = f, mm = f.px / s * 1.06;
  const at = (x, y) => { const i = Math.round(x), j = Math.round(y); return i < 0 || j < 0 || i >= n || j >= n || cover[j * n + i] < 0.3 ? 0 : high[j * n + i]; };
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const u = n / 2 + (x - s / 2) * mm, v = n / 2 + (y - s / 2) * mm, i = Math.round(u), j = Math.round(v), a = i < 0 || j < 0 || i >= n || j >= n ? 0 : cover[j * n + i], dx = (at(u + 1, v) - at(u - 1, v)) * 2, dy = (at(u, v - 1) - at(u, v + 1)) * 2, l = 1 / Math.hypot(dx, dy, 1);
    const q = 50 + 190 * Math.max(0, (dx * 0.62 + dy * -0.72 + 0.6) * l) ** 1.2; im.data.set([q * 0.98, q, q * 0.97, a > 0.3 ? 255 : 0], (y * s + x) * 4);
  }
  g.putImageData(im, 0, 0); made.set(key, c.toDataURL()); return made.get(key);
}
