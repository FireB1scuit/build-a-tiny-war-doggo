// Converts the source STLs into the compact meshes the site uses.
//   node tools/build-models.mjs ["original files"] [public/models]
// Every part gets two meshes: a light preview and a print mesh that stays within
// PRINT_ERROR mm of the source. Units are mm; part-local coordinates are centred on the
// source bounding box (centre kept in the manifest so the original frame can be restored).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const PRINT_ERROR = 0.012;
const PREVIEW_ERROR = 0.12;

// Only one shell of the one-piece foot is used: the bracket that holds the rear toe, which the loose foot
// parts lack. [id, min corner, max corner] of the box the shell must fit in.
const EXTRACT = { foot: ['rear-toe-bracket', [548.9, 631, -35], [566.4, 639, -20]] };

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

/** Keeps the connected shells that lie inside a box. */
function shellsIn({ verts, idx }, lo, hi) {
  const root = Uint32Array.from({ length: verts.length / 3 }, (_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < idx.length; i += 3) { root[find(idx[i])] = find(idx[i + 1]); root[find(idx[i + 1])] = find(idx[i + 2]); }
  const out = new Set();
  for (let v = 0; v < root.length; v++) for (let k = 0; k < 3; k++) if (verts[v * 3 + k] < lo[k] || verts[v * 3 + k] > hi[k]) out.add(find(v));
  const map = new Map(), kept = [], faces = [];
  for (const v of idx) {
    if (out.has(find(v))) continue;
    if (!map.has(v)) { map.set(v, kept.length / 3); kept.push(...verts.subarray(v * 3, v * 3 + 3)); }
    faces.push(map.get(v));
  }
  if (!faces.length) throw new Error('no shell inside the box');
  return { verts: new Float32Array(kept), idx: new Uint32Array(faces) };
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
  const only = EXTRACT[slug(file)], whole = weld(readStl(file));
  const { verts, idx } = only ? shellsIn(whole, only[1], only[2]) : whole;
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < verts.length; i++) { min[i % 3] = Math.min(min[i % 3], verts[i]); max[i % 3] = Math.max(max[i % 3], verts[i]); }
  const centre = min.map((m, k) => (m + max[k]) / 2);
  const scale = Math.max(...min.map((m, k) => max[k] - m)) / 2 / 32767;
  const lod = (error) => encode(verts, MeshoptSimplifier.simplify(idx, verts, 3, 0, error, ['ErrorAbsolute'])[0], centre, scale);
  return { id: only ? only[0] : slug(file), source: basename(file), sourceTriangles: idx.length / 3, centre, scale, min, max, print: lod(PRINT_ERROR), preview: lod(PREVIEW_ERROR) };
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
    w.on('message', (r) => { results.push(r); next(); }); w.on('error', rej); next();
  })));
  results.sort((a, b) => a.id.localeCompare(b.id));
  const chunks = []; let offset = 0;
  const manifest = {};
  for (const r of results) {
    writeFileSync(join(out, `${r.id}.bin`), Buffer.concat([r.print.vb, r.print.ib]));
    const desc = (m, at) => ({ offset: at, vbytes: m.vb.length, ibytes: m.ib.length, vertices: m.vertices, indices: m.indices });
    manifest[r.id] = { source: r.source, sourceTriangles: r.sourceTriangles, centre: r.centre, scale: r.scale, min: r.min, max: r.max, print: desc(r.print, 0), preview: desc(r.preview, offset) };
    chunks.push(r.preview.vb, r.preview.ib); offset += r.preview.vb.length + r.preview.ib.length;
    console.log(r.id.padEnd(28), String(r.sourceTriangles).padStart(8), '→ print', String(r.print.indices / 3).padStart(7), `${((r.print.vb.length + r.print.ib.length) / 1e6).toFixed(2)}MB`, ' preview', r.preview.indices / 3);
  }
  writeFileSync(join(out, 'preview.bin'), Buffer.concat(chunks));
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log('preview total', (offset / 1e6).toFixed(2), 'MB');
}
