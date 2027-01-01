// Pictures and 3D models people add themselves. Designs only carry an id; the files stay in this browser.
const held = new Map(); let db;
const open = () => (db ??= new Promise((ok, no) => { const r = indexedDB.open('tiny-war-doggo', 1); r.onupgradeneeded = () => r.result.createObjectStore('uploads'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const ask = async (mode, f) => { const d = await open(); return new Promise((ok, no) => { const r = f(d.transaction('uploads', mode).objectStore('uploads')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };

/** Takes the file out of a fresh piece of artwork and keeps it here. Returns the artwork without it. */
export function keepUpload({ data, thumb, ...art }) { const file = { data, thumb }; held.set(art.id, file); ask('readwrite', (s) => s.put(file, art.id)).catch(() => {}); return art; } // private windows: it lasts until the page closes
export const uploadOf = (art) => held.get(art.id);
/** Every upload used by these designs, by id. */
export const uploadsIn = (arts) => Object.fromEntries(arts.filter((a) => (a.kind === 'image' || a.kind === 'model') && held.has(a.id)).map((a) => [a.id, held.get(a.id)]));
export function addUploads(list) { for (const [id, f] of Object.entries(list ?? {})) if (typeof f?.data === 'string') { held.set(id, { data: f.data, thumb: typeof f.thumb === 'string' ? f.thumb : undefined }); ask('readwrite', (s) => s.put(held.get(id), id)).catch(() => {}); } }
/** Fetches the files saved designs need. Call before building them. */
export const loadUploads = (arts) => Promise.all(arts.filter((a) => (a.kind === 'image' || a.kind === 'model') && !held.has(a.id)).map((a) => ask('readonly', (s) => s.get(a.id)).then((f) => { if (f) held.set(a.id, f); }).catch(() => {})));
