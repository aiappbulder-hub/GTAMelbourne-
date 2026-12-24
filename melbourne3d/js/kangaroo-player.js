// js/kangaroo-player.js: Easter egg. After Big Kev's job (Z1) a half-eaten bread roll lies by Flinders Street Station; eat it and
// you are a 4 m red kangaroo, and Kirra's rangers come after you with tranquilliser darts. No money, story, wanted or save changes.
// The player entity stays the thing the game follows (camera, traffic, rangers): this moves it (controllers.beast) and draws
// the kangaroo there. Everything but the roll is made on first use.
import * as THREE from 'three/webgpu';
import { createKangaroo } from './kangaroo.js';
import { createPursuer } from './pursuit.js';
import { createGps } from './gps.js';
import { polygonContains } from './building-collision.js';
import { GEO } from './melbourne-geodata.js';
import { STORY_CAST } from './people.js';

export const CONFIG = {
  scale: 2.3, bound: 2.2, speed: 18, accel: 14, gravity: 20, jump: 8, radius: 1.1,
  roll: { x: 13, z: 262 }, reach: 3.2, // where Kev dozed off
  wake: { x: 118, z: 268, heading: -1.6 }, // grass by the Yarra, near Federation Square
  darts: 5, dartSpeed: 24, dartEvery: 2.6, dartRange: 40, slow: 0.09, dartHit: 1.2,
  rangersAfter: 10, secondAfter: 14, rangers: 3, stopGap: 18, spawnBack: 90,
  kickReach: 6.5, kickEvery: 0.7, kickSpeed: 16, littleGAfter: 20
};
const HINT_KEY = 'gm-roll-hint';
const LINES = {
  start: 'Kirra: Tell me you did not eat the roll. You ate the roll.',
  rangers: 'Kirra: Ranger here. Nobody panic. Especially not the four metre one.',
  second: 'Kirra: I brought a mate. He has been waiting his whole career for this.',
  third: 'Kirra: Third ute. Parks Victoria has no other plans today.',
  hit: ['Kirra: Got you. That is for the roll.', 'Kirra: Two. You are doing beautifully. Stand still.', 'Kirra: Three. Most roos would be napping. Show-off.', 'Kirra: Four. I can see your knees going, champ.'],
  woozy: 'Kirra: There we go. Nighty night, you big unit.',
  wake: 'Kirra: Morning. You slept on council grass and ate a stranger\'s roll. We will not be discussing it.',
  back: 'Kirra: Oh, you are a person again. I had paperwork and everything.',
  littleG: 'Little G: Bro. There\'s a kangaroo on the news. It\'s got your haircut.'
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const WATER = GEO.water.flatMap((w) => w.rings).map((r) => ({ r, box: r.reduce((b, v, i) => { const k = i % 2; b[k] = Math.min(b[k], v); b[k + 2] = Math.max(b[k + 2], v); return b; }, [Infinity, Infinity, -Infinity, -Infinity]) }));
function wet(x, z) {
  let inside = false;
  for (const { r, box } of WATER) {
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}

function makeRoll() {
  const g = new THREE.Group(), mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, emissive: c, emissiveIntensity: 0.18 });
  const crust = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 12, 0.9, Math.PI * 2 - 1.8), mat(0xc4832f)); // (the gap is the bite)
  crust.scale.set(1, 0.6, 0.8); crust.position.y = 0.19;
  const crumb = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 10), mat(0xf1ddaa));
  crumb.scale.set(0.95, 0.55, 0.75); crumb.position.y = 0.19;
  g.add(crust, crumb);
  g.scale.setScalar(1.5);
  return g;
}

export function createKangarooPlayer({ scene, controllerManager: cm, cameraSystem, trafficSystem, missionSystem, wanted = null, knockdown = null, cast = null, voices = null, mapSystem = null, teleportTo, getAudio = () => null }) {
  let active = false, phase = 'off', t = 0, phaseT = 0, built = null;
  let speed = 0, vy = 0, air = 0, darts = 0, kickAt = -9, fireAt = 0, rang = false, hintT = 0, subT = 0, last = { x: 0, z: 0 };
  let roll = null, rollT = 0, done = false, checkT = 0;
  const flying = [], rangers = [];
  const person = () => cm.entities.person;

  // --- world ------------------------------------------------------------------------------------------------------------
  const deck = (x, z, y) => { for (const f of cm.extraGround || []) { const g = f(x, z, 'person', y); if (g !== null && g !== undefined) return g; } return null; };
  const groundAt = (x, z, y) => cm.getGroundHeight(x, z, 'person', y);
  /** A building (anything tall and solid) or the river at (x, z) for something whose feet are at y */
  function blocked(x, z, y) {
    for (const c of cm.nearColliders(x, z, 2)) {
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ || c.maxY < y + 1.6 || (c.minY ?? -99) > y + 3) continue;
      if (c.polygon) { if (polygonContains(c.polygon, x, z)) return true; continue; }
      if (c.obb) { const o = c.obb, dx = x - o.cx, dz = z - o.cz; if (Math.abs(dx * o.cs - dz * o.sn) > o.hx || Math.abs(dx * o.sn + dz * o.cs) > o.hz) continue; }
      return true;
    }
    return wet(x, z) && deck(x, z, y) === null;
  }
  const fits = (x, z, y) => { const r = CONFIG.radius; return !blocked(x, z, y) && !blocked(x + r, z, y) && !blocked(x - r, z, y) && !blocked(x, z + r, y) && !blocked(x, z - r, y); };

  // --- the screen ---------------------------------------------------------------------------------------------------------
  let ui = null;
  function makeUi() {
    const css = document.createElement('style');
    css.textContent = `.roo-ui{position:fixed;z-index:45;font:800 14px Inter,sans-serif;color:#fff;pointer-events:none}
.roo-darts{left:50%;top:64px;transform:translateX(-50%);background:rgba(10,12,16,.7);padding:5px 12px;border-radius:999px;letter-spacing:.08em}
.roo-sub{left:50%;bottom:22px;transform:translateX(-50%);width:max-content;max-width:min(560px,52vw);text-align:center;text-shadow:0 1px 3px #000,0 0 8px #000}
.roo-btn{pointer-events:auto;border:2px solid rgba(255,255,255,.7);background:rgba(10,12,16,.65);touch-action:none;cursor:pointer}
.roo-back{right:14px;top:118px;white-space:nowrap;padding:8px 14px;border-radius:999px}
.roo-kick{right:22px;bottom:108px;width:74px;height:74px;border-radius:50%;display:none}
body.touch-enabled .roo-kick{display:block}
.roo-btn[hidden]{display:none!important}
.roo-fade{inset:0;background:#000;opacity:0;transition:opacity .9s;z-index:60}
@media (orientation:portrait){body.touch-enabled .roo-kick{bottom:210px}.roo-sub{bottom:300px;max-width:86vw}}`;
    document.head.append(css);
    const el = (cls, tag = 'div', text = '') => { const e = document.createElement(tag); e.className = `roo-ui ${cls}`; e.textContent = text; e.hidden = true; document.body.append(e); return e; };
    ui = { darts: el('roo-darts'), sub: el('roo-sub'), back: el('roo-btn roo-back', 'button', 'Change back (C)'), kick: el('roo-btn roo-kick', 'button', 'KICK'), fade: el('roo-fade') };
    ui.fade.hidden = false;
    ui.back.addEventListener('click', () => end('back'));
    ui.kick.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); kick(); });
  }
  function say(text, secs = 5) { if (!ui) makeUi(); ui.sub.textContent = text; ui.sub.hidden = !text; subT = secs; }
  window.addEventListener('keydown', (e) => { if (active && e.code === 'KeyC' && !e.repeat) end('back'); });
  window.addEventListener('pointerdown', (e) => { if (active && e.pointerType === 'mouse' && e.button === 0 && e.target?.tagName === 'CANVAS') kick(); });

  // --- the kangaroo -----------------------------------------------------------------------------------------------------
  function build() {
    if (built) return built;
    const roo = createKangaroo({ scene, scale: CONFIG.scale, bound: CONFIG.bound });
    const puffMat = new THREE.MeshBasicNodeMaterial({ color: 0xe8ddc8, transparent: true, opacity: 0, depthWrite: false }), ball = new THREE.SphereGeometry(0.5, 10, 8);
    const puff = new THREE.Group();
    for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(ball, puffMat); m.userData.d = new THREE.Vector3(Math.cos(i * 2.4), (i % 5) * 0.45, Math.sin(i * 2.4)); puff.add(m); }
    puff.visible = false; scene.add(puff);
    const dartGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.3, 6).rotateX(Math.PI / 2), dartMat = new THREE.MeshBasicNodeMaterial({ color: 0xff3b1f }), tipMat = new THREE.MeshBasicNodeMaterial({ color: 0xffe14a });
    const tipGeo = new THREE.SphereGeometry(0.26, 8, 6);
    const dart = () => { const m = new THREE.Mesh(dartGeo, dartMat), tip = new THREE.Mesh(tipGeo, tipMat); tip.position.z = -0.7; m.add(tip); scene.add(m); return m; };
    built = { roo, puff, puffMat, dart };
    return built;
  }
  let puffT = 0;
  function poof() { const p = person().position; built.puff.position.set(p.x, p.y + 0.4, p.z); built.puff.visible = true; puffT = 0.9; }
  function stepPuff(dt) {
    if (!built?.puff.visible) return;
    puffT -= dt;
    const u = clamp(1 - puffT / 0.9, 0, 1);
    for (const m of built.puff.children) { m.position.copy(m.userData.d).multiplyScalar(0.4 + u * 2.4); m.scale.setScalar(0.8 + u * 1.6); }
    built.puffMat.opacity = 0.6 * (1 - u);
    if (puffT <= 0) built.puff.visible = false;
  }

  const eligible = () => !!missionSystem && missionSystem.openState(missionSystem.missions.findIndex((m) => m.id === 'Z1')) === 'done';
  /** What the game's prompt shows (gameplay.js), or null */
  function offer() {
    if (active || !done || !roll?.visible || cm.activeMode !== 'person' || missionSystem.onJob || missionSystem.busy || wanted?.stars > 0) return null;
    const p = person().position;
    return Math.hypot(p.x - CONFIG.roll.x, p.z - CONFIG.roll.z) < CONFIG.reach ? { label: 'Eat Kev\'s bread roll', run: eat } : null;
  }
  function eat() {
    if (!offer()) return false;
    build();
    if (!ui) makeUi();
    const p = person(), roo = built.roo;
    localStorage.setItem(HINT_KEY, '1');
    active = true; phase = 'on'; t = 0; phaseT = 0; speed = 0; vy = 0; air = 0; darts = 0; kickAt = -9; fireAt = 0; rang = false;
    if (!fits(p.position.x, p.position.z, p.position.y)) { p.position.x = CONFIG.roll.x; p.position.z = CONFIG.roll.z; }
    p.airborne = false; p.speed = 0; p.ghost = true; p.move = null;
    cm.beast = drive;
    last = { x: p.position.x, z: p.position.z };
    roo.pos.copy(p.position); roo.heading = p.heading;
    roo.setState('idle', { instant: true }); roo.setVisible(true);
    roo.group.scale.setScalar(CONFIG.scale * 0.25);
    if (p.mesh) p.mesh.visible = false;
    ui.back.hidden = ui.kick.hidden = ui.darts.hidden = false;
    ui.darts.textContent = `DARTS 0 / ${CONFIG.darts}`;
    document.body.classList.add('roo-on');
    roll.visible = false;
    poof(); say(LINES.start);
    return true;
  }
  /** Back to a person. why: 'back' (button), 'sleep' (five darts), 'job' | 'teleport' | 'mode' (the game moved on) */
  function end(why = 'back') {
    if (!active) return;
    active = false; phase = 'off'; cm.beast = null;
    const p = person();
    p.ghost = false; p.airborne = false; p.speed = 0; p.vy = 0;
    p.position.y = groundAt(p.position.x, p.position.z, p.position.y);
    if (p.mesh) { p.mesh.visible = cm.activeMode === 'person' || why === 'sleep'; p.mesh.position.copy(p.position); }
    built.roo.setVisible(false);
    if (why === 'back' || why === 'sleep') poof();
    for (const d of flying.splice(0)) scene.remove(d.m);
    for (const r of rangers.splice(0)) { r.car.stop(); cast?.setActor(r.key, STORY_CAST.Kirra, null); }
    voices?.stopStory?.('phone');
    ui.back.hidden = ui.kick.hidden = ui.darts.hidden = true;
    document.body.classList.remove('roo-on');
    say(why === 'sleep' ? LINES.wake : why === 'back' ? LINES.back : '', 6);
  }

  // --- moving (controllers.js calls this in place of updatePerson) --------------------------------------------------------
  function drive(dt) {
    const p = person(), P = p.position, roo = built.roo, k = cm.keys;
    let fwd = (k.forward || 0) - (k.backward || 0), side = (k.right || 0) - (k.left || 0);
    if (phase !== 'on') fwd = side = 0;
    const mag = Math.min(1, Math.hypot(fwd, side)), yaw = cm.cameraYaw ?? p.heading;
    if (mag > 0.05) {
      const want = Math.atan2(Math.sin(yaw) * fwd - Math.cos(yaw) * side, Math.cos(yaw) * fwd + Math.sin(yaw) * side);
      p.heading += clamp(wrap(want - p.heading), -5 * dt, 5 * dt);
    }
    const top = CONFIG.speed * (1 - CONFIG.slow * darts) * mag;
    speed += clamp(top - speed, -26 * dt, CONFIG.accel * dt);
    let ground = groundAt(P.x, P.z, P.y);
    const grounded = P.y <= ground + 0.05 && vy <= 0;
    if (k.jump && grounded && phase === 'on') { vy = Math.sqrt(2 * CONFIG.gravity * CONFIG.jump); roo.setState('alert'); }
    if (speed > 0.05) {
      const n = Math.ceil((speed * dt) / 0.6), step = (speed * dt) / n;
      for (let i = 0; i < n; i++) {
        const nx = P.x + Math.sin(p.heading) * step, nz = P.z + Math.cos(p.heading) * step;
        if (fits(nx, nz, P.y)) { P.x = nx; P.z = nz; }
        else if (fits(nx, P.z, P.y)) { P.x = nx; speed *= 0.9; }
        else if (fits(P.x, nz, P.y)) { P.z = nz; speed *= 0.9; }
        else { speed = 0; break; }
      }
    }
    ground = groundAt(P.x, P.z, P.y);
    if (vy > 0 || P.y > ground + 0.05) { vy -= CONFIG.gravity * dt; P.y = Math.max(ground, P.y + vy * dt); if (P.y === ground) vy = 0; } else { P.y = ground; vy = 0; }
    air = P.y - ground;
    carsSolid(P);
    p.speed = speed; p.airborne = false;
    if (p.mesh) p.mesh.visible = false;
    last = { x: P.x, z: P.z };
  }
  function carsSolid(P) {
    if (air > 1.6) return; // over the top
    for (const c of trafficSystem.cars) {
      const dx = P.x - c.x, dz = P.z - c.z;
      if (Math.abs(dx) > 7 || Math.abs(dz) > 7 || c.driven || !(c.edge || c.parked)) continue;
      const yaw = Math.atan2(c.tx, c.tz) + (c.yawOffset || 0), s = Math.sin(yaw), co = Math.cos(yaw);
      const along = dx * s + dz * co, across = dx * co - dz * s;
      const ea = (c.halfL || c.half || 2.3) + 0.6 - Math.abs(along), ec = (c.halfWidth || 0.95) + 0.6 - Math.abs(across);
      if (ea <= 0 || ec <= 0) continue;
      const ox = ec < ea ? co * Math.sign(across) * ec : s * Math.sign(along) * ea, oz = ec < ea ? -s * Math.sign(across) * ec : co * Math.sign(along) * ea;
      if (fits(P.x + ox, P.z + oz, P.y)) { P.x += ox; P.z += oz; }
    }
  }

  // --- the kick -----------------------------------------------------------------------------------------------------------
  function kick() {
    if (!active || phase !== 'on' || t - kickAt < CONFIG.kickEvery) return false;
    kickAt = t;
    const P = person().position, h = person().heading, fx = Math.sin(h), fz = Math.cos(h);
    built.roo.setState('kick', { restart: true });
    const inFront = (x, z, reach) => { const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz); return d < reach && (d < 2.5 || (dx * fx + dz * fz) / d > 0.35) ? { ux: dx / (d || 1), uz: dz / (d || 1) } : null; };
    let cars = 0;
    for (const c of trafficSystem.cars) {
      const u = !c.driven && (c.edge || c.parked) && air < 2 && inFront(c.x, c.z, CONFIG.kickReach + (c.half || 2));
      if (!u) continue;
      const v = CONFIG.kickSpeed;
      if (trafficSystem.barge(c, (u.ux + fx) * v * 0.5, (u.uz + fz) * v * 0.5, (Math.random() < 0.5 ? -1 : 1) * 3)) {
        c.pitchVel = (c.pitchVel || 0) + 2; c.rollVel = (c.rollVel || 0) + 2.5; trafficSystem.shootCar(c); cars++;
      }
    }
    for (const r of rangers) { const q = r.car.position; if (inFront(q.x, q.z, CONFIG.kickReach + 2)) r.car.box()?.knock(fx * 12, fz * 12, 3); }
    for (const q of trafficSystem.peds) if (q.placed && !q.dead && !q.actor && inFront(q.x, q.z, CONFIG.kickReach)) trafficSystem.killPed(q, P.x, P.z);
    knockdown?.kick(P.x + fx * 3, P.z + fz * 3, 4, fx * 14, fz * 14);
    trafficSystem.scarePeds?.(P.x, P.z, 24);
    thump();
    if (cars) cameraSystem.shake?.(0.5);
    return cars;
  }
  function thump() {
    const au = getAudio(), ctx = au?.context;
    if (!ctx || ctx.state !== 'running' || !au.mix) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime;
    o.frequency.setValueAtTime(110, at); o.frequency.exponentialRampToValueAtTime(40, at + 0.2);
    g.gain.setValueAtTime(0.4, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
    o.connect(g); g.connect(au.mix); o.start(at); o.stop(at + 0.25);
  }

  // --- the rangers --------------------------------------------------------------------------------------------------------
  function sendRanger() {
    const P = person().position, h = person().heading, gps = mapSystem?.gps || createGps();
    let pts = null;
    for (const a of [Math.PI, Math.PI / 2, -Math.PI / 2, 0]) {
      const r = gps.route(P.x + Math.sin(h + a) * CONFIG.spawnBack, P.z + Math.cos(h + a) * CONFIG.spawnBack, P.x, P.z)?.pts;
      if (r?.length > 2) { pts = r; break; }
    }
    if (!pts) pts = [{ x: P.x - Math.sin(h) * 30, z: P.z - Math.cos(h) * 30 }, { x: P.x, z: P.z }];
    const car = createPursuer({ scene, controllerManager: cm, traffic: () => trafficSystem });
    car.start({ x: pts[0].x, z: pts[0].z, file: 'strainger', speed: 20, stopGap: CONFIG.stopGap, seed: pts.map((q) => ({ x: q.x, z: q.z })) });
    rangers.push({ car, key: `roo-ranger-${rangers.length}`, out: false, next: t + 2 });
    say([LINES.rangers, LINES.second, LINES.third][rangers.length - 1]);
  }
  function stepRangers(dt) {
    if (phase === 'on' && t > CONFIG.rangersAfter + rangers.length * CONFIG.secondAfter && rangers.length < CONFIG.rangers) sendRanger();
    const P = person().position;
    for (const r of rangers) {
      r.car.update(dt);
      if (!r.car.root) continue;
      const q = r.car.position, d = Math.hypot(P.x - q.x, P.z - q.z);
      if (!r.out && d < 25 && r.car.speed < 4) { r.out = true; r.car.park(); }
      else if (r.out && d > 45) { r.out = false; r.car.release(); cast?.setActor(r.key, STORY_CAST.Kirra, null); }
      if (r.out) {
        const h = r.car.heading, x = q.x + Math.cos(h) * 2, z = q.z - Math.sin(h) * 2;
        cast?.setActor(r.key, STORY_CAST.Kirra, { x, y: groundAt(x, z), z, heading: Math.atan2(P.x - x, P.z - z), speed: 0 });
      }
      if (phase === 'on' && d < CONFIG.dartRange && t > r.next && t > fireAt) {
        r.next = t + CONFIG.dartEvery; fireAt = t + 0.9;
        const from = new THREE.Vector3(q.x, groundAt(q.x, q.z) + 2.4, q.z), to = new THREE.Vector3(P.x, P.y + 1.8, P.z);
        const m = built.dart(), v = to.sub(from).normalize().multiplyScalar(CONFIG.dartSpeed);
        m.position.copy(from); m.lookAt(from.clone().add(v));
        flying.push({ m, v, life: 2.5 });
      }
    }
    for (let i = flying.length - 1; i >= 0; i--) {
      const d = flying[i];
      d.m.position.addScaledVector(d.v, dt); d.life -= dt;
      const at = d.m.position, hit = Math.hypot(at.x - P.x, at.z - P.z) < CONFIG.dartHit && at.y > P.y - 0.3 && at.y < P.y + 3.8;
      if (hit) dartHit();
      if (!active) return; // (dartHit never ends it, but stay safe)
      if (hit || d.life <= 0 || blocked(at.x, at.z, at.y - 1.6)) { scene.remove(d.m); flying.splice(i, 1); }
    }
  }
  function dartHit() {
    if (!active || phase !== 'on') return false;
    darts++;
    ui.darts.textContent = `DARTS ${darts} / ${CONFIG.darts}`;
    cameraSystem.shake?.(0.3);
    if (darts >= CONFIG.darts) { phase = 'woozy'; phaseT = 0; built.roo.setState('stunned', { restart: true }); say(LINES.woozy); }
    else say(LINES.hit[darts - 1], 4);
    return true;
  }

  // --- every frame --------------------------------------------------------------------------------------------------------
  function littleG() {
    const phone = window.__city?.phone;
    if (rang || t < CONFIG.littleGAfter || phase !== 'on' || !phone || phone.busy || subT > 0) return;
    rang = phone.ring({ from: 'Little G', onAnswer: () => { say(LINES.littleG, 6); voices?.sayText?.(LINES.littleG.slice(10), { subtitle: false, who: 'Little G', phone: true, tag: 'phone', onEnd: () => phone.end() }); hintT = 6; }, onHangUp: () => {} });
  }
  function update(dt) {
    // the roll, and Kirra's one hint
    if ((checkT -= dt) <= 0) { checkT = 1; done = eligible(); }
    if (done && !roll && !active) { roll = makeRoll(); roll.position.set(CONFIG.roll.x, groundAt(CONFIG.roll.x, CONFIG.roll.z) + 0.02, CONFIG.roll.z); scene.add(roll); }
    if (roll && !active) roll.visible = done;
    if (done && !active && !missionSystem.onJob && !missionSystem.busy && localStorage.getItem(HINT_KEY) !== '1' && (rollT += dt) > 8) {
      localStorage.setItem(HINT_KEY, '1'); say('Kirra (text): Whatever you do, do not eat the roll.', 7);
    }
    if (ui && subT > 0 && (subT -= dt) <= 0) { ui.sub.hidden = true; }
    if (hintT > 0 && (hintT -= dt) <= 0 && window.__city?.phone?.from === 'Little G') window.__city.phone.end();
    stepPuff(dt);
    if (phase === 'waking') {
      if ((phaseT += dt) > 1.2) { phase = 'off'; ui.fade.style.opacity = 0; }
      return;
    }
    if (!active) return;
    t += dt; phaseT += dt;
    const p = person(), P = p.position, roo = built.roo;
    if (missionSystem.onJob) return end('job');
    if (cm.activeMode !== 'person') return end('mode');
    if (Math.hypot(P.x - last.x, P.z - last.z) > 15) return end('teleport');
    const grow = clamp(t / 0.7, 0, 1);
    roo.group.scale.setScalar(CONFIG.scale * (0.25 + 0.75 * grow * (2 - grow)));
    roo.pos.copy(P); roo.heading = p.heading;
    if (phase === 'on') {
      const kicking = t - kickAt < 0.6;
      if (!kicking) { if (air > 0.4) { if (roo.state !== 'alert') roo.setState('alert'); } else if (speed > 0.8) roo.hop(speed / CONFIG.scale); else if (roo.state !== 'idle') roo.setState('idle'); }
      if ((built.scare = (built.scare || 0) - dt) <= 0) { built.scare = 0.6; trafficSystem.scarePeds?.(P.x, P.z, 14, 6); }
      if (speed > 6 && air < 0.6) for (const q of trafficSystem.peds) if (q.placed && !q.dead && !q.actor && Math.abs(q.x - P.x) < 1.1 && Math.abs(q.z - P.z) < 1.1) trafficSystem.killPed(q, P.x, P.z);
      littleG();
    } else if (phase === 'woozy' && phaseT > 2.2) { phase = 'asleep'; phaseT = 0; roo.setState('sleep'); }
    else if (phase === 'asleep') {
      if (phaseT > 2.4) ui.fade.style.opacity = 1;
      if (phaseT > 3.6) {
        const w = CONFIG.wake;
        end('sleep');
        teleportTo(w.x, w.z, w.heading);
        phase = 'waking'; phaseT = 0;
        return;
      }
    }
    roo.update(dt);
    stepRangers(dt);
  }
  /** The chase camera, pulled back and up (after the game's cameras have had their say) */
  const _d = new THREE.Vector3();
  function applyCamera() {
    if (!active) return;
    const cam = cameraSystem.camera, P = person().position;
    _d.copy(cameraSystem.currentPos).sub(cameraSystem.currentLookAt).setY(0);
    if (_d.lengthSq() < 0.01) _d.set(-Math.sin(person().heading), 0, -Math.cos(person().heading));
    _d.normalize();
    const base = P.y - air * 0.4;
    let dist = 11;
    for (let d = 3; d <= 11; d += 1) if (blocked(P.x + _d.x * d, P.z + _d.z * d, base + 3)) { dist = Math.max(3, d - 1); break; }
    cam.position.set(P.x + _d.x * dist, base + 5.8, P.z + _d.z * dist);
    cam.lookAt(P.x, P.y + 1.8, P.z);
  }

  return {
    update, applyCamera, offer, eat, end, kick, dartHit, blocked: (x, z, y = groundAt(x, z)) => blocked(x, z, y), wet,
    get active() { return active; }, get phase() { return phase; }, get darts() { return darts; }, get speed() { return speed; }, get air() { return air; },
    get kangaroo() { return built?.roo || null; }, get roll() { return roll; }, get rangers() { return rangers; }, get flying() { return flying; }
  };
}
