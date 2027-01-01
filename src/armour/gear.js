// Accessories: small sculpts laid over a finished panel, and runs (chains, belts) that cross it. Each is a closed solid
// of its own with its underside buried in the armour. After pauldron-forge: everything is worked out at shoulder-pad
// size and scaled up, so its tuning still holds.
import { gearInfo } from '../art/gear.js';
import { asSeen, runInfo } from './design.js';
import { clamp, localCoords } from './panel.js';
import { cov } from './patterns.js';
import { ART_PX, MASK_N, sample } from './relief.js';

const mod = (a, b) => a - b * Math.floor(a / b);
const bow = (l, a) => l.sag * (a / 4) ** 2;
function arc(sag, a) { const k = sag / 8; if (Math.abs(k) < 1e-4) return a; const u = k * a; return (u * Math.sqrt(1 + u * u) + Math.asinh(u)) / (2 * k); }
function turned(l, a, b) { const r = (l.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [a * c + b * s, -a * s + b * c]; }
const boltSize = (g, l) => Math.min(1.5, g.size * 0.6 + 0.6) * (l.size / g.size);

/** ground: { panel, g, h } or null for a piece that stands on a fixed frame. K: mm per unit used here. */
class Surface {
  constructor(ground, K) { this.o = ground; this.K = K; }
  walk(f, a, b) { return this.o.panel.walk(f, a * this.K, b * this.K); }
  local(f, q) { const [a, b] = localCoords(f, q.p, q.n); return [a / this.K, b / this.K]; }
  index(f) { const { g } = this.o; return clamp(Math.round((f.v - g.v0) / g.dv), 0, g.nv - 1) * g.nu + clamp(Math.round((f.u - g.u0) / g.du), 0, g.nu - 1); }
  room(f) { const { g } = this.o, u = (f.u - g.u0) / g.du, v = (f.v - g.v0) / g.dv; return u < 0 || v < 0 || u > g.nu - 1 || v > g.nv - 1 ? -9 : g.d[this.index(f)] / this.K; }
}

/** How far along a run stays on the panel, `margin` clear of its edges, each way from its middle. */
function runSpan(surf, frame, l, margin) {
  const g = runInfo(l.art), cord = (g.cord ?? 0) * (l.size / g.size) * (l.flip ? -1 : 1);
  const reach = (dir) => { let last = 0; for (let a = 0.15; a < 90; a += 0.15) { const x = dir * a, [u, v] = turned(l, x, bow(l, x) + cord), q = surf.walk(frame, u, v), [p, r] = surf.local(frame, q); if (Math.hypot(p - u, r - v) > 0.05 || surf.room(q) < margin) break; last = a; } return dir * last; };
  const a = reach(-1), b = reach(1); return l.bolted ? [a * l.reach, b * l.reach] : [a, b];
}

function patchesFor(l, surf, frame, field, bolt) {
  const info = l.art.kind === 'gear' ? gearInfo(l.art.name) : undefined;
  const piece = (f, art, size, up, stretch = 1, flip = false, rigid = false) => {
    const mm = size / ART_PX, ha = art.halfW * mm * stretch + 0.12, hb = art.halfH * mm + 0.12, thin = mm * Math.min(1, stretch);
    return {
      a0: -ha, a1: ha, b0: -hb, b1: hb, field: art, up, flat: rigid ? f : undefined,
      at: (a, b) => { const [u, v] = turned(l, a, b); return rigid ? { ...f, p: [0, 1, 2].map((k) => f.p[k] + (f.right[k] * u + f.up[k] * v) * surf.K) } : surf.walk(f, u, v); },
      look: (a, b) => { const u = (flip ? -a : a) / stretch / mm + MASK_N / 2, v = MASK_N / 2 - b / mm; return [u, v, sample(art.dist, u, v) * thin]; },
    };
  };
  if (!info?.period || !surf.o) { const deep = info ? info.tall / info.size : l.art.tall ?? 0.3; return [piece(frame, field, l.size, deep * l.size * l.height, l.stretch, l.flip, l.rigid || !surf.o)]; }
  const k = l.size / info.size, mm = (info.px / 2) * k, dia = boltSize(info, l), tile = info.period * k, [from, to] = runSpan(surf, frame, l, l.bolted ? dia / 2 + 0.2 : -0.15), s0 = arc(l.sag, from), s1 = arc(l.sag, to); if (to - from < 0.5) return [];
  const period = l.bolted ? (s1 - s0) / Math.max(1, Math.round((s1 - s0) / tile)) : tile, half = l.size / 2 + 0.06;
  const run = {
    a0: from, a1: to, b0: -half, b1: half, field, up: info.tall * k * l.height,
    at: (a, y) => { const m = (l.sag * a) / 8, r = Math.sqrt(1 + m * m); return surf.walk(frame, ...turned(l, a - (m * y) / r, bow(l, a) + y / r)); },
    look: (a, y) => { const s = arc(l.sag, a), q = l.bolted ? mod((s - s0) / period, 1) - 0.5 : mod(s / tile + 0.5, 1) - 0.5, u = (q * tile) / mm + MASK_N / 2, v = MASK_N / 2 - (l.flip ? -y : y) / mm; return [u, v, sample(field.dist, u, v) * mm]; },
  };
  if (!l.bolted || !bolt) return [run];
  const cord = (info.cord ?? 0) * k * (l.flip ? -1 : 1); return [run, ...[from, to].map((x) => piece(surf.walk(frame, ...turned(l, x, bow(l, x) + cord)), bolt, dia, run.up * 1.08 + 0.03))];
}

/** How high the panel stands above (or falls below) a plane, over a patch of it; -99 where there is none. */
function relief(f, surf, r) {
  if (!surf.o) return () => -99;
  const { g, h } = surf.o, K = surf.K, step = Math.max(0.05, r / 120), N = Math.ceil((2 * r) / step) + 1, map = new Float32Array(N * N).fill(-99), q = new Float32Array(g.nu * g.nv * 3), ok = new Uint8Array(g.nu * g.nv);
  for (let i = 0; i < ok.length; i++) {
    if (g.d[i] < 0) continue; const p = [0, 1, 2].map((k) => (g.pos[i * 3 + k] + g.nrm[i * 3 + k] * h[i] - f.p[k]) / K), dot = (v) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2], a = dot(f.right), b = dot(f.up);
    if (Math.abs(a) > r + 0.4 || Math.abs(b) > r + 0.4) continue; q[i * 3] = (a + r) / step; q[i * 3 + 1] = (b + r) / step; q[i * 3 + 2] = dot(f.n); ok[i] = 1;
  }
  const tri = (a, b, c) => {
    if (!ok[a] || !ok[b] || !ok[c]) return; const ax = q[a * 3], ay = q[a * 3 + 1], bx = q[b * 3], by = q[b * 3 + 1], cx = q[c * 3], cy = q[c * 3 + 1], det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(det) < 1e-9) return;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(N - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(N - 1, Math.max(ax, bx, cx)); x++) {
      const s = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / det, t = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det; if (s < -1e-4 || t < -1e-4 || s + t > 1.0002) continue;
      const z = q[a * 3 + 2] * (1 - s - t) + q[b * 3 + 2] * s + q[c * 3 + 2] * t; if (z > map[y * N + x]) map[y * N + x] = z;
    }
  };
  for (let j = 0; j < g.nv - 1; j++) for (let i = 0; i < g.nu - 1; i++) { const o = j * g.nu + i; tri(o, o + 1, o + g.nu + 1); tri(o, o + g.nu + 1, o + g.nu); }
  return (u, v) => {
    const x = clamp((u + r) / step, 0, N - 1.001), y = clamp((v + r) / step, 0, N - 1.001), i = x | 0, j = y | 0, s = x - i, t = y - j, o = j * N + i, c = [map[o], map[o + 1], map[o + N], map[o + N + 1]];
    return c.some((z) => z < -90) ? map[(t < 0.5 ? j : j + 1) * N + (s < 0.5 ? i : i + 1)] : (c[0] * (1 - s) + c[1] * s) * (1 - t) + (c[2] * (1 - s) + c[3] * s) * t;
  };
}
/** Average over a square, r points each way. */
function blur(src, na, nb, r) {
  let a = src;
  for (const [len, m, st, sm] of [[na, nb, 1, na], [nb, na, na, 1]]) {
    const out = new Float32Array(src.length);
    for (let b = 0; b < m; b++) { let s = 0, t = 0; for (let k = 0; k < Math.min(len, r); k++) { s += a[b * sm + k * st]; t++; } for (let k = 0; k < len; k++) { if (k + r < len) { s += a[b * sm + (k + r) * st]; t++; } if (k - r - 1 >= 0) { s -= a[b * sm + (k - r - 1) * st]; t--; } out[b * sm + k * st] = s / t; } }
    a = out;
  }
  return a;
}

const EVERY = 6; // the surface is worked out at every sixth point and filled in between
function sculpt(p, l, surf, cell) {
  const { K } = surf, h = surf.o?.h; cell = Math.max(cell, Math.sqrt(((p.a1 - p.a0) * (p.b1 - p.b0)) / 120000));
  const na = Math.max(3, Math.ceil((p.a1 - p.a0) / cell) + 1), nb = Math.max(3, Math.ceil((p.b1 - p.b0) / cell) + 1), n = na * nb, da = (p.a1 - p.a0) / (na - 1), db = (p.b1 - p.b0) / (nb - 1), e = Math.max(da, db) * 2.2;
  const cover = new Float32Array(n), rise = new Float32Array(n), what = new Uint8Array(n);
  for (let j = 0, o = 0; j < nb; j++) for (let i = 0; i < na; i++, o++) {
    const [u, v, d] = p.look(p.a0 + i * da, p.b0 + j * db); if (d < -e) continue; const z = sample(p.field.lum, u, v) * p.up - (p.flat ? 0 : l.sink); if (z <= 0) continue;
    cover[o] = cov(Math.min(d, z * 0.7), e); rise[o] = z; what[o] = p.field.mat ? p.field.mat[clamp(Math.round(v), 0, MASK_N - 1) * MASK_N + clamp(Math.round(u), 0, MASK_N - 1)] : 2;
  }
  // the cells it needs, with corners that only touch joined up so the solid is sound
  const ca = na - 1, cb = nb - 1, cells = new Uint8Array(ca * cb);
  for (let j = 0; j < cb; j++) for (let i = 0; i < ca; i++) { const o = j * na + i; if (cover[o] > 0 || cover[o + 1] > 0 || cover[o + na] > 0 || cover[o + na + 1] > 0) cells[j * ca + i] = 1; }
  for (let again = true; again;) { again = false; for (let j = 0; j < cb - 1; j++) for (let i = 0; i < ca - 1; i++) { const o = j * ca + i, a = cells[o], b = cells[o + 1], c = cells[o + ca], d = cells[o + ca + 1]; if (a && d && !b && !c) { cells[o + 1] = 1; again = true; } else if (b && c && !a && !d) { cells[o] = 1; again = true; } } }
  const wa = Math.ceil((na - 1) / EVERY) + 1, wb = Math.ceil((nb - 1) / EVERY) + 1, W = 8, dome = new Float64Array(wa * wb * W);
  for (let j = 0; j < wb; j++) for (let i = 0; i < wa; i++) { const f = p.at(p.a0 + i * EVERY * da, p.b0 + j * EVERY * db), q = (j * wa + i) * W; for (let k = 0; k < 3; k++) { dome[q + k] = f.p[k]; dome[q + 3 + k] = f.n[k]; } dome[q + 6] = f.u ?? 0; dome[q + 7] = f.v ?? 0; }
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), base = new Float32Array(n), under = new Int32Array(n).fill(-1);
  for (let j = 0, o = 0; j < nb; j++) for (let i = 0; i < na; i++, o++) {
    const x = i / EVERY, y = j / EVERY, ci = Math.min(wa - 2, x | 0), cj = Math.min(wb - 2, y | 0), u = x - ci, v = y - cj, q = (cj * wa + ci) * W, r = [];
    for (let k = 0; k < W; k++) r[k] = (dome[q + k] * (1 - u) + dome[q + W + k] * u) * (1 - v) + (dome[q + wa * W + k] * (1 - u) + dome[q + wa * W + W + k] * u) * v;
    for (let k = 0; k < 3; k++) { pos[o * 3 + k] = r[k]; nrm[o * 3 + k] = r[3 + k]; }
    if (surf.o) { under[o] = surf.index({ u: r[6], v: r[7] }); if (!p.flat) base[o] = h[under[o]] / K; }
  }
  // something rigid settles into the armour a little, and is filled in behind where the panel curves away
  const seat = new Float32Array(n), back = new Float32Array(n); let rests = 0;
  if (p.flat) {
    const below = relief(p.flat, surf, Math.hypot(Math.max(-p.a0, p.a1), Math.max(-p.b0, p.b1)) + 0.1), seen = [], there = new Float32Array(n);
    for (let j = 0, o = 0; j < nb; j++) for (let i = 0; i < na; i++, o++) { seat[o] = below(...turned(l, p.a0 + i * da, p.b0 + j * db)); there[o] = +(seat[o] > -90); if (cover[o] > 0.5 && there[o]) seen.push(seat[o]); }
    seen.sort((a, b) => a - b); const high = seen.length ? seen[Math.floor(seen.length * 0.98)] : 0, low = seen.length ? seen[Math.floor(seen.length * 0.15)] : 0; rests = high - Math.min(0.35 * p.up, 0.6 * (high - low)) - l.sink;
    const near = blur(there, na, nb, Math.max(1, Math.round(0.25 / da))); for (let o = 0; o < n; o++) { back[o] = Math.min(rests - 0.05, Math.max(seat[o] - 0.1, rests - 0.3 - 0.6 * near[o])); base[o] = Math.max(seat[o], back[o]); }
  }
  // anything else rests on the highest thing under each part of it, smoothed over the way cloth would follow it
  const B = p.flat ? Math.max(na, nb) : 4, ga = Math.ceil(na / B), gb = Math.ceil(nb / B), R = Math.max(1, Math.round(0.28 / (B * da))), rest = new Float32Array(ga * gb).fill(-9), weight = new Float32Array(ga * gb);
  for (let j = 0, o = 0; j < nb; j++) for (let i = 0; i < na; i++, o++) if (cover[o] > 0) { const q = ((j / B) | 0) * ga + ((i / B) | 0); weight[q] = 1; if (base[o] > rest[q]) rest[q] = base[o]; }
  const lanes = (f) => { for (let b = 0; b < gb; b++) f((k) => b * ga + k, ga); for (let a = 0; a < ga; a++) f((k) => k * ga + a, gb); };
  lanes((at, len) => { const old = Array.from({ length: len }, (_, k) => rest[at(k)]); for (let k = 0; k < len; k++) { let top = -9; for (let q = Math.max(0, k - R); q <= Math.min(len - 1, k + R); q++) if (old[q] > top) top = old[q]; rest[at(k)] = top; } });
  for (let q = 0; q < rest.length; q++) if (!weight[q]) rest[q] = 0;
  for (let pass = 0; pass < 2; pass++) lanes((at, len) => { const s = Array.from({ length: len }, (_, k) => rest[at(k)]), t = Array.from({ length: len }, (_, k) => weight[at(k)]); for (let k = 0; k < len; k++) { let x = 0, y = 0; for (let q = Math.max(0, k - R); q <= Math.min(len - 1, k + R); q++) { x += s[q]; y += t[q]; } rest[at(k)] = x; weight[at(k)] = y; } });
  const top = new Float32Array(n);
  for (let j = 0, o = 0; j < nb; j++) for (let i = 0; i < na; i++, o++) {
    const low = p.flat ? back[o] : base[o] - 0.1; if (cover[o] <= 0) { top[o] = low; continue; } if (p.flat) { top[o] = low + (rests + rise[o] - low) * cover[o]; continue; }
    const x = clamp((i + 0.5) / B - 0.5, 0, ga - 1), y = clamp((j + 0.5) / B - 0.5, 0, gb - 1), ci = Math.min(Math.max(0, ga - 2), x | 0), cj = Math.min(Math.max(0, gb - 2), y | 0), u = x - ci, v = y - cj; let s = 0, t = 0;
    for (const [q, k] of [[cj * ga + ci, (1 - u) * (1 - v)], [cj * ga + Math.min(ga - 1, ci + 1), u * (1 - v)], [Math.min(gb - 1, cj + 1) * ga + ci, (1 - u) * v], [Math.min(gb - 1, cj + 1) * ga + Math.min(ga - 1, ci + 1), u * v]]) { s += rest[q] * k; t += weight[q] * k; }
    top[o] = low + (Math.max(base[o], (t > 0 ? s / t : base[o]) + rise[o]) - low) * cover[o];
  }
  const smooth = top.slice();
  for (let j = 1; j < nb - 1; j++) for (let i = 1; i < na - 1; i++) { const o = j * na + i; if (cover[o] > 0) smooth[o] = (4 * top[o] + 2 * (top[o - 1] + top[o + 1] + top[o - na] + top[o + na]) + top[o - na - 1] + top[o - na + 1] + top[o + na - 1] + top[o + na + 1]) / 16; }

  // mesh: the sculpted face, an underside, and a skirt between them
  const id = new Int32Array(n).fill(-1); let count = 0; for (let j = 0; j < cb; j++) for (let i = 0; i < ca; i++) if (cells[j * ca + i]) for (const o of [j * na + i, j * na + i + 1, (j + 1) * na + i, (j + 1) * na + i + 1]) if (id[o] < 0) id[o] = count++;
  const V = new Float32Array(count * 6), M = new Uint8Array(count), T = [];
  for (let o = 0; o < n; o++) { if (id[o] < 0) continue; const q = id[o] * 3, w = (id[o] + count) * 3, low = p.flat ? back[o] - (seat[o] > -90 ? 0.2 : 0.04) : Math.min(0, base[o]) - 0.3 / K - 0.1; M[id[o]] = what[o]; for (let k = 0; k < 3; k++) { V[q + k] = pos[o * 3 + k] + smooth[o] * K * nrm[o * 3 + k]; V[w + k] = pos[o * 3 + k] + low * K * nrm[o * 3 + k]; } }
  for (let j = 0; j < cb; j++) for (let i = 0; i < ca; i++) {
    if (!cells[j * ca + i]) continue; const o = j * na + i, a = id[o], b = id[o + 1], c = id[o + na], d = id[o + na + 1], k = count;
    if (Math.abs(smooth[o] - smooth[o + na + 1]) <= Math.abs(smooth[o + 1] - smooth[o + na])) T.push(a, b, d, a, d, c, a + k, d + k, b + k, a + k, c + k, d + k); else T.push(a, b, c, b, d, c, a + k, c + k, b + k, b + k, c + k, d + k);
    const wall = (x, y) => T.push(x, x + k, y + k, x, y + k, y); if (!j || !cells[(j - 1) * ca + i]) wall(a, b); if (i === ca - 1 || !cells[j * ca + i + 1]) wall(b, d); if (j === cb - 1 || !cells[(j + 1) * ca + i]) wall(d, c); if (!i || !cells[j * ca + i - 1]) wall(c, a);
  }
  // its height, so whatever is added next can rest on top of it
  const tops = []; if (surf.o && !p.flat) for (let o = 0; o < n; o++) if (cover[o] > 0.5 && smooth[o] * K > h[under[o]]) tops.push([under[o], smooth[o] * K]);
  return { positions: V, indices: Uint32Array.from(T), mats: M, points: count, tops };
}

const unitOf = (l) => { const g = l.art.kind === 'gear' ? gearInfo(l.art.name) : undefined; return clamp(l.size / (g?.size ?? 4), 0.5, 6); };
const inUnits = (l, K) => ({ ...l, size: l.size / K, sink: l.sink / K });
/** Every accessory of a panel, each resting on the ones before it. mats: what each of the first `points` points is made of. */
export function buildGear(layers, ground, fields, mirrored, cell = 0.05) {
  const on = { ...ground, h: ground.h.slice() }, out = [], bolt = fields({ kind: 'gear', name: 'anchor' });
  for (const raw of layers) {
    const field = !raw.hidden && fields(raw.art); if (!field) continue; const K = unitOf(raw), l = inUnits(asSeen(raw, mirrored), K), surf = new Surface(on, K);
    const parts = patchesFor(l, surf, on.panel.frameAt(raw.x, raw.y), field, bolt).map((p) => sculpt(p, l, surf, cell));
    for (const { tops, ...m } of parts) { if (m.indices.length) out.push({ id: raw.id, ...m }); for (const [q, z] of tops) if (z > on.h[q]) on.h[q] = z; }
  }
  return out;
}
/** One accessory on a fixed spot: frame { p, n, up, right }. */
export function gearAt(layer, frame, field, cell = 0.05) { const K = unitOf(layer), l = inUnits(layer, K), surf = new Surface(null, K); const { tops, ...m } = sculpt(patchesFor(l, surf, frame, field)[0], l, surf, cell); return m; }
