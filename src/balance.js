// Where the weight of the posed robot falls, and whether that is inside the area its feet stand on.
import { Vector3 } from 'three';

/** Plastic volume (mm³) and its centre. `massOf(part)` gives { solid, skin }, each [volume, x, y, z], or nothing if it is not known yet. */
export function weigh(parts, massOf, fill = 'solid') {
  const centre = new Vector3(), v = new Vector3(); let volume = 0;
  for (const p of parts) {
    const mass = massOf(p.part); if (!mass) continue;
    const [m, x, y, z] = mass[fill], w = p.split ? m / 2 : m; // split pistons appear twice: tube and rod
    centre.addScaledVector(v.set(x, y, z).applyMatrix4(p.matrix), w); volume += w;
  }
  return { centre: centre.divideScalar(volume), volume };
}

/** Convex outline of [x, y] points, anticlockwise. */
export function outline(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const p of list) { while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 1e-9) h.pop(); h.push(p); } h.pop(); return h; };
  return pts.length < 3 ? pts : [...half(pts), ...half(pts.reverse())];
}

/**
 * margin: mm from the weight point to the nearest edge of the standing area, negative when outside.
 * lean: degrees it can be tipped that way before it goes over. towards: the side it would fall to.
 */
export function balance(centre, contacts, ground) {
  const area = outline(contacts), height = Math.max(1, centre.z - ground); let margin = Infinity, out = [0, -1];
  for (let i = 0; i < area.length; i++) {
    const a = area[i], b = area[(i + 1) % area.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-6) continue;
    const n = [dy / l, -dx / l], d = (a[0] - centre.x) * n[0] + (a[1] - centre.y) * n[1];
    if (d < margin) { margin = d; out = n; }
  }
  if (area.length < 3) margin = -Math.hypot(area[0][0] - centre.x, area[0][1] - centre.y);
  const towards = Math.abs(out[1]) >= Math.abs(out[0]) ? (out[1] < 0 ? 'forwards' : 'backwards') : out[0] > 0 ? 'to its left' : 'to its right';
  const lean = (Math.atan2(margin, height) * 180) / Math.PI;
  return { area, margin, lean, towards, verdict: margin <= 0 ? 'falls' : lean < 5 ? 'wobbly' : 'stands' };
}

const TOUCH = 0.5; // mm: closer to the lowest point than this counts as resting on the mat
/**
 * Full check. feet: { L: { low, points: [[x, y, z]] }, R }. Solid and hollow prints balance slightly differently,
 * so both are tried and the less steady one is reported.
 */
export function checkBalance(parts, massOf, feet) {
  const ground = Math.min(feet.L.low, feet.R.low), on = (f, low) => f.points.filter((p) => p[2] < low + TOUCH);
  const contacts = [...on(feet.L, ground), ...on(feet.R, ground)], raised = ['L', 'R'].find((s) => feet[s].low >= ground + TOUCH);
  const worst = (pts) => ['solid', 'skin'].map((fill) => { const { centre } = weigh(parts, massOf, fill); return { centre, ...balance(centre, pts, ground) }; }).sort((a, b) => a.lean - b.lean)[0];
  const r = { ...worst(contacts), ground, raised };
  if (raised && r.verdict !== 'stands') { r.lift = feet[raised].low - ground; r.propped = worst([...contacts, ...on(feet[raised], feet[raised].low)]).verdict !== 'falls'; }
  return r;
}

export function explain({ verdict, margin, lean, towards, raised, lift, propped }) {
  const tip = `${Math.max(1, Math.round(lean))}°`, foot = raised === 'L' ? 'left' : 'right';
  if (verdict === 'stands') return `Stands on its own. It can tip ${tip} before it falls ${towards}.`;
  const prop = propped ? ` Rest the raised ${foot} foot on something ${Math.round(lift)} mm high to hold it up.` : '';
  if (verdict === 'wobbly') return `Only just stands: a ${tip} tip makes it fall ${towards}.${prop}`;
  return `Falls ${towards}. Its weight is ${Math.max(1, Math.round(-margin))} mm outside its feet.${prop}`;
}
