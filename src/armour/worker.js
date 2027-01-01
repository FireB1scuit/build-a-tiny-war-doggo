// Builds armour away from the page, so it stays smooth while sliders move. See armour/forge.js for the other end.
import { PanelStore } from './panels.js';
import { makeField } from './relief.js';
import { display, joined, panelParts, spotParts } from './jobs.js';

let store; const fields = new Map();
self.onmessage = async ({ data }) => {
  if (data.index) { store = new PanelStore(data.index, async (name) => { const r = await fetch(`${data.base}${name}?v=${data.v}`); if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`); return r.arrayBuffer(); }); return; }
  const { id, kind, art, drop, job } = data;
  try {
    for (const k of drop) fields.delete(k); for (const [k, mask] of art) fields.set(k, makeField(mask));
    const parts = kind === 'spot' ? spotParts(job, fields) : await panelParts(store, job, fields), out = job.quality === 'print' ? joined(parts) : display(parts);
    self.postMessage({ id, out }, Object.values(out).filter((v) => ArrayBuffer.isView(v)).map((v) => v.buffer));
  } catch (err) { self.postMessage({ id, error: err.message }); }
};
