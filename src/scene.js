// Renderer, lights, cutting mat and camera.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { themed } from './ui/dom.js';

function matTexture(aniso) {
  // 500 x 500 mm of ruled mat, 10 mm grid, heavier line and numerals every 50 mm
  const S = 2048, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), mm = S / 500;
  g.fillStyle = themed('--tb-raise-2'); g.fillRect(0, 0, S, S);
  for (let i = 0; i <= 50; i++) {
    const big = i % 5 === 0; g.strokeStyle = big ? 'rgba(226,232,222,.42)' : 'rgba(226,232,222,.13)'; g.lineWidth = big ? 2.4 : 1.4;
    g.beginPath(); g.moveTo(i * 10 * mm, 0); g.lineTo(i * 10 * mm, S); g.moveTo(0, i * 10 * mm); g.lineTo(S, i * 10 * mm); g.stroke();
  }
  g.fillStyle = 'rgba(226,232,222,.6)'; g.font = '600 24px Barlow, sans-serif';
  for (let i = -4; i <= 4; i++) if (i) { g.fillText(`${Math.abs(i * 50)}`, S / 2 + i * 50 * mm + 5, S / 2 - 6); g.fillText(`${Math.abs(i * 50)}`, S / 2 + 6, S / 2 + i * 50 * mm - 6); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
  const scene = new THREE.Scene(); const room = themed('--tb-raise'); scene.background = new THREE.Color(room); scene.fog = new THREE.Fog(room, 700, 1500);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
  scene.add(new THREE.HemisphereLight('#f4f1e6', '#39413f', 0.7));
  const key = new THREE.DirectionalLight('#fff3dc', 2.6); key.position.set(-190, -260, 380); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.5; key.shadow.radius = 5;
  Object.assign(key.shadow.camera, { left: -230, right: 230, top: 230, bottom: -230, near: 50, far: 900 });
  const rim = new THREE.DirectionalLight('#bcd3e0', 1.1); rim.position.set(220, 260, 200);
  scene.add(key, rim);

  const mat = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }));
  const table = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: room, roughness: 1 }));
  mat.receiveShadow = table.receiveShadow = true; table.position.z = -1.5;
  const ground = new THREE.Group(); ground.add(mat, table); scene.add(ground);
  const paint = () => { mat.material.map = matTexture(renderer.capabilities.getMaxAnisotropy()); mat.material.needsUpdate = true; };
  paint();

  const camera = new THREE.PerspectiveCamera(32, 1, 5, 4000); camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas); orbit.enableDamping = true; orbit.dampingFactor = 0.12;
  orbit.minDistance = 120; orbit.maxDistance = 1300;

  let dirty = true; const before = [];
  const invalidate = () => { dirty = true; };
  orbit.addEventListener('change', invalidate);
  document.fonts?.ready.then(() => { paint(); invalidate(); });
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 1 ? 44 : 32; camera.updateProjectionMatrix(); invalidate();
  };
  new ResizeObserver(resize).observe(canvas.parentElement); resize();
  renderer.setAnimationLoop(() => {
    orbit.update(); if (!dirty) return; dirty = false;
    camera.updateMatrixWorld(); // the joint dots are placed before the draw, so they need this frame's camera, not the last one's
    for (const f of before) f();
    renderer.render(scene, camera);
  });

  const VIEWS = { home: [-0.72, -1, 0.34], front: [0, -1, 0.06], side: [-1, 0, 0.06], back: [0.5, 1, 0.3] };
  const look = (name, centre) => { orbit.target.copy(centre); camera.position.copy(centre).addScaledVector(new THREE.Vector3(...VIEWS[name]).normalize(), 660); orbit.update(); invalidate(); };
  return { renderer, scene, camera, orbit, ground, invalidate, beforeRender: (f) => before.push(f), look };
}

/** Small pictures of parts for the build menu. */
export function thumbnails(jobs) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(240, 180);
  const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(); cam.up.set(0, 0, 1);
  const L = new THREE.DirectionalLight('#fff', 2.8); L.position.set(-1, -1.4, 2); s.add(L, new THREE.HemisphereLight('#fff', '#777', 1.9));
  const m = new THREE.MeshStandardMaterial({ color: '#a3aec6', roughness: 0.75 }), out = {};
  for (const { id, meshes, dir } of jobs) {
    const g = new THREE.Group(), pts = [], v = new THREE.Vector3();
    for (const [geo, matrix] of meshes) { const k = new THREE.Mesh(geo, m); k.matrixAutoUpdate = false; k.matrix.copy(matrix); g.add(k); }
    s.add(g); g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g, true), c = box.getCenter(new THREE.Vector3());
    cam.position.copy(c).addScaledVector(new THREE.Vector3(...dir).normalize(), 500); cam.lookAt(c); cam.updateMatrixWorld();
    for (let i = 0; i < 8; i++) pts.push(v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse).clone());
    const hx = Math.max(...pts.map((p) => Math.abs(p.x))), hy = Math.max(...pts.map((p) => Math.abs(p.y))), h = Math.max(hy, hx * 0.75) * 0.95;
    Object.assign(cam, { left: -h / 0.75, right: h / 0.75, top: h, bottom: -h, near: 1, far: 1000 }); cam.updateProjectionMatrix();
    r.render(s, cam); out[id] = r.domElement.toDataURL(); s.remove(g);
  }
  r.dispose(); r.forceContextLoss(); return out;
}
