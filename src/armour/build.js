// Builds one panel: its new surface and the accessories on it, as closed solids in the part's own coordinates.
import { MeshoptSimplifier } from 'meshoptimizer';
import { artKey, isGear, isPlain } from './design.js';
import { computeHeights, ZONES } from './heights.js';
import { buildGear } from './gear.js';
import { buildSkin } from './skin.js';
import { UNDER } from './panel.js';

/** Grid size: how many points at most, and how fine at best (mm). */
const QUALITY = { draft: [45e3, 0.2, 0.04], fine: [420e3, 0.12, 0.03], print: [11e5, 0.1, 0.012] };
/** Colours are four weights (trim, symbol, detail, pattern), then the material of an accessory (0: none). */
export const STRIDE = ZONES + 1;

function lighter(positions, indices, weights, error) {
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, weights, STRIDE, Array(STRIDE).fill(0.12), null, 0, error, ['ErrorAbsolute', 'Sparse'].slice(0, 1));
  const map = new Int32Array(positions.length / 3).fill(-1); let n = 0; for (let i = 0; i < idx.length; i++) { if (map[idx[i]] < 0) map[idx[i]] = n++; }
  const P = new Float32Array(n * 3), W = new Float32Array(n * STRIDE); for (let v = 0; v < map.length; v++) if (map[v] >= 0) { P.set(positions.subarray(v * 3, v * 3 + 3), map[v] * 3); W.set(weights.subarray(v * STRIDE, v * STRIDE + STRIDE), map[v] * STRIDE); }
  return { positions: P, indices: idx.map((v) => map[v]), weights: W };
}
/** fields: Map of prepared artwork by artKey. Returns { skin, gear: [{ id, ... }] }. */
export async function buildPanel({ panel, trim, scale }, d, fields, { quality = 'fine', mirrored = false } = {}) {
  await MeshoptSimplifier.ready; const get = (a) => fields.get(artKey(a)), plain = isPlain(d), gears = d.symbols.filter((s) => isGear(s.art) && !s.hidden), [most, finest, error] = QUALITY[quality], [a, b, c, e] = panel.box;
  const probe = panel.at((a + b) / 2, (c + e) / 2), area = (b - a) * (e - c) * probe.su * probe.sv * 1.15, mm = plain && !gears.length ? 0.5 : Math.max(plain ? 0.25 : finest, Math.sqrt(area / most));
  const g = panel.grid(mm), { h, w } = plain ? { h: new Float32Array(g.d.length), w: new Float32Array(g.d.length * ZONES) } : computeHeights(d, panel, g, get, { kit: { trim }, mirrored, k: scale });
  const raw = buildSkin(g, h, UNDER, w, ZONES), W = new Float32Array(raw.points * 2 * STRIDE); for (let v = 0; v < raw.points; v++) for (let k = 0; k < ZONES; k++) W[v * STRIDE + k] = raw.weights[v * ZONES + k];
  const skin = lighter(raw.positions, raw.indices, W, error);
  const gear = gears.length ? buildGear(gears, { panel, g, h }, get, mirrored, quality === 'draft' ? 0.12 : quality === 'fine' ? 0.06 : 0.04).map((m) => ({ id: m.id, ...tint(m, error) })) : [];
  return { skin, gear };
}
export function tint(m, error = 0.03) { const W = new Float32Array(m.points * 2 * STRIDE); for (let v = 0; v < m.points; v++) W[v * STRIDE + ZONES] = m.mats[v]; return lighter(m.positions, m.indices, W, error); }
