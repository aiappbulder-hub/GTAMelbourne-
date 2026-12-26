// js/story/leader.js: someone the player follows or chases in a job: a car (or a person on foot) that goes along a
// fixed route of [x, z] points at its own pace, slowing for the bends, and stops at the end. missions.js decides what
// the distance to it means (too far: lost; too close: spotted; there at the end: caught). It eases off a little when
// the player drops well back, so a slow start doesn't lose the job.
import * as THREE from 'three/webgpu';
import { addOccupants, makeOccupants } from '../occupants.js';

export function createLeader({ scene, controllerManager, cast = null, traffic = () => null, parked = () => [] }) {
  const models = new Map();
  async function loadModel(file, color) {
    if (file === 'chopper') { // (a bikie's bike: js/bikies.js; the story sits its rider on `mesh`)
      const bike = (await import('../bikies.js')).buildBike(2), root = new THREE.Group();
      root.rotation.order = 'YXZ'; root.add(bike.group); bike.stand.visible = false; root.userData.grips = bike.grips;
      return { root, wheels: [], people: null };
    }
    if (!models.has(file)) {
      models.set(file, (async () => {
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        return new GLTFLoader().loadAsync(new URL(`../../../models/custom/${file}.json`, import.meta.url).href);
      })());
    }
    const gltf = await models.get(file);
    const body = gltf.scene.clone(true);
    body.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (o.material && o.material.name === 'Body') { o.material = o.material.clone(); o.material.color.setHex(color); }
    });
    const people = addOccupants(body);
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    root.add(body);
    const wheels = ['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right'].map((n) => body.getObjectByName(n)).filter(Boolean);
    return { root, wheels, people };
  }

  const KEY = 'leader';
  let car = null; // { root, wheels, file, color }
  let active = false, moving = false, arrived = false;
  let riders = 2; // people seen in the car (0 once they are out on foot: seat())
  let route = [], k = 0; // route[k] is the next point
  let pos = { x: 0, z: 0 }, heading = 0, v = 0, vMax = 14, far = 150;
  let person = null; // a model id: on foot
  // In a car it is solid to the traffic: it swings `lat` metres to its right (or left) of the route round what is in its way,
  // brakes when there is no way round, and after a few seconds of that shoves the car in front aside
  let lat = 0, latWant = 0, heldT = 0;
  const latPos = () => ({ x: pos.x - Math.cos(heading) * lat, z: pos.z + Math.sin(heading) * lat });
  // metres of clear road ahead with the car `off` metres right of the route: { gap, v (how fast what is there goes), c }
  function wayAhead(off) {
    const fx = Math.sin(heading), fz = Math.cos(heading), ox = pos.x - fz * off, oz = pos.z + fx * off, T = traffic();
    let gap = Infinity, sp = 0, c = null;
    const see = (o, x, z, yaw, hl, hw, s) => {
      const dx = x - ox, dz = z - oz, along = dx * fx + dz * fz;
      if (along < -1 || along > 45) return;
      const side = Math.abs(dz * fx - dx * fz), al = Math.abs(Math.sin(yaw) * fx + Math.cos(yaw) * fz), ac = Math.sqrt(Math.max(0, 1 - al * al));
      if (side > 1.15 + hw * al + hl * ac) return;
      const g = along - 2.2 - hl * al - hw * ac;
      if (g < gap) { gap = g; sp = s * (Math.sin(yaw) * fx + Math.cos(yaw) * fz); c = o; }
    };
    for (const list of [T?.cars, T?.buses]) for (const q of list || []) if (!q.driven && (q.edge || q.parked)) see(q, q.x, q.z, (q.yaw || 0) + (q.yawOffset || 0), q.halfL || q.half || 2.2, q.halfWidth || 0.92, q.speed || 0);
    for (const q of parked()) see(null, q.x, q.z, q.yaw, q.halfL, q.halfW, 0);
    return { gap, v: sp, c };
  }
  const walled = (off) => [3, 10].some((a) => {
    const x = pos.x + Math.sin(heading) * a - Math.cos(heading) * off, z = pos.z + Math.cos(heading) * a + Math.sin(heading) * off;
    return (controllerManager.nearColliders?.(x, z, 2) || []).some((b) => !b.curb && x > b.minX - 1 && x < b.maxX + 1 && z > b.minZ - 1 && z < b.maxZ + 1);
  });
  // a car of the traffic that has driven into its side is knocked off it
  function knockClear() {
    const T = traffic(), P = latPos(), fx = Math.sin(heading), fz = Math.cos(heading);
    for (const q of T?.cars || []) {
      if (q.driven || !(q.edge || q.parked)) continue;
      const dx = q.x - P.x, dz = q.z - P.z;
      if (dx * dx + dz * dz > 30) continue;
      const h = (q.yaw || 0) + (q.yawOffset || 0), gx = Math.sin(h), gz = Math.cos(h), hl = q.halfL || q.half || 2.2, hw = q.halfWidth || 0.92;
      let d = Infinity, nx = 0, nz = 0;
      for (const [ax, az] of [[fx, fz], [fz, -fx], [gx, gz], [gz, -gx]]) {
        const c = dx * ax + dz * az, k = 2.2 * Math.abs(fx * ax + fz * az) + 0.95 * Math.abs(fz * ax - fx * az) + hl * Math.abs(gx * ax + gz * az) + hw * Math.abs(gz * ax - gx * az) - Math.abs(c);
        if (k < d) { d = k; nx = c < 0 ? -ax : ax; nz = c < 0 ? -az : az; }
      }
      if (d < 0.08) continue;
      if (q.edge) traffic()?.barge?.(q, nx * 3 + fx * v * 0.3, nz * 3 + fz * v * 0.3);
      if (!q.bus) { q.x += nx * d; q.z += nz * d; }
    }
  }
  // how fast it may go for what is ahead; picks its side
  function mind(dt) {
    const here = wayAhead(latWant), need = 10 + v * 1.4;
    if (here.gap < need && here.v < vMax * 0.7) {
      let best = latWant, bg = here.gap + 6;
      for (const o of [0, 3.2, -3.2, 5.6, -5.6]) { if (o === latWant || (o && walled(o))) continue; const g = Math.min(60, wayAhead(o).gap); if (g > bg) { bg = g + (Math.abs(o) < 4 ? 4 : 0); best = o; } }
      latWant = best;
    } else if (latWant && wayAhead(0).gap > need + 8) latWant = 0;
    knockClear();
    const l0 = lat, r = Math.min(3.4, 0.6 + v * 0.35) * dt;
    lat += Math.max(-r, Math.min(r, latWant - lat));
    const now = wayAhead(lat), way = Math.abs(latWant - lat) > 0.6 ? now : wayAhead(latWant);
    heldT = v < 1.2 && now.gap < 7 ? heldT + dt : 0;
    if (heldT > 3 && now.c) {
      const s = (now.c.x - pos.x) * -Math.cos(heading) + (now.c.z - pos.z) * Math.sin(heading) - lat >= 0 ? 1 : -1;
      if (traffic()?.barge?.(now.c, -Math.cos(heading) * 4.5 * s + Math.sin(heading) * 2, Math.sin(heading) * 4.5 * s + Math.cos(heading) * 2, s * -0.7)) heldT = 1.5; else heldT = 0;
    }
    const g = Math.min(now.gap, way.gap + 3);
    return { want: g < 1e3 ? Math.max(0, now.v) + Math.sqrt(2 * 7 * Math.max(0, g - 2)) : 1e3, room: Math.max(0, now.gap - 0.4), slip: (lat - l0) / Math.max(dt, 1e-3) };
  }
  let token = 0;

  const player = () => controllerManager.getActiveEntity().position;
  const ground = (x, z) => controllerManager.getGroundHeight(x, z, 'person') || 0;

  /** Put it at the start of `pts` ([[x, z], ...]), waiting; go() sets it off. person: a model id (on foot), else a car */
  async function start({ pts, speed = 14, file = 'barrina', color = 0xe8e8e8, person: who = null, ease = 150 }) {
    const my = ++token;
    route = pts.map(([x, z]) => ({ x, z }));
    k = 1;
    pos = { ...route[0] };
    heading = route[1] ? Math.atan2(route[1].x - pos.x, route[1].z - pos.z) : 0;
    v = 0; vMax = speed; far = ease; lat = latWant = heldT = 0;
    active = true; moving = false; arrived = false;
    person = who;
    if (car) car.root.visible = false;
    if (person) return;
    if (!car || car.file !== file || car.color !== color) {
      if (car) scene.remove(car.root);
      const m = await loadModel(file, color);
      if (my !== token) return;
      car = { ...m, file, color };
      seat(riders);
    }
    car.root.visible = true;
    if (!car.root.parent) scene.add(car.root);
    place(0);
  }
  /** How many sit in it: a lead step's `people` (js/missions.js). One: the driver alone */
  function seat(n = 2) {
    riders = n;
    if (!car?.people) return;
    car.people.visible = n > 0;
    if (n > 0) car.people.geometry = makeOccupants(n).geometry;
  }
  function go() { if (active) moving = true; }
  /** The pace and the easing distance of the step that sets it off (it may have been parked by an earlier one) */
  function tune({ speed, ease }) { if (speed) vMax = speed; if (ease) far = ease; }
  /** Caught before the end: it stops where it is */
  function halt() { if (!active) return; arrived = true; v = 0; place(0); }
  function stop() {
    token++;
    active = false; moving = false;
    if (car) car.root.visible = false;
    if (person) cast?.setActor(KEY, null, null);
    person = null;
  }
  // the sharpest turn over the next `ahead` metres of route (radians)
  function bendAhead(ahead) {
    let L = 0, worst = 0, h0 = heading, a = pos;
    for (let i = k; i < route.length && L < ahead; i++) {
      const b = route[i], d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 0.5) continue;
      const h = Math.atan2(b.x - a.x, b.z - a.z);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(h - h0), Math.cos(h - h0))));
      h0 = h; L += d; a = b;
    }
    return worst;
  }
  function left() {
    let L = 0, a = pos;
    for (let i = k; i < route.length; i++) { L += Math.hypot(route[i].x - a.x, route[i].z - a.z); a = route[i]; }
    return L;
  }
  function update(dt) {
    if (!active) return;
    if (moving && !arrived) {
      const d = distance();
      let want = vMax * (1 - Math.min(0.7, bendAhead(Math.max(12, v * 1.5)) / (Math.PI * 0.6)));
      if (d > far * 0.55) want *= THREE.MathUtils.clamp(1 - (d - far * 0.55) / (far * 0.45), 0.35, 1); // waits for a player well back
      want = Math.min(want, Math.sqrt(2 * (person ? 4 : 6) * left()) + 0.3); // and pulls up at the end
      const road = person ? null : mind(dt);
      if (road) want = Math.min(want, road.want);
      v += THREE.MathUtils.clamp(want - v, (road ? -13 : -9) * dt, (person ? 6 : 4) * dt);
      v = Math.max(0, v);
      let move = road ? Math.min(v * dt, road.room) : v * dt;
      if (road && move < v * dt) v = Math.max(0, Math.min(v, wayAhead(lat).v));
      while (move > 0 && k < route.length) {
        const b = route[k], dd = Math.hypot(b.x - pos.x, b.z - pos.z);
        if (dd <= move) { pos = { x: b.x, z: b.z }; k++; move -= dd; continue; }
        pos = { x: pos.x + ((b.x - pos.x) / dd) * move, z: pos.z + ((b.z - pos.z) / dd) * move };
        move = 0;
      }
      if (k >= route.length) { arrived = true; v = 0; }
      const t = route[Math.min(k, route.length - 1)];
      if (Math.hypot(t.x - pos.x, t.z - pos.z) > 0.5) {
        const h = Math.atan2(t.x - pos.x, t.z - pos.z);
        heading += Math.atan2(Math.sin(h - heading), Math.cos(h - heading)) * Math.min(1, dt * (person ? 9 : 5));
      }
    }
    place(dt);
  }
  function place(dt) {
    if (person) {
      const p = player();
      const h = arrived ? Math.atan2(p.x - pos.x, p.z - pos.z) : heading; // caught: turns to face you
      cast?.setActor(KEY, person, { x: pos.x, y: ground(pos.x, pos.z), z: pos.z, heading: h, speed: v, ease: 7 }, arrived ? 'nervous_idle' : 'look');
      return;
    }
    if (!car) return;
    const P = latPos();
    car.root.position.set(P.x, Math.max(0, ground(P.x, P.z)), P.z);
    car.root.rotation.set(0, heading - Math.atan2(latWant - lat, 14) * Math.min(1, v / 5), 0); // (nosing over as it swings out)
    for (const w of car.wheels) w.rotation.x += (v * dt) / 0.33;
  }
  const solidKey = { kind: 'mission' }; // (js/vehicle-solids.js)
  function distance() { const p = player(), q = latPos(); return Math.hypot(p.x - q.x, p.z - q.z); }

  return {
    start, go, seat, stop, update, distance, tune, halt,
    get active() { return active; },
    get moving() { return moving; },
    get arrived() { return arrived; },
    get position() { return latPos(); },
    get speed() { return v; },
    get mesh() { return active && !person ? car?.root : null; },
    /** A car's footprint (for the player to bump into), or null */
    box() {
      const q = latPos();
      return active && !person && car ? { key: solidKey, kind: 'mission', x: q.x, y: car.root.position.y, z: q.z, yaw: heading, halfL: 2.2, halfW: 0.95, speed: v, mass: 1600,
        bump: (s) => { v = Math.max(0, Math.min(v, s)); } } : null;
    }
  };
}
