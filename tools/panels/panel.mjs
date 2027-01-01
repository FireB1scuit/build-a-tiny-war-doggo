// Everything known about one panel: where it ends, the plain plate, and what stands on it.
import { join } from 'node:path';
import { makeFrame } from '../../src/armour/frame.js';
import { readStl, repair, shellsOf } from './mesh.mjs';
import { outerMap } from './measure.mjs';
import { bareOf, close, distanceTo, domainOf, flood, open, paint, plateAt, plateUnder } from './fit.mjs';

/** Fine enough for the smallest feathers. */
export const stepOf = (def) => Math.min(0.13, Math.max(0.05, Math.max(def.u[1] - def.u[0], def.v[1] - def.v[0]) / 900));
const files = new Map();
export function source(name, dir) { if (!files.has(name)) { const m = repair(readStl(join(dir.replace(/^file:\/+/, ''), `${name}.stl`))); files.set(name, { ...m, shells: shellsOf(m) }); } return files.get(name); }

const flipped = new Map();
/** The mesh seen in a mirror, for a right-hand file measured against its left-hand sibling. */
function mirrored(name, x, dir) { if (!flipped.has(name)) { const m = source(name, dir), verts = m.verts.slice(), idx = m.idx.slice(); for (let i = 0; i < verts.length; i += 3) verts[i] = x - verts[i]; for (let i = 0; i < idx.length; i += 3) { idx[i + 1] = m.idx[i + 2]; idx[i + 2] = m.idx[i + 1]; } flipped.set(name, { ...m, verts, idx }); } return flipped.get(name); }

/** Result: the height map r, dom (1 on the panel), plate(x, y), and h: how far the original stands above the plain plate, along its normal. */
export function measure(def, dir, { step = stepOf(def), base } = {}) {
  const mesh = def.mirrorX ? mirrored(def.stl, def.mirrorX, dir) : source(def.stl, dir), M = outerMap(def, mesh, mesh.shells, step), { nu, nv, r } = M, N = nu * nv, F = makeFrame(def);
  if (def.keep) for (let i = 0; i < N; i++) if (r[i] === r[i] && !def.keep(...F.from(def.u[0] + (i % nu) * step, def.v[0] + ((i / nu) | 0) * step, r[i]))) r[i] = NaN;
  let dom = base?.dom ?? domainOf(def, M), bare = null, S = base?.S;
  if (!S) { bare = bareOf(def, M, dom, def); S = plateUnder(M, bare, def.fit); rollOff(); }
  /** Edges that fall away from the plate are part of its shape: follow those too. */
  function rollOff() {
    const out = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv), no = def.mask && paint(def, M, def.mask), low = open(Uint8Array.from(dom, (d, i) => d && !no?.[i] && r[i] === r[i] && r[i] - plateAt(S, i % nu, (i / nu) | 0) < -0.03), nu, nv, 0.15 / step);
    const on = flood(low, nu, nv, [...low.keys()].filter((i) => low[i] && out[i] < 2.5)); let n = 0; for (let i = 0; i < N; i++) if (on[i] && !bare[i] && r[i] - plateAt(S, i % nu, (i / nu) | 0) > -1.2) { bare[i] = 1; n++; } if (n) S = plateUnder(M, bare, def.fit);
  }
  const h = new Float32Array(N), at = (i) => plateAt(S, i % nu, (i / nu) | 0);
  const tilt = (x, y) => { const g = (plateAt(S, x + 1, y) - plateAt(S, x - 1, y)) / (2 * step), q = (plateAt(S, x, y + 1) - plateAt(S, x, y - 1)) / (2 * step), k = F.cyl ? F.ref / plateAt(S, x, y) : 1; return 1 / Math.hypot(1, g * k, q); };
  for (let i = 0; i < N; i++) h[i] = r[i] === r[i] ? (r[i] - at(i)) * tilt(i % nu, (i / nu) | 0) : NaN;
  if (base) return { def, ...M, dom, bare: dom, S, h, F, at };
  // openings in the plate: vents, slots
  const filled = def.filled && paint(def, M, def.filled), low = open(Uint8Array.from(dom, (d, i) => d && !filled?.[i] && !(h[i] > -0.3)), nu, nv, 0.3 / step), gone = new Uint8Array(N), seen = new Uint8Array(N), near = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv);
  for (let i = 0; i < N; i++) if (low[i] && !seen[i]) { const part = flood(low, nu, nv, [i]); let edge = false; for (let q = 0; q < N; q++) if (part[q]) { seen[q] = 1; if (near[q] < 1.5) edge = true; } for (let q = 0; q < N; q++) if (part[q]) gone[q] = edge ? 2 : 1; }
  dom = Uint8Array.from(dom, (d, i) => d && !gone[i]); dom = open(dom, nu, nv, 0.25 / step);
  return { def, ...M, dom, bare: bare ?? dom, S, h, F, at };
}
