// Finds parts that run into each other in the current pose. Neighbours that share a joint are covered by
// the joint limits, so only parts that should never touch are compared.
import { Matrix4, Box3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const GROUPS = {
  weapon: /^weapon([LR])/, hull: /^(torso|carapace|reactor[LR])$/, head: /^head$/, pelvis: /^groin$/,
  leg: /^(thigh|mid|thighTube|midTube|lower|plate|foot|heel|toe\w+?)([LR])$/,
};
const own = (p) => p.of ?? p.key; // armour surfaces count as the part they are on
const sideOf = (k) => (/^weapon([LR])/.exec(k) ?? /([LR])$/.exec(k))?.[1];
const kind = (k) => Object.keys(GROUPS).find((g) => GROUPS[g].test(k));
function shouldClear(a, b) {
  const ka = kind(a), kb = kind(b), pair = [ka, kb].sort().join('+');
  if (!ka || !kb) return false;
  if (pair === 'leg+leg' || pair === 'weapon+weapon') return sideOf(a) !== sideOf(b);
  return ['hull+weapon', 'head+weapon', 'leg+weapon', 'hull+leg', 'head+leg', 'leg+pelvis', 'pelvis+weapon'].includes(pair);
}
const bvhFor = (g) => (g.boundsTree ??= new MeshBVH(g, { indirect: true }));

export function findClashes(parts, geometryOf) {
  const items = parts.filter((p) => !p.deform && kind(own(p))).map((p) => {
    const geo = geometryOf(p); if (!geo?.attributes.position.count) return null; if (!geo.boundingBox) geo.computeBoundingBox();
    return { p, geo, box: new Box3().copy(geo.boundingBox).applyMatrix4(p.matrix) };
  }).filter(Boolean);
  const hits = [], M = new Matrix4();
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (!shouldClear(own(a.p), own(b.p)) || !a.box.intersectsBox(b.box)) continue;
    bvhFor(b.geo);
    M.copy(a.p.matrix).invert().multiply(b.p.matrix);
    if (bvhFor(a.geo).intersectsGeometry(b.geo, M)) hits.push([a.p, b.p]);
  }
  return hits;
}
