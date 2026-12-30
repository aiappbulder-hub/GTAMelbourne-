// The light plane you can fly, standing at Melbourne Airport (js/airport.js). F beside it on foot climbs in; F when it has
// stopped climbs out. It flies as the controllers' 'helicopter' mode with this plane in that slot, so the keys, the
// gamepad, the touch controls, the cameras, the altitude read-out and the wide flying view all work as they do for the
// helicopter: W / S (stick up / down) throttle and brake, A / D bank and turn (steer on the ground), Space / E (Ascend,
// RT) nose up, Q / C (Descend, LT) nose down. The real helicopter goes back in its slot as soon as you are out.
//
// Forgiving on purpose: the throttle stays where you leave it, it levels itself when you let go, it won't spin (too slow
// and the nose drops until it flies again), and it turns back by itself at the edge of the world. Hitting a building,
// the water, or the ground hard or tilted wrecks it: you are thrown clear and a fresh one is on the stand.
import * as THREE from 'three/webgpu';
import { sharedAudioContext } from './audio-context.js';
import { inWater, ISLAND_BOUNDS } from './melbourne-config.js';
import { STAND, AP, airportGround, offPlatform } from './airport-data.js';
import { lightPlaneGeometry, riverfireJetGeometry, propGeometry, plainMaterial } from './airport-models.js';
import { createRiverfireFx } from './riverfire.js';

export const PLANE = { max: 78, rotate: 29, stall: 25, ceiling: 420, reach: 7, edge: 2200, hardLanding: 8.5, flare: 3 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** One step of the flight, on plain numbers (tools/melbourne/test-airport.cjs flies it without a browser).
 *  p: { x, y, z, heading, speed, vy, pitch, roll, throttle, air }; keys as the controllers'; floor: the ground here.
 *  Returns 'crash' for a landing that wrecks it, else null. */
export function stepPlane(p, keys, dt, floor) {
  const thr = (+keys.forward || 0) - (+keys.backward || 0), turn = (+keys.left || 0) - (+keys.right || 0), nose = (+keys.up || 0) - (+keys.down || 0);
  p.throttle = clamp(p.throttle + thr * dt * 0.75, 0, 1);
  const flying = p.air, v = p.speed;
  if (!flying) {
    // on its wheels: rolls, steers, brakes; past the rotate speed it comes off with the nose up, or by itself a bit later
    const want = p.throttle * PLANE.max;
    p.speed += clamp(want - v, -5 * dt, (thr < 0 && p.throttle === 0 ? 0 : 8.5) * dt);
    if (thr < 0 && p.throttle < 0.05) p.speed = Math.max(0, p.speed - 13 * dt);
    if (p.throttle === 0) p.speed = Math.max(0, p.speed - 2.2 * dt);
    p.heading += turn * dt * 1.1 * Math.min(1, p.speed / 5) / (1 + p.speed / 26);
    p.roll += (0 - p.roll) * Math.min(1, dt * 6); p.pitch += ((nose > 0 && v > 18 ? 0.14 * nose : 0) - p.pitch) * Math.min(1, dt * 3);
    p.vy = 0; p.y = floor;
    if ((v > PLANE.rotate && nose > 0) || (v > PLANE.rotate + 14 && p.throttle > 0.5)) { p.air = true; p.vy = 2.5; p.y = floor + 0.05; }
  } else {
    const slow = clamp((PLANE.stall + 5 - v) / 8, 0, 1);
    // hands off: wings level, height held (as long as it is fast enough)
    const wantPitch = nose * 0.38 - slow * 0.32, bank = p.y - floor < 8 ? 0.4 : 0.95, wantRoll = turn * bank; // (no wingtip in the grass)
    p.pitch += (wantPitch - p.pitch) * Math.min(1, dt * 1.9);
    p.roll += (wantRoll - p.roll) * Math.min(1, dt * 2.6);
    p.heading += Math.tan(p.roll) * 0.62 * dt * clamp(46 / Math.max(28, v), 0.7, 1.3);
    // (the engine always gives enough to stay up while the throttle is past a third)
    const want = 20 + p.throttle * (PLANE.max - 20);
    p.speed += clamp(want - v, -5 * dt, 9 * dt) - Math.sin(p.pitch) * 7 * dt;
    p.speed = clamp(p.speed, 12, PLANE.max * 1.25);
    const lift = Math.sin(p.pitch) * p.speed * 0.95 - slow * 7;
    p.vy += (lift - p.vy) * Math.min(1, dt * 2.4);
    // the flare: close to the ground it will not sink faster than a soft landing, however long Dive is held
    p.vy = Math.max(p.vy, -PLANE.flare - Math.max(0, p.y - floor) * 0.45);
    p.y += p.vy * dt;
    if (p.y <= floor) {
      const hard = -p.vy > PLANE.hardLanding || Math.abs(p.roll) > 0.62;
      p.y = floor; p.air = false; const was = p.vy; p.vy = 0;
      if (hard) return 'crash';
      p.pitch *= 0.4; p.touch = -was;
      if (nose <= 0) p.throttle = 0; // down: it brakes by itself (open the throttle to go round again)
    }
  }
  p.x += Math.sin(p.heading) * p.speed * dt * Math.cos(p.pitch); p.z += Math.cos(p.heading) * p.speed * dt * Math.cos(p.pitch);
  return null;
}

export function createLightPlane({ scene, cm, selectMode, prompt, gameplay = () => null, say = () => {}, stand = STAND, riverfire = false }) {
  const heli = cm.entities.helicopter;
  const mesh = new THREE.Group(), tilt = new THREE.Group(), prop = new THREE.Group();
  mesh.name = riverfire ? 'RiverfireJet' : 'LightPlane'; mesh.add(tilt);
  const mat = plainMaterial(), disc = new THREE.Mesh(new THREE.CircleGeometry(0.92, 24), new THREE.MeshBasicNodeMaterial({ color: 0xb8c0c8, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
  tilt.add(new THREE.Mesh(riverfire ? riverfireJetGeometry() : lightPlaneGeometry(), mat));
  prop.position.set(0, 1.14, 2.76); prop.add(new THREE.Mesh(propGeometry(), mat)); disc.position.z = 0.1; prop.add(disc);
  tilt.rotation.order = 'YXZ'; if (!riverfire) tilt.add(prop); mesh.visible = false; scene.add(mesh);
  let riverFx = null; // create the tiny effect pools only when the hidden jet first uses Burn
  // a yellow arrow bobbing over it, so it is found from across the apron
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 4).rotateX(Math.PI), new THREE.MeshBasicNodeMaterial({ color: 0xffd23f, fog: false }));
  arrow.name = 'PlaneArrow'; arrow.visible = false; scene.add(arrow);
  const dummy = () => new THREE.Object3D();
  const ent = {
    type: 'helicopter', label: riverfire ? 'Riverfire Jet' : 'Light Plane', plane: true, riverfire, mesh, tiltPivot: tilt, mainRotorPivot: dummy(), tailRotorPivot: dummy(),
    position: new THREE.Vector3(), heading: stand.heading, speed: 0, verticalSpeed: 0, pitchAngle: 0, rollAngle: 0,
    cameraTargetOffset: new THREE.Vector3(0, 1.7, 0), chaseDistance: riverfire ? 20 : 13, chaseHeight: riverfire ? 4.7 : 3.4
  };
  const P = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0, pitch: 0, roll: 0, throttle: 0, air: false };
  const person = cm.entities.person;
  let wreck = 0, told = 0, spin = 0;
  const flying = () => cm.entities.helicopter === ent && cm.activeMode === 'helicopter';
  function park() {
    Object.assign(P, { x: stand.x, y: AP.y, z: stand.z, heading: stand.heading, speed: 0, vy: 0, pitch: 0, roll: 0, throttle: 0, air: false });
    put();
  }
  function put() {
    ent.position.set(P.x, P.y, P.z); ent.heading = P.heading; ent.speed = P.speed; ent.verticalSpeed = P.vy; ent.pitchAngle = P.pitch; ent.rollAngle = P.roll;
    tilt.rotation.set(-P.pitch, 0, -P.roll); // (nose up is -x here; a left turn drops the left, +x, wing)
    mesh.position.copy(ent.position); mesh.rotation.y = P.heading;
  }
  const onFoot = () => cm.activeMode === 'person' && !person.ghost && !document.body.classList.contains('cinematic') && !document.body.classList.contains('in-room');
  const near = () => onFoot() && wreck <= 0 && Math.hypot(person.position.x - P.x, person.position.z - P.z) < PLANE.reach && Math.abs(person.position.y - P.y) < 3;
  function board() {
    if (!near()) return false;
    cm.entities.helicopter = ent; P.throttle = 0; P.speed = 0; put();
    selectMode('helicopter');
    if (cm.activeMode !== 'helicopter') { cm.entities.helicopter = heli; return false; }
    say(riverfire ? (touch() ? 'Riverfire Jet. Hold Climb to take off; hold Burn in the air.' : 'Riverfire Jet. Fly as usual; hold Shift for Dump & Burn.') : touch() ? 'Push the stick up to go. Hold Climb to take off' : 'Hold W for throttle, then Space to lift off', 8);
    return true;
  }
  const touch = () => matchMedia('(pointer: coarse)').matches;
  function out(x, z, h) { cm.placePerson(x, cm.getGroundHeight(x, z, 'person', P.y + 1) ?? 0, z, h); selectMode('person'); cm.entities.helicopter = heli; }
  function leave() {
    if (!flying() || P.air || P.speed > 3) return false;
    const a = P.heading; P.speed = P.throttle = 0; put();
    out(P.x + Math.cos(a) * 2.6 + Math.sin(a) * 2.2, P.z - Math.sin(a) * 2.6 + Math.cos(a) * 2.2, a + Math.PI / 2); // out of the left door, ahead of the strut
    return true;
  }
  function crash(wet) {
    const g = gameplay();
    if (!wet) { g?.carFire?.cfx?.burst(P.x, P.y + 0.8, P.z, 6); g?.carFire?.cfx?.burst(P.x, P.y + 2, P.z, 3); }
    mesh.visible = false; wreck = 5;
    // thrown clear, back towards the way it came, on dry land with nothing in the way
    const old = cm.activeMode; let spot = null;
    cm.activeMode = 'person';
    for (let r = 9; r < 900 && !spot; r += r < 60 ? 6 : 40) for (let k = 0; k < 12 && !spot; k++) {
      const a = P.heading + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6), x = P.x + Math.sin(a) * r, z = P.z + Math.cos(a) * r;
      if (x < ISLAND_BOUNDS.minX + 60 || x > ISLAND_BOUNDS.maxX - 60 || z < ISLAND_BOUNDS.minZ + 60 || z > ISLAND_BOUNDS.maxZ - 60 || inWater(x, z)) continue;
      const q = { x, y: cm.getGroundHeight(x, z, 'person') ?? 0, z }; cm.resolveHorizontalCollision(q, 0.6);
      if (Math.hypot(q.x - x, q.z - z) < 0.05) spot = q;
    }
    cm.activeMode = old; spot ||= { x: stand.x + 6, z: stand.z };
    const h = Math.atan2(P.x - spot.x, P.z - spot.z);
    out(spot.x, spot.z, h);
    person.speed = 0;
    g?.hurtPlayer?.(35, P.x, P.z);
    say(wet ? 'Ditched. You swam for it. Another plane is on the stand at the airport.' : 'You were thrown clear. Another plane is on the stand at the airport.', 6);
  }

  // the helicopter's own step, unless the plane is in its slot
  const flyHeli = cm.updateHelicopter;
  const q = { x: 0, y: 0, z: 0 };
  cm.updateHelicopter = function (dt, elapsed) {
    if (this.entities.helicopter !== ent) return flyHeli.call(this, dt, elapsed);
    if (Math.hypot(ent.position.x - P.x, ent.position.z - P.z) > 1) { // put somewhere else by a teleport: already flying there
      P.x = ent.position.x; P.z = ent.position.z; P.y = Math.max(ent.position.y, 90); P.heading = ent.heading; P.air = true; P.speed = 48; P.throttle = 0.6; P.vy = P.pitch = P.roll = 0;
    }
    const n = Math.max(1, Math.ceil(dt / 0.034));
    for (let i = 0; i < n; i++) {
      const floor = this.getGroundHeight(P.x, P.z, 'car', P.y + 0.6) ?? 0;
      // the edge of the world, and the ceiling: it is turned back, gently
      const B = ISLAND_BOUNDS, E = PLANE.edge, over = P.x < B.minX - E || P.x > B.maxX + E || P.z < B.minZ - E || P.z > B.maxZ + E;
      let keys = this.keys;
      if (over && P.air) {
        const home = Math.atan2((B.minX + B.maxX) / 2 - P.x, (B.minZ + B.maxZ) / 2 - P.z), d = ((home - P.heading + Math.PI * 5) % (Math.PI * 2)) - Math.PI;
        keys = { ...keys, left: clamp(d * 2, 0, 1), right: clamp(-d * 2, 0, 1) };
        if (told <= 0) { say('That is the edge of the map. Turning back.', 3); told = 8; }
      }
      if (P.y > floor + PLANE.ceiling) keys = { ...keys, up: 0, down: Math.max(+keys.down || 0, 0.2) };
      if (stepPlane(P, keys, dt / n, floor)) return crash(false);
      if (P.y < floor + 1.5 && inWater(P.x, P.z) && airportGround(P.x, P.z) === null && floor < 0.6) return crash(true); // (not on a bridge's deck)
      if (P.touch) { squeal(P.touch); P.touch = 0; }
      q.x = P.x; q.y = P.y; q.z = P.z;
      this.resolveHorizontalCollision(q, 2.6, null, null);
      const bump = Math.hypot(q.x - P.x, q.z - P.z);
      if (bump > 0.02) { if (P.speed > 11 && bump < 60) return crash(false); P.x = q.x; P.z = q.z; P.speed *= 0.3; P.throttle = 0; }
    }
    put();
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyF' || e.repeat || (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT'))) return;
    if (flying()) { e.stopImmediatePropagation(); if (!leave()) say(P.air ? 'Land first' : 'Stop first', 1.5); } else if (near()) { e.stopImmediatePropagation(); board(); }
  }, true);

  // sound: a prop engine, two saws and their beat through a low filter
  let snd = null;
  function engine(on) {
    if (!snd) {
      if (!on) return;
      const ctx = sharedAudioContext(); if (!ctx) return;
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), a = ctx.createOscillator(), b = ctx.createOscillator(); g.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 500; a.type = b.type = 'sawtooth';
      a.connect(lp); b.connect(lp); lp.connect(g).connect(ctx.destination); a.start(); b.start(); snd = { ctx, g, lp, a, b };
    }
    const T = snd.ctx.currentTime, r = 0.35 + P.throttle * 0.55 + Math.min(0.12, P.speed / 600);
    snd.g.gain.setTargetAtTime(on ? 0.035 + P.throttle * 0.05 : 0, T, 0.15);
    if (!on) return;
    snd.a.frequency.setTargetAtTime((riverfire ? 47 : 88) * r, T, 0.2); snd.b.frequency.setTargetAtTime((riverfire ? 67 : 88.9 * 1.5) * r, T, 0.2); snd.lp.frequency.setTargetAtTime((riverfire ? 650 : 260) + 900 * r, T, 0.2);
  }
  function squeal(v) {
    if (!snd) return;
    const o = snd.ctx.createOscillator(), g = snd.ctx.createGain(), T = snd.ctx.currentTime; o.type = 'triangle'; o.frequency.setValueAtTime(1300, T); o.frequency.exponentialRampToValueAtTime(700, T + 0.22);
    g.gain.setValueAtTime(Math.min(0.06, 0.02 + v * 0.01), T); g.gain.exponentialRampToValueAtTime(0.0005, T + 0.25); o.connect(g).connect(snd.ctx.destination); o.start(); o.stop(T + 0.27);
  }

  // on a touch screen the buttons and the stick say what they do in a plane
  let named = false, wasAir = false, bob = 0;
  function name(on) {
    if (on === named) return;
    named = on;
    const set = (s, t) => { const el = document.querySelector('#touch-controls ' + s); if (el) el.textContent = t; };
    if (on) { set('[data-touch-label="up"]', 'Climb'); set('[data-touch-label="down"]', 'Dive'); } // (selectMode puts them back)
    set('.touch-caption', on ? 'Power & turn' : 'Move & steer');
    if (riverfire) {
      const button = document.querySelector('#touch-controls [data-touch-action="nitro"]');
      if (button) { button.hidden = !on && cm.activeMode !== 'car'; button.setAttribute('aria-label', on ? 'Dump & Burn' : 'Nitrous boost'); set('[data-touch-label="nitro"]', on ? 'Burn' : 'N₂O'); }
    }
  }
  let left = 0;
  function update(dt, cam) {
    if (told > 0) told -= dt;
    if (wreck > 0 && (wreck -= dt) <= 0) park();
    const mine = cm.entities.helicopter === ent;
    if (mine && cm.activeMode !== 'helicopter') cm.entities.helicopter = heli; // (another mode picked in mid-air)
    // left in the air, or a long way from the airport with nobody near it: back on its stand
    if (!mine && wreck <= 0) {
      const d = Math.hypot(P.x - cam.x, P.z - cam.z);
      if (P.air || (d > 700 && offPlatform(P.x, P.z) > 5)) { if ((left += dt) > (P.air ? 1.5 : 60)) { park(); left = 0; } } else left = 0;
    }
    mesh.visible = wreck <= 0 && Math.hypot(P.x - cam.x, P.z - cam.z) < 900;
    const run = flying();
    spin += ((run ? 9 + P.throttle * 26 : 0) - spin) * Math.min(1, dt * 1.5);
    prop.rotation.z += spin * dt; disc.visible = spin > 7;
    engine(run && !document.hidden);
    name(run);
    if (run && P.air !== wasAir) { wasAir = P.air; say(P.air ? (touch() ? 'Flying. To land: hold Dive near open ground, it levels out for you' : 'Flying. To land: Q or C down to open ground') : 'Down. It stops by itself, then tap Get out', 7); }
    if (!run) wasAir = false;
    arrow.visible = !riverfire && mesh.visible && !run && onFoot() && Math.hypot(P.x - cam.x, P.z - cam.z) < 400;
    if (arrow.visible) { bob += dt; arrow.position.set(P.x, P.y + 5 + Math.sin(bob * 3) * 0.35, P.z); arrow.rotation.y = bob * 1.5; }
    const burning = riverfire && run && P.air && !document.hidden && !!(cm.keys.nitro || cm.keys.sprint);
    if (burning && !riverFx) riverFx = createRiverfireFx(scene, cm);
    riverFx?.update(dt, P, burning, cam);
    prompt(near() ? ['F', riverfire ? 'Fly the Riverfire jet' : 'Fly the plane', board] : run && !P.air && P.speed < 3 && P.throttle < 0.05 ? ['F', 'Get out', leave] : null);
  }
  park();
  return { update, board, leave, park, state: P, ent, flying, near, get riverFx() { return riverFx; } };
}
