import { Raycaster, Vector2, Vector3, Box3, MeshStandardMaterial, Color } from 'three';
import { loadPreviews, partMass } from './parts.js';
import { RobotView, PALETTE } from './model.js';
import { createScene, thumbnails } from './scene.js';
import { assemble, defaultBuild, restPose, nodeMatrices, WEAPONS, SHIN_ARMOUR, JOINTS, BODY_KEYS, HOLD_KEYS, clampJoint, fitAnkles } from './rig.js';
import { Poser, TARGETS, targetFor, makeSole } from './poser.js';
import { POSES, makePose, mirrorPose, levelFoot } from './poses.js';
import { CUT_GROUPS, CUTS, PRINT_PRESETS, splitPieces } from './pieces.js';
import { findClashes } from './clash.js';
import { checkBalance, explain } from './balance.js';
import { createBalanceView } from './balance-view.js';

const $ = (s, r = document) => r.querySelector(s);
/** el('button', { class, onclick, ... }, ...children) */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k in n && k !== 'list' && typeof v !== 'string') n[k] = v; else n.setAttribute(k, v === true ? '' : v); }
  n.append(...kids.flat().filter((k) => k != null && k !== false)); return n;
}
const block = (title, ...kids) => el('div', { class: 'block' }, title && el('h2', {}, title), ...kids);

const state = { build: defaultBuild(), pose: restPose(), cuts: ['neck', 'weapons', 'waist'], scale: 100, onBed: true, explode: 0, colours: { ...PALETTE } };
let tab = 'pose';

// ---------------------------------------------------------------- saving
const KEY = 'tiny-war-doggo';
function pack() {
  const p = {}; for (const [k, v] of Object.entries(state.pose)) if (Math.abs(v) > 0.05) p[k] = Math.round(v * 10) / 10;
  return { b: state.build, p, c: state.cuts, s: state.scale, k: state.colours };
}
function unpack(d) {
  const base = defaultBuild(), b = { ...base };
  for (const k of Object.keys(base)) if (typeof d.b?.[k] === typeof base[k]) b[k] = d.b[k];
  for (const s of ['L', 'R']) { if (!WEAPONS[b[`weapon${s}`]]) b[`weapon${s}`] = base[`weapon${s}`]; if (!SHIN_ARMOUR[b[`shin${s}`]]) b[`shin${s}`] = base[`shin${s}`]; }
  state.build = b; state.pose = restPose();
  for (const j of JOINTS) if (Number.isFinite(d.p?.[j.id])) state.pose[j.id] = clampJoint(j.id, d.p[j.id], b);
  state.pose = fitAnkles(state.pose, b);
  for (const k of BODY_KEYS) if (Number.isFinite(d.p?.[k])) state.pose[k] = Math.max(-100, Math.min(100, d.p[k]));
  for (const k of HOLD_KEYS) state.pose[k] = d.p?.[k] ? 1 : 0;
  if (Array.isArray(d.c)) state.cuts = d.c.filter((c) => CUTS[c]);
  if (d.s >= 10 && d.s <= 400) state.scale = d.s;
  for (const k of Object.keys(PALETTE)) if (/^#[0-9a-f]{6}$/i.test(d.k?.[k])) state.colours[k] = d.k[k];
}
const encode = () => btoa(JSON.stringify(pack())).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = (t) => JSON.parse(atob(t.replace(/-/g, '+').replace(/_/g, '/')));
function restore() {
  try { if (location.hash.startsWith('#r=')) { unpack(decode(location.hash.slice(3))); history.replaceState(null, '', location.pathname); return true; } } catch { /* damaged link: fall through to the last session */ }
  try { const t = localStorage.getItem(KEY); if (t) { unpack(JSON.parse(t)); return true; } } catch { /* storage blocked or damaged */ }
  return false;
}

const undoStack = []; let at = -1;
const snap = () => JSON.stringify({ build: state.build, pose: state.pose });
function commit() {
  const s = snap();
  if (undoStack[at] !== s) { undoStack.length = ++at; undoStack.push(s); if (undoStack.length > 200) { undoStack.shift(); at--; } }
  try { localStorage.setItem(KEY, JSON.stringify(pack())); } catch { /* private mode */ }
  history_(); checkClashes();
}
function history_() { $('#undo').disabled = at <= 0; $('#redo').disabled = at >= undoStack.length - 1; }
function travel(d) { if (!undoStack[at + d]) return; at += d; Object.assign(state, JSON.parse(undoStack[at])); refresh(); history_(); checkClashes(); drawPanels(); }

// ---------------------------------------------------------------- start
const stage = createScene($('#view'));
const balanceView = createBalanceView(); stage.scene.add(balanceView.group);
let sole, showBalance = true;
let view, poser, robot, pieces = [], thumbs = {}, centre = new Vector3();
const PIECE_COLOURS = ['#c8553d', '#3d7ea6', '#e0a526', '#5b8f5a', '#8c6bb1', '#d98880', '#4fa3a0', '#b07d3c', '#7087c9', '#9aa84f', '#c46a9b', '#6c7a89'];
const pieceMaterials = PIECE_COLOURS.map((c) => new MeshStandardMaterial({ color: c, roughness: 0.65 }));
const clashMaterial = new MeshStandardMaterial({ color: '#ff4b3a', emissive: '#a01508', emissiveIntensity: 0.6, roughness: 0.5 });
let clashing = new Set();

function makeThumbs(g) {
  const jobs = Object.entries(WEAPONS).map(([id, w]) => ({ id, dir: [-1, -0.75, 0.55], meshes: w.parts.map(([part, m]) => [g.get(part), m]) }));
  for (const id of Object.keys(SHIN_ARMOUR)) { const p = assemble({ ...defaultBuild(), shinL: id }, restPose()).parts.find((q) => q.key === 'plateL'); jobs.push({ id: `plate-${id}`, dir: [-0.35, -1, 0.1], meshes: [[g.get(p.part), p.matrix]] }); }
  return thumbnails(jobs);
}

// ---------------------------------------------------------------- drawing the robot
function refresh() {
  robot = assemble(state.build, state.pose); view.update(robot.parts);
  const printing = tab === 'print';
  if (printing) {
    pieces = splitPieces(robot, state.cuts);
    const whole = new Box3().setFromObject(view.group).getCenter(new Vector3()), box = new Box3();
    const printed = new Set(pieces.flatMap((p) => p.parts.map((q) => q.key)));
    for (const [k, m] of view.meshes) m.visible = printed.has(k);
    pieces.forEach((p, i) => {
      const ms = p.parts.map((q) => view.meshes.get(q.key)); box.makeEmpty();
      for (const m of ms) { m.updateMatrixWorld(true); box.expandByObject(m); }
      const d = box.getCenter(new Vector3()).sub(whole).multiplyScalar(state.explode / 160); if (p.keys.has('groin')) d.set(0, 0, 0);
      for (const m of ms) { m.material = pieceMaterials[i % pieceMaterials.length]; m.matrix.elements[12] += d.x; m.matrix.elements[13] += d.y; m.matrix.elements[14] += d.z; m.matrixWorldNeedsUpdate = true; }
    });
  } else for (const [k, m] of view.meshes) { m.visible = true; m.material = clashing.has(k) ? clashMaterial : view.materials[m.userData.info.mat]; }
  if (poser && !poser.dragging) poser.place();
  drawBalance(); syncFields(); stage.invalidate();
}

function drawBalance() {
  const on = showBalance && tab !== 'print', note = $('#balance'); balanceView.group.visible = on; note.hidden = !on; if (!on) return;
  const r = checkBalance(robot.parts, partMass, sole.feet(state.pose));
  balanceView.update(r, r.centre, r.ground); note.dataset.verdict = r.verdict; note.textContent = explain(r);
}

let clashTimer;
function checkClashes() {
  clearTimeout(clashTimer);
  clashTimer = setTimeout(() => {
    const hits = findClashes(robot.parts, (p) => view.geometry(p)); clashing = new Set(hits.flatMap(([a, b]) => [a.key, b.key]));
    const names = [...new Set(hits.map(([a, b]) => `${a.name.split(' · ')[0]} and ${b.name.split(' · ')[0].toLowerCase()}`))], c = $('#clash');
    c.hidden = !names.length;
    c.textContent = names.length ? `${names[0]} run into each other${names.length > 1 ? `, plus ${names.length - 1} more` : ''}. Move them apart or they will print stuck together.` : '';
    refresh();
  }, 120);
}

// ---------------------------------------------------------------- picking and handles
const ray = new Raycaster(); let down;
$('#view').addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
$('#view').addEventListener('pointerup', (e) => {
  if (!down || poser?.dragging || tab !== 'pose' || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
  if (poser.move.axis || poser.turn.axis) return;
  const r = e.target.getBoundingClientRect(); ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), stage.camera);
  const hit = ray.intersectObject(view.group)[0]; select(hit ? targetFor(hit.object.userData.info.key, poser.mode) : null);
});
function select(id) { poser.select(id); drawPose(); stage.invalidate(); }

const dots = new Map();
function makeHandles() {
  for (const [id, t] of Object.entries(TARGETS)) { if (t.list) continue; const b = el('button', { class: 'handle', 'aria-label': `Pose ${t.label.toLowerCase()}`, onclick: () => select(id) }, el('span', {}, t.label)); dots.set(id, b); $('#handles').append(b); }
  const v = new Vector3();
  stage.beforeRender(() => {
    const N = nodeMatrices(state.pose), { clientWidth: w, clientHeight: h } = $('#stage'), sel = poser.selected, open = /^(foot|ankle|toe)/.test(sel ?? '') && sel.at(-1);
    for (const [id, b] of dots) {
      const t = TARGETS[id], on = tab === 'pose' && ((poser.mode === 'limb' ? t.limb : t.joint) || (t.toe && t.toe === open));
      b.hidden = !on; if (!on) continue;
      v.setFromMatrixPosition(poser.frame(id, N)).project(stage.camera);
      b.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`; b.setAttribute('aria-pressed', String(id === sel));
    }
  });
  stage.invalidate();
}

// ---------------------------------------------------------------- panels
function buildTabs() {
  const tabs = [...document.querySelectorAll('[role=tab]')];
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => show(b.id.slice(4)));
    b.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + 3) % 3]; n.focus(); n.click(); } });
  });
  $('#undo').onclick = () => travel(-1); $('#redo').onclick = () => travel(1);
  document.querySelectorAll('[data-cam]').forEach((b) => { b.onclick = () => stage.look(b.dataset.cam, new Box3().setFromObject(view.group).getCenter(centre)); });
  $('#share').onclick = async (e) => {
    const url = `${location.origin}${location.pathname}#r=${encode()}`, b = e.currentTarget;
    try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } catch { history.replaceState(null, '', url); b.textContent = 'Link is in the address bar'; }
    setTimeout(() => { b.textContent = 'Copy link'; }, 2200);
  };
  addEventListener('keydown', (e) => {
    if (e.target.matches('input:not([type=range]):not([type=checkbox]):not([type=radio])')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); travel(e.shiftKey ? 1 : -1); } else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); travel(1); } else if (k === 'escape') select(null);
  });
}
function show(name) {
  tab = name;
  for (const b of document.querySelectorAll('[role=tab]')) { const on = b.id === `tab-${name}`; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $(`#${b.getAttribute('aria-controls')}`).hidden = !on; }
  if (name !== 'pose') poser.select(null);
  refresh(); drawPanels();
}
function drawPanels() { drawBuild(); drawPose(); drawPrint(); }

function drawBuild() {
  const set = (patch) => {
    Object.assign(state.build, patch);
    for (const j of JOINTS) state.pose[j.id] = clampJoint(j.id, state.pose[j.id], state.build);
    state.pose = fitAnkles(state.pose, state.build);
    refresh(); commit(); drawBuild();
  };
  const cards = (key, opts, pic, two) => el('div', { class: `cards${two ? ' two' : ''}` }, Object.entries(opts).map(([id, o]) => el('button', { class: 'card', 'aria-pressed': String(state.build[key] === id), onclick: () => set({ [key]: id }) }, el('img', { src: thumbs[pic(id)], alt: '' }), o.label ?? o)));
  const tick = (key, label) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.build[key], onchange: (e) => set({ [key]: e.target.checked }) }), label);
  keepFocus($('#build'), [
    block('Left weapon', cards('weaponL', WEAPONS, (i) => i)),
    block('Right weapon', cards('weaponR', WEAPONS, (i) => i)),
    block('Left shin plate', cards('shinL', SHIN_ARMOUR, (i) => `plate-${i}`, true)),
    block('Right shin plate', cards('shinR', SHIN_ARMOUR, (i) => `plate-${i}`, true)),
    block('Details', tick('pistons', 'Hip, knee, ankle and toe pistons'), tick('cables', 'Neck cables'), tick('voidGens', 'Void shield generators'), tick('exhaust', 'Exhaust vents')),
    block('Preview colours', el('p', { class: 'hint' }, 'Only for planning your paint job. They are not part of the download.'),
      el('div', { class: 'colours' }, [['armour', 'Armour'], ['weapon', 'Weapons'], ['frame', 'Frame'], ['metal', 'Metal']].map(([k, label]) => el('label', {}, label, el('input', { type: 'color', value: state.colours[k], oninput: (e) => { state.colours[k] = e.target.value; view.materials[k].color = new Color(e.target.value); stage.invalidate(); }, onchange: commit }))))),
  ]);
}

/** Re-renders a panel without losing keyboard focus or scroll position. */
function keepFocus(root, kids) {
  const all = () => [...root.querySelectorAll('button, input, summary')], i = all().indexOf(document.activeElement), top = root.scrollTop;
  root.replaceChildren(...kids.filter(Boolean)); root.scrollTop = top; if (i >= 0) all()[i]?.focus({ preventScroll: true });
}

let fieldInputs = [];
function slider(f, oninput, onend) {
  const id = `f-${f.id.replace('.', '-')}`, show_ = (v) => (Math.abs(v) < 0.05 ? 0 : Math.round(v * 10) / 10);
  const range = el('input', { type: 'range', class: 'range', id, min: String(f.min), max: String(f.max), step: '0.5' }), num = el('input', { type: 'number', min: String(f.min), max: String(f.max), step: '1', 'aria-label': `${f.label}, ${{ mm: 'millimetres', '°': 'degrees', '%': 'percent' }[f.unit]}` });
  range.style.setProperty('--zero', `${(((f.home ?? f.reset ?? 0) - f.min) / (f.max - f.min)) * 100}%`);
  const sync = (v) => { range.value = v; if (document.activeElement !== num) num.value = show_(v); }; sync(f.value);
  range.addEventListener('input', () => { num.value = show_(+range.value); oninput(+range.value); }); range.addEventListener('change', onend);
  range.addEventListener('dblclick', () => { const v = f.home ?? f.reset ?? 0; sync(v); oninput(v); onend(); });
  num.addEventListener('change', () => { if (num.value !== '' && Number.isFinite(+num.value)) { const v = Math.max(f.min, Math.min(f.max, +num.value)); range.value = v; num.value = show_(v); oninput(v); onend(); } num.blur(); });
  return { node: el('div', { class: 'slider' }, el('label', { for: id }, f.label), range, el('div', { class: 'num' }, num, el('span', {}, f.unit))), sync, id: f.id };
}
function syncFields() { if (!poser?.selected || tab !== 'pose') return; const s_ = poser.selected, lists = /^(foot|ankle)/.test(s_) ? [s_, `toes${s_.at(-1)}`] : [s_], v = new Map(lists.flatMap((k) => poser.read(k)).map((f) => [f.id, f.value])); for (const s of fieldInputs) if (v.has(s.id)) s.sync(v.get(s.id)); const auto = $('#toe-auto'); if (auto) auto.checked = !state.pose[`leg${s_.at(-1)}.toeHold`]; }

function drawPose() {
  const id = poser.selected, t = TARGETS[id], limb = poser.mode === 'limb';
  const setMode = (m) => { poser.mode = m; if (id && !t.toe && !(m === 'limb' ? t.limb : t.joint)) { const s = id.at(-1); poser.select(m === 'limb' ? (id === 'torso' ? 'body' : `foot${s}`) : `ankle${s}`); } drawPose(); stage.invalidate(); };
  const edit = (pose) => { state.pose = pose; refresh(); poser.place(); commit(); drawPose(); };
  const sliders = (k) => poser.fields(k).map((f) => slider(f, (v) => poser.setField(k, f.id, v), () => { poser.endField(); syncFields(); }));
  const toes = /^(foot|ankle)/.test(id ?? '') && `toes${id.at(-1)}`, own = id ? sliders(id) : [], toeInputs = toes ? sliders(toes) : [];
  fieldInputs = [...own, ...toeInputs];
  const toggle = (key, label) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: poser[key], onchange: (e) => { poser[key] = e.target.checked; } }), label);
  keepFocus($('#pose'), [
    block(null,
      el('div', { class: 'seg', role: 'group', 'aria-label': 'Posing method' },
        el('button', { 'aria-pressed': String(limb), onclick: () => setMode('limb') }, 'Whole limb'), el('button', { 'aria-pressed': String(!limb), onclick: () => setMode('joint') }, 'Single joint')),
      el('p', { class: 'hint' }, limb ? 'Drag a foot or the body by its arrows and rings. Hips, knees and ankles follow, and stop at their real limits.' : 'Click any part to turn just that joint. Limits come from where the parts would collide.')),
    id ? block(t.label, own.map((f) => f.node),
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => { poser.reset(id); syncFields(); } }, `Reset ${t.foot ? 'foot' : t.body ? 'body' : 'joint'}`),
        t.foot && el('button', { class: 'btn', onclick: () => edit(levelFoot(state.pose, t.foot, state.build)) }, 'Flatten sole')))
      : block('Nothing selected', el('p', { class: 'hint' }, 'Click the robot or one of the round handles.')),
    toes && block(TARGETS[toes].label, el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'toe-auto', checked: !state.pose[`leg${id.at(-1)}.toeHold`], onchange: (e) => { if (e.target.checked) poser.freeToes(id.at(-1)); else { state.pose[`leg${id.at(-1)}.toeHold`] = 1; commit(); } } }), 'Toes move by themselves'),
      el('p', { class: 'hint' }, 'They press flat on the mat as the foot tilts and curl when it lifts. Moving a toe yourself, here or by its dot, turns this off for this foot.'), toeInputs.map((f) => f.node),
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => { poser.reset(toes); syncFields(); } }, 'Reset toes'))),
    block('Ready-made poses', el('div', { class: 'chips' }, POSES.map((p) => el('button', { onclick: () => edit(makePose(p.id, state.build)) }, p.label))),
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => edit(mirrorPose(state.pose, state.build)) }, 'Swap left and right'), el('button', { class: 'btn', onclick: () => edit(makePose('stand', state.build)) }, 'Reset everything'))),
    block('While posing', toggle('plant', 'Feet stay put when the body moves'), toggle('stand', 'Keep the robot standing on the mat'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: showBalance, onchange: (e) => { showBalance = e.target.checked; refresh(); } }), 'Show the balance point and 250 mm base'),
      el('p', { class: 'hint' }, 'Balance is worked out from the volume of every part, in one kind of plastic. Uneven infill, heavy paint or a base will shift it.')),
  ]);
}

let busy = false;
function drawPrint() {
  if (tab !== 'print') return;
  const same = (a) => a.length === state.cuts.length && a.every((c) => state.cuts.includes(c)), preset = PRINT_PRESETS.find((p) => same(p.cuts));
  const setCuts = (c) => { state.cuts = c; refresh(); commit(); drawPrint(); }, open = $('#print details')?.open ?? !preset;
  const h = el('span', {});
  const sized = () => { const s = state.scale / 100, b = robotSize(); h.textContent = `Stands ${Math.round(b.z * s)} mm tall, ${Math.round(b.x * s)} mm wide, ${Math.round(b.y * s)} mm long.`; };
  sized();
  keepFocus($('#print'), [
    block('What to print', PRINT_PRESETS.map((p) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'preset', checked: p === preset, onchange: () => setCuts([...p.cuts]) }), el('span', {}, el('b', {}, p.label), el('small', {}, p.note)))),
      el('details', { open }, el('summary', {}, 'Choose the cuts yourself'), CUT_GROUPS.map((g) => el('fieldset', {}, el('legend', {}, g.label), el('div', { class: 'grid' }, g.cuts.map((c) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.cuts.includes(c.id), onchange: (e) => setCuts(e.target.checked ? [...state.cuts, c.id] : state.cuts.filter((x) => x !== c.id)) }), c.label))))))),
    block(`${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'}`, el('ul', { class: 'pieces' }, pieces.map((p, i) => el('li', {}, el('i', { style: `background:${PIECE_COLOURS[i % PIECE_COLOURS.length]}` }), p.name, el('button', { disabled: busy, onclick: () => download(p.name), 'aria-label': `Download ${p.name} as STL` }, 'STL')))),
      pieces.length > 1 && slider({ id: 'explode', label: 'Pull apart in the view', min: 0, max: 100, value: state.explode, unit: '%' }, (v) => { state.explode = v; refresh(); }, () => {}).node),
    block('Size', slider({ id: 'scale', label: 'Scale', min: 25, max: 200, value: state.scale, reset: 100, unit: '%' }, (v) => { state.scale = v; sized(); }, commit).node, el('p', { class: 'hint' }, h),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.onBed, onchange: (e) => { state.onBed = e.target.checked; } }), 'Centre each piece on the print bed')),
    block(null, el('button', { class: 'primary', id: 'download', disabled: busy, onclick: () => download() }, pieces.length === 1 ? 'Download STL' : `Download ${pieces.length} STLs`), el('progress', { id: 'bar', max: 1, value: 0, hidden: true }), el('p', { class: 'status', id: 'status', role: 'status' })),
  ]);
}
function robotSize() { const e = state.explode; if (e) { state.explode = 0; refresh(); } const s = new Box3().setFromObject(view.group, true).getSize(new Vector3()); if (e) { state.explode = e; refresh(); } return s; }

function download(only) {
  if (busy) return; busy = true;
  drawPrint(); $('#bar').hidden = false;
  const say = (t, bad) => { const s = $('#status'); if (s) { s.textContent = t; s.classList.toggle('bad', !!bad); } };
  say('Loading full-detail parts');
  const w = new Worker(new URL('./export.worker.js', import.meta.url), { type: 'module' });
  const end = (t, bad) => { busy = false; w.terminate(); drawPrint(); say(t, bad); };
  w.onmessage = ({ data }) => {
    if (data.error) return end(`The download failed: ${data.error}. Try again.`, true);
    if (data.file) {
      const url = URL.createObjectURL(new Blob([data.file], { type: data.type })); el('a', { href: url, download: data.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      return end(`Saved ${data.name} (${(data.file.length / 1e6).toFixed(0)} MB).`);
    }
    const b = $('#bar'); if (b) b.value = data.progress; say(data.note);
  };
  w.onerror = (e) => end(`The download failed: ${e.message || 'the export could not start'}. Try again.`, true);
  w.postMessage({ build: state.build, pose: state.pose, cuts: state.cuts, scale: state.scale / 100, onBed: state.onBed, only });
}

// ---------------------------------------------------------------- go
try {
  const geometries = await loadPreviews();
  view = new RobotView(geometries); stage.scene.add(view.group);
  sole = makeSole(geometries, (p) => assemble(defaultBuild(), p).parts);
  stage.ground.position.z = sole.ground;
  const restored = restore();
  if (!restored) state.pose = makePose('march', state.build);
  poser = new Poser({ ...stage, canvas: $('#view'), get: () => state, set: (pose) => { state.pose = pose; refresh(); }, commit, sole });
  thumbs = makeThumbs(geometries);
  for (const k of Object.keys(PALETTE)) view.materials[k].color.set(state.colours[k]);
  refresh(); commit();
  centre = new Box3().setFromObject(view.group).getCenter(new Vector3()); stage.look('home', centre);
  buildTabs(); drawPanels(); makeHandles(); $('#loading').remove();
  if (import.meta.env.DEV) window.app = { state, poser, stage, view };
} catch (err) {
  console.error(err);
  $('#loading p').textContent = /WebGL/i.test(err.message) ? 'This page needs WebGL. Turn on hardware acceleration or try another browser.' : `The parts could not be loaded (${err.message}). Reload to try again.`;
}
