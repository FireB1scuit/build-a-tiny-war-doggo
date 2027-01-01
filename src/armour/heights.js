// How high everything stands above a plain panel: trims, patterns, rivets, symbols and battle damage.
// After pauldron-forge, reworked for panels of any outline.
import { clamp, localCoords, MAX_CARVE } from './panel.js';
import { asSeen, isGear, artKey } from './design.js';
import { LAYOUTS, STAMPED, STAMP_DETAILS, chainAt, chainPeriod, cov, detailAt, detailPeriod, edgeAt, fitRuns, hash, lattice, patternAt, pieceAt, pieceOf, profileAt, reachOf, stamp } from './patterns.js';
import { ART_PX, MASK_N, reliefAt, sample } from './relief.js';
import { distanceTo } from './distance.js';

/** Weights carried for colouring: trim, symbol, detail, pattern. */
export const ZONES = 4;
const TALLEST = 8;

/** Visits every grid point within r of (u, v), with its place in the frame f. */
function forNear(g, f, r, fn) {
  const o = clamp(Math.round((f.v - g.v0) / g.dv), 0, g.nv - 1) * g.nu + clamp(Math.round((f.u - g.u0) / g.du), 0, g.nu - 1);
  const ru = Math.ceil((r * 1.25) / (g.mu[o] * g.du)) + 1, rv = Math.ceil((r * 1.25) / (g.mv[o] * g.dv)) + 1, ci = (f.u - g.u0) / g.du, cj = (f.v - g.v0) / g.dv;
  for (let j = Math.max(0, Math.ceil(cj - rv)); j <= Math.min(g.nv - 1, cj + rv); j++) for (let i = Math.max(0, Math.ceil(ci - ru)); i <= Math.min(g.nu - 1, ci + ru); i++) { const q = j * g.nu + i, [a, b] = localCoords(f, g.pos, g.nrm, q * 3); if (a * a + b * b <= r * r) fn(q, a, b); }
}
const bilinear = (m, u, v) => { const x = clamp((u - m.u0) / m.step, 0, m.nu - 1.001), y = clamp((v - m.v0) / m.step, 0, m.nv - 1.001), i = x | 0, j = y | 0, s = x - i, t = y - j, o = j * m.nu + i, h = m.h; return (h[o] * (1 - s) + h[o + 1] * s) * (1 - t) + (h[o + m.nu] * (1 - s) + h[o + m.nu + 1] * s) * t; };

/** Signed distance (mm, + inside) to a backing plate of radius r. */
export function plateDist(shape, a, b, r) {
  switch (shape) {
    case 'circle': return r - Math.hypot(a, b);
    case 'ring': return r * 0.09 - Math.abs(Math.hypot(a, b) - r * 0.94);
    case 'square': return r * 0.9 - Math.max(Math.abs(a), Math.abs(b));
    case 'diamond': return (r * 1.3 - Math.abs(a) - Math.abs(b)) * 0.7071;
    case 'hex': return r * 0.92 - Math.max(Math.abs(b), Math.abs(b) * 0.5 + Math.abs(a) * 0.866);
    case 'shield': { const w = r * 0.88, top = r * 0.95 - b, x = Math.abs(a); if (b > 0) return Math.min(top, w - x); const R = w * 1.45, cx = w - R; return Math.min(top, R - Math.hypot(x - cx, b)); }
    default: return -1e3;
  }
}
const pxOf = (field) => field.px ?? ART_PX, nOf = (field) => field.n ?? MASK_N;
function place(d, panel, fields, mirrored) {
  return d.symbols.flatMap((raw) => {
    const field = !raw.hidden && !isGear(raw.art) && fields(raw.art); if (!field) return [];
    const layer = asSeen(raw, mirrored), mm = layer.size / pxOf(field), r = (layer.rotation * Math.PI) / 180, plate = layer.plate === 'none' ? 0 : (layer.size / 2) * layer.plateSize * 1.45;
    return [{ layer, field, mm, c: Math.cos(r), s: Math.sin(r), frame: panel.frameAt(layer.x, layer.y), thick: field.thickest * mm + layer.weight, reach: Math.max(Math.hypot(field.halfW * layer.stretch, field.halfH) * mm + Math.max(0, layer.weight), plate) + Math.max(0, layer.gap) + 0.3 }];
  });
}
const turn = (p, a, b) => [a * p.c - b * p.s, a * p.s + b * p.c];
const texel = (p, a, b) => { const n = nOf(p.field) / 2; return [(p.layer.flip ? -a : a) / p.layer.stretch / p.mm + n, n - b / p.mm]; };
const layerDist = (p, a, b) => { const [u, v] = texel(p, a, b); return sample(p.field.dist, u, v, nOf(p.field)) * p.mm * Math.min(1, p.layer.stretch) + p.layer.weight; };

/**
 * d: a panel design. g: panel.grid(). fields(art): prepared artwork. kit: { trim: the original trim as a height map }.
 * k: scaleOf(panel), for the size of battle damage. Returns { h, w } per grid point.
 */
export function computeHeights(d, panel, g, fields, { kit, mirrored = false, k = 2 } = {}) {
  const N = g.nu * g.nv, { pos, nrm } = g, e = g.mm * 2.2, S = d.surface, h = new Float32Array(N), w = new Float32Array(N * ZONES), room = new Float32Array(N), keep = new Float32Array(N).fill(1), crisp = new Uint8Array(N);
  const put = (i, z, v) => { const o = i * ZONES + z; if (v > w[o]) w[o] = v; }, placed = place(d, panel, fields, mirrored), at = (i) => [g.u0 + (i % g.nu) * g.du, g.v0 + ((i / g.nu) | 0) * g.dv];
  const solid = (p) => p.layer.height !== 0 || p.layer.plate !== 'none';

  // symbols keep patterns away from themselves
  for (const p of placed) if (solid(p)) forNear(g, p.frame, p.reach, (i, x, y) => {
    const [a, b] = turn(p, x, y); let q = layerDist(p, a, b); if (p.layer.plate !== 'none') q = Math.max(q, plateDist(p.layer.plate, a, b, (p.layer.size / 2) * p.layer.plateSize));
    const c = 1 - cov(q + p.layer.gap, e); if (c < keep[i]) keep[i] = c;
  });

  // --- trims: each stretch of edge has one of the two, or none
  const runs = panel.runs.map((r, n) => {
    const T = d.trims[d.edges[r.side === 'all' ? 'top' : r.side] - 1]; if (!T || T.profile === 'none') return null;
    const kitTrim = T.profile === 'kit', chain = T.profile === 'chain', ends = r.closed ? 0 : T.width, span = [[ends * 0.5 + 0.06, r.length - ends * 0.5 - 0.06]], band = [[ends + 0.06, r.length - ends - 0.06]];
    const shaped = !kitTrim && !chain && T.edge !== 'straight', repeat = !kitTrim && !chain && T.detail !== 'none' && !STAMP_DETAILS.has(T.detail);
    return { T, n, r, kitTrim, chain, shaped, repeat, width: T.width, edge: shaped && fitRuns([[r.closed ? 0 : T.width + T.edgeDepth, r.length - (r.closed ? 0 : T.width + T.edgeDepth)]], T.edgeSize, pieceOf('edge', 0)), det: repeat && fitRuns(band, detailPeriod(T.detail, T.detailSize), pieceOf(T.detail, T.width)), link: chain && fitRuns(span, chainPeriod(T.width), pieceOf('chain', 0)) };
  });
  const anyKit = runs.some((r) => r?.kitTrim) && kit?.trim;
  for (let i = 0; i < N; i++) {
    const q = g.d[i], R = runs[g.run[i]]; room[i] = q; if (q < -3 * g.mm || !R) continue;
    if (R.kitTrim) { if (!anyKit) continue; const z = bilinear(kit.trim, ...at(i)); h[i] = z * (R.T.height / 0.6); put(i, 0, clamp((z - 0.12) * 6, 0, 1)); continue; }
    const { T } = R, s = g.along[i]; let lim = T.width, det = 0;
    if (R.shaped) { const p = pieceAt(R.edge, s, 0); if (p) lim += T.edgeDepth * edgeAt(T.edge, p.q, p.fit.period); }
    room[i] = q - lim; const c = cov(lim - q, e); if (c <= 0) continue;
    let z;
    if (R.chain) { const p = pieceAt(R.link, s, 0); z = p ? T.height * chainAt(p.q, q - T.width / 2, T.width, p.fit.period, p.q > 0 && p.q < p.fit.last * p.fit.period) : 0; if (z > 0.02) put(i, 0, c); } else { z = T.height * profileAt(T.profile, Math.max(0, q) / lim, T.width, e); put(i, 0, c); }
    if (R.repeat) { const p = pieceAt(R.det, s, q - T.width / 2); if (p) { const x = p.q + (T.detail === 'notches' ? 0 : p.fit.period / 2); det = detailAt(T.detail, x, q - T.width / 2, T.width, (T.detailSize * p.fit.period) / detailPeriod(T.detail, T.detailSize), e); z += T.detailHeight * det; put(i, 2, det * c); } }
    h[i] = z * c;
  }
  // how far the open plate is from the original trim, which has no set width
  if (anyKit) { const on = Uint8Array.from(h, (z, i) => runs[g.run[i]]?.kitTrim && Math.abs(z) > 0.12), far = distanceTo(on, g.nu, g.nv); for (let i = 0; i < N; i++) room[i] = Math.min(room[i], on[i] ? -g.mm : far[i] * g.mm - g.mm); }

  // --- surface pattern
  const free = !LAYOUTS.has(S.pattern), rot = ((mirrored ? -S.rotation : S.rotation) * Math.PI) / 180, cs = Math.cos(rot), sn = Math.sin(rot), sx = mirrored ? -1 : 1, carve = clamp(S.height, -MAX_CARVE, 3);
  const midT = (panel.box[2] + panel.box[3]) / 2;
  if (S.pattern !== 'smooth' && carve && !STAMPED.has(S.pattern)) for (let i = 0; i < N; i++) {
    if (room[i] < S.margin - e || keep[i] === 0 || g.d[i] < -3 * g.mm) continue;
    const s0 = g.s[i] * sx, t0 = g.t[i] - (free ? 0 : midT), raw = patternAt(S.pattern, s0 * cs - t0 * sn, s0 * sn + t0 * cs, S.size, e, S.seed), within = cov(room[i] - S.margin, e) * keep[i];
    h[i] += carve * raw * within; put(i, 3, (S.pattern === 'cracks' ? 1 - raw : raw) * within);
  }
  /** One small raised (or sunken) piece. up: which way its top points, in the panel's own axes. */
  const stampAt = (u, v, kind, r, height, art, up) => {
    const f = panel.frameAt(u, v); let c = 1, s = 0; if (up) { const l = Math.hypot(...up) || 1; c = up[1] / l; s = up[0] / l; }
    const i0 = clamp(Math.round((v - g.v0) / g.dv), 0, g.nv - 1) * g.nu + clamp(Math.round((u - g.u0) / g.du), 0, g.nu - 1), ground = h[i0], mm = (2 * r) / ART_PX;
    forNear(g, f, r * 1.5, (i, x, y) => {
      const a = x * c - y * s, b = x * s + y * c, q = art ? reliefAt('round', sample(art.dist, (mirrored ? -a : a) / mm + MASK_N / 2, MASK_N / 2 - b / mm) * mm, 0.6, art.thickest * mm, e) : stamp(kind, a, b, r, e);
      if (q <= 0) return; h[i] = height >= 0 ? Math.max(h[i], ground + height * q) : Math.min(h[i], ground + height * q); put(i, 2, Math.min(1, q * 3));
    });
  };
  const index = (s, t) => { // the grid point this far over the surface from the middle
    let i = clamp(Math.round((s - g.u0) / g.du), 0, g.nu - 1), j = clamp(Math.round((t - g.v0) / g.dv), 0, g.nv - 1);
    for (let n = 0; n < 12; n++) { const o = j * g.nu + i, di = Math.round((s - g.s[o]) / (g.mu[o] * g.du)), dj = Math.round((t - g.t[o]) / (g.mv[o] * g.dv)); if (!di && !dj) return o; const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= g.nu || y >= g.nv) return -1; i = x; j = y; } return j * g.nu + i;
  };
  if (STAMPED.has(S.pattern) && carve) {
    const art = S.pattern === 'icon' ? fields(S.art) : undefined;
    if (S.pattern !== 'icon' || art) {
      const gap = Math.max(S.size, 1), r = gap * (S.pattern === 'icon' ? 0.42 : S.pattern === 'rivets' ? 0.2 : 0.3), reach = Math.hypot(panel.box[1] - panel.box[0], panel.box[3] - panel.box[2]) * 0.75, todo = [];
      for (const [ls, lt] of lattice(gap, reach, reach * 2)) {
        const t0 = lt - reach, o = index((ls * cs + t0 * sn) * sx, -ls * sn + t0 * cs); if (o < 0 || g.d[o] < r * 1.05 || room[o] < S.margin + r * 0.9) continue;
        if (!placed.some((p) => { if (!solid(p)) return false; const [a, b] = turn(p, ...localCoords(p.frame, pos, nrm, o * 3)); let q = layerDist(p, a, b); if (p.layer.plate !== 'none') q = Math.max(q, plateDist(p.layer.plate, a, b, (p.layer.size / 2) * p.layer.plateSize)); return q > -(p.layer.gap + r); })) todo.push(at(o));
      }
      for (const [u, v] of todo) stampAt(u, v, S.pattern, r, carve, art);
    }
  }

  // --- separate pieces along the trims
  const spots = [];
  for (const R of runs) {
    if (!R || R.kitTrim || R.chain || !STAMP_DETAILS.has(R.T.detail) || !R.T.detailHeight) continue;
    const { T, r: run } = R, art = T.detail === 'icon' ? fields(T.detailArt) : undefined; if (T.detail === 'icon' && !art) continue;
    const r = Math.min(T.detailSize / 2, (T.width * 0.48) / reachOf(T.detail)), L = run.length, inset = run.closed ? 0 : Math.min(T.width / 2, L / 2), len = L - 2 * inset; if (L < r * 2.2) continue;
    let n = Math.max(run.closed ? 3 : 0, Math.round(len / Math.max(T.detailGap, r * 2.2))); if (!n && len > r * 2.4) n = 1;
    for (let q = 0; q < n + (run.closed ? 0 : 1); q++) {
      const s = n ? inset + (len * q) / n : L / 2, p = panel.onRun(R.n, s, T.width / 2), P = panel.point(p.u, p.v);
      if (spots.some((x) => Math.hypot(x[0] - P[0], x[1] - P[1], x[2] - P[2]) < r * 1.9)) continue; spots.push(P); stampAt(p.u, p.v, T.detail, r, T.detailHeight, art, p.dir);
    }
  }

  // --- symbols, each lying over the ones before it
  const stack = new Float32Array(N);
  placed.forEach((p, n) => {
    const { layer, field } = p;
    if (field.kit) { // a piece of the original: put back just as it was, whatever is under it
      forNear(g, p.frame, p.reach, (i, x, y) => {
        const [a, b] = turn(p, x, y), [u, v] = texel(p, a, b), c = sample(field.cover, u, v, field.n); if (c <= 0) return;
        const z = sample(field.high, u, v, field.n) * layer.height; h[i] += (z - h[i]) * c; stack[i] = Math.max(stack[i], h[i] * c); if (c > 0.5) crisp[i] = 1; put(i, 1, c); w[i * ZONES] *= 1 - c;
      }); return;
    }
    const lh = Math.max(layer.height, -MAX_CARVE), pr = (layer.size / 2) * layer.plateSize; let base = 0;
    // one that overlaps another lies level across it
    if (lh > 0 && n) { let over = 0, all = 0; forNear(g, p.frame, p.reach, (i, x, y) => { const [a, b] = turn(p, x, y); if (layerDist(p, a, b) > 0 || (layer.plate !== 'none' && plateDist(layer.plate, a, b, pr) > 0)) { all++; if (stack[i] > 0.02) { over++; base = Math.max(base, stack[i]); } } }); if (over < all * 0.01) base = 0; }
    forNear(g, p.frame, p.reach, (i, x, y) => {
      const [a, b] = turn(p, x, y); let cover = 0, rise = 0;
      if (layer.plate !== 'none') { const c = cov(plateDist(layer.plate, a, b, pr), e); rise = layer.plateHeight * c; cover = c; put(i, 0, c * 0.999); }
      const dist = layerDist(p, a, b); if (dist < -e && !cover) return;
      let v = dist < -e ? 0 : reliefAt(layer.relief, dist, layer.soft, p.thick, e); if (dist >= -e && layer.relief === 'depth' && field.lum) v = cov(dist, e) * (0.08 + 0.92 * sample(field.lum, ...texel(p, a, b)));
      cover = Math.max(cover, cov(dist, e)); rise += lh * v; const now = base ? stack[i] * (1 - cover) + base * cover + rise : stack[i] + rise; h[i] += now - stack[i]; stack[i] = now; put(i, 1, cov(dist, e));
    });
  });

  // --- loose rivets go on top of whatever is there
  for (const r of d.rivets) {
    const f = panel.frameAt(r.u, r.v), o = clamp(Math.round((r.v - g.v0) / g.dv), 0, g.nv - 1) * g.nu + clamp(Math.round((r.u - g.u0) / g.du), 0, g.nu - 1), ground = h[o];
    forNear(g, f, r.r * 1.1, (i, a, b) => { const q = Math.hypot(a, b) / r.r; if (q >= 1) return; h[i] = Math.max(h[i], ground + r.h * Math.sqrt(1 - q * q)); put(i, 2, Math.min(1, (1 - q) * 6)); });
  }

  if (S.scratches || S.dents || S.bullets || S.chips) wear(d, panel, g, h, e, k, runs);
  soften(h, 1, g, crisp); soften(w, ZONES, g);
  for (let i = 0; i < N; i++) h[i] = clamp(h[i], -MAX_CARVE, TALLEST);
  return { h, w };
}

/** Blends each point with its neighbours, so walls crossing the grid at an angle don't look stepped. */
function soften(a, n, { nu, nv }, skip) {
  const t = new Float32Array(a.length), row = nu * n, was = skip && a.slice();
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) for (let c = 0; c < n; c++) { const o = (j * nu + i) * n + c; t[o] = i && i < nu - 1 ? (a[o - n] + 2 * a[o] + a[o + n]) / 4 : a[o]; }
  for (let j = 0; j < nv; j++) for (let k = 0, o = j * row; k < row; k++, o++) a[o] = j && j < nv - 1 ? (t[o - row] + 2 * t[o] + t[o + row]) / 4 : t[o];
  if (skip) for (let i = 0; i < skip.length; i++) if (skip[i]) a[i] = was[i];
}

/** Battle damage goes over everything. k: how large it is. */
function wear(d, panel, g, h, e, k, runs) {
  const S = d.surface, seed = S.seed * 101, [u0, u1, v0, v1] = panel.box, deep = S.wearDepth;
  const spot = (n, salt) => { for (let t = 0; t < 12; t++) { const u = u0 + (u1 - u0) * hash(n, salt + t * 7, seed), v = v0 + (v1 - v0) * hash(n, salt + 1 + t * 7, seed), o = Math.round((v - g.v0) / g.dv) * g.nu + Math.round((u - g.u0) / g.du); if (g.d[o] > 0.3) return panel.frameAt(u, v); } return null; };
  for (let n = 0; n < S.dents; n++) {
    const f = spot(n, 100); if (!f) continue; const r = (0.5 + hash(n, 12, seed) * 0.9) * k, squash = 0.6 + hash(n, 13, seed) * 0.4, an = hash(n, 14, seed) * 3, c = Math.cos(an), s = Math.sin(an);
    forNear(g, f, r * 1.1, (i, x, y) => { const a = x * c - y * s, b = x * s + y * c, q = Math.hypot(a, b / squash) / r; if (q < 1) h[i] -= deep * 0.9 * (1 - q * q) ** 2; });
  }
  for (let n = 0; n < S.bullets; n++) {
    const f = spot(n, 200); if (!f) continue; const r = (0.28 + hash(n, 22, seed) * 0.2) * k, ph = hash(n, 23, seed) * 6;
    forNear(g, f, r * 2.4, (i, a, b) => { const q = Math.hypot(a, b) / (r * (1 + 0.07 * Math.sin(Math.atan2(b, a) * 3 + ph))); if (q < 1) h[i] -= deep * 1.6 * Math.sqrt(1 - q * q); else if (q < 1.6) h[i] += deep * 0.3 * Math.sin(((q - 1) / 0.6) * Math.PI); });
  }
  for (let n = 0; n < S.scratches; n++) {
    const f = spot(n, 300); if (!f) continue;
    const len = (0.8 + hash(n, 32, seed) ** 2 * 3.5) * k, an = (hash(n, 33, seed) - 0.5) * 2.4 + 0.7, wd = Math.max(e * 1.4, (0.07 + hash(n, 34, seed) * 0.12) * k), dep = deep * (0.5 + 0.7 * hash(n, 35, seed)), c = Math.cos(an), s = Math.sin(an), bow = ((hash(n, 36, seed) - 0.5) * 0.12) / k;
    forNear(g, f, len / 2 + 0.3, (i, a, b) => { const u = a * c + b * s, v = -a * s + b * c - bow * u * u, q = 1 - (u / (len / 2)) ** 2; if (q <= 0) return; const m = Math.abs(v) / (wd * (0.35 + 0.65 * q)); if (m < 1) h[i] -= dep * (1 - m) * Math.min(1, q * 1.6); });
  }
  const on = runs.filter((r) => r), total = on.reduce((t, r) => t + r.r.length, 0);
  for (let n = 0; n < S.chips && total; n++) { // bites out of the trim's inner edge
    let s = hash(n, 41, seed) * total, R = on[0]; for (const r of on) { R = r; if (s < r.r.length) break; s -= r.r.length; }
    const p = panel.onRun(R.n, s, R.width), f = panel.frameAt(p.u, p.v), r = (0.18 + hash(n, 42, seed) * 0.3) * k * 1.3, ph = hash(n, 43, seed) * 6;
    forNear(g, f, r * 1.5, (i, a, b) => { const q = Math.hypot(a, b) / (r * (1 + 0.25 * Math.sin(Math.atan2(b, a) * 3 + ph))); if (q < 1 && h[i] > 0) h[i] = Math.max(0, h[i] - deep * 2.5 * (1 - q * q)); });
  }
}

/** An original piece as artwork: q from the panel file, H its heights, A where it is. */
export function kitField(q, H, A, makeField) {
  const n = Math.max(q.w, q.t) + 3, high = new Float32Array(n * n), cover = new Float32Array(n * n), alpha = new Uint8Array(n * n); // w and t are odd, so points fall on points
  for (let y = 0; y < q.t; y++) for (let x = 0; x < q.w; x++) { const i = y * q.w + x, o = (n / 2 + (q.t - 1) / 2 - y) * n + x + n / 2 - (q.w - 1) / 2; high[o] = H[i]; cover[o] = A[i]; alpha[o] = A[i] * 255; } // upright, like all artwork
  return { ...makeField({ n, alpha }), kit: true, px: Math.max(q.w, q.t), high, cover };
}
export { artKey };
