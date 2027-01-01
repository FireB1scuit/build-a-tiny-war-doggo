import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'fflate';
import { designs, index, store, surface } from '../tools/node-panels.mjs';
import { manifest } from '../tools/node-meshes.mjs';
import { alike, mirrorDesign, SLOT_IDS, SLOTS, spotOk } from '../src/armour/designs.js';
import { artKey, newGear, newSymbol } from '../src/armour/design.js';
import { MAX_CARVE } from '../src/armour/panel.js';
import { display, joined, massOf, spotParts } from '../src/armour/jobs.js';
import { ornament, ornamentsOn, SPOTS } from '../src/armour/slots.js';
import { assemble, defaultBuild, restPose } from '../src/rig.js';
import { unpackGear } from '../src/art/gearfile.js';
import { GEAR, gearInfo } from '../src/art/gear.js';
import { ART_PX, makeField, MASK_N } from '../src/armour/relief.js';

const ONE_EACH = [...new Map(SLOT_IDS.map((s) => [SLOTS[s].panel, s])).values()], plain = (slot) => designs.of({}, slot);
/** Every edge is shared by two triangles facing the same way round. */
function openEdges({ indices: I }) { const e = new Map(); for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + ((k + 1) % 3)], q = a < b ? a * 4194304 + b : b * 4194304 + a; e.set(q, (e.get(q) ?? 0) + (a < b ? 1 : -1)); } return [...e.values()].filter((v) => v).length; }
const sound = (parts, where) => { for (const p of parts) { assert.equal(openEdges(p), 0, `${where}: gaps`); assert.ok(massOf(p)[0] > 0, `${where}: inside out`); assert.ok(p.positions.every(Number.isFinite), `${where}: bad point`); } };
const disc = (() => { const alpha = new Uint8Array(MASK_N ** 2); for (let y = 0; y < MASK_N; y++) for (let x = 0; x < MASK_N; x++) if (Math.hypot(x - MASK_N / 2, y - MASK_N / 2) < ART_PX / 2) alpha[y * MASK_N + x] = 255; return makeField({ alpha }); })();
const gear = async (...names) => new Map(await Promise.all(names.map(async (n) => [`gear:${n}`, makeField(await unpackGear(readFileSync(new URL(`../public/gear/${n}.bin`, import.meta.url))))])));

test('every panel is a closed solid, plain and with the kit decoration', async () => {
  for (const slot of ONE_EACH) { sound(await surface(slot, plain(slot)), `${slot} plain`); sound(await surface(slot, designs.kit(slot), { quality: 'draft' }), `${slot} kit`); }
  sound(await surface('shinR', designs.kit('shinR', 'shinEagle'), { quality: 'draft', mirrored: true }), 'eagle shin');
});

test('the kit decoration stands where it stood: higher than the plain plate, and only there', async () => {
  for (const [slot, name] of [['shinL', 'shin/cross'], ['pelvis', 'groin/cog'], ['carapace', 'carapace/eagle'], ['thighL', 'thigh/fleur'], ['toeMidL', 'toeMid/sword']]) {
    const [a] = await surface(slot, plain(slot)), [b] = await surface(slot, designs.kit(slot), { quality: 'draft' }); assert.ok(massOf(b)[0] > massOf(a)[0] * 1.02, `${slot} gained nothing`);
    const d = designs.kit(slot), { u, v } = index[SLOTS[slot].panel].pieces.find((q) => `${SLOTS[slot].panel}/${q.id}` === name), s = d.symbols.find((x) => x.art.name === name); assert.deepEqual([s.x, s.y], [u, v]);
  }
});

test('a busy design on every panel stays closed, and reaches no deeper than the plain plate', async () => {
  const fields = new Map([['icon:x', disc], ...await gear('honour-skull', 'run-chain', 'anchor')]), styles = [['scales', 'bevel', 'rivets', 'teeth'], ['cracks', 'stepped', 'hazard', 'scallop'], ['studs', 'chain', 'none', 'straight'], ['hex', 'double', 'icon', 'crenel'], ['icon', 'channel', 'meander', 'straight']];
  for (const [i, slot] of ONE_EACH.entries()) {
    const base = plain(slot), k = designs.scale(slot), [a, b, c, d] = designs.box(slot), [pattern, profile, detail, edge] = styles[i % styles.length], icon = { kind: 'icon', name: 'x' }, at = { x: (a + b) / 2, y: (c + d) / 2 };
    const design = { ...base, surface: { ...base.surface, pattern, art: icon, height: i % 2 ? -3 : 0.4, scratches: 12, dents: 4, bullets: 3, chips: 6, wearDepth: MAX_CARVE }, edges: { top: 1, bottom: 2, left: 1, right: 2, inner: 1 }, trims: [{ ...base.trims[0], profile, detail, edge, detailArt: icon }, { ...base.trims[1], profile: 'kit' }], rivets: [{ u: at.x + 2, v: at.y, r: 0.5, h: 0.4 }],
      symbols: [newSymbol(icon, { ...at, size: Math.min(b - a, d - c) / 2, relief: 'chisel', plate: 'shield' }), newGear({ kind: 'gear', name: 'honour-skull' }, k, at), newGear({ kind: 'gear', name: 'run-chain' }, k, at)] };
    const parts = await surface(slot, design, { quality: 'draft', fields, mirrored: !!(i % 2) }); sound(parts, slot); assert.ok(parts.length >= 2, `${slot} has no accessories`);
    const { panel } = await store.load(SLOTS[slot].panel), deep = (P) => { let low = 0; for (let q = 0; q < P.length; q += 3) { const [u, v, r] = panel.F.to(P[q], P[q + 1], P[q + 2]); low = Math.min(low, r - panel.radius(u, v)); } return low; };
    const was = deep((await surface(slot, base, { quality: 'draft', mirrored: !!(i % 2) }))[0].positions), now = deep(parts[0].positions); assert.ok(now > was - 0.1, `${slot} reaches ${now.toFixed(2)} mm in, the plain plate ${was.toFixed(2)}`);
  }
});

test('designs survive saving and links, and a whole kit original still fits in a link', () => {
  const kit = designs.kitAll({ shinR: 'shinEagle' }), tidy = (d) => JSON.stringify(d, (k, v) => (k === 'id' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
  for (const brief of [false, true]) { const back = designs.unpack(JSON.parse(JSON.stringify(designs.pack(kit, brief)))); for (const s of SLOT_IDS) assert.equal(tidy(back[s]), tidy(kit[s]), s); }
  assert.ok(deflateSync(new TextEncoder().encode(JSON.stringify(designs.pack(kit, true)))).length < 1500); assert.deepEqual(designs.pack({}), {});
  const again = designs.unpack(designs.pack(kit, true)); assert.deepEqual(designs.pack(again, true), designs.pack(kit, true)); assert.ok(alike(designs.across('thighL', again.thighL), again.thighR)); // matching sides stay matched
  const odd = designs.unpack({ shinL: { surface: { size: 'big', pattern: 7 }, trims: 3, rivets: [[1, 2], 'x', [1, 2, 0.5, 0.3]], symbols: [null, { art: { kind: 'kit', name: 'no/such' } }, { art: { kind: 'icon', name: 'wolf-head' }, x: NaN }] }, nowhere: {} });
  assert.deepEqual(Object.keys(odd), ['shinL']); assert.equal(odd.shinL.surface.size, plain('shinL').surface.size); assert.equal(odd.shinL.rivets.length, 1); assert.equal(odd.shinL.symbols.length, 1); assert.equal(odd.shinL.symbols[0].x, 0);
});

test('left and right panels match', () => {
  const d = { ...plain('cheekL'), rivets: [{ u: 2, v: 3, r: 1, h: 1 }] }; assert.equal(designs.across('cheekL', d).rivets[0].u, -2); assert.equal(designs.across('shinL', d), d); assert.equal(JSON.stringify(mirrorDesign(mirrorDesign(designs.kit('cheekL')))), JSON.stringify(designs.kit('cheekL')));
  const robot = assemble({ ...defaultBuild(), weaponL: 'volkite', weaponR: 'volkite' }, restPose()); assert.deepEqual(robot.parts.filter((p) => p.slot).map((p) => p.slot).sort(), [...SLOT_IDS].sort());
});

test('loose ornaments can be left off, put back, or swapped for an accessory', async () => {
  for (const { on } of Object.values(SPOTS)) for (const [mesh] of on) { assert.ok(manifest[mesh]?.anchors.length, mesh); assert.ok(ornamentsOn(mesh.split('~')[0], ornament(mesh).half).some((o) => o.mesh === mesh)); }
  const fields = await gear('honour-skull'); for (const { on } of Object.values(SPOTS)) for (const [mesh] of on) { const host = manifest[mesh.split('~')[0]], made = spotParts({ anchors: manifest[mesh].anchors, how: ornament(mesh), middle: host.min.map((v, k) => (v + host.max[k]) / 2), name: 'honour-skull', mirrored: false, quality: 'fine' }, fields); assert.equal(made.length, manifest[mesh].anchors.length); sound(made, mesh); }
  const bare = assemble(defaultBuild(), restPose()).parts; assert.equal(bare.filter((p) => p.spot).length, 0); assert.ok(assemble({ ...defaultBuild(), toeSkulls: 'honour-skull' }, restPose()).parts.some((p) => p.part === 'middle-toe-mid~skull=honour-skull!'));
  assert.ok(spotOk('kit') && spotOk('honour-skull') && !spotOk('run-chain') && !spotOk('nope'));
});

test('every accessory has its sculpt, and screen meshes know which one was clicked', async () => {
  for (const g of GEAR) assert.ok(readFileSync(new URL(`../public/gear/${g.name}.bin`, import.meta.url)).length > 100, g.name); assert.ok(gearInfo('anchor'));
  const s = newGear({ kind: 'gear', name: 'honour-skull' }, 2), d = { ...plain('shinL'), symbols: [s] }, parts = await surface('shinL', d, { quality: 'draft', fields: await gear('honour-skull') }), m = display(parts);
  assert.deepEqual(m.groups.map((g) => g.id), [null, s.id]); assert.equal(m.index.length, joined(parts).indices.length); assert.equal(m.position.length / 3, m.zone.length / 4); assert.equal(artKey(s.art), 'gear:honour-skull');
});
