// js/freeway-ends.js: the boards where a freeway turns back or closes (js/freeway-turnrounds.js), and at the closed end a
// barrier across the deck and a gentle turn-round, so nobody drives off it.
import * as THREE from 'three/webgpu';
import { DEAD_ENDS } from './freeway-turnrounds.js';
import { terrainHeight } from './terrain.js';

const boards = new Map(); // one texture for each kind of board
function board(lines, w, h, bg, fg) {
  const key = lines.join() + w.toFixed(1), had = boards.get(key);
  if (had) return new THREE.Mesh(had.geometry, had.material);
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round((512 * h) / w);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = fg; g.lineWidth = 12; g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${Math.round((c.height / lines.length) * 0.62)}px sans-serif`;
  lines.forEach((s, i) => g.fillText(s, c.width / 2, (c.height * (i + 0.5)) / lines.length + 4, c.width - 44));
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ map, side: THREE.DoubleSide }));
  boards.set(key, mesh);
  return mesh;
}

export function createFreewayEnds({ scene, controllerManager: cm }) {
  const group = new THREE.Group(); group.name = 'FreewayEnds';
  for (const d of DEAD_ENDS) d.top ??= terrainHeight(d.x, d.z) + d.y; // (the data's heights are above the ground)
  // the boards are made when the player first comes near: elsewhere they cost a phone nothing
  const build = (d) => {
    d.built = true;
    const rx = -d.dz, rz = d.dx; // across the road
    const put = (m, along, side, up) => { m.position.set(d.x + d.dx * along + rx * side, d.top + up, d.z + d.dz * along + rz * side); m.rotation.y = Math.atan2(-d.dx, -d.dz); group.add(m); };
    if (d.kind === 'loop') {
      for (const s of [-1, 1]) put(board(['FREEWAY ENDS', 'TURN BACK \u21ba'], 5.5, 2.6, '#f4c20d', '#111111'), -35, s * (d.hw + 0.6), 3.2);
      for (let s = -2; s <= 2; s++) put(board(['\u25c0\u25c0'], 2.4, 1.2, '#111111', '#f4c20d'), d.reach + d.hw - 0.4 - Math.abs(s) * 1.6, s * 5, 1.5);
    } else {
      for (let s = -2; s <= 2; s++) put(board(['\u2571\u2571\u2571\u2571'], (d.hw * 2) / 5, 1.1, '#d8261c', '#ffffff'), -1.5, (s * d.hw * 2) / 5, 0.65);
      put(board(['ROAD CLOSED', 'DETOUR \u21ba'], 7, 3, '#f4c20d', '#111111'), -1.6, 0, 3);
    }
  };
  scene.add(group);

  const closed = DEAD_ENDS.filter((d) => d.kind === 'closed');
  /** A car coming up to a closed end is slowed and turned round */
  let look = 0;
  function update(dt) {
    if ((look -= dt) < 0) {
      look = 0.5;
      const p = cm.getActiveEntity().position;
      for (const d of DEAD_ENDS) if (!d.built && Math.hypot(p.x - d.x, p.z - d.z) < 800) build(d);
    }
    const car = cm.entities.car;
    if (cm.activeMode !== 'car') return;
    for (const d of closed) {
      const px = car.position.x - d.x, pz = car.position.z - d.z, to = -(px * d.dx + pz * d.dz); // m still to go
      const across = pz * d.dx - px * d.dz;
      if (to > 45 || to < -12 || Math.abs(across) > d.hw + 2 || Math.abs(car.position.y - d.top) > 4) continue;
      const hx = Math.sin(car.heading), hz = Math.cos(car.heading), into = (hx * d.dx + hz * d.dz) * Math.sign(car.speed || 1);
      if (d.way ? into < -0.94 || to > 45 : into <= -0.2) { d.way = 0; continue; } // (on the way back out)
      const cap = 4 + Math.max(0, to - 12) * 0.5;
      if (Math.abs(car.speed) > cap) car.speed = Math.sign(car.speed) * Math.max(cap, Math.abs(car.speed) - 45 * dt);
      if (to < 18 || d.way) { // round they go, towards the middle of the road, and all the way round
        d.way ||= across > 0 ? 1 : -1;
        car.heading += d.way * 2.2 * dt * Math.sign(car.speed || 1);
        car.vx = car.vz = 0;
        car.speed = Math.sign(car.speed || 1) * Math.max(3, Math.min(5, Math.abs(car.speed)));
        const over = Math.abs(across) - (d.hw - 1.8); // (never over the side)
        if (over > 0) { const s = Math.sign(across) * over; car.position.x += d.dz * s; car.position.z -= d.dx * s; }
      }
      if (to < 2.5) { car.position.x += d.dx * (to - 2.5); car.position.z += d.dz * (to - 2.5); } // (never through the barrier)
    }
  }
  return { update, group, ends: DEAD_ENDS };
}
