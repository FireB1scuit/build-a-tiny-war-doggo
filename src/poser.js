// Pose editing: what a click selects, how gizmos and sliders change the pose, and keeping feet on the mat.
import { Matrix4, Vector3, Quaternion, Euler, MathUtils, Object3D } from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { JOINTS, JOINT, jointRange, clampJoint, solveLeg, footMatrix, bodyMatrix, nodeMatrices, readJoint, restPose, crouchShape, quatOf, BODY_KEYS } from './rig.js';
import { makePose } from './poses.js';

const deg = MathUtils.radToDeg, rad = MathUtils.degToRad;
export const REACH = 1;                    // mm a planted foot may miss by before the body stops
const BODY_HOME = { 'body.y': 5, 'body.z': -16 }; // shown as 0: the body position in the natural stance
const BODY_RANGE = { 'body.x': [-70, 70], 'body.y': [-75, 85], 'body.z': [-76, 44], 'body.pitch': [-25, 25], 'body.roll': [-20, 20], 'body.yaw': [-30, 30] };
const side = (k) => (k.endsWith('L') ? 'Left' : 'Right');

/** Everything that can be selected. `node` is a rig node; hips gather the thigh swing too. */
export const TARGETS = {
  body: { label: 'Body', limb: true, joint: true, body: true },
  torso: { label: 'Waist', joint: true, joints: ['waist'] },
  head: { label: 'Head', limb: true, joint: true, joints: ['head.yaw', 'head.pitch', 'head.roll'] },
};
for (const s of ['L', 'R']) {
  const w = s === 'L' ? 'Left' : 'Right', q = `leg${s}.`;
  Object.assign(TARGETS, {
    [`weapon${s}`]: { label: `${w} weapon`, limb: true, joint: true, joints: [`arm${s}.yaw`, `arm${s}.pitch`, `arm${s}.roll`] },
    [`foot${s}`]: { label: `${w} foot`, limb: true, foot: s },
    [`hip${s}`]: { label: `${w} hip`, joint: true, joints: [q + 'hip', q + 'splay', q + 'twist'] },
    [`knee${s}`]: { label: `${w} upper knee`, joint: true, joints: [q + 'knee'] },
    [`shin${s}`]: { label: `${w} lower knee`, joint: true, joints: [q + 'shin'] },
    [`ankle${s}`]: { label: `${w} ankle`, joint: true, joints: [q + 'anklePitch', q + 'ankleRoll', q + 'ankleYaw'] },
    ...Object.fromEntries([['toeIn', 'inner'], ['toeMid', 'middle'], ['toeOut', 'outer']].flatMap(([k, n]) => [
      [k + s, { label: `${w} ${n} toe`, toe: s, joints: [q + k] }], [`${k}Tip${s}`, { label: `${w} ${n} toe tip`, toe: s, joints: [`${q}${k}Tip`] }],
    ])),
    [`toeRear${s}`]: { label: `${w} rear toe`, toe: s, joints: [q + 'toeRear'] },
    // all toes of a foot together: a list of sliders, without a handle of its own
    [`toes${s}`]: { label: `${w} toes`, list: true, joints: JOINTS.filter((j) => j.id.startsWith(`${q}toe`)).map((j) => j.id) },
  });
}

export function targetFor(key, mode) {
  const m = /([LR])$/.exec(key)?.[1];
  if (key === 'head' || key.startsWith('cable')) return 'head';
  if (/^weapon/.test(key)) return key.slice(0, 7);
  if (/^(torso|carapace|reactor|void|exhaust|arm)/.test(key)) return mode === 'limb' ? 'body' : 'torso';
  if (key === 'groin') return 'body';
  if (mode === 'limb') return `foot${m}`;
  if (/^(hip|thigh[LR])/.test(key)) return `hip${m}`;
  if (/^(mid|thighPiston)/.test(key)) return `knee${m}`;
  if (/^(lower|plate|kneePiston)/.test(key)) return `shin${m}`;
  const toe = /^(toe(?:In|Mid|Out|Rear)(?:Tip)?)(?:Struts|Piston)?[LR]$/.exec(key);
  if (toe) return toe[1] + m;
  return `ankle${m}`;
}

export class Poser {
  /** get/set: read and write { pose, build }. commit: called when an edit is finished. */
  constructor({ camera, canvas, scene, orbit, invalidate, get, set, commit, sole }) {
    Object.assign(this, { get, set, commit, sole, orbit });
    this.mode = 'limb'; this.selected = null; this.plant = true; this.stand = true; this.dragging = false;
    this.proxy = new Object3D(); this.proxy.rotation.order = 'ZYX'; scene.add(this.proxy);
    this.move = this.control(camera, canvas, scene, invalidate, 'translate', 0.95);
    this.turn = this.control(camera, canvas, scene, invalidate, 'rotate', 0.62);
  }

  control(camera, canvas, scene, invalidate, mode, size) {
    const c = new TransformControls(camera, canvas); c.setMode(mode); c.setSize(size); c.setSpace(mode === 'rotate' ? 'local' : 'world');
    const extra = []; c.getHelper().traverse((o) => { if (mode === 'rotate' && (o.name === 'E' || o.name === 'XYZE')) extra.push(o); });
    for (const o of extra) o.removeFromParent(); // keep only the three axis rings
    scene.add(c.getHelper());
    c.addEventListener('change', invalidate);
    c.addEventListener('dragging-changed', (e) => {
      const other = c === this.move ? this.turn : this.move;
      this.orbit.enabled = !e.value; other.enabled = !e.value; this.dragging = e.value;
      if (e.value) this.begin(); else { this.place(); this.commit(); }
    });
    c.addEventListener('objectChange', () => this.drag());
    return c;
  }

  begin() {
    const { pose } = this.get();
    this.start = { pose: { ...pose }, feet: { L: footMatrix(pose, 'L'), R: footMatrix(pose, 'R') } };
    this.good = { ...pose };
  }

  select(id) {
    this.selected = id; const t = TARGETS[id], on = !!t;
    const posable = on && (t.body || t.foot);
    for (const c of [this.move, this.turn]) c.detach();
    if (posable) this.move.attach(this.proxy);
    if (on) this.turn.attach(this.proxy);
    const ax = new Set(posable ? ['X', 'Y', 'Z'] : (t?.joints ?? []).map((j) => JOINT[j].axis));
    this.turn.showX = ax.has('X'); this.turn.showY = ax.has('Y'); this.turn.showZ = ax.has('Z');
    this.place();
  }

  /** World frame of a target's handle. */
  frame(id, N = nodeMatrices(this.get().pose)) {
    const t = TARGETS[id];
    if (t.foot) return N[`ankle${t.foot}`];
    if (id.startsWith('hip')) return new Matrix4().extractRotation(N[`thigh${id.at(-1)}`]).setPosition(new Vector3().setFromMatrixPosition(N[id]));
    return N[id];
  }

  place() {
    if (!this.selected) return;
    const m = this.frame(this.selected);
    this.proxy.position.setFromMatrixPosition(m); this.proxy.quaternion.copy(quatOf(m)); this.proxy.updateMatrixWorld(true);
  }

  drag() {
    if (!this.start) return;
    const t = TARGETS[this.selected], { pose, build } = this.get();
    let next;
    if (t.foot) next = this.footTo(t.foot, new Matrix4().compose(this.proxy.position, this.proxy.quaternion, new Vector3(1, 1, 1)), pose);
    else if (t.body) {
      const e = new Euler().setFromQuaternion(this.proxy.quaternion, 'ZYX'), p = this.proxy.position;
      next = this.bodyTo({ 'body.x': p.x, 'body.y': p.y, 'body.z': p.z, 'body.pitch': deg(e.x), 'body.roll': deg(e.y), 'body.yaw': deg(e.z) });
    } else next = this.grounded(this.readTurn(this.selected, this.proxy.quaternion, pose, build), this.selected);
    this.set(next); this.place();
  }

  readTurn(id, q, pose, build) {
    if (!id.startsWith('hip')) return readJoint(id, q, pose, build);
    // hip ball and thigh axle act as one three-axis joint
    const s = id.at(-1), base = bodyMatrix(pose).extractRotation(bodyMatrix(pose));
    let r = base.clone().invert().multiply(new Matrix4().makeRotationFromQuaternion(q));
    if (s === 'R') { const M = new Matrix4().makeScale(-1, 1, 1); r = M.clone().multiply(r).multiply(M); }
    const e = new Euler().setFromRotationMatrix(r, 'ZYX'), out = { ...pose };
    for (const [k, v] of [['hip', e.x], ['splay', e.y], ['twist', e.z]]) out[`leg${s}.${k}`] = clampJoint(`leg${s}.${k}`, deg(v), build);
    return out;
  }

  /** Leg shape to aim for. It starts as the current one, so nothing jumps, and eases into the natural crouch within 10 mm (or degrees) of travel. */
  shape(travel) { return crouchShape(this.start.pose, Math.min(1, travel / 10)); }

  /** Foot goal → pose. The goal is lifted if the sole would go through the mat. */
  footTo(s, goal, pose, prefer) {
    if (!prefer) { const a = this.start.feet[s], p = new Vector3().setFromMatrixPosition(a), q = new Vector3().setFromMatrixPosition(goal); prefer = this.shape(p.distanceTo(q) + deg(quatOf(a).angleTo(quatOf(goal)))); }
    const dip = this.sole.ground - this.sole.lowest(pose, s, goal);
    if (this.stand && dip > 0) goal = new Matrix4().makeTranslation(0, 0, dip).multiply(goal);
    return solveLeg(pose, s, goal, { build: this.get().build, prefer }).pose;
  }

  /** Body goal → pose. With planted feet the body stops where a leg runs out of travel. */
  bodyTo(goal, prefer) {
    const { build } = this.get(), want = {};
    for (const k of BODY_KEYS) want[k] = MathUtils.clamp(goal[k], ...BODY_RANGE[k]);
    if (!this.plant) return { ...this.good, ...want };
    const attempt = (b) => {
      let p = { ...this.good, ...b }, miss = 0;
      const shape = prefer ?? this.shape(Math.hypot(...BODY_KEYS.map((k) => b[k] - this.start.pose[k])));
      for (const s of ['L', 'R']) { const r = solveLeg(p, s, this.start.feet[s], { build, prefer: shape }); p = r.pose; miss = Math.max(miss, r.error, this.footTwist(p, s)); }
      return { p, miss };
    };
    const full = attempt(want);
    if (full.miss <= REACH) return (this.good = full.p);
    const from = Object.fromEntries(BODY_KEYS.map((k) => [k, this.good[k]]));
    let lo = 0, hi = 1, best = this.good;
    for (let i = 0; i < 6; i++) { const t = (lo + hi) / 2, r = attempt(Object.fromEntries(BODY_KEYS.map((k) => [k, MathUtils.lerp(from[k], want[k], t)]))); if (r.miss <= REACH) { lo = t; best = r.p; } else hi = t; }
    return (this.good = best);
  }

  /** How far a planted foot has tipped away from where it stood, scaled so 2° counts as the full allowance. */
  footTwist(p, s) { return deg(quatOf(footMatrix(p, s)).angleTo(quatOf(this.start.feet[s]))) / 2; }

  /** After bending a leg joint by hand, moves the robot up or down so it still stands on the mat. */
  grounded(pose, id) {
    if (!this.stand || !(/^(hip|knee|shin|ankle|toe)/.test(id))) return pose;
    const low = Math.min(this.sole.lowest(pose, 'L'), this.sole.lowest(pose, 'R'));
    return { ...pose, 'body.z': pose['body.z'] + this.sole.ground - low };
  }

  // ---- number fields and sliders
  /** The natural stance: what every reset goes back to. */
  home() { return makePose('stand', this.get().build); }

  /** Each field carries `home`, its value in the natural stance. */
  fields(id) {
    const home = new Map(this.read(id, this.home()).map((f) => [f.id, f.value]));
    return this.read(id).map((f) => ({ ...f, home: home.get(f.id) }));
  }

  read(id, pose = this.get().pose) {
    const t = TARGETS[id], { build } = this.get();
    if (t.foot) {
      const s = t.foot, m = footMatrix(pose, s), r = footMatrix(restPose(), s), p = new Vector3().setFromMatrixPosition(m).sub(new Vector3().setFromMatrixPosition(r)), e = new Euler().setFromRotationMatrix(m, 'ZYX'), o = s === 'L' ? 1 : -1;
      return [
        { id: 'out', label: 'Outwards', value: p.x * o, min: -40, max: 90, unit: 'mm' }, { id: 'fwd', label: 'Forwards', value: -p.y, min: -110, max: 110, unit: 'mm' },
        { id: 'up', label: 'Height', value: p.z, min: 0, max: 90, unit: 'mm' }, { id: 'rx', label: 'Toes down', value: deg(e.x), min: -45, max: 45, unit: '°' },
        { id: 'ry', label: 'Roll', value: deg(e.y) * o, min: -35, max: 35, unit: '°' }, { id: 'rz', label: 'Turn out', value: deg(e.z) * o, min: -45, max: 45, unit: '°' },
      ];
    }
    if (t.body) return [['body.z', 'Height', 'mm'], ['body.y', 'Lean back / forwards', 'mm', -1], ['body.x', 'Side to side', 'mm'], ['body.pitch', 'Nose down', '°'], ['body.roll', 'Roll', '°'], ['body.yaw', 'Turn', '°']]
      .map(([k, label, unit, sign = 1]) => { const [a, b] = BODY_RANGE[k]; const o = BODY_HOME[k] ?? 0; return { id: k, label, unit, value: (pose[k] - o) * sign, min: sign > 0 ? a - o : o - b, max: sign > 0 ? b - o : o - a }; });
    return t.joints.map((j) => ({ id: j, label: JOINT[j].label, value: pose[j], unit: '°', ...jointRange(j, build) }));
  }

  setField(id, field, value) {
    const t = TARGETS[id], { pose, build } = this.get();
    if (!this.start) this.begin();
    if (t.foot) {
      const v = Object.fromEntries(this.read(id).map((f) => [f.id, f.value])); v[field] = value;
      const s = t.foot, o = s === 'L' ? 1 : -1, p = new Vector3().setFromMatrixPosition(footMatrix(restPose(), s)).add(new Vector3(v.out * o, -v.fwd, v.up));
      this.set(this.footTo(s, new Matrix4().makeRotationFromEuler(new Euler(rad(v.rx), rad(v.ry * o), rad(v.rz * o), 'ZYX')).setPosition(p), pose));
    } else if (t.body) {
      const sign = field === 'body.y' ? -1 : 1; this.set(this.bodyTo({ ...pose, [field]: value * sign + (BODY_HOME[field] ?? 0) }));
    } else this.set(this.grounded({ ...pose, [field]: clampJoint(field, value, build) }, id));
    this.place();
  }
  endField() { this.start = null; this.commit(); }

  reset(id) {
    const t = TARGETS[id], { pose } = this.get(), home = this.home(), next = { ...pose };
    if (t.foot) { this.set(this.footTo(t.foot, footMatrix(home, t.foot), pose, home)); } else if (t.body) { this.begin(); this.set(this.bodyTo(home, home)); } else { for (const j of t.joints) next[j] = home[j]; this.set(this.grounded(next, id)); }
    this.start = null; this.place(); this.commit();
  }
}

/** Lowest point of a foot, from a small set of extreme vertices so it is cheap enough to run while dragging. */
export function makeSole(geometries, assembleRest) {
  const rest = restPose(), parts = assembleRest(rest), points = {}, v = new Vector3(), dirs = [];
  for (let i = 0; i < 160; i++) { const z = -1 + (i / 160) * 1.1, r = Math.sqrt(Math.max(0, 1 - z * z)), a = i * 2.39996; dirs.push(new Vector3(r * Math.cos(a), r * Math.sin(a), z)); }
  for (const s of ['L', 'R']) {
    const inv = footMatrix(rest, s).invert(); points[s] = [];
    for (const p of parts.filter((q) => new RegExp(`^(foot|toe\\w+)${s}$`).test(q.key) && !q.deform)) {
      const a = geometries.get(p.part).attributes.position.array, M = inv.clone().multiply(p.matrix), best = dirs.map(() => [-Infinity, null]);
      for (let i = 0; i < a.length; i += 3) { v.set(a[i], a[i + 1], a[i + 2]).applyMatrix4(M); dirs.forEach((d, k) => { const t = d.dot(v); if (t > best[k][0]) best[k] = [t, v.toArray()]; }); }
      const node = p.node === `ankle${s}` ? null : p.node;
      points[s].push({ node, pts: [...new Set(best.map((b) => b[1].join()))].map((t) => new Vector3(...t.split(',').map(Number))), rest: node && inv.clone().multiply(nodeMatrices(rest)[node]) });
    }
  }
  const groups = (pose, s, foot) => {
    const N = nodeMatrices(pose), inv = footMatrix(pose, s).invert();
    return points[s].map((g) => { const M = foot.clone(); if (g.node) M.multiply(inv).multiply(N[g.node]).multiply(g.rest.clone().invert()); return [M, g.pts]; });
  };
  const lowest = (pose, s, foot = footMatrix(pose, s)) => {
    let low = Infinity;
    for (const [{ elements: e }, pts] of groups(pose, s, foot)) for (const q of pts) low = Math.min(low, e[2] * q.x + e[6] * q.y + e[10] * q.z + e[14]);
    return low;
  };
  /** Outermost points of both feet in the world, for the balance check. */
  const feet = (pose) => Object.fromEntries(['L', 'R'].map((s) => {
    const all = groups(pose, s, footMatrix(pose, s)).flatMap(([M, pts]) => pts.map((q) => v.copy(q).applyMatrix4(M).toArray()));
    return [s, { low: Math.min(...all.map((p) => p[2])), points: all }];
  }));
  return { lowest, feet, ground: Math.min(lowest(rest, 'L'), lowest(rest, 'R')) };
}
