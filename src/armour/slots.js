// Where armour panels and loose ornaments sit on the robot.
const side = (s) => (s === 'L' ? 'Left' : 'Right');
/** Panels on each part: (key of the assembled part, L or R) → [slot, panel, name]. A slot is one panel of this robot. */
const ON = {
  'carapace-armor': () => [['carapace', 'carapace', 'Carapace']],
  head: () => [['brow', 'head', 'Brow plate'], ['cheekL', 'cheek', 'Left cheek'], ['cheekR', 'cheekR', 'Right cheek']],
  groin: () => [['pelvis', 'groin', 'Pelvis plate']],
  'rear-reactor-l': (k, s) => [[`reactor${s}`, 'reactor', `${side(s)} reactor`]],
  'leg-armor': (k, s) => [[`shin${s}`, 'shin', `${side(s)} shin`]],
  'upper-leg-l': (k, s) => [[`thigh${s}`, 'thigh', `${side(s)} thigh`]],
  'mid-leg-l': (k, s) => [[`mid${s}`, 'mid', `${side(s)} knee`], [`midLow${s}`, 'midLow', `${side(s)} knee, lower strip`]],
  'middle-toe-tip': (k, s) => [[`toeMid${s}`, 'toeMid', `${side(s)} middle toe`]],
  'side-toe-tip': (k, s) => { const t = k.slice(0, -4); return [[t + s, 'toeSide', `${side(s)} ${t === 'toeIn' ? 'inner' : 'outer'} toe`]]; },
  'rear-toe': (k, s) => [[`toeRear${s}`, 'toeRear', `${side(s)} rear toe`]],
  'volkite-fixed': (k, s) => [[`gun${s}`, 'volkite', `${side(s)} weapon housing`], [`gunBack${s}`, 'volkiteR', `${side(s)} weapon housing, other side`]],
};
export const slotsOn = (part, key) => ON[part]?.(key, /([LR])\d*$/.exec(key)?.[1]) ?? [];
/** The list in the Armour tab, in reading order. */
export const SLOT_GROUPS = [
  ['Body', ['carapace', 'brow', 'cheekL', 'cheekR', 'pelvis', 'reactorL', 'reactorR']],
  ['Legs', ['L', 'R'].flatMap((s) => [`thigh${s}`, `mid${s}`, `midLow${s}`, `shin${s}`])],
  ['Toes', ['L', 'R'].flatMap((s) => [`toeMid${s}`, `toeIn${s}`, `toeOut${s}`, `toeRear${s}`])],
  ['Weapons', ['L', 'R'].flatMap((s) => [`gun${s}`, `gunBack${s}`])],
];
/** The same panel on the other side of the robot, if it has one. */
export const otherSide = (slot) => (/[LR]$/.test(slot) ? slot.slice(0, -1) + (slot.endsWith('L') ? 'R' : 'L') : null);

/**
 * Loose ornaments of the kit: [mesh, half of a two-ended piston it is on]. Each belongs to a spot the user can leave
 * bare, give its original back, or fill with an accessory. n, up: how an accessory there faces, in the part's own file.
 */
export const SPOTS = {
  pelvisSkulls: { label: 'Skulls on the pelvis back', on: [['groin~skull', { n: [0, 1, 0], up: [0, 0, 1] }]] },
  hipSkulls: { label: 'Skulls on the hip pistons', on: [['hip-piston~skull', { half: 'rod', n: [-1, 0, 0], up: [0, 1, 0] }]] },
  hipCogs: { label: 'Cogs on the hip pistons', on: [['hip-piston~cog', { half: 'tube', n: [-1, 0, 0], up: [0, 1, 0] }]] },
  hipPlates: { label: 'Scroll plates on the hip pistons', on: [['hip-piston~plate', { half: 'tube', n: [-1, 0, 0], up: [0, 1, 0] }]] },
  ankleSkulls: { label: 'Skulls on the ankle pistons', on: [['leg-piston~skull', { half: 'rod', n: [-1, 0, 0], up: [0, 1, 0] }]] },
  ankleCogs: { label: 'Cogs on the ankle pistons', on: [['leg-piston~cog', { half: 'tube', n: [-1, 0, 0], up: [0, 1, 0] }]] },
  ankleEagles: { label: 'Eagles and scrolls on the ankle pistons', on: [['leg-piston~eagle', { half: 'tube', n: [-1, 0, 0], up: [0, 1, 0] }]] },
  kneePlates: { label: 'Scroll plates on the knee pistons', on: [['mid-leg-l-tube~plate', { n: [0, -1, 0], up: [0, 0, 1] }]] },
  toeSkulls: { label: 'Skulls on the toes', on: ['middle-toe', 'side-toe'].flatMap((t) => ['struts', 'mid', 'piston'].map((p) => [`${t}-${p}~skull`, { n: [0, 1, 0], up: [0, 0, 1] }])) },
  toeEagles: { label: 'Eagles on the toes', on: ['middle-toe', 'side-toe'].map((t) => [`${t}-piston~eagle`, { n: [0, 1, 0], up: [0, 0, 1] }]) },
  gunSkulls: { label: 'Skulls on the weapons', on: [['plasma-cannon~skull', { n: [-1, 0, 0], up: [0, 1, 0] }], ['turbo-laser-body~skull', { n: [0, 0, 0], up: [0, -1, 0] }], ['warhound-mega-bolter-fixed~skull', { n: [0, 0, 0], up: [0, 0, 1] }]] },
  gunScrolls: { label: 'Scrolls on the weapons', on: [['warhound-mega-bolter-fixed~scroll', { n: [0, 0, 0], up: [0, 0, 1] }]] },
};
const byPart = new Map(); for (const [spot, { on }] of Object.entries(SPOTS)) for (const [mesh, how] of on) { const part = mesh.split('~')[0]; byPart.set(part, [...(byPart.get(part) ?? []), { spot, mesh, ...how }]); }
export const ornamentsOn = (part, half) => (byPart.get(part) ?? []).filter((o) => !o.half || o.half === half);
export const ornament = (mesh) => byPart.get(mesh.split('~')[0])?.find((o) => o.mesh === mesh);
