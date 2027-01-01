// Toes that look after themselves: on the mat they stay flat while the foot tilts over them, off the mat they curl.
import { Matrix4, Vector3, MathUtils } from 'three';
import { TOE_RIG, SIDES, conj, footMatrix, restPose, jointRange } from './rig.js';

const rad = MathUtils.degToRad, deg = MathUtils.radToDeg, clamp = MathUtils.clamp;
const V = (x, y, z) => new Vector3(x, y, z);
// Undersides in each hinge's own frame (toe points along -Y).
const TIP_SOLE = [V(11, 2.9, -9.05), V(-11, 2.9, -9.05), V(9, -28.1, -9.05), V(-9, -28.1, -9.05)];
const REAR_SOLE = [V(5, -5.8, -9.52), V(-5, -5.8, -9.52), V(5, -14.8, -9.69), V(-5, -14.8, -9.69), V(5, -23.8, -8.95), V(-5, -23.8, -8.95), V(0, -26.8, -7.4)];
// How a toe hangs once the foot is well off the mat: [hinge, tip] in degrees. Slightly different per toe, like a claw.
const HANG = { toeIn: [13, 21], toeMid: [9, 16], toeOut: [16, 18], toeRear: [13] };
const LET_GO = 16; // mm a toe needs to go from reaching for the mat to hanging

const turnX = (a) => new Matrix4().makeRotationX(rad(a)), shift = (v) => new Matrix4().makeTranslation(v.x, v.y, v.z);
const lowest = (M, pts) => { const e = M.elements; return Math.min(...pts.map((p) => e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14])); };
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const hingeFrame = (foot, t) => foot.clone().multiply(shift(t.hinge)).multiply(new Matrix4().makeRotationZ(rad(t.dir)));

/** Height of the mat under the robot, from the kit's own flat-footed build position. */
export const MAT = lowest(hingeFrame(footMatrix(restPose(), 'L'), TOE_RIG.toeMid).multiply(shift(TOE_RIG.toeMid.tip)), TIP_SOLE);

/** Toe angles for a foot at the given world matrix. */
export function toeAngles(foot, s, build, mat = MAT) {
  const out = {}, left = s === 'L' ? foot : conj(foot);
  for (const [k, t] of Object.entries(TOE_RIG)) {
    const id = `leg${s}.${k}`, F = hingeFrame(left, t), lim = jointRange(id, build), tipLim = t.tip && jointRange(`${id}Tip`, build);
    // tip angle that lays the sole level along the toe, for a given hinge angle
    const at = (a) => {
      const H = F.clone().multiply(turnX(a)); if (!t.tip) return { low: lowest(H, REAR_SOLE) };
      const e = H.multiply(shift(t.tip)).elements, tip = clamp(deg(Math.atan2(-e[6], e[10])), tipLim.min, tipLim.max);
      return { tip, low: lowest(H.multiply(turnX(tip)), TIP_SOLE) };
    };
    let lo = lim.min, hi = lim.max, a; const reach = at(hi).low - mat;
    if (reach > 0) a = hi; // cannot touch
    else if (at(lo).low < mat) a = lo; // pressed up against its stop
    else { for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (at(m).low > mat) lo = m; else hi = m; } a = (lo + hi) / 2; }
    const w = smooth(reach / LET_GO), [hang, hangTip] = HANG[k];
    out[id] = MathUtils.lerp(a, clamp(hang, lim.min, lim.max), w);
    if (t.tip) out[`${id}Tip`] = MathUtils.lerp(at(a).tip, clamp(hangTip, tipLim.min, tipLim.max), w);
  }
  return out;
}

/** Lets the toes of both feet settle, except on a foot where they were set by hand. */
export function settleToes(pose, build, mat = MAT) {
  const out = { ...pose };
  for (const s of SIDES) if (!pose[`leg${s}.toeHold`]) Object.assign(out, toeAngles(footMatrix(pose, s), s, build, mat));
  return out;
}

/** Lifts a foot goal until nothing of the foot is below the mat. lowestOf(pose, foot) measures the whole foot. */
export function restOnMat(goal, s, pose, build, lowestOf, mat = MAT) {
  let foot = goal;
  for (let i = 0; i < 8; i++) {
    const dip = mat - lowestOf(pose[`leg${s}.toeHold`] ? pose : { ...pose, ...toeAngles(foot, s, build, mat) }, foot);
    if (dip < 0.02) break;
    foot = new Matrix4().makeTranslation(0, 0, dip).multiply(foot);
  }
  return foot;
}

/** Lowest point of a foot from a handful of outline points; good enough for the ready-made poses. */
const BLOCK = [V(14, -18.3, -17.5), V(-14, -18.3, -17.5), V(10, 21.5, -17.5), V(-10, 21.5, -17.5), V(28, 0, -17.5), V(-28, 0, -17.5)];
export function outlineLow(pose, s, foot) {
  const left = s === 'L' ? foot : conj(foot); let low = lowest(left, BLOCK);
  for (const [k, t] of Object.entries(TOE_RIG)) {
    const H = hingeFrame(left, t).multiply(turnX(pose[`leg${s}.${k}`]));
    low = Math.min(low, t.tip ? lowest(H.multiply(shift(t.tip)).multiply(turnX(pose[`leg${s}.${k}Tip`])), TIP_SOLE) : lowest(H, REAR_SOLE));
  }
  return low;
}
