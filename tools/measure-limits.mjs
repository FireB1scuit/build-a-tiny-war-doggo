// Measures how far each joint can turn before parts run into each other, and writes src/limits.json.
//   node tools/measure-limits.mjs
// From the neutral pose each joint is swept outwards in 1° steps. A joint stops when any surface point
// sinks more than TOL mm deeper into a neighbouring part than it sat at rest, or a piston bottoms out or touches
// anything along its length: a rod that cuts through a part means the joint has gone further than it really can.
// The armour carries the kit's own decoration here, so the limits hold with it on.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { BufferGeometry, BufferAttribute, Vector3, Matrix4, Ray, DoubleSide } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { assemble, defaultBuild, restPose, WEAPONS } from '../src/rig.js';
import { readMesh } from './node-meshes.mjs';
import { pistonClips, TOE_SOLID } from './piston-clip.mjs';
import { armour } from './node-panels.mjs';

const MAX_STRETCH = 2.2, ROD_TOUCH = 1, TOE_SINK = 0.9; // mm deeper than at rest a toe piston may sit in the drum it passes over
// Parts that only graze each other may overlap a little deeper: it fuses solid and is hidden.
// A toe drum has a raised band that turns inside its own bracket, out of sight, so that pair gets a little more.
const hinge = (x, y) => /^toe/.test(x) && (y === x.replace(/L$/, 'BaseL') || (/^toeRear/.test(x) && /^heel/.test(y)));
const graze = (x, y) => (hinge(x, y) || hinge(y, x) ? 1.6 : (/^(toe|foot|heel)/.test(x) && /^(toe|plate)/.test(y)) || (/^(toe|plate)/.test(x) && /^(toe|foot|heel)/.test(y)) || /^weapon/.test(x + y) ? 1 : 0.7);
const cache = new Map(), surfaces = isMainThread ? null : await armour((designs, slot) => designs.kit(slot), 'draft');
function mesh(id) {
  if (!cache.has(id)) {
    const { positions, indices } = surfaces.get(id) ?? readMesh(id), g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3)); g.setIndex(new BufferAttribute(indices, 1));
    const bvh = new MeshBVH(g); g.computeBoundingBox();
    // sample: vertices plus centroids of large faces
    const pts = []; for (let i = 0; i < positions.length; i += 3) pts.push(new Vector3().fromArray(positions, i));
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    for (let t = 0; t < indices.length; t += 3) {
      a.fromArray(positions, indices[t] * 3); b.fromArray(positions, indices[t + 1] * 3); c.fromArray(positions, indices[t + 2] * 3);
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2, n = Math.min(60, Math.floor(area / 2));
      for (let i = 0; i < n; i++) { let u = ((i * 0.7549) % 1), v = ((i * 0.5698 + 0.3) % 1); if (u + v > 1) { u = 1 - u; v = 1 - v; } pts.push(a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v)); }
    }
    cache.set(id, { bvh, box: g.boundingBox, pts });
  }
  return cache.get(id);
}
const ray = new Ray(), DIRS = [[0.371, 0.593, 0.715], [-0.642, 0.219, 0.735], [0.283, -0.811, 0.512]].map((d) => new Vector3(...d).normalize()), hit = {};
/** mm a point sits inside a mesh (0 outside). Overlapping shells are handled by signed crossings; a ray that
 * slips through an edge is outvoted by two others. */
function depth(m, p) {
  if (!m.box.containsPoint(p)) return 0;
  ray.origin.copy(p);
  const inside = (d) => { ray.direction.copy(d); let w = 0; for (const h of m.bvh.raycast(ray, DoubleSide)) w += h.face.normal.dot(d) > 0 ? 1 : -1; return w > 0; };
  const a = inside(DIRS[0]), b = inside(DIRS[1]);
  return (a === b ? a : inside(DIRS[2])) ? m.bvh.closestPointToPoint(p, hit).distance : 0;
}
function depths(A, B) {
  const ma = mesh(A.part), mb = mesh(B.part), M = new Matrix4().copy(B.matrix).invert().multiply(A.matrix), p = new Vector3();
  const box = ma.box.clone().applyMatrix4(M); if (!box.intersectsBox(mb.box)) return null;
  return ma.pts.map((v) => depth(mb, p.copy(v).applyMatrix4(M)));
}
function sweep({ id, moving, still, build = {}, cap = 90 }) {
  const b = { ...defaultBuild(), cables: false, ...build }, at = (v) => assemble(b, { ...restPose(), [id]: v });
  const pick = (a, re) => a.parts.filter((p) => new RegExp(`^(${re})$`).test(p.of ?? p.key));
  const check = (v, base) => {
    const a = at(v), M = pick(a, moving), S = pick(a, still), res = new Map(); let worst = null;
    if (base) for (const p of a.parts) if (p.piston && !p.key.endsWith('R')) { if (p.piston.length < p.piston.min) return { stop: `${p.key} bottoms out` }; if (p.piston.stretch > MAX_STRETCH) return { stop: `${p.key} at full stretch` }; }
    if (base && id.startsWith('leg')) { const c = pistonClips(a.parts, ROD_TOUCH, /L$/).find((x) => !x.part.endsWith('R')); if (c) return { stop: `${c.piston} rod into ${c.part}` }; }
    if (base && rest0) { const c = sink(v).find((x) => x.depth - (rest0.get(x.piston + x.part) ?? 0) > TOE_SINK); if (c) return { stop: `${c.piston} sinks into ${c.part}` }; }
    for (const m of M) for (const s of S) for (const [x, y] of [[m, s], [s, m]]) {
      const d = depths(x, y); if (!base) { res.set(x.key + '>' + y.key, d); continue; }
      if (!d) continue; const r = base.get(x.key + '>' + y.key);
      for (let i = 0; i < d.length; i++) { const g = d[i] - (r ? r[i] : 0); if (g > graze(x.of ?? x.key, y.of ?? y.key) && (!worst || g > worst.g)) worst = { g, pair: `${x.key} into ${y.key}` }; }
      if (worst) return { stop: worst.pair };
    }
    return base ? {} : res;
  };
  const sink = (v) => pistonClips(at(v).parts, 0, /^toe.*L$/, TOE_SOLID), rest0 = /^legL\.toe/.test(id) ? new Map(sink(0).map((c) => [c.piston + c.part, c.depth])) : null;
  const base = check(0), out = {};
  for (const sgn of [-1, 1]) {
    let v = 0, why = 'cap';
    while (Math.abs(v) < cap) { const r = check(v + sgn, base); if (r.stop) { why = r.stop; break; } v += sgn; }
    out[sgn < 0 ? 'min' : 'max'] = v; out[sgn < 0 ? 'minWhy' : 'maxWhy'] = why;
  }
  return out;
}
const hull = 'torso|carapace|arm[LR]|reactor[LR]|head', low = 'midL|lowerL|plateL|footL|heelL|toe\\w+L';
const jobs = [
  { id: 'waist', moving: hull, still: 'groin|thigh[LR]|hipRing[LR]|mid[LR]', cap: 90 },
  ...['yaw', 'pitch', 'roll'].map((k) => ({ id: `head.${k}`, moving: 'head', still: 'torso|carapace|groin|arm[LR]', cap: 45 })),
  { id: 'legL.hip', moving: `thighL|${low}`, still: `hipBallL|hipRingL|groin|${hull}`, cap: 80 },
  // splay and twist: the hip ring's give-way (ringTurn in rig.js) is tuned for this range, so never go past it
  { id: 'legL.splay', within: [-26, 20], moving: `hipRingL|thighL|${low}`, still: `groin|${hull}`, cap: 45 },
  { id: 'legL.twist', within: [-19, 25], moving: `hipRingL|thighL|${low}`, still: `groin|${hull}`, cap: 45 },
  { id: 'legL.knee', moving: low, still: `thighL|hipRingL|groin|${hull}`, cap: 90 },
  { id: 'legL.shin', moving: 'lowerL|plateL|footL|heelL|toe\\w+L', still: `midL|thighL|groin|${hull}`, cap: 90 },
  ...['Pitch', 'Roll', 'Yaw'].map((k) => ({ id: `legL.ankle${k}`, moving: 'footL|heelL|toe\\w+L', still: 'lowerL|plateL|midL', cap: 30 })),
  ...['Mid', 'In', 'Out'].flatMap((k) => {
    const rest = `plateL|lowerL|footL|${['Mid', 'In', 'Out'].filter((x) => x !== k).map((x) => `toe${x}(Base|Tip)?L`).join('|')}`;
    return [
      { id: `legL.toe${k}`, moving: `toe${k}(Tip)?L`, still: `toe${k}BaseL|${rest}`, cap: 45 },
      { id: `legL.toe${k}Tip`, moving: `toe${k}TipL`, still: `toe${k}L|toe${k}BaseL|${rest}`, cap: 45 },
    ];
  }),
  { id: 'legL.toeRear', moving: 'toeRearL', still: 'heelL|footL|lowerL|anklePiston\\d[tr]L', cap: 45 },
  ...Object.keys(WEAPONS).flatMap((w) => ['yaw', 'pitch', 'roll'].map((k) => ({ id: `armL.${k}`, name: `weapon.${w}.${k}`, build: { weaponL: w }, moving: 'weaponL\\d*', still: 'armL|torso|carapace|reactorL|groin|thighL|hipRingL', cap: k === 'roll' ? 30 : 60 }))),
];
if (!isMainThread) parentPort.on('message', (i) => parentPort.postMessage({ i, r: sweep(jobs[i]) }));
else {
  const t0 = Date.now(), res = []; let next = 0;
  await Promise.all(Array.from({ length: 10 }, () => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url)), go = () => (next < jobs.length ? w.postMessage(next++) : w.terminate().then(ok));
    w.on('message', ({ i, r }) => { res[i] = r; go(); }); w.on('error', bad); go();
  })));
  const out = {};
  jobs.forEach((j, i) => { if (j.within) { res[i].min = Math.max(res[i].min, j.within[0]); res[i].max = Math.min(res[i].max, j.within[1]); } const k = j.name ?? j.id.replace('legL', 'leg'); out[k] = [res[i].min, res[i].max]; console.log(k.padEnd(22), String(res[i].min).padStart(4), String(res[i].max).padStart(4), ' ', res[i].minWhy, '|', res[i].maxWhy); });
  if (!process.argv.includes('--dry')) writeFileSync(new URL('../src/limits.json', import.meta.url), JSON.stringify(out, null, 1).replace(/\[\s+(-?\d+),\s+(-?\d+)\s+\]/g, '[$1, $2]') + '\n');
  console.log(((Date.now() - t0) / 1000).toFixed(1), 's');
}
