// Takes the decorations off a part, and the open plate inside its trims, which the app rebuilds. Everything else stays
// exactly as it was sculpted. The decorations themselves are kept as solids, so the original can be put back.
import { Panel, RECESS, localCoords } from '../../src/armour/panel.js';
import { buildSkin } from '../../src/armour/skin.js';
import { PANELS, TWINS, ICONS, twin } from './defs.mjs';
import { iconArea } from './extract.mjs';
import { field, panelOf, signed } from './field.mjs';
import { source } from './panel.mjs';

export const panelsOf = (part) => Object.keys(PANELS).filter((id) => PANELS[id].part === part);
const HIGH = 8, FLAT = 0.015;

/** The trims carried on a little past the edge of the panel, as they are there. */
function past({ trim, top }, { nu, nv, step, dom }) {
  const T = trim.slice(), H = top.slice(), known = dom.slice(); let ring = [...dom.keys()].filter((i) => dom[i]);
  for (let n = 0; n < 1 / step; n++) { const next = []; for (const i of ring) for (const q of [i - 1, i + 1, i - nu, i + nu]) if (q >= 0 && q < nu * nv && !known[q]) { known[q] = 1; T[q] = T[i]; H[q] = H[i]; next.push(q); } ring = next; } return [T, H];
}
/** Cutting tools for one panel. kit: the boolean engine. */
export function toolsFor(id, dir, { Manifold, Mesh }) {
  const like = TWINS[id]?.like ?? id, { M, edging, relief, ...on } = field(like, dir), { def, nu, nv, step, dom } = M, P = new Panel(panelOf(id, dir)), whole = P.box, [trim, top] = past(on, M);
  /** A solid over where(u, v) > 0 in a box, from under(u, v) up to HIGH above the plate. */
  const over = (box, mm, where, under) => {
    P.box = box; const g = P.grid(mm, false, mm); P.box = whole; const low = new Float32Array(g.d.length);
    for (let j = 0, o = 0; j < g.nv; j++) for (let i = 0; i < g.nu; i++, o++) { const u = g.u0 + i * g.du, v = g.v0 + j * g.dv, edge = !i || !j || i === g.nu - 1 || j === g.nv - 1; g.d[o] = edge ? -1 : where(u, v); low[o] = -under(u, v); }
    const s = buildSkin(g, new Float32Array(g.d.length).fill(HIGH), low); return new Manifold(new Mesh({ numProp: 3, vertProperties: s.positions, triVerts: s.indices }));
  };
  const at = (u, v) => Math.min(nv - 1, Math.max(0, Math.round((v - def.v[0]) / step))) * nu + Math.min(nu - 1, Math.max(0, Math.round((u - def.u[0]) / step)));
  const near = signed(dom, M), onTrim = signed(edging, M);
  const g = P.grid(0.25, true, 0.5); for (let j = 0, o = 0; j < g.nv; j++) for (let i = 0; i < g.nu; i++, o++) for (const [u, v, r] of P.studs) { const d = Math.hypot((g.u0 + i * g.du - u) * g.mu[o], (g.v0 + j * g.dv - v) * g.mv[o]) - r; if (d < g.d[o]) g.d[o] = d; }
  const s = buildSkin(g, new Float32Array(g.d.length).fill(HIGH), RECESS), plate = new Manifold(new Mesh({ numProp: 3, vertProperties: s.positions, triVerts: s.indices }));
  const icons = (ICONS[id] ?? []).map(([name, , poly]) => {
    const is = signed(iconArea(M, poly), M), us = poly.map((p) => p[0]), vs = poly.map((p) => p[1]), box = [Math.min(...us) - 1, Math.max(...us) + 1, Math.min(...vs) - 1, Math.max(...vs) + 1], where = (u, v) => Math.min(is(u, v) + 0.06, near(u, v) + 0.4), rise = (flat, over = 0.02) => (u, v) => (trim[at(u, v)] ? top[at(u, v)] + over : flat), lift = def.lift ?? 0.08;
    return { name, lift, floor: rise(lift, 0.15), off: over(box, 0.12, where, rise(FLAT)), piece: over(box, 0.12, where, rise(lift, 0.15)), deep: over(box, 0.2, (u, v) => is(u, v) + 0.25, () => -(def.sunk ?? 1.6)), clip: over(box, 0.2, (u, v) => is(u, v) + 0.8, () => -1) };
  });
  const rim = def.wrap && over([def.u[0], def.u[1], def.v[0], def.v[1]], 0.25, (u, v) => { const t = onTrim(u, v); return v > (def.fold ?? Infinity) ? -1 : near(u, v) < 0 ? t + 1.5 : t + 0.1; }, () => -def.wrap);
  return { P, plate, icons, rim, whole: !!def.trims, share: def.share ?? 0.999, fixed: relief.rivets };
}
const volume = (a, b) => a.intersect(b).volume(), isTrim = (b, rim) => volume(b, rim) > b.volume() * 0.55;
/** Sorts one panel's decorations out of a list of solids. Returns { rest, pieces: [{ name, solids: [[solid, cut off?]] }] }. */
function lift(bits, { P, icons, fixed, whole, rim }) {
  const stays = (b) => { const { min, max } = b.boundingBox(), c = min.map((x, k) => (x + max[k]) / 2); if (Math.max(...min.map((x, k) => max[k] - x)) > 4) return false; const [u, v] = P.F.to(...c); return fixed.some((q) => Math.hypot(q.u - u, q.v - v) < 0.5); }; // a rivet of the plate or trim
  const pieces = icons.map((q) => ({ ...q, solids: [] })), rest = []; const big = Math.max(...bits.map((b) => b.volume()));
  for (let b of bits) {
    const all = b.volume(); let gone = false; if (stays(b) || (whole && isTrim(b, rim))) { rest.push(b); continue; }
    for (const q of pieces) {
      if (all < big && volume(b, q.deep) > all * 0.6) { q.solids.push([b.intersect(q.clip), false]); gone = true; break; }
      const part = b.intersect(q.piece).decompose().filter((x) => x.volume() > 0.2); if (!part.length) continue; q.solids.push(...part.map((x) => [x, true])); b = b.subtract(q.off);
    }
    if (!gone) rest.push(b);
  }
  return { rest, pieces };
}
/** bits: the separate solids of one part. Returns { bits, trim: the same split for the screen: [body, trims] }. */
export function cutPanels(part, bits, kit, dir) {
  const before = bits.reduce((t, b) => t + b.volume(), 0), sets = panelsOf(part).map((id) => toolsFor(id, dir, kit));
  for (const t of sets) bits = lift(bits, t).rest.flatMap((b) => (volume(b, t.plate) > 1e-4 && !(t.whole && isTrim(b, t.rim)) ? b.subtract(t.plate) : b).decompose().filter((x) => x.volume() > 0.1));
  const body = [], trim = [], most = new Map(), big = (rim) => { if (!most.has(rim)) { let v = 0; for (const b of bits) { const q = volume(b, rim); if (q > v && q < b.volume() * 0.55) v = q; } most.set(rim, v); } return most.get(rim); };
  for (let b of bits) {
    const all = b.volume(); let done = false; for (const { rim, whole, share } of sets) { if (!rim) continue; const v = volume(b, rim); if (v < 0.02) continue; if (v > all * 0.55) { trim.push(b); done = true; break; } if (whole || v < big(rim) * share) continue; trim.push(b.intersect(rim)); b = b.subtract(rim); } if (!done) body.push(b);
  }
  console.log('  cut', part.padEnd(16), `${(before - bits.reduce((t, b) => t + b.volume(), 0)).toFixed(0)} mm³ off, trims ${trim.reduce((t, b) => t + b.volume(), 0).toFixed(0)} mm³`); return { bits, body, trim };
}

const plain = (m) => { const g = m.getMesh(), v = new Float32Array((g.vertProperties.length / g.numProp) * 3); for (let i = 0; i < v.length / 3; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] = g.vertProperties[i * g.numProp + k]; return { verts: v, idx: g.triVerts.slice() }; };
/**
 * The original decorations of a panel (or twin), laid out flat: Map(name → { verts, idx }), where a vertex is how far right of,
 * above and out from the piece's own middle it lies, measured over the plate. places: name → [u, v] of that middle.
 */
export function pieceMeshes(id, places, kit, dir, error, simplify) {
  const def = TWINS[id] ? twin(id) : PANELS[id], out = new Map(); if (!ICONS[id]) return out;
  let m = source(def.stl, dir); if (def.mirrorX) { const verts = m.verts.slice(), idx = m.idx.slice(); for (let i = 0; i < verts.length; i += 3) verts[i] = def.mirrorX - verts[i]; for (let i = 0; i < idx.length; i += 3) { idx[i + 1] = m.idx[i + 2]; idx[i + 2] = m.idx[i + 1]; } m = { verts, idx }; }
  const bits = new kit.Manifold(new kit.Mesh({ numProp: 3, vertProperties: m.verts, triVerts: m.idx })).decompose(), t = toolsFor(id, dir, kit), { P } = t;
  for (const q of lift(bits, t).pieces) {
    const f = P.frameAt(...places.get(q.name)), V = [], I = [];
    for (const [solid, cut] of q.solids) {
      let { verts, idx } = plain(solid.simplify(error)); if (!idx.length || (cut && !stands(P, f, q, verts))) continue; const less = simplify(verts, idx); if (closed(less)) idx = less; const base = V.length / 3, ids = new Map();
      for (const i of idx) { if (!ids.has(i)) { ids.set(i, base + ids.size); V.push(...flat(P, f, [verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]], cut && q)); } I.push(ids.get(i)); }
    }
    if (!I.length) throw new Error(`${id}/${q.name}: nothing found`); out.set(q.name, { verts: Float32Array.from(V), idx: Uint32Array.from(I) });
  }
  return out;
}
/** Whether every edge has a triangle on both sides: thin feathers can tear when a mesh is made lighter. */
function closed(idx) { const e = new Map(); for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = idx[t + k], b = idx[t + ((k + 1) % 3)], q = a < b ? a * 4194304 + b : b * 4194304 + a; e.set(q, (e.get(q) ?? 0) + (a < b ? 1 : -1)); } return [...e.values()].every((v) => !v); }
/** Whether something cut off is more than a shaving of the plate or trim. */
function stands(P, f, { floor }, verts) { for (let i = 0; i < verts.length; i += 3) { const p = [verts[i], verts[i + 1], verts[i + 2]], [u, v] = P.F.to(...p); if (flat(P, f, p)[2] > floor(u, v) + 0.25) return true; } return false; }
/** cut: where a piece was sliced off, its underside is pushed into the plate so the two fuse. */
function flat(P, f, p, cut) {
  let [u, v] = P.F.to(...p), q, z = 0;
  for (let n = 0; n < 6; n++) { q = P.at(u, v); const d = p.map((x, k) => x - q.p[k]); z = d[0] * q.n[0] + d[1] * q.n[1] + d[2] * q.n[2]; const r = d.map((x, k) => x - z * q.n[k]), a = q.U.map((x) => x / q.su), b = q.V.map((x) => x / q.sv); u += (r[0] * a[0] + r[1] * a[1] + r[2] * a[2]) / q.su; v += (r[0] * b[0] + r[1] * b[1] + r[2] * b[2]) / q.sv; }
  if (cut && (Math.abs(z - cut.lift) < 0.03 || Math.abs(z - cut.floor(u, v)) < 0.03)) z -= 0.6; return [...localCoords(f, q.p, q.n), z];
}
