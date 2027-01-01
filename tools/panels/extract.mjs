// Sorts what stands on a panel into edge trim, loose pieces (icons) and rivets, so the app can put any of it back.
import { PANELS, TWINS, ICONS, twin } from './defs.mjs';
import { measure, stepOf } from './panel.mjs';
import { distanceTo, flood, open, paint, plateAt } from './fit.mjs';
import { outline } from './outline.mjs';

/** Decoration is followed this far under trims that are solids of their own, and the open plate this far (mm). */
export const TUCK = 1.1, HIDE = 1.3;
export const iconArea = (M, poly) => { const m = paint(M.def, M, [poly]); return M.under ? m.map((x, i) => (x && M.under[i] < TUCK ? 1 : 0)) : m; };

const done = new Map();
export function measured(id, dir) { if (!done.has(id)) done.set(id, TWINS[id] ? measure(twin(id), dir, { step: stepOf(PANELS[TWINS[id].like]), base: measured(TWINS[id].like, dir) }) : measure(PANELS[id], dir)); return done.get(id); }

/** Lowest (or highest) value within a disc, by rows and columns: near enough round for this. */
function lowest(h, nu, nv, px, sign = 1) {
  const run = (src, n, m, st, ln) => { const out = new Float32Array(src.length); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { let b = Infinity; for (let k = Math.max(0, i - px); k <= Math.min(n - 1, i + px); k++) b = Math.min(b, src[j * ln + k * st] * sign); out[j * ln + i * st] = b * sign; } return out; };
  return run(run(h, nu, nv, 1, nu), nv, nu, nu, 1);
}

/** { panel: what the app needs to rebuild the plate, relief: what the kit has on it } */
export function extract(id, dir) {
  const P = measured(id, dir), { def, nu, nv, step, dom, S } = P, N = nu * nv, u = (x) => def.u[0] + x * step, v = (y) => def.v[0] + y * step, h = Float32Array.from(P.h, (x, i) => (dom[i] && x === x ? x : 0));
  // heights just outside the outline carry on, so nothing fades out at the edge
  const spread = (f, on, px) => { let ring = []; const known = Uint8Array.from(on); for (let i = 0; i < N; i++) if (on[i]) ring.push(i); for (let k = 0; k < px; k++) { const next = []; for (const i of ring) for (const q of [i - 1, i + 1, i - nu, i + nu]) if (q >= 0 && q < N && !known[q]) { known[q] = 1; f[q] = f[i]; next.push(q); } ring = next; } return f; };
  const inside = distanceTo(Uint8Array.from(dom, (d) => !d), nu, nv), cleanIn = Uint8Array.from(dom, (d, i) => d && inside[i] * step > 0.12 && P.h[i] === P.h[i]), rim = Math.ceil(0.9 / step); spread(h, cleanIn, rim);
  const icons = ICONS[id] ?? [], mask = icons.map(([, , poly]) => iconArea(P, poly)), inIcon = new Uint8Array(N); for (const m of mask) for (let i = 0; i < N; i++) if (m[i]) inIcon[i] = 1;
  const base = TWINS[id] && extract(TWINS[id].like, dir);
  // rivets: small round bumps
  const rivets = [], flat = h.slice();
  if (!base) {
    for (const size of [0.45, 0.65, 0.9, 1.2, 1.6]) { // small ones first: a rivet can sit on a trim hardly wider than itself
      const px = Math.max(2, Math.round(size / step)), now = flat.slice(), low = lowest(now, nu, nv, px), top = lowest(low, nu, nv, px, -1), bump = Uint8Array.from(now, (x, i) => dom[i] && !inIcon[i] && x - top[i] > 0.1), seen = new Uint8Array(N);
      for (let i = 0; i < N; i++) if (bump[i] && !seen[i]) {
        const part = [], todo = [i]; seen[i] = 1; while (todo.length) { const q = todo.pop(); part.push(q); for (const k of [q - 1, q + 1, q - nu, q + nu]) if (bump[k] && !seen[k]) { seen[k] = 1; todo.push(k); } }
        let x = 0, y = 0, high = 0; for (const q of part) { x += q % nu; y += (q / nu) | 0; high = Math.max(high, now[q] - top[q]); } x /= part.length; y /= part.length;
        const r = Math.sqrt((part.length * step * step) / Math.PI), far = Math.max(...part.map((q) => Math.hypot((q % nu) - x, ((q / nu) | 0) - y))) * step;
        if (r < 0.3 || r > 1.9 || far > r * 1.25 || high < 0.15 || high > r * 1.6) continue;
        rivets.push({ u: +u(x).toFixed(3), v: +v(y).toFixed(3), r: +(r * 1.03).toFixed(3), h: +high.toFixed(3) });
        const R = far / step + 2; for (let b = Math.ceil(y - R); b <= y + R; b++) for (let a = Math.ceil(x - R); a <= x + R; a++) if (Math.hypot(a - x, b - y) <= R && a >= 0 && a < nu && b >= 0 && b < nv) { const q = b * nu + a; flat[q] = Math.min(now[q], top[q]); }
      }
    }
  }
  // edge trim: everything else, carried a little way under the pieces so there is no gap between them
  const trim = base ? base.relief.trim : flat.slice(), lap = Math.round(0.6 / step);
  if (!base) for (const m of mask) { const d = distanceTo(Uint8Array.from(m, (q) => !q), nu, nv); for (let i = 0; i < N; i++) if (m[i] && d[i] > lap) trim[i] = 0; }
  let sum = 0; for (let i = 0; i < N; i++) if (Math.abs(trim[i]) < (def.noise ?? 0.045)) trim[i] = 0; else if (dom[i]) sum++;
  const pieces = icons.map(([name, label], k) => {
    const m = mask[k], on = new Uint8Array(N); for (let i = 0; i < N; i++) if (m[i]) on[i] = base ? dom[i] && Math.abs(h[i] - base.relief.trim[i] - base.relief.domes[i]) > 0.06 : Math.abs(h[i]) > 0.05;
    const clean = open(on, nu, nv, 1); let [x0, x1, y0, y1] = [1e9, -1, 1e9, -1]; for (let i = 0; i < N; i++) if (clean[i]) { const x = i % nu, y = (i / nu) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= 2; y0 -= 2; x1 += 2 + ((x1 - x0) % 2); y1 += 2 + ((y1 - y0) % 2); const w = x1 - x0 + 1, t = y1 - y0 + 1, H = new Float32Array(w * t), A = new Uint8Array(w * t);
    const grown = spread(Float32Array.from(h, (x, i) => (clean[i] ? x : 0)), clean, 2);
    for (let y = 0; y < t; y++) for (let x = 0; x < w; x++) { const i = (y + y0) * nu + x + x0; if (i < 0 || i >= N) continue; H[y * w + x] = grown[i]; A[y * w + x] = clean[i]; }
    return { id: name, label, u: +u((x0 + x1) / 2).toFixed(4), v: +v((y0 + y1) / 2).toFixed(4), w, t, step, H, A };
  });
  const domes = new Float32Array(N); for (const q of rivets) { const R = q.r / step, x = (q.u - def.u[0]) / step, y = (q.v - def.v[0]) / step; for (let b = Math.ceil(y - R); b <= y + R; b++) for (let a = Math.ceil(x - R); a <= x + R; a++) { const d = Math.hypot(a - x, b - y) / R; if (d < 1 && a >= 0 && a < nu && b >= 0 && b < nv) domes[b * nu + a] = Math.max(domes[b * nu + a], q.h * Math.sqrt(1 - d * d)); } }
  const o = base ? null : outline(def, P), cell = Math.max(nu, nv) * step > 100 ? 1 : 0.5, gu = Math.floor((def.u[1] - def.u[0]) / cell) + 1, gv = Math.floor((def.v[1] - def.v[0]) / cell) + 1, r = new Float32Array(gu * gv);
  for (let j = 0; j < gv; j++) for (let i = 0; i < gu; i++) r[j * gu + i] = plateAt(S, (i * cell) / step, (j * cell) / step);
  const frame = { kind: def.kind, o: def.o, up: def.up, out: def.out, ref: def.ref };
  return { P, panel: base ? null : { id, label: def.label, part: def.part, frame, u0: def.u[0], v0: def.v[0], cell, nu: gu, nv: gv, r, ...o }, relief: { nu, nv, step, u0: def.u[0], v0: def.v[0], trim, rivets, domes, pieces, share: sum } };
}
