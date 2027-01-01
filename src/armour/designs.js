// The armour of a whole robot: { [slot]: panel design }. A slot that is missing is plain. Pure data, so tests can use it.
import { gearInfo } from '../art/gear.js';
import { isPlain, kitPanel, newId, newSymbol, plainPanel, scaleOf, SURFACE, WEAR } from './design.js';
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
  constructor(index) { this.index = index; this.plain = {}; this.scales = {}; for (const [id, head] of Object.entries(index)) if (head.loops) { const L = head.loops.flat(), u = L.filter((_, i) => !(i % 2)), v = L.filter((_, i) => i % 2); this.scales[id] = { box: [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)] }; this.scales[id].k = scaleOf(this.scales[id]); this.plain[id] = plainPanel(); } }
  box(slot) { return this.scales[SLOTS[slot].panel].box; }
  scale(slot) { return this.scales[SLOTS[slot].panel].k; }
  head(slot) { return this.index[SLOTS[slot].panel]; }
  of(armour, slot) { return armour[slot] ?? this.plain[SLOTS[slot].panel]; }
  /** The kit's own decoration for a slot. from: see variantsOf. */
  kit(slot, from = SLOTS[slot].panel) { return kitPanel(this.index[from].pieces, from); }
  kitAll(shins = {}) { return Object.fromEntries(SLOT_IDS.map((s) => [s, this.kit(s, shins[s])])); }
  /** A slot's design as it goes on the panel opposite. Most opposite panels are exact mirror images already. */
  across(slot, d) { const to = otherSide(slot); return to && (SLOTS[to].panel === SLOTS[slot].panel ? d : mirrorDesign(d)); }

  // --- saving: only what differs from a plain panel
  /** brief: for links. Leaves out anything that can be made again. */
  pack(armour, brief) {
    const out = {}, seen = new Map();
    for (const slot of SLOT_IDS) {
      const d = armour[slot]; if (!d || isPlain(d) && same(d, this.of({}, slot))) continue; const { panel } = SLOTS[slot], base = this.plain[panel];
      const p = { ...diff(base, { surface: d.surface }), ...(d.symbols.length && { symbols: d.symbols.map((s) => { const { id, ...rest } = s, q = diff(BLANK, rest); return brief ? q : { id, ...q }; }) }) };
      const text = JSON.stringify([panel, p], noIds); if (seen.has(text)) out[slot] = seen.get(text); else { seen.set(text, slot); out[slot] = p; } // the same as an earlier slot: just its name
    }
    return out;
  }
  /** Reads what pack wrote. Anything damaged or unknown is left out. v: version it was saved by. Settings left at their start are not saved,
   * so older versions fill in what things started at then: 2 had sizes by panel and damage by number, 3 other heights. */
  unpack(data, v = 4) {
    const out = {}; if (!data || typeof data !== 'object') return out;
    for (const slot of SLOT_IDS) { let p = data[slot]; if (typeof p === 'string') p = data[p]; if (!p || typeof p !== 'object') continue; const { panel } = SLOTS[slot], base = this.plain[panel]; out[slot] = {
      surface: fill(base.surface, v < 3 ? this.#today(panel, p.surface) : v < 4 && (p.surface?.pattern ?? 'smooth') !== 'smooth' ? { height: 1.5, ...p.surface } : p.surface),
      symbols: (Array.isArray(p.symbols) ? p.symbols : []).filter((s) => this.#known(s?.art)).slice(0, 80).map((s) => ({ ...fill(BLANK, v < 4 ? { height: 0.6, ...s } : s), id: typeof s.id === 'string' ? s.id : newId() })),
    }; }
    return out;
  }
  /** A surface from when starting sizes went by the panel and damage was a number of marks, in today's terms. */
  #today(panel, p) {
    const { k } = this.scales[panel], n = (x, s = 0.05) => +(Math.round(x / s) * s).toFixed(2), cm2 = this.index[panel].loops.reduce((t, L) => { let a = 0; for (let i = 0; i < L.length; i += 2) { const j = (i + 2) % L.length; a += L[i] * L[j + 1] - L[j] * L[i + 1]; } return t + a / 200; }, 0);
    const was = fill({ ...SURFACE, size: n(1.4 * k), height: 0.3, margin: n(0.3 * k) }, p), per = (x) => (x > 0 ? Math.max(0.05, n(x / cm2)) : 0);
    return { ...was, pattern: was.pattern === 'rivets' ? 'studs' : was.pattern, scratches: per(was.scratches), dents: per(was.dents), bullets: per(was.bullets), scratchSize: Math.max(1, n(2 * k)), dentSize: Math.max(1, n(1.9 * k)), bulletSize: Math.max(1, n(0.8 * k)), ...(was.pattern === 'smooth' && { size: SURFACE.size, height: SURFACE.height, margin: SURFACE.margin }) };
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
  return { ...d, surface: { ...d.surface, rotation: -d.surface.rotation }, symbols: d.symbols.map(flip) };
}

const WORN = Object.keys(WEAR), only = (s, keep) => Object.fromEntries(Object.entries(s).filter(([k]) => keep(k)));
/** The surface of one panel on another, which keeps its own damage. */
export const styleFor = (d, onto) => ({ ...onto, surface: { ...d.surface, ...only(onto.surface, (k) => WORN.includes(k) || k === 'seed') } });
/** The damage of one panel on another. */
export const wearFor = (d, onto) => ({ ...onto, surface: { ...onto.surface, ...only(d.surface, (k) => WORN.includes(k)) } });

/** All artwork used anywhere in these designs, hidden or not. */
export const artsOf = (armour) => Object.values(armour).flatMap((d) => [...d.symbols.map((s) => s.art), d.surface.art]);
export const plainSpots = () => Object.fromEntries(Object.keys(SPOTS).map((k) => [k, 'none']));
export const kitSpots = () => Object.fromEntries(Object.keys(SPOTS).map((k) => [k, 'kit']));
export const spotOk = (v) => v === 'none' || v === 'kit' || (typeof v === 'string' && !!gearInfo(v)?.label && !gearInfo(v).period);
