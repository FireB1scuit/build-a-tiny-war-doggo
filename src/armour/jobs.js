// The heavy work behind the armour: one panel, or one set of loose accessories, turned into meshes.
// Runs in the armour workers, and in Node for the tests. Artwork arrives as prepared fields.
import { artKey, artsIn, newGear } from './design.js';
import { buildPanel, tint, STRIDE } from './build.js';
import { gearAt } from './gear.js';

/** Paint for what accessories are made of, by material number. */
export const MATERIALS = [null, '#ddd0ab', '#a3abb1', '#c99a3e', '#6b4328', '#e6d5a4', '#a3181c', '#7f7a74']; // bone, steel, brass, leather, paper, wax, fur
const RGB = MATERIALS.map((c) => (c ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : [0, 0, 0]));

/** fields: Map(artKey → field) of everything but the kit's own pieces, which come from the store. */
export async function panelParts(store, { panel, design, mirrored, quality }, fields) {
  const made = await store.load(panel), all = new Map(fields);
  for (const s of design.symbols) if (s.art.kind === 'kit' && !s.hidden) all.set(artKey(s.art), await store.piece(s.art.name));
  const { skin, gear } = await buildPanel(made, design, all, { quality, mirrored });
  return [{ id: null, ...skin }, ...gear];
}
/** Artwork a panel needs besides the kit's own pieces. */
export const artsFor = (design) => artsIn(design);

const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/**
 * An accessory in every place the kit has an ornament. anchors: [{ c: centre, s: size }]. how: { n, up } (see SPOTS).
 * middle: centre of the part, for ornaments that face outwards on both sides of it.
 */
export function spotParts({ anchors, how, middle, name, mirrored, quality }, fields) {
  const field = fields.get(`gear:${name}`); if (!field) return [];
  return anchors.map(({ c, s }, i) => {
    const n = how.n.some((v) => v) ? how.n : [Math.sign(c[0] - middle[0]) || 1, 0, 0], up = unit(sub(how.up, n.map((v) => v * dot(how.up, n)))), right = cross(up, n), across = (v) => Math.abs(v[0]) * s[0] + Math.abs(v[1]) * s[1] + Math.abs(v[2]) * s[2];
    const size = Math.max(across(up), across(right)) * 1.15, deep = across(n), p = c.map((v, k) => v - n[k] * deep * 0.45), g = newGear({ kind: 'gear', name }, 1);
    const layer = { ...g, size, rotation: 0, sag: 0, rigid: true, flip: mirrored, height: Math.min(1, (deep * 1.1) / Math.max(0.1, size * depthOf(name))) };
    return { id: `${i}`, ...tint(gearAt(layer, { p, n, up, right, u: 0, v: 0 }, field, quality === 'print' ? 0.04 : 0.08), quality === 'print' ? 0.012 : 0.04) };
  });
}
import { gearInfo } from '../art/gear.js';
const depthOf = (name) => { const g = gearInfo(name); return g ? g.tall / g.size : 0.4; };

/** All solids as one mesh, for printing. */
export function joined(parts) {
  const nv = parts.reduce((t, p) => t + p.positions.length, 0), ni = parts.reduce((t, p) => t + p.indices.length, 0), positions = new Float32Array(nv), indices = new Uint32Array(ni); let v = 0, i = 0;
  for (const p of parts) { positions.set(p.positions, v); for (let k = 0; k < p.indices.length; k++) indices[i + k] = p.indices[k] + v / 3; v += p.positions.length; i += p.indices.length; }
  return { positions, indices };
}
/** Volume (mm³) and its centre: [volume, x, y, z]. */
export function massOf({ positions: P, indices: I }) {
  let m = 0, x = 0, y = 0, z = 0; const [ox, oy, oz] = P; // measured from a corner of the mesh, to keep the numbers small
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ax = P[a] - ox, ay = P[a + 1] - oy, az = P[a + 2] - oz, bx = P[b] - ox, by = P[b + 1] - oy, bz = P[b + 2] - oz, cx = P[c] - ox, cy = P[c + 1] - oy, cz = P[c + 2] - oz;
    const v = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6; m += v; x += (v * (ax + bx + cx)) / 4; y += (v * (ay + by + cy)) / 4; z += (v * (az + bz + cz)) / 4;
  }
  return Math.abs(m) > 1e-9 ? [m, x / m + ox, y / m + oy, z / m + oz] : [0, 0, 0, 0];
}

/** Triangles narrower than this lean any which way (mm). */
const NEEDLE = 0.04;
/**
 * All solids as one mesh for the screen: smooth shading except across sharp edges, and paint for every point.
 * zone: weights of trim, symbol and pattern, and a spare. piece: an accessory's own colour (and 255 where there is one).
 * groups: [{ id, start, count }], which accessory each stretch of `index` belongs to (null: the panel itself).
 */
export function display(parts, crease = Math.cos(Math.PI / 4.5)) {
  const P = [], N = [], Z = [], C = [], idx = [], groups = [];
  for (const { id, positions: pos, indices: I, weights: W } of parts) {
    const start = idx.length, tris = I.length / 3, fn = new Float32Array(I.length), len = new Float32Array(tris), at = new Uint32Array(pos.length / 3 + 1), thin = new Uint8Array(tris);
    for (let t = 0; t < tris; t++) {
      const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      fn[t * 3] = uy * vz - uz * vy; fn[t * 3 + 1] = uz * vx - ux * vz; fn[t * 3 + 2] = ux * vy - uy * vx; len[t] = Math.hypot(fn[t * 3], fn[t * 3 + 1], fn[t * 3 + 2]) || 1e-12;
      thin[t] = len[t] < NEEDLE * Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) ? 1 : 0;
      for (let k = 0; k < 3; k++) at[I[t * 3 + k] + 1]++;
    }
    for (let v = 1; v < at.length; v++) at[v] += at[v - 1];
    const fill = at.slice(), round = new Uint32Array(I.length), out = new Uint32Array(I.length); for (let i = 0; i < I.length; i++) round[fill[I[i]]++] = i;
    for (let v = 0; v < at.length - 1; v++) {
      const made = []; // the copies of this point, one per distinct normal
      for (let j = at[v]; j < at[v + 1]; j++) {
        const i = round[j]; let t = (i / 3) | 0; if (thin[t]) for (let q = at[v]; q < at[v + 1]; q++) { const o = (round[q] / 3) | 0; if (len[o] > len[t]) t = o; } // shaded like the surface it lies in
        let x = 0, y = 0, z = 0;
        for (let q = at[v]; q < at[v + 1]; q++) { const o = (round[q] / 3) | 0; if (fn[o * 3] * fn[t * 3] + fn[o * 3 + 1] * fn[t * 3 + 1] + fn[o * 3 + 2] * fn[t * 3 + 2] >= crease * len[o] * len[t]) { x += fn[o * 3]; y += fn[o * 3 + 1]; z += fn[o * 3 + 2]; } }
        const l = 127 / (Math.hypot(x, y, z) || 1); x = Math.round(x * l); y = Math.round(y * l); z = Math.round(z * l);
        let hit = made.find((m) => m.x === x && m.y === y && m.z === z);
        if (!hit) {
          hit = { x, y, z, at: P.length / 3 }; made.push(hit); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); N.push(x, y, z, 0);
          const w = v * STRIDE, mat = Math.round(W[w + STRIDE - 1]), c = RGB[mat] ?? RGB[2]; for (let k = 0; k < 4; k++) Z.push(k < STRIDE - 1 ? W[w + k] * 255 : 0); C.push(c[0], c[1], c[2], mat ? 255 : 0);
        }
        out[i] = hit.at;
      }
    }
    for (const i of out) idx.push(i); groups.push({ id, start, count: I.length });
  }
  return { position: Float32Array.from(P), normal: Int8Array.from(N), zone: Uint8Array.from(Z, (v) => Math.max(0, Math.min(255, v))), piece: Uint8Array.from(C), index: Uint32Array.from(idx), groups, mass: massOf(joined(parts)) };
}
