// Assembly data and forward kinematics for the whole kit. Pure maths: no DOM, no WebGL.
//
// Units are mm. World: +Z up, the robot faces -Y, its left side is +X.
// Every number in an `at(...)` call is a point measured on the source STL (ball centres, socket
// centres, axle axes), so each part lands where its own peg/socket says it should.
//
// Legs are described once, for the left side. The right leg is the mirror image (S·M·S), and parts
// that have a real right-hand STL are mapped onto the left-hand geometry first so text and shape stay true.
import { Matrix4, Vector3, Euler, Quaternion, MathUtils } from 'three';

const V = (x, y, z) => new Vector3(x, y, z);
const T = (x, y, z) => new Matrix4().makeTranslation(x, y, z);
const at = (x, y, z) => T(-x, -y, -z);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
const rot = (ax, deg) => new Matrix4()[`makeRotation${ax}`](MathUtils.degToRad(deg));
const MIRROR = new Matrix4().makeScale(-1, 1, 1);
const mirrorAbout = (x) => mul(T(2 * x, 0, 0), MIRROR);
/** Matrix whose columns are the images of x, y, z. */
const basis = (x, y, z) => new Matrix4().makeBasis(x, y, z);

export const SIDES = ['L', 'R'];

// ---------------------------------------------------------------- joints
// order: Euler order used to compose the joint. Limits are degrees unless unit is mm.
// Limits come from tools/measure-limits.mjs (first real collision between parts).
import LIMITS from './limits.json' with { type: 'json' };
import { ornamentsOn, slotsOn, SPOTS } from './armour/slots.js';

const J = (id, label, node, axis, extra = {}) => ({ id, label, node, axis, min: -20, max: 20, unit: '°', ...extra });
const legJoints = (s, name) => [
  J(`leg${s}.hip`, 'Thigh swing', `thigh${s}`, 'X', { group: name }),
  J(`leg${s}.splay`, 'Hip splay', `hip${s}`, 'Y', { group: name }),
  J(`leg${s}.twist`, 'Hip turn', `hip${s}`, 'Z', { group: name }),
  J(`leg${s}.knee`, 'Upper knee', `knee${s}`, 'X', { group: name }),
  J(`leg${s}.shin`, 'Lower knee', `shin${s}`, 'X', { group: name }),
  J(`leg${s}.anklePitch`, 'Ankle pitch', `ankle${s}`, 'X', { group: name }),
  J(`leg${s}.ankleRoll`, 'Ankle roll', `ankle${s}`, 'Y', { group: name }),
  J(`leg${s}.ankleYaw`, 'Ankle turn', `ankle${s}`, 'Z', { group: name }),
  ...[['toeIn', 'Inner toe'], ['toeMid', 'Middle toe'], ['toeOut', 'Outer toe']].flatMap(([k, label]) => [
    J(`leg${s}.${k}`, label, `${k}${s}`, 'X', { group: name }),
    J(`leg${s}.${k}Tip`, `${label} tip`, `${k}Tip${s}`, 'X', { group: name }),
  ]),
  J(`leg${s}.toeRear`, 'Rear toe', `toeRear${s}`, 'X', { group: name }),
];
export const JOINTS = [
  J('waist', 'Waist turn', 'torso', 'Z', { group: 'Body' }),
  J('head.yaw', 'Head turn', 'head', 'Z', { group: 'Head' }),
  J('head.pitch', 'Head nod', 'head', 'X', { group: 'Head' }),
  J('head.roll', 'Head tilt', 'head', 'Y', { group: 'Head' }),
  ...SIDES.flatMap((s) => [
    J(`arm${s}.yaw`, 'Aim side to side', `weapon${s}`, 'Z', { group: s === 'L' ? 'Left weapon' : 'Right weapon' }),
    J(`arm${s}.pitch`, 'Aim up / down', `weapon${s}`, 'X', { group: s === 'L' ? 'Left weapon' : 'Right weapon' }),
    J(`arm${s}.roll`, 'Roll', `weapon${s}`, 'Y', { group: s === 'L' ? 'Left weapon' : 'Right weapon' }),
  ]),
  ...legJoints('L', 'Left leg'),
  ...legJoints('R', 'Right leg'),
];
for (const j of JOINTS) {
  const l = LIMITS[j.id] ?? LIMITS[j.id.replace(/^(leg|arm)[LR]/, '$1')];
  if (l) [j.min, j.max] = l;
}
export const JOINT = Object.fromEntries(JOINTS.map((j) => [j.id, j]));

/** Limits for a joint given the build: each weapon has its own. */
export function jointRange(id, build) {
  const j = JOINT[id], m = /^(arm|leg)([LR])\.(\w+)$/.exec(id);
  const l = m && LIMITS[m[1] === 'arm' ? `weapon.${build[`weapon${m[2]}`]}.${m[3]}` : `leg.${m[3]}`];
  // the weapon table is measured on the left arm; turning and rolling mirror on the right
  if (l && m[1] === 'arm' && m[2] === 'R' && m[3] !== 'pitch') return { min: -l[1], max: -l[0] };
  return l ? { min: l[0], max: l[1] } : { min: j.min, max: j.max };
}
export const clampJoint = (id, v, build) => { const { min, max } = jointRange(id, build); return Math.min(max, Math.max(min, v)); };

/**
 * Each ankle limit is measured with the other two at zero. Used together they add up, and the toes reach the shin
 * plate sooner, so they share one budget: 1 = touching. The weights are fitted to where the toe pistons meet the plate.
 */
const ankleShare = (angles, ranges) => {
  const [p, o, y] = angles.map((v, i) => (v < 0 ? v / -ranges[i].min : v / ranges[i].max));
  const [pitch, roll, yaw] = o < 0 || (o === 0 && y > 0) ? [0.7, 0.66, 0.5] : [0.64, 0.58, 0.3], turn = o < 0 || (o === 0 && y > 0) ? y : -y;
  return pitch * Math.max(0, -p) + roll * Math.abs(o) + yaw * Math.max(0, turn);
};
/** Keeps ankle angles inside that budget. moved: the joint being edited gives way; otherwise roll and turn do. */
export function fitAnkles(pose, build, moved) {
  let out = pose;
  for (const s of SIDES) {
    const q = `leg${s}.ankle`, all = ['Pitch', 'Roll', 'Yaw'].map((k) => q + k), ranges = all.map((id) => jointRange(id, build)), over = (x) => ankleShare(all.map((id) => x[id]), ranges) > 1 + 1e-6;
    if (!over(out)) continue;
    const ids = moved?.startsWith(q) ? [moved] : [`${q}Roll`, `${q}Yaw`], from = out;
    const at = (t) => ({ ...from, ...Object.fromEntries(ids.map((id) => [id, from[id] * t])) });
    if (over(at(0))) { out = fitAnkles(from, build); continue; }
    let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (over(at(m))) hi = m; else lo = m; }
    out = at(lo);
  }
  return out;
}

/** 1 while a foot's toes are set by hand; otherwise they settle on the mat by themselves (see toes.js). */
export const HOLD_KEYS = ['legL.toeHold', 'legR.toeHold'];
export const BODY_KEYS = ['body.x', 'body.y', 'body.z', 'body.pitch', 'body.roll', 'body.yaw'];
export function restPose() {
  const p = {};
  for (const j of JOINTS) p[j.id] = 0;
  for (const k of HOLD_KEYS) p[k] = 0;
  for (const k of BODY_KEYS) p[k] = 0;
  return p;
}

/** Leg shape a standing Warhound settles into: thigh forward, knee bent back. IK leans towards it. */
const CROUCH = { hip: -30, knee: 48, shin: -25 };
export function crouchShape(from = restPose(), amount = 1) {
  const p = { ...from };
  for (const s of SIDES) for (const k of ['hip', 'splay', 'twist', 'knee', 'shin']) { const id = `leg${s}.${k}`; p[id] += ((CROUCH[k] ?? 0) - p[id]) * amount; }
  return p;
}

// ---------------------------------------------------------------- weapons
// socket: centre of the ball socket, fwd: barrel direction, up: direction the socket faces.
// drop: how far the gun hangs below the ball so a wide socket rim clears the arm collar.
const gun = (socket, fwd, up, drop = 0) => {
  const f = V(...fwd), u = V(...up), x = new Vector3().crossVectors(f, u).negate();
  // source (x, f, u) → world (±X, -Y, +Z), kept right-handed
  const src = basis(x, f.clone().negate(), u);
  return mul(T(0, 0, -drop), src.clone().transpose(), at(...socket));
};
const PLASMA_PORT = (() => { // exhaust cylinders sit in the two ports under the breech
  const a = MathUtils.degToRad(-124.5), n = V(0, Math.cos(a), Math.sin(a));
  const x = V(1, 0, 0), z = new Vector3().crossVectors(x, n);
  return (px) => mul(T(px, 363.9, -1.5), basis(x, n, z), at(723.4, 442.6, 1.0));
})();
export const WEAPONS = {
  plasma: { label: 'Plasma Blastgun', parts: (() => {
    const g = gun([474.592, 389.485, 32.011], [0, 0, 1], [0, 1, 0], 2);
    return [['plasma-cannon', g], ['plasma-cylinder', mul(g, PLASMA_PORT(466.1))], ['plasma-cylinder', mul(g, PLASMA_PORT(483.0))]];
  })() },
  bolter: { label: 'Vulcan Mega-Bolter', parts: [['warhound-mega-bolter-fixed', gun([87.604, 26.11, 39.484], [0, -1, 0], [0, 0, 1])]] },
  laser: { label: 'Turbo Laser', parts: (() => {
    const g = gun([-387.965, -19.474, 120.106], [0, 0, -1], [0, -1, 0], 1);
    // barrels: muzzle is +Z in their own file, flipped to leave the front of the body
    return [['turbo-laser-body', g], ['turbo-laser-barrels', mul(g, T(-387.97, -13.6, 94.6), rot('X', 180), at(-388.0, -108.85, 73.0))]];
  })() },
  inferno: { label: 'Inferno Cannon', parts: [['inferno-cannon', gun([418.477, 395.938, 36.416], [0, 0, 1], [0, 1, 0])]] },
  volkite: { label: 'Volkite Destructor', parts: [['volkite-fixed', gun([31.642, 41.132, 35.494], [0, -1, 0], [0, 0, 1])]] },
  claw: { label: 'Ursus Claw', parts: [['ursus-claw', gun([0, 0, 15.721], [0, -1, 0], [0, 0, 1])]] },
};

export const defaultBuild = () => ({
  weaponL: 'bolter', weaponR: 'plasma',
  voidGens: true, exhaust: true, cables: true, pistons: true,
  ...Object.fromEntries(Object.keys(SPOTS).map((k) => [k, 'none'])), // ornaments of the kit: none, kit, or an accessory
});

// ---------------------------------------------------------------- fixed geometry
const GROIN = V(622.077, 600.73, 134.399);          // midpoint between the two hip sockets
const WAIST = V(0, 0.303, 31.481);                  // groin spigot shoulder, in groin space
const TORSO = V(619.4, 602.61, 163.35);             // torso collar
const torsoP = (x, y, z) => V(x, y, z).sub(TORSO);
const HEAD = torsoP(619.389, 508.172, 190.601);
const ARM_DX = 5.2;                                 // arms are exported pulled away from the torso
const ARM_BALL = { L: V(697.528 - ARM_DX, 578.1, 196.848), R: V(540.18 + ARM_DX + 0.9, 578.1, 196.848) };
const HIP_X = 16.202;

// right-hand STL → left-hand geometry. Other right-hand parts are the left one in a mirror, or (mid leg) the very same part.
const R2L = {
  'mid-leg': mirrorAbout(690.97),
  'lower-leg-r': mul(new Matrix4().set(-1, 0, 0, 1250.654, 0, 0.9412, -0.338, 55.301, 0, 0.338, 0.9412, -199.312, 0, 0, 0, 1).invert()),
};

const KNEE = V(691.3, 589.569, 97.324), THIGH = V(676.1, 597.607, 134.185);
const MID = V(691.05, 592.18, 98.48), DRUM = V(691.13, 595.35, 56.12);
const SHIN = V(694.4, 593.14, 56.36), ANKLE = V(693.17, 584.92, -10.32);
const SOLE = V(557.732, 610.48, -17.335);           // ankle socket in the full-foot frame
const Y2Z = new Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
const footP = (x, y, z) => V(x, y, z).sub(SOLE);
const FOOT_BLOCK = mul(at(...SOLE), T(197.172, 631.98, -614.645), Y2Z);
// Toe placements recovered by registering the loose toes against the one-piece foot. Front toes hinge at the two
// round drums (axle, tipAxle in the source frame); their bracket, `seat`, is fixed to the foot block.
// pistons: a and b are the hinges in the two end blocks, step is where the thin rod leaves the tube, end where the far
// block begins, seat where b is hinged on the toe if that is not b itself. side: how far a pair sits off centre.
const along = (a, b, seat) => a.clone().addScaledVector(b.clone().sub(a).normalize(), seat.distanceTo(a));
export const FRONT = {
  middle: { part: 'middle-toe', axle: V(442.562, 525.656, 65.265), tipAxle: V(442.559, 521.603, 84.389),
    struts: { a: V(442.562, 531.264, 58.322), toward: V(442.562, 529.21, 68.58), seat: V(442.562, 531.776, 70.235), step: 6.5, side: 7.5, r: [2.05, 1.6] }, piston: { a: V(442.561, 529.757, 69.568), b: V(442.563, 527.099, 89.512), step: 12.4, side: 0, r: [3.4, 2.2] } },
  side: { part: 'side-toe', axle: V(438.554, 549.078, 70.586), tipAxle: V(438.509, 545.026, 86.768),
    struts: { a: V(438.562, 554.687, 63.643), toward: V(438.562, 552.63, 73.9), seat: V(438.562, 555.278, 75.556), step: 6.5, side: 7.5, r: [2.05, 1.6] }, piston: { a: V(438.555, 553.271, 74.844), b: V(438.555, 550.302, 92.593), step: 12.4, side: 0, r: [3.4, 2.2] } },
};
for (const { struts: s } of Object.values(FRONT)) s.b = along(s.a, s.toward, s.seat);
const TOES = {
  toeMid: { label: 'middle toe', ...FRONT.middle, seat: footP(557.73, 592.6, -27), dir: 0, m: mul(T(115.166, 647.069, -551.292), Y2Z) },
  toeIn: { label: 'inner toe', ...FRONT.side, seat: footP(537.9, 598.4, -27), dir: -30, m: mul(T(537.9, 596.9, -551.24 - 24), rot('Z', -30), Y2Z, at(438.45, 0, 60.1)) },
  toeOut: { label: 'outer toe', ...FRONT.side, seat: footP(577.5, 598.4, -27), dir: 30, m: mul(T(577.55, 597.05, -551.24 - 24), rot('Z', 30), Y2Z, at(438.45, 0, 60.1)) },
  toeRear: { label: 'rear toe', part: 'rear-toe', seat: footP(557.73, 634.3, -27), axle: V(408.36, 593.12, 102.824), dir: 180, m: mul(T(149.373, 741.774, -622.391), Y2Z) },
};

for (const t of Object.values(TOES)) {
  t.place = mul(at(...SOLE), t.m); // source frame → ankle
  const turn = rot('Z', -t.dir), hinge = (v) => v.clone().applyMatrix4(t.place);
  t.hinge = hinge(t.axle);
  if (t.tipAxle) t.tip = hinge(t.tipAxle).sub(t.hinge).applyMatrix4(turn);
}
/** What the toe solver needs: hinge positions in the ankle frame, heading, and the sole of each front toe tip. */
export const TOE_RIG = Object.fromEntries(Object.entries(TOES).map(([k, t]) => [k, { hinge: t.hinge, dir: t.dir, tip: t.tip }]));
/** Adds the toe joints to a leg's node matrices. */
function toeNodes(c, pose, q) {
  for (const [k, t] of Object.entries(TOES)) {
    c[k] = mul(c.ankle, T(...t.hinge), rot('Z', t.dir), joint3(pose, q + k));
    if (t.tip) c[`${k}Tip`] = mul(c[k], T(...t.tip), joint3(pose, `${q}${k}Tip`));
  }
}
/** Toe piston between two moving hinges: both end blocks turn with it, and only the thin rod changes length. mA, mB: source frame → world of each end. */
const BLOCK = 2.3; // mm from a hinge to the face of its block
function toePiston({ a, b, seat = b, step, side, r: [tubeR, rodR] }, mA, mB) {
  const axis = b.clone().sub(a), rest = axis.length(); axis.divideScalar(rest);
  const A = a.clone().applyMatrix4(mA), now = seat.clone().applyMatrix4(mB).sub(A), length = now.length(), end = rest - BLOCK, k = (length - BLOCK - step) / (end - step);
  const aim = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(axis.clone().transformDirection(mA), now.divideScalar(length)));
  const sides = side ? [-side, side] : [0], off = (x) => V(x, 0, 0).transformDirection(mA).multiplyScalar(Math.abs(x)), on = (u, x) => A.clone().addScaledVector(now, u).add(off(x));
  // from each hinge down into the toe below it
  const peg = (p, m, x, d) => [p.clone().add(V(x, 0, 0)).applyMatrix4(m), p.clone().add(V(x, ...d)).applyMatrix4(m), 1.4];
  return {
    pins: [sides.map((x) => peg(a, mA, x, side ? [-4, -1] : [-6, 2])), sides.map((x) => peg(seat, mB, x, side ? [-4, 2] : [-5, 2]))],
    spans: sides.flatMap((x) => [{ a: on(BLOCK, x), b: on(step, x), r: tubeR }, { a: on(step, x), b: on(Math.max(step, length - BLOCK), x), r: rodR }]),
    M: mul(T(...A), aim, new Matrix4().extractRotation(mA), at(...a)),
    piston: { length, min: step + BLOCK + 0.8, stretch: 1 },
    deform: (v) => { const u = (v.x - a.x) * axis.x + (v.y - a.y) * axis.y + (v.z - a.z) * axis.z; if (u > step) v.addScaledVector(axis, (Math.min(u, end) - step) * (k - 1)); },
  };
}

// shin plates: the clip on the plate's back seats on the rail on the front of the shin
const RAIL = (() => {
  const a = V(693.9, 561.2, 9.35), b = V(694.0, 574.95, 40.05), up = b.clone().sub(a).normalize();
  const x = V(1, 0, 0), out = new Matrix4().makeBasis(x, new Vector3().crossVectors(up, x), up);
  return mul(at(...SHIN), T(...a.clone().lerp(b, 0.5)), out);
})();
/** Shin plate → shin, by the two ends of the clip on its back. */
const PLATE = (() => {
  const a = V(690.02, 558.92, -2.47), b = V(690.02, 569.6, 31.13), up = b.clone().sub(a).normalize(), X = V(1, 0, 0);
  const frame = mul(T(...a.clone().lerp(b, 0.5)), new Matrix4().makeBasis(X, new Vector3().crossVectors(up, X), up));
  return mul(RAIL, T(0, 0.25, 0.7), frame.invert());
})();

// Ring that joins ball peg and thigh. Turned round so its three piston balls line up with the groin's.
// The ring turns freely on its peg: the thigh swings 12° forward, then takes the ring along for up to 20°
// (further and the hip pistons would cross the pelvis). It gives way the same way when the leg is splayed and
// turned at once, which would otherwise press a hip piston into the ring.
const ramp = (v) => Math.min(1, Math.max(0, v));
const ringTurn = (pose, s) => {
  const splay = pose[`leg${s}.splay`], twist = pose[`leg${s}.twist`], out = Math.max(0, -splay) / 26;
  const give = Math.max(ramp((-twist / 19 + 0.8 * out - 0.75) / 0.45), ramp((twist / 25 + 0.8 * out - 1.45) / 0.3), ramp((splay - 12) / 6));
  return rot('X', Math.max(-20, Math.min(0, pose[`leg${s}.hip`] + 12) - 20 * give));
};
const RING = mul(T(17.58, 0, 0), new Matrix4().makeRotationZ(Math.PI), at(578.4, 599.898, 133.409));

// ---------------------------------------------------------------- pistons
// Two-ended pistons: a = ball on the tube end, b = ball on the rod end, each with the way its ball points.
const BALL_PISTON = {
  'hip-piston': { a: V(371.495, 554.933, 110.819), b: V(370.505, 513.269, 109.894), split: 537, rod0: 515.9, tip: 536, mouth: 538, floor: 549.6, neck: 540.6, axis: [367.83] },
  'leg-piston': { a: V(367.038, 585.122, 96.564), b: V(366.048, 536.453, 95.638), split: 562.5, rod0: 539, tip: 561.5, mouth: 563.6, floor: 579.8, neck: 566, axis: [363.366] },
};
const ringBall = (y, z) => V(577.956, y, z).applyMatrix4(RING);
const ringDir = (y, z) => V(0, -y, z);
const gp = (x, y, z) => V(x, y, z).sub(GROIN);
const HIP_PISTONS = [
  { a: gp(635.255, 581.067, 145.844), ad: V(0.17, -0.97, 0.17), b: ringBall(615.479, 144.7), bd: ringDir(0.821, 0.571) },
  { a: gp(630.187, 627.606, 140.523), ad: V(0.08, 1, -0.02), b: ringBall(580.993, 136.994), bd: ringDir(-0.979, 0.205) },
  { a: gp(633.968, 603.693, 110.242), ad: V(0.08, 0.02, -1), b: ringBall(596.748, 114.427), bd: ringDir(-0.182, -0.983) },
];
const sp = (x, y, z) => V(x, y, z).sub(SHIN);
const fb = (x, y, z) => V(x, y, z).applyMatrix4(FOOT_BLOCK);
const fd = (x, y, z) => V(x, -z, y);
const LEG_PISTONS = [
  { a: sp(701.548, 581.847, 30.09), ad: V(0.63, -0.77, 0.06), b: fb(373.199, 603.452, 38.963), bd: fd(0.566, 0.194, 0.801) },
  { a: sp(686.613, 581.907, 30.444), ad: V(-0.53, -0.84, 0.09), b: fb(347.866, 603.452, 38.921), bd: fd(-0.572, 0.177, 0.801) },
  { a: sp(681.989, 595.918, 27.998), ad: V(-0.98, 0.19, 0), b: fb(340.055, 603.306, 14.808), bd: fd(-0.934, -0.059, -0.353) },
  { a: sp(706.18, 595.85, 27.41), ad: V(0.98, 0.19, 0), b: fb(381.089, 603.306, 14.876), bd: fd(0.963, -0.058, -0.264) },
  { a: sp(694.209, 605.458, 31.296), ad: V(0.08, 0.99, -0.12), b: fb(360.596, 603.306, -0.065), bd: fd(0.047, -0.057, -0.997) },
];

function ballPiston(part, A, ad, B, bd) {
  const p = BALL_PISTON[part], flat = (v, d) => v.clone().negate().addScaledVector(d, v.dot(d)).normalize();
  // Each cap hangs on its ball with the piston's centre line beside it, away from the ball's stem. Tube and rod can
  // turn on that shared line, so both caps face their own ball squarely and the rod stays centred in the tube.
  const offA = p.a.x - p.axis[0], offB = p.b.x - p.axis[0], d = new Vector3().subVectors(A, B).normalize(), EA = new Vector3(), EB = new Vector3(); let oa, ob;
  for (let i = 0; i < 12; i++) { oa = flat(ad, d); ob = flat(bd, d); EA.copy(A).addScaledVector(oa, -offA); EB.copy(B).addScaledVector(ob, -offB); d.subVectors(EA, EB).normalize(); }
  oa = flat(ad, d); ob = flat(bd, d);
  const L = EA.distanceTo(EB), place = (at_, x, src) => mul(T(...at_), basis(x.clone(), d.clone(), new Vector3().crossVectors(x, d)), at(...src));
  const tube = place(A, oa, p.a), rod = place(B, ob, p.b);
  const s0 = p.rod0 - p.b.y, body = p.floor - p.neck, slack = 1.2;
  // measured from ball b, along the axis. A closed-up piston gets a shorter barrel instead of blocking the joint.
  const short = Math.min(body * 0.6, Math.max(0, s0 + slack - (p.mouth - p.a.y + L)));
  const mouth = p.mouth - p.a.y + L + short, floor = p.floor - p.a.y + L;
  const tip = Math.min(floor - 0.6, mouth + 0.6 * (floor - mouth));
  const k = Math.max(0.05, (tip - s0) / (p.tip - p.rod0)), on = (u) => EB.clone().addScaledVector(d, u);
  return {
    tube, rod, length: L, minLength: p.a.y - p.mouth + s0 + 0.5 - body * 0.6, k,
    spans: [{ a: on(s0), b: on(mouth), r: 1.7 }, { a: on(mouth), b: on(floor), r: 2.9 }],
    squash: short > 0 ? (v) => { if (v.y < p.floor) v.y = v.y < p.neck ? v.y + short : p.floor - (p.floor - v.y) * (1 - short / body); } : null,
    deform: (v) => { v.y = v.y > p.rod0 ? p.rod0 + (v.y - p.rod0) * k : v.y; },
    // hidden pins: cap-to-ball at both ends and rod-to-tube inside the bore
    pins: {
      a: [A, A.clone().addScaledVector(oa, -3.4), 1.3], b: [B, B.clone().addScaledVector(ob, -3.2), 1.2],
      mid: [on(s0 + 1 + (tip - s0) * 0.6), on(floor + 1.2), 1.15],
    },
  };
}

// Single-ended pistons: a block mounted on one part, its rod sliding into a tube on the part above. The tube is a
// solid of its own and swivels about its closed end, so rod and tube always share one line.
// pin, rods: block centre and rods in the piston's source frame, on the rods' axis. mount: where the block sits on
// the lower part. root, mouth: closed end and opening of the tube, in the upper part's frame. lift: how far above the
// pin the block ends. give: how far the tube may slide back into the leg when the joint is fully bent.
const TUBE_PISTON = {
  'upper-leg-piston': {
    axis: 'z', pin: V(613.83, 679.7, -4.3), rod0: -0.9, tip: 16.7, rods: [[613.83, 679.7]], r: 1.5, width: 2.3, lift: 3.6, give: 3,
    tube: 'upper-leg-l-tube', mount: V(691.12, 601.2, 87), root: V(691.37, 603.32, 118).sub(THIGH), mouth: V(691.37, 602.2, 104).sub(THIGH),
  },
  'knee-pistons': {
    axis: 'y', pin: V(391.73, 531.5, 21.35), rod0: 534.5, tip: 547.2, rods: [[387.69, 21.35], [395.77, 21.35]], r: 1.6, width: 2.2, lift: 3.2, give: 3,
    tube: 'mid-leg-l-tube', mount: V(694.01, 580.4, 46.7), root: V(690.74, 582.62, 76.5).sub(MID), mouth: V(690.74, 582.9, 63.3).sub(MID),
  },
};
TUBE_PISTON['upper-leg-piston'].mount.sub(MID); TUBE_PISTON['knee-pistons'].mount.sub(SHIN);

/** lowM, upM: matrices of the part with the block and the part with the tube. */
function tubePiston(part, lowM, upM) {
  const p = TUBE_PISTON[part], tf = (v, m) => v.clone().applyMatrix4(m), from = tf(p.mount, lowM), root = tf(p.root, upM);
  const d = new Vector3().subVectors(root, from), dist = d.length(); d.divideScalar(dist);
  const rest = tf(p.mouth, upM).sub(root).negate(), barrel = rest.length(), back = Math.min(p.give, Math.max(0, barrel + p.lift - dist));
  const aim = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(rest.divideScalar(barrel), d));
  const x = V(1, 0, 0).transformDirection(upM), z = new Vector3().crossVectors(x.addScaledVector(d, -x.dot(d)).normalize(), d);
  const local = p.axis === 'y' ? new Matrix4() : basis(V(1, 0, 0), V(0, 0, 1), V(0, -1, 0)).transpose();
  const M = mul(T(...from), basis(x, d, z), local, at(...p.pin)), ax = p.axis, pinAt = p.pin[ax];
  const s0 = p.rod0 - pinAt, mouth = dist + back - barrel, tip = Math.min(dist + back - 1.5, mouth + 8), k = Math.max(0.05, (tip - s0) / (p.tip - p.rod0));
  const offs = p.rods.map(([u]) => u - p.pin.x), on = (off, u) => from.clone().addScaledVector(x, off).addScaledVector(d, u);
  return {
    M, k, length: dist, minLength: barrel + p.lift - p.give,
    swivel: mul(T(...root.clone().addScaledVector(d, back)), aim, at(...root)),
    spans: offs.map((o) => ({ a: on(o, p.lift), b: on(o, Math.max(p.lift, mouth)), r: p.width })),
    deform: (v) => { if (v[ax] > p.rod0) v[ax] = p.rod0 + (v[ax] - p.rod0) * k; },
    pins: offs.map((o) => [on(o, tip - 4), on(o, dist + back - 0.3), p.r]), // rod into the closed end of its tube
    hold: offs.map((o) => [on(o, dist + back - 1.5), on(o, dist + 5), 1.8]), // tube into the leg
  };
}

// ---------------------------------------------------------------- forward kinematics
const e = new Euler();
const joint3 = (pose, x, y, z, order = 'ZYX') => new Matrix4().makeRotationFromEuler(e.set(
  MathUtils.degToRad(x ? pose[x] : 0), MathUtils.degToRad(y ? pose[y] : 0), MathUtils.degToRad(z ? pose[z] : 0), order));

/** Canonical (left-hand) leg node matrices in groin space, split out because IK calls it in a loop. */
export function legChain(pose, s) {
  const q = `leg${s}.`, n = {};
  n.hip = mul(T(HIP_X, 0, 0), joint3(pose, null, q + 'splay', q + 'twist'));
  n.thigh = mul(n.hip, T(21.45, 0, 0), joint3(pose, q + 'hip'));
  n.knee = mul(n.thigh, T(...KNEE.clone().sub(THIGH)), joint3(pose, q + 'knee'));
  n.shin = mul(n.knee, T(...DRUM.clone().sub(MID)), joint3(pose, q + 'shin'));
  n.ankleBase = mul(n.shin, T(...ANKLE.clone().sub(SHIN)));
  n.ankle = mul(n.ankleBase, joint3(pose, q + 'anklePitch', q + 'ankleRoll', q + 'ankleYaw'));
  return n;
}
export const bodyMatrix = (pose) => mul(T(pose['body.x'], pose['body.y'], pose['body.z']), joint3(pose, 'body.pitch', 'body.roll', 'body.yaw'));
export const conj = (m) => mul(MIRROR, m, MIRROR);

/** World matrices of every joint node (proper rotations on both sides). */
export function nodeMatrices(pose) {
  const N = { body: bodyMatrix(pose) };
  N.torso = mul(N.body, T(...WAIST), joint3(pose, null, null, 'waist'));
  N.head = mul(N.torso, T(...HEAD), joint3(pose, 'head.pitch', 'head.roll', 'head.yaw'));
  for (const s of SIDES) {
    N[`weapon${s}`] = mul(N.torso, T(...ARM_BALL[s].clone().sub(TORSO)), joint3(pose, `arm${s}.pitch`, `arm${s}.roll`, `arm${s}.yaw`));
    const c = legChain(pose, s);
    toeNodes(c, pose, `leg${s}.`);
    for (const [k, m] of Object.entries(c)) N[k + s] = mul(N.body, s === 'L' ? m : conj(m));
  }
  return N;
}

/** Parent frame a joint rotates in, used to read a gizmo rotation back into joint values. */
export function jointFrame(node, pose) {
  const zero = { ...pose };
  for (const j of JOINTS) if (j.node === node) zero[j.id] = 0;
  return nodeMatrices(zero)[node];
}

/** Fuse pins as [from, to, radius] in node space, keyed by the cut that removes them. */
const PINS = [
  { cut: 'waist', node: 'torso', a: V(0, 0, -6), b: V(0, 0, 9), r: 9 },
  { cut: 'neck', node: 'torso', a: torsoP(619.39, 513, 190.6), b: torsoP(619.39, 528, 190.6), r: 5 },
];
const LEG_PINS = [
  { cut: 'hip', node: 'hip', a: V(1, 0, 0), b: V(-14.4, 0, 0), r: 5 },
  { node: 'hip', a: V(8, 0, 0), b: V(33, 0, 0), r: 6 },
  { cut: 'knee', node: 'knee', a: V(0, 0, 0), b: V(0, 0.5, -14), r: 4 },
  { cut: 'shin', node: 'shin', a: V(0.5, 0, 0), b: V(0.5, 3, -14), r: 4 },
  { cut: 'ankle', node: 'ankle', a: V(0, 0, -1), b: V(0, 0, -15.4), r: 6 },
  ...Object.entries(TOES).map(([k, t]) => { const off = V(0, 3.5, 0).applyMatrix4(rot('Z', t.dir)); return { cut: 'toes', node: 'ankle', toe: t.tip ? `${k}Base` : k, a: t.seat.clone().add(off), b: t.seat.clone().sub(off), r: 3.5 }; }),
];

const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

/**
 * Everything on the robot for a build + pose.
 * Each instance: { key, part, name, group, node, matrix, deform?, split?, tags }
 *   split: 'tube' | 'rod' picks one half of a two-ended piston
 *   deform(v): in-place edit of a source-space vertex (piston rods, neck cables)
 * Pins: hidden solid pegs that make touching-but-not-overlapping parts print as one body.
 */
export function assemble(build, pose) {
  const N = nodeMatrices(pose), out = [], pins = [], joins = [];
  const add = (key, part, name, node, matrix, extra) => {
    out.push({ key, part, name, node, matrix, ...extra });
    // the surface of each armour panel, and the kit's loose ornaments, ride along with the part they belong to
    for (const [slot, panel, label] of slotsOn(part, key)) { out.push({ key: `${key}@${slot}`, of: key, part: `@${slot}`, slot, panel, name: label, node, matrix, mirrored: matrix.determinant() < 0, mat: extra.mat }); joins.push({ between: [key, `${key}@${slot}`], cuts: [] }); }
    for (const o of ornamentsOn(part, extra.split)) { const what = build[o.spot] ?? 'none'; if (what === 'none') continue; const { spans, piston, ends, ...own } = extra; out.push({ ...own, key: `${key}~${o.spot}`, of: key, part: what === 'kit' ? o.mesh : `${o.mesh}=${what}${matrix.determinant() < 0 ? '!' : ''}`, spot: o.spot, name, node, matrix, mat: 'symbol', split: undefined, mirrored: matrix.determinant() < 0 }); joins.push({ between: [key, `${key}~${o.spot}`], cuts: [] }); }
  };
  // join: two parts that overlap already. pin: a join that also needs a hidden peg to become solid.
  // `cuts` lists the cut names that separate them.
  const join = (a, b, ...cuts) => joins.push({ between: [a, b], cuts });
  const pin = (between, [a, b, r], M, ...cuts) => {
    join(...between, ...cuts);
    pins.push({ between, cuts, a: a.clone().applyMatrix4(M), b: b.clone().applyMatrix4(M), r });
  };

  add('groin', 'groin', 'Pelvis', 'body', mul(N.body, at(...GROIN)), { mat: 'frame' });
  const torso = (dx = 0, dy = 0, dz = 0) => mul(N.torso, T(dx, dy, dz), at(...TORSO));
  add('torso', 'main-torso', 'Torso', 'torso', torso(), { mat: 'frame' });
  join('carapace', 'torso', 'carapace');
  if (build.exhaust) join('exhaust', 'torso');
  add('carapace', 'carapace-armor', 'Carapace', 'torso', torso(-1, 1.0, -3.6), { mat: 'armour' });
  if (build.exhaust) add('exhaust', 'exhaust', 'Exhaust vents', 'torso', torso(-1.05, 0, -0.3), { mat: 'metal' });
  for (const s of SIDES) {
    const l = s.toLowerCase(), m = s === 'L' ? new Matrix4() : mirrorAbout(620.2);
    add(`arm${s}`, `arm-${l}`, `${s === 'L' ? 'Left' : 'Right'} arm mount`, 'torso', torso(s === 'L' ? -ARM_DX : ARM_DX + 0.9), { mat: 'frame' });
    join(`arm${s}`, 'torso', `shoulder${s}`);
    join(`reactor${s}`, 'torso', `reactor${s}`);
    add(`reactor${s}`, 'rear-reactor-l', `${s === 'L' ? 'Left' : 'Right'} reactor`, 'torso', s === 'L' ? torso(-0.85) : mul(torso(-0.85, -0.15), mirrorAbout(1240.35 / 2)), { mat: 'armour' });
    if (build.voidGens) {
      join(`void${s}`, `reactor${s}`);
      add(`void${s}`, 'void-gens', 'Void shield generator', 'torso', mul(torso(-0.85, 0, -0.3), m), { mat: 'metal' });
    }
  }
  const headM = mul(N.head, at(923.669, 509.707, 190.853));
  add('head', 'head', 'Head', 'head', headM, { mat: 'armour' });
  pin(['head', 'head'], [V(0, -15, 0), V(0, 4, 0), 5], N.head); // the neck ball is loose from the skull in the source STL
  if (build.cables) {
    const cable = (s, ball, sock) => {
      const M = torso(), goal = mul(M.clone().invert(), headM, T(...V(...sock).sub(V(...ball))));
      const q = new Vector3();
      add(`cable${s}`, `head-to-torso-cable-${s.toLowerCase()}`, 'Neck cable', 'torso', M, {
        mat: 'metal', deform: (v) => { const w = smooth((527 - v.y) / 24); if (w > 0) { q.copy(v).applyMatrix4(goal); v.lerp(q, w); } },
      });
      const b = V(...sock);
      join(`cable${s}`, 'torso', 'cables');
      pin([`cable${s}`, 'head'], [b, b.clone().add(V(0, -1, 4.2)), 1.5], headM, 'neck', 'cables');
    };
    cable('L', [632.463, 498.727, 171.455], [938.121, 498.92, 171.672]);
    cable('R', [604.733, 499.167, 171.059], [909.767, 498.92, 171.673]);
  }
  for (const s of SIDES) {
    const side = s === 'L' ? 'Left' : 'Right', W = N[`weapon${s}`], w = WEAPONS[build[`weapon${s}`]];
    if (w) {
      w.parts.forEach(([part, P], i) => add(`weapon${s}${i || ''}`, part, `${side} weapon · ${w.label}`, `weapon${s}`, mul(W, P), { mat: 'weapon' }));
      w.parts.forEach((_, i) => i && join(`weapon${s}`, `weapon${s}${i}`));
      pin([`arm${s}`, `weapon${s}`], [V(0, 0, -4), V(0, 0.6, -14.5), 4.5], W, `weapon${s}`);
    }

    // ---- leg, described left-handed
    const c = legChain(pose, s), S = s === 'L' ? new Matrix4() : MIRROR, q = `leg${s}.`;
    toeNodes(c, pose, q);
    const B = mul(N.body, S);
    const spans = (r) => r.spans.map((q) => ({ a: q.a.clone().applyMatrix4(B), b: q.b.clone().applyMatrix4(B), r: q.r }));
    const legAdd = (key, left, name, node, P, mat, right) => {
      const own = s === 'R' && right;
      add(key + s, own && right !== 'mid-leg' ? right : left, `${side} ${name}`, node + s, mul(B, c[node], P, own ? R2L[right] : new Matrix4()), { mat });
    };
    legAdd('hipBall', 'hip-joint', 'hip ball', 'hip', at(642.414, 601.549, 132.612), 'frame');
    const ring = ringTurn(pose, s);
    legAdd('hipRing', 'hip-to-leg-joint', 'hip ring', 'hip', mul(ring, RING), 'frame');
    legAdd('thigh', 'upper-leg-l', 'upper leg', 'thigh', at(...THIGH), 'armour');
    legAdd('mid', 'mid-leg-l', 'mid leg', 'knee', at(...MID), 'frame', 'mid-leg');
    legAdd('lower', 'lower-leg-l', 'lower leg', 'shin', at(...SHIN), 'frame', 'lower-leg-r');
    join(`hipBall${s}`, `hipRing${s}`);
    join(`plate${s}`, `lower${s}`, `plate${s}`);
    add(`plate${s}`, 'leg-armor', `${side} shin armour`, `shin${s}`, mul(B, c.shin, PLATE), { mat: 'armour' });
    legAdd('foot', 'foot-middle', 'foot', 'ankle', FOOT_BLOCK, 'frame');
    // the bracket is part of the foot; with loose toes it is left out, as in the kit (see splitPieces)
    legAdd('heel', 'rear-toe-bracket', 'rear toe bracket', 'ankle', at(...SOLE), 'armour');
    join(`heel${s}`, `foot${s}`, `toes${s}`);
    for (const [k, t] of Object.entries(TOES)) {
      const P = mul(rot('Z', -t.dir), T(...t.hinge.clone().negate()), t.place);
      if (!t.tip) { legAdd(k, t.part, t.label, k, P, 'armour'); continue; }
      const tipP = mul(T(...t.tip.clone().negate()), P), base = k + 'Base', tip = k + 'Tip';
      legAdd(base, `${t.part}-base`, t.label, 'ankle', t.place, 'armour');
      legAdd(k, `${t.part}-mid`, t.label, k, P, 'armour');
      legAdd(tip, `${t.part}-tip`, t.label, tip, tipP, 'armour');
      join(base + s, k + s); join(k + s, tip + s);
      if (!build.pistons) continue;
      const wMid = mul(c[k], P);
      for (const [name, ends, mA, mB] of [['struts', [base, k], mul(c.ankle, t.place), wMid], ['piston', [k, tip], wMid, mul(c[tip], tipP)]]) {
        const r = toePiston(t[name], mA, mB), key = `${k}${name === 'struts' ? 'Struts' : 'Piston'}${s}`;
        add(key, `${t.part}-${name}`, `${side} ${t.label} piston`, k + s, mul(B, r.M), { mat: 'metal', deform: r.deform, piston: r.piston, spans: spans(r) });
        r.pins.forEach((list, i) => list.forEach((x) => pin([key, ends[i] + s], x, B)));
      }
    }
    for (const p of LEG_PINS) {
      const between = { hip: ['groin', `hipBall${s}`], knee: [`thigh${s}`, `mid${s}`], shin: [`mid${s}`, `lower${s}`], ankle: [`lower${s}`, `foot${s}`], toes: [`foot${s}`, p.toe + s] }[p.cut] ?? [`hipBall${s}`, `thigh${s}`];
      pin(between, [p.a, p.b, p.r], mul(B, c[p.node]), ...(p.cut ? [`${p.cut}${s}`] : []));
    }
    if (build.pistons) {
      const ball = (key, part, a, ad, am, b, bd, bm, ends, cut, node) => {
        const dir = (v, m) => v.clone().transformDirection(m).normalize();
        const r = ballPiston(part, a.clone().applyMatrix4(am), dir(ad, am), b.clone().applyMatrix4(bm), dir(bd, bm));
        const common = { mat: 'metal', ends, piston: { length: r.length, min: r.minLength, stretch: r.k } };
        add(`${key}t${s}`, part, `${side} ${part === 'hip-piston' ? 'hip' : 'ankle'} piston`, node, mul(B, r.tube), { ...common, split: 'tube', splitAt: BALL_PISTON[part].split, deform: r.squash ?? ((v) => v) });
        add(`${key}r${s}`, part, `${side} ${part === 'hip-piston' ? 'hip' : 'ankle'} piston`, node, mul(B, r.rod), { ...common, split: 'rod', splitAt: BALL_PISTON[part].split, deform: r.deform, spans: spans(r) });
        pin([ends[0], `${key}t${s}`], r.pins.a, B, cut, 'pistons'); pin([`${key}r${s}`, ends[1]], r.pins.b, B, cut, 'pistons'); pin([`${key}t${s}`, `${key}r${s}`], r.pins.mid, B);
      };
      HIP_PISTONS.forEach((p, i) => ball(`hipPiston${i}`, 'hip-piston', p.a, p.ad, new Matrix4(), p.b, p.bd, mul(c.hip, ring), ['groin', `hipRing${s}`], `hip${s}`, `hip${s}`));
      LEG_PISTONS.forEach((p, i) => ball(`anklePiston${i}`, 'leg-piston', p.a, p.ad, c.shin, p.b, p.bd, c.ankle, [`lower${s}`, `foot${s}`], `ankle${s}`, `ankle${s}`));
    }
    for (const [key, part, low, up, home, cut] of [['thighPiston', 'upper-leg-piston', 'mid', 'thigh', at(...THIGH), 'knee'], ['kneePiston', 'knee-pistons', 'lower', 'mid', at(...MID), 'shin']]) {
      const upNode = up === 'mid' ? 'knee' : up, r = tubePiston(part, c[cut], c[upNode]), tube = `${up}Tube${s}`, left = TUBE_PISTON[part].tube;
      const P = mul(c[upNode], home, s === 'R' && up === 'mid' ? R2L['mid-leg'] : new Matrix4());
      add(tube, left, `${side} ${up === 'mid' ? 'mid' : 'upper'} leg`, upNode + s, mul(B, ...(build.pistons ? [r.swivel] : []), P), { mat: up === 'mid' ? 'frame' : 'armour' });
      for (const x of r.hold) pin([tube, up + s], x, B);
      if (!build.pistons) continue;
      add(key + s, part, `${side} knee piston`, cut + s, mul(B, r.M), { mat: 'metal', deform: r.deform, piston: { length: r.length, min: r.minLength, stretch: r.k }, spans: spans(r) });
      for (const x of r.pins) pin([key + s, tube], x, B, cut + s, 'pistons');
      join(key + s, low + s, cut + s, 'pistons');
    }
  }
  for (const p of PINS) pin({ waist: ['groin', 'torso'], neck: ['torso', 'head'] }[p.cut], [p.a, p.b, p.r], N[p.node], p.cut);
  return { parts: out, pins, joins, nodes: N };
}

// ---------------------------------------------------------------- inverse kinematics
const IK = ['hip', 'splay', 'twist', 'knee', 'shin'];
const ORDER = 'ZYX';

/** Foot target in world space for the current pose. */
export const footMatrix = (pose, s) => { const m = legChain(pose, s).ankle; return mul(bodyMatrix(pose), s === 'L' ? m : conj(m)); };

const shortest = (a) => ((a + 540) % 360) - 180;
function ankleAngles(base, goal) {
  const r = mul(base.clone().invert(), goal), q = new Euler().setFromRotationMatrix(r, ORDER);
  return [q.x, q.y, q.z].map((v) => shortest(MathUtils.radToDeg(v)));
}

/**
 * Moves one leg so its foot reaches `target` (world matrix), inside every joint limit.
 * Levenberg-Marquardt over the five hip/knee joints; the ankle takes up whatever rotation is left.
 * Returns { pose, error } where error is the remaining foot distance in mm.
 */
export function solveLeg(pose, s, target, { build = defaultBuild(), prefer = crouchShape(), iterations = 24 } = {}) {
  const lim = {}; for (const j of JOINTS) lim[j.id] = jointRange(j.id, build);
  const clampTo = (id, v) => Math.min(lim[id].max, Math.max(lim[id].min, v));
  const ids = IK.map((k) => `leg${s}.${k}`), p = { ...pose };
  const local = mul(bodyMatrix(pose).invert(), target), goal = s === 'L' ? local : conj(local);
  const gp = new Vector3().setFromMatrixPosition(goal), ankleIds = ['anklePitch', 'ankleRoll', 'ankleYaw'].map((k) => `leg${s}.${k}`);
  const ankleLim = ankleIds.map((id) => lim[id]);
  const residual = (x, comfort) => {
    ids.forEach((id, i) => { p[id] = x[i]; });
    const base = legChain(p, s).ankleBase, a = new Vector3().setFromMatrixPosition(base).sub(gp);
    const turn = ankleAngles(base, goal), over = turn.map((v, i) => (v - clampTo(ankleIds[i], v)) * 0.35);
    return [a.x, a.y, a.z, ...over, Math.max(0, ankleShare(turn, ankleLim) - 0.99) * 8, ...x.map((v, i) => (v - prefer[ids[i]]) * comfort)];
  };
  const n = ids.length, cost = (r) => r.reduce((t, v) => t + v * v, 0);
  const descend = (x) => {
  for (const comfort of [0.03, 0.004]) {
    let mu = 0.02, r = residual(x, comfort), c = cost(r);
    for (let it = 0; it < iterations; it++) {
      const H = Array.from({ length: n }, () => new Float64Array(n + 1)), cols = [];
      for (let i = 0; i < n; i++) { const y = x.slice(); y[i] += 0.05; const q = residual(y, comfort); cols.push(q.map((v, k) => (v - r[k]) / 0.05)); }
      for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) H[i][j] = cols[i].reduce((t, v, k) => t + v * cols[j][k], 0); H[i][n] = -cols[i].reduce((t, v, k) => t + v * r[k], 0); }
      for (let i = 0; i < n; i++) {
        // joints pressed against a stop leave the solve, the others take over
        const id = ids[i], stuck = (x[i] <= lim[id].min + 1e-6 && H[i][n] < 0) || (x[i] >= lim[id].max - 1e-6 && H[i][n] > 0);
        if (stuck) { for (let j = 0; j < n; j++) { H[i][j] = 0; H[j][i] = 0; } H[i][i] = 1; H[i][n] = 0; } else H[i][i] += mu * (H[i][i] + 1e-3);
      }
      const step = gauss(H), y = x.map((v, i) => clampTo(ids[i], v + Math.max(-25, Math.min(25, step[i]))));
      const r2 = residual(y, comfort), c2 = cost(r2);
      if (c2 < c) { const gain = c - c2; x = y; r = r2; c = c2; mu = Math.max(1e-6, mu * 0.3); if (gain < 1e-7) break; } else { mu *= 6; if (mu > 1e6) break; }
    }
  }
  return { x, miss: Math.hypot(...residual(x, 0).slice(0, 7)) };
  };
  // Start from where the leg is. Only if that gets stuck short of the goal, try a few typical leg shapes.
  let best = descend(ids.map((id) => clampTo(id, pose[id])));
  for (const shape of [[0, 0, 0, 0, 0], [-35, 0, 0, 55, -35], [30, 0, 0, 20, -30], [-10, 0, 0, 30, 20]]) {
    if (best.miss < 0.4) break;
    const r = descend(ids.map((id, i) => clampTo(id, shape[i]))); if (r.miss < best.miss - 0.3) best = r;
  }
  const { x } = best;
  ids.forEach((id, i) => { p[id] = x[i]; });
  const base = legChain(p, s).ankleBase;
  ankleAngles(base, goal).forEach((v, i) => { p[ankleIds[i]] = clampTo(ankleIds[i], v); });
  return { pose: fitAnkles(p, build), error: new Vector3().setFromMatrixPosition(base).distanceTo(gp) };
}

function gauss(M) {
  const n = M.length;
  for (let i = 0; i < n; i++) {
    let b = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[b][i])) b = k;
    [M[i], M[b]] = [M[b], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) continue;
    for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let t = M[i][n]; for (let j = i + 1; j < n; j++) t -= M[i][j] * x[j]; x[i] = Math.abs(M[i][i]) < 1e-12 ? 0 : t / M[i][i]; }
  return x;
}

/** Reads a dragged gizmo orientation back into joint angles, clamped. Mirrored legs are handled here. */
export function readJoint(node, worldQuat, pose, build) {
  const frame = jointFrame(node, pose), js = JOINTS.filter((j) => j.node === node);
  let r = mul(new Matrix4().extractRotation(frame).invert(), new Matrix4().makeRotationFromQuaternion(worldQuat));
  if (/R$/.test(node) && !node.startsWith('weapon')) r = conj(r);
  const a = new Euler().setFromRotationMatrix(r, ORDER), got = { X: a.x, Y: a.y, Z: a.z }, next = { ...pose };
  for (const j of js) { const { min, max } = jointRange(j.id, build); next[j.id] = Math.min(max, Math.max(min, shortest(MathUtils.radToDeg(got[j.axis])))); }
  return fitAnkles(next, build);
}
export const quatOf = (m) => new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m));
