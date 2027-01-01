import { zipSync } from 'fflate';
import { assemble } from './rig.js';
import { splitPieces, fileName, CUTS } from './pieces.js';
import { pieceToStl, pinsFor } from './stl.js';
import { initDecoder, loadPrintMesh } from './parts.js';

self.onmessage = async ({ data: { build, pose, cuts, scale, onBed, only, made } }) => {
  try {
    await initDecoder(); const ready = new Map(made); // armour surfaces and swapped ornaments, sculpted beforehand
    const robot = assemble(build, pose), all = splitPieces(robot, cuts), cutKeys = new Set(cuts.flatMap((c) => CUTS[c].keys));
    const pieces = only ? all.filter((p) => p.name === only) : all;
    const ids = [...new Set(pieces.flatMap((p) => p.parts.map((q) => q.part)))], meshes = new Map();
    let done = 0;
    await Promise.all(ids.map(async (id) => { meshes.set(id, ready.get(id) ?? await loadPrintMesh(id)); self.postMessage({ progress: ++done / ids.length * 0.5, note: 'Loading full-detail parts' }); }));
    const files = {};
    pieces.forEach((p, i) => {
      files[`${fileName(p.name)}.stl`] = pieceToStl(p, pinsFor(p, robot.pins, cutKeys), meshes, { scale, onBed }).bytes;
      self.postMessage({ progress: 0.5 + ((i + 1) / pieces.length) * 0.4, note: `Building ${p.name}` });
    });
    const names = Object.keys(files);
    if (names.length === 1) { const b = files[names[0]].slice(); self.postMessage({ file: b, name: `warhound-${names[0]}`.replace('warhound-warhound', 'warhound'), type: 'model/stl' }, [b.buffer]); return; }
    self.postMessage({ progress: 0.93, note: 'Packing zip' });
    const z = zipSync(files, { level: 1 });
    self.postMessage({ file: z, name: 'warhound-parts.zip', type: 'application/zip' }, [z.buffer]);
  } catch (err) { self.postMessage({ error: err.message }); }
};
