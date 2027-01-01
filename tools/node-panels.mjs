// Reads public/panels in Node (tests and tools).
import { readFileSync } from 'node:fs';
import { PanelStore } from '../src/armour/panels.js';
import { Designs, SLOT_IDS, SLOTS } from '../src/armour/designs.js';
import { joined, panelParts } from '../src/armour/jobs.js';
const dir = new URL('../public/panels/', import.meta.url);
export const index = JSON.parse(readFileSync(new URL('index.json', dir)));
export const store = new PanelStore(index, async (name) => readFileSync(new URL(name, dir)));
export const designs = new Designs(index);
/** One slot's surface and accessories as a single mesh. */
export const surface = async (slot, design, { mirrored = false, quality = 'fine', fields = new Map() } = {}) => panelParts(store, { panel: SLOTS[slot].panel, design, mirrored, quality }, fields);
/** Every armour surface decorated by pick(designs, slot): Map of part name → mesh. */
export async function armour(pick, quality) { const made = new Map(), out = new Map(); for (const slot of SLOT_IDS) { const { panel } = SLOTS[slot]; if (!made.has(panel)) made.set(panel, joined(await surface(slot, pick(designs, slot), { quality }))); out.set(`@${slot}`, made.get(panel)); } return out; }
export const plainArmour = () => armour((d, slot) => d.of({}, slot));
