// The measured panels: public/panels/index.json and one small file each (see tools/build-panels.mjs).
import { Panel } from './panel.js';
import { unpack } from './packed.js';
import { makeField } from './relief.js';
import { kitField } from './heights.js';
import { scaleOf } from './design.js';
import { readPiece } from './kit.js';

/** read(name) → Promise of an ArrayBuffer. */
export class PanelStore {
  constructor(index, read) { this.index = index; this.read = read; this.jobs = new Map(); this.pieces = new Map(); }
  async bytes(id) { return new Uint8Array(await this.read(`${id}.bin`)); }
  /** { panel, scale } */
  load(id) {
    if (!this.jobs.has(id)) {
      const job = (async () => {
        const head = this.index[id], bytes = await this.bytes(id), raw = (d) => bytes.subarray(d.at, d.at + d.bytes), get = (d) => unpack(raw(d), d), panel = new Panel({ ...head, r: get(head.r) });
        for (const q of head.pieces) this.pieces.set(`${id}/${q.id}`, { q, get, raw });
        return { panel, scale: scaleOf(panel) };
      })();
      job.catch(() => this.jobs.delete(id)); this.jobs.set(id, job);
    }
    return this.jobs.get(id);
  }
  /** A piece of the original, 'panel/piece', as artwork. */
  async piece(name) {
    const id = name.split('/')[0];
    if (!this.pieces.has(name)) { if (this.index[id].like) { const bytes = await this.bytes(id); for (const q of this.index[id].pieces) this.pieces.set(`${id}/${q.id}`, { q, raw: (d) => bytes.subarray(d.at, d.at + d.bytes), get: (d) => unpack(bytes.subarray(d.at, d.at + d.bytes), d) }); } else await this.load(id); }
    const p = this.pieces.get(name); if (!p) throw new Error(`There is no piece called ${name}.`);
    return (p.field ??= { ...kitField(p.q, p.get(p.q.h), p.get(p.q.on), makeField), solid: { ...await readPiece(p.q.mesh, p.raw), size: Math.max(p.q.w, p.q.t) * p.q.step } });
  }
}
