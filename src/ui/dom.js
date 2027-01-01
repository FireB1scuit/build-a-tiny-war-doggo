// Small helpers the panels are made with.
export const $ = (s, r = document) => r.querySelector(s);
/** A colour of the toolbox theme, for what is drawn in 3D or on a canvas: themed('--tb-flame'). */
export const themed = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** el('button', { class, onclick, ... }, ...children) */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k in n && k !== 'list' && typeof v !== 'string') n[k] = v; else n.setAttribute(k, v === true ? '' : v); }
  n.append(...kids.flat(3).filter((k) => k != null && k !== false)); return n;
}
export const block = (title, ...kids) => el('div', { class: 'block' }, title && el('h2', {}, title), ...kids);
export const hint = (text) => el('p', { class: 'hint' }, text);
/** Markup from our own libraries only, never from people's files. */
export const svg = (markup) => { const t = document.createElement('template'); t.innerHTML = markup; const s = t.content.firstElementChild; s?.setAttribute('aria-hidden', 'true'); return s ?? ''; };

/** Re-renders a panel without losing keyboard focus or scroll position. */
export function keepFocus(root, kids) {
  const all = () => [...root.querySelectorAll('button, input, summary, select')], i = all().indexOf(document.activeElement), top = root.scrollTop;
  root.replaceChildren(...kids.flat().filter(Boolean)); root.scrollTop = top; if (i >= 0) all()[i]?.focus({ preventScroll: true });
}

const UNITS = { mm: 'millimetres', '°': 'degrees', '%': 'percent', '': 'number' };
/** f: { id, label, min, max, value, unit, step, home or reset: where a double click takes it, hint }. */
export function slider(f, oninput, onend) {
  const id = `f-${f.id.replace('.', '-')}`, step = f.step ?? 0.5, digits = step >= 0.5 ? 1 : 2, show = (v) => (Math.abs(v) < step / 10 ? 0 : +(+v).toFixed(digits)), home = f.home ?? f.reset ?? 0;
  const range = el('input', { type: 'range', class: 'range', id, min: String(f.min), max: String(f.max), step: String(step) }), num = el('input', { type: 'number', min: String(f.min), max: String(f.max), step: String(f.step ?? 1), 'aria-label': `${f.label}, ${UNITS[f.unit] ?? f.unit}` });
  range.style.setProperty('--zero', `${((home - f.min) / (f.max - f.min)) * 100}%`);
  const sync = (v) => { range.value = v; if (document.activeElement !== num) num.value = show(v); }; sync(f.value);
  range.addEventListener('input', () => { num.value = show(+range.value); oninput(+range.value); }); range.addEventListener('change', onend);
  range.addEventListener('dblclick', () => { sync(home); oninput(home); onend(); });
  num.addEventListener('change', () => { if (num.value !== '' && Number.isFinite(+num.value)) { const v = Math.max(f.min, Math.min(f.max, +num.value)); range.value = v; num.value = show(v); oninput(v); onend(); } num.blur(); });
  return { node: el('div', { class: 'slider' }, el('label', { for: id }, f.label), range, el('div', { class: 'num' }, num, f.unit && el('span', {}, f.unit)), f.hint && el('p', { class: 'hint' }, f.hint)), sync, id: f.id };
}
/** A row of choices. options: [[value, label]]. */
export const seg = (label, value, options, on) => el('div', { class: 'field' }, el('span', { class: 'flabel' }, label), el('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, name]) => el('button', { 'aria-pressed': String(v === value), onclick: () => on(v) }, name))));
export const check = (label, value, on) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: value, onchange: (e) => on(e.target.checked) }), label);
/** Picture buttons. */
export const tiles = (label, value, options, on, render, cols = 4) => el('div', { class: 'tiles', role: 'group', 'aria-label': label, style: `grid-template-columns:repeat(${cols},1fr)` }, options.map(([v, name]) => el('button', { 'aria-pressed': String(v === value), onclick: () => on(v) }, render(v), el('span', {}, name))));
export const fold = (title, open, ...kids) => el('details', { class: 'fold', open }, el('summary', {}, title), ...kids);
export const btn = (label, onclick, props = {}) => el('button', { class: 'btn', onclick, ...props }, label);
