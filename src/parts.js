// Loads the compact meshes written by tools/build-models.mjs.
import { BufferGeometry, BufferAttribute } from 'three';
import { MeshoptDecoder } from 'meshoptimizer';

const BASE = `${import.meta.env.BASE_URL}models/`;
let manifest;
/** fresh: skip the browser's cache. */
async function get(name, fresh) {
  const r = await fetch(`${BASE}${name}?v=${__MODELS__}`, fresh ? { cache: 'reload' } : {});
  if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
  return r;
}
const loadManifest = async (fresh) => (await get('manifest.json', fresh)).json();
const fetchBytes = async (name, fresh) => new Uint8Array(await (await get(name, fresh)).arrayBuffer());
/** Runs a load; if it fails, for instance on a damaged or outdated cached copy, runs it once more with fresh files. */
const twice = (load) => load(false).catch(() => load(true));
/** For contexts that only need print meshes (the export worker). */
export async function initDecoder() { await MeshoptDecoder.ready; manifest ??= await twice(loadManifest); }
/** Volume and weight centre of a part: { solid, skin }, each [mm³, x, y, z]. */
export const partMass = (id) => manifest[id]?.mass;
/** Where a part is in its own file, and where the ornaments of an ornament part are. */
export const partInfo = (id) => manifest[id];
const printCache = new Map();

/** Decodes one mesh to { positions: Float32Array (mm, source frame), indices: Uint32Array }. */
function decode(bytes, d, part) {
  const q = new Int16Array(d.vertices * 4);
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(q.buffer), d.vertices, 8, bytes.subarray(d.offset, d.offset + d.vbytes));
  const indices = new Uint32Array(d.indices);
  const at = d.offset + d.vbytes;
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indices.buffer), d.indices, 4, bytes.subarray(at, at + d.ibytes));
  const positions = new Float32Array(d.vertices * 3);
  for (let v = 0; v < d.vertices; v++) for (let k = 0; k < 3; k++) positions[v * 3 + k] = q[v * 4 + k] * part.scale + part.centre[k];
  return { positions, indices };
}

/** Flat-shaded on hard edges, smooth elsewhere: split normals by crease angle. */
function toGeometry({ positions, indices }, trim, creaseCos = Math.cos(Math.PI / 5)) {
  if (trim) { // two sets of triangles, each with its own paint
    const parts = [toGeometry({ positions, indices }), toGeometry(trim)], g = new BufferGeometry(); let at = 0;
    for (const k of ['position', 'normal']) { const [a, b] = parts.map((p) => p.attributes[k].array), all = new Float32Array(a.length + b.length); all.set(a); all.set(b, a.length); g.setAttribute(k, new BufferAttribute(all, 3)); }
    parts.forEach((p, i) => { const n = p.attributes.position.count; g.addGroup(at, n, i); at += n; }); return g;
  }
  const tris = indices.length / 3, fn = new Float32Array(indices.length);
  const start = new Uint32Array(positions.length / 3 + 1);
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [indices[t * 3] * 3, indices[t * 3 + 1] * 3, indices[t * 3 + 2] * 3];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    fn[t * 3] = uy * vz - uz * vy; fn[t * 3 + 1] = uz * vx - ux * vz; fn[t * 3 + 2] = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) start[indices[t * 3 + k] + 1]++;
  }
  for (let v = 1; v < start.length; v++) start[v] += start[v - 1];
  const fill = start.slice(), around = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) around[fill[indices[i]]++] = (i / 3) | 0;
  const len = new Float32Array(tris);
  for (let t = 0; t < tris; t++) len[t] = Math.hypot(fn[t * 3], fn[t * 3 + 1], fn[t * 3 + 2]) || 1;
  const P = new Float32Array(indices.length * 3), N = new Float32Array(indices.length * 3);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i], t = (i / 3) | 0;
    let x = 0, y = 0, z = 0;
    for (let j = start[v]; j < start[v + 1]; j++) {
      const o = around[j];
      const dot = (fn[o * 3] * fn[t * 3] + fn[o * 3 + 1] * fn[t * 3 + 1] + fn[o * 3 + 2] * fn[t * 3 + 2]) / (len[o] * len[t]);
      if (dot >= creaseCos) { x += fn[o * 3]; y += fn[o * 3 + 1]; z += fn[o * 3 + 2]; }
    }
    const l = Math.hypot(x, y, z) || 1;
    P.set([positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]], i * 3);
    N.set([x / l, y / l, z / l], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3));
  return g;
}

/** Loads every preview mesh. Returns Map(id → BufferGeometry) in each part's source frame. */
export async function loadPreviews() {
  await MeshoptDecoder.ready;
  return twice(async (fresh) => {
    const [m, bytes] = await Promise.all([loadManifest(fresh), fetchBytes('preview.bin', fresh)]);
    manifest = m;
    return new Map(Object.entries(m).map(([id, part]) => [id, toGeometry(decode(bytes, part.preview, part), part.trim && decode(bytes, part.trim, part))]));
  });
}

/** Full-detail mesh for export. */
export function loadPrintMesh(id) {
  if (!printCache.has(id)) {
    const job = twice(async (fresh) => decode(await fetchBytes(`${id}.bin`, fresh), manifest[id].print, manifest[id]));
    job.catch(() => printCache.delete(id));
    printCache.set(id, job);
  }
  return printCache.get(id);
}
