// Takes a panel's surface, and everything standing on it, off a part: the app builds a new surface in its place.
import { Panel, RECESS } from '../../src/armour/panel.js';
import { buildSkin } from '../../src/armour/skin.js';
import { PANELS } from './defs.mjs';
import { extract, measured } from './extract.mjs';
import { distanceTo } from './fit.mjs';

export const panelsOf = (part) => Object.keys(PANELS).filter((id) => PANELS[id].part === part);

/** Everything between RECESS below the plain plate and well above it, reaching past the outline wherever that is open air. */
export function cutter(id, dir) {
  const { panel } = extract(id, dir), M = measured(id, dir), { def, nu, nv, step, r, face, h, dom } = M, P = new Panel(panel), g = P.grid(0.25, true, 1.6);
  const reach = 1.3, out = distanceTo(dom, nu, nv); let high = 0; for (let i = 0; i < h.length; i++) if (dom[i] && h[i] > high) high = h[i];
  // open: nothing there, a side wall seen at a slant, or lower than the recess
  const open = Uint8Array.from(r, (x, i) => !dom[i] && out[i] * step < reach && (x !== x || face[i] < (def.steep ?? 0.3) || x < M.at(i) - RECESS)), lim = distanceTo(Uint8Array.from(open, (q, i) => !(q || dom[i])), nu, nv);
  for (let j = 0, o = 0; j < g.nv; j++) for (let i = 0; i < g.nu; i++, o++) {
    if (g.d[o] >= 0) { continue; }
    const x = Math.round((g.u0 + i * g.du - def.u[0]) / step), y = Math.round((g.v0 + j * g.dv - def.v[0]) / step), q = y * nu + x; if (x < 0 || y < 0 || x >= nu || y >= nv) continue;
    if (open[q]) g.d[o] = Math.min(reach + g.d[o], lim[q] * step) + 1e-3;
  }
  const skin = buildSkin(g, new Float32Array(g.d.length).fill(high + 0.6), RECESS); return { ...skin, seedU: def.seed, P };
}
/** bits: the separate solids of one part; returns the new list. Shells that merely reach into the cut (drums, rods) are left alone; icons on the plate go. */
export function cutPanels(part, bits, { Manifold, Mesh }, dir) {
  for (const id of panelsOf(part)) {
    const c = cutter(id, dir), tool = new Manifold(new Mesh({ numProp: 3, vertProperties: c.positions, triVerts: c.indices })), kept = []; let main = null, most = 0;
    const share = bits.map((b) => { const v = b.intersect(tool).volume(); if (v > most) { most = v; main = b; } return v; });
    bits.forEach((b, k) => { const all = b.volume(); if (!(share[k] > 1e-4)) kept.push(b); else if (b === main || share[k] > all * 0.25) { const left = b.subtract(tool), sub = left.decompose(); kept.push(...(sub.length > 1 ? sub.filter((s) => s.volume() > 0.5) : left.volume() > 0.15 || b === main ? sub : [])); } else kept.push(b); });
    console.log('  cut', id.padEnd(9), `${(bits.reduce((t, b) => t + b.volume(), 0) - kept.reduce((t, b) => t + b.volume(), 0)).toFixed(0)} mm³ off, ${bits.length} → ${kept.length} solids`);
    bits = kept;
  }
  return bits;
}
