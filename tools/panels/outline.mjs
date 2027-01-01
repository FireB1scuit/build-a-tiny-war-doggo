// A panel's outline as smooth loops, split into edges at its corners.
import { distanceTo } from './fit.mjs';

/** Loops round a mask, in pixels, with the inside on the left: the outside anticlockwise, holes clockwise. */
function trace(f, nu, nv) {
  const next = new Map(), pt = new Map(), key = (x, y, h) => (y * nu + x) * 2 + h, put = (x, y, h) => {
    const k = key(x, y, h); if (!pt.has(k)) { const a = f[y * nu + x], b = h ? f[y * nu + x + 1] : f[(y + 1) * nu + x], t = a / (a - b); pt.set(k, h ? [x + t, y] : [x, y + t]); } return k;
  };
  for (let y = 0; y < nv - 1; y++) for (let x = 0; x < nu - 1; x++) {
    const c = [f[y * nu + x] > 0, f[y * nu + x + 1] > 0, f[(y + 1) * nu + x + 1] > 0, f[(y + 1) * nu + x] > 0]; if (c[0] === c[1] && c[1] === c[2] && c[2] === c[3]) continue;
    const side = [() => put(x, y, 1), () => put(x + 1, y, 0), () => put(x, y + 1, 1), () => put(x, y, 0)];
    for (let k = 0; k < 4; k++) if (c[k] && !c[(k + 1) % 4]) { let j = k; while (c[(j + 3) % 4]) j = (j + 3) % 4; next.set(side[k](), side[(j + 3) % 4]()); }
  }
  const loops = []; while (next.size) { const [s] = next.keys(), L = []; let k = s; while (next.has(k)) { L.push(pt.get(k)); const q = next.get(k); next.delete(k); k = q; } loops.push(L); } return loops;
}
const area = (L) => L.reduce((t, p, i) => { const q = L[(i + 1) % L.length]; return t + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
function thin(L, tol) { // Douglas-Peucker on a loop
  const keep = new Uint8Array(L.length), far = (a, b) => { let m = 0, k = -1; const [x, y] = L[a], [X, Y] = L[b % L.length], l = Math.hypot(X - x, Y - y); for (let i = a + 1; i < b; i++) { const p = L[i], d = l ? Math.abs((X - x) * (p[1] - y) - (Y - y) * (p[0] - x)) / l : Math.hypot(p[0] - x, p[1] - y); if (d > m) { m = d; k = i; } } if (m > tol) { far(a, k); keep[k] = 1; far(k, b); } };
  let o = 0; L.forEach((p, i) => { if (Math.hypot(p[0] - L[0][0], p[1] - L[0][1]) > Math.hypot(L[o][0] - L[0][0], L[o][1] - L[0][1])) o = i; }); keep[0] = keep[o] = 1; far(0, o); far(o, L.length); return L.filter((_, i) => keep[i]);
}
/** dom: mask of the panel. Returns { loops, runs } in the panel's (u, v). look: mm either side of a point its corner is judged over. */
export function outline(def, { dom, nu, nv, step }, { look = 1.1, turn = 33, tol = 0.03, all = false } = {}) {
  const out = distanceTo(dom, nu, nv), inn = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv); let f = Float32Array.from(dom, (_, i) => inn[i] - out[i] + (dom[i] ? -0.5 : 0.5));
  for (let pass = 0; pass < 2; pass++) { const g = f.slice(); for (let y = 1; y < nv - 1; y++) for (let x = 1; x < nu - 1; x++) { const i = y * nu + x; g[i] = (4 * f[i] + 2 * (f[i - 1] + f[i + 1] + f[i - nu] + f[i + nu]) + f[i - nu - 1] + f[i - nu + 1] + f[i + nu - 1] + f[i + nu + 1]) / 16; } f = g; }
  for (let x = 0; x < nu; x++) f[x] = f[(nv - 1) * nu + x] = -1; for (let y = 0; y < nv; y++) f[y * nu] = f[y * nu + nu - 1] = -1;
  const loops = trace(f, nu, nv).filter((L) => Math.abs(area(L)) * step * step > 0.4).sort((a, b) => area(b) - area(a)).filter((L, i) => i === 0 || all || area(L) < 0).map((L) => thin(L, tol / step)), runs = [];
  loops.forEach((L, loop) => {
    const n = L.length, seg = L.map((p, i) => Math.hypot(L[(i + 1) % n][0] - p[0], L[(i + 1) % n][1] - p[1]) * step), walk = (i, d, way) => { let k = i, left = d; for (let c = 0; c < n; c++) { const l = way > 0 ? seg[k] : seg[(k + n - 1) % n], q = (k + way + n) % n; if (l >= left) { const t = left / l; return [L[k][0] + (L[q][0] - L[k][0]) * t, L[k][1] + (L[q][1] - L[k][1]) * t]; } left -= l; k = q; } return L[i]; };
    const bend = L.map((p, i) => { const a = walk(i, look, -1), b = walk(i, look, 1); let t = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]); t = ((t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; return Math.abs((t * 180) / Math.PI); });
    const at = (i, j) => { let d = 0; for (let k = i; k !== j; k = (k + 1) % n) d += seg[k]; return d; };
    const corners = bend.map((b, i) => i).filter((i) => bend[i] > turn && bend.every((b, j) => j === i || b < bend[i] || (b === bend[i] && j > i) || Math.min(at(i, j), at(j, i)) > look * 1.6));
    const side = (from, to) => { let x = 0, y = 0; for (let k = from, c = 0; c < n && (c === 0 || k !== to); k = (k + 1) % n, c++) { const q = L[(k + 1) % n]; x += q[1] - L[k][1]; y -= q[0] - L[k][0]; } return loop ? 'inner' : Math.abs(y) >= Math.abs(x) ? (y > 0 ? 'top' : 'bottom') : x > 0 ? 'right' : 'left'; };
    if (corners.length < 2) runs.push({ loop, from: 0, to: 0, side: loop ? 'inner' : 'all' }); else corners.forEach((c, k) => { const to = corners[(k + 1) % corners.length]; runs.push({ loop, from: c, to, side: side(c, to) }); });
  });
  const r4 = (x) => Math.round(x * 1e4) / 1e4; return { loops: loops.map((L) => L.flatMap(([x, y]) => [r4(def.u[0] + x * step), r4(def.v[0] + y * step)])), runs };
}
