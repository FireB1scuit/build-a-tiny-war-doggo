// The part of a panel that can be customised: the open plate inside its trims. Trims, rivets and edges stay as the kit has them.
import { ICONS, TWINS } from './defs.mjs';
import { HIDE, extract, iconArea, measured } from './extract.mjs';
import { distanceTo, flood, open, paint, plateAt } from './fit.mjs';
import { outline } from './outline.mjs';

/** Trims that are solids of their own run on beneath a decoration this wide (mm). */
const STRIP = 2.3;
/** Kept clear of the trims, and of edges that have none (mm): the seam lies on flat plate, never on an edge. */
const FOOT = 0.12, RIM = 0.3, done = new Map();
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];

/**
 * { mask: 1 where the plate is open, clear: outlines of what shows of it, if it runs on under trims, trim: 1 on a trim (carried on under the icons), top: trim height there, loops }
 * on the grid of measured(id).
 */
export function field(id, dir) {
  if (done.has(id)) return done.get(id);
  const M = measured(id, dir), { def, nu, nv, step, dom } = M, N = nu * nv, { relief } = extract(id, dir);
  const inn = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv), own = (ICONS[id] ?? []).map(([, , poly]) => iconArea(M, poly)), any = new Uint8Array(N); for (const m of own) for (let i = 0; i < N; i++) any[i] |= m[i];
  const top = relief.trim.slice(); let trim = Uint8Array.from(top, (z, i) => dom[i] && Math.abs(z) > (def.ridge ?? 0.1));
  // under an icon that lies over a trim, the trim carries on as wide and as high as it is beside it
  own.forEach((m, k) => {
    const far = distanceTo(m, nu, nv), ring = []; for (let i = 0; i < N; i++) if (!any[i] && trim[i] && far[i] * step < 1.6) ring.push(i);
    for (let i = 0; i < N; i++) if (m[i]) { trim[i] = 0; top[i] = 0; } if (ring.length * step * step < 0.3 || M.under) return;
    const width = Math.max(...ring.map((i) => inn[i])), high = median(ring.map((i) => top[i]));
    for (let i = 0; i < N; i++) if (m[i] && dom[i] && inn[i] <= width) { trim[i] = 1; top[i] = high; }
  });
  // specks are measuring noise
  const seen = new Uint8Array(N); for (let i = 0; i < N; i++) if (trim[i] && !seen[i]) { const part = flood(trim, nu, nv, [i]); let n = 0, edge = false; for (let q = 0; q < N; q++) if (part[q]) { seen[q] = 1; n++; if (inn[q] * step < 0.4) edge = true; } if (n * step * step < (edge ? 0.5 : 2)) for (let q = 0; q < N; q++) if (part[q]) trim[q] = 0; }
  if (M.under) for (let i = 0; i < N; i++) if (M.under[i]) { trim[i] = dom[i] && M.under[i] > HIDE ? 1 : 0; top[i] = 0; } // the seam is hidden beneath these
  const away = distanceTo(trim, nu, nv); let mask = Uint8Array.from(dom, (d, i) => d && !trim[i] && away[i] * step > FOOT && inn[i] * step > RIM); mask = open(mask, nu, nv, 0.4 / step);
  const hit = new Uint8Array(N); for (let i = 0; i < N; i++) if (mask[i] && !hit[i]) { const part = flood(mask, nu, nv, [i]); let n = 0; for (let q = 0; q < N; q++) if (part[q]) { hit[q] = 1; n++; } if (n * step * step < 6) for (let q = 0; q < N; q++) if (part[q]) mask[q] = 0; }
  const edging = M.under ? M.under.map((x, i) => (x && dom[i] ? 1 : 0)) : trim.slice(), met = new Uint8Array(N); for (let i = 0; i < N; i++) if (edging[i] && !met[i]) { const part = flood(edging, nu, nv, [i]); let n = 0; for (let q = 0; q < N; q++) if (part[q]) { met[q] = 1; n++; } if (n * step * step < 8) for (let q = 0; q < N; q++) if (part[q]) edging[q] = 0; } // without lone rivets
  const over = M.under && edging.map((x, i) => (x || (any[i] && inn[i] * step < STRIP && M.over[i] > M.at(i) + 0.05) ? 1 : 0)), beside = over && distanceTo(over, nu, nv), clear = M.under && outline(def, { dom: open(Uint8Array.from(mask, (d, i) => d && !over[i] && beside[i] * step > FOOT), nu, nv, 0.4 / step), nu, nv, step }, { all: true }).loops;
  const out = { M, mask, clear, trim, edging, top, own, relief, ...outline(def, { dom: mask, nu, nv, step }, { all: true }) }; done.set(id, out); return out;
}

const panels = new Map();
/**
 * What the app needs to rebuild the open plate. Its surface follows the original wherever that is bare, so the two meet
 * without a step. studs: rivets standing on it, which stay. A twin is its sibling in another place.
 */
export function panelOf(id, dir) {
  if (TWINS[id]) { const { def } = measured(id, dir); return { ...panelOf(TWINS[id].like, dir), id, frame: { kind: def.kind, o: def.o, up: def.up, out: def.out, ref: def.ref } }; }
  if (panels.has(id)) return panels.get(id);
  const { M, mask, clear, own, relief, loops } = field(id, dir), { def, nu, nv, step, r, S } = M, N = nu * nv, cell = Math.max(nu, nv) * step > 100 ? 1 : 0.5, gu = Math.floor((def.u[1] - def.u[0]) / cell) + 1, gv = Math.floor((def.v[1] - def.v[0]) / cell) + 1, R = new Float32Array(gu * gv), studs = [];
  for (const q of relief.rivets) { const x = Math.round((q.u - def.u[0]) / step), y = Math.round((q.v - def.v[0]) / step), R1 = Math.ceil(q.r / step); let on = 0; for (let b = -R1; b <= R1; b += R1) for (let a = -R1; a <= R1; a += R1) on |= mask[(y + b) * nu + x + a]; if (on) studs.push([q.u, q.v, +(q.r + 0.12).toFixed(3)]); }
  studs.push(...(def.studs ?? []));
  const off = new Float32Array(N).fill(NaN); for (let i = 0; i < N; i++) { if (!mask[i] || own.some((m) => m[i]) || r[i] !== r[i]) continue; const u = def.u[0] + (i % nu) * step, v = def.v[0] + ((i / nu) | 0) * step, e = r[i] - M.at(i); if (Math.abs(e) < 0.4 && !studs.some((q) => Math.hypot(u - q[0], v - q[1]) < q[2] + 0.1)) off[i] = e; }
  const near = (x, y, wide, every) => { const k = Math.ceil((wide * 2.5) / step); let s = 0, t = 0; for (let b = -k; b <= k; b += every) for (let a = -k; a <= k; a += every) { const X = Math.round(x) + a, Y = Math.round(y) + b; if (X < 0 || Y < 0 || X >= nu || Y >= nv) continue; const e = off[Y * nu + X]; if (e !== e) continue; const w = Math.exp(-(((X - x) ** 2 + (Y - y) ** 2) * step * step) / (2 * wide * wide)); s += e * w; t += w; } return t * (step * every) ** 2 > wide * wide * 0.25 ? s / t : null; };
  for (let j = 0; j < gv; j++) for (let i = 0; i < gu; i++) { const x = (i * cell) / step, y = (j * cell) / step; R[j * gu + i] = plateAt(S, x, y) + (near(x, y, cell * 0.45, 1) ?? near(x, y, 1.4, 3) ?? 0); }
  const out = { id, label: def.label, part: def.part, frame: { kind: def.kind, o: def.o, up: def.up, out: def.out, ref: def.ref }, u0: def.u[0], v0: def.v[0], cell, nu: gu, nv: gv, r: R, loops, ...(clear && { clear }), runs: [], studs }; panels.set(id, out); return out;
}
/** Looks up a mask of field() at (u, v), as a distance in mm: above 0 inside. */
export function signed(on, { def, nu, nv, step }) {
  const a = distanceTo(on, nu, nv), b = distanceTo(Uint8Array.from(on, (d) => !d), nu, nv), f = Float32Array.from(on, (d, i) => (b[i] - a[i] + (d ? -0.5 : 0.5)) * step);
  return (u, v) => { const x = Math.min(nu - 1.001, Math.max(0, (u - def.u[0]) / step)), y = Math.min(nv - 1.001, Math.max(0, (v - def.v[0]) / step)), i = x | 0, j = y | 0, s = x - i, t = y - j, o = j * nu + i; return (f[o] * (1 - s) + f[o + 1] * s) * (1 - t) + (f[o + nu] * (1 - s) + f[o + nu + 1] * s) * t; };
}
