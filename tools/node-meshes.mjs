// Reads public/models in Node (tests and tools).
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const dir = new URL('../public/models/', import.meta.url);
export const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir)));
const preview = new Uint8Array(readFileSync(new URL('preview.bin', dir)));
export function readMesh(id, lod = 'preview') {
  const part = manifest[id], d = part[lod], bytes = lod === 'preview' ? preview : new Uint8Array(readFileSync(new URL(`${id}.bin`, dir)));
  const q = new Int16Array(d.vertices * 4), indices = new Uint32Array(d.indices);
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(q.buffer), d.vertices, 8, bytes.subarray(d.offset, d.offset + d.vbytes));
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indices.buffer), d.indices, 4, bytes.subarray(d.offset + d.vbytes, d.offset + d.vbytes + d.ibytes));
  const positions = new Float32Array(d.vertices * 3);
  for (let v = 0; v < d.vertices; v++) for (let k = 0; k < 3; k++) positions[v * 3 + k] = q[v * 4 + k] * part.scale + part.centre[k];
  return { positions, indices };
}
