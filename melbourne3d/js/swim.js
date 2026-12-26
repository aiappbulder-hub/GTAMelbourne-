// js/swim.js: the player in the water. Walk (or jump) off a bank, a wharf or a bridge into the Yarra, the harbour, a park lake or the
// bay and they fall in and swim: treading water when still, freestyle when moving, Shift to go faster, no guns. The beach's sand
// slopes down into the bay, so there you wade in and out. At a wall or a pier swimming into it (or Jump) climbs out; a ladder
// stands at the nearest place with room at the top. A car driven in floats, goes down nose first and its driver swims out; the
// car is found again on dry land where it left it.
//   controllers.js calls person(dt) / car(dt) / sinking(dt) / bike(); js/people.js calls controllerManager.waterPose to pose the body.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROADS } from './city-config.js';
import { groundHooks, terrainHeight } from './terrain.js';
import { waterAt, beachAt, edgeNear, roadOver, WL } from './waterways.js';
import { buildingContact, collisionBody } from './controllers.js';
import { startMove } from './parkour.js';
import { rigOf, turnAbout, aim, at, releaseBikeRider } from './bicycle-rider.js';
import { createWaterFx } from './water-fx.js';

export const SWIM = { speed: 2.5, sprint: 4.2, accel: 3.5, turn: 3.2, wade: 1.25, tread: 1.42 }; // m/s ...; depth to stand in; feet below the surface
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createSwim({ scene, controllerManager: cm, cameraSystem, getGameplay, getMissions, night, getAudio }) {
  const person = cm.entities.person, car = cm.entities.car;
  const fx = createWaterFx({ scene, camera: cameraSystem.camera, night });
  let on = false, level = WL, falling = 0, t = 0, stroke = 0, prone = 0, yaw = 0, roll = 0, pushT = 0, rippleT = 0, handled = false, rollQ = 0;
  let sunk = null, dry = [], dryT = 0, wreck = null, told = 0;
  const cinematic = () => { const c = document.body.classList; return c.contains('cinematic') || c.contains('in-room') || c.contains('cutscene'); };
  const say = (s, n = 3) => getMissions()?.sub?.(s, n);

  // --- what is underfoot -------------------------------------------------------------------------------------------------
  // the bay's sand (js/city-grid.js draws it) is ground: down the slope and under the water
  (cm.extraGround ||= []).push((x, z) => beachAt(x, z));
  /** A deck, pier, pontoon, tunnel or beach at (x, z) for something at height y, or null */
  const deckAt = (x, z, y) => { for (const f of cm.extraGround) { const h = f(x, z, 'person', y); if (h !== null && h !== undefined) return h; } return null; };
  /** The water something at (x, y, z) is in or over, with nothing to stand on: its level, or null */
  function open(x, y, z) {
    const w = waterAt(x, z);
    if (w === null) return null;
    const d = deckAt(x, z, y);
    if (d !== null && d > w - SWIM.wade && !(y < w + 0.6 && d > w + 0.9)) return null; // (a deck overhead is no floor)
    if (d !== null && y < w - 3) return null; // (in a tunnel under the river)
    if (y > w + 2.5 && y < 3 && d === null && roadOver(ROADS, x, z)) return null;
    return w;
  }
  /** The sand under a car (it follows the beach down instead of riding out over the bay at road level), or null */
  const sand = (x, z, y) => (y < 0.5 ? beachAt(x, z) : null);
  /** Under something that is already below road level, past the end of the sand: no floor at all (not the flat land's 0) */
  const bed = (x, z, y) => { if (!(y < -2)) return null; const w = waterAt(x, z); return w === null ? null : w - 3; };
  /** Is (x, z) water for something on the ground at height y (nobody walks or drives there: js/combat.js, js/pursuit.js)? */
  function wet(x, z, y = 0) {
    if (open(x, y, z) !== null) return true;
    const b = y < WL + 1.5 ? beachAt(x, z) : null;
    return b !== null && b < WL - 0.05;
  }
  /** The nearest dry spot to (x, z), a step back from the edge: { x, z } or null */
  function bank(x, z) {
    for (let r = 1; r < 320; r += r < 40 ? 1 : 4) for (let i = 0; i < 24; i++) {
      const a = i * 0.2618, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r, y = cm.getGroundHeight(X, Z, 'person');
      if (!wet(X, Z, y) && !wet(X + Math.cos(a) * 0.8, Z + Math.sin(a) * 0.8, y)) return { x: X + Math.cos(a) * 0.8, z: Z + Math.sin(a) * 0.8 };
    }
    return null;
  }
  // the cameras stay above the water, not above the land's level, down on the river
  const under = groundHooks.under;
  groundHooks.under = (x, z, y) => {
    const v = under ? under(x, z, y) : null;
    if (v !== null || !(y < -0.3)) return v;
    const w = waterAt(x, z);
    return w === null ? null : Math.max(w, beachAt(x, z) ?? w);
  };

  // --- sound ---------------------------------------------------------------------------------------------------------------
  let noise = null;
  function plop(power = 1, f0 = 900) {
    const a = getAudio?.(), c = a?.context;
    if (!c || c.state !== 'running' || !a.master) return;
    if (!noise) { noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), T = c.currentTime, L = 0.25 + 0.3 * power;
    s.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(f0 * 2, T); f.frequency.exponentialRampToValueAtTime(f0 * 0.35, T + L);
    g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(Math.min(0.5, 0.16 * power), T + 0.015); g.gain.exponentialRampToValueAtTime(0.001, T + L);
    s.connect(f); f.connect(g); g.connect(a.master); s.start(T, Math.random() * 0.4); s.stop(T + L + 0.05);
  }

  // --- the way out ------------------------------------------------------------------------------------------------------------
  const contact = { nx: 0, nz: 0, depth: 0 };
  function roomAt(x, z) { // standing room up on the land: its height, or null
    if (waterAt(x, z) !== null) return null;
    const y = cm.getGroundHeight(x, z, 'person', 1.2);
    if (y < WL + 0.5 || y > 6) return null;
    const body = collisionBody('person', 0.42, 0);
    for (const c of cm.nearColliders(x, z, 1.5)) if (buildingContact(c, x, y, z, body, contact)) return null;
    return y;
  }
  /** Out of the water over the bank at edge e */
  function landing(e) {
    for (const k of [0.9, 1.6, 2.6]) { const x = e.x + e.nx * k, z = e.z + e.nz * k, y = roomAt(x, z); if (y !== null) return { x, y, z, dx: e.nx, dz: e.nz, ex: e.x, ez: e.z }; }
    return null;
  }
  /** Up on to a pier or a pontoon ahead */
  function deckAhead(p, hx, hz) {
    const here = deckAt(p.x, p.z, 1);
    if (here !== null && here > level + 0.9) return null; // (under it)
    for (const k of [0.6, 1.1, 1.6]) {
      const x = p.x + hx * k, z = p.z + hz * k, y = deckAt(x, z, 1.2);
      if (y === null || y < level + 0.1 || y > level + 6.4) continue;
      const X = x + hx * 0.7, Z = z + hz * 0.7, Y = deckAt(X, Z, 1.2);
      if (Y === null) continue;
      for (const c of cm.nearColliders(x, z, 3)) if (c.bridge || c.railBridge || c.freeway) return null;
      return { x: X, y: Y, z: Z, dx: hx, dz: hz, ex: p.x + hx * 0.3, ez: p.z + hz * 0.3 };
    }
    return null;
  }
  function climb(o) {
    const p = person, h = o.y - p.position.y;
    on = false; pushT = 0;
    p.position.x = o.ex - o.dx * 0.42; p.position.z = o.ez - o.dz * 0.42;
    startMove(p, { kind: 'climb', over: false, dur: clamp(0.55 + h * 0.24, 0.8, 2.1), x0: p.position.x, y0: p.position.y, z0: p.position.z, x1: o.x, y1: o.y, z1: o.z, top: o.y, dx: o.dx, dz: o.dz });
    p.move.water = true;
    p.speed = 0; plop(0.7, 1300);
    for (let i = 0; i < 10; i++) fx.drop(p.position.x, level + 0.5 + Math.random(), p.position.z, Math.random() - 0.5, 0.6, Math.random() - 0.5, 0.12, 0.7, level);
  }
  // the ladder: one mesh, stood at the nearest place out (on a 10 m lattice along the bank, so it stays put as you swim past)
  let ladder = null, exit = null, exitT = 0;
  function makeLadder() {
    const parts = [], box = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    for (const s of [-1, 1]) { box(0.06, 6.2, 0.06, s * 0.26, -2.1, 0); box(0.06, 0.06, 0.5, s * 0.26, 1, 0.24); box(0.06, 1, 0.06, s * 0.26, 0.5, 0.48); }
    for (let y = -4.9; y < 0.2; y += 0.32) box(0.5, 0.045, 0.045, 0, y, 0);
    ladder = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardNodeMaterial({ color: 0xe2b21c, roughness: 0.55, metalness: 0.3 }));
    ladder.name = 'WaterLadder'; ladder.visible = false; ladder.matrixAutoUpdate = true;
    scene.add(ladder);
  }
  function findExit(p) {
    let best = null, bd = 60;
    const seen = new Set();
    for (let r = 0; r <= 48; r += 12) for (let i = 0; i < (r ? 10 : 1); i++) {
      const a = i * 0.6283 + r, e = edgeNear(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 26);
      if (!e || beachAt(e.x - e.nx, e.z - e.nz) !== null) continue;
      const L = Math.hypot(e.e[2] - e.e[0], e.e[3] - e.e[1]) || 1, along = Math.hypot(e.x - e.e[0], e.z - e.e[1]);
      const s = L < 10 ? L / 2 : clamp(Math.round(along / 10) * 10, 1, L - 1), k = s / L, X = e.e[0] + (e.e[2] - e.e[0]) * k, Z = e.e[1] + (e.e[3] - e.e[1]) * k;
      const key = `${X.toFixed(0)},${Z.toFixed(0)}`;
      if (seen.has(key)) continue; seen.add(key);
      const d = Math.hypot(X - p.x, Z - p.z);
      if (d >= bd) continue;
      const o = landing({ ...e, x: X, z: Z });
      if (o && Math.hypot(o.x - X, o.z - Z) < 1.2) { bd = d; best = o; best.key = key; }
    }
    return best;
  }
  function stepLadder(dt) {
    const p = person.position;
    exitT -= dt;
    if (on && exitT <= 0) {
      exitT = 0.6;
      const e = findExit(p);
      if (e && (!exit || e.key !== exit.key) && (!exit || Math.hypot(e.x - p.x, e.z - p.z) < Math.hypot(exit.x - p.x, exit.z - p.z) - 4)) {
        exit = e;
        if (!ladder) makeLadder();
        ladder.position.set(e.ex - e.dx * 0.12, terrainHeight(e.x, e.z), e.ez - e.dz * 0.12);
        ladder.rotation.y = Math.atan2(e.dx, e.dz);
        ladder.updateMatrixWorld(true);
      }
    }
    if (ladder) ladder.visible = !!exit && Math.hypot(exit.x - p.x, exit.z - p.z) < 90;
    if (exit && !ladder?.visible) exit = null;
  }

  // --- on foot -----------------------------------------------------------------------------------------------------------------
  function enter(w, impact) {
    const p = person;
    on = true; level = w; falling = 0; prone = 0; pushT = 0; yaw = p.heading; exitT = 0;
    p.airborne = false; p.perched = false; p.ghost = false; p.stumble = 0; p.verticalVel = 0; p.floorY = undefined;
    fx.splash(p.position.x, w, p.position.z, clamp(0.5 + impact * 0.12, 0.6, 1.8));
    plop(clamp(0.6 + impact * 0.15, 0.7, 2.4));
    if (told < 2) { told++; say(document.body.classList.contains('touch-enabled') ? 'Swim to the bank and push into it (or tap Jump) to climb out.' : 'Swim: WASD, Shift for faster. Swim into the bank or press Space to climb out.', 5); }
  }
  /** Player on foot: true when the water has them this frame */
  function step(dt) {
    const p = person, P = p.position;
    if (!on) {
      if (cinematic()) { falling = 0; return false; }
      const w = open(P.x, P.y, P.z);
      if (w === null) {
        falling = 0;
        const lv = P.y < -0.9 ? waterAt(P.x, P.z) : null, e = lv !== null ? edgeNear(P.x, P.z, 1.1) : null; // (on a pontoon below the quay: up its ladder)
        if (e && beachAt(P.x, P.z) === null) {
          const K = cm.keys, cy = cm.cameraYaw ?? p.heading, f = (K.forward || 0) - (K.backward || 0), s = (K.right || 0) - (K.left || 0);
          const mx = Math.sin(cy) * f - Math.cos(cy) * s, mz = Math.cos(cy) * f + Math.sin(cy) * s, o = mx * e.nx + mz * e.nz > 0.3 ? landing(e) : null;
          if (e.d < 0.5) { P.x = e.x - e.nx * 0.5; P.z = e.z - e.nz * 0.5; }
          if (o && e.d < 0.8) { level = lv; climb(o); return true; }
        }
        const b = P.y < -2 ? beachAt(P.x, P.z) : null; // wading: slower the deeper it is
        if (b !== null && b < WL) {
          const depth = WL - b;
          p.speed = Math.min(p.speed, Math.max(1.5, 5 - 3.2 * depth));
          rippleT -= dt * (0.4 + Math.abs(p.speed));
          if (rippleT <= 0) { rippleT = 1; fx.ripple(P.x, WL, P.z, 1.4, 1.1, 0.4); }
        }
        return false;
      }
      if (P.y > w - SWIM.tread + 0.3) { // off the edge: down they go
        if (!falling) { falling = 1; p.verticalVel = Math.min(p.verticalVel || 0, 4); p.perched = false; p.ghost = false; p._fallX = Math.sin(p.heading) * p.speed; p._fallZ = Math.cos(p.heading) * p.speed; }
        p.airborne = true;
        p.verticalVel -= 14.5 * dt;
        P.y += p.verticalVel * dt;
        P.x += p._fallX * dt; P.z += p._fallZ * dt;
        const e = edgeNear(P.x, P.z, 0.5); // (clear of the wall on the way down)
        if (e && P.y < -0.4) { P.x = e.x - e.nx * 0.5; P.z = e.z - e.nz * 0.5; }
        if (P.y > w - SWIM.tread + 0.3) return true;
      }
      enter(w, Math.max(0, -(p.verticalVel || 0)));
      return true;
    }
    if (cinematic()) { on = false; return false; } // (a scene has put them somewhere)
    // out: somewhere dry by other means (a teleport, a mission), or the sand is under their feet
    const w = open(P.x, P.y, P.z);
    if (w === null) {
      const g = cm.getGroundHeight(P.x, P.z, 'person', P.y);
      on = false; p.verticalVel = 0; p.airborne = false;
      if (P.y < g || P.y - g < 1.5) P.y = g;
      return false;
    }
    level = w;
    const K = cm.keys, f = (K.forward || 0) - (K.backward || 0), s = (K.right || 0) - (K.left || 0), mag = Math.min(1, Math.hypot(f, s)), cy = cm.cameraYaw ?? p.heading;
    let mx = 0, mz = 0;
    if (mag > 0.05) {
      mx = Math.sin(cy) * f - Math.cos(cy) * s; mz = Math.cos(cy) * f + Math.sin(cy) * s;
      const n = Math.hypot(mx, mz) || 1; mx /= n; mz /= n;
      const d = wrap(Math.atan2(mx, mz) - p.heading);
      p.heading += Math.sign(d) * Math.min(Math.abs(d), SWIM.turn * dt);
    }
    const want = mag > 0.05 ? (K.sprint ? SWIM.sprint : SWIM.speed) * Math.max(0.4, mag) : 0;
    p.speed += clamp(want - p.speed, -2.2 * dt, SWIM.accel * dt);
    if (p.speed < 0.02) p.speed = 0;
    const ox = P.x, oz = P.z;
    P.x += Math.sin(p.heading) * p.speed * dt; P.z += Math.cos(p.heading) * p.speed * dt;
    cm.resolveHorizontalCollision(P, 0.42);
    // the bank
    const beach = beachAt(P.x, P.z) !== null, e = beach ? null : edgeNear(P.x, P.z, 1.6);
    let wall = null;
    if (e && waterAt(e.x - e.nx * 0.6, e.z - e.nz * 0.6) !== null) {
      if (waterAt(P.x, P.z) === null || e.d < 0.5) { P.x = e.x - e.nx * 0.5; P.z = e.z - e.nz * 0.5; }
      wall = e;
    } else if (!beach && waterAt(P.x, P.z) === null) { P.x = ox; P.z = oz; }
    t += dt;
    P.y = level - SWIM.tread + Math.sin(t * 1.7) * 0.04;
    p.airborne = false; p.verticalVel = 0;
    // climbing out
    const jump = !!K.jump && !p._jumpHeld; p._jumpHeld = !!K.jump;
    const hx = Math.sin(p.heading), hz = Math.cos(p.heading), into = wall && mag > 0.05 && mx * wall.nx + mz * wall.nz > 0.3;
    let out = null, pushing = false;
    if (wall && (into || jump)) { pushing = into; if (jump || pushT > 0.3) out = landing(wall); }
    if (!out && (mag > 0.05 || jump)) { const d = deckAhead(P, hx, hz); if (d) { pushing = true; if (jump || pushT > 0.3) out = d; } }
    pushT = pushing ? pushT + dt : Math.max(0, pushT - dt * 2);
    if (out) { climb(out); return true; }
    if (pushT > 0.5 && pushT - dt <= 0.5 && exit) say('Too tight to climb out here. Make for the yellow ladder.', 3);
    if (pushT > 3 && exit) { climb(exit); return true; } // (never stuck)
    // strokes, ripples
    prone += (clamp((p.speed - 0.5) / 1.3, 0, 1) - prone) * (1 - Math.exp(-dt * 4));
    const rate = 0.35 + 0.26 * p.speed, was = stroke;
    stroke += dt * rate * Math.PI * 2 * (p.speed > 0.4 ? 1 : 0.5);
    if (p.speed > 1 && Math.floor(stroke / Math.PI) !== Math.floor(was / Math.PI)) { // a hand goes in
      const side = Math.floor(stroke / Math.PI) % 2 ? 1 : -1, x = P.x + hx * 0.9 + hz * 0.25 * side, z = P.z + hz * 0.9 - hx * 0.25 * side;
      for (let i = 0; i < 5; i++) fx.drop(x, level, z, hx + (Math.random() - 0.5) * 1.5, 0.9 + Math.random() * 0.9, hz + (Math.random() - 0.5) * 1.5, 0.13 + Math.random() * 0.12, 0.5, level);
      plop(0.32, 1500);
    }
    if (p.speed > 1.5 && Math.random() < dt * 16) fx.drop(P.x - hx * 1.0, level, P.z - hz * 1.0, (Math.random() - 0.5) * 0.8, 1 + Math.random(), (Math.random() - 0.5) * 0.8, 0.2, 0.45, level, 0.7);
    rippleT -= dt * (0.8 + p.speed);
    if (rippleT <= 0) { rippleT = 1; fx.ripple(P.x, level, P.z, 1.5 + p.speed * 0.4, 1.6, 0.45); }
    return true;
  }

  // --- the body ------------------------------------------------------------------------------------------------------------------
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3(), H = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  let other = null; // js/jetski.js: its rider's pose, tried first
  let posed = false;
  function pose(a, dt, api) {
    if (other?.(a, dt, api)) { posed = true; handled = true; return true; }
    if (!on || cm.activeMode !== 'person') {
      if (posed) { releaseBikeRider(a); posed = false; a.vh = undefined; }
      handled = false;
      return false;
    }
    api.play(a, 'idle', 1, posed ? 0.3 : 0);
    api.tickActor(a, posed ? dt : 1);
    posed = handled = true;
    const p = person, rig = rigOf(a);
    a.heading = a.vh = p.heading; a.wasAir = false; a.airK = 0;
    for (const [b, r] of rig.base) b.quaternion.copy(r);
    if (!rig.hips || !rig.L.arm || !rig.L.leg) { a.group.position.copy(p.position); return true; }
    const k = prone * prone * (3 - 2 * prone), sn = Math.sin(stroke);
    const lean = 0.16 + 1.28 * k;
    rollQ += (sn * 0.42 * k - rollQ) * Math.min(1, dt * 10);
    a.group.visible = true;
    a.group.quaternion.setFromAxisAngle(UP, p.heading).multiply(q2.setFromAxisAngle(H.set(1, 0, 0), lean)).multiply(q.setFromAxisAngle(H.set(0, 1, 0), rollQ));
    a.group.position.set(0, 0, 0);
    a.group.updateMatrixWorld(true);
    // forward along the water, up, and across (their left)
    Z.set(Math.sin(p.heading), 0, Math.cos(p.heading)); X.set(Z.z, 0, -Z.x); Y.copy(UP);
    const bob = Math.sin(t * 1.7) * 0.035;
    const hy = level - 0.6 + 0.5 * k + bob * (1 - 0.6 * k);
    D.set(p.position.x - Z.x * 0.35 * k, hy, p.position.z - Z.z * 0.35 * k).sub(at(rig.hips));
    a.group.position.copy(D); a.group.updateMatrixWorld(true);
    // the head: up and forward, a breath to the side every few strokes
    const breath = k * Math.max(0, Math.sin(stroke / 2 - 0.5)) ** 3;
    if (k > 0.02) { turnAbout(rig.neck, X, -0.42 * k); turnAbout(rig.head, X, -0.42 * k); H.set(0, 1, 0).applyQuaternion(a.group.quaternion); turnAbout(rig.head, H, 0.9 * breath); }
    for (const [L, s] of [[rig.L, 1], [rig.R, -1]]) {
      const ph = stroke + (s > 0 ? 0 : Math.PI);
      // freestyle: the arm goes round, down and back under the body, elbow high over the top
      const c = Math.cos(ph), up = Math.sin(ph);
      const F = new THREE.Vector3().addScaledVector(Z, c).addScaledVector(Y, up * (up > 0 ? 0.75 : 1)).addScaledVector(X, s * (0.3 + 0.35 * Math.max(0, up)));
      const G = new THREE.Vector3().addScaledVector(Z, c + (up > 0 ? 0.75 : -0.25)).addScaledVector(Y, up > 0 ? up * 0.15 - 0.25 : up).addScaledVector(X, s * (up > 0 ? 0.25 : -0.2));
      // treading: the arms out in front, sculling side to side
      const sc = Math.sin(t * 3.1), T1 = new THREE.Vector3().addScaledVector(X, s * (0.75 + 0.2 * sc)).addScaledVector(Y, -0.42).addScaledVector(Z, 0.55), T2 = new THREE.Vector3().addScaledVector(X, s * (0.35 + 0.65 * sc)).addScaledVector(Y, 0.12).addScaledVector(Z, 0.9);
      aim(L.arm, L.fore, T1.normalize().lerp(F.normalize(), k));
      aim(L.fore, L.hand, T2.normalize().lerp(G.normalize(), k));
      // legs: a flutter kick; an easy eggbeater when still
      const kick = Math.sin(stroke * 3 + (s > 0 ? 0 : Math.PI)), egg = Math.sin(t * 3.4 + (s > 0 ? 0 : Math.PI));
      const A = new THREE.Vector3().addScaledVector(Y, -1).addScaledVector(Z, 0.45 + 0.25 * egg).addScaledVector(X, s * 0.35).normalize(), B = new THREE.Vector3().addScaledVector(Y, -1).addScaledVector(Z, -0.5 + 0.45 * egg).normalize();
      aim(L.leg, L.shin, A.lerp(new THREE.Vector3().addScaledVector(Z, -1).addScaledVector(Y, -0.06 + 0.2 * kick).addScaledVector(X, s * 0.05).normalize(), k));
      aim(L.shin, L.foot, B.lerp(new THREE.Vector3().addScaledVector(Z, -1).addScaledVector(Y, 0.1 + 0.2 * Math.sin(stroke * 3 - 0.9 + (s > 0 ? 0 : Math.PI))).normalize(), k));
      if (L.toe && k > 0.3) aim(L.foot, L.toe, H.copy(Z).multiplyScalar(-1).addScaledVector(Y, -0.25));
    }
    a.group.updateMatrixWorld(true);
    api.faceLife(a, dt, false);
    return true;
  }
  cm.waterPose = pose;
  setTimeout(() => roadOver(ROADS, 0, 0), 6000); // (its list, before it's needed)

  // --- cars ------------------------------------------------------------------------------------------------------------------------
  function carStep(dt) {
    const c = car.position;
    let w = cinematic() ? null : open(c.x, c.y, c.z);
    if (w === null && !cinematic() && c.y < WL + 0.3) { const b = beachAt(c.x, c.z); if (b !== null && b < WL - 0.15) w = WL; } // (off the sand, out of its depth)
    if (w === null) {
      if ((dryT -= dt) <= 0 && waterAt(c.x, c.z) === null) { dryT = 0.5; dry.push([c.x, c.z, car.heading]); if (dry.length > 9) dry.shift(); }
      return;
    }
    if (!dry.length) return; // (it has never been on land: put there by something else)
    sunk = { t: 0, vy: 0, wet: 0, w, vx: Math.sin(car.heading) * car.speed + (car.vx || 0), vz: Math.cos(car.heading) * car.speed + (car.vz || 0), pitch: 0 };
  }
  /** The car in the water: true while it drives itself down */
  function sinking(dt) {
    if (!sunk) return false;
    if (cm.activeMode !== 'car') { sunk = null; return false; }
    const s = sunk, c = car.position;
    s.t += dt;
    if (!s.wet) {
      s.vy -= 12 * dt;
      if (c.y + s.vy * dt < s.w - 0.45) {
        s.wet = s.t; fx.splash(c.x, s.w, c.z, 3); fx.splash(c.x + Math.sin(car.heading) * 1.8, s.w, c.z + Math.cos(car.heading) * 1.8, 2.4); plop(3, 600);
        s.vy *= 0.25;
      }
    } else {
      const u = s.t - s.wet, float = -0.45 - Math.max(0, u - 0.9) * 0.62; // floats a moment, then goes down
      s.vy += ((s.w + float - c.y) * 22 - s.vy * 5) * dt;
      s.vx *= Math.exp(-dt * 1.7); s.vz *= Math.exp(-dt * 1.7);
      if (Math.random() < dt * 9) { fx.ripple(c.x + (Math.random() - 0.5) * 2, s.w, c.z + (Math.random() - 0.5) * 2, 3, 1.5, 0.6); fx.drop(c.x + (Math.random() - 0.5) * 2, s.w, c.z + (Math.random() - 0.5) * 2, 0, 1.6, 0, 0.3, 0.4, s.w); }
      if (u > 2.6) { bail(); return true; }
    }
    const x = c.x + s.vx * dt, z = c.z + s.vz * dt, e = edgeNear(x, z, 2.2);
    if ((waterAt(x, z) === null || (e && e.d < 1.6 && s.vx * e.nx + s.vz * e.nz > 0 && c.y < -1))) { s.vx *= -0.25; s.vz *= -0.25; } else { c.x = x; c.z = z; }
    c.y += s.vy * dt;
    s.pitch += ((s.wet ? 0.12 + Math.min(0.4, (s.t - s.wet) * 0.13) : 0.32) - s.pitch) * Math.min(1, dt * 2.5);
    car.speed = Math.hypot(s.vx, s.vz) * 0.5; car.vx = car.vz = 0; car.kerbPitch = s.pitch; car.kerbRoll = Math.sin(s.t * 1.6) * 0.05;
    return true;
  }
  /** Out of the sinking car and into the water; the car itself goes back to dry land where it left it */
  function bail() {
    if (!sunk) return false;
    const s = sunk, c = car.position, g = getGameplay(), root = g?.activeBody?.();
    const x = c.x, z = c.z, y = c.y, h = car.heading;
    sunk = null;
    if (root) { // a still of it goes on down
      const ghost = new THREE.Group(), inv = root.matrixWorld.clone().invert();
      root.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.visible || !o.geometry?.attributes?.position) return;
        const m = new THREE.Mesh(o.geometry, o.material);
        m.matrixAutoUpdate = false; m.matrix.multiplyMatrices(inv, o.matrixWorld); ghost.add(m);
      });
      root.matrixWorld.decompose(ghost.position, ghost.quaternion, ghost.scale);
      if (wreck) scene.remove(wreck.g);
      wreck = { g: ghost, t: 0, w: s.w }; scene.add(ghost);
    }
    const back = dry[Math.max(0, dry.length - 5)] || [x, z, h];
    car.speed = car.vx = car.vz = 0; car.kerbPitch = car.kerbRoll = 0; car._roadStep = 0;
    c.set(back[0], cm.getGroundHeight(back[0], back[1], 'car'), back[1]); car.heading = back[2] + Math.PI; car.rideY = c.y; car._roadY = undefined;
    car.mesh.position.copy(c); car.mesh.rotation.y = car.heading; car.mesh.updateMatrixWorld(true);
    if (g?.leaveCarNow) g.leaveCarNow(); else cm.setMode('person');
    if (cm.activeMode !== 'person') return true;
    const e = edgeNear(x, z, 3), side = [Math.cos(h) * 1.7, -Math.sin(h) * 1.7];
    let px = x + side[0], pz = z + side[1];
    if (e || waterAt(px, pz) === null) { px = x - (e?.nx || 0) * 1.5; pz = z - (e?.nz || 0) * 1.5; }
    if (waterAt(px, pz) === null) { px = x; pz = z; }
    cm.placePerson(px, s.w - SWIM.tread, pz, h);
    enter(s.w, 2); dry.length = 0;
    say('The car is gone. A tow truck will leave it back where you drove in.', 4);
    return true;
  }
  /** The bicycle: over the edge the rider goes in and the bike stays on the bank */
  let bikeDry = null;
  function bike() {
    const b = cm.entities.cyclist, P = b.position, w = cinematic() ? null : open(P.x, P.y, P.z);
    if (w === null) { if (waterAt(P.x, P.z) === null) (bikeDry ||= new THREE.Vector3()).copy(P); return; }
    if (!bikeDry) return;
    const x = P.x, z = P.z, h = b.heading, v = Math.abs(b.speed);
    P.copy(bikeDry); b.speed = 0; bikeDry = null;
    getGameplay()?.bicycles?.dismount(true);
    if (cm.activeMode !== 'person') return;
    cm.placePerson(x, 0, z, h);
    person.speed = Math.min(6, v);
  }

  function update(dt) {
    if (on && (cm.activeMode !== 'person' || cm.beast)) on = false;
    person.swimLift = clamp((person.swimLift || 0) + (on ? dt : -dt) * 2.5, 0, 1.15); // (the camera, up out of the water)
    stepLadder(dt);
    if (wreck) {
      wreck.t += dt; wreck.g.position.y -= dt * (0.4 + wreck.t * 0.25); wreck.g.rotateX(dt * 0.06); wreck.g.updateMatrixWorld(true);
      if (Math.random() < dt * 7 && wreck.t < 4) fx.ripple(wreck.g.position.x + Math.random() - 0.5, wreck.w, wreck.g.position.z + Math.random() - 0.5, 1.6, 1.2, 0.5);
      if (wreck.t > 4.5) { scene.remove(wreck.g); wreck = null; }
    }
    fx.update(dt);
  }
  /** Into the water at (x, z) (off a jetski) */
  function drop(x, z, heading) {
    const w = waterAt(x, z);
    if (w === null) return false;
    cm.placePerson(x, w - SWIM.tread, z, heading);
    enter(w, 2);
    return true;
  }
  return cm.water = { person: step, sand, bed, wet, bank, car: carStep, sinking, bail, bike, update, drop, open, deckAt, roomAt, landing, fx, plop,
    get swimming() { return on; }, get falling() { return !!falling; }, get active() { return on || !!falling || !!sunk || cm.activeMode === 'jetski'; }, get sunk() { return !!sunk; }, get exit() { return exit; },
    setRider(f) { other = f; } };
}
