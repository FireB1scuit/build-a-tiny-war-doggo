// Keeps a three.js mesh per assembled part in step with the rig.
import { Mesh, Group, MeshStandardMaterial, BufferGeometry, BufferAttribute, Vector3, Color } from 'three';

/** Keeps only the triangles on one side of a two-ended piston. */
function half(geo, side, at) {
  const p = geo.attributes.position.array, n = geo.attributes.normal.array, P = [], N = [];
  for (let i = 0; i < p.length; i += 9) {
    if (((p[i + 1] + p[i + 4] + p[i + 7]) / 3 > at) !== (side === 'tube')) continue;
    for (let k = 0; k < 9; k++) { P.push(p[i + k]); N.push(n[i + k]); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3));
  return g;
}

export const PALETTE = { armour: '#8e211b', weapon: '#565c60', frame: '#2d3136', metal: '#9a7a3c' };

export class RobotView {
  constructor(geometries) {
    this.geometries = geometries;
    this.group = new Group();
    this.meshes = new Map();
    this.halves = new Map();
    this.materials = Object.fromEntries(Object.entries(PALETTE).map(([k, c]) => [k, new MeshStandardMaterial({
      color: new Color(c), roughness: k === 'metal' ? 0.42 : 0.62, metalness: k === 'metal' ? 0.55 : k === 'armour' ? 0.05 : 0.35,
    })]));
  }

  geometry(p) {
    const base = this.geometries.get(p.part);
    if (!base) throw new Error(`No mesh for ${p.part}`);
    if (!p.split) return base;
    const key = `${p.part}:${p.split}`;
    if (!this.halves.has(key)) this.halves.set(key, half(base, p.split, p.splitAt));
    return this.halves.get(key);
  }

  update(parts) {
    const seen = new Set();
    for (const p of parts) {
      seen.add(p.key);
      let m = this.meshes.get(p.key);
      if (!m || m.userData.part !== p.part) {
        if (m) this.drop(p.key);
        const src = this.geometry(p);
        m = new Mesh(p.deform ? src.clone() : src, this.materials[p.mat]);
        m.userData.source = src; m.userData.part = p.part;
        m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true;
        this.meshes.set(p.key, m); this.group.add(m);
      }
      m.userData.info = p;
      if (p.deform) {
        const a = m.userData.source.attributes.position.array, b = m.geometry.attributes.position, v = new Vector3();
        for (let i = 0; i < a.length; i += 3) { v.set(a[i], a[i + 1], a[i + 2]); p.deform(v); b.array[i] = v.x; b.array[i + 1] = v.y; b.array[i + 2] = v.z; }
        b.needsUpdate = true; m.geometry.boundingSphere = m.geometry.boundingBox = null;
      }
      m.matrix.copy(p.matrix); m.matrixWorldNeedsUpdate = true;
    }
    for (const k of [...this.meshes.keys()]) if (!seen.has(k)) this.drop(k);
  }

  drop(key) {
    const m = this.meshes.get(key);
    if (m.geometry !== m.userData.source) m.geometry.dispose();
    this.group.remove(m); this.meshes.delete(key);
  }
}
