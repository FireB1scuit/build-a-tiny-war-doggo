// How deep each piston's centre line runs into parts it should clear. Used by the limits tool and the tests.
import { BufferGeometry, BufferAttribute, Vector3, Matrix4, Ray, DoubleSide } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { readMesh } from './node-meshes.mjs';

const cache = new Map(), DIRS = [[0.371, 0.593, 0.715], [-0.642, 0.219, 0.735], [0.283, -0.811, 0.512]].map((d) => new Vector3(...d).normalize());
function mesh(id) {
  if (!cache.has(id)) {
    const { positions, indices } = readMesh(id), g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3)); g.setIndex(new BufferAttribute(indices, 1)); g.computeBoundingBox();
    cache.set(id, { bvh: new MeshBVH(g), box: g.boundingBox });
  }
  return cache.get(id);
}
/** Signed distance in mm from a point to a part, negative inside; anything beyond `far` counts as clear. */
function distance(part, p, far) {
  const { bvh, box } = mesh(part); if (box.distanceToPoint(p) > far) return Infinity;
  const inside = (d) => { let w = 0; for (const h of bvh.raycast(new Ray(p, d), DoubleSide)) w += h.face.normal.dot(d) > 0 ? 1 : -1; return w > 0; };
  const a = inside(DIRS[0]), b = inside(DIRS[1]), q = bvh.closestPointToPoint(p, {})?.distance ?? Infinity;
  return (a === b ? a : inside(DIRS[2])) ? -q : q;
}
const SOLID = /^(groin|torso|hipBall|hipRing|thigh|mid|lower|plate|foot|heel)[LR]?$/;
/** Toe pistons lie in grooves of their own toe, so those are only compared with how they lie at rest (see the limits tool). */
export const TOE_SOLID = /^toe(In|Mid|Out)(Base|Tip)?[LR]$/;
/** [{ piston, part, depth }] for every pair deeper than `tol` mm, deepest first. */
export function pistonClips(parts, tol = 0.8, only = /./, solid = SOLID) {
  const solids = parts.filter((p) => solid.test(p.key)).map((p) => [p, new Matrix4().copy(p.matrix).invert()]), out = [], v = new Vector3(), q = new Vector3();
  for (const p of parts) if (p.spans && only.test(p.key)) for (const [s, inv] of solids) {
    let depth = 0;
    for (const { a, b, r } of p.spans) { const n = Math.ceil(a.distanceTo(b) / 1.5); for (let i = 0; i <= n && n > 0; i++) { const d = r - distance(s.part, q.copy(v.copy(a).lerp(b, i / n).applyMatrix4(inv)), r); if (d > depth) depth = d; } }
    if (depth > tol) out.push({ piston: p.key, part: s.key, depth });
  }
  return out.sort((a, b) => b.depth - a.depth);
}
