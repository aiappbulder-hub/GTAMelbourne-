// A few people who belong to a place (the drinkers outside Young & Jackson, the travellers in Flinders Street Station's
// hall): the street crowd's own figures (js/pedestrians.js), standing about, talking, on their phones, or walking a set
// round. Their feet go through `ground(x, z)`, the same surface the player walks on there, so none of them can hang in
// the air. Drawn only within `range` of the camera.
//   (sit: the seat's height, for someone on a bench with their hands on a table; waitFace: which way a walker turns to stand)
//   people: [{ x, z, face: [x, z] | heading, pose: 'talk' | 'phone' | 'lean' | null, walk: [[x, z], ...], speed }]
import * as THREE from 'three/webgpu';
import { PersonCrowd, PersonRig } from './pedestrians.js';
import { strike, POSES } from './beach-people.js';
import { peopleSources } from './shootables.js';

/** Every group made, for js/people-solid.js (each one's userData.people: x, y, z, and down: seconds since a car hit them) */
export const placedGroups = new Set();

const DUCK = 16; // m: a shot this near and they get down behind their hands
peopleSources.add({
  each(cb) { for (const g of placedGroups) if (g.visible) for (const q of g.userData.people) if (!q.down) cb(q, q.x, q.y, q.z, q.sit ? 0.4 : 0); },
  hit(q, fromX, fromZ) { q.down = 1e-3; q.fallHeading = Math.atan2(q.x - fromX, q.z - fromZ); },
  scare(x, z) { for (const g of placedGroups) if (g.visible) for (const q of g.userData.people) if (!q.down && Math.abs(q.x - x) < DUCK && Math.abs(q.z - z) < DUCK) q.duck = 5 + (q.i % 4); }
});

export function createPlacedPeople(parent, people, ground, { range = 70, seed = 1, name = 'PlacedPeople' } = {}) {
  const hash = (i, k) => { const s = Math.sin((i + seed) * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
  const crowd = new PersonCrowd(people.length, { farDistance: 22, castShadow: false });
  const group = new THREE.Group();
  group.name = name;
  crowd.meshes.forEach((m) => { m.name = name + '-people'; group.add(m); });
  parent.add(group);
  placedGroups.add(group);
  const at = (o, x, z) => ground(x, z);
  const SIT = { bars: { y: 0.77, z: 0.52 }, bracket: { y: 0.035, z: 0.42 }, gripHalf: 0.16, crankLength: 0.01 };
  const list = people.map((p, i) => {
    const female = p.female ?? hash(i, 1) < 0.5;
    const rig = new PersonRig({ seed: seed * 17.3 + i * 5.77 + 0.4, female, scale: (female ? 0.92 : 0.98) + hash(i, 2) * 0.09, girth: 0.92 + hash(i, 3) * 0.2, hair: female ? 0.5 + hash(i, 4) * 0.5 : hash(i, 4) * 0.3 });
    const q = { ...p, rig, i, leg: 0, dir: 1, wait: 0, y: ground(p.x, p.z) };
    q.heading = p.face ? Math.atan2(p.face[0] - p.x, p.face[1] - p.z) : p.heading ?? hash(i, 5) * 6.28;
    if (q.sit) { q.root = new THREE.Object3D(); q.root.position.set(q.x, q.y, q.z); q.root.rotation.y = q.heading; q.seat = { ...SIT, seat: { y: q.sit + 0.03, z: 0 } }; }
    return q;
  });
  group.userData.people = list; // (tools/melbourne/test-floating-people.cjs measures them)
  group.visible = false;
  function step(q, dt) {
    if (!q.walk) return;
    if (q.wait > 0) { q.wait -= dt; if (q.waitFace !== undefined) q.heading = q.facing ?? q.waitFace; return; }
    const next = q.walk[q.leg], dx = next[0] - q.x, dz = next[1] - q.z, d = Math.hypot(dx, dz), v = (q.speed || 1.25) * dt;
    if (d <= v + 0.05) {
      if (q.leg + q.dir >= q.walk.length || q.leg + q.dir < 0) { q.dir = -q.dir; q.wait = 3 + hash(q.i, q.leg) * 9; }
      q.leg += q.dir;
      return;
    }
    q.x += (dx / d) * v; q.z += (dz / d) * v; q.heading = Math.atan2(dx, dz);
  }
  function update(dt, cam) {
    const near = !!cam && list.some((q) => (q.x - cam.x) ** 2 + (q.z - cam.z) ** 2 < range * range);
    group.visible = near;
    if (!near) { for (const q of list) q.down = q.duck = q.crouch = q.punches = 0; return; } // (up and about again once out of sight)
    crowd.begin();
    for (const q of list) {
      if (q.down) { // run down by a car: they crumple the way it went and lie there
        q.down += dt;
        q.rig.update(dt, q.x, q.z, q.fallHeading ?? q.heading, at, { dead: true }, 0, true, Math.min(q.down, 0.9));
        crowd.add(q.rig, Math.hypot(q.x - cam.x, q.z - cam.z));
        continue;
      }
      if (q.duck > 0 || q.crouch > 0) { // gunfire: down they go, and up again when it is quiet
        q.duck = Math.max(0, q.duck - dt);
        q.crouch = Math.max(0, Math.min(1, (q.crouch || 0) + (q.duck > 0 ? dt * 3.5 : -dt * 1.5)));
        strike(q.rig, POSES.stand, POSES.crouch, q.crouch, q.x, q.y + 0.02, q.z, q.heading, 0);
        crowd.add(q.rig, Math.hypot(q.x - cam.x, q.z - cam.z));
        continue;
      }
      if (q.sit) { q.rig.ride(q.root, 0, q.seat); crowd.add(q.rig, Math.hypot(q.x - cam.x, q.z - cam.z)); continue; }
      step(q, dt);
      q.y = ground(q.x, q.z);
      const still = !q.walk || q.wait > 0;
      q.rig.wantTalk = q.pose === 'talk' ? 1 : 0;
      q.rig.wantPhone = still && (q.pose === 'phone' || (q.walk && q.i % 2)) ? 1 : 0;
      q.rig.wantLean = q.pose === 'lean' ? 1 : 0;
      q.rig.update(dt, q.x, q.z, q.heading, at, null, 0, true, -1);
      crowd.add(q.rig, Math.hypot(q.x - cam.x, q.z - cam.z));
    }
    crowd.end();
  }
  return { group, list, update };
}
