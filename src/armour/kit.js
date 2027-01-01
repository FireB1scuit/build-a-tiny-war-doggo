// The kit's own decorations: the original sculpts, laid on a panel wherever they are wanted.
import { MeshoptDecoder } from 'meshoptimizer';

/** d: a mesh from the panel index. get(chunk) → its bytes. Returns { verts, idx }: mm right of, above and out from the middle. */
export async function readPiece(d, get) {
  await MeshoptDecoder.ready; const q = new Int16Array(d.vertices * 4), idx = new Uint32Array(d.indices), verts = new Float32Array(d.vertices * 3);
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(q.buffer), d.vertices, 8, get(d.vb)); MeshoptDecoder.decodeIndexBuffer(new Uint8Array(idx.buffer), d.indices, 4, get(d.ib));
  for (let v = 0; v < d.vertices; v++) for (let k = 0; k < 3; k++) verts[v * 3 + k] = q[v * 4 + k] * d.scale; return { verts, idx };
}

const CELL = 0.5; // the plate is followed at points this far apart (mm) and filled in between
/** One decoration as a closed solid. layer: a symbol of the panel's design. piece: { verts, idx, size: mm across, as sculpted }. */
export function layPiece(layer, { verts, idx, size }, panel) {
  const n = verts.length / 3, k = layer.size / size, r = (layer.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), A = new Float32Array(n), B = new Float32Array(n), Z = new Float32Array(n), P = new Float32Array(n * 3), turned = (layer.flip ? -1 : 1) * (layer.stretch < 0 ? -1 : 1) < 0; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = verts[i * 3] * k * layer.stretch * (layer.flip ? -1 : 1), y = verts[i * 3 + 1] * k, z = verts[i * 3 + 2] * k; A[i] = x * c + y * s; B[i] = -x * s + y * c; Z[i] = z > 0 ? z * layer.height : z; a0 = Math.min(a0, A[i]); a1 = Math.max(a1, A[i]); b0 = Math.min(b0, B[i]); b1 = Math.max(b1, B[i]); }
  const step = Math.max(CELL, Math.sqrt(((a1 - a0) * (b1 - b0)) / 12000)), na = Math.ceil((a1 - a0) / step) + 2, nb = Math.ceil((b1 - b0) / step) + 2, G = new Float64Array(na * nb * 6), f = panel.frameAt(layer.x, layer.y);
  for (let j = 0, o = 0; j < nb; j++) for (let i = 0; i < na; i++, o += 6) { const q = panel.walk(f, a0 + i * step, b0 + j * step); for (let w = 0; w < 3; w++) { G[o + w] = q.p[w]; G[o + 3 + w] = q.n[w]; } }
  for (let i = 0; i < n; i++) {
    const x = (A[i] - a0) / step, y = (B[i] - b0) / step, ci = Math.min(na - 2, x | 0), cj = Math.min(nb - 2, y | 0), u = x - ci, v = y - cj, o = (cj * na + ci) * 6, w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    for (let q = 0; q < 3; q++) { const at = (e) => G[o + e] * w[0] + G[o + 6 + e] * w[1] + G[o + na * 6 + e] * w[2] + G[o + na * 6 + 6 + e] * w[3]; P[i * 3 + q] = at(q) + at(q + 3) * Z[i]; }
  }
  const I = idx.slice(); if (turned) for (let t = 0; t < I.length; t += 3) { I[t + 1] = idx[t + 2]; I[t + 2] = idx[t + 1]; } return { positions: P, indices: I };
}
