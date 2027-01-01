// The armour of a whole robot: { [slot]: panel design }. A slot that is missing is plain. Pure data, so tests can use it.
import { gearInfo } from '../art/gear.js';
import { isPlain, kitPanel, newId, newSymbol, plainPanel, scaleOf } from './design.js';
import { otherSide, SLOT_GROUPS, slotsOn, SPOTS } from './slots.js';

/** slot → { slot, panel, label }. */
export const SLOTS = {};
for (const [part, keys] of [['carapace-armor', ['carapace']], ['head', ['head']], ['groin', ['groin']], ...['L', 'R'].flatMap((s) => [['rear-reactor-l', [`reactor${s}`]], ['leg-armor', [`plate${s}`]], ['upper-leg-l', [`thigh${s}`]], ['mid-leg-l', [`mid${s}`]], ['middle-toe-tip', [`toeMidTip${s}`]], ['side-toe-tip', [`toeInTip${s}`, `toeOutTip${s}`]], ['rear-toe', [`toeRear${s}`]], ['volkite-fixed', [`weapon${s}`]]])]) for (const k of keys) for (const [slot, panel, label] of slotsOn(part, k)) SLOTS[slot] = { slot, panel, label };
export const SLOT_IDS = SLOT_GROUPS.flatMap(([, l]) => l);
/** Panels with more than one original design: [panel the pieces come from, label]. */
const VARIANTS = { shin: [['shin', 'Cross'], ['shinEagle', 'Eagle']] };
export const variantsOf = (slot) => VARIANTS[SLOTS[slot].panel] ?? null;

/** index: public/panels/index.json. */
export class Designs {
  constructor(index) { this.index = index; this.plain = {}; this.scales = {}; for (const [id, head] of Object.entries(index)) if (head.loops) { const L = head.loops.flat(), u = L.filter((_, i) => !(i % 2)), v = L.filter((_, i) => i % 2); this.scales[id] = { box: [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)] }; this.scales[id].k = scaleOf(this.scales[id]); this.plain[id] = plainPanel(this.scales[id].k); } }
  box(slot) { return this.scales[SLOTS[slot].panel].box; }
  scale(slot) { return this.scales[SLOTS[slot].panel].k; }
  head(slot) { return this.index[SLOTS[slot].panel]; }
  of(armour, slot) { return armour[slot] ?? this.plain[SLOTS[slot].panel]; }
  /** The kit's own decoration for a slot. from: see variantsOf. */
  kit(slot, from = SLOTS[slot].panel) { const { panel } = SLOTS[slot]; return kitPanel(this.scales[panel].k, this.index[from].pieces, from); }
  kitAll(shins = {}) { return Object.fromEntries(SLOT_IDS.map((s) => [s, this.kit(s, shins[s])])); }
  /** A slot's design as it goes on the panel opposite. Most opposite panels are exact mirror images already. */
  across(slot, d) { const to = otherSide(slot); return to && (SLOTS[to].panel === SLOTS[slot].panel ? d : mirrorDesign(d)); }

  // --- saving: only what differs from a plain panel
  /** brief: for links. Leaves out anything that can be made again. */
  pack(armour, brief) {
    const out = {}, seen = new Map();
    for (const slot of SLOT_IDS) {
      const d = armour[slot]; if (!d || isPlain(d) && same(d, this.of({}, slot))) continue; const { panel } = SLOTS[slot], base = this.plain[panel];
      const rivets = d.rivets.map((r) => [r.u, r.v, r.r, r.h].map((x) => Math.round(x * 100) / 100));
      const p = { ...diff(base, { surface: d.surface }), ...(rivets.length && { rivets }), ...(d.symbols.length && { symbols: d.symbols.map((s) => { const { id, ...rest } = s, q = diff(BLANK, rest); return brief ? q : { id, ...q }; }) }) };
      const text = JSON.stringify([panel, p], noIds); if (seen.has(text)) out[slot] = seen.get(text); else { seen.set(text, slot); out[slot] = p; } // the same as an earlier slot: just its name
    }
    return out;
  }
  /** Reads what pack wrote. Anything damaged or unknown is left out. */
  unpack(data) {
    const out = {}; if (!data || typeof data !== 'object') return out;
    for (const slot of SLOT_IDS) { let p = data[slot]; if (typeof p === 'string') p = data[p]; if (!p || typeof p !== 'object') continue; const { panel } = SLOTS[slot], base = this.plain[panel]; out[slot] = {
      surface: fill(base.surface, p.surface),
      rivets: (Array.isArray(p.rivets) ? p.rivets : []).filter((r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)).slice(0, 400).map(([u, v, r, h]) => ({ u, v, r, h })),
      symbols: (Array.isArray(p.symbols) ? p.symbols : []).filter((s) => this.#known(s?.art)).slice(0, 80).map((s) => ({ ...fill(BLANK, s), id: typeof s.id === 'string' ? s.id : newId() })),
    }; }
    return out;
  }
  #known(a) { if (!a || typeof a !== 'object') return false; if (a.kind === 'kit') { const [p, q] = String(a.name).split('/'); return !!this.index[p]?.pieces.some((x) => x.id === q); } if (a.kind === 'gear') return !!gearInfo(a.name); if (a.kind === 'text') return typeof a.text === 'string' && typeof a.font === 'string'; return ['icon', 'mark', 'chapter'].includes(a.kind) ? typeof a.name === 'string' : ['image', 'model'].includes(a.kind) && typeof a.id === 'string'; }
}
const BLANK = { ...newSymbol(null), id: undefined };
const noIds = (k, v) => (k === 'id' ? undefined : v);
/** Whether two designs look the same: layer ids are only names. */
export const alike = (a, b) => a === b || JSON.stringify(a, noIds) === JSON.stringify(b, noIds);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
function diff(base, d) { const out = {}; for (const [k, v] of Object.entries(d)) { if (same(v, base[k])) continue; const deep = v && base[k] && typeof v === 'object' && k !== 'art'; const q = deep ? diff(base[k], v) : v; if (!deep || Object.keys(q).length) out[k] = q; } return out; }
/** base with every setting of the same sort that p has. */
function fill(base, p) { const out = { ...base }; if (p && typeof p === 'object') for (const k of Object.keys(base)) { const v = p[k]; if (v === undefined) continue; if (base[k] === null || base[k] === undefined || typeof base[k] === 'object' ? v && typeof v === 'object' : typeof v === typeof base[k] && (typeof v !== 'number' || Number.isFinite(v))) out[k] = v; } return out; }

/** Left and right swapped, for panels that are each other's mirror image in shape but not in how they are measured. */
export function mirrorDesign(d) {
  const flip = (s) => ({ ...s, x: -s.x, rotation: -s.rotation, ...(s.art.kind === 'kit' && { flip: !s.flip }) });
  return { ...d, surface: { ...d.surface, rotation: -d.surface.rotation }, rivets: d.rivets.map((r) => ({ ...r, u: -r.u })), symbols: d.symbols.map(flip) };
}

/** The surface of one panel, sized to suit another. */
export function styleFor(d, from, to, onto) {
  const r = (x, s = 0.05) => Math.round((x * to) / from / s) * s, { scratches, dents, bullets, wearDepth, seed } = onto.surface;
  return { ...onto, surface: { ...d.surface, size: r(d.surface.size), margin: r(d.surface.margin), scratches, dents, bullets, wearDepth, seed } };
}
export const wearFor = (d, onto) => ({ ...onto, surface: { ...onto.surface, ...Object.fromEntries(['scratches', 'dents', 'bullets', 'wearDepth'].map((k) => [k, d.surface[k]])) } });

/** All artwork used anywhere in these designs, hidden or not. */
export const artsOf = (armour) => Object.values(armour).flatMap((d) => [...d.symbols.map((s) => s.art), d.surface.art]);
export const plainSpots = () => Object.fromEntries(Object.keys(SPOTS).map((k) => [k, 'none']));
export const kitSpots = () => Object.fromEntries(Object.keys(SPOTS).map((k) => [k, 'kit']));
export const spotOk = (v) => v === 'none' || v === 'kit' || (typeof v === 'string' && !!gearInfo(v)?.label && !gearInfo(v).period);
