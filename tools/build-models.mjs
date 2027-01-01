// Converts the source STLs into the compact meshes the site uses.
//   node tools/build-models.mjs ["original files"] [public/models]
// Every part gets two meshes: a light preview and a print mesh that stays within
// PRINT_ERROR mm of the source. Units are mm; part-local coordinates are centred on the
// source bounding box (centre kept in the manifest so the original frame can be restored).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { BufferGeometry, BufferAttribute, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import manifold from 'manifold-3d';
import { FRONT } from '../src/rig.js';
import { repair } from './panels/mesh.mjs';
import { cutPanels, panelsOf } from './panels/cut.mjs';

const PRINT_ERROR = 0.012;
const PREVIEW_ERROR = 0.12;

// Some kit files are several solids in one. These are taken apart so the app can move them separately.
// Each rule looks at one shell's bounding box (source frame) and names the part it belongs to. Small shells
// (rivets) return nothing and go with the nearest larger one.
const size = (b, k) => b.max[k] - b.min[k];
/**
 * A front toe hinges at two round drums: foot bracket | middle | tip, plus two sorts of piston. The square blocks at
 * the piston ends belong to the pistons and swivel with them. The lower ends of the two small ones are moulded into
 * the middle piece, hinge pin and all, so those are cut out and set on the end of the rods.
 */
const frontToe = ({ part: id, axle, tipAxle, struts }) => Object.assign((b) => {
  const drum1 = [axle.y, axle.z], drum2 = [tipAxle.y, tipAxle.z], from = b.min[2] - drum1[1], mid = (b.min[2] + b.max[2]) / 2;
  if (b.max[1] < drum2[0] - 6) return `${id}-tip`;
  if (Math.max(size(b, 0), size(b, 1), size(b, 2)) < 3.5) return null;
  const centre = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2), at = (y, z, r) => Math.hypot(centre[1] - y, centre[2] - z) < r;
  if (size(b, 0) < 6 && at(drum1[0] + 5.6, drum1[1] - 6.9, 1)) return `${id}-struts`;
  if (size(b, 0) < 9 && (at(drum1[0] + 4.1, drum1[1] + 4.3, 1) || at(drum1[0] + 8, drum1[1] + 5.2, 1) || at(drum2[0] + 5.5, drum2[1] + 5.4, 1))) return `${id}-piston`;
  if (mid > drum2[1] + 2) return `${id}-tip`;
  if (from < -9) return `${id}-base`;
  if (from < -5) return `${id}-struts`;
  const onPiston = b.max[1] > drum2[0] + 8 && b.min[2] > drum1[1] + 6 && b.max[2] < drum2[1] + 6 && size(b, 0) < 8;
  if (onPiston) return `${id}-piston`;
  return mid > drum2[1] - 1.5 || b.max[2] > drum2[1] + 4.3 ? `${id}-tip` : `${id}-mid`;
}, {
  carve: {
    from: `${id}-mid`, to: `${id}-struts`, shift: struts.b.clone().sub(struts.seat).toArray(),
    // the eagle block reaches into the gap around the drum, where it would show once it swivels: shorten it and close the gap
    plug: { lo: [axle.x - 4.6, axle.y + 2.6, axle.z + 1.2], hi: [axle.x + 4.6, axle.y + 5.3, axle.z + 4.4] },
    trim: { from: `${id}-piston`, lo: [axle.x - 9, axle.y - 9, axle.z - 9], hi: [axle.x + 9, axle.y + 4.6, axle.z + 4.4] },
    boxes: [-1, 1].map((side) => {
      const x = [5.85, 9.85].map((v) => axle.x + v * side).sort((a, b) => a - b), lo = [x[0], axle.y + 4.3, axle.z + 1], hi = [x[1], axle.y + 12, axle.z + 7.15];
      return { lo, hi, clear: { lo: side < 0 ? [lo[0] - 2, lo[1], lo[2]] : lo, hi: side > 0 ? [hi[0] + 2, hi[1], hi[2]] : hi } };
    }),
  },
});
/** Piston tubes that are solids of their own, so they can swivel with the rod. lo, hi: box around them. */
const tubeIn = (id, lo, hi) => (b) => (lo.every((v, k) => b.min[k] > v) && hi.every((v, k) => b.max[k] < v) ? `${id}-tube` : id);
const SPLIT = {
  'upper-leg-l': tubeIn('upper-leg-l', [686.8, 597.9, 103.5], [695.9, 607.9, 119.4]),
  'mid-leg-l': tubeIn('mid-leg-l', [681.6, 578.2, 62.9], [699.9, 587, 78.1]),
  'middle-toe': frontToe(FRONT.middle),
  'side-toe': frontToe(FRONT.side),
  // only the bracket that holds the rear toe is used from the one-piece foot: the loose foot parts lack it
  foot: (b) => ([548.9, 631, -35].every((v, k) => b.min[k] > v) && [566.4, 639, -20].every((v, k) => b.max[k] < v) ? 'rear-toe-bracket' : 'drop'),
};

// Not used by the app: the Mega Bolter whose socket is too wide for the arm ball (the "Fixed" version replaces it), the
// second shin plate (the same plate with an eagle, see tools/panels) and right-hand parts that mirror the left ones.
let solids; // boolean engine, loaded when a worker starts
const SKIP = new Set(['mega-bolter', 'leg-armor-2', 'upper-leg-r', 'mid-leg-r', 'rear-reactor-r']);

export const slug = (f) => basename(f, '.stl').replace(/ x\d+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^leg-armor-1$/, 'leg-armor');

// Ornaments away from the armour panels become parts of their own, `<part>~<kind>`, so each can be left off or swapped.
// Most are separate solids, known by their triangle count: every skull in the kit is the same sculpt.
const ORNAMENT = (id, b) => {
  const n = b.idx.length / 3;
  if (n > 16400 && n < 16800) return 'skull';
  if (n > 15000 && n < 15100 && size(b, 0) < 8) return 'eagle';
  if (id === 'hip-piston') return n === 3176 ? 'cog' : n === 1368 ? 'plate' : null;
  return id === 'mid-leg-l' && n === 8208 ? 'plate' : null;
};
/** Others are fused on and get cut off: everything inside a box, outside a round tube if there is one. */
const box = (lo, hi) => ({ lo, hi });
const FUSED = {
  'leg-piston': [
    { kind: 'eagle', ...box([355, 565.45, 90], [363.3, 580.15, 103]), tube: { x: 363.366, z: 96.5, r: 2.56 } },
    { kind: 'cog', ...box([355, 580.7, 93.2], [359.68, 588, 99.8]) },
  ],
  'warhound-mega-bolter-fixed': [
    ...[[106.4, 112], [64, 69.36]].map(([a, b]) => ({ kind: 'skull', ...box([a, 13.6, 14.5], [b, 18.9, 21.5]) })),
    ...[[108.78, 114], [62, 66.97]].map(([a, b]) => ({ kind: 'scroll', ...box([a, -25.8, 26.2], [b, -2.6, 31.4]) })),
  ],
};

function readStl(file) {
  const b = readFileSync(file);
  const n = b.readUInt32LE(80);
  if (84 + n * 50 !== b.length) throw new Error(`${file}: not a binary STL`);
  const pos = new Float32Array(n * 9);
  for (let t = 0, o = 96, k = 0; t < n; t++, o += 14) for (let i = 0; i < 9; i++, o += 4) pos[k++] = b.readFloatLE(o);
  return pos;
}

function weld(pos) {
  const map = new Map(), verts = [], idx = [];
  const bits = new Uint32Array(pos.buffer);
  for (let i = 0; i < pos.length; i += 3) {
    const key = `${bits[i]},${bits[i + 1]},${bits[i + 2]}`;
    let v = map.get(key);
    if (v === undefined) { v = verts.length / 3; map.set(key, v); verts.push(pos[i], pos[i + 1], pos[i + 2]); }
    idx.push(v);
  }
  const out = [];
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  return { verts: new Float32Array(verts), idx: new Uint32Array(out) };
}

/** Cuts boxes out of one solid and hands the pieces, and the rivets on them, to another part. Returns the grown vertex list. */
function carve(verts, shells, { from, to, shift, boxes, trim, plug }) {
  const { Manifold, Mesh } = solids, grown = Array.from(verts), body = shells.filter((b) => b.id === from).sort((a, b) => b.max[0] - b.min[0] + b.max[2] - b.min[2] - (a.max[0] - a.min[0] + a.max[2] - a.min[2]))[0];
  const solid = (idx) => { const m = new Map(), v = [], t = []; for (const i of idx) { if (!m.has(i)) { m.set(i, v.length / 3); v.push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]); } t.push(m.get(i)); } return new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(v), triVerts: new Uint32Array(t) })); };
  const put = (m, id, d = [0, 0, 0]) => { const { vertProperties: v, triVerts: t, numProp: n } = m.getMesh(), base = grown.length / 3; for (let i = 0; i < v.length; i += n) grown.push(v[i] + d[0], v[i + 1] + d[1], v[i + 2] + d[2]); return { id, idx: Array.from(t, (i) => i + base) }; };
  const cube = ({ lo, hi }) => Manifold.cube(hi.map((v, k) => v - lo[k])).translate(lo);
  let rest = solid(body.idx).add(cube(plug)); const made = [];
  for (const b of boxes) {
    const piece = rest.intersect(cube(b)); if (!(piece.volume() > 5)) throw new Error(`nothing to cut out of ${from}`);
    made.push(put(piece, to, shift)); rest = rest.subtract(cube(b.clear));
  }
  const kept = shells.filter((b) => b !== body).flatMap((b) => {
    const c = b.min.map((m, k) => (m + b.max[k]) / 2), on = b.id === from && Math.max(...b.min.map((m, k) => b.max[k] - m)) < 3.5 && boxes.some(({ clear }) => c.every((v, k) => v > clear.lo[k] && v < clear.hi[k] + (k === 1 ? 2 : 0)));
    if (b.id === trim.from && b.max[0] - b.min[0] > 7.8) return [put(solid(b.idx).subtract(cube(trim)), b.id)];
    return on ? [put(solid(b.idx), to, shift)] : [b];
  });
  const all = [...kept, put(rest, from), ...made]; // adds to grown, so it comes first
  return { verts: new Float32Array(grown), shells: all };
}

/** Sorts the connected shells of a mesh into named parts. */
function split({ verts, idx }, rule, whole) {
  const root = Uint32Array.from({ length: verts.length / 3 }, (_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < idx.length; i += 3) { root[find(idx[i])] = find(idx[i + 1]); root[find(idx[i + 1])] = find(idx[i + 2]); }
  const shells = new Map();
  for (let i = 0; i < idx.length; i++) {
    const r = find(idx[i]); if (!shells.has(r)) shells.set(r, { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], idx: [] });
    const b = shells.get(r); b.idx.push(idx[i]);
    for (let k = 0; k < 3; k++) { const v = verts[idx[i] * 3 + k]; if (v < b.min[k]) b.min[k] = v; if (v > b.max[k]) b.max[k] = v; }
  }
  const parts = new Map(), big = [], small = [];
  const extra = (b) => ORNAMENT(whole, b); // joins the nearest larger solid, under a name of its own
  for (const b of shells.values()) { const kind = extra(b), id = !kind && rule(b); if (id) { big.push({ ...b, id }); } else small.push({ ...b, kind }); }
  for (const b of big) {
    if (small.length) { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(verts, 3)); g.setIndex(new BufferAttribute(Uint32Array.from(b.idx), 1)); b.bvh = new MeshBVH(g); }
  }
  for (const b of small) {
    const c = new Vector3(...b.min.map((m, k) => (m + b.max[k]) / 2)); let best = Infinity;
    for (const o of big) { const d = o.bvh.closestPointToPoint(c, {}, 0, best)?.distance ?? Infinity; if (d < best) { best = d; b.id = b.kind ? `${o.id}~${b.kind}` : o.id; } }
  }
  let all = [...big, ...small];
  if (rule.carve) ({ verts, shells: all } = carve(verts, all, rule.carve));
  for (const b of all) { const l = parts.get(b.id) ?? []; for (const v of b.idx) l.push(v); parts.set(b.id, l); }
  for (const id of parts.keys()) if (id.startsWith('drop')) parts.delete(id);
  return [...parts].map(([id, faces]) => {
    const map = new Map(), kept = [], out = [];
    for (const v of faces) { if (!map.has(v)) { map.set(v, kept.length / 3); kept.push(verts[v * 3], verts[v * 3 + 1], verts[v * 3 + 2]); } out.push(map.get(v)); }
    return { id, verts: new Float32Array(kept), idx: new Uint32Array(out) };
  });
}

/**
 * Real volume (mm³) and centre of a part whose solids overlap, for the balance check: [volume, x, y, z],
 * once as solid plastic and once as a skin of WALL mm. Counted on a grid, inside = winding number above 0.
 */
const CELL = 0.5, WALL = 1.5;
function massOf(verts, idx, min, max) {
  const lo = min.map((m) => m - CELL * 1.37), n = max.map((m, k) => Math.ceil((m - lo[k]) / CELL) + 2), [nx, ny, nz] = n, W = new Int16Array(nx * ny * (nz + 1));
  const at = (v, k) => (verts[v * 3 + k] - lo[k]) / CELL;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], ax = at(a, 0), ay = at(a, 1), az = at(a, 2), bx = at(b, 0), by = at(b, 1), bz = at(b, 2), cx = at(c, 0), cy = at(c, 1), cz = at(c, 2);
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-12) continue;
    for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) for (let y = Math.ceil(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++) {
      const X = x + 1.3e-5, Y = y + 2.7e-5, u = ((bx - X) * (cy - Y) - (by - Y) * (cx - X)) / area, v = ((cx - X) * (ay - Y) - (cy - Y) * (ax - X)) / area, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      W[(x * ny + y) * (nz + 1) + Math.max(0, Math.min(nz, Math.ceil(u * az + v * bz + w * cz)))] += area > 0 ? -1 : 1;
    }
  }
  const D = new Uint8Array(W.length), sy = nz + 1, sx = ny * sy, deep = Math.round(WALL / CELL) + 1;
  for (let i = 0, w = 0; i < W.length; i++) { if (i % sy === 0) w = 0; w += W[i]; D[i] = w > 0 ? deep : 0; }
  for (let i = sx; i < D.length; i++) if (D[i]) D[i] = Math.min(D[i], D[i - 1] + 1, D[i - sy] + 1, D[i - sx] + 1);
  for (let i = D.length - sx - 1; i >= 0; i--) if (D[i]) D[i] = Math.min(D[i], D[i + 1] + 1, D[i + sy] + 1, D[i + sx] + 1);
  const sum = [0, 0, 0, 0], skin = [0, 0, 0, 0];
  for (let i = 0; i < D.length; i++) if (D[i]) {
    const p = [Math.floor(i / sx), Math.floor(i / sy) % ny, i % sy];
    for (const s of D[i] < deep ? [sum, skin] : [sum]) { s[0]++; for (let k = 0; k < 3; k++) s[k + 1] += p[k]; }
  }
  const done = (s) => [s[0] * CELL ** 3, ...[0, 1, 2].map((k) => (s[k + 1] / s[0]) * CELL + lo[k])].map((v) => Math.round(v * 100) / 100);
  return { solid: done(sum), skin: done(skin) };
}

function encode(verts, indices, centre, scale) {
  const idx = new Uint32Array(indices);
  const [remap, count] = MeshoptEncoder.reorderMesh(idx, true, true);
  const q = new Int16Array(count * 4);
  for (let v = 0; v < remap.length; v++) {
    if (remap[v] === 0xffffffff) continue;
    for (let k = 0; k < 3; k++) q[remap[v] * 4 + k] = Math.round((verts[v * 3 + k] - centre[k]) / scale);
  }
  const vb = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(q.buffer), count, 8);
  const ib = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(idx.buffer), idx.length, 4);
  return { vb, ib, vertices: count, indices: idx.length };
}

async function convert(file) {
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
  if (!solids) { solids = await manifold(); solids.setup(); }
  const id = slug(file), dir = dirname(file);
  return split(weld(readStl(file)), SPLIT[id] ?? (() => id), id).flatMap((m) => finish(m, dir)).map((m) => pack(m, basename(file)));
}

const boxesOf = (parts) => parts.map(({ verts }) => { const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]; for (let i = 0; i < verts.length; i++) { min[i % 3] = Math.min(min[i % 3], verts[i]); max[i % 3] = Math.max(max[i % 3], verts[i]); } return { c: min.map((m, k) => +((m + max[k]) / 2).toFixed(3)), s: min.map((m, k) => +(max[k] - m).toFixed(3)) }; });
/** Takes armour surfaces and fused ornaments off a part. Returns it with any new parts that came loose. */
function finish(m, dir) {
  const { Manifold, Mesh } = solids, { id, verts, idx } = m;
  const pieces = (x) => { const g = x.getMesh(), v = new Float32Array((g.vertProperties.length / g.numProp) * 3); for (let i = 0; i < v.length / 3; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] = g.vertProperties[i * g.numProp + k]; return { verts: v, idx: g.triVerts.slice() }; };
  const merged = (list) => { const V = [], I = []; for (const p of list) { const at = V.length / 3; for (const q of p.verts) V.push(q); for (const q of p.idx) I.push(q + at); } return { verts: new Float32Array(V), idx: new Uint32Array(I) }; };
  if (id.includes('~')) return [{ ...m, anchors: boxesOf(shellList(m)) }];
  if (!panelsOf(id).length && !FUSED[id]) return [m];
  const soup = new Float32Array(idx.length * 3); for (let i = 0; i < idx.length; i++) for (let k = 0; k < 3; k++) soup[i * 3 + k] = verts[idx[i] * 3 + k];
  const fixed = repair(soup); let bits = new Manifold(new Mesh({ numProp: 3, vertProperties: fixed.verts, triVerts: fixed.idx })).decompose(); const off = new Map();
  for (const f of FUSED[id] ?? []) {
    let tool = Manifold.cube(f.hi.map((v, k) => v - f.lo[k])).translate(f.lo); if (f.tube) tool = tool.subtract(Manifold.cylinder(40, f.tube.r, f.tube.r, 96, true).rotate([90, 0, 0]).translate([f.tube.x, (f.lo[1] + f.hi[1]) / 2, f.tube.z]));
    const got = []; bits = bits.flatMap((b) => { const piece = b.intersect(tool); if (!(piece.volume() > 1e-3)) return [b]; got.push(...piece.decompose().filter((p) => p.volume() > 0.01)); return b.subtract(tool).decompose().filter((p) => p.volume() > 0.01); });
    if (!got.length) throw new Error(`nothing to cut off ${id}`); off.set(f.kind, [...(off.get(f.kind) ?? []), merged(got.map(pieces))]);
  }
  let paint; if (panelsOf(id).length) { const c = cutPanels(id, bits, solids, dir); bits = c.bits; paint = { body: merged(c.body.map(pieces)), trim: merged(c.trim.map(pieces)) }; }
  return [{ id, paint, ...merged(bits.map(pieces)) }, ...[...off].map(([kind, list]) => ({ id: `${id}~${kind}`, ...merged(list), anchors: boxesOf(list) }))];
}
function shellList({ verts, idx }) {
  const root = Uint32Array.from({ length: verts.length / 3 }, (_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, out = new Map();
  for (let i = 0; i < idx.length; i += 3) { root[find(idx[i])] = find(idx[i + 1]); root[find(idx[i + 1])] = find(idx[i + 2]); }
  for (const i of idx) { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]); }
  return [...out.values()].map((v) => ({ verts: v }));
}

function pack({ id, verts, idx, anchors, paint }, source) {
  if (!verts.length || verts.some(Number.isNaN)) throw new Error(`${id}: bad mesh`);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < verts.length; i++) { min[i % 3] = Math.min(min[i % 3], verts[i]); max[i % 3] = Math.max(max[i % 3], verts[i]); }
  const centre = min.map((m, k) => (m + max[k]) / 2);
  const scale = Math.max(...min.map((m, k) => max[k] - m)) / 2 / 32767;
  const simple = (error) => MeshoptSimplifier.simplify(idx, verts, 3, 0, error, ['ErrorAbsolute'])[0];
  const print = simple(PRINT_ERROR), mass = massOf(verts, print, min, max);
  return { id, source, sourceTriangles: idx.length / 3, centre, scale, min, max, mass, anchors, print: encode(verts, print, centre, scale), ...screen(paint, () => encode(verts, simple(PREVIEW_ERROR), centre, scale), centre, scale) };
}

/** The light mesh for the screen; where a part has trims they come separately, so they can have their own paint. */
function screen(paint, whole, centre, scale) {
  if (!paint?.trim.idx.length) return { preview: whole() };
  const [preview, trim] = [paint.body, paint.trim].map(({ verts, idx }) => encode(verts, MeshoptSimplifier.simplify(idx, verts, 3, 0, PREVIEW_ERROR / 2, ['ErrorAbsolute'])[0], centre, scale)); return { preview, trim };
}

if (!isMainThread) {
  parentPort.on('message', async (f) => parentPort.postMessage(await convert(f)));
} else if (process.argv[1]?.endsWith('build-models.mjs')) {
  const src = process.argv[2] ?? 'original files', out = process.argv[3] ?? 'public/models';
  mkdirSync(out, { recursive: true });
  const queue = readdirSync(src).filter((f) => /\.stl$/i.test(f)).filter((f) => !SKIP.has(slug(f))).map((f) => join(src, f))
    .sort((a, b) => statSync(b).size - statSync(a).size);
  const results = [], was = new Set(readdirSync(out));
  await Promise.all(Array.from({ length: 6 }, () => new Promise((res, rej) => {
    const w = new Worker(new URL(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 4096 } });
    const next = () => { const f = queue.shift(); if (f) w.postMessage(f); else w.terminate().then(res); };
    w.on('message', (r) => { results.push(...r); next(); }); w.on('error', rej); next();
  })));
  results.sort((a, b) => a.id.localeCompare(b.id));
  const chunks = []; let offset = 0;
  const manifest = {};
  for (const r of results) {
    writeFileSync(join(out, `${r.id}.bin`), Buffer.concat([r.print.vb, r.print.ib]));
    const desc = (m, at) => ({ offset: at, vbytes: m.vb.length, ibytes: m.ib.length, vertices: m.vertices, indices: m.indices });
    manifest[r.id] = { source: r.source, sourceTriangles: r.sourceTriangles, centre: r.centre, scale: r.scale, min: r.min, max: r.max, mass: r.mass, anchors: r.anchors, print: desc(r.print, 0), preview: desc(r.preview, offset) };
    chunks.push(r.preview.vb, r.preview.ib); offset += r.preview.vb.length + r.preview.ib.length;
    if (r.trim) { manifest[r.id].trim = desc(r.trim, offset); chunks.push(r.trim.vb, r.trim.ib); offset += r.trim.vb.length + r.trim.ib.length; }
    console.log(r.id.padEnd(28), String(r.sourceTriangles).padStart(8), '→ print', String(r.print.indices / 3).padStart(7), `${((r.print.vb.length + r.print.ib.length) / 1e6).toFixed(2)}MB`, ' preview', r.preview.indices / 3);
  }
  for (const f of was) if (f.endsWith('.bin') && f !== 'preview.bin' && !manifest[f.slice(0, -4)]) { unlinkSync(join(out, f)); console.log('removed', f); } // from parts that no longer exist
  writeFileSync(join(out, 'preview.bin'), Buffer.concat(chunks));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log('preview total', (offset / 1e6).toFixed(2), 'MB');
}
