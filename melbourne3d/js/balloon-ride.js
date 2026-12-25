// The hot air balloon you can ride, tethered in the parkland east of the city by the Yarra. Walk up and climb in (tap, or F);
// hold Burner to rise and Vent to sink (Ascend / Descend, E / Q, or the up / down arrows); it drifts on a gentle breeze and
// the stick turns and nudges it. It never goes through a building (it waits and rises over), stays inside the city, and you
// can only get out once it is down on open ground. Left empty away from the park, it goes home after a while.
// Like the light plane (js/light-plane.js) it flies as the controllers' 'helicopter' mode with itself in that slot.
// Cost: four draws near it (basket, envelope, flame, guy ropes), no lights or shadows.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { envelopeGeometry } from './balloons.js';
import { sharedAudioContext } from './audio-context.js';
import { inWater, ISLAND_BOUNDS } from './melbourne-config.js';

export const HOME = { x: 920, z: 60, heading: -Math.PI / 2 }; // (facing the city; the teleport spot is beside it, js/melbourne-config.js)
export const BALLOON = { rise: 6, sink: 4.5, ceiling: 330, wind: [-2.4, -0.4], nudge: 7, reach: 5.5, edge: 120 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** One step of the float, on plain numbers. p: { x, y, z, heading, vx, vy, vz, air }; c: { burn, vent, push, turn };
 *  floor: what it would set down on here. Moves y and sets the drift (vx, vz); the caller moves x and z if the way is clear. */
export function stepBalloon(p, c, dt, floor) {
  const want = (c.burn ? BALLOON.rise : 0) - (c.vent ? BALLOON.sink : 0);
  p.vy += (want - p.vy) * Math.min(1, dt * 1.4);
  if (p.y > floor + BALLOON.ceiling) p.vy = Math.min(p.vy, 0);
  p.vy = Math.max(p.vy, -1.2 - Math.max(0, p.y - floor) * 0.4); // always a soft touchdown
  p.y += p.vy * dt;
  if (p.y <= floor) { p.y = floor; p.vy = Math.max(0, p.vy); }
  p.air = p.y > floor + 0.3;
  p.heading += c.turn * dt * 0.7;
  if (!p.air) { p.vx = p.vz = 0; return; }
  const k = Math.min(1, (p.y - floor) / 8), a = Math.min(1, dt * 0.8);
  p.vx += ((BALLOON.wind[0] + Math.sin(p.heading) * c.push * BALLOON.nudge) * k - p.vx) * a;
  p.vz += ((BALLOON.wind[1] + Math.cos(p.heading) * c.push * BALLOON.nudge) * k - p.vz) * a;
}

function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
function rod(x0, y0, z0, x1, y1, z1, t, hex) {
  const a = new THREE.Vector3(x0, y0, z0), d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0), L = d.length();
  const g = new THREE.BoxGeometry(t, L, t).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(a.x + d.x * L / 2, a.y + d.y * L / 2, a.z + d.z * L / 2);
  return paint(g, hex);
}
const merged = (list) => { const g = mergeGeometries(list); list.forEach((x) => x.dispose()); return g; };

function basketGeometry() {
  const WICK = 0x8a5a2e, RIM = 0x4a2d16, STEEL = 0xb9bec4, g = [box(1.9, 0.1, 1.9, 0, 0, 0, RIM)];
  for (const s of [-1, 1]) {
    g.push(box(0.12, 1.05, 1.9, s * 0.92, 0.55, 0, WICK), box(1.9, 1.05, 0.12, 0, 0.55, s * 0.92, WICK), box(0.18, 0.12, 2.02, s * 0.92, 1.12, 0, RIM), box(2.02, 0.12, 0.18, 0, 1.12, s * 0.92, RIM));
    for (const t of [-1, 1]) g.push(rod(s * 0.9, 1.1, t * 0.9, s * 0.4, 2.7, t * 0.4, 0.06, STEEL), rod(s * 0.4, 2.7, t * 0.4, s * 1.15, 4.1, t * 1.15, 0.035, STEEL));
  }
  g.push(box(0.9, 0.12, 0.9, 0, 2.72, 0, STEEL), box(0.3, 0.3, 0.3, 0, 2.93, 0, 0x30343a));
  return merged(g);
}

export function createBalloonRide({ scene, controllerManager: cm, mapSystem = null, selectMode, touchControls = null, missionSystem = () => null }) {
  const person = cm.entities.person, say = (t, s = 3) => missionSystem()?.sub?.(t, s), touch = () => matchMedia('(pointer: coarse)').matches;
  const mesh = new THREE.Group(); mesh.name = 'RideBalloon';
  const basket = new THREE.Mesh(basketGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  const eg = envelopeGeometry(), col = eg.attributes.color, red = new THREE.Color(0xd8322b), gold = new THREE.Color(0xf6c02c);
  for (let i = 0; i < col.count; i++) { const c = col.getX(i) > 0.7 ? gold : red; col.setXYZ(i, c.r, c.g, c.b); }
  const envMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, emissive: 0xff7a20, emissiveIntensity: 0.06 });
  const envelope = new THREE.Mesh(eg, envMat); envelope.scale.setScalar(0.72); envelope.position.y = 2.6;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.5, 8).translate(0, 0.75, 0), new THREE.MeshBasicNodeMaterial({ color: 0xffa030, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  flame.position.y = 3.05; flame.visible = false;
  const ropes = new THREE.Mesh(merged([-1, 1].flatMap((s) => [rod(0.95, 1.1, s * 0.95, 4.2, 0.05, s * 3.6, 0.05, 0xe8e0c8), rod(-0.95, 1.1, s * 0.95, -4.2, 0.05, s * 3.6, 0.05, 0xe8e0c8)])), basket.material);
  mesh.add(basket, envelope, flame, ropes); scene.add(mesh);
  const dummy = () => new THREE.Object3D();
  const ent = {
    type: 'helicopter', label: 'Hot Air Balloon', balloon: true, mesh, tiltPivot: dummy(), mainRotorPivot: dummy(), tailRotorPivot: dummy(),
    position: new THREE.Vector3(), heading: HOME.heading, speed: 0, verticalSpeed: 0, pitchAngle: 0, rollAngle: 0,
    cameraTargetOffset: new THREE.Vector3(0, 4.6, 0), chaseDistance: 25, chaseHeight: 7 // (far enough back for the whole balloon)
  };
  const icon = { x: HOME.x, z: HOME.z, kind: 'balloon' };
  mapSystem?.extraIcons.push(icon);
  const P = { x: 0, y: 0, z: 0, heading: 0, vx: 0, vy: 0, vz: 0, air: false };
  let slot = null, floor = 0, open = true, away = 0, burning = false, wasAir = false, t = 0, told = 0;
  const riding = () => cm.entities.helicopter === ent;
  const ground = (x, z, y) => cm.getGroundHeight(x, z, 'car', y + 0.6) ?? 0;
  /** The top of whatever is built within r of (x, z), or -1e9 */
  function roof(x, z, r) {
    const list = cm.nearColliders(x, z, r);
    let top = -1e9;
    for (let i = 0; i < list.length; i++) {
      const c = list[i], dx = Math.max(c.minX - x, 0, x - c.maxX), dz = Math.max(c.minZ - z, 0, z - c.maxZ);
      if (dx * dx + dz * dz < r * r) top = Math.max(top, c.maxY ?? 30);
    }
    return top;
  }
  function put() {
    ent.position.set(P.x, P.y, P.z); ent.heading = P.heading; ent.speed = Math.hypot(P.vx, P.vz); ent.verticalSpeed = P.vy;
    mesh.position.copy(ent.position); mesh.rotation.y = P.heading; icon.x = P.x; icon.z = P.z;
  }
  function park() {
    P.x = HOME.x; P.z = HOME.z; P.heading = HOME.heading; P.vx = P.vy = P.vz = 0; P.air = false; P.y = floor = ground(HOME.x, HOME.z, 50); open = true; away = 0;
    put();
  }

  // whoever is riding stands in the basket (the player's own figure, js/pedestrians.js)
  let stand = 0;
  const deck = () => stand;
  function rider() {
    stand = P.y + 0.06;
    person.position.set(P.x, stand, P.z); person.heading = P.heading; person.speed = 0; person._charHidden = false;
    if (person.mesh) person.mesh.visible = true;
    person.rig.reset(P.x, P.z, P.heading, deck, cm);
    person.crowd.begin(); person.crowd.add(person.rig, 0); person.crowd.end();
  }

  const onFoot = () => cm.activeMode === 'person' && !person.ghost && !document.body.classList.contains('cinematic') && !document.body.classList.contains('in-room');
  const near = () => !riding() && onFoot() && Math.hypot(person.position.x - P.x, person.position.z - P.z) < BALLOON.reach && Math.abs(person.position.y - P.y) < 3;
  function labels(on) {
    const set = (s, v) => { const el = document.querySelector('#touch-controls ' + s); if (el) el.textContent = v; };
    if (on) { set('[data-touch-label="up"]', 'Burner'); set('[data-touch-label="down"]', 'Vent'); } // (selectMode puts them back)
    set('.touch-caption', on ? 'Turn & nudge' : 'Move & steer');
  }
  function board() {
    if (!near()) return false;
    slot = cm.entities.helicopter; cm.entities.helicopter = ent;
    selectMode('helicopter');
    if (cm.activeMode !== 'helicopter') { cm.entities.helicopter = slot; return false; }
    labels(true); put(); rider();
    say(touch() ? 'Hold Burner to rise, Vent to sink. The stick turns and nudges it' : 'Burner: E or Up arrow. Vent: Q or Down arrow. A / D turn, W nudges', 9);
    return true;
  }
  function end(x, z, h) {
    P.air = false; wasAir = false; burn(false); labels(false);
    cm.placePerson(x, cm.getGroundHeight(x, z, 'person', P.y + 1) ?? 0, z, h);
    selectMode('person');
    cm.entities.helicopter = slot; put();
  }
  function leave() {
    if (!riding() || P.air || !open) return false;
    P.vx = P.vy = P.vz = 0;
    end(P.x + Math.cos(P.heading) * 2.2, P.z - Math.sin(P.heading) * 2.2, P.heading + Math.PI / 2);
    return true;
  }
  /** A teleport while aboard: you are set down, the balloon goes home */
  function abandon() { if (!riding()) return; end(P.x, P.z, P.heading); park(); }
  /** js/main.js asks before changing mode: you cannot step out of it in the air */
  function holds(mode) {
    if (!riding() || !P.air || mode === 'helicopter') return false;
    say('Vent and land on open ground first', 2);
    return true;
  }

  const arrows = { up: false, down: false };
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');
  window.addEventListener('keyup', (e) => { if (e.code === 'ArrowUp') arrows.up = false; else if (e.code === 'ArrowDown') arrows.down = false; });
  window.addEventListener('blur', () => { arrows.up = arrows.down = false; });
  window.addEventListener('keydown', (e) => {
    if (typing(e)) return;
    if (e.code === 'ArrowUp') arrows.up = true; else if (e.code === 'ArrowDown') arrows.down = true;
    else if (e.code === 'KeyF' && !e.repeat) {
      if (riding()) { e.stopImmediatePropagation(); if (!leave()) say('Land on open ground first', 1.5); } else if (near()) { e.stopImmediatePropagation(); board(); }
    }
  }, true);

  const ctl = { burn: false, vent: false, push: 0, turn: 0 };
  const fly = cm.updateHelicopter;
  cm.updateHelicopter = function (dt, elapsed) {
    if (this.entities.helicopter !== ent) return fly.call(this, dt, elapsed);
    const k = this.keys, B = ISLAND_BOUNDS, E = BALLOON.edge;
    ctl.burn = !!(+k.up || arrows.up); ctl.vent = !!(+k.down || arrows.down);
    ctl.push = (arrows.up ? 0 : +k.forward || 0) - (arrows.down ? 0 : +k.backward || 0); ctl.turn = (+k.left || 0) - (+k.right || 0);
    const step = Math.min(dt, 0.1), g = ground(P.x, P.z, P.y), wet = g < 0.6 && inWater(P.x, P.z), under = roof(P.x, P.z, 3);
    floor = wet ? g + 3 : under > g + 0.5 && under < P.y + 2 ? under + 1 : g;
    open = !wet && floor === g && under < g + 0.5;
    stepBalloon(P, ctl, step, floor);
    if (P.air && (P.vx || P.vz)) {
      const x = clamp(P.x + P.vx * step, B.minX + E, B.maxX - E), z = clamp(P.z + P.vz * step, B.minZ + E, B.maxZ - E);
      if (roof(x, z, 8) + 1.5 < P.y) { P.x = x; P.z = z; } // clear
      else { P.vx = P.vz = 0; if (!ctl.vent) P.vy = Math.max(P.vy, 3.5); } // something in the way: up and over
    }
    put();
  };

  const el = document.createElement('button'); el.type = 'button'; el.className = 'in-prompt'; el.dataset.balloon = '1'; el.hidden = true; document.body.append(el);
  let shown = '', act = null;
  el.addEventListener('click', () => act?.());
  function prompt(text, run) {
    act = run;
    if (text === shown) return;
    shown = text; el.hidden = !text; el.replaceChildren();
    if (text) { const k = document.createElement('kbd'); k.textContent = 'F'; el.append(k, text); }
  }

  let snd = null;
  function burn(on) {
    if (on === burning) return;
    burning = on;
    if (!snd) {
      const ctx = on && sharedAudioContext(); if (!ctx) return;
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = buf; src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 850; gain.gain.value = 0;
      src.connect(lp).connect(gain).connect(ctx.destination); src.start(); snd = { ctx, gain };
    }
    snd.gain.gain.setTargetAtTime(on ? 0.14 : 0, snd.ctx.currentTime, 0.08);
  }

  function update(dt, cam) {
    t += dt; if (told > 0) told -= dt;
    let mine = riding();
    if (mine && cm.activeMode !== 'helicopter') { // (put out of it some other way: a mission, a knock-out)
      cm.entities.helicopter = slot; labels(false); P.air = false; mine = false;
      park();
    }
    const d = Math.hypot(P.x - cam.x, P.z - cam.z);
    mesh.visible = mine || d < 1600;
    if (!mine && (P.x !== HOME.x || P.z !== HOME.z)) { away += dt; if (away > (d > 60 ? 45 : 180)) park(); }
    const on = mine && !document.hidden && !!(+cm.keys.up || arrows.up);
    burn(on);
    flame.visible = on; if (on) flame.scale.set(1, 0.8 + Math.sin(t * 37) * 0.2, 1);
    envMat.emissiveIntensity += ((on ? 0.5 : 0.06) - envMat.emissiveIntensity) * Math.min(1, dt * 5);
    ropes.visible = !P.air && !mine;
    if (mine) {
      rider();
      if (P.air !== wasAir) { wasAir = P.air; say(P.air ? 'Up and away. To land: hold Vent over a park or a street' : open ? 'Down. Tap Get out' : 'Not a landing spot: burn and drift to open ground', 7); }
      prompt(!P.air && open ? 'Get out' : '', leave);
    } else prompt(near() ? 'Climb into the balloon' : '', board);
  }
  park();
  return { update, board, leave, park, abandon, holds, state: P, ent, riding, near, roof };
}
