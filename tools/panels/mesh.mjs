// Reading and repairing the source STLs.
import { readFileSync } from 'node:fs';

export function readStl(file) {
  const b = readFileSync(file), n = b.readUInt32LE(80);
  if (84 + n * 50 !== b.length) throw new Error(`${file}: not a binary STL`);
  const pos = new Float32Array(n * 9), d = new DataView(b.buffer, b.byteOffset);
  for (let t = 0, o = 96, k = 0; t < n; t++, o += 14) for (let i = 0; i < 9; i++, o += 4) pos[k++] = d.getFloat32(o, true);
  return pos;
}

/**
 * Welds a triangle soup and closes its small gaps, so the boolean engine accepts it. A few kit files have some open
 * edges, mostly hidden undersides of skulls and rivets.
 */
export function repair(pos, grid = 1e5) {
  const map = new Map(), verts = [], ids = new Uint32Array(pos.length / 3);
  for (let i = 0; i < pos.length; i += 3) {
    const key = `${Math.round(pos[i] * grid)},${Math.round(pos[i + 1] * grid)},${Math.round(pos[i + 2] * grid)}`;
    let v = map.get(key); if (v === undefined) { v = verts.length / 3; map.set(key, v); verts.push(pos[i], pos[i + 1], pos[i + 2]); } ids[i / 3] = v;
  }
  const idx = [], N = verts.length / 3 + 1, edges = new Map();
  for (let i = 0; i < ids.length; i += 3) { const [a, b, c] = [ids[i], ids[i + 1], ids[i + 2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = idx[i + k], b = idx[i + (k + 1) % 3], back = edges.get(b * N + a);
    if (back > 1) edges.set(b * N + a, back - 1); else if (back) edges.delete(b * N + a); else edges.set(a * N + b, (edges.get(a * N + b) ?? 0) + 1);
  }
  const next = new Map(); let open = 0;
  for (const [key, count] of edges) { const a = Math.floor(key / N), b = key % N; for (let i = 0; i < count; i++) { open++; if (!next.has(b)) next.set(b, []); next.get(b).push(a); } }
  const fan = (loop) => { for (let i = 1; i < loop.length - 1; i++) idx.push(loop[0], loop[i], loop[i + 1]); };
  for (const [start, list] of next) while (list.length) {
    const loop = [start]; let at = list.pop();
    while (at !== start && at !== undefined) { const seen = loop.indexOf(at); if (seen >= 0) fan(loop.splice(seen)); loop.push(at); at = next.get(at)?.pop(); }
    if (at === undefined) break; fan(loop);
  }
  return { verts: new Float32Array(verts), idx: new Uint32Array(idx), open };
}

/** Number of the connected solid each triangle belongs to. */
export function shellsOf({ verts, idx }) {
  const root = Uint32Array.from({ length: verts.length / 3 }, (_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < idx.length; i += 3) { root[find(idx[i])] = find(idx[i + 1]); root[find(idx[i + 1])] = find(idx[i + 2]); }
  const ids = new Map(), of = new Uint32Array(idx.length / 3);
  for (let t = 0; t < of.length; t++) { const r = find(idx[t * 3]); if (!ids.has(r)) ids.set(r, ids.size); of[t] = ids.get(r); }
  return { of, count: ids.size };
}
