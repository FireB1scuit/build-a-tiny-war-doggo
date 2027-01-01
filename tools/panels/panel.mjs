// Everything known about one panel: where it ends, the plain plate, and what stands on it.
import { join } from 'node:path';
import { makeFrame } from '../../src/armour/frame.js';
import { readStl, repair, shellsOf } from './mesh.mjs';
import { outerMap } from './measure.mjs';
import { bareOf, close, distanceTo, domainOf, flood, open, paint, plateAt, plateUnder } from './fit.mjs';

/** Fine enough for the smallest feathers. */
export const stepOf = (def) => Math.min(0.13, Math.max(0.05, Math.max(def.u[1] - def.u[0], def.v[1] - def.v[0]) / 900));
/** Beneath a trim the plate is followed this far: beyond, it bends away (mm). */
const PAST = 1.6, files = new Map();
export function source(name, dir) { if (!files.has(name)) { const m = repair(readStl(join(dir.replace(/^file:\/+/, ''), `${name}.stl`))); files.set(name, { ...m, shells: shellsOf(m) }); } return files.get(name); }

const flipped = new Map();
/** The mesh seen in a mirror, for a right-hand file measured against its left-hand sibling. */
function mirrored(name, x, dir) { if (!flipped.has(name)) { const m = source(name, dir), verts = m.verts.slice(), idx = m.idx.slice(); for (let i = 0; i < verts.length; i += 3) verts[i] = x - verts[i]; for (let i = 0; i < idx.length; i += 3) { idx[i + 1] = m.idx[i + 2]; idx[i + 2] = m.idx[i + 1]; } flipped.set(name, { ...m, verts, idx }); } return flipped.get(name); }

/** Result: the height map r, dom (1 on the panel), plate(x, y), and h: how far the original stands above the plain plate, along its normal. */
export function measure(def, dir, { step = stepOf(def), base } = {}) {
  const mesh = def.mirrorX ? mirrored(def.stl, def.mirrorX, dir) : source(def.stl, dir), M = outerMap(def, mesh, mesh.shells, step), { nu, nv } = M, N = nu * nv, F = makeFrame(def);
  const keep = (r) => { if (def.keep) for (let i = 0; i < N; i++) if (r[i] === r[i] && !def.keep(...F.from(def.u[0] + (i % nu) * step, def.v[0] + ((i / nu) | 0) * step, r[i]))) r[i] = NaN; return r; }; let r = keep(M.r);
  let dom = base?.dom ?? domainOf(def, M), bare = null, S = base?.S, under = null, over = null;
  // trims that are solids of their own: look at the plate that runs on beneath them instead. under: how far in from the open plate, mm. over: how high those trims are, also where a decoration lies on them
  if (def.trims) { const ids = loose(def, M), on = Uint8Array.from(M.shell, (s) => ids.has(s)), mid = Math.round((def.seed[1] - def.v[0]) / step) * nu + Math.round((def.seed[0] - def.u[0]) / step); under = distanceTo(flood(Uint8Array.from(dom, (d, i) => d && !on[i]), nu, nv, [mid]), nu, nv).map((d, i) => (on[i] || dom[i] ? d * step : 0)); r = M.r = keep(outerMap(def, mesh, mesh.shells, step, ids).r); over = outerMap(def, mesh, mesh.shells, step, new Set(Array.from(mesh.shells).filter((s) => !ids.has(s)))).r; }
  if (!S) { bare = bareOf(def, M, dom, def); if (under) { const far = distanceTo(Uint8Array.from(dom, (d, i) => d && !under[i]), nu, nv), mid = (i) => under[i] < PAST && far[i] * step < PAST; bare = bare.map((b, i) => (b && mid(i) ? 1 : 0)); } S = plateUnder(M, bare, def.fit); if (def.gaps) { const gap = paint(def, M, def.gaps), d = (i) => r[i] - plateAt(S, i % nu, (i / nu) | 0); for (let i = 0; i < N; i++) if (gap[i] && M.face[i] > 0.6 && d(i) < -0.03) bare[i] = 1; S = plateUnder(M, bare, def.fit); } rollOff(); }
  /** Edges that fall away from the plate are part of its shape: follow those too. */
  function rollOff() {
    const out = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv), no = def.mask && paint(def, M, def.mask), low = open(Uint8Array.from(dom, (d, i) => d && !no?.[i] && !under && r[i] === r[i] && r[i] - plateAt(S, i % nu, (i / nu) | 0) < -0.03), nu, nv, 0.15 / step);
    const on = flood(low, nu, nv, [...low.keys()].filter((i) => low[i] && out[i] < 2.5)); let n = 0; for (let i = 0; i < N; i++) if (on[i] && !bare[i] && r[i] - plateAt(S, i % nu, (i / nu) | 0) > -1.2) { bare[i] = 1; n++; } if (n) S = plateUnder(M, bare, def.fit);
  }
  const h = new Float32Array(N), at = (i) => plateAt(S, i % nu, (i / nu) | 0);
  const tilt = (x, y) => { const g = (plateAt(S, x + 1, y) - plateAt(S, x - 1, y)) / (2 * step), q = (plateAt(S, x, y + 1) - plateAt(S, x, y - 1)) / (2 * step), k = F.cyl ? F.ref / plateAt(S, x, y) : 1; return 1 / Math.hypot(1, g * k, q); };
  for (let i = 0; i < N; i++) h[i] = r[i] === r[i] ? (r[i] - at(i)) * tilt(i % nu, (i / nu) | 0) : NaN;
  if (base) return { def, ...M, dom, bare: dom, S, h, F, at };
  // openings in the plate: vents, slots
  const filled = def.filled && paint(def, M, def.filled), low = open(Uint8Array.from(dom, (d, i) => d && !filled?.[i] && !under?.[i] && !(h[i] > -0.3)), nu, nv, 0.3 / step), gone = new Uint8Array(N), seen = new Uint8Array(N), near = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv);
  for (let i = 0; i < N; i++) if (low[i] && !seen[i]) { const part = flood(low, nu, nv, [i]); let edge = false; for (let q = 0; q < N; q++) if (part[q]) { seen[q] = 1; if (near[q] < 1.5) edge = true; } for (let q = 0; q < N; q++) if (part[q]) gone[q] = edge ? 2 : 1; }
  dom = Uint8Array.from(dom, (d, i) => d && !gone[i]); dom = open(dom, nu, nv, 0.25 / step);
  return { def, ...M, dom, bare: bare ?? dom, S, h, F, at, under, over };
}
/** The solids of def.trims, with the rivets standing on them. */
function loose(def, { shell, nu, nv, step }) {
  const ids = new Set(def.trims.map(([u, v]) => shell[Math.round((v - def.v[0]) / step) * nu + Math.round((u - def.u[0]) / step)])), all = new Map();
  for (let i = nu; i < nu * (nv - 1); i++) { const s = shell[i]; if (s < 0 || ids.has(s)) continue; let c = all.get(s); if (!c) all.set(s, (c = { n: 0, rim: 0, on: 0 })); c.n++; for (const q of [i - 1, i + 1, i - nu, i + nu]) if (shell[q] !== s) { c.rim++; if (ids.has(shell[q])) c.on++; } }
  for (const [s, c] of all) if (c.n * step * step < 8 && c.on > c.rim * 0.7) ids.add(s); return ids;
}
