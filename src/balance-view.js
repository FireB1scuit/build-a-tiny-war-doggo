// Draws the balance check on the mat: the area the feet stand on, the weight point and a plumb line between them.
import * as THREE from 'three';

const COLOURS = { stands: '#6fd08c', wobbly: '#f0b429', falls: '#ff5a47' };

export function createBalanceView() {
  const group = new THREE.Group(), flat = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
  const fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ ...flat, opacity: 0.16 }));
  const edge = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(4.2, 5.8, 40), new THREE.MeshBasicMaterial({ ...flat, depthTest: false }));
  const spot = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24), ring.material);
  // seen through the body, because the weight point sits inside it
  const ball = new THREE.Mesh(new THREE.SphereGeometry(3.4, 24, 16), new THREE.MeshBasicMaterial({ depthTest: false, transparent: true }));
  const plumb = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]), new THREE.LineDashedMaterial({ depthTest: false, transparent: true, opacity: 0.85, dashSize: 0.03, gapSize: 0.02 }));
  plumb.computeLineDistances();
  ring.renderOrder = spot.renderOrder = plumb.renderOrder = 10; ball.renderOrder = 11;
  group.add(fill, edge, ring, spot, ball, plumb);
  return {
    group,
    update({ area, verdict }, centre, ground) {
      const z = ground + 0.4, pts = area.map(([x, y]) => new THREE.Vector3(x, y, z));
      for (const m of [fill, edge]) m.geometry.dispose();
      edge.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      fill.geometry = new THREE.BufferGeometry().setFromPoints(pts); fill.geometry.setIndex(pts.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
      fill.visible = pts.length > 2;
      for (const m of [fill, edge, ring, ball, plumb]) m.material.color.set(COLOURS[verdict]);
      ring.position.set(centre.x, centre.y, z + 0.1); spot.position.copy(ring.position); ball.position.copy(centre);
      plumb.position.copy(ring.position); plumb.scale.z = Math.max(0.01, centre.z - z);
    },
  };
}
