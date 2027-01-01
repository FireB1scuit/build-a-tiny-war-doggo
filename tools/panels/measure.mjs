// Measures a panel's outer surface and works out the plain plate under its decoration.
import { makeFrame } from '../../src/armour/frame.js';

/** Outermost surface over a grid of (u, v): { nu, nv, step, r, shell, nx } with r = NaN where nothing is hit. cap: ignore anything further out. skip: solids left out. */
export function outerMap(def, { verts, idx }, shell, step, skip) {
  const F = makeFrame(def), [u0, u1] = def.u, [v0, v1] = def.v, nu = Math.round((u1 - u0) / step) + 1, nv = Math.round((v1 - v0) / step) + 1;
  const r = new Float32Array(nu * nv).fill(NaN), who = new Int32Array(nu * nv).fill(-1), face = new Float32Array(nu * nv);
  const Q = new Float32Array(verts.length); for (let i = 0; i < verts.length; i += 3) Q.set(F.to(verts[i], verts[i + 1], verts[i + 2]), i);
  const turn = 2 * Math.PI * F.ref, { cap = Infinity, floor = -Infinity } = def;
  const P = (i) => [verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]], O = F.from(0, 0, 0);
  const put = (a, b, c, n, k, id, level, pa, pb, pc) => {
    if (F.cyl) { // straight edges bend in (u, v): split wide triangles; and keep them on one side of the seam
      let lo = Math.min(a[0], b[0], c[0]), hi = Math.max(a[0], b[0], c[0]);
      if (hi - lo > turn / 2) { [a, b, c] = [a, b, c].map((q) => (q[0] < 0 ? [q[0] + turn, q[1]] : q)); lo = Math.min(a[0], b[0], c[0]); hi = Math.max(a[0], b[0], c[0]); if (hi - lo > turn / 2) return; }
      if (hi - lo > F.ref * 0.06 && level < 9) {
        const mid = (p, q) => p.map((x, i) => (x + q[i]) / 2), ab = mid(pa, pb), bc = mid(pb, pc), ca = mid(pc, pa), t = (p) => F.to(...p);
        const [x, y, z] = [t(ab), t(bc), t(ca)];
        put(t(pa), x, z, n, k, id, level + 1, pa, ab, ca); put(x, t(pb), y, n, k, id, level + 1, ab, pb, bc); put(z, y, t(pc), n, k, id, level + 1, ca, bc, pc); put(x, y, z, n, k, id, level + 1, ab, bc, ca); return;
      }
    }
    const ax = (a[0] - u0) / step, ay = (a[1] - v0) / step, bx = (b[0] - u0) / step, by = (b[1] - v0) / step, cx = (c[0] - u0) / step, cy = (c[1] - v0) / step;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(det) < 1e-9) return;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(nv - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(nu - 1, Math.max(ax, bx, cx)); x++) {
      const s = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det, t = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / det; if (s < -1e-3 || t < -1e-3 || s + t > 1.001) continue;
      const u = u0 + x * step, v = v0 + y * step, d = F.dir(u), from = F.from(u, v, 0), nd = n[0] * d[0] + n[1] * d[1] + n[2] * d[2]; if (nd < 0.02) continue;
      const h = (k - n[0] * from[0] - n[1] * from[1] - n[2] * from[2]) / nd, o = y * nu + x;
      if (h > cap || h < floor || (F.cyl && h < 0)) continue;
      if (!(h <= r[o])) { r[o] = h; who[o] = id; face[o] = nd; }
    }
  };
  for (let t = 0; t < idx.length; t += 3) {
    if (skip?.has(shell.of[t / 3])) continue; const [i, j, k] = [idx[t], idx[t + 1], idx[t + 2]], vs = [Q[i * 3 + 1], Q[j * 3 + 1], Q[k * 3 + 1]]; if (Math.max(...vs) < v0 || Math.min(...vs) > v1) continue;
    const a = P(i), b = P(j), c = P(k), e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n); if (l < 1e-12) continue; n[0] /= l; n[1] /= l; n[2] /= l;
    put([Q[i * 3], Q[i * 3 + 1]], [Q[j * 3], Q[j * 3 + 1]], [Q[k * 3], Q[k * 3 + 1]], n, n[0] * a[0] + n[1] * a[1] + n[2] * a[2], shell.of[t / 3], 0, a, b, c);
  }
  return { nu, nv, step, r, shell: who, face, O };
}
