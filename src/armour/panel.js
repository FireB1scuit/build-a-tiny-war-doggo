// One armour panel: the plain plate under everything, as a smooth surface over (u, v), and its outline.
// Used by the page's worker, by downloads and by tools/. Sizes are mm in the part's own coordinates.
import { makeFrame, cross, unit } from './frame.js';

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The plate is cut this deep into the part, and its new skin reaches a little further so the two join. */
export const RECESS = 0.9, UNDER = 1.1;
/** Deepest anything may be carved. */
export const MAX_CARVE = 0.65;

/** (a, b) of a surface point in a frame lying on the surface: distances along it to the right and up. */
export function localCoords(f, p, n, o = 0) {
  const dx = p[o] - f.p[0], dy = p[o + 1] - f.p[1], dz = p[o + 2] - f.p[2];
  const a = dx * f.right[0] + dy * f.right[1] + dz * f.right[2], b = dx * f.up[0] + dy * f.up[1] + dz * f.up[2], flat = Math.hypot(a, b);
  if (flat < 1e-7) return [0, 0];
  const c = n[o] * f.n[0] + n[o + 1] * f.n[1] + n[o + 2] * f.n[2], half = Math.acos(c > 1 ? 1 : c < -1 ? -1 : c) / 2;
  const arc = Math.hypot(dx, dy, dz) * (half < 1e-3 ? 1 : half / Math.sin(half));
  return [(a / flat) * arc, (b / flat) * arc];
}

/**
 * data: { frame, u0, v0, cell, nu, nv, r: heights of the plate on that grid, loops: outlines as flat [u, v, ...] lists
 * (islands anticlockwise, holes clockwise), runs: [{ loop, from, to, side }] stretches of outline between corners, as point
 * numbers, studs: [[u, v, radius]] rivets of the kit that stand on it,
 * clear: outlines of the part that shows, where the plate runs on under the trims }
 */
export class Panel {
  constructor(data) {
    Object.assign(this, { runs: [], studs: [] }, data); this.F = makeFrame(data.frame);
    let [u0, u1, v0, v1] = [1e9, -1e9, 1e9, -1e9]; for (const L of data.loops) for (let i = 0; i < L.length; i += 2) { u0 = Math.min(u0, L[i]); u1 = Math.max(u1, L[i]); v0 = Math.min(v0, L[i + 1]); v1 = Math.max(v1, L[i + 1]); }
    this.box = [u0, u1, v0, v1];
    this.edges = this.#edges(); this.shown = data.clear ? new Panel({ ...data, loops: data.clear, clear: null, runs: [] }) : null;
  }

  /** Height of the plate, smoothly between the stored points (Catmull-Rom). */
  radius(u, v) {
    const { nu, nv, r } = this, x = clamp((u - this.u0) / this.cell, 0, nu - 1.0001), y = clamp((v - this.v0) / this.cell, 0, nv - 1.0001), i = x | 0, j = y | 0, s = x - i, t = y - j;
    const w = (k) => [((-0.5 * k + 1) * k - 0.5) * k, (1.5 * k - 2.5) * k * k + 1, ((-1.5 * k + 2) * k + 0.5) * k, (0.5 * k - 0.5) * k * k], a = w(s), b = w(t); let out = 0;
    for (let q = 0; q < 4; q++) { const J = clamp(j + q - 1, 0, nv - 1) * nu; let row = 0; for (let p = 0; p < 4; p++) row += a[p] * r[J + clamp(i + p - 1, 0, nu - 1)]; out += b[q] * row; }
    return out;
  }
  point(u, v) { return this.F.from(u, v, this.radius(u, v)); }
  /** Point, outward normal, and the surface mm covered by one unit of u and of v. */
  at(u, v) {
    const e = 0.05, { F } = this, p = this.point(u, v), a = this.point(u + e, v), b = this.point(u - e, v), c = this.point(u, v + e), d = this.point(u, v - e);
    const U = a.map((x, k) => (x - b[k]) / (2 * e)), V = c.map((x, k) => (x - d[k]) / (2 * e)), n = unit(cross(U, V));
    if (dot(n, F.dir(u)) < 0) for (let k = 0; k < 3; k++) n[k] *= -1;
    return { p, n, U, V, su: Math.hypot(...U), sv: Math.hypot(...V) };
  }
  /** A frame on the surface, `up` along +v. */
  frameAt(u, v) { const q = this.at(u, v), k = dot(q.V, q.n), up = unit(q.V.map((x, i) => x - k * q.n[i])); return { u, v, p: q.p, n: q.n, up, right: cross(up, q.n) }; }
  /** The spot reached by going `right` and `up` mm over the surface from a frame. */
  walk(f, right, up) {
    let u = f.u, v = f.v, q = this.frameAt(u, v); const m = this.at(u, v); u += right / m.su; v += up / m.sv;
    for (let i = 0; i < 5; i++) {
      q = this.frameAt(u, v); const [a, b] = localCoords(f, q.p, q.n), da = right - a, db = up - b; if (Math.hypot(da, db) < 1e-3) break;
      const k = this.at(u, v); u = clamp(u + clamp(da / k.su, -4, 4), this.box[0] - 6, this.box[1] + 6); v = clamp(v + clamp(db / k.sv, -4, 4), this.box[2] - 6, this.box[3] + 6);
    }
    return q;
  }

  /** Outline segments with their surface length so far, and which run each belongs to. */
  #edges() {
    const out = []; this.length = [];
    this.loops.forEach((L, loop) => {
      const n = L.length / 2; let s = 0, was = this.point(L[0], L[1]);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, p = this.point(L[j * 2], L[j * 2 + 1]), l = Math.hypot(p[0] - was[0], p[1] - was[1], p[2] - was[2]);
        out.push({ loop, i, a: [L[i * 2], L[i * 2 + 1]], b: [L[j * 2], L[j * 2 + 1]], s, l, run: -1 }); s += l; was = p;
      }
      this.length.push(s);
    });
    this.runs.forEach((r, k) => { const n = this.loops[r.loop].length / 2; for (const e of out) if (e.loop === r.loop) { const at = (e.i - r.from + n) % n, len = (r.to - r.from + n) % n || n; if (at < len) e.run = k; } });
    this.runs = this.runs.map((r, k) => { const own = out.filter((e) => e.run === k).sort((a, b) => { const n = this.loops[r.loop].length / 2; return ((a.i - r.from + n) % n) - ((b.i - r.from + n) % n); }); return { ...r, start: own[0]?.s ?? 0, length: own.reduce((t, e) => t + e.l, 0), closed: r.from === r.to }; });
    return out;
  }
  /** How much armour shows (mm²), and the most of it that one unit of u by one of v covers anywhere. */
  get extent() {
    if (!this.measured) { const g = this.grid(0.6); let area = 0, most = 0; for (let o = 0; o < g.d.length; o++) { const q = g.mu[o] * g.mv[o], part = clamp(g.free[o] / g.mm + 0.5, 0, 1); area += q * part; if (part) most = Math.max(most, q); } this.measured = { area: area * g.du * g.dv, most }; }
    return this.measured;
  }
  /** Spot s mm along a run, d mm in from the edge: { u, v, in: direction inwards in (u, v) }. */
  onRun(k, s, d) {
    const r = this.runs[k], total = this.length[r.loop]; let at = (r.start + clamp(s, 0, r.length - 1e-6)) % total;
    const e = this.edges.find((x) => x.loop === r.loop && at >= x.s && at <= x.s + x.l) ?? this.edges.find((x) => x.run === k), t = e.l ? (at - e.s) / e.l : 0;
    const u = e.a[0] + (e.b[0] - e.a[0]) * t, v = e.a[1] + (e.b[1] - e.a[1]) * t, m = this.at(u, v), dx = (e.b[0] - e.a[0]) * m.su, dy = (e.b[1] - e.a[1]) * m.sv, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; // outlines run anticlockwise, holes clockwise
    return { u: u + (nx * d) / m.su, v: v + (ny * d) / m.sv, dir: [nx, ny] };
  }

  /**
   * Points over the whole panel about `mm` apart, with a margin of one cell: pos, nrm, s and t (mm over the surface to
   * the right of and above the middle), d (mm inside the outline), free (mm inside what shows of it), run and along (nearest stretch of edge, and where on it).
   */
  grid(mm, edges = true, margin = 0) {
    const [a, b, c, d] = this.box, mid = this.at((a + b) / 2, (c + d) / 2); let su = 0, sv = 0, n = 0;
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) { const q = this.at(a + ((b - a) * i) / 8, c + ((d - c) * j) / 8); su += q.su; sv += q.sv; n++; } su /= n; sv /= n;
    const m = 5 + 2 * Math.ceil(margin / mm), nu = Math.ceil(((b - a) * su) / mm) + m, nv = Math.ceil(((d - c) * sv) / mm) + m, du = mm / su, dv = mm / sv, u0 = (a + b - (nu - 1) * du) / 2, v0 = (c + d - (nv - 1) * dv) / 2, N = nu * nv;
    const R = new Float32Array(N), pos = new Float32Array(N * 3), nrm = new Float32Array(N * 3), S = new Float32Array(N), T = new Float32Array(N), D = new Float32Array(N), run = new Int16Array(N).fill(-1), along = new Float32Array(N), { F } = this;
    for (let j = 0, o = 0; j < nv; j++) for (let i = 0; i < nu; i++, o++) R[o] = this.radius(u0 + i * du, v0 + j * dv);
    const dirs = Array.from({ length: nu }, (_, i) => F.dir(u0 + i * du)), from = Array.from({ length: nu }, (_, i) => F.from(u0 + i * du, 0, 0)), W = F.V, mu = new Float32Array(N), mv = new Float32Array(N);
    for (let j = 0, o = 0; j < nv; j++) for (let i = 0; i < nu; i++, o++) for (let k = 0; k < 3; k++) pos[o * 3 + k] = from[i][k] + W[k] * (v0 + j * dv) + dirs[i][k] * R[o];
    for (let j = 0, o = 0; j < nv; j++) for (let i = 0; i < nu; i++, o++) {
      const l = (i ? o - 1 : o) * 3, r = (i < nu - 1 ? o + 1 : o) * 3, lo = (j ? o - nu : o) * 3, hi = (j < nv - 1 ? o + nu : o) * 3, kx = (i && i < nu - 1 ? 2 : 1) * du, ky = (j && j < nv - 1 ? 2 : 1) * dv;
      const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2], bx = pos[hi] - pos[lo], by = pos[hi + 1] - pos[lo + 1], bz = pos[hi + 2] - pos[lo + 2];
      let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const g = 1 / (Math.hypot(x, y, z) || 1), e = x * dirs[i][0] + y * dirs[i][1] + z * dirs[i][2] < 0 ? -g : g;
      nrm[o * 3] = x * e; nrm[o * 3 + 1] = y * e; nrm[o * 3 + 2] = z * e; mu[o] = Math.hypot(ax, ay, az) / kx; mv[o] = Math.hypot(bx, by, bz) / ky;
    }
    // distances over the surface from the middle lines
    const i0 = clamp(Math.round(-u0 / du), 0, nu - 1), j0 = clamp(Math.round(-v0 / dv), 0, nv - 1);
    for (let j = 0; j < nv; j++) { const q = j * nu; S[q + i0] = u0 + i0 * du; for (let i = i0 + 1; i < nu; i++) S[q + i] = S[q + i - 1] + ((mu[q + i] + mu[q + i - 1]) / 2) * du; for (let i = i0 - 1; i >= 0; i--) S[q + i] = S[q + i + 1] - ((mu[q + i] + mu[q + i + 1]) / 2) * du; }
    for (let i = 0; i < nu; i++) { T[j0 * nu + i] = v0 + j0 * dv; for (let j = j0 + 1; j < nv; j++) T[j * nu + i] = T[(j - 1) * nu + i] + ((mv[j * nu + i] + mv[(j - 1) * nu + i]) / 2) * dv; for (let j = j0 - 1; j >= 0; j--) T[j * nu + i] = T[(j + 1) * nu + i] - ((mv[j * nu + i] + mv[(j + 1) * nu + i]) / 2) * dv; }
    const g = { nu, nv, u0, v0, du, dv, mm, pos, nrm, s: S, t: T, d: D, run, along, mu, mv };
    if (edges) { this.#measure(g); g.free = D; if (this.shown) this.shown.#measure({ ...g, d: (g.free = new Float32Array(N)), run: run.slice(), along: along.slice() }); } return g;
  }

  /** Signed distance to the outline, found near it first and then carried across the panel. */
  #measure(g) {
    const { nu, nv, u0, v0, du, dv, mu, mv, d, run, along } = g, N = nu * nv, near = new Int32Array(N).fill(-1), E = this.edges; d.fill(1e6);
    const test = (o, k) => {
      const e = E[k], i = o % nu, j = (o / nu) | 0, ku = mu[o], kv = mv[o], x = (u0 + i * du - e.a[0]) * ku, y = (v0 + j * dv - e.a[1]) * kv, bx = (e.b[0] - e.a[0]) * ku, by = (e.b[1] - e.a[1]) * kv, ll = bx * bx + by * by || 1, t = clamp((x * bx + y * by) / ll, 0, 1), q = Math.hypot(x - bx * t, y - by * t);
      if (q < d[o] - 1e-9) { d[o] = q; near[o] = k; along[o] = t; return true; } return false;
    };
    // a brushful of points round every segment, then sweeps that hand each point its neighbours' nearest segment
    E.forEach((e, k) => {
      const steps = Math.max(1, Math.ceil(Math.hypot((e.b[0] - e.a[0]) / du, (e.b[1] - e.a[1]) / dv)));
      for (let s = 0; s <= steps; s++) { const ci = Math.round((e.a[0] + ((e.b[0] - e.a[0]) * s) / steps - u0) / du), cj = Math.round((e.a[1] + ((e.b[1] - e.a[1]) * s) / steps - v0) / dv); for (let j = Math.max(0, cj - 2); j <= Math.min(nv - 1, cj + 2); j++) for (let i = Math.max(0, ci - 2); i <= Math.min(nu - 1, ci + 2); i++) test(j * nu + i, k); }
    });
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0, o = 0; j < nv; j++) { for (let i = 0; i < nu; i++, o++) { if (i && near[o - 1] >= 0) test(o, near[o - 1]); if (j && near[o - nu] >= 0) test(o, near[o - nu]); if (i && j && near[o - nu - 1] >= 0) test(o, near[o - nu - 1]); if (j && i < nu - 1 && near[o - nu + 1] >= 0) test(o, near[o - nu + 1]); } }
      for (let j = nv - 1, o = N - 1; j >= 0; j--) { for (let i = nu - 1; i >= 0; i--, o--) { if (i < nu - 1 && near[o + 1] >= 0) test(o, near[o + 1]); if (j < nv - 1 && near[o + nu] >= 0) test(o, near[o + nu]); if (i < nu - 1 && j < nv - 1 && near[o + nu + 1] >= 0) test(o, near[o + nu + 1]); if (i && j < nv - 1 && near[o + nu - 1] >= 0) test(o, near[o + nu - 1]); } }
    }
    // inside or out, a row at a time
    const inside = new Uint8Array(nu);
    for (let j = 0; j < nv; j++) {
      const v = v0 + j * dv, xs = []; for (const e of E) if (e.a[1] > v !== e.b[1] > v) xs.push(e.a[0] + ((v - e.a[1]) / (e.b[1] - e.a[1])) * (e.b[0] - e.a[0])); xs.sort((a, b) => a - b); inside.fill(0);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - u0) / du)); i < nu && u0 + i * du <= xs[k + 1]; i++) inside[i] = 1;
      for (let i = 0; i < nu; i++) if (!inside[i]) d[j * nu + i] *= -1;
    }
    for (let o = 0; o < N; o++) { const e = E[near[o]]; run[o] = e.run; if (e.run < 0) continue; const r = this.runs[e.run], L = this.length[r.loop]; along[o] = (e.s + along[o] * e.l - r.start + L) % L; if (along[o] > r.length + (L - r.length) / 2) along[o] = 0; }
  }
}
