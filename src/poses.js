// Ready-made poses. Each is described by where the feet and body go; IK works out the joints.
import { Matrix4, Vector3, MathUtils } from 'three';
import { restPose, solveLeg, footMatrix, JOINTS, clampJoint } from './rig.js';

const P = [
  { id: 'stand', label: 'Stand', joints: {}, feet: { L: [6, 0], R: [6, 0] } },
  { id: 'march', label: 'March', body: { y: -3, z: -9, pitch: 3 }, feet: { L: [4, 42, 0], R: [4, -36, 0] }, joints: { waist: -6, 'head.yaw': 5, 'armL.pitch': 4, 'armR.pitch': -4 } },
  { id: 'stalk', label: 'Stalk', body: { z: -17, pitch: 7 }, feet: { L: [12, -26, 0], R: [12, 34, 0] }, joints: { waist: 10, 'head.yaw': -9, 'head.pitch': -6, 'armL.yaw': 6, 'armR.pitch': 5 } },
  { id: 'brace', label: 'Brace to fire', body: { z: -12, pitch: -2 }, feet: { L: [26, 16, 0], R: [26, -14, 0] }, joints: { 'head.pitch': 4, 'armL.pitch': -6, 'armR.pitch': 3 } },
  { id: 'step', label: 'Step up', body: { y: -2, z: -5, pitch: 4 }, feet: { L: [8, 36, 26], R: [8, -12, 0] }, joints: { waist: 8, 'head.pitch': 5 } },
  { id: 'scan', label: 'Turn and scan', body: { z: -5 }, feet: { L: [10, 14, 0], R: [10, -18, 0] }, joints: { waist: 32, 'head.yaw': 12, 'armR.yaw': -10, 'armL.pitch': 8 } },
];
export const POSES = P.map(({ id, label }) => ({ id, label }));

/** feet: [outwards, forwards, up] in mm from the neutral stance. */
export function makePose(id, build) {
  const d = P.find((p) => p.id === id), rest = restPose();
  let pose = { ...rest }, miss = 0;
  for (const [k, v] of Object.entries(d.body ?? {})) pose[`body.${k}`] = v;
  for (const [k, v] of Object.entries(d.joints)) pose[k] = clampJoint(k, v, build);
  for (const s of ['L', 'R']) {
    const [out, fwd, up = 0] = d.feet[s], t = footMatrix(rest, s);
    t.premultiply(new Matrix4().makeTranslation(s === 'L' ? out : -out, -fwd, up));
    const r = solveLeg(pose, s, t, { build }); pose = r.pose; miss = Math.max(miss, r.error);
  }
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
  return out;
}

/** Levels the sole of one foot, keeping it where it is and keeping its heading. */
export function levelFoot(pose, s, build) {
  const m = footMatrix(pose, s), p = new Vector3().setFromMatrixPosition(m), fwd = new Vector3(0, -1, 0).transformDirection(m);
  const yaw = MathUtils.radToDeg(Math.atan2(fwd.x, -fwd.y));
  return solveLeg(pose, s, new Matrix4().makeRotationZ(MathUtils.degToRad(yaw)).setPosition(p), { build, prefer: pose }).pose;
}
