// js/story/breakout.js: the scenes of mission 6, "Breakout" (docs/story/SCRIPT_2026.md, "What everybody is doing"): Callum mops with the
// phone hidden at his ear while guards smoke and shine torches, Snake folds a sheet before he turns round, Brayden is still doing
// up his seatbelt. A step's `run` (js/missions.js) is one of these; the sneaking rules are js/story/sneak.js.
import * as THREE from 'three/webgpu';
import { STORY_CAST } from '../people.js';
import { createSneak, hitAt } from './sneak.js';
import { showProps } from './props.js';

const ME = 'cut_You', G = 'cut_Little G', B = 'cut_Brayden', S = 'cut_Snake';
let world = null; // the things shared by the steps: made with the first one

function makeWorld(ctx) {
  const { scene, controllerManager } = ctx;
  const P = window.__city.pentridge.ensure(), C = P.centre;
  const gy = (x, z) => controllerManager.getGroundHeight(C.x + x, C.z + z, 'person');
  const at = (x, z, up = 0) => new THREE.Vector3(C.x + x, gy(x, z) + up, C.z + z);
  const lambert = (color) => new THREE.MeshLambertNodeMaterial({ color, side: THREE.DoubleSide });
  // the mop, and the sheet Snake folds
  const mop = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 6).translate(0, 0.75, 0), lambert(0x9a7444));
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.16), lambert(0xb9b6a8));
  mop.add(stick, head);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 6, 6), lambert(0xe9e6dc));
  mop.visible = sheet.visible = false;
  scene.add(mop, sheet);
  return { P, C, at, gy, mop, sheet, sneak: createSneak({ ...ctx, pentridge: P }), car: null };
}

/** The player's own body put out of sight, so that the scene's Callum (an actor, with hands that do things) stands in for him */
const hideMe = (ctx, yes) => ctx.cast.setPlayerSeat(yes ? { x: 0, y: -500, z: 0, heading: 0 } : null);
function movePlayer(ctx, q, heading) {
  const p = ctx.controllerManager.entities.person;
  p.position.set(q.x, ctx.controllerManager.getGroundHeight(q.x, q.z, 'person'), q.z);
  p.heading = heading; p.speed = 0;
  if (p.mesh) p.mesh.position.copy(p.position);
}
const face = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
/** A point `f` metres ahead of pose o and `r` metres to their right, `up` above their feet */
const by = (o, f, r, up) => ({ x: o.x + Math.sin(o.heading) * f - Math.cos(o.heading) * r, y: o.y + up, z: o.z + Math.cos(o.heading) * f + Math.sin(o.heading) * r });

function shoot(ctx, eye, look) {
  const cs = ctx.cameraSystem, cam = cs.camera;
  cs.currentPos.copy(eye); cs.currentLookAt.copy(look);
  cam.position.copy(eye); cam.lookAt(look); cam.updateMatrixWorld();
  return true;
}
/** The follow camera pulled in front of any wall between it and the player (the yard's walls, the laundry) */
function clearCamera(ctx) {
  const cs = ctx.cameraSystem, cam = cs.camera, p = ctx.controllerManager.entities.person.position;
  const head = { x: p.x, y: p.y + 1.55, z: p.z };
  const solid = world.P.colliders.filter((c) => c.maxY - p.y > 1.7 && !(p.x > c.minX && p.x < c.maxX && p.z > c.minZ && p.z < c.maxZ));
  const k = hitAt(solid, head, cam.position);
  if (k >= 1) return false;
  const f = Math.max(0.08, k - 0.08);
  cam.position.set(head.x + (cam.position.x - head.x) * f, head.y + (cam.position.y - head.y) * f + (1 - f) * 0.6, head.z + (cam.position.z - head.z) * f);
  cam.lookAt(cs.currentLookAt); cam.updateMatrixWorld();
  return true;
}
function talk(ctx, lines, k, t, who) {
  const [speaker, text] = lines[k];
  ctx.cast.setConversation?.({ k, speaker, addressee: who(speaker), mood: 'talk', question: /\?\s*$/.test(text), lineT: t, left: Math.max(0, 3 - t) });
}

const SCENES = {
  // ---- the phone call: Callum mops the yard with the phone at his ear; a guard walks past behind him with a torch, another smokes
  phone: {
    start(ctx, q) {
      const W = world;
      q.me = { ...W.at(-14.5, -20), heading: 1.9 };
      movePlayer(ctx, q.me, q.me.heading);
      hideMe(ctx, true);
      W.mop.visible = true;
      ctx.cut(q.lines, () => { q.done = true; });
    },
    update(ctx, q, dt) {
      const W = world, cast = ctx.cast, o = q.me;
      const sway = Math.sin(q.t * 2.6);
      const low = by(o, 0.42 + sway * 0.06, -0.05 + sway * 0.1, 0.92), head = by(o, 0.02, 0.14, 1.56);
      cast.setActor(ME, cast.playerModel, { ...o, heading: o.heading + sway * 0.05, reach: [head, { ...low, left: true }] }, 'idle');
      showProps(cast.actor(ME), ['phone']);
      // the mop: from his left hand down to the boards, sliding to and fro
      const foot = by(o, 1.0 + sway * 0.22, sway * 0.5, 0.05);
      const top = new THREE.Vector3(low.x, low.y + 0.3, low.z), end = new THREE.Vector3(foot.x, foot.y, foot.z), dir = top.clone().sub(end).normalize();
      W.mop.position.copy(end);
      W.mop.children[0].quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      W.mop.children[1].rotation.y = o.heading;
      // one guard strolls by behind him, torch swinging; one stands further off having a smoke
      const walk = Math.min(1, q.t / 24), a = W.at(-10.5, -27), b = W.at(-11, -16);
      const g = { x: a.x + (b.x - a.x) * walk, y: a.y, z: a.z + (b.z - a.z) * walk, heading: face(a, b) };
      cast.setActor('r6_walker', 'ara:sgt', { ...g, speed: walk < 1 ? 0.5 : 0, reach: [by(g, 0.45, 0.2 + Math.sin(q.t * 1.7) * 0.35, 1.1)] }, 'idle');
      showProps(cast.actor('r6_walker'), ['torch']);
      const s = { ...W.at(-7.6, -21.5), heading: -1.2 };
      const puff = Math.max(0, Math.sin(q.t * 1.5));
      cast.setActor('r6_smoker', 'ara:cons', { ...s, reach: [{ ...by(s, 0.22, -0.06, 1.0 + puff * 0.52), left: true }, by(s, 0.4, 0.22, 1.05)] }, 'look');
      showProps(cast.actor('r6_smoker'), ['cigarette', 'torch']);
      if (ctx.cutting()) talk(ctx, q.lines, ctx.cutting().k, q.lt, () => 'Little G');
    },
    camera(ctx, q, cut) {
      const o = q.me, k = cut ? cut.k : q.lines.length - 1, drift = Math.min(1, q.lt / 6);
      const shot = [0, 1, 2, 1, 0, 2, 2][k] ?? 0;
      const E = [[2.7, -1.3, 1.55], [2.6, 1.9, 1.95], [1.35, 0.75, 1.62]][shot], L = [[0.3, 0, 1.15], [0.1, -0.2, 1.3], [0.05, 0.05, 1.45]][shot];
      const e = by(o, E[0] - drift * 0.2, E[1], E[2]), l = by(o, L[0], L[1], L[2]);
      return shoot(ctx, new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(l.x, l.y, l.z));
    },
    stop(ctx) {
      world.mop.visible = false;
      for (const k of [ME, 'r6_walker', 'r6_smoker']) ctx.cast.setActor(k, null, null);
      ctx.cast.setConversation?.(null);
      hideMe(ctx, false);
    }
  },
  // ---- the sneak: the player's own, on foot, unarmed; done once inside the laundry door
  sneak: {
    start(ctx) {
      const W = world;
      movePlayer(ctx, W.P.spots.start, Math.PI / 2);
      ctx.gameplay?.equip?.('fists');
      W.sneak.start();
      ctx.sub('Watch the torches. Wait behind cover, then move.', 5);
    },
    update(ctx, q, dt) {
      world.sneak.update(dt);
      const p = ctx.controllerManager.entities.person.position, x = p.x - world.C.x, z = p.z - world.C.z;
      return x > 12.6 && x < 28 && z > 2 && z < 20;
    },
    camera(ctx) { return clearCamera(ctx); },
    stop() { world.sneak.stop(); }
  },
  // ---- the laundry: Snake folds a sheet with his back to the door, turns round; Callum throws it over him and shoves past
  snake: {
    start(ctx, q) {
      const W = world;
      W.P.setGate('east', false, true);
      q.phase = 'in'; q.pt = 0;
      q.snake = { ...W.at(18.6, 14.6), heading: 0 };
      q.me = { ...W.at(13.6, 10.6), heading: Math.PI / 2 };
      movePlayer(ctx, { x: q.me.x + 1, z: q.me.z }, Math.PI / 2);
      hideMe(ctx, true);
      W.sheet.visible = true;
    },
    update(ctx, q, dt) {
      const W = world, cast = ctx.cast, s = q.snake, m = q.me;
      q.pt += dt;
      const stop = W.at(16.4, 12.6);
      let speed = 0, fall = 0, mReach = null, sReach = null;
      if (q.phase === 'in') {
        const d = Math.hypot(stop.x - m.x, stop.z - m.z), v = Math.min(d, 1.3 * dt);
        if (d > 0.05) { m.heading = face(m, stop); m.x += (stop.x - m.x) / d * v; m.z += (stop.z - m.z) / d * v; speed = 1.3; } else m.heading = face(m, s);
        if (q.pt > 3) { q.phase = 'talk'; q.pt = 0; ctx.cut(q.lines, () => { q.phase = 'shove'; q.pt = 0; }); }
      }
      // hands together and apart, a fold at a time
      const fold = 0.5 + 0.5 * Math.sin(q.t * 3.2);
      const turned = q.phase === 'talk' || q.phase === 'shove';
      if (turned) { // he turns round as he speaks, the sheet still in his hands
        const want = face(s, m), d = Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading));
        s.heading += Math.max(-2.4 * dt, Math.min(2.4 * dt, d));
        m.heading = face(m, s);
      }
      if (q.phase !== 'shove') {
        const span = 0.14 + fold * 0.34, h = 1.18 + fold * 0.12;
        sReach = [by(s, 0.42, span, h), { ...by(s, 0.42, -span, h), left: true }];
        const c = by(s, 0.45, 0, h - 0.33);
        W.sheet.position.set(c.x, c.y, c.z); W.sheet.rotation.set(0, s.heading, 0); W.sheet.scale.set(span * 2, 0.66, 1);
      } else {
        // the shove: Callum takes a step in, the sheet goes over Snake's head, Snake topples, Callum is past him
        const t = q.pt, k = Math.min(1, t / 0.6);
        if (t < 0.5) { const want = by(s, 0.7, 0, 0); m.x += (want.x - m.x) * Math.min(1, dt * 7); m.z += (want.z - m.z) * Math.min(1, dt * 7); speed = 2.5; }
        fall = Math.max(0, Math.min(1, (t - 0.6) / 0.6));
        if (t < 1) mReach = [by(m, 0.55, 0.18, 1.6), { ...by(m, 0.55, -0.18, 1.6), left: true }];
        sReach = t < 0.9 ? [by(s, 0.15, 0.2, 1.75), { ...by(s, 0.15, -0.2, 1.75), left: true }] : null;
        const from = by(s, 0.45, 0, 0.9), headY = s.y + 1.55 - fall * 1.25;
        const hx = s.x - Math.sin(s.heading) * fall * 0.9, hz = s.z - Math.cos(s.heading) * fall * 0.9;
        W.sheet.position.set(from.x + (hx - from.x) * k, from.y + (headY + 0.1 - from.y) * k, from.z + (hz - from.z) * k);
        W.sheet.rotation.set(-1.35 * k, s.heading, 0, 'YXZ'); W.sheet.scale.set(0.95, 1.05, 1);
        if (t > 1.5) { const to = W.at(22, 12.4), d = Math.hypot(to.x - m.x, to.z - m.z) || 1; m.heading = face(m, to); m.x += (to.x - m.x) / d * 3.6 * dt; m.z += (to.z - m.z) / d * 3.6 * dt; speed = 3.6; mReach = null; }
        if (t > 2.7) { movePlayer(ctx, m, face(m, W.at(29, 13))); return true; }
      }
      m.y = ctx.controllerManager.getGroundHeight(m.x, m.z, 'person');
      cast.setActor(ME, cast.playerModel, { ...m, speed, reach: mReach }, 'idle');
      cast.setActor(S, STORY_CAST.Snake, { ...s, fall, reach: sReach }, 'idle');
      if (ctx.cutting()) talk(ctx, q.lines, ctx.cutting().k, q.lt, (w) => (w === 'Snake' ? 'You' : 'Snake'));
    },
    camera(ctx, q, cut) {
      const W = world, s = q.snake, m = q.me;
      let e, l;
      if (q.phase === 'in') { e = W.at(14.2, 9.2, 2.1); l = W.at(18.2, 14.2, 1.1); }
      else if (q.phase === 'talk' && cut?.k === 0) { e = by(m, -0.9, 0.7, 1.75); l = by(s, 0, 0, 1.4); }
      else if (q.phase === 'talk') { e = by(s, -0.5, -1.0, 1.75); l = by(m, 0, 0, 1.45); }
      else { e = W.at(17.2, 9.4, 1.9); l = W.at(18, 13.4, 0.95); }
      return shoot(ctx, new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(l.x, l.y, l.z));
    },
    stop(ctx) {
      world.sheet.visible = false;
      for (const k of [ME, S]) ctx.cast.setActor(k, null, null);
      ctx.cast.setConversation?.(null);
      hideMe(ctx, false);
    }
  },
  // ---- the run to the gate: it swings open, the car is waiting, Little G waves from the back window
  gate: {
    start(ctx, q) {
      const W = world;
      W.P.setGate('east', false, true);
      W.P.setGate('east', true);
      putCar(ctx, 10);
      ctx.cast.preload?.([STORY_CAST['Little G'], STORY_CAST.Brayden]);
    },
    update(ctx, q) {
      crew(ctx, q, 10, true);
      const p = ctx.controllerManager.entities.person.position;
      return p.x - world.C.x > 36.5 && Math.abs(p.z - world.C.z - 10) < 3;
    },
    camera(ctx) { return clearCamera(ctx); },
    stop(ctx, q, next) { if (!next) clearCar(ctx); }
  },
  // ---- the car: their lines, everybody in, and away south
  car: {
    start(ctx, q) {
      const W = world;
      W.P.setGate('east', true, true);
      putCar(ctx, 10);
      q.phase = 'talk'; q.pt = 0; q.z = 10;
      q.me = { ...W.at(40.2, 8.4), heading: 0.9 };
      movePlayer(ctx, W.at(40.2, 8.4), 0.9);
      hideMe(ctx, true);
      ctx.cut(q.lines, () => { q.phase = 'in'; q.pt = 0; });
    },
    update(ctx, q, dt) {
      const W = world, cast = ctx.cast, m = q.me;
      q.pt += dt;
      let speed = 0, show = true;
      if (q.phase === 'in') { // round the back of the car to the far door
        const way = [W.at(43, 6.6), W.at(45.9, 7), W.at(45.8, 10)];
        q.leg ||= 0;
        const to = way[q.leg], d = Math.hypot(to.x - m.x, to.z - m.z);
        const v = Math.min(d, 4.2 * dt);
        if (d > 0.1) { m.heading = face(m, to); m.x += (to.x - m.x) / d * v; m.z += (to.z - m.z) / d * v; speed = 4.2; } else q.leg++;
        if (q.leg >= way.length || q.pt > 3.5) { q.phase = 'away'; q.pt = 0; }
      }
      if (q.phase === 'away') {
        show = false;
        q.z = 10 + Math.max(0, q.pt - 0.6) ** 2 * 2.6;
        putCar(ctx, Math.min(33, q.z));
        if (q.pt > 3.4) return true;
      }
      if (show) { m.y = ctx.controllerManager.getGroundHeight(m.x, m.z, 'person'); cast.setActor(ME, cast.playerModel, { ...m, speed }, 'idle'); }
      else cast.setActor(ME, null, null);
      crew(ctx, q, Math.min(33, q.z), q.phase !== 'away');
      if (ctx.cutting()) talk(ctx, q.lines, ctx.cutting().k, q.lt, () => 'You');
    },
    camera(ctx, q, cut) {
      const W = world;
      let e, l;
      if (q.phase === 'talk' && !(cut?.k > 0)) { e = W.at(41.2, 13.6, 1.6); l = W.at(43.9, 10, 1.1); } // Brayden and his belt
      else if (q.phase === 'talk') { e = W.at(40.9, 7.4, 1.65); l = W.at(43.8, 9.5, 1.3); } // Little G out of the window
      else if (q.phase === 'in') { e = W.at(39.6, 3.6, 2.4); l = W.at(44.5, 10, 1); }
      else { e = W.at(41.8, 3.4, 2.6); l = W.at(44.5, Math.min(33, q.z), 0.9); }
      return shoot(ctx, e, l);
    },
    stop(ctx, q) {
      ctx.cast.setActor(ME, null, null);
      ctx.cast.setConversation?.(null);
      hideMe(ctx, false);
      clearCar(ctx);
      if (q.done) { // passed: the player has the car, pointed at the city, for what comes next
        const a = world.at(44.5, 33);
        Promise.resolve(ctx.gameplay?.boardCar?.('comodo', a.x, a.z, 0)).catch(() => {});
      }
    }
  }
};

function putCar(ctx, z) {
  const a = world.at(44.5, z);
  world.car = a;
  Promise.resolve(ctx.gameplay?.placeCar?.('comodo', a.x, a.z, 0)).catch(() => {});
}
/** Brayden at the wheel (the right-hand seat, the gate's side), fighting his seatbelt; Little G leaning out of the back window */
function crew(ctx, q, z, waiting) {
  const cast = ctx.cast, a = world.at(44.5, z);
  const tug = Math.sin(q.t * 4.2);
  const bray = { x: a.x - 0.4, y: a.y + 0.66, z: a.z + 0.12, heading: waiting ? -0.35 : 0, hips: true, upright: 0.05 };
  cast.setActor(B, STORY_CAST.Brayden, { ...bray, reach: waiting ? [ // the belt: from over his shoulder across to the buckle, and again
    { x: a.x - 0.34 + tug * 0.18, y: a.y + 0.98 - tug * 0.2, z: a.z + 0.42 },
    { x: a.x - 0.62, y: a.y + 1.22 + tug * 0.08, z: a.z + 0.24, left: true }] : null }, 'sit');
  const lg = { x: a.x - 0.84, y: a.y + 0.98, z: a.z - 0.72, heading: -Math.PI / 2, hips: true, upright: 0.35 };
  cast.setActor(G, STORY_CAST['Little G'], { ...lg, reach: waiting ? [ // beckoning
    { x: a.x - 1.35, y: a.y + 1.55 + Math.max(0, tug) * 0.25, z: a.z - 0.95 - tug * 0.15 }] : null }, 'sit');
}
function clearCar(ctx) { for (const k of [B, G]) ctx.cast.setActor(k, null, null); }

/** A step's `run`: js/missions.js calls start, then update (true: the step is done) and camera every frame, then stop */
export function breakout(name, lines = null) {
  const scene = SCENES[name], q = { lines };
  let ctx = null, on = false;
  return {
    name, q,
    /** While it is on: no shooting, talking or getting into cars */
    start(c) {
      ctx = c; on = true;
      world ||= makeWorld(c);
      Object.assign(q, { t: 0, lt: 0, k: -1, done: false, leg: 0 });
      scene.start(ctx, q);
    },
    update(dt) {
      if (!on) return false;
      const cut = ctx.cutting();
      q.t += dt; q.lt += dt;
      if (cut && cut.k !== q.k) { q.k = cut.k; q.lt = 0; }
      const over = scene.update(ctx, q, dt) === true || (q.done && !cut);
      if (over) q.done = true;
      return over;
    },
    camera(cut) { return on && ctx.cameraSystem ? scene.camera(ctx, q, cut) : false; },
    stop(next = false) { if (on) { on = false; scene.stop(ctx, q, next); } }
  };
}
