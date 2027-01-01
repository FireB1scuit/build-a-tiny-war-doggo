import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Vector3, BufferGeometry, BufferAttribute, Ray, DoubleSide } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { FRONT, fitAnkles, assemble, defaultBuild, restPose, WEAPONS, JOINTS, jointRange, solveLeg, footMatrix, bodyMatrix, nodeMatrices } from '../src/rig.js';
import { splitPieces, PRINT_PRESETS, CUTS } from '../src/pieces.js';
import { findClashes } from '../src/clash.js';
import { toeAngles, outlineLow, restOnMat, MAT } from '../src/toes.js';
import { pistonClips, TOE_SOLID } from '../tools/piston-clip.mjs';
import { weigh, balance } from '../src/balance.js';
import { pieceToStl, pinsFor } from '../src/stl.js';
import { POSES, makePose, mirrorPose } from '../src/poses.js';
import { readMesh, manifest } from '../tools/node-meshes.mjs';
import { kitSpots } from '../src/armour/designs.js';
import { plainArmour } from '../tools/node-panels.mjs';

const cache = new Map(), surfaces = await plainArmour(); // armour surfaces are built, not stored
const mesh = (id) => {
  if (!cache.has(id)) {
    const m = surfaces.get(id) ?? readMesh(id), g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(m.positions, 3)); g.setIndex(new BufferAttribute(m.indices.slice(), 1));
    cache.set(id, { ...m, bvh: new MeshBVH(g), geo: g });
  }
  return cache.get(id);
};
const DIR = new Vector3(0.371, 0.593, 0.715).normalize();
function inside(p, world) {
  const q = world.clone().applyMatrix4(p.matrix.clone().invert()); let w = 0;
  for (const h of mesh(p.part).bvh.raycast(new Ray(q, DIR), DoubleSide)) w += h.face.normal.dot(DIR) > 0 ? 1 : -1;
  return w > 0;
}
const poses = { rest: restPose(), bent: { ...restPose(), 'legL.hip': 35, 'legL.knee': 30, 'legL.shin': -20, 'legL.splay': -10, 'legR.splay': -15, 'legR.twist': 10, 'legR.hip': -15, 'legR.shin': 25, waist: 30, 'head.yaw': 10, 'armL.pitch': 10, 'armR.yaw': -10 } };

test('uses the quantities printed on the kit', () => {
  const n = {}; for (const p of assemble({ ...defaultBuild(), ...kitSpots() }, restPose()).parts) if (p.split !== 'rod' || p.spot) n[p.part] = (n[p.part] ?? 0) + 1;
  const sources = new Set(Object.values(manifest).map((m) => m.source));
  for (const [id, m] of Object.entries(manifest)) { const x = / x(\d+)\.stl$/.exec(m.source); if (x && id !== 'plasma-cylinder') assert.equal(n[id], +x[1] * (/Leg Armor 1/.test(m.source) || (/ L x1/.test(m.source) && !sources.has(m.source.replace(' L x1', ' R x1'))) ? 2 : 1), `${id} of ${m.source}`); } // one armour shape serves both sides
  assert.equal(assemble({ ...defaultBuild(), weaponL: 'plasma', weaponR: 'plasma' }, restPose()).parts.filter((p) => p.part === 'plasma-cylinder').length, 4);
});

test('every weapon fits both arms', () => {
  for (const w of Object.keys(WEAPONS)) for (const p of assemble({ ...defaultBuild(), weaponL: w, weaponR: w }, restPose()).parts) assert.ok(manifest[p.part] ?? surfaces.get(p.part), p.part);
});

for (const [name, pose] of Object.entries(poses)) test(`hidden pegs bite into both parts (${name} pose)`, () => {
  const bad = [];
  for (const w of Object.keys(WEAPONS)) {
    const { parts, pins } = assemble({ ...defaultBuild(), weaponL: w, weaponR: w }, pose), by = new Map(parts.map((p) => [p.key, p]));
    for (const q of pins) {
      if (w !== 'plasma' && !q.between.some((k) => k.startsWith('weapon'))) continue;
      const along = (t) => q.a.clone().lerp(q.b, t), ts = Array.from({ length: 21 }, (_, i) => i / 20);
      for (const k of q.between) { const p = by.get(k); if (p.deform) continue; if (!ts.some((t) => inside(p, along(t)))) bad.push(`${w}: ${q.between.join(' – ')} misses ${k}`); }
    }
  }
  assert.deepEqual([...new Set(bad)], []);
});

test('parts joined without a peg really overlap', () => {
  const { parts, pins, joins } = assemble({ ...defaultBuild(), weaponL: 'laser', weaponR: 'plasma' }, restPose()), by = new Map(parts.map((p) => [p.key, p]));
  const pinned = new Set(pins.map((q) => q.between.join()));
  const bad = joins.filter((j) => !pinned.has(j.between.join())).filter(({ between: [a, b] }) => {
    const A = by.get(a), B = by.get(b), M = A.matrix.clone().invert().multiply(B.matrix);
    return !mesh(A.part).bvh.intersectsGeometry(mesh(B.part).geo, M);
  });
  assert.deepEqual(bad.map((j) => j.between.join(' – ')), []);
});

test('print presets give the promised pieces', () => {
  const r = assemble(defaultBuild(), restPose()), names = (id) => splitPieces(r, PRINT_PRESETS.find((p) => p.id === id).cuts).map((p) => p.name).sort();
  assert.deepEqual(names('one'), ['Warhound']);
  assert.deepEqual(names('sub'), ['Head', 'Left weapon Vulcan Mega-Bolter', 'Legs', 'Right weapon Plasma Blastgun', 'Torso']);
  assert.deepEqual(names('armour'), ['Carapace', 'Left reactor', 'Left shin armour', 'Right reactor', 'Right shin armour', 'Warhound']);
  assert.equal(names('both').length, 10);
});

test('STL output is the right way out, on the bed and to scale', () => {
  const r = assemble(defaultBuild(), restPose()), cuts = PRINT_PRESETS.find((p) => p.id === 'sub').cuts, keys = new Set(cuts.flatMap((c) => CUTS[c].keys));
  for (const piece of splitPieces(r, cuts)) {
    const pins = pinsFor(piece, r.pins, keys), m = new Map(piece.parts.map((p) => [p.part, mesh(p.part)]));
    const { bytes, triangles, size } = pieceToStl(piece, pins, m, { scale: 2 }), v = new DataView(bytes.buffer, bytes.byteOffset);
    assert.equal(bytes.length, 84 + triangles * 50); assert.equal(v.getUint32(80, true), triangles);
    let vol = 0, low = Infinity;
    for (let t = 0, o = 84; t < triangles; t++, o += 50) {
      const p = [0, 1, 2].map((k) => [0, 4, 8].map((d) => v.getFloat32(o + 12 + k * 12 + d, true)));
      vol += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6;
      low = Math.min(low, p[0][2], p[1][2], p[2][2]);
    }
    assert.ok(vol > 1000, `${piece.name} volume ${vol}`); assert.ok(Math.abs(low) < 1e-3); assert.ok(size.z > 20);
  }
});

test('mirrored parts keep outward faces', () => {
  for (const p of assemble(defaultBuild(), restPose()).parts.filter((q) => q.matrix.determinant() < 0)) assert.match(p.key, /R$/);
});

test('IK reaches reachable targets and never leaves the limits', () => {
  const build = defaultBuild();
  let worst = 0, seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const s of ['L', 'R']) for (let i = 0; i < 60; i++) {
    const from = restPose(), goal = restPose();
    for (const k of ['hip', 'splay', 'twist', 'knee', 'shin', 'anklePitch', 'ankleRoll', 'ankleYaw']) { const r = jointRange(`leg${s}.${k}`, build); goal[`leg${s}.${k}`] = r.min + (0.15 + 0.7 * rnd()) * (r.max - r.min); }
    goal['body.yaw'] = from['body.yaw'] = 20;
    const { pose, error } = solveLeg(from, s, footMatrix(goal, s), { build }); worst = Math.max(worst, error);
    for (const j of JOINTS) { const r = jointRange(j.id, build); assert.ok(pose[j.id] >= r.min - 1e-6 && pose[j.id] <= r.max + 1e-6, j.id); }
  }
  assert.ok(worst < 1, `worst miss ${worst.toFixed(2)} mm`);
  const far = footMatrix(restPose(), 'L').premultiply(new Matrix4().makeTranslation(0, -400, 0));
  const r = solveLeg(restPose(), 'L', far, { build });
  assert.ok(r.error > 50); for (const j of JOINTS) { const l = jointRange(j.id, build); assert.ok(r.pose[j.id] >= l.min - 1e-6 && r.pose[j.id] <= l.max + 1e-6); }
});

test('legs mirror each other', () => {
  const p = { ...restPose(), 'legL.hip': 20, 'legR.hip': 20, 'legL.splay': -8, 'legR.splay': -8, 'legL.twist': 5, 'legR.twist': 5 };
  const a = new Vector3().setFromMatrixPosition(footMatrix(p, 'L')), b = new Vector3().setFromMatrixPosition(footMatrix(p, 'R'));
  assert.ok(Math.abs(a.x + b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9);
  assert.ok(bodyMatrix(p).equals(new Matrix4()));
});

test('ready-made poses put the toes flat on the mat and clear every part, for every weapon', () => {
  for (const { id } of POSES) for (const w of Object.keys(WEAPONS)) {
    const build = { ...defaultBuild(), weaponL: w, weaponR: w }, p = makePose(id, build);
    assert.ok(p.miss < 1, `${id} misses by ${p.miss.toFixed(2)} mm`);
    const N = nodeMatrices(p), low = Math.min(...['L', 'R'].map((s) => outlineLow(p, s, footMatrix(p, s))));
    assert.ok(Math.abs(low - MAT) < 0.3, `${id} stands ${(low - MAT).toFixed(2)} mm off the mat`);
    for (const s of ['L', 'R']) {
      if (outlineLow(p, s, footMatrix(p, s)) > MAT + 0.5) continue; // raised foot
      for (const k of ['toeIn', 'toeMid', 'toeOut']) { const t = Math.asin(new Vector3(0, -1, 0).transformDirection(N[`${k}Tip${s}`]).z) * 57.3; assert.ok(Math.abs(t) < 2, `${id} ${s} ${k} tip tilts ${t.toFixed(1)} deg`); }
    }
    assert.deepEqual(pistonClips(assemble(build, p).parts, 1).map((c) => `${id}: ${c.piston} into ${c.part} ${c.depth.toFixed(1)}`), []);
    for (const s of ['L', 'R']) {
      assert.ok(p[`leg${s}.knee`] > 18 && p[`leg${s}.hip`] < -5, `${id} ${s} leg is too straight: hip ${p[`leg${s}.hip`].toFixed(0)}, knee ${p[`leg${s}.knee`].toFixed(0)}`);
    }
    const hit = findClashes(assemble(build, p).parts, (q) => mesh(q.part).geo);
    assert.deepEqual(hit.map(([a, b]) => `${id} with ${w}: ${a.key} hits ${b.key}`), []);
    for (const [k, v] of Object.entries(mirrorPose(mirrorPose(p, build), build))) assert.ok(Math.abs(v - p[k]) < 40, k);
  }
});

test('the rear toe bracket is on the foot, and left out only when toes print separately', () => {
  const robot = assemble(defaultBuild(), makePose('stand', defaultBuild()));
  const keys = (cuts) => splitPieces(robot, cuts).flatMap((p) => p.parts.map((q) => q.key));
  assert.ok(keys([]).includes('heelL') && keys([]).includes('heelR'));
  assert.equal(keys([]).length, robot.parts.length);
  assert.deepEqual(robot.parts.map((p) => p.key).filter((k) => !keys(['toes']).includes(k)), ['heelL', 'heelR']);
});

test('front toes bend at two joints and the rear toe at one, with their pistons following', () => {
  const build = defaultBuild(), at = (pose, key) => assemble(build, pose).parts.find((p) => p.key === key), moved = (pose, key) => !at(pose, key).matrix.equals(at(restPose(), key).matrix);
  for (const k of ['toeIn', 'toeMid', 'toeOut']) for (const s of ['L', 'R']) {
    const root = { ...restPose(), [`leg${s}.${k}`]: 15 }, tip = { ...restPose(), [`leg${s}.${k}Tip`]: 15 };
    assert.ok(!moved(root, `${k}Base${s}`) && moved(root, k + s) && moved(root, `${k}Tip${s}`) && moved(root, `${k}Struts${s}`));
    assert.ok(!moved(tip, k + s) && moved(tip, `${k}Tip${s}`) && moved(tip, `${k}Piston${s}`));
  }
  assert.ok(moved({ ...restPose(), 'legL.toeRear': 10 }, 'toeRearL'));
  for (const j of JOINTS.filter((x) => /toe/.test(x.id))) for (const v of [jointRange(j.id, build).min, jointRange(j.id, build).max]) {
    for (const p of assemble(build, { ...restPose(), [j.id]: v }).parts) if (p.piston && /^toe/.test(p.key)) assert.ok(p.piston.length >= p.piston.min - 1e-6, `${j.id} ${v}: ${p.key} bottoms out`);
  }
});

test('balance check knows what stands and what falls', () => {
  const square = [[-10, -10], [10, -10], [10, 10], [-10, 10], [0, 0]];
  const mid = balance(new Vector3(0, 0, 100), square, 0), front = balance(new Vector3(0, -14, 100), square, 0);
  assert.equal(mid.area.length, 4); assert.ok(Math.abs(mid.margin - 10) < 1e-9 && mid.verdict === 'stands');
  assert.ok(Math.abs(front.margin + 4) < 1e-9 && front.verdict === 'falls' && front.towards === 'forwards');
  assert.equal(balance(new Vector3(12, 0, 100), square, 0).towards, 'to its left');
  const build = defaultBuild(), { centre, volume } = weigh(assemble(build, restPose()).parts, (id) => manifest[id]?.mass);
  assert.ok(Math.abs(centre.x) < 10 && centre.z > 0 && volume > 1e6 && volume < 2.5e6, `${centre.toArray()} ${volume}`);
});

test('pistons never run through a part anywhere in the legs\' range', () => {
  const build = defaultBuild(); let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), bad = new Set();
  for (let i = 0; i < 250; i++) {
    const p = restPose(); for (const k of ['hip', 'splay', 'twist', 'knee', 'shin', 'anklePitch', 'ankleRoll', 'ankleYaw']) for (const s of ['L', 'R']) { const r = jointRange(`leg${s}.${k}`, build); p[`leg${s}.${k}`] = r.min + rnd() * (r.max - r.min); }
    // the other leg can be anywhere here; legs running into each other is the clash check's job
    // (and the same goes for a shin kicked up into the body)
    for (const c of pistonClips(assemble(build, fitAnkles(p, build)).parts, 1.2)) if (!(/^(ankle|toe)/.test(c.piston) && /^(torso|groin)$/.test(c.part)) && (!/[LR]$/.test(c.part) || c.part.at(-1) === c.piston.at(-1))) bad.add(`${c.piston} into ${c.part} ${c.depth.toFixed(1)}`);
  }
  assert.deepEqual([...bad], []);
});

test('piston rods stay centred in their tubes', () => {
  const at = (m, v) => new Vector3(...v).applyMatrix4(m), off = (p, a, d) => p.clone().sub(a).cross(d).length();
  const tubes = { thigh: [[691.37, 603.32, 118], [691.37, 602.2, 104]], mid: [[690.74, 582.62, 76.5], [690.74, 582.9, 63.3]] };
  for (const pose of [restPose(), { ...restPose(), 'legL.knee': 60, 'legL.shin': -35, 'legL.splay': -15, 'legL.twist': 10, 'legL.anklePitch': -15, 'legL.ankleRoll': 8 }]) {
    const by = new Map(assemble(defaultBuild(), pose).parts.map((p) => [p.key, p]));
    for (const [rod, tube, rods] of [['thighPistonL', 'thigh', [[613.83, 679.7, 0], [613.83, 679.7, 16]]], ['kneePistonL', 'mid', [[391.73, 531.5, 21.35], [391.73, 547, 21.35]]]]) {
      const M = by.get(`${tube}TubeL`).matrix, a = at(M, tubes[tube][0]), d = at(M, tubes[tube][1]).sub(a).normalize();
      for (const r of rods) assert.ok(off(at(by.get(rod).matrix, r), a, d) < 0.15, `${rod} is off centre by ${off(at(by.get(rod).matrix, r), a, d).toFixed(2)} mm`);
    }
    for (const [name, n, tubeAxis, rodAxis] of [['hipPiston', 3, [367.83, 110.81], [367.822, 109.894]], ['anklePiston', 5, [363.366, 96.564], [363.366, 95.638]]]) for (let i = 0; i < n; i++) {
      const T = by.get(`${name}${i}tL`).matrix, R = by.get(`${name}${i}rL`).matrix, a = at(T, [tubeAxis[0], 560, tubeAxis[1]]), d = at(T, [tubeAxis[0], 540, tubeAxis[1]]).sub(a).normalize();
      for (const y of [520, 535]) { const o = off(at(R, [rodAxis[0], y, rodAxis[1]]), a, d); assert.ok(o < 0.15, `${name}${i} is off centre by ${o.toFixed(2)} mm`); }
    }
  }
});

test('toe pistons keep both end blocks on their hinges, never jam and never sink out of sight', () => {
  const build = defaultBuild(), at = (pose) => new Map(assemble(build, { ...restPose(), ...pose }).parts.map((p) => [p.key, p]));
  const sunk = (by) => new Map(pistonClips([...by.values()], 0, /^toe.*L$/, TOE_SOLID).map((c) => [`${c.piston} in ${c.part}`, c.depth])), rest = sunk(at({}));
  for (const [k, kit] of [['toeMid', FRONT.middle], ['toeIn', FRONT.side], ['toeOut', FRONT.side]]) {
    const a = jointRange(`legL.${k}`, build), t = jointRange(`legL.${k}Tip`, build);
    for (const toe of [a.min, 0, a.max / 2, a.max]) for (const tip of [t.min, 0, t.max]) {
      const by = at({ [`legL.${k}`]: toe, [`legL.${k}Tip`]: tip }), where = `${k} ${toe}/${tip}`;
      for (const [name, from, to, kind] of [['Struts', `${k}BaseL`, `${k}L`, 'struts'], ['Piston', `${k}L`, `${k}TipL`, 'piston']]) {
        const p = by.get(`${k}${name}L`), { a: A, b: E, seat = E } = kit[kind];
        assert.ok(A.clone().applyMatrix4(p.matrix).distanceTo(A.clone().applyMatrix4(by.get(from).matrix)) < 0.01, `${where}: ${name} leaves its rear hinge`);
        const front = E.clone(); p.deform(front);
        assert.ok(front.applyMatrix4(p.matrix).distanceTo(seat.clone().applyMatrix4(by.get(to).matrix)) < 0.01, `${where}: ${name} leaves its front hinge`);
        assert.ok(p.piston.length >= p.piston.min - 0.05, `${where}: ${name} jams at ${p.piston.length.toFixed(1)} mm`);
      }
      for (const [pair, depth] of sunk(by)) assert.ok(depth - (rest.get(pair) ?? 0) < 1.2, `${where}: ${pair} by ${depth.toFixed(1)} mm`);
    }
  }
});

test('toes settle on the mat, follow a tilted foot and curl when lifted', () => {
  const build = defaultBuild(), flat = footMatrix(restPose(), 'L'), low = (foot) => outlineLow({ ...restPose(), ...toeAngles(foot, 'L', build) }, 'L', foot) - MAT;
  assert.ok(Math.abs(low(flat)) < 0.05);
  for (const deg of [-8, 6, 15, 25]) { const foot = restOnMat(flat.clone().multiply(new Matrix4().makeRotationX(deg / 57.3)), 'L', restPose(), build, (q, f) => outlineLow(q, 'L', f)); assert.ok(Math.abs(low(foot)) < 0.05, `${deg}: ${low(foot)}`); }
  let last = toeAngles(flat, 'L', build);
  for (let z = 0.5; z < 60; z += 0.5) { const now = toeAngles(new Matrix4().makeTranslation(0, 0, z).multiply(flat), 'L', build); for (const k in now) assert.ok(Math.abs(now[k] - last[k]) < 6, `${k} jumps at ${z} mm`); last = now; }
  assert.ok(last['legL.toeMidTip'] > 10 && last['legL.toeMid'] > 5);
});
