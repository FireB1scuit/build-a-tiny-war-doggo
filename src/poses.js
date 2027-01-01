// Ready-made poses. Each is described by where the feet and body go; IK works out the joints.
import { Matrix4, Vector3, MathUtils } from 'three';
import { restPose, solveLeg, footMatrix, JOINTS, clampJoint, fitAnkles } from './rig.js';
import { settleToes, restOnMat, outlineLow } from './toes.js';

// body values are measured from the kit's straight-legged build position; every pose keeps the knees bent.
const P = [
  { id: 'stand', label: 'Stand', body: { y: 5, z: -16 }, joints: {}, feet: { L: [8, 0], R: [8, 0] } },
  { id: 'march', label: 'March', body: { y: 3, z: -21, pitch: 3 }, feet: { L: [6, 34], R: [6, -34, 0, 10] }, joints: { waist: -6, 'head.yaw': 5, 'armL.pitch': 4, 'armR.pitch': -4 } },
  { id: 'stalk', label: 'Stalk', body: { y: 4, z: -23, pitch: 6 }, feet: { L: [12, -24, 0, 10], R: [12, 26] }, joints: { waist: 10, 'head.yaw': -9, 'head.pitch': -6, 'armL.yaw': 6, 'armR.pitch': 5 } },
  { id: 'brace', label: 'Brace to fire', body: { y: 5, z: -24, pitch: -2 }, feet: { L: [24, 14], R: [24, -14, 0, 6] }, joints: { 'head.pitch': 4, 'armL.pitch': 3, 'armR.pitch': 3 } },
  { id: 'step', label: 'Step up', body: { y: 2, z: -11, pitch: 2 }, feet: { L: [8, 34, 18], R: [8, -14, 0, 8] }, joints: { waist: 8, 'head.pitch': 5 } },
  { id: 'scan', label: 'Turn and scan', body: { y: 4, z: -19 }, feet: { L: [10, 14], R: [10, -18, 0, 8] }, joints: { waist: 32, 'head.yaw': 12, 'armR.yaw': -10, 'armL.pitch': 8 } },
];
export const POSES = P.map(({ id, label }) => ({ id, label }));

/** feet: [outwards, forwards, up, heel] in mm from the neutral stance; heel tips the foot onto its toes, in degrees. */
export function makePose(id, build) {
  const d = P.find((p) => p.id === id), rest = restPose();
  let pose = { ...rest }, miss = 0;
  for (const [k, v] of Object.entries(d.body ?? {})) pose[`body.${k}`] = v;
  for (const [k, v] of Object.entries(d.joints)) pose[k] = clampJoint(k, v, build);
  for (const s of ['L', 'R']) {
    const [out, fwd, up = 0, heel = 0] = d.feet[s]; let t = footMatrix(rest, s);
    t.premultiply(new Matrix4().makeTranslation(s === 'L' ? out : -out, -fwd, up)).multiply(new Matrix4().makeRotationX(MathUtils.degToRad(heel)));
    t = restOnMat(t, s, pose, build, (q, foot) => outlineLow(q, s, foot));
    const r = solveLeg(pose, s, t, { build }); pose = r.pose; miss = Math.max(miss, r.error);
  }
  pose = settleToes(pose, build);
  return Object.defineProperty(pose, 'miss', { value: miss }); // mm, checked by the tests
}

/** Swaps left and right. */
export function mirrorPose(pose, build) {
  const out = { ...pose };
  const flip = new Set(['waist', 'head.yaw', 'head.roll', 'body.x', 'body.yaw', 'body.roll']);
  for (const k of Object.keys(pose)) {
    const m = /^(leg|arm)([LR])(\..+)$/.exec(k);
    if (m) { const v = pose[`${m[1]}${m[2] === 'L' ? 'R' : 'L'}${m[3]}`]; out[k] = m[1] === 'arm' && m[3] !== '.pitch' ? -v : v; } else if (flip.has(k)) out[k] = -pose[k];
  }
  for (const j of JOINTS) out[j.id] = clampJoint(j.id, out[j.id], build);
  return fitAnkles(out, build);
}

/** Levels the sole of one foot, keeping it where it is and keeping its heading. */
export function levelFoot(pose, s, build) {
  const m = footMatrix(pose, s), p = new Vector3().setFromMatrixPosition(m), fwd = new Vector3(0, -1, 0).transformDirection(m);
  const yaw = MathUtils.radToDeg(Math.atan2(fwd.x, -fwd.y));
  const goal = restOnMat(new Matrix4().makeRotationZ(MathUtils.degToRad(yaw)).setPosition(p), s, pose, build, (q, foot) => outlineLow(q, s, foot));
  return settleToes(solveLeg(pose, s, goal, { build, prefer: pose }).pose, build);
}
