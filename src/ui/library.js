// Where artwork is picked: symbols (kit originals, chapters, 4,000 icons, lettering, own pictures) and accessories.
import '@fontsource/barlow-condensed/700.css'; import '@fontsource/cinzel/latin-700.css'; import '@fontsource/unifrakturcook/latin-700.css'; import '@fontsource/pirata-one/latin-400.css'; import '@fontsource/metamorphous/latin-400.css'; import '@fontsource/black-ops-one/latin-400.css'; import '@fontsource/orbitron/latin-700.css';
import { GEAR, gearGroups } from '../art/gear.js';
import { artLabel, artSvg, chapterList, chapterPath, FONTS, iconBody, iconNames, label, loadChapters, loadIcons, SHELVES } from '../art/library.js';
import { MARKS } from '../art/marks.js';
import { importImage } from '../art/raster.js';
import { newId } from '../armour/design.js';
import { keepUpload, uploadOf } from '../armour/uploads.js';
import { el, svg } from './dom.js';
import { kitThumb } from './thumbs.js';

const SHEET = `${import.meta.env.BASE_URL}gear/sheet.webp`;
/** An accessory's picture, cut from the sheet. */
export function gearPic(name) { const i = GEAR.findIndex((g) => g.name === name), rows = Math.ceil(GEAR.length / 12); return el('span', { class: 'gearpic', style: `background-image:url("${SHEET}");background-size:1200% ${rows * 100}%;background-position:${((i % 12) / 11) * 100}% ${(Math.floor(i / 12) / Math.max(1, rows - 1)) * 100}%` }); }

let pieces = new Map(), store; // the kit's own symbols
export function setKit(index, panelStore) { store = panelStore; pieces = new Map(Object.entries(index).flatMap(([id, h]) => h.pieces.map((q) => [`${id}/${q.id}`, q.label ?? q.id]))); }
export const kitNames = () => [...pieces.keys()];
export const nameOf = (a) => (a.kind === 'kit' ? pieces.get(a.name) ?? 'Kit symbol' : artLabel(a) ?? 'Symbol');

/** A small picture of any artwork, filled in once its library has loaded. */
export function artPic(a) {
  const n = el('span', { class: `art${a.kind === 'gear' || a.kind === 'model' ? ' gear' : ''}` }), put = (k) => n.replaceChildren(k);
  if (a.kind === 'gear') put(gearPic(a.name));
  else if (a.kind === 'model' || a.kind === 'image') { const f = uploadOf(a); put(f ? el('img', { src: f.thumb ?? f.data, alt: '', class: a.invert ? 'inv' : '' }) : '?'); }
  else if (a.kind === 'text') { n.style.fontFamily = `"${a.font}"`; n.classList.add('text'); n.textContent = a.text.slice(0, 3); }
  else if (a.kind === 'kit') { n.classList.add('gear'); kitThumb(store, a.name).then((src) => put(el('img', { src, alt: '' })), () => {}); }
  else (a.kind === 'chapter' ? loadChapters() : a.kind === 'icon' ? loadIcons() : Promise.resolve()).then(() => put(svg(artSvg(a) ?? '<svg></svg>')), () => {});
  return n;
}

const PAGE = 180;
function dialog(title, placeholder, footer) {
  const body = el('div', { class: 'shelf' }), nav = el('nav', { 'aria-label': 'Shelves' }), search = el('input', { type: 'search', placeholder, 'aria-label': placeholder }), note = el('p', { class: 'status', role: 'status' });
  const d = el('dialog', { class: 'library', 'aria-label': title, onclick: (e) => { if (e.target === d) d.close(); }, onclose: () => d.remove() }, el('header', {}, el('h2', {}, title), search, el('button', { class: 'btn', onclick: () => d.close() }, 'Close')), nav, body, note, el('footer', {}, footer));
  document.body.append(d); d.showModal(); search.focus(); return { d, body, nav, search, say: (t, bad) => { note.textContent = t; note.classList.toggle('bad', !!bad); } };
}
const words = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
const grid = (kids, more = '') => el('div', { class: `grid ${more}` }, kids);
const cell = (name, pic, on) => el('button', { onclick: on, title: name }, pic, el('span', {}, name));
function dropZone(text, note, accept, take) {
  const file = el('input', { type: 'file', accept, hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) take(f); } });
  const z = el('div', { class: 'drop', ondragover: (e) => { e.preventDefault(); z.classList.add('over'); }, ondragleave: () => z.classList.remove('over'), ondrop: (e) => { e.preventDefault(); z.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) take(f); } }, el('p', {}, el('b', {}, text)), el('p', {}, note), el('button', { class: 'btn', onclick: () => file.click() }, 'Choose a file'), file, el('p', { class: 'hint' }, 'It stays on this computer. Copied links leave it out.'));
  return z;
}

const CREDITS = () => ['Symbols by the artists of ', el('a', { href: 'https://game-icons.net', target: '_blank', rel: 'noreferrer' }, 'game-icons.net'), ', CC BY 3.0. Chapter symbols adapted from ', el('a', { href: 'https://github.com/Certseeds/wh40k-icon', target: '_blank', rel: 'noreferrer' }, 'wh40k-icon'), ', CC BY-NC-SA 4.0: for your own models, not for sale. Chapter names and badges belong to Games Workshop.'];
let lastShelf = 'Kit originals', lastGear = 'Everything', lastText = { text: 'VII', font: FONTS[0].id };
/** onPick(artwork). kit: also offer the pieces of the original model. */
export function symbolLibrary({ title, onPick, kit = true }) {
  const { d, body, nav, search, say } = dialog(title, 'Search chapters and 4,000 symbols: eagle, wolf, Ultramarines…', CREDITS());
  const pick = (a) => { d.close(); onPick(a); }, shelves = [...(kit ? ['Kit originals'] : []), 'Chapters', 'Markings', ...SHELVES.map((s) => s.name), 'Everything', 'Letters', 'Your own']; let shelf = shelves.includes(lastShelf) ? lastShelf : 'Chapters', count = PAGE;
  const kitCell = (n) => { const im = el('img', { alt: '' }); kitThumb(store, n).then((src) => { im.src = src; }, () => {}); return cell(pieces.get(n), im, () => pick({ kind: 'kit', name: n })); };
  const chapterCell = (n) => cell(n, svg(`<svg viewBox="0 0 1024 1024"><path d="${chapterPath(n)}" fill="currentColor" fill-rule="evenodd"/></svg>`), () => pick({ kind: 'chapter', name: n }));
  const iconCell = (n) => cell(label(n), svg(`<svg viewBox="0 0 512 512">${iconBody(n) ?? ''}</svg>`), () => pick({ kind: 'icon', name: n }));
  const icons = (names) => [grid(names.slice(0, count).map(iconCell)), names.length > count && el('button', { class: 'btn more', onclick: () => { count += PAGE * 2; draw(); } }, `Show more (${names.length - count} left)`)];
  async function draw() {
    const q = words(search.value), here = shelf; nav.replaceChildren(...shelves.map((s) => el('button', { 'aria-current': String(!q.length && s === shelf), onclick: () => { shelf = lastShelf = s; count = PAGE; search.value = ''; body.scrollTop = 0; draw(); } }, s))); say('');
    const show = (...kids) => body.replaceChildren(...kids.flat(2).filter(Boolean)), still = () => here === shelf && words(search.value).join() === q.join();
    try {
      if (q.length) {
        show(el('p', { class: 'hint' }, 'Searching…')); await Promise.all([loadIcons(), loadChapters()]); if (!still()) return; const has = (t) => q.every((w) => t.toLowerCase().includes(w)), whole = (n) => q.every((w) => n.split('-').includes(w));
        const own = kit ? kitNames().filter((n) => has(pieces.get(n))) : [], ch = chapterList().flatMap(([, l]) => l).filter(has), ic = iconNames().filter(has).sort((a, b) => whole(b) - whole(a) || a.length - b.length);
        if (!own.length && !ch.length && !ic.length) return show(el('p', { class: 'hint' }, `Nothing matches “${search.value}”. Try a simpler word, or add your own picture under Your own.`));
        return show(own.length && [el('h3', {}, 'Kit originals'), grid(own.map(kitCell), 'kit')], ch.length && [el('h3', {}, 'Chapters'), grid(ch.map(chapterCell))], ic.length && [el('h3', {}, 'Other symbols'), ...icons(ic)]);
      }
      if (shelf === 'Kit originals') return show(grid(kitNames().map(kitCell), 'kit'));
      if (shelf === 'Chapters') { await loadChapters(); return still() && show(chapterList().map(([g, l]) => [el('h3', {}, g), grid(l.map(chapterCell))])); }
      if (shelf === 'Markings') return show(grid(Object.entries(MARKS).map(([k, m]) => cell(m.label, svg(`<svg viewBox="0 0 512 512"><path d="${m.path}" fill="currentColor"/></svg>`), () => pick({ kind: 'mark', name: k })))));
      if (shelf === 'Letters') return show(letters(pick));
      if (shelf === 'Your own') return show(dropZone('Drop an SVG, PNG or JPG here', 'Dark areas become the raised symbol. A picture with a see-through background uses its outline. You can flip this afterwards, or use a greyscale picture as sculpted depth.', 'image/*,.svg', async (f) => { try { const im = await importImage(f); pick(keepUpload({ kind: 'image', id: newId(), name: im.name, data: im.data, invert: im.invert, threshold: 0.5, depth: false })); } catch (e) { say(e.message, true); } }));
      await loadIcons(); if (still()) show(icons(shelf === 'Everything' ? iconNames() : SHELVES.find((s) => s.name === shelf).icons));
    } catch { say('The symbols could not be loaded. Check your connection and try again.', true); }
  }
  search.addEventListener('input', () => { count = PAGE; draw(); }); draw();
}
function letters(pick) {
  const input = el('input', { type: 'text', maxLength: 16, value: lastText.text }), fonts = el('div', { class: 'fonts' });
  const draw = () => fonts.replaceChildren(...FONTS.map((f) => el('button', { type: 'button', 'aria-pressed': String(f.id === lastText.font), onclick: () => { lastText = { ...lastText, font: f.id }; draw(); } }, el('b', { style: `font-family:"${f.id}"` }, lastText.text || 'VII'), el('span', {}, f.name)))); draw();
  input.addEventListener('input', () => { lastText = { ...lastText, text: input.value }; draw(); });
  return el('form', { class: 'letters', onsubmit: (e) => { e.preventDefault(); if (lastText.text.trim()) pick({ kind: 'text', text: lastText.text.trim(), font: lastText.font }); } }, el('label', {}, 'Letters or numbers', input), fonts, el('button', { class: 'btn' }, 'Use these letters'));
}

const OWN = 'Your own model';
/** runs: also offer chains and belts, which need a panel to cross. */
export function gearLibrary({ title, onPick, runs = true }) {
  const groups = gearGroups().map(([g, l]) => [g, l.filter((x) => runs || !x.period)]).filter(([, l]) => l.length), { d, body, nav, search, say } = dialog(title, 'Search: skull, chain, knife, seal…', `${groups.reduce((t, [, l]) => t + l.length, 0)} pieces sculpted for Pauldron Forge. Everything is thick enough to print at the size it starts at.`);
  const pick = (a) => { d.close(); onPick(a); }, shelves = ['Everything', ...groups.map(([g]) => g), ...(runs ? [OWN] : [])]; let shelf = shelves.includes(lastGear) ? lastGear : 'Everything';
  const item = (x) => cell(x.label, gearPic(x.name), () => pick({ kind: 'gear', name: x.name }));
  function draw() {
    const q = words(search.value), show = (...kids) => body.replaceChildren(...kids.flat(2).filter(Boolean)); nav.replaceChildren(...shelves.map((s) => el('button', { 'aria-current': String(!q.length && s === shelf), onclick: () => { shelf = lastGear = s; search.value = ''; body.scrollTop = 0; draw(); } }, groupName(s)))); say('');
    if (!q.length && shelf === OWN) return show(dropZone('Drop an STL, OBJ, 3MF or GLB here', 'It is laid on the armour with one side facing out. Simple, chunky shapes print best.', '.stl,.obj,.3mf,.glb,.gltf', take));
    const hit = groups.map(([g, l]) => [g, l.filter((x) => (q.length ? q.every((w) => `${x.label} ${g}`.toLowerCase().includes(w)) : shelf === 'Everything' || g === shelf))]).filter(([, l]) => l.length);
    show(hit.length ? hit.map(([g, l]) => [el('h3', {}, groupName(g)), grid(l.map(item), 'gear')]) : el('p', { class: 'hint' }, `Nothing matches “${search.value}”.`));
  }
  async function take(f) {
    say('Reading your model…');
    try {
      const m = await import('../art/model.js'), tri = await m.readModel(f), sides = []; for (const s of m.SIDES) { sides.push([s, m.seenFrom(tri, s)]); await new Promise((r) => setTimeout(r)); } const name = f.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Model'; say('');
      body.replaceChildren(el('h3', {}, `Which side of “${name}” should face out?`), grid(sides.map(([s, r]) => cell(s, el('img', { src: r.thumb, alt: '' }), async () => { try { pick(keepUpload(await m.modelArt(name, r))); } catch { say('That model could not be kept.', true); } })), 'gear'));
    } catch (e) { say(e.message, true); }
  }
  search.addEventListener('input', draw); draw();
}
const groupName = (g) => (g === 'Across the pad' ? 'Across the panel' : g);
