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

export const PALETTE = { armour: '#8e211b', weapon: '#565c60', frame: '#2d3136', metal: '#9a7a3c', trim: '#a98a45', symbol: '#d6c7a1', detail: '#9aa0a3', pattern: '#5f1613' };
const METAL = { metal: [0.42, 0.55], trim: [0.42, 0.55], detail: [0.45, 0.6], armour: [0.62, 0.05], symbol: [0.6, 0.1], pattern: [0.62, 0.05] };

/** Paint for an armour surface: the part's own colour, with trims, symbols, details and patterns picked out by weight. */
function surfaceMaterial(base, paints) {
  const m = base.clone(); m.color = base.color; // shared, so a colour change shows at once
  m.onBeforeCompile = (s) => {
    for (const k of ['trim', 'symbol', 'detail', 'pattern']) s.uniforms[`p_${k}`] = { value: paints[k].color };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 zone; attribute vec4 piece; varying vec4 vZone; varying vec4 vPiece;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvZone = zone; vPiece = piece;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vZone; varying vec4 vPiece; uniform vec3 p_trim; uniform vec3 p_symbol; uniform vec3 p_detail; uniform vec3 p_pattern;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 zoneW = smoothstep(0.25, 0.75, vZone); float pieceW = step(0.5, vPiece.a);
        diffuseColor.rgb = mix(mix(mix(mix(diffuseColor.rgb, p_pattern, zoneW.w), p_trim, zoneW.x), p_symbol, zoneW.y), p_detail, zoneW.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, pow(vPiece.rgb, vec3(2.2)), pieceW);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(mix(metalnessFactor, 0.5, max(zoneW.x, zoneW.z)), 0.15, max(zoneW.y * (1.0 - zoneW.z), pieceW));');
  };
  return m;
}

export class RobotView {
  /** forge: makes the armour surfaces and swapped ornaments (see armour/forge.js). */
  constructor(geometries, forge) {
    this.geometries = geometries; this.forge = forge;
    this.group = new Group();
    this.meshes = new Map();
    this.halves = new Map();
    this.materials = Object.fromEntries(Object.entries(PALETTE).map(([k, c]) => { const [roughness, metalness] = METAL[k] ?? [0.62, 0.35]; return [k, new MeshStandardMaterial({ color: new Color(c), roughness, metalness })]; }));
    this.surfaces = Object.fromEntries(['armour', 'weapon', 'frame', 'symbol'].map((k) => [k, surfaceMaterial(this.materials[k], this.materials)]));
  }

  /** Has its own paint for every point: an armour surface or a swapped ornament. */
  static made(p) { return !!p.slot || p.part.includes('='); }
  material(p) { return RobotView.made(p) ? this.surfaces[p.mat] : this.geometries.get(p.part)?.groups.length ? [this.materials[p.mat], this.materials.trim] : this.materials[p.mat]; }

  geometry(p) {
    if (RobotView.made(p)) return this.forge.geometry(p.part);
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
      let m = this.meshes.get(p.key); const src = this.geometry(p);
      if (!m || m.userData.source !== src) { // new, swapped for another part, or its armour was rebuilt
        if (m) this.drop(p.key);
        m = new Mesh(p.deform ? src.clone() : src, this.material(p));
        m.userData.source = src;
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
