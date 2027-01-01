// Measures every armour panel on the source STLs: the plain plate, its edges, and the decoration the kit has on it.
//   node tools/build-panels.mjs ["original files"] [public/panels] [only these panels…]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PANELS, TWINS } from './panels/defs.mjs';
import { extract } from './panels/extract.mjs';
import { panelOf } from './panels/field.mjs';
import { pieceMeshes } from './panels/cut.mjs';
import { pack } from '../src/armour/packed.js';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import manifold from 'manifold-3d';

const ERROR = 0.012; // mm the stored decorations may differ from the source
/** Positions as whole steps of `scale`. */
function encode({ verts, idx }) {
  const I = new Uint32Array(idx), scale = verts.reduce((m, x) => Math.max(m, Math.abs(x)), 0) / 32767, [remap, vertices] = MeshoptEncoder.reorderMesh(I, true, true), q = new Int16Array(vertices * 4);
  for (let v = 0; v < remap.length; v++) if (remap[v] !== 0xffffffff) for (let k = 0; k < 3; k++) q[remap[v] * 4 + k] = Math.round(verts[v * 3 + k] / scale);
  return { vb: MeshoptEncoder.encodeVertexBuffer(new Uint8Array(q.buffer), vertices, 8), ib: MeshoptEncoder.encodeIndexBuffer(new Uint8Array(I.buffer), I.length, 4), vertices, indices: I.length, scale };
}
/** How high a decoration stands over a grid of w × t points round its middle, for pictures of it and to keep patterns clear. */
function heights({ verts, idx }, w, t, step) {
  const H = new Float32Array(w * t), A = new Uint8Array(w * t), P = (i) => [verts[i * 3] / step + (w - 1) / 2, verts[i * 3 + 1] / step + (t - 1) / 2, verts[i * 3 + 2]];
  for (let k = 0; k < idx.length; k += 3) {
    const [a, b, c] = [P(idx[k]), P(idx[k + 1]), P(idx[k + 2])], det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(det) < 1e-9) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); y <= Math.min(t - 1, Math.max(a[1], b[1], c[1])); y++) for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))); x <= Math.min(w - 1, Math.max(a[0], b[0], c[0])); x++) {
      const m = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / det, n = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / det; if (m < -1e-3 || n < -1e-3 || m + n > 1.001) continue;
      const z = a[2] + (b[2] - a[2]) * m + (c[2] - a[2]) * n, i = y * w + x; if (z > 0.05 && z > H[i]) { H[i] = z; A[i] = 1; }
    }
  }
  return { H, A };
}
if (!isMainThread) {
  const kit = await manifold(); kit.setup(); await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  parentPort.on('message', (id) => {
    const { relief: { pieces } } = extract(id, workerData), { r, ...rest } = panelOf(id, workerData), chunks = [], head = TWINS[id] ? { id, like: TWINS[id].like } : rest; let at = 0;
    const raw = (b) => { const d = { at, bytes: b.length }; chunks.push(b); at += b.length; return d; }, put = (a, unit, w) => ({ ...raw(pack(a, unit, w)), n: a.length, w, unit });
    if (!TWINS[id]) head.r = put(r, 0.0005, rest.nu);
    const made = pieceMeshes(id, new Map(pieces.map((p) => [p.id, [p.u, p.v]])), kit, workerData, ERROR, (v, i) => MeshoptSimplifier.simplify(i, v, 3, 0, ERROR, ['ErrorAbsolute'])[0]);
    head.pieces = pieces.map(({ w, t, ...p }) => { const { H, A } = heights(made.get(p.id), w, t, p.step), { vb, ib, ...m } = encode(made.get(p.id)); return { ...p, w, t, h: put(H, 0.02, w), on: put(A, 1, w), mesh: { ...m, vb: raw(vb), ib: raw(ib) } }; });
    parentPort.postMessage({ id, head, data: Buffer.concat(chunks) });
  });
} else {
  const dir = process.argv[2] ?? 'original files', out = process.argv[3] ?? 'public/panels', only = process.argv.slice(4), heads = only.length ? JSON.parse(readFileSync(join(out, 'index.json'))) : {}, queue = only.length ? only : [...Object.keys(PANELS), ...Object.keys(TWINS)]; mkdirSync(out, { recursive: true });
  const slow = ['carapace', 'shinEagle', 'shin', 'reactorR', 'reactor', 'groin'], rank = (k) => (slow.indexOf(k) + 1 || 99); queue.sort((a, b) => rank(a) - rank(b));
  await Promise.all(Array.from({ length: 5 }, () => new Promise((res, rej) => {
    const w = new Worker(new URL(import.meta.url), { workerData: dir }), next = () => { const id = queue.shift(); if (id) w.postMessage(id); else w.terminate().then(res); };
    w.on('message', ({ id, head, data }) => { heads[id] = head; writeFileSync(join(out, `${id}.bin`), data); console.log(id.padEnd(10), `${(data.length / 1e3).toFixed(0)} kB`.padStart(8), head.pieces.map((p) => `${p.id} ${(p.w * p.step).toFixed(1)}x${(p.t * p.step).toFixed(1)} mm, ${p.mesh.indices / 3} triangles`).join(', ')); next(); }); w.on('error', rej); next();
  })));
  writeFileSync(join(out, 'index.json'), JSON.stringify(Object.fromEntries([...Object.keys(PANELS), ...Object.keys(TWINS)].map((k) => [k, heads[k]]))));
}
