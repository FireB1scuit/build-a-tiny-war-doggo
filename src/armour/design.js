// What the user puts on the armour. Plain data, never changed in place. Sizes are mm.
import { gearInfo } from '../art/gear.js';

let counter = 0;
export const newId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;
export const icon = (name) => ({ kind: 'icon', name });

/** Artwork. kinds: icon, mark, chapter, text, image (flat art); gear, model (small sculpts); kit (a piece of the original model). */
export const isGear = (a) => a.kind === 'gear' || a.kind === 'model';
export const runInfo = (a) => { const g = a.kind === 'gear' ? gearInfo(a.name) : undefined; return g?.period ? g : undefined; };
export function artKey(a) {
  switch (a.kind) {
    case 'model': return `model:${a.id}`;
    case 'image': return `image:${a.id}:${a.invert}:${a.threshold}:${a.depth}`;
    case 'text': return `text:${a.font}:${a.text}`;
    default: return `${a.kind}:${a.name}`;
  }
}

/** How much larger than on a shoulder pad things start out on a panel this size. */
export const scaleOf = (panel) => { const [a, b, c, d] = panel.box; return Math.min(3, Math.max(1, Math.sqrt(Math.min(b - a, d - c) / 12))); };
const round = (x, s = 0.05) => Math.round(x / s) * s;

export const plainPanel = (k = 2) => ({
  surface: { pattern: 'smooth', size: round(1.4 * k), height: 0.3, rotation: 0, margin: round(0.3 * k), art: icon('fleur-de-lys'), scratches: 0, dents: 0, bullets: 0, wearDepth: 0.35, seed: 1 },
  rivets: [], symbols: [],
});
/** The original decoration of the kit, as symbols that can be moved and changed afterwards. */
export const kitPanel = (k, pieces, of) => ({ ...plainPanel(k), symbols: pieces.map((q) => kitPiece(of, q)) });
export const kitPiece = (of, q, over = {}) => newSymbol({ kind: 'kit', name: `${of}/${q.id}` }, { id: `k-${of}-${q.id}`, x: q.u, y: q.v, size: round(Math.max(q.w, q.t) * q.step, 0.001), height: 1, gap: 0, ...over });

export function patternDefaults(p, k) {
  const q = { spikes: [2, 0.7], studs: [1.6, 0.4], rivets: [1.5, 0.3], icon: [2.4, 0.3] }[p] ?? (['halved', 'quartered', 'pale', 'bend', 'saltire', 'chevron'].includes(p) ? [6, 0.2] : [1.4, 0.25]);
  return { size: round(q[0] * k), height: round(Math.min(1.5, q[1] * (1 + (k - 1) * 0.5))) };
}
export const newSymbol = (art, over = {}) => ({
  id: newId(), art, x: 0, y: 0, size: 12, stretch: 1, rotation: 0, flip: false, relief: 'flat', height: 0.6, soft: 0.35, weight: 0, gap: 0.5,
  plate: 'none', plateSize: 1.25, plateHeight: 0.4, hidden: false, sink: 0, rigid: false, sag: 0, reach: 1, bolted: true, ...over,
});
/** An accessory starts at the size it was sculpted, scaled up with the panel, and flattened to sit close to it. */
export function newGear(art, k, over = {}) {
  const g = art.kind === 'gear' ? gearInfo(art.name) : undefined;
  const deep = art.kind === 'model' ? Math.max(0.2, Math.min(1, Math.round(27.5 / art.tall) / 100)) : g && !g.period ? Math.min(1, Math.max(0.55, Math.ceil(10 / g.tall) / 20)) : 1;
  return newSymbol(art, { size: round((g?.size ?? 4) * k), height: Math.max(0.2, Math.round(deep * 0.6 * 20) / 20), gap: 0, rigid: g?.rigid ?? art.kind === 'model', bolted: g?.bolted ?? true, ...(g?.period ? { rotation: -25, sag: 0.4 } : {}), ...over });
}

/** Artwork a panel needs before it can be built. */
export function artsIn(d) {
  const out = d.symbols.filter((s) => !s.hidden && s.art.kind !== 'kit').map((s) => s.art);
  if (d.symbols.some((s) => !s.hidden && s.bolted && runInfo(s.art))) out.push({ kind: 'gear', name: 'anchor' });
  if (d.surface.pattern === 'icon') out.push(d.surface.art);
  return out;
}
/** A mirrored panel would show artwork back to front: turn it so it reads correctly. Pieces of the kit mirror with the panel. */
export const asSeen = (l, mirrored) => (mirrored && l.art.kind !== 'kit' ? { ...l, flip: !l.flip, rotation: -l.rotation } : l);
export const isPlain = (d) => d.surface.pattern === 'smooth' && !d.rivets.length && !d.symbols.some((s) => !s.hidden) && !d.surface.scratches && !d.surface.dents && !d.surface.bullets;
