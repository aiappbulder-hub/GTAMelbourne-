// A car tailing the player (a mission's pursuer): it drives the route the player actually drove (a trail of points
// dropped every few metres), so it never needs the AI road network and can't cut through buildings, and it works in
// any suburb. It slows for the bends ahead and stops for traffic in front of it, keeps a gap behind the player, and is
// "lost" once the player stays far enough clear for long enough (missions.js decides that from distance()).
import * as THREE from 'three/webgpu';
import { addOccupants } from './occupants.js';
import { makeCabin } from './car-cabins.js';
import { terrainHeight } from './terrain.js';
import { polygonContains } from './building-collision.js';

// Pursuit roles (tail / side / front) and the brake-check and bumper-tap rhythm are adapted from Red Clay Chase's
// police AI (js/game.js: assignRole and the side/front/tail phases), MIT, Copyright (c) 2026 noclipepe,
// https://github.com/noclipepe/red-clay-chase. See melbourne3d/CREDITS.md.

const CRUMB = 3; // metres between trail points
const GAP = 18; // how close it follows (metres of trail)
const STOP = 8; // never closer than this
const CREW = [-5, -9]; // (the officers' looks: js/car-cabins.js)
const MIN_SEP = 6; // police cars push apart inside this (metres between centres)
// Every pursuer on the road, so they keep apart: one behind another brakes for it like any car in front, and the free
// steering roles (side / front) steer clear of each other instead of piling into the same spot
const LIVE = new Set();

// crumbOk(x, z): whether a point the player has reached goes on the trail (the rival skips a player's footpath steps);
// roadOk(x, z): whether a point is on the roadway (an overtake only swings out onto road)
export function createPursuer({ scene, controllerManager, traffic = () => null, routeFrom = null, overtake = false, crumbOk = null, roadOk = null, customCars = null, solidCars = false, extraCars = null }) {
  const models = new Map();
  async function loadModel(file, color) {
    if (customCars && customCars[file]) return customCars[file](); // (a model built elsewhere: { root, wheels[] }, root in 'YXZ' order; Snake's Aventador)
    if (file === 'police') { // Victoria Police cruiser from Red Clay Chase's (js/rcc-police.js)
      const { buildPoliceCruiser } = await import('./rcc-police.js');
      return withCrew(buildPoliceCruiser());
    }
    if (!models.has(file)) {
      models.set(file, (async () => {
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        return new GLTFLoader().loadAsync(new URL(`../../models/custom/${file}.json`, import.meta.url).href);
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
  // the two officers in a cruiser: seen while it drives, gone when it is parked (they are out on foot: js/police.js). Its
  // windows are cut out while they're in, over a cabin with seats, dash and doors (js/car-cabins.js)
  function withCrew({ root, wheels }) {
    const people = makeCabin('sedan', [CREW[0], CREW[1]]);
    root.add(people);
    return { root, wheels, people };
  }
  function seats() {
    if (!car?.people || car.file !== 'police') return;
    car.people.visible = !parked;
    car.root.userData.setWindows(!parked);
  }

  let car = null; // { root, wheels }
  let active = false;
  let trail = []; // [{ x, y, z }]; trail[0] is the next point the pursuer drives to
  let pos = { x: 0, y: 0, z: 0 }, heading = 0, v = 0, vMax = 30;
  let token = 0;
  let parked = false; // waiting at the kerb until release()
  let info = null;
  // `overtake` (the rival, js/rival.js): stuck behind a car, it swings out `lat` metres to its right (into the oncoming
  // lane: traffic keeps left) and passes, then tucks back in. The route stays where it is; only the car sits off it.
  let lat = 0, stuckT = 0;
  // Searching (js/wanted.js, the wanted state machine): the player is out of sight, so the car stops following him. No more
  // crumbs are dropped; it drives the trail it has (wanted.js lays road waypoints around the search circle) at a patrol pace
  let searching = false;
  const lat0 = () => lat, clearLat = () => { lat = 0; stuckT = 0; };
  const latPos = () => (lat ? { x: pos.x - Math.cos(heading) * lat, y: pos.y, z: pos.z + Math.sin(heading) * lat } : pos);
  // Role (set by wanted.js from how many cars are chasing): 'tail' follows the player's route and taps the bumper now and
  // then; 'side' (side = -1 left, 1 right) draws level and leans in; 'front' gets ahead and brake-checks. Side and front
  // cars steer freely beside/ahead of the player and fall back to the route when a building is in the way.
  const roleState = { role: 'tail', side: 1, phase: 0, phaseT: 0, free: false, blockT: 0, intensity: 0.5, brake: false };
  function setRole(role, side = 1, intensity = 0.5) {
    if (roleState.role !== role || roleState.side !== side) { if (roleState.free) rejoin(); roleState.phase = 0; roleState.phaseT = 0; roleState.free = false; roleState.brake = false; }
    roleState.role = role; roleState.side = side; roleState.intensity = intensity;
  }
  // back on the route after steering freely: from where it is now, not from the crumbs dropped since it left the route
  // (they start back where it went free, so it would turn round for them)
  function rejoin() {
    const seed = routeFrom?.(pos.x, pos.z);
    trail = seed ? seed.map((q) => ({ ...q })) : trail.filter((q) => (q.x - pos.x) * Math.sin(heading) + (q.z - pos.z) * Math.cos(heading) > 0);
  }
  function blocked(x, z) {
    const near = controllerManager.nearColliders?.(x, z, 3) || [];
    for (const c of near) {
      if (x < c.minX - 1.2 || x > c.maxX + 1.2 || z < c.minZ - 1.2 || z > c.maxZ + 1.2) continue;
      if (c.polygon ? polygonContains(c.polygon, x, z) : true) return true;
    }
    return false;
  }
  let gapStop = STOP; // this one's own closest following distance (police units keep different gaps)
  let extraGap = 0; // how much further back than STOP this unit sits (its place in the queue)
  const me = { get active() { return active; }, get pos() { return pos; }, get heading() { return heading; }, get v() { return v; } };

  /** Start tailing from (x, z, heading): a dark sedan by default */
  async function start({ x, z, heading: h = 0, file = 'comodo', color = 0x2b2f33, speed = 30, wait = false, stopGap = STOP, seed = null }) {
    const my = ++token;
    lat = 0; stuckT = 0; searching = false;
    flat = flatT = 0; doom = disabled = false;
    active = true;
    leaving = 0;
    parked = wait;
    pos = { x, y: terrainHeight(x, z), z };
    heading = h;
    v = 0;
    vMax = speed;
    trail = seed ? seed.map((q) => ({ x: q.x, y: q.y ?? terrainHeight(q.x, q.z), z: q.z })) : []; // (a unit starts on the route the player drove)
    gapStop = stopGap;
    extraGap = Math.max(0, stopGap - STOP);
    LIVE.add(me);
    if (seed && seed.length > 1) heading = Math.atan2(seed[1].x - seed[0].x, seed[1].z - seed[0].z);
    if (!car || car.file !== file) {
      if (car) scene.remove(car.root);
      const m = await loadModel(file, color);
      if (my !== token) return; // stopped (or restarted) while the model loaded
      car = { ...m, file };
    }
    ghost = false;
    seats();
    car.root.visible = true;
    if (!car.root.parent) scene.add(car.root);
    place(0);
  }
  function stop() {
    token++;
    LIVE.delete(me);
    active = false;
    leaving = 0;
    trail = [];
    if (car) car.root.visible = false;
  }

  const player = () => controllerManager.getActiveEntity();
  // metres of trail between the pursuer and the player
  function trailLength() {
    let L = 0, a = pos;
    for (const b of trail) { L += Math.hypot(b.x - a.x, b.z - a.z); a = b; }
    const p = player().position;
    return L + Math.hypot(p.x - a.x, p.z - a.z);
  }
  // the sharpest turn in the trail over the next `ahead` metres (radians)
  function bendAhead(ahead) {
    let L = 0, worst = 0, h0 = heading, a = pos;
    for (const b of trail) {
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 0.01) continue;
      const h = Math.atan2(b.x - a.x, b.z - a.z);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(h - h0), Math.cos(h - h0))));
      L += d;
      a = b;
      if (L > ahead) break;
    }
    return worst;
  }
  // how far ahead the nearest car in the traffic is, in the pursuer's path (Infinity: none within 30 m)
  function carAhead(off = lat) {
    const fx = Math.sin(heading), fz = Math.cos(heading), ox = pos.x - Math.cos(heading) * off, oz = pos.z + Math.sin(heading) * off;
    let best = Infinity;
    if (!farOff()) for (const c of traffic()?.cars || []) {
      if (c.driven || !(c.edge || c.parked)) continue;
      const dx = c.x - ox, dz = c.z - oz;
      const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      if (along > 1 && along < 30 && side < 2.2) best = Math.min(best, along);
    }
    if (!farOff()) for (const q of extraCars?.(pos.x, pos.z) || []) { // (parked cars of the player's, trams)
      const dx = q.x - ox, dz = q.z - oz, along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      if (along > 1 && along < 30 && side < 2.2) best = Math.min(best, along);
    }
    for (const o of LIVE) { // the other police cars
      if (o === me) continue;
      const dx = o.pos.x - pos.x, dz = o.pos.z - pos.z;
      const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
      if (along > 1 && along < 30 && side < 2.4) best = Math.min(best, along);
    }
    return best;
  }
  // Solid against everything on wheels (police only: `solidCars`): after each move, overlap with a car of the traffic or
  // another police car is undone. The police car is pushed back and loses its speed; a car it runs into from behind or
  // side-on is shunted a little (a parked or stopped one), so a crash looks like a crash and nothing passes through.
  // (Farther than 90 m from the player nobody can tell: there a police car isn't held up by the queue at a red light, so help comes)
  const farOff = () => { if (!solidCars) return false; const p = player().position; return Math.hypot(p.x - pos.x, p.z - pos.z) > 90; };
  const others = [];
  function gatherCars() {
    others.length = 0;
    const T = traffic();
    for (const list of [T?.cars, T?.buses]) for (const c of list || []) {
      if (c.driven || !(c.edge || c.parked)) continue;
      if (Math.abs(c.x - pos.x) > 14 || Math.abs(c.z - pos.z) > 14) continue;
      others.push({ c, x: c.x, z: c.z, h: c.yaw !== undefined ? c.yaw + (c.yawOffset || 0) : Math.atan2(c.tx, c.tz), l: c.halfL || c.half || 2.2, w: c.halfWidth || 0.92, v: c.speed || 0 });
    }
    for (const o of LIVE) if (o !== me && o.active && Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) < 12) others.push({ c: null, x: o.pos.x, z: o.pos.z, h: o.heading, l: 2.3, w: 0.95, v: o.v });
    for (const q of extraCars?.(pos.x, pos.z) || []) others.push({ c: null, x: q.x, z: q.z, h: q.yaw, l: q.halfL, w: q.halfW, v: 0 });
  }
  // the least push { nx, nz, d } that takes this car (at x, z, heading) out of o, or null when they don't touch
  function overlap(x, z, o) {
    const fx = Math.sin(heading), fz = Math.cos(heading), gx = Math.sin(o.h), gz = Math.cos(o.h), dx = x - o.x, dz = z - o.z;
    let best = null;
    for (const [ax, az] of [[fx, fz], [fz, -fx], [gx, gz], [gz, -gx]]) {
      const ra = 2.3 * Math.abs(fx * ax + fz * az) + 0.95 * Math.abs(fz * ax - fx * az), rb = o.l * Math.abs(gx * ax + gz * az) + o.w * Math.abs(gz * ax - gx * az);
      const c = dx * ax + dz * az, d = ra + rb - Math.abs(c);
      if (d <= 0) return null;
      if (!best || d < best.d) best = { nx: c < 0 ? -ax : ax, nz: c < 0 ? -az : az, d };
    }
    return best;
  }
  let bumps = 0;
  function solidStep(dt) {
    if (!solidCars || farOff()) return;
    gatherCars();
    for (let pass = 0; pass < 2; pass++) for (const o of others) {
      const P = latPos(), k = overlap(P.x, P.z, o);
      if (!k) continue;
      const into = -(Math.sin(heading) * k.nx + Math.cos(heading) * k.nz); // (how squarely it drove into it)
      let mine = 1;
      if (o.c && o.c.parked && !o.c.burnt && into > 0.3 && v > 3) { // shunt a standing car along
        const s = Math.min(k.d, v * dt * 0.6), nx = o.c.x - k.nx * s, nz = o.c.z - k.nz * s;
        if (!blocked(nx, nz)) { o.c.x = o.x = nx; o.c.z = o.z = nz; mine = 1 - s / k.d; }
      }
      const px = pos.x + k.nx * (k.d * mine + 0.02), pz = pos.z + k.nz * (k.d * mine + 0.02);
      if (!blocked(px, pz)) { pos = { x: px, y: pos.y, z: pz }; }
      if (into > 0.3) { if (v > 6) bumps++; v = Math.min(v, Math.max(0, o.v * 0.9)); }
    }
  }
  /** A parked pursuer pulls out: it starts following from here (from `seed`, a route of points, when given) */
  function release(seed = null) { if (disabled) return; parked = false; seats(); leaving = 0; trail = seed ? seed.map((q) => ({ x: q.x, y: q.y ?? terrainHeight(q.x, q.z), z: q.z })) : []; v = 0; }
  /** Stop where it is and wait (its officers are out: js/police.js), solid */
  function park() { parked = true; seats(); leaving = 0; v = 0; }
  // shot tyres (bits: 0 front right, 1 front left, 2 rear right, 3 rear left) slow it down and in the end stop it: still a
  // chase, but one that can be won. A driver shot at the wheel spins it out for good.
  let flat = 0, flatT = 0, doom = false;
  function blowTyre(wheel) { if (flat & (1 << wheel)) return false; flat |= 1 << wheel; return true; }
  function driverShot() { if (doom || disabled) return; doom = true; if (v > 2) knock(Math.sin(heading) * v, Math.cos(heading) * v, (Math.random() < 0.5 ? -1 : 1) * 1.6); }
  let disabled = false; // shot to bits: it stops where it is for good (js/car-damage.js)
  function disable() { disabled = true; parked = true; seats(); leaving = 0; v = 0; }
  /** Pull away along its heading and be gone: the unit has finished here (js/police.js) */
  function driveOff(way = null) { if (disabled) return; parked = false; seats(); leaving = 0.001; lat = 0; trail = way ? way.map((q) => ({ x: q.x, y: q.y ?? terrainHeight(q.x, q.z), z: q.z })) : []; }
  const away = () => { const p = player().position; return Math.hypot(p.x - pos.x, p.z - pos.z) > 130; };
  let leaving = 0; // seconds spent driving off (0: not leaving)
  // ghost: the car is out of play (its driver is out and the model was handed on as a car of the player's, js/rival.js): hidden, not solid
  let ghost = false;
  function setGhost(g) { ghost = !!g; if (car) car.root.visible = !ghost && active; }
  // Skyline-style spin-out after the player's car hits it (js/vehicle-solids.js calls knock()): shoved, spinning, sliding to a
  // stop, then a short recovery before the chase resumes. spinT counts the seconds left (0: driving normally).
  const SPIN_TIME = 2.6;
  let spinT = 0, spinW = 0, slideX = 0, slideZ = 0;
  function knock(vx, vz, w) {
    if (!active || parked || leaving > 0) { v = Math.max(0, v); return; }
    const along = vx * Math.sin(heading) + vz * Math.cos(heading);
    spinT = SPIN_TIME; spinW = w; slideX = vx; slideZ = vz; v = Math.max(0, along);
    lat = 0;
  }
  function stepSpin(dt) {
    spinT -= dt;
    heading += spinW * dt;
    spinW *= Math.exp(-1.5 * dt);
    const damp = Math.exp(-(SPIN_TIME - spinT < 0.28 ? 1 : 3.2) * dt); // (thrown aside, then left behind)
    slideX *= damp; slideZ *= damp;
    v = Math.hypot(slideX, slideZ);
    const nx = pos.x + slideX * dt, nz = pos.z + slideZ * dt;
    if (!blocked(nx, nz)) { pos = { x: nx, y: pos.y, z: nz }; pos.y = terrainHeight(nx, nz); } else { slideX = slideZ = 0; }
    solidStep(dt);
    place(dt);
    if (spinT <= 0) { v = 0; slideX = slideZ = 0; }
  }
  // never out on to the water (js/swim.js): whatever it was doing, it pulls up at the edge
  function update(dt) {
    const a = { x: pos.x, y: pos.y, z: pos.z };
    drive(dt);
    const w = controllerManager.water;
    if (active && w && w.wet(pos.x, pos.z, pos.y) && !w.wet(a.x, a.z, a.y)) { pos = a; v = 0; slideX = slideZ = 0; place(0); }
  }
  function drive(dt) {
    if (!active) return;
    if (spinT > 0 && !parked && leaving === 0) { stepSpin(dt); return; }
    if (doom && !disabled) { disable(); return; }
    if (flat && !disabled) {
      flatT += dt;
      const cap = Math.max(0, flatT < 20 ? 10 : 10 - (flatT - 20) * 2);
      v = Math.min(v, cap);
      if (cap === 0) disable();
    }
    if (leaving > 0) {
      leaving += dt;
      v = Math.min(16, v + 4.5 * dt);
      if (solidCars) { const a = carAhead(0); if (a < Infinity) v = Math.min(v, Math.sqrt(2 * 8 * Math.max(0, a - 6))); }
      while (trail.length && Math.hypot(trail[0].x - pos.x, trail[0].z - pos.z) < Math.max(3, v * 0.45)) trail.shift();
      if (trail.length) { // along the road
        const h = Math.atan2(trail[0].x - pos.x, trail[0].z - pos.z), d = Math.atan2(Math.sin(h - heading), Math.cos(h - heading));
        v = Math.min(v, 14 - 9 * Math.min(1, Math.abs(d) / 1.2));
        heading += Math.max(-2 * dt, Math.min(2 * dt, d));
      }
      const lx = pos.x + Math.sin(heading) * v * dt, lz = pos.z + Math.cos(heading) * v * dt;
      if (!solidCars || !blocked(lx + Math.sin(heading) * 2.3, lz + Math.cos(heading) * 2.3)) pos = { x: lx, y: pos.y, z: lz }; else v = 0;
      solidStep(dt);
      pos.y = terrainHeight(pos.x, pos.z);
      place(dt);
      if (leaving > 7 && (!solidCars || leaving > 60 || away())) stop(); // (the police drive on until they are out of sight)
      return;
    }
    if (parked) return; // waiting at the kerb: still solid (box(), js/vehicle-solids.js)
    // drop a trail point wherever the player has got to
    const p = player().position;
    const last = trail.length ? trail[trail.length - 1] : pos;
    if (!searching && Math.hypot(p.x - last.x, p.z - last.z) >= CRUMB && (!crumbOk || crumbOk(p.x, p.z))) trail.push({ x: p.x, y: p.y, z: p.z });
    if (!car) return;
    if (searching) { // (searching cars share road waypoints: keep them from stacking up where their trails end)
      for (const o of LIVE) {
        if (o === me) continue;
        const dx = pos.x - o.pos.x, dz = pos.z - o.pos.z, d = Math.hypot(dx, dz);
        if (d < 10) { if (d < 0.05) pos.x += 0.2; else { const k = (10 - d) * 3 * dt; pos.x += (dx / d) * k; pos.z += (dz / d) * k; } }
      }
    }
    // never closer than MIN_SEP to another police car (units seeded on the same route, or a search hand-off, can end up abreast)
    for (const o of LIVE) {
      if (o === me || !o.active) continue;
      const dx = pos.x - o.pos.x, dz = pos.z - o.pos.z, d = Math.hypot(dx, dz);
      if (d >= MIN_SEP) continue;
      const k = ((MIN_SEP - d) * (d < 4.5 ? 1 : Math.min(1, dt * 8))) / 2; // (soft push, hard once nearly touching)
      const ux = d < 0.05 ? Math.cos(heading) : dx / d, uz = d < 0.05 ? -Math.sin(heading) : dz / d;
      if (!blocked(pos.x + ux * k, pos.z + uz * k)) { pos.x += ux * k; pos.z += uz * k; }
    }
    if (!searching && roleDrive(dt)) return;
    // how fast: its top speed, less for a bend ahead, less again if it's caught up or there's a car in front
    const bend = bendAhead(Math.max(20, v * 1.6));
    let want = vMax * (searching ? 0.7 : 1) * (1 - Math.min(0.72, bend / (Math.PI * 0.6)));
    if ((searching || solidCars) && !trail.length) want = 0; // (waiting for waypoints)
    const gap = searching ? 1e6 : trailLength();
    const mine = Math.abs(controllerManager.activeMode === 'car' ? player().speed || 0 : 0);
    // brake in time to stop STOP metres behind the player, and match their speed once in the gap
    want = Math.min(want, mine + Math.sqrt(2 * 8 * Math.max(0, gap - gapStop)));
    if (gap < GAP) want = Math.min(want, gap < (GAP + gapStop) / 2 ? Math.min(mine, 2) : mine);
    // and for a car in front: brake to stop 6 m behind it
    let ahead = carAhead();
    if (overtake) {
      const lane = carAhead(0), out = carAhead(3.4);
      stuckT = lane < 16 && v < 6 ? stuckT + dt : Math.max(0, stuckT - dt);
      let goOut = out > 24 && (stuckT > 0.7 || (lat > 0.3 && lane < 26));
      // only onto road: the out lane checked a little ahead before swinging out, and kept checked while out
      if (goOut && roadOk) {
        const rx = -Math.cos(heading) * 3.4, rz = Math.sin(heading) * 3.4, fx = Math.sin(heading), fz = Math.cos(heading);
        goOut = roadOk(pos.x + rx + fx * 8, pos.z + rz + fz * 8) && (lat > 0.3 || (roadOk(pos.x + rx + fx * 2, pos.z + rz + fz * 2) && roadOk(pos.x + rx + fx * 16, pos.z + rz + fz * 16)));
        if (!goOut && lat <= 0.3) stuckT = 0; // (try again in a moment)
      }
      lat += Math.max(-2.4 * dt, Math.min(2.4 * dt, (goOut ? 3.4 : 0) - lat));
      if (lat > 0.3 && !goOut && lane < 9) lat = Math.max(lat, 1.5); // (don't tuck back in on top of it)
      ahead = carAhead();
    }
    if (ahead < Infinity) want = Math.min(want, Math.sqrt(2 * 8 * Math.max(0, ahead - 6)));
    info = { lat: +lat.toFixed(1), want: +want.toFixed(1), ahead: ahead === Infinity ? null : +ahead.toFixed(1), gap: +gap.toFixed(1), bend: +bend.toFixed(2), trail: trail.length, dt: +dt.toFixed(3) };
    v += Math.max(-11 * dt, Math.min(5.5 * dt, want - v));
    v = Math.max(0, v);
    // drive along the trail
    let move = Math.min(v * dt, Math.max(0, gap - gapStop), Math.max(0, ahead - 5));
    while (move > 0 && trail.length) {
      const b = trail[0], d = Math.hypot(b.x - pos.x, b.z - pos.z);
      if (d <= move) { pos = { x: b.x, y: b.y, z: b.z }; trail.shift(); move -= d; continue; }
      pos = { x: pos.x + ((b.x - pos.x) / d) * move, y: pos.y + (b.y - pos.y) * (move / d), z: pos.z + ((b.z - pos.z) / d) * move };
      move = 0;
    }
    // face where it's going (smoothly)
    const t = trail[0];
    if (t && Math.hypot(t.x - pos.x, t.z - pos.z) > 0.5) {
      const h = Math.atan2(t.x - pos.x, t.z - pos.z);
      heading += Math.atan2(Math.sin(h - heading), Math.cos(h - heading)) * Math.min(1, dt * 6);
    }
    solidStep(dt);
    place(dt);
  }
  // Free steering for the side and front roles (and the tail's rhythm). Returns true when it drove this frame.
  function roleDrive(dt) {
    const R = roleState, e = player();
    R.phaseT -= dt;
    const inCar = controllerManager.activeMode === 'car';
    const mine = inCar ? Math.abs(e.speed || 0) : 0;
    if (R.role === 'tail') {
      // between bumper taps it sits back; a tap closes right up (the player's car and this one are solid: js/vehicle-solids.js)
      if (R.phaseT <= 0) { R.phase = R.phase === 1 ? 0 : (Math.random() < 0.35 + 0.65 * R.intensity ? 1 : 0); R.phaseT = R.phase ? 1.4 + Math.random() : (3 + Math.random() * 2.5) * (1.8 - 0.8 * R.intensity); }
      gapStop = R.phase === 1 ? 4.4 + extraGap * 0.5 : Math.max(STOP, 11 - 4 * R.intensity) + extraGap;
      // back from steering freely (a side or front role)
      if (R.free) { R.free = false; rejoin(); }
      return false;
    }
    if (!inCar || mine < 3) { R.free = false; return false; }
    const h = e.heading || 0, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h), P = e.position;
    // where it wants to be, in the player's frame: along (ahead) and lat (right)
    let along, lat;
    if (R.role === 'side') {
      if (R.phaseT <= 0) { R.phase = R.phase === 1 ? 2 : R.phase === 2 ? 0 : 1; R.phaseT = R.phase === 1 ? 0.8 + Math.random() * 0.6 : 1.3 + Math.random() * 1.2; }
      along = 0.4; lat = R.side * (R.phase === 1 ? 2.1 - 0.6 * R.intensity : R.phase === 2 ? 3.5 : 3.1);
    } else { // front
      if (R.phaseT <= 0) { R.brake = !R.brake; R.phaseT = R.brake ? 0.9 + Math.random() * 0.6 : 2.5 + Math.random() * 2; }
      along = 11; lat = 0;
    }
    let tx = P.x + fx * along + rx * lat, tz = P.z + fz * along + rz * lat;
    // keep clear of the other police cars: their spot pushes this one's target away
    for (const o of LIVE) {
      if (o === me) continue;
      const ox = pos.x - o.pos.x, oz = pos.z - o.pos.z, d = Math.hypot(ox, oz);
      if (d > 0.01 && d < 8) { tx += (ox / d) * (8 - d) * 0.9; tz += (oz / d) * (8 - d) * 0.9; }
    }
    const dx = tx - pos.x, dz = tz - pos.z, D = Math.hypot(dx, dz);
    if (D > 70 || R.blockT > 0) { // too far to steer freely, or a building was in the way: back on the route
      R.blockT = Math.max(0, R.blockT - dt);
      if (R.free) { R.free = false; const seed = routeFrom?.(pos.x, pos.z); trail = seed ? seed.map((q) => ({ ...q })) : []; }
      return false;
    }
    if (!R.free) { R.free = true; trail = []; if (lat0()) { pos = { ...latPos() }; clearLat(); } }
    // steer at the target; speed from how far off it is, held down for a brake check
    const hd = Math.atan2(dx, dz);
    heading += Math.atan2(Math.sin(hd - heading), Math.cos(hd - heading)) * Math.min(1, dt * 4);
    let want = Math.max(0, mine + Math.max(-6, Math.min(10, (along > 5 ? (D - 1) : (dx * fx + dz * fz) + 1.5) * 1.2)));
    if (R.role === 'front' && R.brake && (pos.x - P.x) * fx + (pos.z - P.z) * fz > 5) want = Math.max(5, mine - 9);
    want = Math.min(want, vMax + 8);
    const ahead = carAhead();
    if (ahead < Infinity) want = Math.min(want, Math.sqrt(2 * 8 * Math.max(0, ahead - 5)));
    v += Math.max(-11 * dt, Math.min(6 * dt, want - v));
    v = Math.max(0, v);
    const nx = pos.x + Math.sin(heading) * v * dt, nz = pos.z + Math.cos(heading) * v * dt;
    if (blocked(nx + Math.sin(heading) * 2.3, nz + Math.cos(heading) * 2.3)) { v = 0; R.blockT = 2.5; place(dt); return true; }
    pos = { x: nx, y: pos.y, z: nz };
    solidStep(dt);
    pos.y = terrainHeight(pos.x, pos.z);
    info = { role: R.role, free: true, want: +want.toFixed(1), d: +D.toFixed(1) };
    place(dt);
    return true;
  }
  // The pursuer is solid: js/vehicle-solids.js collides the player's car or bike with box() (an oriented box with the
  // pursuer's mass and speed) and hands back its speed after a hit through bump()
  const solidKey = { kind: 'police' };
  function place(dt) {
    if (!car) return;
    const P = latPos(), fx = Math.sin(heading) * 2, fz = Math.cos(heading) * 2, hF = terrainHeight(P.x + fx, P.z + fz), hB = terrainHeight(P.x - fx, P.z - fz);
    car.root.position.set(P.x, Math.max((hF + hB) / 2, pos.y || 0), P.z);
    car.root.rotation.set(-Math.atan2(hF - hB, 4), heading, 0); // (nose up on a rise)
    if (flat) { // (down on the burst corner)
      car.root.position.y -= 0.045; car.root.rotation.x += (((flat & 3) ? 1 : 0) - ((flat & 12) ? 1 : 0)) * 0.025;
      car.root.rotation.z -= (((flat & 10) ? 1 : 0) - ((flat & 5) ? 1 : 0)) * 0.055;
    }
    for (const w of car.wheels) w.rotation.x += (v * dt) / 0.33;
  }

  /** Searching on or off. Off: back on the route the player drove (from where it is, else straight at him) */
  function setSearching(on) {
    on = !!on;
    if (on === searching) return;
    searching = on;
    if (roleState.free) { roleState.free = false; }
    if (!on) { const seed = routeFrom?.(pos.x, pos.z); trail = seed ? seed.map((q) => ({ ...q })) : []; }
  }
  /** Keep the trail only up to the point nearest (cx, cz): it drives to where the player was last seen and no further */
  function cutTrailAt(cx, cz) {
    let bi = -1, bd = Infinity;
    for (let i = 0; i < trail.length; i++) { const d = Math.hypot(trail[i].x - cx, trail[i].z - cz); if (d < bd) { bd = d; bi = i; } }
    if (bi >= 0) trail.length = bi + 1;
  }
  function extendTrail(points) { for (const q of points) trail.push({ x: q.x, y: q.y ?? terrainHeight(q.x, q.z), z: q.z }); }

  return {
    start,
    stop,
    setSearching,
    cutTrailAt,
    extendTrail,
    get searching() { return searching; },
    get trailCount() { return trail.length; },
    /** Where its trail ends now (the last point), or null */
    get trailEnd() { return trail.length ? trail[trail.length - 1] : null; },
    release,
    setRole,
    get role() { return roleState.role + (roleState.role === 'side' ? (roleState.side < 0 ? 'L' : 'R') : ''); },
    get roleFree() { return roleState.free; },
    park,
    disable,
    blowTyre,
    driverShot,
    get flat() { return flat; },
    knock,
    setGhost,
    get spinning() { return spinT > 0; },
    driveOff,
    get leaving() { return leaving > 0; },
    /** The car's model group (null until it has loaded) */
    get root() { return car ? car.root : null; },
    /** Who is seen sitting in it (null when its model has nobody) */
    get people() { return car?.people || null; },
    get parked() { return parked; },
    update,
    get active() { return active; },
    get position() { return latPos(); },
    get speed() { return v; },
    get info() { return info; },
    get bumps() { return bumps; },
    get heading() { return heading; },
    /** Straight-line distance to the player */
    distance() { const p = player().position, q = latPos(); return Math.hypot(p.x - q.x, p.z - q.z); },
    /** Its footprint, for the player on foot to bump into */
    box() {
      const q = latPos();
      return active && car && !ghost ? { key: solidKey, kind: 'police', x: q.x, y: car.root.position.y, z: q.z, yaw: heading, halfL: 2.3, halfW: 0.95, speed: v, mass: 1800,
        bump: (s) => { v = Math.max(0, Math.min(v, s)); }, knock } : null;
    }
  };
}
