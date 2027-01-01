// The coordinates a panel is described in: u runs to the right and v up as seen from outside, both in mm, and r is the
// height out from the frame's axis (kind 'cyl', u = angle x ref) or plane (kind 'plane'). Pure maths, shared with tools/.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** def: { kind, o: origin, up, out, ref }. Returns { to(x, y, z) → [u, v, r], from(u, v, r) → [x, y, z], dir(u) }. */
export function makeFrame({ kind, o, up, out, ref = 1 }) {
  const V = unit(up), W = unit(out.map((c, k) => c - V[k] * dot(out, V))), U = cross(V, W), cyl = kind === 'cyl';
  return {
    U, V, W, cyl, ref,
    to(x, y, z) {
      const d = [x - o[0], y - o[1], z - o[2]], a = dot(d, U), b = dot(d, V), c = dot(d, W);
      return cyl ? [Math.atan2(a, c) * ref, b, Math.hypot(a, c)] : [a, b, c];
    },
    /** Direction r grows in. */
    dir(u) { if (!cyl) return W; const s = Math.sin(u / ref), c = Math.cos(u / ref); return [W[0] * c + U[0] * s, W[1] * c + U[1] * s, W[2] * c + U[2] * s]; },
    from(u, v, r) { const d = this.dir(u), a = cyl ? 0 : u; return [0, 1, 2].map((k) => o[k] + V[k] * v + U[k] * a + d[k] * r); },
  };
}
