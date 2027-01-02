// js/story/breakout.js: the scenes of mission 6, "Breakout" (docs/story/SCRIPT_2026.md, "What everybody is doing"): Callum mops with the
// phone hidden at his ear while guards smoke and shine torches, Snake folds a sheet before he turns round, Brayden is still doing
// up his seatbelt. A step's `run` (js/missions.js) is one of these; the sneaking rules are js/story/sneak.js.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { QUALITY } from '../quality.js';
import { STORY_CAST } from '../people.js';
import { createSneak, hitAt } from './sneak.js';
import { giveProp, act } from './props.js';
import { onEar } from './rat-kit.js';

const ME = 'cut_You', G = 'cut_Little G', B = 'cut_Brayden', S = 'cut_Snake';
let world = null; // the things shared by the steps: made with the first one

/** A cheap film light on an actor: their own copy of their materials, glowing a little by their own colours (0 puts it back) */
function fill(cast, key, k) {
  const a = cast.actor(key);
  if (!a || (a.fillK || 0) === k) return;
  a.fillK = k;
  a.root.traverse((o) => {
    if (!o.isMesh || !o.material?.emissive) return;
    if (/hair|curl|opacity|lash|brow/i.test(`${o.name} ${o.material.name} ${o.parent?.name}`)) return; // (hair cards burn out white: they stay as they are)
    if (!o.userData.unlit) { o.userData.unlit = o.material; o.userData.lit = o.material.clone(); }
    const m = o.userData.lit;
    m.emissiveNode = null; // (at night js/people.js lays its own faint fill over the top, which would hide this one)
    m.emissiveMap = m.map; m.emissive.copy(m.color).multiplyScalar(k); m.emissive.g *= 0.9; m.emissive.b *= 0.76; // (lamp warm; tinted as the material is: black hair stays black) m.needsUpdate = true;
    o.material = k ? m : o.userData.unlit;
  });
}
/** A round soft glow, for pools of light and steam */
function soft() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i <= 8; i++) r.addColorStop(i / 8, `rgba(255,255,255,${((1 - i / 8) ** 2).toFixed(3)})`);
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
/** Painted light (no real lamps): pools on walls and floor, lamp lenses and steam. The pools are one mesh. */
function dress(scene, at) {
  const tex = soft(), root = new THREE.Group(), steam = [], flats = [], col = new THREE.Color();
  const add = (o) => new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, ...o });
  const pool = (color, opacity, w, h, x, z, up, ry = 0, flat = false) => {
    const g = new THREE.PlaneGeometry(w, h);
    if (flat) g.rotateX(-Math.PI / 2);
    const p = at(x, z, up); g.rotateY(ry).translate(p.x, p.y, p.z);
    col.set(color).multiplyScalar(opacity);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => [col.r, col.g, col.b]).flat(), 3));
    flats.push(g);
  };
  const block = (color, w, h, d, x, z, up, basic = false) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new (basic ? THREE.MeshBasicNodeMaterial : THREE.MeshLambertNodeMaterial)({ color }));
    m.position.copy(at(x, z, up)); root.add(m);
  };
  // the floodlight on D Division's wall behind the phone call
  pool(0xfff0c8, 0.62, 12, 9, -17.8, -20.5, 2.2, Math.PI / 2); pool(0xfff0c8, 0.26, 10, 10, -15.5, -20.5, 0.1, 0, true);
  block(0xfff6dc, 0.2, 0.18, 0.5, -17.8, -20.5, 3.9, true);
  // the laundry's warm lamps
  for (const x of [15, 20, 25]) { pool(0xffb860, 0.22, 4.5, 4.5, x, 11, 0.12, 0, true); pool(0xffb860, 0.14, 4, 3, x, 19.52, 2.6); pool(0xffb860, 0.12, 4, 3, x, 2.48, 2.6); }
  // a street lamp over the getaway car
  block(0x2a2f35, 0.14, 4.4, 0.14, 47.2, 12.8, 2.2); block(0xfff1c8, 0.55, 0.16, 0.35, 46.8, 12.6, 4.4, true);
  pool(0xffdc9a, 0.55, 8, 8, 44.3, 10.3, 0.1, 0, true); pool(0xffdc9a, 0.2, 2.2, 2.2, 46.7, 12.5, 4.35, -Math.PI / 4);
  root.add(new THREE.Mesh(mergeGeometries(flats), add({ vertexColors: true })));
  for (let i = 0; i < (QUALITY === 'low' ? 4 : 10); i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), add({ color: 0xe6e0d4, opacity: 0.1 }));
    m.position.copy(at(14 + (i % 5) * 2.4, i < 5 ? 17.2 : 3.8, 1.8)); m.userData.p = i * 0.37; root.add(m); steam.push(m);
  }
  scene.add(root);
  const low = at(14, 4, 1.7).y;
  return { root, tick(t, cam) { for (const m of steam) { const k = (t * 0.25 + m.userData.p) % 1; m.position.y = low + k * 1.6; m.scale.setScalar(0.6 + k); m.material.opacity = 0.12 * Math.sin(k * Math.PI); m.lookAt(cam.position); } } };
}
/** No toast, skip-mission button or speed box over the picture while sneaking and filming */
const clean = (yes, film = false) => { document.body.classList.toggle('r6-clean', yes); document.body.classList.toggle('r6-film', yes && film); };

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
  // Soft folds in the hanging cloth, with both top corners pinned.
  const vertices = sheet.geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i);
    vertices.setY(i, y - 0.08 * (1 - 4 * x * x));
    vertices.setZ(i, 0.045 * Math.sin(18 * x) * (0.6 - y));
  }
  sheet.geometry.computeVertexNormals();
  mop.visible = sheet.visible = false;
  scene.add(mop, sheet);
  const lights = dress(scene, at);
  const style = document.createElement('style'); style.textContent = 'body.r6-clean :is(#potato-hint, .gm-skipjob, #hud-cluster, .gp-speedo, .gp-prompt, .gp-horn) { display: none !important; }'
    + ' body.r6-film :is(.hud, .gm-objective, .gm-money, .gm-pointer, .gp-weapon, #minimap-card, #touch-controls, .mu-touch) { visibility: hidden !important; }'; document.head.append(style);
  return { P, C, at, gy, mop, sheet, lights, sneak: createSneak({ ...ctx, pentridge: P }), car: null };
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
  // ---- the phone call: Callum pushes a mop with one hand and holds the phone to his ear with the other, a look round for
  // the guards now and then; one walks past behind him with a torch, another stands watch
  phone: {
    start(ctx, q) {
      const W = world;
      q.me = { ...W.at(-14.5, -20), heading: 1.9 };
      movePlayer(ctx, q.me, q.me.heading);
      ctx.gameplay?.equip?.('fists');
      W.mop.visible = true;
      ctx.cut(q.lines, () => { q.done = true; });
    },
    update(ctx, q, dt) {
      const W = world, cast = ctx.cast, o = q.me;
      if (q.t > 0.1 && !q.hidden) { hideMe(ctx, true); q.hidden = true; }
      // a look over his shoulder every seven seconds, eased there and back
      const c = (q.t + 3) % 7, k = Math.max(0, Math.min(1, c / 0.5, (1.9 - c) / 0.6)), glance = k * k * (3 - 2 * k);
      // the right hand holds the phone at his ear (the pose every scene uses: rat-kit.js onEar), the left pushes the mop to and fro
      const sway = Math.sin(q.t * 1.9), me = { cast, key: () => ME, person: () => ({ x: o.x, y: o.y, z: o.z, h: o.heading }) };
      const ear = (q.ear ||= onEar('Callum'))(q.t, me);
      act(cast, ME, cast.playerModel, { ...o, reach: [ear, { ...by(o, 0.36 + sway * 0.06, -0.17, 1.06), left: true }].filter(Boolean), tilt: { roll: 0.14, yaw: glance * 0.16 * (Math.floor((q.t + 3) / 7) % 2 ? -1 : 1), phone: 'right' } }, 'idle');
      fill(cast, ME, 0.3); fill(cast, 'r6_walker', 0.2); fill(cast, 'r6_smoker', 0.2);
      // the mop: up through the left fist, its head on the ground ahead, sliding with the push
      cast.setHand(ME, 'left', 'fist'); cast.setHand(ME, 'right', 'phone');
      const hl = new THREE.Vector3(o.x, o.y + 1, o.z);
      cast.handPos(ME, true, hl);
      const e = by(o, 0.86 + sway * 0.2, -0.27, 0.05), end = new THREE.Vector3(e.x, e.y, e.z), dir = hl.clone().sub(end), long = dir.length() + 0.3;
      dir.normalize();
      W.mop.children[0].scale.y = long / 1.5;
      W.mop.position.copy(end);
      W.mop.children[0].quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      W.mop.children[1].rotation.y = o.heading;
      // one guard strolls by behind him, torch swinging; one stands further off, torch in hand (no hand going up to his face: it read as scratching)
      const walk = Math.min(1, q.t / 22), a = W.at(-16.7, -24), b = W.at(-16.7, -16);
      const g = { x: a.x + (b.x - a.x) * walk, y: a.y, z: a.z + (b.z - a.z) * walk, heading: face(a, b) };
      act(cast, 'r6_walker', 'Police_Male_01', { ...g, speed: walk < 1 ? 0.5 : 0, reach: [by(g, 0.45, 0.2 + Math.sin(q.t * 1.7) * 0.35, 1.1)] }, 'idle');
      giveProp('r6_walker', 'torch');
      const s = { ...W.at(-16.4, -20.9), heading: 1.1 };
      act(cast, 'r6_smoker', 'Police_Male_03', { ...s, reach: [by(s, 0.42, 0.24, 1.05 + Math.sin(q.t * 0.6) * 0.03)] }, 'idle');
      giveProp('r6_smoker', 'torch');
      if (ctx.cutting()) talk(ctx, q.lines, ctx.cutting().k, q.lt, () => 'Little G');
    },
    camera(ctx, q, cut) {
      const o = q.me, k = cut ? cut.k : q.lines.length - 1, drift = Math.min(1, q.lt / 6);
      const shot = [0, 1, 2, 1, 0, 2, 2][k] ?? 0;
      const E = [[1.7, -0.75, 1.6], [2.6, 1.9, 1.95], [1.05, 0.55, 1.66]][shot], L = [[0.1, 0, 1.3], [0.1, -0.2, 0.9], [0.02, 0.06, 1.5]][shot];
      const e = by(o, E[0] - drift * 0.2, E[1], E[2]), l = by(o, L[0], L[1], L[2]);
      return shoot(ctx, new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(l.x, l.y, l.z));
    },
    stop(ctx) {
      world.mop.visible = false;
      ctx.cast.setHand(ME, 'left', null); ctx.cast.setHand(ME, 'right', null); giveProp('r6_walker', null); giveProp('r6_smoker', null); giveProp('r6_smoker', null, 'left');
      for (const k of [ME, 'r6_walker', 'r6_smoker']) act(ctx.cast, k, null, null);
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
      q.phase = 'in'; q.pt = 0; q.s0 = null;
      q.snake = { ...W.at(18.6, 14.6), heading: 0 };
      q.me = { ...W.at(13.6, 10.6), heading: Math.PI / 2 };
      movePlayer(ctx, { x: q.me.x + 1, z: q.me.z }, Math.PI / 2);
      hideMe(ctx, true);
      W.sheet.visible = true;
    },
    update(ctx, q, dt) {
      const W = world, cast = ctx.cast, s = q.snake, m = q.me;
      q.pt += dt;
      const stop = W.at(17.32, 13.42);
      let speed = 0, fall = 0, mReach = null, sReach = null, bow = 0, stagger = 0;
      if (q.phase === 'in') {
        const d = Math.hypot(stop.x - m.x, stop.z - m.z), v = Math.min(d, 1.6 * dt);
        if (d > 0.05) { m.heading = face(m, stop); m.x += (stop.x - m.x) / d * v; m.z += (stop.z - m.z) / d * v; speed = 1.6; } else m.heading = face(m, s);
        if (q.pt > 3) { q.phase = 'talk'; q.pt = 0; ctx.cut(q.lines, () => { q.phase = 'shove'; q.pt = 0; }); }
      }
      // hands together and apart, a fold at a time
      const fold = 0.5 + 0.5 * Math.sin(q.t * 3.2);
      const turned = q.phase === 'talk' || q.phase === 'shove';
      if (turned && !q.s0) { // he turns round as he speaks, the sheet still in his hands
        const want = face(s, m), d = Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading));
        s.heading += Math.max(-2.4 * dt, Math.min(2.4 * dt, d));
        m.heading = face(m, s);
      }
      if (q.phase !== 'shove') {
        const span = 0.14 + fold * 0.34, h = 1.18 + fold * 0.12;
        sReach = [by(s, 0.42, span, h), { ...by(s, 0.42, -span, h), left: true }];
        q.span = span; q.height = h;
        const c = by(s, 0.45, 0, h - 0.33);
        W.sheet.position.set(c.x, c.y, c.z); W.sheet.rotation.set(0, s.heading, 0); W.sheet.scale.set(span * 2, 0.66, 1);
      } else {
        // the shove: the sheet goes over Snake's head, two hands on his chest, Callum's weight behind them; Snake staggers back and over
        const t = q.pt, ease = (a, b) => { const v = Math.max(0, Math.min(1, (t - a) / (b - a))); return v * v * (3 - 2 * v); };
        q.s0 ||= { x: s.x, z: s.z };
        const k = ease(0.25, 0.72);
        const back = ease(0.59, 0.95) * 0.38 + ease(0.91, 1.35) * 0.27;
        s.x = q.s0.x - Math.sin(s.heading) * back; s.z = q.s0.z - Math.cos(s.heading) * back;
        stagger = t > 0.6 && t < 1.1 ? 1.2 : 0;
        fall = ease(0.92, 1.55);
        const brace = ease(0, 0.48) * (1 - ease(0.7, 1.18));
        s.bow = 0.13 * brace;
        const push = ease(0.15, 0.5) * (1 - ease(0.78, 1.08));
        if (t < 1.05) {
          const want = by(s, 0.62 - 0.14 * ease(0.45, 0.75), 0, 0);
          const distance = Math.hypot(want.x - m.x, want.z - m.z);
          const stride = Math.min(distance, 2.8 * dt);
          if (distance > 0.001) {
            m.x += (want.x - m.x) * stride / distance;
            m.z += (want.z - m.z) * stride / distance;
            speed = stride / Math.max(dt, 0.001);
          }
        }
        bow = 0.32 * ease(0.3, 0.65) * (1 - ease(1.2, 1.6));
        if (push) mReach = [-1, 1].map(side => ({
          ...by(s, 0.17, side * 0.13, 1.32), left: side > 0, w: push
        }));
        // Follow the same backward rotation and root lift as the actor in people.js.
        const angle = fall * Math.PI / 2, sin = Math.sin(angle), cos = Math.cos(angle);
        const lift = Math.sin(fall * Math.PI) * 0.15 + fall * 0.2;
        const release = ease(0.25, 0.78);
        sReach = [1, -1].map(side => ({
          ...by(s, 0.42 - 0.22 * release - 1.25 * sin,
            side * (q.span + (0.46 - q.span) * release),
            lift + (q.height + (1.5 - q.height) * release) * cos),
          left: side < 0, w: 1 - ease(0.96, 1.46)
        }));
        const sheet = by(s, 0.45 - 0.21 * k - 1.32 * sin, 0,
          lift + (q.height - 0.33 + (1.65 - q.height) * k) * cos + 0.14 * sin);
        W.sheet.position.copy(sheet);
        W.sheet.rotation.set(-angle, s.heading, 0.09 * Math.sin(Math.PI * k), 'YXZ');
        W.sheet.scale.set(q.span * 2 * (1 - k) + 0.92 * k, 0.66 + 0.28 * k, 1);
        if (t > 1.6) { const to = W.at(22, 12.4), d = Math.hypot(to.x - m.x, to.z - m.z) || 1; m.heading = face(m, to); m.x += (to.x - m.x) / d * 3.6 * dt; m.z += (to.z - m.z) / d * 3.6 * dt; speed = 3.6; mReach = null; bow = 0; }
        if (t > 2.8) { W.fallen = { ...s, fall: 1, bow: 0 }; movePlayer(ctx, m, face(m, W.at(29, 13))); return true; }
      }
      m.y = ctx.controllerManager.getGroundHeight(m.x, m.z, 'person');
      act(cast, ME, cast.playerModel, { ...m, speed, bow, reach: mReach }, 'idle');
      act(cast, S, STORY_CAST.Snake, { ...s, fall, speed: stagger, reach: sReach }, 'idle');
      fill(cast, ME, 0.42); fill(cast, S, 0.36);
      if (ctx.cutting()) talk(ctx, q.lines, ctx.cutting().k, q.lt, (w) => (w === 'Snake' ? 'You' : 'Snake'));
    },
    camera(ctx, q, cut) {
      const W = world, s = q.snake, m = q.me;
      let e, l;
      if (q.phase === 'in') { e = W.at(17, 12.3 - Math.min(0.5, q.pt * 0.2), 1.75); l = W.at(18.5, 14.7, 1.05); }
      else if (q.phase === 'talk' && cut?.k === 0) { e = by(s, 1.25, 0.45, 1.66); l = by(s, 0, 0, 1.45); }
      else if (q.phase === 'talk') { e = by(m, 1.15, -0.55, 1.7); l = by(m, 0, 0, 1.48); }
      else { e = W.at(18.9, 11.7, 1.7); l = W.at(18.35, 14.6, 1.05);
        const follow = Math.min(1, Math.max(0, (q.pt - 0.55) / 1.05));
        l.x += 0.86 * follow; l.z += 0.64 * follow; l.y -= 0.41 * follow; }
      return shoot(ctx, new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(l.x, l.y, l.z));
    },
    stop(ctx, q, next) {
      act(ctx.cast, ME, null, null);
      if (!next) clearLaundry(ctx);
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
      putCar(ctx, 10, true);
      ctx.cast.preload?.([STORY_CAST['Little G'], STORY_CAST.Brayden]);
    },
    update(ctx, q) {
      // Keep the same actor during the playable run, including a look back.
      if (world.fallen) {
        act(ctx.cast, S, STORY_CAST.Snake, world.fallen, 'idle');
        fill(ctx.cast, S, 0.36);
      }
      crew(ctx, q, 10, true);
      const p = ctx.controllerManager.entities.person.position;
      return p.x - world.C.x > 36.5 && Math.abs(p.z - world.C.z - 10) < 3;
    },
    camera(ctx) { return clearCamera(ctx); },
    stop(ctx, q, next) { clearLaundry(ctx); if (!next) clearCar(ctx); }
  },
  // ---- the car: their lines, everybody in, and away south
  car: {
    start(ctx, q) {
      const W = world;
      W.P.setGate('east', true, true);
      putCar(ctx, 10, true);
      q.phase = 'talk'; q.pt = 0; q.gone = 0;
      q.me = { ...W.at(40.2, 8.4), heading: 0.9 };
      movePlayer(ctx, W.at(33, 10), Math.PI / 2);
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
        const go = Math.max(0, q.pt - 0.6); // (up to 11 m/s, down the lane and round the corner to the road)
        q.gone = Math.min(LANE_END, go < 2.1 ? go * go * 2.6 : 11.5 + (go - 2.1) * 11);
        putCar(ctx, lane(q.gone));
        if (q.gone >= LANE_END) return true;
      }
      fill(cast, ME, 0.45);
      if (show) { m.y = ctx.controllerManager.getGroundHeight(m.x, m.z, 'person'); act(cast, ME, cast.playerModel, { ...m, speed }, 'idle'); }
      else act(cast, ME, null, null);
      crew(ctx, q, lane(q.gone || 0), q.phase !== 'away');
      if (ctx.cutting()) talk(ctx, q.lines, ctx.cutting().k, q.lt, () => 'You');
    },
    camera(ctx, q, cut) {
      const W = world;
      let e, l;
      if (q.phase === 'talk' && !(cut?.k > 0)) { e = W.at(42.95, 10.45, 1.3); l = W.at(44.1, 10.12, 0.98); } // Brayden and his belt
      else if (q.phase === 'talk') { e = W.at(42.6, 8.85, 1.42); l = W.at(43.85, 9.3, 1.08); } // Little G out of the window
      else if (q.phase === 'in') { e = W.at(39.6, 3.6, 2.4); l = W.at(44.5, 10, 1); }
      else { const c = lane(q.gone); e = q.gone < 17 ? W.at(41.8, 3.4, 2.6) : W.at(29, 45.5, 2.1); l = W.at(c.x, c.z, 0.9); } // (off down the lane, then from the corner as it comes round and past)
      return shoot(ctx, e, l);
    },
    stop(ctx, q) {
      act(ctx.cast, ME, null, null);
      ctx.cast.setConversation?.(null);
      hideMe(ctx, false);
      clearCar(ctx);
      if (q.done) { // passed: the player has the car, pointed at the city, for what comes next
        const c = lane(LANE_END), a = world.at(c.x, c.z);
        Promise.resolve(ctx.gameplay?.boardCar?.('comodo', a.x, a.z, c.h)).catch(() => {});
      }
    }
  }
};

function clearLaundry(ctx) {
  world.fallen = null;
  world.sheet.visible = false;
  fill(ctx.cast, S, 0);
  act(ctx.cast, S, null, null);
}

// the way out, `s` metres from the gate: down the lane by the east wall, round the corner to the right, along the south wall to
// Poplar Road (the only road there is: straight on is the park)
const LANE_END = 53, TURN = 4.5;
function lane(s) {
  if (s < 26) return { x: 44.5, z: 10 + s, h: 0 };
  const a = Math.min(Math.PI / 2, (s - 26) / TURN), on = Math.max(0, s - 26 - TURN * Math.PI / 2);
  return { x: 44.5 - TURN * (1 - Math.cos(a)) - on, z: 36 + TURN * Math.sin(a), h: -a };
}
function putCar(ctx, c, fresh = false) {
  if (typeof c === 'number') c = { x: 44.5, z: c, h: 0 };
  const a = world.at(c.x, c.z);
  world.car = a;
  const place = fresh ? ctx.gameplay?.placeMissionCar : ctx.gameplay?.placeCar;
  Promise.resolve(place?.call(ctx.gameplay, 'comodo', a.x, a.z, c.h)).catch((err) => console.warn('[Breakout] mission car placement failed', err));
}
/** Brayden at the wheel (the right-hand seat, the gate's side), fighting his seatbelt; Little G leaning out of the back window */
function crew(ctx, q, c, waiting) {
  if (typeof c === 'number') c = { x: 44.5, z: c, h: 0 };
  const cast = ctx.cast, a = world.at(c.x, c.z), C = Math.cos(c.h), N = Math.sin(c.h);
  const inCar = (dx, dy, dz) => ({ x: a.x + dx * C + dz * N, y: a.y + dy, z: a.z - dx * N + dz * C });
  const tug = Math.sin(q.t * 2.2);
  const bray = { ...inCar(-0.4, 0.45, 0.12), heading: waiting ? -0.75 : c.h, hips: true, upright: 0.05 };
  act(cast, B, STORY_CAST.Brayden, { ...bray, reach: waiting ? [ // the belt: from beside his shoulder down to the buckle at his hip, and again, always in front of his chest
    by(bray, 0.36 - Math.abs(tug) * 0.04, 0.2 - tug * 0.06, 0.28 - tug * 0.13),
    { ...by(bray, 0.34, -0.2, 0.3 + tug * 0.1), left: true }] : null }, 'sit');
  // (sat on the back seat, hips at the driver's height, turned to the window and leaning his shoulders out over the sill; the knees
  // stay inside the door. Driving off he sits back)
  const lg = { ...inCar(-0.52, 0.53, -0.72), heading: waiting ? -1.15 : c.h - 0.3, hips: true, upright: waiting ? 0.5 : 0.08 };
  fill(cast, B, 0.6); fill(cast, G, 0.75);
  shins(cast, B, false); shins(cast, G, false);
  giveProp(G, waiting ? 'vape' : null, 'left');
  const sill = { ...inCar(-0.93, 1.02, -0.3), left: true };
  act(cast, G, STORY_CAST['Little G'], { ...lg, reach: waiting ? [ // beckoning straight out of the window, elbow bent, clear of his face and of the panel behind the window
    { x: a.x - 1.36 + tug * 0.07, y: a.y + 1.2 + tug * 0.08, z: a.z - 0.8 }, sill] : [sill] }, 'sit');
}
/** The people in the car have no floor under them: their shins and feet are put away, not left hanging out underneath */
function shins(cast, key, show) {
  const a = cast.actor(key);
  a?.root.traverse((o) => { if (o.isBone && /(Calf|(Left|Right)Leg)$/.test(o.name)) o.scale.setScalar(show ? 1 : 0.001); });
}
function clearCar(ctx) { giveProp(G, null, 'left'); for (const k of [B, G]) shins(ctx.cast, k, true); for (const k of [B, G]) act(ctx.cast, k, null, null); }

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
      if (name === 'sneak' || name === 'snake') ctx.cast.preload?.([STORY_CAST.Snake]);
      world.lights.root.visible = true;
      Object.assign(q, { t: 0, lt: 0, k: -1, done: false, leg: 0, hidden: false });
      scene.start(ctx, q);
    },
    update(dt) {
      if (!on) return false;
      const cut = ctx.cutting();
      q.t += dt; q.lt += dt;
      if (cut && cut.k !== q.k) { q.k = cut.k; q.lt = 0; }
      clean(true, name !== 'sneak' && name !== 'gate'); // (every step of this job is a scene or the sneak)
      world.lights.tick(q.t, ctx.cameraSystem.camera);
      const over = scene.update(ctx, q, dt) === true || (q.done && !cut);
      if (over) q.done = true;
      return over;
    },
    camera(cut) { return on && ctx.cameraSystem ? scene.camera(ctx, q, cut) : false; },
    stop(next = false) {
      if (!on) return;
      on = false;
      scene.stop(ctx, q, next);
      for (const k of [ME, S, B, G, 'r6_walker', 'r6_smoker']) fill(ctx.cast, k, 0);
      if (!next) { clean(false); world.lights.root.visible = false; }
    }
  };
}
