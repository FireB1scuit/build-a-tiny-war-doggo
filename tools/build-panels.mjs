// Measures every armour panel on the source STLs: the plain plate, its edges, and the decoration the kit has on it.
//   node tools/build-panels.mjs ["original files"] [public/panels]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PANELS, TWINS } from './panels/defs.mjs';
import { extract } from './panels/extract.mjs';
import { pack } from '../src/armour/packed.js';

if (!isMainThread) {
  parentPort.on('message', (id) => {
    const { panel, relief } = extract(id, workerData), { trim, pieces, rivets, nu, nv, step, u0, v0 } = relief, chunks = [], head = { ...(panel ?? { id, like: TWINS[id].like }) }; let at = 0;
    const put = (a, unit, w) => { const b = pack(a, unit, w), d = { at, bytes: b.length, n: a.length, w, unit }; chunks.push(b); at += b.length; return d; };
    if (panel) { head.r = put(panel.r, 0.0005, panel.nu); head.trim = { nu, nv, step, u0, v0, h: put(trim, 0.004, nu) }; head.rivets = rivets; }
    head.pieces = pieces.map(({ H, A, w, t, ...p }) => ({ ...p, w, t, h: put(H, 0.004, w), on: put(A, 1, w) }));
    parentPort.postMessage({ id, head, data: Buffer.concat(chunks) });
  });
} else {
  const dir = process.argv[2] ?? 'original files', out = process.argv[3] ?? 'public/panels', queue = [...Object.keys(PANELS), ...Object.keys(TWINS)], heads = {}; mkdirSync(out, { recursive: true });
  queue.sort((a, b) => (TWINS[b] ? 1 : 0) - (TWINS[a] ? 1 : 0));
  await Promise.all(Array.from({ length: 5 }, () => new Promise((res, rej) => {
    const w = new Worker(new URL(import.meta.url), { workerData: dir }), next = () => { const id = queue.shift(); if (id) w.postMessage(id); else w.terminate().then(res); };
    w.on('message', ({ id, head, data }) => { heads[id] = head; writeFileSync(join(out, `${id}.bin`), data); console.log(id.padEnd(10), `${(data.length / 1e3).toFixed(0)} kB`.padStart(8), 'edges', head.runs?.length ?? '-', 'rivets', head.rivets?.length ?? '-', head.pieces.map((p) => `${p.id} ${(p.w * p.step).toFixed(1)}x${(p.t * p.step).toFixed(1)}`).join(', ')); next(); }); w.on('error', rej); next();
  })));
  writeFileSync(join(out, 'index.json'), JSON.stringify(Object.fromEntries([...Object.keys(PANELS), ...Object.keys(TWINS)].map((k) => [k, heads[k]]))));
}
