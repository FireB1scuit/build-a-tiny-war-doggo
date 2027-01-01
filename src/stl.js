// Turns one piece into a binary STL. Runs in the export worker and in the tests.
import { Vector3, Box3 } from 'three';

const PIN_SIDES = 20;

function pinTriangles({ a, b, r }, emit) {
  const d = new Vector3().subVectors(b, a).normalize(), u = new Vector3(Math.abs(d.x) < 0.9 ? 1 : 0, Math.abs(d.x) < 0.9 ? 0 : 1, 0).cross(d).normalize(), w = new Vector3().crossVectors(d, u);
  const ring = (c) => Array.from({ length: PIN_SIDES }, (_, i) => { const t = (i / PIN_SIDES) * 2 * Math.PI; return c.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(w, Math.sin(t) * r); });
  const A = ring(a), B = ring(b);
  for (let i = 0; i < PIN_SIDES; i++) { const j = (i + 1) % PIN_SIDES; emit(A[i], A[j], B[j]); emit(A[i], B[j], B[i]); emit(a, A[j], A[i]); emit(b, B[i], B[j]); }
}

/** World-space triangles of one part, winding corrected for mirrored parts. */
export function partTriangles(p, { positions, indices }, emit) {
  const n = positions.length / 3, out = new Float32Array(positions.length), v = new Vector3();
  for (let i = 0; i < n; i++) { v.fromArray(positions, i * 3); p.deform?.(v); v.applyMatrix4(p.matrix); v.toArray(out, i * 3); }
  const flip = p.matrix.determinant() < 0, A = new Vector3(), B = new Vector3(), C = new Vector3();
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    if (p.split && ((positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3 > p.splitAt) !== (p.split === 'tube')) continue;
    emit(A.fromArray(out, a * 3), B.fromArray(out, (flip ? c : b) * 3), C.fromArray(out, (flip ? b : c) * 3));
  }
}

/** pins whose two parts both ended up in this piece */
export const pinsFor = (piece, pins, cutKeys) => pins.filter((q) => piece.keys.has(q.between[0]) && piece.keys.has(q.between[1]) && !q.cuts.some((c) => cutKeys.has(c)));

/** onBed: centre the piece and rest it on Z = 0. Otherwise it keeps its place in the assembled robot. */
export function pieceToStl(piece, pins, meshes, { scale = 1, onBed = true } = {}) {
  let count = pins.length * PIN_SIDES * 4;
  for (const p of piece.parts) count += meshes.get(p.part).indices.length / 3;
  const bytes = new Uint8Array(84 + count * 50), view = new DataView(bytes.buffer), box = new Box3(), ab = new Vector3(), ac = new Vector3();
  new TextEncoder().encodeInto('Build-a-Tiny-War-Doggo', bytes);
  let o = 84, n = 0;
  const emit = (a, b, c) => {
    ab.subVectors(b, a).cross(ac.subVectors(c, a)); const l = ab.length(); if (l < 1e-12) return; ab.divideScalar(l);
    for (const q of [ab, a, b, c]) { view.setFloat32(o, q.x, true); view.setFloat32(o + 4, q.y, true); view.setFloat32(o + 8, q.z, true); o += 12; }
    o += 2; n++; box.expandByPoint(a); box.expandByPoint(b); box.expandByPoint(c);
  };
  for (const p of piece.parts) partTriangles(p, meshes.get(p.part), emit);
  for (const q of pins) pinTriangles(q, emit);
  view.setUint32(80, n, true);
  const shift = onBed ? new Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z) : new Vector3();
  for (let t = 0, at = 84; t < n; t++, at += 50) for (let k = 0; k < 3; k++) {
    const q = at + 12 + k * 12;
    view.setFloat32(q, (view.getFloat32(q, true) - shift.x) * scale, true);
    view.setFloat32(q + 4, (view.getFloat32(q + 4, true) - shift.y) * scale, true);
    view.setFloat32(q + 8, (view.getFloat32(q + 8, true) - shift.z) * scale, true);
  }
  return { bytes: bytes.subarray(0, 84 + n * 50), triangles: n, size: box.getSize(new Vector3()).multiplyScalar(scale) };
}
