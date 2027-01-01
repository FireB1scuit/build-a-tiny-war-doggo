// Turns heights over a panel into a closed solid: sculpted face, flat underside buried in the part, and walls round
// the outline, which is followed exactly.

/**
 * g: Panel.grid. h: height at every grid point. base: how deep the underside lies (a number, or one per point).
 * weights: optional n values per point to carry along. Returns { positions, indices, weights, top } where `top` counts the
 * triangles of the face; the underside's points follow the face's in the same order.
 */
export function buildSkin(g, h, base, weights, n = 0) {
  const { nu, nv, pos, nrm, d } = g, P = [], T = [], Q = [], id = new Int32Array(nu * nv).fill(-1), onH = new Map(), onV = new Map(), low = [];
  const tiny = g.mm * 0.02, D = (o) => (Math.abs(d[o]) < tiny ? (d[o] < 0 ? -tiny : tiny) : d[o]), deep = typeof base === 'number' ? () => base : (o) => base[o];
  const add = (a, b, t) => { // point between grid points a and b
    const q = P.length / 3, w = (k) => a * 3 + k, z = b * 3, ha = h[a], hb = h[b], da = deep(a), db = deep(b), x = [], y = [];
    for (let k = 0; k < 3; k++) { const pa = pos[w(k)], pb = pos[z + k], na = nrm[w(k)], nb = nrm[z + k], p = pa + (pb - pa) * t, m = na + (nb - na) * t; x[k] = p + m * (ha + (hb - ha) * t); y[k] = p - m * (da + (db - da) * t); }
    P.push(...x); low.push(...y); for (let k = 0; k < n; k++) Q.push(weights[a * n + k] + (weights[b * n + k] - weights[a * n + k]) * t); return q;
  };
  const node = (o) => (id[o] < 0 ? (id[o] = add(o, o, 0)) : id[o]);
  const cut = (a, b, map) => { let q = map.get(a); if (q === undefined) { const x = D(a), y = D(b); map.set(a, (q = add(a, b, x / (x - y)))); } return q; };
  const walls = [];
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    const o = j * nu + i, c = [o, o + 1, o + nu + 1, o + nu], ins = c.map((q) => D(q) > 0), count = ins[0] + ins[1] + ins[2] + ins[3]; if (!count) continue;
    if (count === 4) { const [a, b, e, f] = c.map(node); if (Math.abs(h[c[0]] - h[c[2]]) <= Math.abs(h[c[1]] - h[c[3]])) T.push(a, b, e, a, e, f); else T.push(a, b, f, b, e, f); continue; }
    const side = (k) => [() => cut(c[0], c[1], onH), () => cut(c[1], c[2], onV), () => cut(c[3], c[2], onH), () => cut(c[0], c[3], onV)][k]();
    const fan = (L) => { for (let k = 1; k < L.length - 1; k++) T.push(L[0], L[k], L[k + 1]); };
    if (count === 2 && ins[0] === ins[2]) { // opposite corners: kept apart
      for (let k = 0; k < 4; k++) if (ins[k]) { const a = side(k), b = side((k + 3) % 4); fan([node(c[k]), a, b]); walls.push(a, b); } continue;
    }
    const L = []; let out = -1, back = -1; for (let k = 0; k < 4; k++) { if (ins[k]) L.push(node(c[k])); if (ins[k] !== ins[(k + 1) % 4]) { const q = side(k); L.push(q); if (ins[k]) out = q; else back = q; } } fan(L); walls.push(out, back);
  }
  const top = T.length / 3, N = P.length / 3, all = new Float32Array(N * 6); all.set(P); all.set(low, N * 3);
  const idx = new Uint32Array(T.length * 2 + walls.length * 3); idx.set(T); let o = T.length; for (let k = 0; k < T.length; k += 3) { idx[o++] = T[k] + N; idx[o++] = T[k + 2] + N; idx[o++] = T[k + 1] + N; }
  for (let k = 0; k < walls.length; k += 2) { const a = walls[k], b = walls[k + 1]; idx[o++] = b; idx[o++] = a; idx[o++] = a + N; idx[o++] = b; idx[o++] = a + N; idx[o++] = b + N; }
  return { positions: all, indices: idx, weights: n ? Float32Array.from(Q) : null, top, points: N };
}
