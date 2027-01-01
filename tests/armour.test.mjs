import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'fflate';
import { designs, index, store, surface } from '../tools/node-panels.mjs';
import { manifest } from '../tools/node-meshes.mjs';
import { alike, mirrorDesign, SLOT_IDS, SLOTS, spotOk } from '../src/armour/designs.js';
import { artKey, countOn, newGear, newSymbol, SURFACE } from '../src/armour/design.js';
import { computeHeights } from '../src/armour/heights.js';
import { MAX_CARVE } from '../src/armour/panel.js';
import { display, joined, massOf, spotParts } from '../src/armour/jobs.js';
import { ornament, ornamentsOn, SPOTS } from '../src/armour/slots.js';
import { assemble, defaultBuild, restPose } from '../src/rig.js';
import { unpackGear } from '../src/art/gearfile.js';
import { GEAR, gearInfo } from '../src/art/gear.js';
import { ART_PX, makeField, MASK_N } from '../src/armour/relief.js';

/** Every slot with a shape of its own. */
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

test('the kit decoration is the original sculpt, where it stood, and can be moved, turned, scaled and mirrored', async () => {
  for (const slot of ONE_EACH) {
    const { panel } = await store.load(SLOTS[slot].panel), d = designs.kit(slot), parts = await surface(slot, d, { quality: 'draft' }); assert.equal(parts.length, 1 + d.symbols.length);
    for (const s of d.symbols) {
      const q = index[SLOTS[slot].panel].pieces.find((p) => `${SLOTS[slot].panel}/${p.id}` === s.art.name), m = parts.find((p) => p.id === s.id), [x, y] = [s.x, s.y]; assert.deepEqual([x, y], [q.u, q.v]);
      const box = [Infinity, -Infinity, Infinity, -Infinity], tall = []; for (let i = 0; i < m.positions.length; i += 3) { const [u, v, r] = panel.F.to(...m.positions.subarray(i, i + 3)); box[0] = Math.min(box[0], u); box[1] = Math.max(box[1], u); box[2] = Math.min(box[2], v); box[3] = Math.max(box[3], v); tall.push(r - panel.radius(u, v)); }
      assert.ok(Math.max(...[0, 1].map((k) => Math.abs(box[k] - x))) < q.w * q.step * 0.5 + 1.5 && Math.max(...[2, 3].map((k) => Math.abs(box[k] - y))) < q.t * q.step * 0.5 + 1.5, `${s.art.name} lies elsewhere`); assert.ok(Math.max(...tall) > 0.3, `${s.art.name} is under the plate`);
    }
    if (!d.symbols.length) continue; const moved = { ...d, symbols: d.symbols.map((s) => ({ ...s, x: s.x + 1, y: s.y - 2, rotation: 40, size: s.size * 0.7, height: 0.5, flip: true })) }; sound(await surface(slot, moved, { quality: 'draft', mirrored: true }), `${slot} moved`);
  }
});

test('a busy design on every panel stays closed, and reaches no deeper than the plain plate', async () => {
  const fields = new Map([['icon:x', disc], ...await gear('honour-skull', 'run-chain', 'anchor')]), patterns = ['scales', 'cracks', 'studs', 'hex', 'icon'];
  for (const [i, slot] of ONE_EACH.entries()) {
    const base = plain(slot), k = designs.scale(slot), [a, b, c, d] = designs.box(slot), pattern = patterns[i % patterns.length], icon = { kind: 'icon', name: 'x' }, at = { x: (a + b) / 2, y: (c + d) / 2 };
    const design = { ...base, surface: { ...base.surface, pattern, art: icon, height: i % 2 ? -3 : 0.4, size: 3, scratches: 2, dents: 1, bullets: 1, wearDepth: MAX_CARVE },
      symbols: [newSymbol(icon, { ...at, size: Math.min(b - a, d - c) / 2, relief: 'chisel', plate: 'shield' }), newGear({ kind: 'gear', name: 'honour-skull' }, k, at), newGear({ kind: 'gear', name: 'run-chain' }, k, at)] };
    const parts = await surface(slot, design, { quality: 'draft', fields, mirrored: !!(i % 2) }); sound(parts, slot); assert.ok(parts.length >= 2, `${slot} has no accessories`);
    const { panel } = await store.load(SLOTS[slot].panel), deep = (P) => { let low = 0; for (let q = 0; q < P.length; q += 3) { const [u, v, r] = panel.F.to(P[q], P[q + 1], P[q + 2]); low = Math.min(low, r - panel.radius(u, v)); } return low; };
    const was = deep((await surface(slot, base, { quality: 'draft', mirrored: !!(i % 2) }))[0].positions), now = deep(parts[0].positions); assert.ok(now > was - 0.1, `${slot} reaches ${now.toFixed(2)} mm in, the plain plate ${was.toFixed(2)}`);
  }
});

test('designs survive saving and links, and a whole kit original still fits in a link', () => {
  const kit = designs.kitAll({ shinR: 'shinEagle' }), tidy = (d) => JSON.stringify(d, (k, v) => (k === 'id' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
  for (const brief of [false, true]) { const back = designs.unpack(JSON.parse(JSON.stringify(designs.pack(kit, brief)))); for (const s of SLOT_IDS) assert.equal(tidy(designs.of(back, s)), tidy(kit[s]), s); }
  assert.ok(deflateSync(new TextEncoder().encode(JSON.stringify(designs.pack(kit, true)))).length < 1500); assert.deepEqual(designs.pack({}), {});
  const again = designs.unpack(designs.pack(kit, true)); assert.deepEqual(designs.pack(again, true), designs.pack(kit, true)); assert.ok(alike(designs.across('thighL', again.thighL), again.thighR)); // matching sides stay matched
  const odd = designs.unpack({ shinL: { surface: { size: 'big', pattern: 7 }, trims: 3, rivets: [[1, 2, 0.5, 0.3]], symbols: [null, { art: { kind: 'kit', name: 'no/such' } }, { art: { kind: 'icon', name: 'wolf-head' }, x: NaN }] }, nowhere: {} });
  assert.deepEqual(Object.keys(odd), ['shinL']); assert.equal(odd.shinL.surface.size, plain('shinL').surface.size); assert.deepEqual(Object.keys(odd.shinL), ['surface', 'symbols']); assert.equal(odd.shinL.symbols.length, 1); assert.equal(odd.shinL.symbols[0].x, 0);
});

test('every panel starts from the same pattern size, and damage goes by area', async () => {
  for (const slot of SLOT_IDS) assert.deepEqual([plain(slot).surface.size, plain(slot).surface.height, plain(slot).surface.margin], [5, 1, 0]); assert.equal(newSymbol(null).height, 1); assert.equal(countOn(0, 9000), 0); assert.equal(countOn(0.1, 200), 1); assert.equal(countOn(0.5, 9000), 45);
  const share = async (slot, p) => { const { panel } = await store.load(SLOTS[slot].panel), g = panel.grid(0.3), { h } = computeHeights({ ...plain(slot), surface: { ...SURFACE, ...p } }, panel, g, () => null); let hit = 0, all = 0; for (let i = 0; i < h.length; i++) if (g.d[i] > 1) { const q = g.mu[i] * g.mv[i]; all += q; if (h[i] < -0.02) hit += q; } return { share: hit / all, panel }; };
  const big = await share('carapace', { dents: 1 }), toe = await share('toeMidL', { dents: 1 }), wide = await share('carapace', { dents: 1, dentSize: 8 });
  assert.ok(big.panel.extent.area > 12 * toe.panel.extent.area); assert.ok(toe.share > big.share / 3 && toe.share < big.share * 3, `${toe.share} of a toe and ${big.share} of the carapace`); assert.ok(wide.share > 2 * big.share, 'size makes no difference');
});

test('robots saved before damage went by area still look much the same', () => {
  const k = designs.scale('carapace'), d = designs.unpack({ carapace: { surface: { pattern: 'hex', scratches: 53, rotation: 15 } }, shinL: { surface: { dents: 5 } } }, 2), c = d.carapace.surface;
  assert.ok(Math.abs(c.size - 1.4 * k) < 0.03 && c.height === 0.3 && c.margin > 0.5 && c.rotation === 15 && c.scratches > 0.3 && c.scratches < 0.8, JSON.stringify(c)); assert.ok(d.shinL.surface.size === 5 && d.shinL.surface.dents > 0);
  const art = { kind: 'icon', name: 'wolf-head' }, was = (v) => { const { shinL } = designs.unpack({ shinL: { surface: { pattern: 'hex' }, symbols: [{ art }] } }, v); return [shinL.surface.height, shinL.symbols[0].height]; }; assert.deepEqual([was(2), was(3), was(4)], [[0.3, 0.6], [1.5, 0.6], [1, 1]]);
});

test('left and right panels match', () => {
  const d = { ...plain('cheekL'), symbols: [newSymbol({ kind: 'icon', name: 'x' }, { x: 2 })] }; assert.equal(designs.across('cheekL', d).symbols[0].x, -2); assert.equal(designs.across('shinL', d), d); assert.equal(JSON.stringify(mirrorDesign(mirrorDesign(designs.kit('cheekL')))), JSON.stringify(designs.kit('cheekL')));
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
