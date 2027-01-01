// Keeps the meshes of all armour surfaces and swapped ornaments up to date with their designs, using a few workers.
import { BufferGeometry, BufferAttribute } from 'three';
import { artKey, isPlain } from './design.js';
import { artsFor } from './jobs.js';
import { rasterise } from '../art/raster.js';
import { ornament } from './slots.js';

const WORKERS = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1)), KEEP = 70, HELD_ART = 48;

export class Forge {
  /** index: public/panels/index.json. places(mesh): { anchors, middle } of an ornament. changed(): a mesh is ready. failed(text). */
  constructor({ index, base, v, places, changed, failed }) {
    Object.assign(this, { index, places, changed, failed }); this.now = new Map(); this.cache = new Map(); this.queue = []; this.waiting = new Map(); this.masks = new Map(); this.empty = new BufferGeometry(); this.count = 0;
    for (const [k, n] of [['position', 3], ['normal', 3], ['zone', 4], ['piece', 4]]) this.empty.setAttribute(k, new BufferAttribute(new Float32Array(0), n));
    this.crew = Array.from({ length: WORKERS }, () => {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), c = { w, busy: null, art: new Set() }; w.postMessage({ index, base, v });
      w.onmessage = ({ data }) => { const { resolve, reject } = this.waiting.get(data.id); this.waiting.delete(data.id); c.busy = null; if (data.error) reject(new Error(data.error)); else resolve(data.out); this.#next(); };
      w.onerror = (e) => { const j = this.waiting.get(c.busy); this.waiting.delete(c.busy); c.busy = null; j?.reject(new Error(e.message || 'the armour builder stopped')); this.#next(); };
      return c;
    });
  }

  geometry(part) { return this.now.get(part)?.geometry ?? this.empty; }
  /** [volume, x, y, z] of a part made here, for the balance check. */
  mass(part) { const m = this.now.get(part)?.geometry?.userData.mass; return m && { solid: m, skin: m }; }
  /** Which accessory a triangle of a surface belongs to, or null. */
  pieceAt(part, face) { return this.now.get(part)?.geometry.userData.groups?.find((g) => face * 3 >= g.start && face * 3 < g.start + g.count)?.id ?? null; }
  /** Everything can be drawn, if only roughly. */
  get showing() { return [...this.now.values()].every((s) => s.geometry || s.failed); }
  get working() { return [...this.now.values()].some((s) => s.key !== s.want); }

  #job(p, design) {
    if (p.slot) { const plain = isPlain(design); return { kind: 'panel', key: `${p.panel}|${plain ? '' : `${p.mirrored}|${this.#text(design)}`}`, arts: plain ? [] : artsFor(design), fine: plain, job: { panel: p.panel, design, mirrored: p.mirrored } }; }
    const [mesh, name] = p.part.replace(/!$/, '').split('='); return { kind: 'spot', key: p.part, arts: [{ kind: 'gear', name }], fine: true, job: { ...this.places(mesh), how: ornament(mesh), name, mirrored: p.mirrored } };
  }
  #texts = new WeakMap();
  #text(d) { let t = this.#texts.get(d); if (!t) this.#texts.set(d, (t = JSON.stringify(d))); return t; }

  /**
   * Call whenever anything may have changed. parts: from assemble(). designOf(slot). live: something is being dragged,
   * so a quick version will do; the full one follows when this is called again without it. first: slot to do first.
   */
  update(parts, designOf, { live = false, first } = {}) {
    const seen = new Set();
    for (const p of parts) {
      if (!p.slot && !p.part.includes('=')) continue; seen.add(p.part);
      const j = this.#job(p, p.slot && designOf(p.slot)), s = this.now.get(p.part) ?? {}; this.now.set(p.part, s); s.want = j.key; if (s.failed === j.key) continue;
      const done = this.cache.get(j.key); if (done) { this.cache.delete(j.key); this.cache.set(j.key, done); s.geometry = done; s.key = j.key; s.rough = null; continue; }
      const urgent = p.slot === first ? 0 : 1; if (!j.fine && s.rough !== j.key && s.asked !== j.key) { s.asked = j.key; this.#make(p.part, j, 'draft', urgent); } if (!live || j.fine) this.#make(p.part, j, 'fine', urgent + 2);
    }
    for (const k of this.now.keys()) if (!seen.has(k)) this.now.delete(k);
    this.#tidy();
  }
  #make(part, j, quality, urgent) {
    const name = `${quality}|${j.key}`; if (this.making?.has(name)) return; (this.making ??= new Map()).set(name, 1);
    const wanted = () => [...this.now.values()].some((s) => s.want === j.key) && !(quality === 'draft' && this.cache.has(j.key));
    this.run({ ...j, job: { ...j.job, quality } }, { urgent, wanted }).then((out) => {
      const geometry = out && this.#geometry(out); if (!geometry) return; if (quality === 'fine') this.cache.set(j.key, geometry);
      for (const [q, s] of this.now) if (s.want === j.key || (q === part && quality === 'draft')) { if (s.key === s.want) continue; s.geometry = geometry; if (quality === 'fine') { s.key = j.key; s.rough = null; } else s.rough = j.key; }
      this.changed();
    }, (err) => { for (const s of this.now.values()) if (s.want === j.key) { s.key = j.key; s.failed = j.key; } this.failed(err.message); }).finally(() => { this.making.delete(name); for (const s of this.now.values()) if (quality === 'draft' && s.asked === j.key && s.rough !== j.key) s.asked = null; });
  }
  #geometry(o) {
    const g = new BufferGeometry(), set = (k, a, n, norm) => g.setAttribute(k, new BufferAttribute(a, n, norm)); set('position', o.position, 3); set('normal', o.normal, 4, true); set('zone', o.zone, 4, true); set('piece', o.piece, 4, true);
    g.setIndex(new BufferAttribute(o.index, 1)); g.userData = { groups: o.groups, mass: o.mass }; return g;
  }
  /** Lets go of meshes that have not been on screen for a while. */
  #tidy() { if (this.cache.size <= KEEP) return; const used = new Set([...this.now.values()].map((s) => s.geometry)); for (const [k, g] of this.cache) { if (this.cache.size <= KEEP) break; if (used.has(g)) continue; g.dispose(); this.cache.delete(k); } }

  /** Queues a job. Resolves with what the worker made, or null if `wanted` says no by the time it comes up. */
  async run(j, { urgent = 5, wanted = () => true } = {}) {
    const art = await Promise.all(j.arts.map(async (a) => { try { return [artKey(a), await this.mask(a)]; } catch (e) { this.failed(e.message); return null; } }));
    return new Promise((resolve, reject) => { this.queue.push({ j, art: art.filter(Boolean), urgent, wanted, resolve, reject }); this.#next(); });
  }
  /** Artwork drawn flat, ready for a worker. */
  mask(a) {
    const k = artKey(a); let m = this.masks.get(k); if (m) { this.masks.delete(k); this.masks.set(k, m); return m; }
    m = rasterise(a); m.catch(() => this.masks.delete(k)); this.masks.set(k, m); if (this.masks.size > HELD_ART) this.masks.delete(this.masks.keys().next().value); return m;
  }
  #next() {
    this.queue.sort((a, b) => a.urgent - b.urgent);
    for (const c of this.crew) {
      if (c.busy) continue; let q; while ((q = this.queue.shift()) && !q.wanted()) q.resolve(null); if (!q) return;
      const id = ++this.count, mine = q.art.map(([k]) => k), fresh = q.art.filter(([k]) => !c.art.has(k)), drop = []; for (const k of mine) { c.art.delete(k); c.art.add(k); } for (const k of c.art) { if (c.art.size <= HELD_ART || mine.includes(k)) break; c.art.delete(k); drop.push(k); }
      c.busy = id; this.waiting.set(id, q); c.w.postMessage({ id, kind: q.j.kind, art: fresh, drop, job: q.j.job });
    }
  }

  /** Print-quality meshes for these parts: [[part, { positions, indices }]]. */
  async print(parts, designOf, progress) {
    const own = parts.filter((p) => p.slot || p.part.includes('=')), made = new Map(); let done = 0;
    return Promise.all(own.map(async (p) => { const j = this.#job(p, p.slot && designOf(p.slot)); if (!made.has(j.key)) made.set(j.key, this.run({ ...j, job: { ...j.job, quality: 'print' } })); const m = await made.get(j.key); progress?.(++done / own.length); return [p.part, m]; }));
  }
}
