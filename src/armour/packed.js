// Height maps as small files: whole steps of `unit`, each stored as the change from its neighbours, then deflated.
import { deflateSync, inflateSync } from 'fflate';

export function pack(a, unit, w) {
  const n = a.length, q = Int32Array.from(a, (x) => Math.round(x / unit)), b = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) { const l = i % w ? q[i - 1] : 0, u = i >= w ? q[i - w] : 0, c = i % w && i >= w ? q[i - w - 1] : 0, d = q[i] - (l + u - c), z = (d << 1) ^ (d >> 31); b[i] = z & 255; b[i + n] = (z >> 8) & 255; b[i + 2 * n] = (z >> 16) & 255; }
  return deflateSync(b, { level: 9 });
}
export function unpack(bytes, { n, w, unit }) {
  const b = inflateSync(bytes), q = new Int32Array(n), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const l = i % w ? q[i - 1] : 0, u = i >= w ? q[i - w] : 0, c = i % w && i >= w ? q[i - w - 1] : 0, z = b[i] | (b[i + n] << 8) | (b[i + 2 * n] << 16); q[i] = ((z >>> 1) ^ -(z & 1)) + l + u - c; out[i] = q[i] * unit; }
  return out;
}
