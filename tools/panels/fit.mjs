// Finds a panel's outline and the plain plate under its decoration.

const index = (nu, nv) => (x, y) => y * nu + x;

import { distanceTo } from '../../src/armour/distance.js';
export { distanceTo };
export function flood(ok, nu, nv, seeds, join = () => true) {
  const out = new Uint8Array(nu * nv), todo = seeds.filter((i) => ok[i]); for (const i of todo) out[i] = 1;
  while (todo.length) { const i = todo.pop(), x = i % nu, y = (i / nu) | 0; for (const [q, can] of [[i - 1, x > 0], [i + 1, x < nu - 1], [i - nu, y > 0], [i + nu, y < nv - 1]]) if (can && !out[q] && ok[q] && join(i, q)) { out[q] = 1; todo.push(q); } }
  return out;
}
const grow = (m, nu, nv, px) => Uint8Array.from(distanceTo(m, nu, nv), (d) => d <= px);
const shrink = (m, nu, nv, px) => Uint8Array.from(distanceTo(Uint8Array.from(m, (v) => !v), nu, nv), (d) => d > px);
export const close = (m, nu, nv, px) => shrink(grow(m, nu, nv, px), nu, nv, px);
export const open = (m, nu, nv, px) => grow(shrink(m, nu, nv, px), nu, nv, px);
const inPoly = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
export const paint = (def, M, polys) => { const out = new Uint8Array(M.nu * M.nv); for (let y = 0; y < M.nv; y++) for (let x = 0; x < M.nu; x++) if (polys.some((P) => inPoly(P, def.u[0] + x * M.step, def.v[0] + y * M.step))) out[y * M.nu + x] = 1; return out; };

/**
 * The plate's own area: everything reached from the middle without crossing a cliff or a side wall, holes filled.
 * def.within: polygon it must stay inside. def.jump: height of a cliff, mm. def.holes: polygons left alone.
 */
export function domainOf(def, M) {
  const { nu, nv, r, face, step } = M, { jump = 1.3, steep = 0.3, seed = [0, 0] } = def, N = nu * nv, ok = new Uint8Array(N), lim = def.within && paint(def, M, [def.within]);
  for (let i = 0; i < N; i++) ok[i] = r[i] === r[i] && face[i] > steep && (!lim || lim[i]);
  const at = index(nu, nv)(Math.round((seed[0] - def.u[0]) / step), Math.round((seed[1] - def.v[0]) / step));
  let d = flood(ok, nu, nv, [at], (a, b) => Math.abs(r[a] - r[b]) < jump);
  d = close(d, nu, nv, 0.5 / step);
  const edge = []; for (let x = 0; x < nu; x++) edge.push(x, (nv - 1) * nu + x); for (let y = 0; y < nv; y++) edge.push(y * nu, y * nu + nu - 1);
  const outside = flood(Uint8Array.from(d, (v) => !v), nu, nv, edge); d = Uint8Array.from(outside, (v) => !v);
  if (lim) d = Uint8Array.from(d, (v, i) => v && lim[i]);
  d = open(d, nu, nv, 0.3 / step);
  if (def.holes) { const h = paint(def, M, def.holes); d = Uint8Array.from(d, (v, i) => v && !h[i]); }
  return d;
}

/**
 * Bare plate: what can be reached from the seeds without crossing a step or a crease. Decoration always starts at one.
 * edge: how sharp a bend counts, mm per pixel step.
 */
export function bareOf(def, M, domain, { edge = 0.05 } = {}) {
  const { nu, nv, r, step } = M, N = nu * nv, ok = new Uint8Array(N);
  for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++) {
    const i = y * nu + x; if (!domain[i]) continue;
    const bend = (d) => { const a = r[i - d], b = r[i + d]; return a === a && b === b ? Math.abs(a - 2 * r[i] + b) : 0; };
    ok[i] = (x && x < nu - 1 ? bend(1) : 0) < edge && (y && y < nv - 1 ? bend(nu) : 0) < edge ? 1 : 0;
  }
  const seeds = (def.bare ?? [def.seed ?? [0, 0]]).map(([u, v]) => Math.round((v - def.v[0]) / step) * nu + Math.round((u - def.u[0]) / step));
  if (def.mask) { const no = paint(def, M, def.mask); for (let i = 0; i < N; i++) if (no[i]) ok[i] = 0; }
  if (def.band) { const d = distanceTo(Uint8Array.from(domain, (v) => !v), nu, nv); for (let i = 0; i < N; i++) if (d[i] * step < def.band) ok[i] = 0; }
  return shrink(close(flood(ok, nu, nv, seeds), nu, nv, 1.5), nu, nv, 0.3 / step);
}

/** The plain plate: follows the bare parts and carries on smoothly under everything else. */
export function plateUnder(M, bare, { cells = 0.5, stiff = 1.2 } = {}) {
  const k0 = Math.max(1, Math.round(cells / M.step)); let was = null;
  for (const mult of [16, 8, 4, 2, 1]) {
    const k = k0 * mult, nu = Math.ceil((M.nu - 1) / k) + 1, nv = Math.ceil((M.nv - 1) / k) + 1, N = nu * nv, data = new Float64Array(N), w = new Float64Array(N);
    for (let y = 0; y < M.nv; y++) for (let x = 0; x < M.nu; x++) { const i = y * M.nu + x; if (!bare[i]) continue; const X = x / k, Y = y / k, a = Math.round(X), b = Math.round(Y); if (Math.abs(X - a) * k > 0.6 || Math.abs(Y - b) * k > 0.6) continue; data[b * nu + a] += M.r[i]; w[b * nu + a]++; }
    let sum = 0, n = 0; for (let i = 0; i < N; i++) if (w[i]) { data[i] /= w[i]; w[i] = 1; sum += data[i]; n++; }
    if (!n) continue;
    let s = new Float64Array(N).fill(sum / n);
    if (was) for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++) s[y * nu + x] = plateAt(was, x * k, y * k);
    was = { s: solve(w, data, s, nu, nv, stiff ** 4, mult > 2 ? 4000 : 600), nu, nv, k };
  }
  return was;
}
function solve(w, data, x0, nu, nv, lam, iters) {
  const N = nu * nv, x = Float64Array.from(x0), Ap = new Float64Array(N);
  const A = (p, out) => {
    for (let i = 0; i < N; i++) out[i] = (w[i] + 1e-9) * p[i];
    for (let y = 0; y < nv; y++) for (let X = 1, i = y * nu + 1; X < nu - 1; X++, i++) { const d = lam * (p[i - 1] - 2 * p[i] + p[i + 1]); out[i - 1] += d; out[i] -= 2 * d; out[i + 1] += d; }
    for (let i = nu; i < N - nu; i++) { const d = lam * (p[i - nu] - 2 * p[i] + p[i + nu]); out[i - nu] += d; out[i] -= 2 * d; out[i + nu] += d; }
    for (let y = 0; y < nv - 1; y++) for (let X = 0, i = y * nu; X < nu - 1; X++, i++) { const d = 2 * lam * (p[i] - p[i + 1] - p[i + nu] + p[i + nu + 1]); out[i] += d; out[i + 1] -= d; out[i + nu] -= d; out[i + nu + 1] += d; }
  };
  A(x, Ap); const r = new Float64Array(N), M = new Float64Array(N); let rz = 0;
  for (let i = 0; i < N; i++) { r[i] = w[i] * data[i] - Ap[i] + 1e-9 * x[i]; M[i] = 1 / (w[i] + lam * 20); }
  const z = r.map((v, i) => v * M[i]), p = Float64Array.from(z); for (let i = 0; i < N; i++) rz += r[i] * z[i];
  for (let it = 0; it < iters && rz > 1e-14; it++) {
    A(p, Ap); let pa = 0; for (let i = 0; i < N; i++) pa += p[i] * Ap[i]; const a = rz / pa; let n = 0;
    for (let i = 0; i < N; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; z[i] = r[i] * M[i]; n += r[i] * z[i]; }
    const b = n / rz; rz = n; for (let i = 0; i < N; i++) p[i] = z[i] + b * p[i];
  }
  return x;
}
export const plateAt = (S, X, Y) => { const a = Math.min(S.nu - 1.001, Math.max(0, X / S.k)), b = Math.min(S.nv - 1.001, Math.max(0, Y / S.k)), i = a | 0, j = b | 0, u = a - i, v = b - j, o = j * S.nu + i; return (S.s[o] * (1 - u) + S.s[o + 1] * u) * (1 - v) + (S.s[o + S.nu] * (1 - u) + S.s[o + S.nu + 1] * u) * v; };
