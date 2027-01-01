// Converts the source STLs into the compact meshes the site uses.
//   node tools/build-models.mjs ["original files"] [public/models]
// Every part gets two meshes: a light preview and a print mesh that stays within
// PRINT_ERROR mm of the source. Units are mm; part-local coordinates are centred on the
// source bounding box (centre kept in the manifest so the original frame can be restored).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { BufferGeometry, BufferAttribute, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const PRINT_ERROR = 0.012;
const PREVIEW_ERROR = 0.12;

// Some kit files are several solids in one. These are taken apart so the app can move them separately.
// Each rule looks at one shell's bounding box (source frame) and names the part it belongs to. Small shells
// (rivets) return nothing and go with the nearest larger one.
const size = (b, k) => b.max[k] - b.min[k];
/** A front toe hinges at two round drums, given as [y, z]: foot bracket | middle | tip, plus two sorts of piston. */
const frontToe = (id, drum1, drum2) => (b) => {
  const from = b.min[2] - drum1[1], mid = (b.min[2] + b.max[2]) / 2;
  if (b.max[1] < drum2[0] - 6 || mid > drum2[1] + 2) return `${id}-tip`;
  if (Math.max(size(b, 0), size(b, 1), size(b, 2)) < 3.5) return null;
  if (from < -9) return `${id}-base`;
  if (from < -5) return `${id}-struts`;
  const onPiston = b.max[1] > drum2[0] + 8 && b.min[2] > drum1[1] + 6 && b.max[2] < drum2[1] + 6 && size(b, 0) < 8;
  if (onPiston) return `${id}-piston`;
  return mid > drum2[1] - 1.5 || b.max[2] > drum2[1] + 4.3 ? `${id}-tip` : `${id}-mid`;
};
/** Piston tubes that are solids of their own, so they can swivel with the rod. lo, hi: box around them. */
const tubeIn = (id, lo, hi) => (b) => (lo.every((v, k) => b.min[k] > v) && hi.every((v, k) => b.max[k] < v) ? `${id}-tube` : id);
const SPLIT = {
  'upper-leg-l': tubeIn('upper-leg-l', [686.8, 597.9, 103.5], [695.9, 607.9, 119.4]),
  'upper-leg-r': tubeIn('upper-leg-r', [551.3, 599.4, 99.8], [560.4, 609.3, 115.7]),
  'mid-leg-l': tubeIn('mid-leg-l', [681.6, 578.2, 62.9], [699.9, 587, 78.1]),
  'mid-leg-r': tubeIn('mid-leg-r', [546.6, 579.7, 59.2], [564.9, 588.5, 74.4]),
  'middle-toe': frontToe('middle-toe', [525.656, 65.265], [521.603, 84.389]),
  'side-toe': frontToe('side-toe', [549.078, 70.586], [545.026, 86.768]),
  // only the bracket that holds the rear toe is used from the one-piece foot: the loose foot parts lack it
  foot: (b) => ([548.9, 631, -35].every((v, k) => b.min[k] > v) && [566.4, 639, -20].every((v, k) => b.max[k] < v) ? 'rear-toe-bracket' : 'drop'),
};

// Not used by the app: the Mega Bolter whose socket is too wide for the arm ball (the "Fixed" version replaces it).
const SKIP = new Set(['mega-bolter']);

export const slug = (f) => basename(f, '.stl').replace(/ x\d+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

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

/** Sorts the connected shells of a mesh into named parts. */
function split({ verts, idx }, rule) {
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
  for (const b of shells.values()) { const id = rule(b); if (id) { big.push({ ...b, id }); } else small.push(b); }
  for (const b of big) {
    if (small.length) { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(verts, 3)); g.setIndex(new BufferAttribute(Uint32Array.from(b.idx), 1)); b.bvh = new MeshBVH(g); }
  }
  for (const b of small) {
    const c = new Vector3(...b.min.map((m, k) => (m + b.max[k]) / 2)); let best = Infinity;
    for (const o of big) { const d = o.bvh.closestPointToPoint(c, {}, 0, best)?.distance ?? Infinity; if (d < best) { best = d; b.id = o.id; } }
  }
  for (const b of [...big, ...small]) { const l = parts.get(b.id) ?? []; for (const v of b.idx) l.push(v); parts.set(b.id, l); }
  parts.delete('drop');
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
  const whole = weld(readStl(file)), rule = SPLIT[slug(file)];
  return (rule ? split(whole, rule) : [{ id: slug(file), ...whole }]).map((m) => pack(m, basename(file)));
}

function pack({ id, verts, idx }, source) {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < verts.length; i++) { min[i % 3] = Math.min(min[i % 3], verts[i]); max[i % 3] = Math.max(max[i % 3], verts[i]); }
  const centre = min.map((m, k) => (m + max[k]) / 2);
  const scale = Math.max(...min.map((m, k) => max[k] - m)) / 2 / 32767;
  const simple = (error) => MeshoptSimplifier.simplify(idx, verts, 3, 0, error, ['ErrorAbsolute'])[0];
  const print = simple(PRINT_ERROR), mass = massOf(verts, print, min, max);
  return { id, source, sourceTriangles: idx.length / 3, centre, scale, min, max, mass, print: encode(verts, print, centre, scale), preview: encode(verts, simple(PREVIEW_ERROR), centre, scale) };
}

if (!isMainThread) {
  parentPort.on('message', async (f) => parentPort.postMessage(await convert(f)));
} else if (process.argv[1]?.endsWith('build-models.mjs')) {
  const src = process.argv[2] ?? 'original files', out = process.argv[3] ?? 'public/models';
  mkdirSync(out, { recursive: true });
  const queue = readdirSync(src).filter((f) => /\.stl$/i.test(f)).filter((f) => !SKIP.has(slug(f))).map((f) => join(src, f))
    .sort((a, b) => statSync(b).size - statSync(a).size);
  const results = [];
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
    manifest[r.id] = { source: r.source, sourceTriangles: r.sourceTriangles, centre: r.centre, scale: r.scale, min: r.min, max: r.max, mass: r.mass, print: desc(r.print, 0), preview: desc(r.preview, offset) };
    chunks.push(r.preview.vb, r.preview.ib); offset += r.preview.vb.length + r.preview.ib.length;
    console.log(r.id.padEnd(28), String(r.sourceTriangles).padStart(8), '→ print', String(r.print.indices / 3).padStart(7), `${((r.print.vb.length + r.print.ib.length) / 1e6).toFixed(2)}MB`, ' preview', r.preview.indices / 3);
  }
  writeFileSync(join(out, 'preview.bin'), Buffer.concat(chunks));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log('preview total', (offset / 1e6).toFixed(2), 'MB');
}
