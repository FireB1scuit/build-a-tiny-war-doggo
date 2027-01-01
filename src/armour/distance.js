// Exact distance (in cells) from every point of a grid to the nearest one where on[i] is true.
export function distanceTo(on, nu, nv) {
  const INF = 1e12, g = Float64Array.from(on, (v) => (v ? 0 : INF)), n = Math.max(nu, nv), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), f = new Float64Array(n);
  const pass = (off, st, len) => {
    for (let q = 0; q < len; q++) f[q] = g[off + q * st];
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) { let s; do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; d[q] = f[v[j]] + (q - v[j]) ** 2; } for (let q = 0; q < len; q++) g[off + q * st] = d[q];
  };
  for (let x = 0; x < nu; x++) pass(x, nu, nv); for (let y = 0; y < nv; y++) pass(y * nu, 1, nu);
  return Float32Array.from(g, Math.sqrt);
}
