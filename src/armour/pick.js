// Finding and marking spots on an armour panel: where the pointer is on it, what lies there, and lines drawn over it.
import { BufferAttribute, BufferGeometry, DoubleSide, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Group } from 'three';
import { asSeen } from './design.js';
import { clamp, localCoords } from './panel.js';
import { themed } from '../ui/dom.js';

const side = new MeshBasicMaterial({ side: DoubleSide });
export class PanelPick {
  constructor(panel, pieceSize) {
    this.panel = panel; this.pieceSize = pieceSize; const [a, b, c, d] = panel.box, g = panel.grid(Math.max(1, Math.max(b - a, d - c) / 90), false), T = [];
    for (let j = 0; j < g.nv - 1; j++) for (let i = 0; i < g.nu - 1; i++) { const o = j * g.nu + i; T.push(o, o + 1, o + g.nu + 1, o, o + g.nu + 1, o + g.nu); }
    const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(g.pos, 3)); geo.setIndex(T); this.mesh = new Mesh(geo, side); this.mesh.matrixAutoUpdate = false;
  }
  /** (u, v) under the ray, or null. loose: also beyond the outline, held to the panel's edge. */
  at(ray, matrix, loose) {
    this.mesh.matrix.copy(matrix); this.mesh.matrixWorld.copy(matrix); const hit = ray.intersectObject(this.mesh, false)[0]; if (!hit) return null;
    const p = hit.point.applyMatrix4(matrix.clone().invert()), [u, v] = this.panel.F.to(p.x, p.y, p.z), [a, b, c, d] = this.panel.box; return loose ? [clamp(u, a, b), clamp(v, c, d)] : [u, v];
  }
  inside(u, v) { let on = false; for (const L of this.panel.loops) for (let i = 0, n = L.length / 2; i < n; i++) { const j = (i + 1) % n; if (L[i * 2 + 1] > v !== L[j * 2 + 1] > v && u < L[i * 2] + ((v - L[i * 2 + 1]) / (L[j * 2 + 1] - L[i * 2 + 1])) * (L[j * 2] - L[i * 2])) on = !on; } return on; }
  /** Half width and half height of a layer, in mm. */
  half(l) { const q = l.art.kind === 'kit' && this.pieceSize(l.art.name), w = q ? q.w / Math.max(q.w, q.t) : 1, h = q ? q.t / Math.max(q.w, q.t) : 1, plate = l.plate === 'none' ? 0 : (l.size / 2) * l.plateSize; return [Math.max(plate, (l.size / 2) * w * l.stretch), Math.max(plate, (l.size / 2) * h)]; }
  #own(l, a, b) { const r = (l.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [a * c - b * s, a * s + b * c]; }
  /** The topmost layer at (u, v). */
  layerAt(layers, u, v, mirrored) {
    const q = this.panel.at(u, v);
    return layers.slice().reverse().find((raw) => { if (raw.hidden) return false; const l = asSeen(raw, mirrored), [a, b] = this.#own(l, ...localCoords(this.panel.frameAt(l.x, l.y), q.p, q.n)), [w, h] = this.half(l); return Math.abs(a) < w + 0.3 && Math.abs(b) < h + 0.3; }) ?? null;
  }
  #line(points, closed) { const out = []; points.forEach((p, i) => { const q = points[i + 1] ?? (closed ? points[0] : null); if (q) out.push(...p, ...q); }); return out; }
  #lift(f, h) { return f.p.map((x, k) => x + f.n[k] * h); }
  outline() { return this.panel.loops.flatMap((L) => this.#line(Array.from({ length: L.length / 2 }, (_, i) => this.#lift(this.panel.at(L[i * 2], L[i * 2 + 1]), 0.9)), true)); }
  box(raw, mirrored) {
    const l = asSeen(raw, mirrored), f = this.panel.frameAt(l.x, l.y), [w, h] = this.half(l).map((x) => x + 0.6), r = (l.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), pts = [], n = 10, corners = [[-w, -h], [w, -h], [w, h], [-w, h]];
    corners.forEach(([a, b], i) => { const [d, e] = corners[(i + 1) % 4]; for (let k = 0; k < n; k++) { const x = a + ((d - a) * k) / n, y = b + ((e - b) * k) / n; pts.push(this.#lift(this.panel.walk(f, x * c + y * s, -x * s + y * c), 1.2)); } }); return this.#line(pts, true);
  }
}

/** The lines over the robot: the outline of the panel being worked on, and a box round the picked layer. */
export class Marks {
  constructor() {
    this.group = new Group(); this.group.matrixAutoUpdate = false; const line = (color, opacity) => { const m = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color, transparent: true, opacity })); m.matrixAutoUpdate = false; m.frustumCulled = false; this.group.add(m); return m; };
    this.edge = line(themed('--tb-focus'), 0.95); this.sel = line('#ffffff', 0.9);
  }
  set(which, points) { const m = this[which]; m.visible = !!points; if (points) { m.geometry.dispose(); m.geometry = new BufferGeometry(); m.geometry.setAttribute('position', new BufferAttribute(Float32Array.from(points), 3)); } }
  place(matrix) { this.group.matrix.copy(matrix); this.group.matrixWorldNeedsUpdate = true; }
}
