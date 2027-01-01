// Reads public/models in Node (tests and tools).
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const dir = new URL('../public/models/', import.meta.url);
export const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir)));
const preview = new Uint8Array(readFileSync(new URL('preview.bin', dir)));
/** A part as one mesh. On screen its trims are a second mesh, in a paint of their own: they are included. */
export function readMesh(id, lod = 'preview') {
  const part = manifest[id], bytes = lod === 'preview' ? preview : new Uint8Array(readFileSync(new URL(`${id}.bin`, dir))), all = [part[lod], lod === 'preview' && part.trim].filter(Boolean), positions = new Float32Array(all.reduce((t, d) => t + d.vertices * 3, 0)), indices = new Uint32Array(all.reduce((t, d) => t + d.indices, 0)); let at = 0, from = 0;
  for (const d of all) {
    const q = new Int16Array(d.vertices * 4), idx = new Uint32Array(d.indices);
    MeshoptDecoder.decodeVertexBuffer(new Uint8Array(q.buffer), d.vertices, 8, bytes.subarray(d.offset, d.offset + d.vbytes));
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(idx.buffer), d.indices, 4, bytes.subarray(d.offset + d.vbytes, d.offset + d.vbytes + d.ibytes));
    for (let v = 0; v < d.vertices; v++) for (let k = 0; k < 3; k++) positions[(at + v) * 3 + k] = q[v * 4 + k] * part.scale + part.centre[k];
    for (let i = 0; i < d.indices; i++) indices[from + i] = idx[i] + at; at += d.vertices; from += d.indices;
  }
  return { positions, indices };
}
