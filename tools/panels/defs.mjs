// The armour panels that can be customised. Each is measured on a source STL, in that file's own coordinates (mm).
//   part: mesh it belongs to. kind, o, up, out, ref: see src/armour/frame.js. u, v: area looked at.
//   seed: a spot on the plate. bare: spots on plain plate, one for each area fenced off by decoration.
//   within: outline it must stay inside. own: only the solid the seed is on. keep(x, y, z): further limits.
//   studs: rivets too close to a trim to be found, as [u, v, radius].
//   holes: areas left alone (vents find themselves). filled: deep parts of the decoration that are not vents. edge: how sharp a bend ends the plain plate. ridge: how high something must stand to be a trim. wrap: how far down the side its paint goes. share: paint other solids too, if they hold this much of the trim. fold: no paint above this v. gaps: where the plate shows in slots too narrow to be found. trims: a spot on each trim that is a solid of its own. sunk, lift: how far the
//   decoration reaches into the plate, and how high above it to slice off what is fused on.
const shinUp = [0, 10.68, 33.6], shinLen = Math.hypot(...shinUp), shinV = shinUp.map((x) => x / shinLen), shinBack = [0, shinV[2], -shinV[1]];
const shinAt = [690.02, (558.92 + 569.6) / 2, (31.13 - 2.47) / 2].map((c, k) => c + shinBack[k] * 28);
const eagleUp = [0, -0.04, 35.26], eagleLen = Math.hypot(...eagleUp), eagleV = eagleUp.map((x) => x / eagleLen), eagleBack = [0, eagleV[2], -eagleV[1]];
const eagleAt = [555.95, (578.83 + 578.79) / 2, (1.05 + 36.31) / 2].map((c, k) => c + eagleBack[k] * 28);
const oval = (u, v, a, b) => Array.from({ length: 40 }, (_, i) => [u + a * Math.cos((i * Math.PI) / 20), v + b * Math.sin((i * Math.PI) / 20)]);
const reactor = { kind: 'cyl', up: [0, -1, 0], out: [0, 0, 1], ref: 28, v: [-36, 34], own: true, steep: 0.35, within: [[-67.5, -23.9], [-28.9, -33.6], [30, -33.8], [30, 34], [-67.5, 34]] };

export const PANELS = {
  carapace: { wrap: 7, label: 'Carapace', part: 'carapace-armor', stl: 'Carapace Armor x1', kind: 'cyl', o: [620.4, 570, 195], up: [0, 1, 0], out: [0, 0, 1], ref: 46, u: [-95, 95], v: [-72, 74], steep: 0.5,
    seed: [30, -30], bare: [[30, -30], [-30, -30], [0, -40], [10, 66], [-10, 66], [22, 30], [-22, 30], [60, -30], [-60, -30]] },
  shin: { wrap: 7, label: 'Shin plate', part: 'leg-armor', stl: 'Leg Armor 1 x1', kind: 'cyl', o: shinAt, up: shinV, out: shinBack.map((x) => -x), ref: 36, u: [-85, 85], v: [-36, 38], steep: 0.5, edge: 0.03, band: 3, mask: [[[-12, 0], [12, 0], [12, 27], [-12, 27]], [[-10, -26], [10, -26], [10, -3.5], [-10, -3.5]]],
    seed: [40, 0], bare: [[40, 0], [-40, 0], [0, -8]] },
  thigh: { wrap: 2.2, ridge: 0.3, label: 'Thigh plate', part: 'upper-leg-l', stl: 'Upper Leg L x1', kind: 'cyl', o: [691.3, 592, 120], up: [0, 0, 1], out: [0, -1, 0], ref: 18, u: [-36, 36], v: [-24, 26], own: true, steep: 0.5, holes: [[[-36, -1.5], [-32.3, -1.5], [-26.3, 0.5], [-21.8, 4.2], [-19.6, 7.6], [-19, 10], [-18.5, 13.4], [-17.5, 13.9], [-17, 16], [-17, 26], [-36, 26]]],
    seed: [0, 15], bare: [[0, 15], [22, -8], [-22, -8], [3, -15], [-5, -15], [10, -14], [-10, -14]] },
  mid: { ridge: 0.2, label: 'Mid leg plate', part: 'mid-leg-l', stl: 'Mid Leg L x1', kind: 'plane', o: [690.7, 581, 88], up: [0, 0, 1], out: [0, -1, 0], u: [-12, 12], v: [-16, 12], within: [[-11.5, -2.1], [11.5, -2.1], [11.5, 11.8], [-11.5, 11.8]], edge: 0.09,
    seed: [0, 9.5], bare: [[7, 7], [-7, 7], [7, 1], [-7, 1]] },
  midLow: { label: 'Lower mid leg plate', part: 'mid-leg-l', stl: 'Mid Leg L x1', kind: 'plane', o: [690.7, 581, 88], up: [0, 0, 1], out: [0, -1, 0], u: [-10, 10], v: [-12, -2], within: [[-7.4, -10], [8.3, -10], [8.3, -4.1], [-7.4, -4.1]],
    seed: [6, -7], bare: [[6, -7], [-6, -7]] },
  groin: { wrap: 3.4, trims: [[16.7, -2.6]], sunk: 7, label: 'Pelvis plate', part: 'groin', stl: 'Groin x1', kind: 'plane', o: [622.1, 575, 135], up: [0, 0, 1], out: [0, -1, 0], u: [-22, 22], v: [-42, 36], cap: 22, floor: -6,
    seed: [12, -5], bare: [[12, -5], [-12, -5], [0, 5], [9, -25], [-9, -25], [17, 25], [-17, 25], [8, -16], [-8, -16]] },
  toeMid: { ridge: 0.25, label: 'Middle toe', part: 'middle-toe-tip', stl: 'Middle Toe x2', kind: 'cyl', o: [442.56, 514, 101], up: [0, 0, -1], out: [0, 1, 0], ref: 10, u: [-20, 20], v: [-18, 24], edge: 0.12, noise: 0.13, mask: [[[-2.2, -1], [2.2, -1], [2.2, 13], [-2.2, 13]], [[-3.4, 7.8], [3.4, 7.8], [3.4, 13], [-3.4, 13]], [[-6, -4.6], [6, -4.6], [6, 0.2], [-6, 0.2]], [[-3.8, -11.6], [3.8, -11.6], [3.8, -4], [-3.8, -4]], [[-10.8, -14.2], [-7.8, -14.2], [-7.8, -11.8], [-10.8, -11.8]], [[7.8, -14.2], [10.8, -14.2], [10.8, -11.8], [7.8, -11.8]]], fit: { cells: 0.4, stiff: 0.7 },
    within: [[-11.5, -13.8], [11.5, -13.8], [11.5, 9.5], [3.3, 9.5], [3.3, 7.7], [-3.3, 7.7], [-3.3, 9.5], [-11.5, 9.5]], seed: [0, -10], bare: [[0, -12], [5, 0], [-5, 0], [10, 0], [-10, 0]] },
  toeSide: { ridge: 0.25, label: 'Side toe', part: 'side-toe-tip', stl: 'Side Toe x4', kind: 'cyl', o: [438.55, 537.5, 102], up: [0, 0, -1], out: [0, 1, 0], ref: 10, u: [-20, 20], v: [-18, 22], edge: 0.12, noise: 0.13, mask: [[[-2.1, -1], [2.1, -1], [2.1, 12], [-2.1, 12]], [[-3.4, 7], [3.4, 7], [3.4, 12], [-3.4, 12]], [[-5.8, -4.3], [5.8, -4.3], [5.8, 0.2], [-5.8, 0.2]], [[-3.8, -10.4], [3.8, -10.4], [3.8, -3.6], [-3.8, -3.6]], [[-11, -12.8], [-7.8, -12.8], [-7.8, -10.6], [-11, -10.6]], [[7.8, -12.8], [11, -12.8], [11, -10.6], [7.8, -10.6]]], fit: { cells: 0.4, stiff: 0.7 },
    within: [[-12, -12.3], [12, -12.3], [12, 8.4], [3.4, 8.4], [3.4, 6.8], [-3.4, 6.8], [-3.4, 8.4], [-12, 8.4]], seed: [0, -10], bare: [[0, -11], [5, 0], [-5, 0], [10, 0], [-10, 0]] },
  toeRear: { label: 'Rear toe', part: 'rear-toe', stl: 'Rear Toe x2', kind: 'plane', o: [408.3, 595, 85], up: [0, 0, 1], out: [0, 1, 0], u: [-10, 10], v: [-5, 16], edge: 0.03,
    within: [[-6.0, -1.5], [5.7, -1.5], [6.1, 12.9], [-6.8, 12.9]], seed: [0, 4] },
  reactor: { wrap: 0.6, trims: [[-46.5, -26.9]], studs: [[-22.54, -30.78, 1.3], [-7.75, -30.74, 1.3], [12.05, -30.74, 1.3]], lift: 0.25, ridge: 0.35, label: 'Reactor housing', part: 'rear-reactor-l', stl: 'Rear Reactor L x1', ...reactor, o: [662, 630, 203], u: [-88, 30], keep: (x) => x > 640.75,
    seed: [-10, 20], gaps: [[[-12, -14], [7.5, -14], [7.5, -26], [-12, -26]]], bare: [[12, -14], [9.6, -16.5], [-10, 20], [-30, 10], [-45, -10], [0, -25], [14, -26], [10, 8], [-6, -27], [6, 27]], holes: [oval(-0.5, 18.8, 5.3, 6.5)], filled: [[[6, -24], [16, -24], [16, -12], [6, -12]], [[-30, -34], [-20, -34], [-20, -29.5], [-30, -29.5]]] },
  head: { ridge: 0.3, label: 'Brow plate', part: 'head', stl: 'Head x1', kind: 'plane', o: [924, 475, 200], up: [0, 1, 0], out: [0, 0, 1], u: [-26, 26], v: [-14, 32], edge: 0.1, steep: 0.25, fit: { cells: 0.4, stiff: 0.8 }, mask: [[[-2.8, 20], [2.8, 20], [2.8, 32], [-2.8, 32]], [[-6.2, 16.3], [6.2, 16.3], [6.2, 24], [-6.2, 24]], [[-3, 12], [3, 12], [3, 17], [-3, 17]], [[-1.8, 8.3], [1.8, 8.3], [1.8, 12], [-1.8, 12]], [[-13.4, -10], [-6.8, -10], [-6.8, -6.2], [-13.4, -6.2]], [[6.8, -10], [13.4, -10], [13.4, -6.2], [6.8, -6.2]]],
    within: [[-19.8, 30], [19.8, 30], [19.8, 17], [13, -9.3], [-13, -9.3], [-19.8, 17]], seed: [0, 0], bare: [[0, 0], [-12, 12], [12, 12], [4, 22], [-4, 22]] },
  cheek: { wrap: 1.9, share: 0.3, fold: 9.5, ridge: 0.25, label: 'Cheek plate', part: 'head', stl: 'Head x1', kind: 'plane', o: [948, 478, 188], up: [0, -0.25, 1], out: [1, -0.35, 0.2], u: [-34, 34], v: [-26, 26], own: true, holes: [[[5, 3], [13.1, -18.3], [34, -18], [34, 26], [5, 26]]], within: [[-34, -26], [34, -26], [34, 9.8], [-34, 9.8]], seed: [0, -4] },
  volkite: { wrap: 0.3, ridge: 0.2, label: 'Volkite housing', part: 'volkite-fixed', stl: 'Volkite Fixed', kind: 'plane', o: [57, 20, 18], up: [0, 0, 1], out: [1, 0, 0], u: [-4, 46], v: [-6, 20], floor: -6, edge: 0.09, seed: [10, 10] },
};
const other = (d, x, label) => ({ ...d, label, o: [2 * x - d.o[0], d.o[1], d.o[2]], out: [-d.out[0], d.out[1], d.out[2]], u: [-d.u[1], -d.u[0]], seed: [-d.seed[0], d.seed[1]], ...Object.fromEntries(['within'].filter((k) => d[k]).map((k) => [k, d[k].map(([u, v]) => [-u, v])])), ...Object.fromEntries(['holes'].filter((k) => d[k]).map((k) => [k, d[k].map((p) => p.map(([u, v]) => [-u, v]))])) });
PANELS.cheekR = other(PANELS.cheek, 924, 'Right cheek plate'); PANELS.volkiteR = other(PANELS.volkite, 31.642, 'Volkite housing, other side');
PANELS.cheek.label = 'Left cheek plate';
/** Only measured for the decoration on them: the plate underneath is the same as `like`. */
export const TWINS = {
  shinEagle: { like: 'shin', stl: 'Leg Armor 2 x1', o: eagleAt, up: eagleV, out: eagleBack.map((x) => -x) },
};
/** Areas of the original decoration that become pieces of their own: [id, label, outline in (u, v)]. Twins: whatever differs from `like`. */
const box = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
export const ICONS = {
  carapace: [['spine', 'Spine blade', box(-3, 49.5, 3, 69.9)], ['sword', 'Carapace sword', box(-7, -34.5, 7, -6.8)], ['eagle', 'Carapace eagle', box(-28.5, -61.2, 28.5, -44.5)]],
  shin: [['cross', 'Skull cross', box(-12, 0.5, 12, 25.6)], ['fleur', 'Shin fleur', box(-10, -22.9, 10, -3.5)]],
  thigh: [['fleur', 'Thigh fleur', [[-3, 2.1], [3, 2.1], [3, -5.3], [7.8, -5.5], [7.8, -9.6], [2.6, -10], [2.6, -17.5], [-2.6, -17.5], [-2.6, -10], [-7.8, -9.6], [-7.8, -5.5], [-3, -5.3]].reverse()]],
  mid: [['cross', 'Knee cross', box(-7.6, -1.6, 7.6, 9.8)]],
  midLow: [['cog', 'Cog skull', box(-3.3, -10.3, 3.9, -4.2)]],
  groin: [['cog', 'Great cog skull', [[-12.6, 7], [12.6, 7], [12.6, 23], [5, 23], [5, 25.2], [-5, 25.2], [-5, 23], [-12.6, 23]]], ['eagle', 'Winged sword', [[-3.3, -36], [3.3, -36], [3.3, -27], [11, -24], [14, -19], [14, -12.4], [-14, -12.4], [-14, -19], [-11, -24], [-3.3, -27]]]],
  toeMid: [['sword', 'Toe sword', box(-6.1, -11.8, 6.1, 7.9)]],
  toeSide: [['sword', 'Side toe sword', box(-6, -10.7, 6, 7)]],
  head: [['sword', 'Brow sword', box(-6.4, 8.4, 6.4, 30.2)]],
  reactor: [['wing', 'Reactor eagle', [[-12.2, -12.1], [14, -12.1], [16, -14.5], [30, -14.5], [30, -33.5], [14.3, -33.5], [14.3, -27.7], [-12.2, -27.7]]]],
  shinEagle: [['aquila', 'Great aquila', box(-64, -24, 64, 34)]],
};
export const twin = (id) => ({ ...PANELS[TWINS[id].like], ...TWINS[id] });
