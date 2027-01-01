// The Armour tab: pick a panel, then change its surface, symbols, accessories and battle damage.
import { Raycaster, Vector2 } from 'three';
import { GEAR, GEAR_MIN, gearInfo } from '../art/gear.js';
import { CHAPTER_MIN } from '../art/library.js';
import { artKey, countOn, isGear, isPlain, newGear, newId, newSymbol, runInfo, SURFACE, WEAR } from '../armour/design.js';
import { alike, kitSpots, plainSpots, SLOT_IDS, SLOTS, styleFor, variantsOf, wearFor } from '../armour/designs.js';
import { MAX_CARVE } from '../armour/panel.js';
import { Marks, PanelPick } from '../armour/pick.js';
import { otherSide, slotsOn, SLOT_GROUPS, SPOTS } from '../armour/slots.js';
import { uploadOf } from '../armour/uploads.js';
import { block, btn, check, el, fold, hint, keepFocus, seg, slider, tiles } from './dom.js';
import { artPic, gearLibrary, nameOf, symbolLibrary } from './library.js';
import { patternThumb } from './thumbs.js';

const SECTIONS = [['surface', 'Surface'], ['symbols', 'Symbols'], ['gear', 'Accessories'], ['damage', 'Damage']];
const PATTERNS = [
  ['Pieces', [['smooth', 'Smooth'], ['studs', 'Studs'], ['spikes', 'Spikes'], ['icon', 'Symbol']]],
  ['Armour', [['scales', 'Scales'], ['feathers', 'Feathers'], ['chainmail', 'Chainmail'], ['hex', 'Hexes'], ['quilt', 'Quilted'], ['plates', 'Plating'], ['weave', 'Weave'], ['ribs', 'Ribs'], ['bands', 'Bands']]],
  ['Texture', [['circuit', 'Circuitry'], ['runes', 'Runes'], ['cracks', 'Cracked'], ['hammered', 'Hammered'], ['hazard', 'Hazard'], ['checker', 'Checks']]],
  ['Heraldic', [['halved', 'Halved'], ['quartered', 'Quartered'], ['pale', 'Stripe'], ['bend', 'Sash'], ['saltire', 'Saltire'], ['chevron', 'Chevron']]],
];
const RELIEFS = [['flat', 'Flat'], ['bevel', 'Bevelled'], ['round', 'Rounded'], ['chisel', 'Chiselled'], ['outline', 'Outline']];
const PLATES = [['none', 'None'], ['circle', 'Disc'], ['ring', 'Ring'], ['shield', 'Shield'], ['square', 'Square'], ['diamond', 'Diamond'], ['hex', 'Hex']];
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b), r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;

export class ArmourTab {
  /** app: { root, state, designs, panels, forge, stage, view, robot(), refresh(), commit(), say(text, bad), colours(), active() }. */
  constructor(app) {
    Object.assign(this, app); this.slot = null; this.section = 'surface'; this.layer = null; this.both = false; this.live = false; this.picks = new Map(); this.marks = new Marks(); this.stage.scene.add(this.marks.group);
    this.#pointer();
  }

  // ---------------------------------------------------------------- changing designs
  design(slot = this.slot) { return this.designs.of(this.state.armour, slot); }
  /** Puts designs on slots: { slot: design }. Plain ones are not stored. */
  put(changes) { const next = { ...this.state.armour }; for (const [slot, d] of Object.entries(changes)) if (same(d, this.designs.of({}, slot))) delete next[slot]; else next[slot] = d; this.state.armour = next; }
  edit(fn, live = false) {
    const d = fn(this.design()), to = this.both && otherSide(this.slot); this.put({ [this.slot]: d, ...(to && { [to]: this.designs.across(this.slot, d) }) });
    this.live = live; this.refresh(); this.mark(); if (!live) { this.commit(); this.draw(); }
  }
  /** Ends a slider move: the full-quality version follows. */
  settle() { this.live = false; this.refresh(); this.commit(); this.draw(); }
  surface(p, live) { this.edit((d) => ({ ...d, surface: { ...d.surface, ...p } }), live); }
  setLayer(p, live) { this.edit((d) => ({ ...d, symbols: d.symbols.map((s) => (s.id === this.layer ? { ...s, ...p } : s)) }), live); }
  get picked() { return this.slot ? this.design().symbols.find((s) => s.id === this.layer) ?? null : null; }

  select(slot, section) {
    this.slot = slot; this.layer = null; if (section) this.section = section; const to = slot && otherSide(slot);
    this.both = !!to && this.present().includes(to) && alike(this.designs.across(slot, this.design(slot)), this.design(to)); this.draw(); this.mark(); this.stage.invalidate();
  }
  present() { const on = new Set(this.robot().parts.map((p) => p.slot).filter(Boolean)); return SLOT_IDS.filter((s) => on.has(s)); }

  // ---------------------------------------------------------------- on the model
  async pick(slot) {
    const id = SLOTS[slot].panel; if (!this.picks.has(id)) { const { panel } = await this.panels.load(id); this.picks.set(id, new PanelPick(panel, (name) => { const [p, q] = name.split('/'); return this.designs.index[p]?.pieces.find((x) => x.id === q); })); if (this.section === 'damage') this.draw(); } return this.picks.get(id);
  }
  part(slot) { return this.robot().parts.find((p) => p.slot === slot); }
  /** Draws the lines round the panel and the picked layer. */
  async mark() {
    const { slot } = this, on = slot && this.active() && this.part(slot); this.marks.group.visible = !!on; if (!on) return;
    const pick = await this.pick(slot).catch(() => null); if (!pick || slot !== this.slot) return; const p = this.part(slot); if (!p) return;
    if (this.marked !== pick) { this.marked = pick; this.marks.set('edge', pick.outline()); } const l = this.picked; this.marks.set('sel', l && !l.hidden ? pick.box(l, p.mirrored) : null); this.marks.place(p.matrix); this.stage.invalidate();
  }
  #pointer() {
    const canvas = this.stage.renderer.domElement, ray = new Raycaster(); let drag = null, down = null;
    const aim = (e) => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.stage.camera); };
    const spot = (e) => { aim(e); const hit = ray.intersectObject(this.view.group)[0]; return hit ? { info: hit.object.userData.info, face: hit.faceIndex } : null; };
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active() || e.button !== 0) return; const hit = spot(e); down = { x: e.clientX, y: e.clientY, hit }; const pick = this.slot && this.picks.get(SLOTS[this.slot].panel), part = this.slot && this.part(this.slot);
      if (!pick || !hit || (hit.info.slot !== this.slot && hit.info.key !== part?.of)) return; const at = pick.at(ray, part.matrix); if (!at) return; down.at = at; const d = this.design();
      const id = hit.info.slot === this.slot ? this.forge.pieceAt(hit.info.part, hit.face) : null, l = d.symbols.find((s) => s.id === id) ?? pick.layerAt(d.symbols, at[0], at[1], part.mirrored); if (!l) return; // a run or a large accessory is known by the triangle that was hit
      drag = { pick, part, off: [l.x - at[0], l.y - at[1]], layer: l.id }; if (this.layer !== l.id) { this.layer = l.id; this.section = isGear(l.art) ? 'gear' : 'symbols'; this.draw(); this.mark(); }
      this.stage.orbit.enabled = false; canvas.setPointerCapture(e.pointerId); e.stopImmediatePropagation();
    }, true);
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 3) return; drag.moved = true; aim(e); const at = drag.pick.at(ray, this.part(this.slot)?.matrix ?? drag.part.matrix, true); if (!at) return; const [u, v] = [r2(at[0] + drag.off[0]), r2(at[1] + drag.off[1])];
      this.setLayer({ x: u, y: v }, true);
    });
    const end = (e) => {
      if (drag) { const { moved } = drag; drag = null; down = null; this.stage.orbit.enabled = true; if (moved) this.settle(); return; }
      if (!down || !this.active()) return; const d = down; down = null; if (e.type !== 'pointerup' || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return; this.click(d);
    };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }
  click({ hit }) {
    if (!hit) { if (this.layer) { this.layer = null; this.draw(); this.mark(); } return; } const { info } = hit;
    if (info.spot) { this.select(null); this.root.querySelector(`[data-spot=${info.spot}]`)?.scrollIntoView({ block: 'center' }); return; }
    const slot = info.slot ?? slotsOn(info.part, info.key)[0]?.[0]; if (!slot) return this.say('That part has no armour panel. Try the big plates: carapace, shins, thighs, reactors or toes.');
    if (slot !== this.slot) return this.select(slot);
    if (this.layer) { this.layer = null; this.draw(); this.mark(); }
  }
  /** Delete and Escape while this tab is open. Returns true if it did something. */
  key(k) {
    if (k === 'escape') { if (this.layer) { this.layer = null; this.draw(); this.mark(); } else this.select(null); return true; }
    if (k !== 'delete' && k !== 'backspace') return false;
    if (this.picked) { this.remove(this.layer); return true; } return false;
  }

  // ---------------------------------------------------------------- the panel beside it
  draw() {
    if (!this.active()) return; if (this.slot && !this.part(this.slot)) { this.slot = null; this.layer = null; this.marks.group.visible = false; }
    keepFocus(this.root, this.slot ? this.#panel() : this.#overview());
  }
  slide(label, value, min, max, set, o = {}) { const { unit = 'mm', step = 0.05, home, hint: note } = o; return slider({ id: `a-${label.replace(/\W/g, '')}`, label, value, min, max, unit, step, home: home ?? Math.max(min, Math.min(0, max)), hint: note }, (v) => set(v, true), () => this.settle()).node; }

  #overview() {
    const on = this.present(), { state } = this, done = (s) => !isPlain(this.design(s));
    const all = (armour, spots, text) => { state.armour = armour; Object.assign(state.build, spots); this.refresh(); this.commit(); this.draw(); this.say(text); };
    return [
      block(null, hint('Click an armour panel on the robot, or pick one here, to change its surface, symbols, accessories and battle damage. The trims and rivets of the kit stay.'),
        el('div', { class: 'row' }, btn('Kit original everywhere', () => all(this.designs.kitAll({ shinR: 'shinEagle' }), kitSpots(), 'The original decoration is back. Every piece of it can be changed.')), btn('Everything plain', () => all({}, plainSpots(), 'All decoration removed. Undo brings it back.')))),
      block('Panels', SLOT_GROUPS.map(([name, list]) => { const l = list.filter((s) => on.includes(s)); return l.length ? el('fieldset', {}, el('legend', {}, name), el('div', { class: 'chips' }, l.map((s) => el('button', { class: done(s) ? 'done' : '', onclick: () => this.select(s) }, SLOTS[s].label)))) : null; }), on.some(done) && hint('Panels with a yellow mark are decorated.')),
      block('Loose ornaments', hint('Small pieces of the kit that stand off the armour. Leave them off, put the originals back, or swap in an accessory.'), Object.entries(SPOTS).map(([k, s]) => this.#spot(k, s)).filter(Boolean)),
      this.colours(),
    ];
  }
  #spot(k, { label, on }) {
    const parts = this.robot().parts, meshes = on.map(([m]) => m.split('~')[0]); if (!parts.some((p) => meshes.includes(p.part))) return null; // those pistons or weapons are not on
    const v = this.state.build[k] ?? 'none', set = (x) => { this.state.build[k] = x; this.refresh(); this.commit(); this.draw(); }, other = v !== 'none' && v !== 'kit';
    return el('div', { class: 'spot', 'data-spot': k }, seg(label, other ? 'gear' : v, [['none', 'None'], ['kit', 'Original'], ['gear', other ? gearInfo(v)?.label ?? 'Accessory' : 'Accessory…']], (x) => (x === 'gear' ? gearLibrary({ title: label, runs: false, onPick: (a) => set(a.name) }) : set(x))));
  }

  #panel() {
    const { slot } = this, d = this.design(), to = otherSide(slot), on = this.present(), i = on.indexOf(slot), variants = variantsOf(slot), kits = variants ?? [[undefined, 'original']];
    return [
      block(null,
        el('div', { class: 'picker' }, btn('All armour', () => this.select(null)), el('select', { 'aria-label': 'Armour panel', onchange: (e) => this.select(e.target.value) }, SLOT_GROUPS.map(([name, list]) => { const l = list.filter((s) => on.includes(s)); return l.length && el('optgroup', { label: name }, l.map((s) => el('option', { value: s, selected: s === slot }, SLOTS[s].label))); })), btn('Next', () => this.select(on[(i + 1) % on.length], this.section))),
        to && on.includes(to) && check('Keep left and right the same', this.both, (v) => { this.both = v; if (v) this.edit((x) => x); else this.draw(); }),
        el('div', { class: 'row tight' }, kits.map(([from, label]) => btn(`Kit ${label.toLowerCase()}`, () => { this.layer = null; this.edit(() => this.designs.kit(slot, from)); })), btn('Plain', () => { this.layer = null; this.edit(() => this.designs.of({}, slot)); }))),
      el('div', { class: 'seg four', role: 'group', 'aria-label': 'What to change' }, SECTIONS.map(([k, name]) => el('button', { 'aria-pressed': String(k === this.section), onclick: () => { this.section = k; if (this.picked && (isGear(this.picked.art) ? 'gear' : 'symbols') !== k) this.layer = null; this.root.scrollTop = 0; this.draw(); this.mark(); } }, name))),
      ...{ surface: () => this.#surface(d), symbols: () => this.#symbols(d), gear: () => this.#gear(d), damage: () => this.#damage(d) }[this.section](),
    ];
  }

  #art(label, art, on) { return [el('button', { class: 'artpick', onclick: () => symbolLibrary({ title: label, kit: false, onPick: on }) }, artPic(art), el('span', {}, label, el('b', {}, nameOf(art))), el('em', {}, 'Change')), art.kind === 'chapter' && hint(`Chapter symbols need about ${CHAPTER_MIN} mm to print cleanly. A simpler one works better when it is repeated this small.`)]; }
  everywhere(fn, text) { const next = {}; for (const s of SLOT_IDS) if (s !== this.slot) next[s] = fn(this.design(s), s); this.put(next); this.refresh(); this.commit(); this.draw(); this.say(text); }

  #surface(d) {
    const s = d.surface, set = (p, live) => this.surface(p, live), at = this.slot;
    return [
      ...PATTERNS.map(([title, list]) => block(title, tiles(title, s.pattern, list, (pattern) => set({ pattern }), patternThumb))),
      s.pattern !== 'smooth' && block('Adjust the pattern', s.pattern === 'icon' && this.#art('Repeated symbol', s.art, (art) => set({ art })),
        !['halved', 'quartered'].includes(s.pattern) && this.slide('Size', s.size, 0.5, 20, (size, l) => set({ size }, l), { home: SURFACE.size }),
        this.slide('Height', s.height, -MAX_CARVE, 3, (height, l) => set({ height }, l), { step: 0.01, home: SURFACE.height, hint: 'Below zero carves into the armour.' }),
        this.slide('Turn', s.rotation, -90, 90, (rotation, l) => set({ rotation }, l), { unit: '°', step: 1 }), this.slide('Gap to the edge', s.margin, 0, 5, (margin, l) => set({ margin }, l)),
        ['cracks', 'hammered', 'circuit', 'runes'].includes(s.pattern) && btn('Shuffle', () => set({ seed: s.seed + 1 }))),
      block('Other panels', hint('Gives every other panel this same surface. Their symbols and damage stay.'), btn('Copy this surface to all', () => this.everywhere((x) => styleFor(d, x), `Every panel now has the surface of the ${SLOTS[at].label.toLowerCase()}.`))),
    ];
  }

  add(art, over = {}) {
    const k = this.designs.scale(this.slot), [a, b, c, d] = this.designs.box(this.slot), q = art.kind === 'kit' && this.designs.index[art.name.split('/')[0]].pieces.find((p) => p.id === art.name.split('/')[1]), at = { x: r1((a + b) / 2), y: r1((c + d) / 2) };
    const s = isGear(art) ? newGear(art, k, at) : newSymbol(art, { ...at, size: q ? r2(Math.max(q.w, q.t) * q.step) : Math.round(Math.max(3, Math.min(30, Math.min(b - a, d - c) * 0.5))), ...(q && { height: 1, gap: 0 }), ...(art.kind === 'chapter' && { soft: 0.1 }), ...over });
    this.layer = s.id; this.section = isGear(art) ? 'gear' : 'symbols'; this.edit((x) => ({ ...x, symbols: [...x.symbols, s] }));
  }
  remove(id) { if (this.layer === id) this.layer = null; this.edit((d) => ({ ...d, symbols: d.symbols.filter((s) => s.id !== id) })); }
  #layers(list) {
    const top = list.slice().reverse(), swap = (id, by) => this.edit((d) => { const same_ = d.symbols.filter((s) => list.includes(s)), i = same_.findIndex((s) => s.id === id), o = same_[i + by]; return o ? { ...d, symbols: d.symbols.map((s) => (s.id === id ? o : s === o ? same_[i] : s)) } : d; });
    return [el('ul', { class: 'layers' }, top.map((x, i) => el('li', { 'aria-current': String(x.id === this.layer) }, el('button', { class: 'pick', onclick: () => { this.layer = x.id === this.layer ? null : x.id; this.draw(); this.mark(); } }, artPic(x.art), el('span', {}, nameOf(x.art))),
      top.length > 1 && [el('button', { class: 'mini', 'aria-label': `Move ${nameOf(x.art)} up`, title: 'Lay it over the one above', disabled: !i, onclick: () => swap(x.id, 1) }, '↑'), el('button', { class: 'mini', 'aria-label': `Move ${nameOf(x.art)} down`, title: 'Lay it under the one below', disabled: i === top.length - 1, onclick: () => swap(x.id, -1) }, '↓')],
      el('button', { class: 'mini', 'aria-pressed': String(!x.hidden), onclick: () => this.edit((d) => ({ ...d, symbols: d.symbols.map((s) => (s.id === x.id ? { ...s, hidden: !s.hidden } : s)) })) }, x.hidden ? 'Show' : 'Hide'), el('button', { class: 'mini', 'aria-label': `Remove ${nameOf(x.art)}`, title: 'Remove', onclick: () => this.remove(x.id) }, '✕')))),
    top.length > 1 && hint('The top of the list lies over the rest where they overlap.')];
  }
  #place(s, flat) {
    const [a, b, c, d] = this.designs.box(this.slot), set = (p, l) => this.setLayer(p, l);
    return block('Placement', flat, this.slide('Turn', s.rotation, -180, 180, (rotation, l) => set({ rotation }, l), { unit: '°', step: 1 }), this.slide('Across', s.x, Math.floor(a), Math.ceil(b), (x, l) => set({ x }, l)), this.slide('Up', s.y, Math.floor(c), Math.ceil(d), (y, l) => set({ y }, l)),
      !runInfo(s.art) && this.slide('Stretch', Math.round(s.stretch * 100), 40, 200, (v, l) => set({ stretch: v / 100 }, l), { unit: '%', step: 5, home: 100 }),
      el('div', { class: 'row' }, btn('Mirror', () => set({ flip: !s.flip }), { 'aria-pressed': String(s.flip) }), btn('Straighten', () => set({ rotation: 0, stretch: 1 })), btn('Centre', () => set({ x: r1((a + b) / 2), y: r1((c + d) / 2) })), btn('Duplicate', () => { const copy = { ...s, id: newId(), x: r1(s.x + 2), y: r1(s.y - 2) }; this.layer = copy.id; this.edit((x) => ({ ...x, symbols: [...x.symbols, copy] })); })));
  }

  #symbols(d) {
    const list = d.symbols.filter((s) => !isGear(s.art)), s = list.find((x) => x.id === this.layer), set = (p, l) => this.setLayer(p, l), [a, b, c, e] = this.designs.box(this.slot), most = Math.ceil(Math.max(b - a, e - c) * 1.1), kit = s?.art.kind === 'kit';
    const swap = (art) => { const was = artKey(s.art).startsWith('kit:'), now = art.kind === 'kit'; set({ art, relief: s.relief === 'depth' ? 'flat' : s.relief, ...(was !== now && { height: now ? 1 : 0.6, gap: now ? 0 : 0.5 }), ...(art.kind === 'chapter' && { soft: Math.min(s.soft, 0.1) }) }); }, image = s?.art.kind === 'image' && ((p, more) => set({ art: { ...s.art, ...p }, ...more }));
    return [
      block(null, el('button', { class: 'primary', onclick: () => symbolLibrary({ title: 'Add a symbol', onPick: (art) => this.add(art) }) }, 'Add a symbol'), list.length ? this.#layers(list) : hint('No symbols here yet. Use a piece of the original kit, a chapter badge, one of 4,000 icons, letters, or your own picture. Then drag it into place on the armour.'), list.length > 0 && !s && hint('Pick a symbol in the list, or click it on the armour, to change it.')),
      s && block('Symbol', el('div', { class: 'row tight' }, btn('Swap', () => symbolLibrary({ title: 'Swap symbol', onPick: swap }))),
        s.art.kind === 'text' && el('label', { class: 'textfield' }, 'Text', el('input', { type: 'text', value: s.art.text, maxLength: 16, onchange: (ev) => ev.target.value.trim() && set({ art: { ...s.art, text: ev.target.value.trim() } }) })),
        image && [!uploadOf(s.art) && hint('This picture is not stored in this browser. Swap it to add it again.'), check('Use shading as sculpted depth', s.art.depth, (depth) => image({ depth }, { relief: depth ? 'depth' : 'flat' })), check('Swap light and dark', s.art.invert, (invert) => image({ invert })), !s.art.depth && this.slide('Darkness cut-off', Math.round(s.art.threshold * 100), 5, 95, (v, l) => set({ art: { ...s.art, threshold: v / 100 } }, l), { unit: '%', step: 5, home: 50 })],
        !kit && s.relief !== 'depth' && tiles('Style', s.relief, RELIEFS, (relief) => set({ relief }), () => '', 5),
        this.slide('Size', s.size, 1, most, (size, l) => set({ size }, l), { hint: s.art.kind === 'chapter' && s.size < CHAPTER_MIN ? `Below ${CHAPTER_MIN} mm its finest lines may not print.` : undefined }),
        kit ? this.slide('Height', Math.round(s.height * 100), 20, 250, (v, l) => set({ height: v / 100 }, l), { unit: '%', step: 5, home: 100 }) : [this.slide('Height', s.height, -MAX_CARVE, 3, (height, l) => set({ height }, l), { step: 0.01, hint: 'Below zero carves it into the armour.' }),
          ['bevel', 'round', 'chisel', 'outline'].includes(s.relief) && this.slide(s.relief === 'outline' ? 'Line width' : 'Softness', Math.round(s.soft * 100), 5, 100, (v, l) => set({ soft: v / 100 }, l), { unit: '%', step: 5 }),
          this.slide('Thicken', s.weight, -0.4, 0.8, (weight, l) => set({ weight }, l), { step: 0.01, hint: 'Thickens thin lines so they print.' }), this.slide('Clear space', s.gap, 0, 4, (gap, l) => set({ gap }, l), { hint: 'Keeps the surface pattern away from it.' })]),
      s && this.#place(s),
      s && !kit && block('Backing', seg('Shape', s.plate, PLATES, (plate) => set({ plate })), s.plate !== 'none' && [this.slide('Backing size', Math.round(s.plateSize * 100), 80, 200, (v, l) => set({ plateSize: v / 100 }, l), { unit: '%', step: 5, home: 125 }), this.slide('Backing height', s.plateHeight, -MAX_CARVE, 2, (plateHeight, l) => set({ plateHeight }, l), { step: 0.01 })]),
    ];
  }

  #gear(d) {
    const list = d.symbols.filter((s) => isGear(s.art)), s = list.find((x) => x.id === this.layer), set = (p, l) => this.setLayer(p, l), k = this.designs.scale(this.slot), run = s && runInfo(s.art), info = s?.art.kind === 'gear' ? gearInfo(s.art.name) : null;
    const swap = (art) => { const n = newGear(art, k), now = runInfo(art); set({ art, size: n.size, height: n.height, rigid: n.rigid, stretch: 1, bolted: n.bolted, ...(!!run !== !!now && { rotation: n.rotation, sag: n.sag, reach: 1 }) }); };
    return [
      block(null, el('button', { class: 'primary', onclick: () => gearLibrary({ title: 'Add an accessory', onPick: (art) => this.add(art) }) }, 'Add an accessory'), el('div', { class: 'row tight' }, btn('Random accessory', () => { const pool = GEAR.filter((g) => !s || !!g.period === !!run), art = { kind: 'gear', name: pool[Math.floor(Math.random() * pool.length)].name }; if (s) swap(art); else this.add(art); })),
        list.length ? this.#layers(list) : hint('No accessories here yet. Add skulls, purity seals, blades, books or trophies, run a chain or belt right across the panel, or use your own 3D model. Then drag it into place.'), list.length > 0 && !s && hint('Pick an accessory in the list, or click it on the armour, to change it.')),
      s && block('Accessory', el('div', { class: 'row tight' }, btn('Swap', () => gearLibrary({ title: 'Swap accessory', onPick: swap }))), s.art.kind === 'model' && !uploadOf(s.art) && hint('This model is not stored in this browser. Swap it to add it again.'),
        !run && seg('On the curve', s.rigid ? 'rigid' : 'morph', [['rigid', 'Rigid'], ['morph', 'Follows the armour']], (v) => set({ rigid: v === 'rigid' })),
        this.slide(run ? 'Thickness' : 'Size', s.size, run ? 0.6 : 1, run ? r1(4 * k) : 40, (size, l) => set({ size }, l), { hint: info && s.size < info.size * GEAR_MIN ? `Below ${(info.size * GEAR_MIN).toFixed(1)} mm its finest parts may not print.` : undefined }),
        this.slide('Depth', Math.round(s.height * 100), 20, 200, (v, l) => set({ height: v / 100 }, l), { unit: '%', step: 5, home: 100, hint: 'How far it stands out.' }), this.slide('Sink in', s.sink, 0, 3, (sink, l) => set({ sink }, l))),
      run && block('Ends', seg('Finish', s.bolted ? 'bolt' : 'wrap', [['bolt', 'Bolted on'], ['wrap', 'Round the edge']], (v) => set({ bolted: v === 'bolt' })), s.bolted && this.slide('Length', Math.round(s.reach * 100), 25, 100, (v, l) => set({ reach: v / 100 }, l), { unit: '%', step: 5, home: 100 }), this.slide('Hang', s.sag, -2, 2, (sag, l) => set({ sag }, l), { unit: '', hint: 'Lets the middle droop. Below zero it arches up.' })),
      s && this.#place(s),
    ];
  }

  #damage(d) {
    const s = d.surface, set = (p, l) => this.surface(p, l), { panel } = this.picks.get(SLOTS[this.slot].panel) ?? {};
    const kind = (title, one, key, most, sizeKey, size, big, more) => { const n = panel && countOn(s[key], panel.extent.area); return block(title, this.slide(`${title} per cm²`, s[key], 0, most, (v, l) => set({ [key]: v }, l), { unit: '', hint: n ? `${n} on this panel.` : undefined }), s[key] > 0 && this.slide(`${one} ${size}`, s[sizeKey], 1, big, (v, l) => set({ [sizeKey]: v }, l), { step: 0.1, home: WEAR[sizeKey], hint: more })); };
    return [
      kind('Scratches', 'Scratch', 'scratches', 5, 'scratchSize', 'length', 40, 'The average. Some are longer, some shorter.'), kind('Dents', 'Dent', 'dents', 2, 'dentSize', 'width', 20), kind('Bullet hits', 'Bullet hit', 'bullets', 2, 'bulletSize', 'width', 12),
      block('All damage', this.slide('Depth', s.wearDepth, 0.05, MAX_CARVE, (wearDepth, l) => set({ wearDepth }, l), { step: 0.01, home: WEAR.wearDepth }),
        el('div', { class: 'row' }, btn('Shuffle the damage', () => set({ seed: s.seed + 1 })), btn('Repair it', () => set({ scratches: 0, dents: 0, bullets: 0 })))),
      block('Other panels', hint('The same amount per cm² and the same sizes, so large panels get more marks than small ones. Each gets its own scatter.'), btn('Damage every panel like this', () => this.everywhere((x, slot) => { const y = wearFor(d, x); return { ...y, surface: { ...y.surface, seed: SLOT_IDS.indexOf(slot) + 1 } }; }, 'Every panel is now this worn.')))];
  }
}
