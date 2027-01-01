// Groups assembled parts into the separate pieces that come off the printer.
const both = (...k) => k.flatMap((x) => [`${x}L`, `${x}R`]);

export const CUT_GROUPS = [
  { label: 'Main joints', cuts: [
    { id: 'neck', label: 'Head', keys: ['neck'] },
    { id: 'weapons', label: 'Weapons', keys: both('weapon') },
    { id: 'waist', label: 'Torso from legs', keys: ['waist'] },
    { id: 'shoulders', label: 'Arm mounts', keys: both('shoulder') },
  ] },
  { label: 'Armour', cuts: [
    { id: 'carapace', label: 'Carapace', keys: ['carapace'] },
    { id: 'reactors', label: 'Reactor housings', keys: both('reactor') },
    { id: 'plates', label: 'Shin plates', keys: both('plate') },
  ] },
  { label: 'Legs', cuts: [
    { id: 'hips', label: 'Hips', keys: both('hip') },
    { id: 'knees', label: 'Upper knees', keys: both('knee') },
    { id: 'shins', label: 'Lower knees', keys: both('shin') },
    { id: 'ankles', label: 'Ankles', keys: both('ankle') },
    { id: 'toes', label: 'Toes', keys: both('toes') },
    { id: 'pistons', label: 'Pistons', keys: ['pistons'] },
  ] },
  { label: 'Details', cuts: [{ id: 'cables', label: 'Neck cables', keys: ['cables'] }] },
];
export const CUTS = Object.fromEntries(CUT_GROUPS.flatMap((g) => g.cuts.map((c) => [c.id, c])));

const SUB = ['neck', 'weapons', 'waist'], ARMOUR = ['carapace', 'reactors', 'plates'];
export const PRINT_PRESETS = [
  { id: 'one', label: 'One piece', note: 'The whole robot as a single model.', cuts: [] },
  { id: 'sub', label: 'Sub-assemblies', note: 'Legs, torso, head and each weapon.', cuts: SUB },
  { id: 'armour', label: 'Armour separate', note: 'Whole robot in one, armour panels on their own for painting.', cuts: ARMOUR },
  { id: 'both', label: 'Sub-assemblies + armour', note: 'Legs, torso, head, weapons and every armour panel.', cuts: [...SUB, ...ARMOUR] },
  { id: 'kit', label: 'Full kit', note: 'Every joint apart, in your pose, for gluing by hand.', cuts: Object.keys(CUTS) },
];

export function splitPieces({ parts, joins }, cutIds) {
  const cut = new Set(cutIds.flatMap((id) => CUTS[id].keys)), root = new Map(parts.map((p) => [p.key, p.key]));
  const find = (k) => { while (root.get(k) !== k) k = root.get(k); return k; };
  for (const j of joins) {
    const [a, b] = j.between;
    if (!root.has(a) || !root.has(b) || j.cuts.some((c) => cut.has(c))) continue;
    root.set(find(a), find(b));
  }
  const groups = new Map();
  for (const p of parts) { const r = find(p.key); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); }
  const used = new Map();
  // a rear toe bracket on its own overlaps both foot and toe: the loose kit parts glue together without it
  return [...groups.values()].filter((g) => !(g.length === 1 && /^heel[LR]$/.test(g[0].key))).map((g) => {
    const has = (k) => g.some((p) => p.key === k), base = name(g, has), n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return { name: base, index: n, parts: g, keys: new Set(g.map((p) => p.key)) };
  }).map((p) => ({ ...p, name: used.get(p.name) > 1 ? `${p.name} ${p.index}` : p.name }));
}

function name(g, has) {
  if (has('groin') && has('torso')) return 'Warhound';
  if (has('torso')) return 'Torso';
  if (has('groin')) return has('thighL') || has('thighR') ? 'Legs' : 'Pelvis';
  for (const s of ['L', 'R']) {
    const side = s === 'L' ? 'Left' : 'Right';
    if (has(`thigh${s}`)) return has(`lower${s}`) ? `${side} leg` : `${side} upper leg`;
    if (has(`lower${s}`) && has(`foot${s}`)) return `${side} lower leg and foot`;
    if (has(`hipBall${s}`)) return `${side} hip`;
  }
  return g[0].name.replace(' · ', ' ');
}
export const fileName = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
