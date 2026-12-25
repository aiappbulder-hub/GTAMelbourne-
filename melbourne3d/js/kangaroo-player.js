// js/kangaroo-player.js: "Big Kev", the short game where you ARE Big Kev, a 4 m red kangaroo: kick 6 cars, grab Dazza's bread roll,
// get away to a park before Kirra's rangers dart you five times. Started from the Jobs list, the Kids mode card, a ?kangaroo link or
// the half-eaten roll by Flinders Street Station. Design: the owner's "Big Kev, no point at all" note (goals and a win).
// The player entity stays the thing the game follows (camera, traffic, rangers): this moves it (controllers.beast) and draws
// the kangaroo there. Everything but the roll is made on first use.
import { kidsMode } from './kids-mode.js';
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
  wake: { x: 120, z: 424, heading: 0 }, // Birrarung Marr's riverbank, east of Federation Square, facing the Yarra
  darts: 5, dartSpeed: 20, dartEvery: 2.6, dartRange: 46, slow: 0.09, dartHit: 1.2,
  rangersAfter: 40, thirdAfter: 12, sendGap: 6, rangers: 3, stopGap: 18, spawnBack: 90,
  kickReach: 6.5, kickEvery: 0.7, kickSpeed: 16, littleGAfter: 20,
  // the three goals
  start: { x: 13, z: 264.5, heading: Math.PI },
  kickGoal: 6,
  rollSpots: [{ x: 0, z: 60 }, { x: -200, z: 268 }], rollWant: 200, rollReach: 4.5, rollHeals: 2, // (the one nearest rollWant metres off)
  park: { x: 300, z: 430, name: 'Birrarung Marr' }, // where the arrow points; any of PARKS will do
  starTime: 120, starDarts: 1, prize: 1000
};
const PARKS = /^(Birrarung Marr|Alexandra Gardens|Queen Victoria Gardens|Kings Domain)$/;
const GOALS = ['Kick 6 cars', 'Grab Dazza\'s bread roll', 'Get away! Hop to a park'];
// Kirra once; the other two are other bodies in the same uniform (js/ranger.js dresses any '#ranger' body)
const RANGERS = [STORY_CAST.Kirra, 'Male_Adult_05#ranger', 'Male_Adult_14#ranger'];
const HINT_KEY = 'gm-roll-hint', BEST_KEY = 'gm-roo-best', KEV_KEY = 'gm-kev-best';
const LINES = {
  start: 'Kirra: Big Kev is out! Four metres of kangaroo, and he is in a mood.',
  roll: 'Kirra: Tell me you did not eat the roll. You ate the roll.',
  rangers: 'Kirra: Ranger here. Nobody panic. Especially not the four metre one.',
  second: 'Kirra: I brought a mate. He has been waiting his whole career for this.',
  third: 'Kirra: Third ute. Parks Victoria has no other plans today.',
  hit: ['Kirra: Got you. That is for the roll.', 'Kirra: Two. You are doing beautifully. Stand still.', 'Kirra: Three. Most roos would be napping. Show-off.', 'Kirra: Four. I can see your knees going, champ.'],
  woozy: 'Kirra: There we go. Nighty night, you big unit.',
  wake: 'Kirra: Morning. You slept on council grass and ate a stranger\'s roll. We will not be discussing it.',
  back: 'Kirra: Oh, you are a person again. I had paperwork and everything.',
  kicked: 'Kirra: Six cars. I am not filling in six forms. I am filling in one very big one.',
  ate: 'Kirra: That was Dazza\'s lunch. Dazza is going to be so upset.',
  won: 'Kirra: He made it to the gardens. Technically he is a tourist now.',
  free: 'Kirra: Off the clock. Hop wherever you like, you big unit.',
  littleG: 'Little G: Bro. There\'s a kangaroo on the news. It\'s got your haircut.'
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const boxed = (list) => list.flatMap((w) => w.rings).map((r) => ({ r, box: r.reduce((b, v, i) => { const k = i % 2; b[k] = Math.min(b[k], v); b[k + 2] = Math.max(b[k + 2], v); return b; }, [Infinity, Infinity, -Infinity, -Infinity]) }));
const WATER = boxed(GEO.water), PARK = boxed(GEO.parks.filter((q) => PARKS.test(q.name)));
const wet = (x, z) => inRings(WATER, x, z);
function inRings(list, x, z) {
  let inside = false;
  for (const { r, box } of list) {
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}

function makeRoll() {
  const g = new THREE.Group(), mat = (c, glow = 0.15) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, emissive: c, emissiveIntensity: glow, side: THREE.DoubleSide, flatShading: true });
  const crustMat = mat(0xb8721f), pale = mat(0xf6e6b8, 0.3), paper = mat(0xf2efe6, 0.25);
  // a long roll lying along x: a rounded heel at -x, cut off ragged where Kev bit it at +x
  const profile = [[0.001, -0.26], [0.07, -0.245], [0.11, -0.19], [0.125, -0.08], [0.128, 0.05], [0.12, 0.17]].map(([r, y]) => new THREE.Vector2(r, y));
  const crust = new THREE.LatheGeometry(profile, 16).rotateZ(-Math.PI / 2), A = crust.attributes.position;
  const jag = (y, z) => 0.045 * Math.sin(Math.atan2(z, y) * 5) + (z > 0.04 && y > 0 ? -0.07 : 0); // (teeth, and one big mouthful out of the side)
  for (let i = 0; i < A.count; i++) if (A.getX(i) > 0.16) A.setX(i, A.getX(i) + jag(A.getY(i), A.getZ(i)));
  crust.computeVertexNormals();
  const face = new THREE.CircleGeometry(0.118, 16).rotateY(Math.PI / 2), F = face.attributes.position;
  for (let i = 0; i < F.count; i++) F.setX(i, 0.17 + (i ? jag(F.getY(i), F.getZ(i)) : 0.03));
  face.computeVertexNormals();
  const bread = new THREE.Group();
  bread.add(new THREE.Mesh(crust, crustMat), new THREE.Mesh(face, pale));
  for (const x of [-0.14, -0.04, 0.06]) { const slash = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.15), pale); slash.position.set(x, 0.124, 0); slash.rotation.y = 0.6; bread.add(slash); }
  bread.scale.set(1, 0.85, 1); bread.position.y = 0.125;
  const bag = new THREE.PlaneGeometry(0.62, 0.42, 5, 4).rotateX(-Math.PI / 2), B = bag.attributes.position;
  for (let i = 0; i < B.count; i++) B.setY(i, 0.012 + 0.018 * Math.abs(Math.sin(i * 2.7)));
  bag.computeVertexNormals();
  const sheet = new THREE.Mesh(bag, paper); sheet.position.set(-0.06, 0, 0.02); sheet.rotation.y = 0.35;
  g.add(sheet, bread);
  const bit = new THREE.TetrahedronGeometry(0.022);
  for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(bit, i % 3 ? pale : crustMat); c.position.set(0.27 + 0.13 * Math.abs(Math.sin(i * 3.1)), 0.02, 0.17 * Math.sin(i * 1.7)); c.rotation.set(i, i * 2, 0); g.add(c); }
  const glint = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicNodeMaterial({ color: 0xfff6c0 }));
  glint.position.set(-0.05, 0.36, 0); glint.name = 'glint';
  g.add(glint);
  g.rotation.y = 0.5;
  return g;
}

export function createKangarooPlayer({ scene, controllerManager: cm, cameraSystem, trafficSystem, missionSystem, wanted = null, knockdown = null, cast = null, voices = null, mapSystem = null, teleportTo, getAudio = () => null }) {
  let active = false, phase = 'off', t = 0, phaseT = 0, built = null;
  let speed = 0, vy = 0, air = 0, darts = 0, kickAt = -9, fireAt = 0, rang = false, hintT = 0, subT = 0, last = { x: 0, z: 0 };
  let roll = null, rollT = 0, done = false, checkT = 0;
  const flying = [], rangers = [], tumbling = [];
  let kicks = 0, score = 0; // (score: cars kicked this go)
  // the goals: goal 0..2 (GOALS), goalAt the time it began; free: just hopping about after a win
  let goal = 0, goalAt = 0, free = false, target = null, nextSend = 0, routeT = 0, aim = null, beacon = null, snack = null, gpsOwn = null;
  /** A kicked car goes up, rolls once over and lands on its wheels (traffic.js draws `air` and `tumble`) */
  function stepCars(dt) {
    for (let i = tumbling.length - 1; i >= 0; i--) {
      const q = tumbling[i], u = Math.min(1, (q.t += dt) / 1.3);
      q.c.air = u < 1 ? 14 * u * (1 - u) : 0; q.c.tumble = u < 1 ? q.dir * Math.PI * 2 * u : 0;
      if (u >= 1) tumbling.splice(i, 1);
    }
  }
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
.roo-over{position:fixed;inset:0;z-index:66;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(8,14,22,.82);color:#fff;font:600 16px/1.3 Inter,system-ui,sans-serif;text-align:center}.roo-over[hidden]{display:none}.roo-over b{font-size:26px}
.roo-over button{width:min(320px,84vw);min-height:52px;border:0;border-radius:14px;background:#ffcf4a;color:#1b1300;font:700 18px Inter,system-ui,sans-serif;cursor:pointer}.roo-over button+button{background:rgba(255,255,255,.18);color:#fff;min-height:44px;font-size:15px}
.roo-over span{white-space:pre-line}
@media (max-height:430px){.roo-over{gap:6px;font-size:13px}.roo-over b{font-size:20px}.roo-over button,.roo-over button+button{min-height:40px}}
.roo-goal{left:50%;top:78px;transform:translateX(-50%);width:max-content;max-width:min(520px,60vw);text-align:center;background:rgba(10,12,16,.75);padding:6px 14px;border-radius:14px;color:#ffe9a3}
.roo-goal small{display:block;font:800 15px Inter,sans-serif;color:#fff;white-space:nowrap}.roo-goal i{display:inline-block;font-style:normal;margin-right:6px}.roo-goal small[hidden]{display:none}
.roo-cheer{left:50%;top:38%;transform:translate(-50%,-50%);width:max-content;max-width:86vw;text-align:center;font:900 30px/1.15 Inter,system-ui,sans-serif;color:#ffd23f;text-shadow:0 2px 4px #000,0 0 12px #000}
.roo-darts{white-space:nowrap;left:50%;top:136px;transform:translateX(-50%);background:rgba(10,12,16,.7);padding:5px 12px;border-radius:999px;letter-spacing:.08em}
.roo-sub{left:50%;bottom:22px;transform:translateX(-50%);width:max-content;max-width:min(560px,52vw);text-align:center;text-shadow:0 1px 3px #000,0 0 8px #000}
.roo-btn{pointer-events:auto;border:2px solid rgba(255,255,255,.7);background:rgba(10,12,16,.65);touch-action:none;cursor:pointer}
.roo-back{right:14px;top:118px;white-space:nowrap;padding:8px 14px;border-radius:999px}
.roo-kick{right:22px;bottom:108px;width:74px;height:74px;border-radius:50%;display:none}
body.touch-enabled .roo-kick{display:block}
body:has(.roo-over:not([hidden])) :is(.roo-ui:not(.roo-fade),.touch-action,#touch-stick){visibility:hidden!important}
.roo-btn[hidden]{display:none!important}
.roo-fade{inset:0;background:#000;opacity:0;transition:opacity .9s;z-index:60}
@media (orientation:portrait){.roo-back{top:228px}.roo-goal{top:272px;max-width:92vw}.roo-darts{left:auto;right:14px;transform:none;top:330px}body.touch-enabled .roo-kick{bottom:210px}.roo-sub{bottom:300px;max-width:86vw}}`;
    document.head.append(css);
    const el = (cls, tag = 'div', text = '') => { const e = document.createElement(tag); e.className = `roo-ui ${cls}`; e.textContent = text; e.hidden = true; document.body.append(e); return e; };
    ui = { goal: el('roo-goal'), cheer: el('roo-cheer'), darts: el('roo-darts'), sub: el('roo-sub'), back: el('roo-btn roo-back', 'button', 'Change back (C)'), kick: el('roo-btn roo-kick', 'button', 'KICK'), fade: el('roo-fade') };
    ui.fade.hidden = false;
    ui.goalText = document.createElement('span'); ui.way = document.createElement('small'); ui.arrow = document.createElement('i'); ui.dist = document.createElement('span');
    ui.arrow.textContent = '\u25B2'; ui.way.append(ui.arrow, ui.dist); ui.goal.append(ui.goalText, ui.way);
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
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    // (drawn over the ground: a soft puff sliced off by the footpath shows a straight edge)
    const puffMat = new THREE.SpriteMaterial({ map, color: 0xe8ddc8, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
    const puff = new THREE.Group();
    for (let i = 0; i < 14; i++) { const m = new THREE.Sprite(puffMat); m.userData.d = new THREE.Vector3(Math.cos(i * 2.4), (i % 5) * 0.45, Math.sin(i * 2.4)); puff.add(m); }
    puff.visible = false; scene.add(puff);
    // (lookAt points +z along the flight: steel needle in front, bright tuft behind, then the trail)
    const shaftGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.9, 6).rotateX(Math.PI / 2), steel = new THREE.MeshBasicNodeMaterial({ color: 0xe8edf2 });
    const tuftGeo = new THREE.ConeGeometry(0.28, 0.55, 8).rotateX(Math.PI / 2), pink = new THREE.MeshBasicNodeMaterial({ color: 0xff1f6b });
    const trailGeo = new THREE.ConeGeometry(0.16, 2.6, 6, 1, true).rotateX(-Math.PI / 2), trailMat = new THREE.MeshBasicNodeMaterial({ color: 0xff6fa0, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
    const dart = (trail = true) => {
      const m = new THREE.Group(), tuft = new THREE.Mesh(tuftGeo, pink);
      tuft.position.z = -0.6; m.add(new THREE.Mesh(shaftGeo, steel), tuft);
      if (trail) { const tr = new THREE.Mesh(trailGeo, trailMat); tr.position.z = -2.1; m.add(tr); scene.add(m); }
      return m;
    };
    built = { roo, puff, puffMat, dart, stuck: [] };
    return built;
  }
  let puffT = 0;
  function poof() { const p = person().position; built.puff.position.set(p.x, p.y + 0.4, p.z); built.puff.visible = true; puffT = 0.9; }
  function stepPuff(dt) {
    if (!built?.puff.visible) return;
    puffT -= dt;
    const u = clamp(1 - puffT / 0.9, 0, 1);
    for (const m of built.puff.children) { m.position.copy(m.userData.d).multiplyScalar(0.4 + u * 2.4); m.scale.setScalar(1.4 + u * 2.4); }
    built.puffMat.opacity = 0.75 * (1 - u);
    if (puffT <= 0) built.puff.visible = false;
  }

  const eligible = () => !!missionSystem; // (no job needed first)
  /** What the game's prompt shows (gameplay.js), or null */
  function offer() {
    if (active || !done || !roll?.visible || cm.activeMode !== 'person' || missionSystem.onJob || missionSystem.busy || wanted?.stars > 0) return null;
    const p = person().position;
    return Math.hypot(p.x - CONFIG.roll.x, p.z - CONFIG.roll.z) < CONFIG.reach ? { label: 'Eat Kev\'s bread roll', run: eat } : null;
  }
  const eat = () => !!offer() && begin(LINES.roll);
  function hud() {
    ui.darts.textContent = `CARS ${score} \u00B7 DARTS ${darts} / ${CONFIG.darts}`;
    ui.goal.hidden = !active || free || phase !== 'on';
    const text = `${goal + 1}/3 ${GOALS[goal]}${goal === 0 ? `  ${Math.min(score, CONFIG.kickGoal)}/${CONFIG.kickGoal}` : ''}`;
    if (ui.goalText.textContent !== text) ui.goalText.textContent = text;
    ui.way.hidden = !target;
  }
  // --- the goals ----------------------------------------------------------------------------------------------------------
  function fanfare(notes) {
    const au = getAudio(), ctx = au?.context;
    if (!ctx || ctx.state !== 'running' || !au.mix) return;
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + i * 0.11;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.001, at); g.gain.exponentialRampToValueAtTime(0.22, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
      o.connect(g); g.connect(au.mix); o.start(at); o.stop(at + 0.32);
    });
  }
  let cheerT = 0;
  function cheer(text) { ui.cheer.textContent = text; ui.cheer.hidden = false; cheerT = 2.2; fanfare([523, 659, 784, 1047]); }
  /** Point the way to (x, z): a light beam, the arrow and distance, and the minimap's route */
  function setTarget(q) {
    target = q; aim = null; routeT = 0;
    if (mapSystem?.waypoint?.roo) mapSystem.waypoint = null;
    if (beacon) beacon.visible = !!q;
    if (snack) snack.visible = false;
    if (!q) return;
    if (!beacon) {
      beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 60, 12, 1, true), new THREE.MeshBasicNodeMaterial({ color: 0xffd23f, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
      scene.add(beacon);
    }
    beacon.position.set(q.x, groundAt(q.x, q.z) + 33, q.z); beacon.visible = true;
    if (mapSystem) mapSystem.waypoint = { x: q.x, z: q.z, name: q.name, custom: true, roo: true };
  }
  function startGoal(n) {
    goal = n; goalAt = t; nextSend = Math.max(nextSend, t + 3); // (a moment to enjoy it)
    if (n === 1) {
      const P = person().position, off = (q) => Math.abs(Math.hypot(q.x - P.x, q.z - P.z) - CONFIG.rollWant);
      const q = [...CONFIG.rollSpots].sort((a, b) => off(a) - off(b))[0];
      setTarget({ ...q, name: 'Dazza\u2019s roll' });
      if (!snack) { snack = makeRoll(); snack.scale.setScalar(5); scene.add(snack); }
      snack.position.set(q.x, groundAt(q.x, q.z) + 0.05, q.z); snack.visible = true;
    } else setTarget(n === 2 ? CONFIG.park : null);
    hud();
  }
  function stepGoals(dt) {
    if (cheerT > 0 && (cheerT -= dt) <= 0) ui.cheer.hidden = true;
    if (free || phase !== 'on') return;
    const P = person().position;
    if (goal === 0 && score >= CONFIG.kickGoal) { startGoal(1); cheer('Six cars! Ripper!'); say(LINES.kicked); }
    else if (goal === 1 && Math.hypot(P.x - target.x, P.z - target.z) < CONFIG.rollReach) {
      darts = Math.max(0, darts - CONFIG.rollHeals);
      for (const d of built.stuck.splice(darts)) d.parent?.remove(d);
      startGoal(2); cheer('Yum! Two darts fell out!'); say(LINES.ate);
    } else if (goal === 2 && inRings(PARK, P.x, P.z)) return win();
    if (!target) return;
    if (snack?.visible) snack.rotation.y += dt * 1.5;
    const dx = target.x - P.x, dz = target.z - P.z;
    if ((routeT -= dt) <= 0) { // (along the streets, so the arrow doesn't point through a building)
      routeT = 0.6;
      const r = Math.hypot(dx, dz) > 60 ? (mapSystem?.gps || (gpsOwn ||= createGps())).route(P.x, P.z, target.x, target.z) : null;
      aim = r?.pts?.find((q) => Math.hypot(q.x - P.x, q.z - P.z) > 30) || null;
    }
    const to = aim || target, cam = cameraSystem.camera.position;
    ui.arrow.style.transform = `rotate(${-wrap(Math.atan2(to.x - P.x, to.z - P.z) - Math.atan2(P.x - cam.x, P.z - cam.z))}rad)`;
    const dist = `${Math.round(Math.hypot(dx, dz))} m`;
    if (ui.dist.textContent !== dist) ui.dist.textContent = dist;
  }
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const starText = (n) => '\u2605'.repeat(n) + '\u2606'.repeat(3 - n);
  function win() {
    const time = t, quick = time <= CONFIG.starTime, clean = darts <= CONFIG.starDarts, stars = 1 + quick + clean;
    phase = 'won'; speed = 0; setTarget(null); calmDown(); hud();
    built.roo.setState('alert', { restart: true });
    let best = null;
    try { best = JSON.parse(localStorage.getItem(KEV_KEY)); } catch { /* none yet */ }
    const better = !best || stars > best.stars || (stars === best.stars && time < best.time);
    if (better) best = { stars, time, cars: score };
    try { localStorage.setItem(KEV_KEY, JSON.stringify(best)); } catch { /* storage unavailable */ }
    let paid = false;
    if (!missionSystem.flags.kev_paid) { missionSystem.addMoney(CONFIG.prize); missionSystem.setFlag('kev_paid', true); paid = true; }
    cheer('You got away!'); say(LINES.won);
    showOver('BIG KEV GOT AWAY!', [`${starText(stars)}`, `${score} cars kicked \u00B7 ${clock(time)} \u00B7 darts in you: ${darts}`,
      `\u2605 Got away`, `${quick ? '\u2605' : '\u2606'} Under ${clock(CONFIG.starTime)}`, `${clean ? '\u2605' : '\u2606'} ${CONFIG.starDarts} dart or none`,
      better ? 'Your best yet!' : `Best: ${starText(best.stars)} in ${clock(best.time)}`, ...(paid ? [`+$${CONFIG.prize.toLocaleString('en-AU')}`] : [])].join('\n'), true);
  }
  /** Rangers and darts away */
  function calmDown() {
    for (const d of flying.splice(0)) scene.remove(d.m);
    for (const r of rangers.splice(0)) { r.car.stop(); cast?.setGunman(r.key, r.id, null); }
  }
  function keepHopping() {
    if (!active || phase !== 'won') return;
    over.hidden = true; free = true; phase = 'on'; hud(); say(LINES.free);
  }
  function again() {
    over.hidden = true;
    if (active) end('again');
    teleportTo(CONFIG.start.x, CONFIG.start.z, CONFIG.start.heading);
    begin();
  }
  let over = null;
  function showOver(title, text, won = false) {
    if (!over) {
      over = document.createElement('div'); over.className = 'roo-over'; over.innerHTML = '<b></b><span></span>';
      const button = (label, run) => { const e = document.createElement('button'); e.type = 'button'; e.textContent = label; e.addEventListener('click', run); over.append(e); return e; };
      button('Go again', again);
      over.keep = button('Keep hopping', keepHopping);
      button('Be a person', () => { over.hidden = true; if (active) end('done'); });
      document.body.append(over);
    }
    over.children[0].textContent = title; over.children[1].textContent = text;
    over.keep.hidden = !won; over.keep.style.display = won ? '' : 'none';
    over.hidden = false;
  }
  /** Caught, or gave up: how many cars, how far you got, and again */
  function showLost() {
    let best = 0;
    try { best = Math.max(score, +localStorage.getItem(BEST_KEY) || 0); localStorage.setItem(BEST_KEY, String(best)); } catch { /* storage unavailable */ }
    showOver(`You kicked ${score} car${score === 1 ? '' : 's'}!`, [free ? '' : `You got to goal ${goal + 1} of 3: ${GOALS[goal]}`,
      score && score >= best ? 'Your best yet' : `Your best: ${best}`].filter(Boolean).join('\n'));
  }
  /** Turn into the kangaroo here and now (the roll, the Jobs list, a ?kangaroo link). False if this is no time for it */
  function begin(line = LINES.start) {
    if (active || cm.activeMode !== 'person' || missionSystem?.onJob || missionSystem?.busy) return false;
    build(); score = 0; free = false; nextSend = 0; cheerT = 0; if (over) over.hidden = true;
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
    document.body.classList.add('roo-on');
    startGoal(0);
    if (roll) roll.visible = false;
    poof(); say(line);
    return true;
  }
  /** Back to a person. why: 'back' (button), 'sleep' (five darts), 'done' | 'again' (the end screen), 'job' | 'teleport' | 'mode' (the game moved on) */
  function end(why = 'back') {
    if (!active) return;
    const was = phase;
    active = false; phase = 'off'; cm.beast = null;
    setTarget(null); ui.goal.hidden = ui.cheer.hidden = true;
    if (over) over.hidden = true;
    cast?.hidePlayer(false);
    const p = person();
    p.ghost = false; p.airborne = false; p.speed = 0; p.vy = 0;
    p.position.y = groundAt(p.position.x, p.position.z, p.position.y);
    if (p.mesh) { p.mesh.visible = true; p.mesh.position.copy(p.position); }
    built.roo.setVisible(false);
    if (why === 'back' || why === 'sleep' || why === 'done') poof();
    calmDown();
    for (const d of built.stuck.splice(0)) d.parent?.remove(d);
    voices?.stopStory?.('phone');
    ui.back.hidden = ui.kick.hidden = ui.darts.hidden = true;
    document.body.classList.remove('roo-on');
    say(why === 'sleep' ? LINES.wake : why === 'back' || why === 'done' ? LINES.back : '', 6);
    if (why === 'sleep' || (why === 'back' && score && was !== 'won')) showLost();
  }

  // --- moving (controllers.js calls this in place of updatePerson) --------------------------------------------------------
  function drive(dt) {
    const p = person(), P = p.position, roo = built.roo, k = cm.keys;
    // (seen here, before `last` is moved on: this runs ahead of update() in the frame)
    if (Math.hypot(P.x - last.x, P.z - last.z) > 15) return end('teleport');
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
    cast?.hidePlayer(true); // (the person you see on foot is the cast's: not inside the kangaroo)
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
    kickAt = t; kicks++;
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
        if (!tumbling.some((q) => q.c === c)) tumbling.push({ c, t: 0, dir: u.ux * fz - u.uz * fx >= 0 ? 1 : -1 });
      }
    }
    for (const r of rangers) { const q = r.car.position; if (inFront(q.x, q.z, CONFIG.kickReach + 2)) r.car.box()?.knock(fx * 12, fz * 12, 3); }
    if (!kidsMode()) for (const q of trafficSystem.peds) if (q.placed && !q.dead && !q.actor && inFront(q.x, q.z, CONFIG.kickReach)) trafficSystem.killPed(q, P.x, P.z);
    knockdown?.kick(P.x + fx * 3, P.z + fz * 3, 4, fx * 14, fz * 14);
    trafficSystem.scarePeds?.(P.x, P.z, 24);
    thump();
    if (cars) { cameraSystem.shake?.(0.5); score += cars; hud(); }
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

  let hiss = null;
  function pfft(d) {
    const au = getAudio(), ctx = au?.context;
    if (!ctx || ctx.state !== 'running' || !au.mix) return;
    if (!hiss) { hiss = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate); const s = hiss.getChannelData(0); for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1; }
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), at = ctx.currentTime;
    n.buffer = hiss; f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8;
    g.gain.setValueAtTime(0.001, at); g.gain.exponentialRampToValueAtTime(0.3 / (1 + d / 25), at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
    n.connect(f); f.connect(g); g.connect(au.mix); n.start(at);
  }

  // --- the rangers --------------------------------------------------------------------------------------------------------
  function sendRanger(held = null) {
    const P = person().position, h = person().heading, gps = mapSystem?.gps || createGps();
    // the shortest way in from any side: some starts are only reached the long way round (a kilometre from the roll, by the river)
    let pts = null, best = CONFIG.spawnBack * 2.5;
    for (const a of [Math.PI, Math.PI / 2, -Math.PI / 2, 0]) {
      const r = gps.route(P.x + Math.sin(h + a) * CONFIG.spawnBack, P.z + Math.cos(h + a) * CONFIG.spawnBack, P.x, P.z)?.pts;
      if (!(r?.length > 2)) continue;
      const len = r.reduce((n, q, i) => (i ? n + Math.hypot(q.x - r[i - 1].x, q.z - r[i - 1].z) : 0), 0);
      if (len < best) { best = len; pts = r; }
    }
    if (!pts) pts = [{ x: P.x - Math.sin(h) * 30, z: P.z - Math.cos(h) * 30 }, { x: P.x, z: P.z }];
    if (held) { // (jammed out of range: the same ute comes in again from the last 42 m of the way)
      const near = [pts[pts.length - 1]];
      for (let i = pts.length - 1, left = 42; i > 0 && left > 0; i--) {
        const a = pts[i], b = pts[i - 1], n = Math.hypot(b.x - a.x, b.z - a.z), k = Math.min(1, left / (n || 1));
        near.unshift({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }); left -= n;
      }
      pts = near; held.car.stop(); rangers.splice(rangers.indexOf(held), 1);
    }
    const car = createPursuer({ scene, controllerManager: cm, traffic: () => trafficSystem });
    car.start({ x: pts[0].x, z: pts[0].z, file: 'strainger', color: 0xe9ece6, speed: 20, stopGap: CONFIG.stopGap + rangers.length * 7, seed: pts.map((q) => ({ x: q.x, z: q.z })) });
    rangers.push({ car, key: held?.key || `roo-ranger-${rangers.length}`, id: held?.id || RANGERS[rangers.length], out: false, next: t + 2, muzzle: null, fire: false });
    if (!held) say([LINES.rangers, LINES.second, LINES.third][rangers.length - 1]);
  }
  function stepRangers(dt) {
    // none while he is mucking about early; one for the roll, the lot for the getaway
    const want = free ? 0 : goal === 2 ? (t - goalAt > CONFIG.thirdAfter ? CONFIG.rangers : CONFIG.rangers - 1) : goal === 1 || t > CONFIG.rangersAfter ? 1 : 0;
    if (phase === 'on' && rangers.length < want && t >= nextSend) { nextSend = t + CONFIG.sendGap; sendRanger(); }
    const P = person().position;
    const jammed = phase === 'on' && rangers.find((r) => !r.out && r.stale > 9);
    if (jammed) sendRanger(jammed);
    for (const r of rangers) {
      r.car.update(dt);
      if (!r.car.root) continue;
      if (r.car.people) r.car.people.visible = !r.out; // (got out: not also still sitting in the cab)
      const q = r.car.position, d = Math.hypot(P.x - q.x, P.z - q.z);
      if (r.out || d < 45 || d < (r.near ?? 1e9) - 3) { r.near = d; r.stale = 0; } else r.stale = (r.stale || 0) + dt; // (no closer for a while)
      r.still = !r.out && r.car.speed < 1 ? (r.still || 0) + dt : 0;
      // (out within 25 m, or where the traffic has held the ute up, if that is still in range)
      if (!r.out && ((d < 25 && r.car.speed < 4) || (r.still > 3 && d < 45))) { r.out = true; r.outAt = d; r.car.park(); }
      else if (r.out && d > Math.max(45, r.outAt + 15)) { r.out = false; r.muzzle = null; r.car.release(); cast?.setGunman(r.key, r.id, null); }
      const shoot = phase === 'on' && d < CONFIG.dartRange && t > r.next && t > fireAt;
      if (r.out) { // beside the ute on the near side, the rifle up and on you
        const h = r.car.heading, s = (P.x - q.x) * Math.cos(h) - (P.z - q.z) * Math.sin(h) > 0 ? 1 : -1;
        const x = q.x + Math.cos(h) * 2.1 * s, z = q.z - Math.sin(h) * 2.1 * s, y = groundAt(x, z), yaw = Math.atan2(P.x - x, P.z - z);
        r.muzzle = cast?.setGunman(r.key, r.id, { x, y, z, heading: yaw, yaw, speed: 0, weapon: 'dart', armed: true, aiming: true, pitch: Math.atan2(P.y + 1.8 - y - 1.45, Math.hypot(P.x - x, P.z - z)), fire: shoot, dt })?.muzzle || null;
        r.at = { x, y, z };
      }
      if (shoot) {
        r.next = t + CONFIG.dartEvery; fireAt = t + 0.9;
        const from = r.muzzle ? r.muzzle.clone() : new THREE.Vector3(q.x, groundAt(q.x, q.z) + 2.4, q.z), to = new THREE.Vector3(P.x, P.y + 1.8, P.z);
        const m = built.dart(), v = to.sub(from).normalize().multiplyScalar(CONFIG.dartSpeed);
        m.position.copy(from); m.lookAt(from.clone().add(v));
        flying.push({ m, v, life: 2.5 });
        pfft(Math.hypot(P.x - from.x, P.z - from.z));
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
    // one stays in him: back, rump, thigh, shoulder
    const [bone, x, y, z] = [['spine1', 0.05, 0.17, 0], ['pelvis', -0.09, 0.16, -0.08], ['thighL', 0.13, -0.08, 0], ['spine2', -0.06, 0.15, 0], ['thighR', -0.13, -0.1, 0]][darts - 1];
    const stuck = built.dart(false), b = built.roo.bones[bone];
    stuck.scale.setScalar(0.62 / CONFIG.scale); stuck.position.set(x, y, z - 0.06);
    stuck.rotation.set(x && bone.startsWith('thigh') ? 0 : 1.1, bone.startsWith('thigh') ? -Math.sign(x) * 1.57 : 0, 0);
    b.add(stuck); built.stuck.push(stuck);
    hud();
    cameraSystem.shake?.(0.3);
    if (darts >= CONFIG.darts) { phase = 'woozy'; phaseT = 0; built.roo.setState('stunned', { restart: true }); say(LINES.woozy); }
    else say(LINES.hit[darts - 1], 4);
    return true;
  }

  // --- every frame --------------------------------------------------------------------------------------------------------
  function littleG() {
    const phone = window.__city?.phone;
    if (kidsMode() || rang || t < CONFIG.littleGAfter || phase !== 'on' || !phone || phone.busy || subT > 0) return;
    rang = phone.ring({ keep: true, from: 'Little G', onAnswer: () => { say(LINES.littleG, 6); voices?.sayText?.(LINES.littleG.slice(10), { subtitle: false, who: 'Little G', phone: true, tag: 'phone', onEnd: () => phone.end() }); hintT = 6; }, onHangUp: () => {} });
  }
  function update(dt) {
    // the roll, and Kirra's one hint
    if ((checkT -= dt) <= 0) { checkT = 1; done = eligible(); }
    if (done && !roll && !active) { roll = makeRoll(); roll.position.set(CONFIG.roll.x, groundAt(CONFIG.roll.x, CONFIG.roll.z) + 0.02, CONFIG.roll.z); scene.add(roll); }
    if (roll && !active) roll.visible = done;
    if (roll?.visible) { // (a slow wink so it can be spotted)
      const g = roll.getObjectByName('glint'), k = Math.max(0, Math.sin((performance.now() / 1000) * 2.4)) ** 6;
      g.scale.set(0.15 + k, (0.15 + k) * 2.2, 0.15 + k); g.rotation.y += dt * 2;
    }
    if (done && !active && !missionSystem.onJob && !missionSystem.busy && localStorage.getItem(HINT_KEY) !== '1' && Math.hypot(person().position.x - CONFIG.roll.x, person().position.z - CONFIG.roll.z) < 40 && (rollT += dt) > 8) {
      localStorage.setItem(HINT_KEY, '1'); say('Kirra (text): Whatever you do, do not eat the roll.', 7);
    }
    if (ui && subT > 0 && (subT -= dt) <= 0) { ui.sub.hidden = true; }
    if (ui) ui.sub.style.bottom = window.__city?.phone?.state === 'ringing' ? '130px' : ''; // (clear of the call card)
    if (hintT > 0 && (hintT -= dt) <= 0 && window.__city?.phone?.from === 'Little G') window.__city.phone.end();
    stepPuff(dt);
    stepCars(dt);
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
    if (phase !== 'won') stepRangers(dt);
    stepGoals(dt);
    if (active && phase !== 'won') hud();
  }
  /** The chase camera, pulled back and up (after the game's cameras have had their say) */
  const _d = new THREE.Vector3();
  let swing = 0;
  function applyCamera() {
    if (!active) return;
    const cam = cameraSystem.camera, P = person().position;
    _d.copy(cameraSystem.currentPos).sub(cameraSystem.currentLookAt).setY(0);
    if (_d.lengthSq() < 0.01) _d.set(-Math.sin(person().heading), 0, -Math.cos(person().heading));
    _d.normalize();
    // a pole or a bin across him: swing round it (the nearest clear angle, eased)
    // (knockable things, and any thin upright collider: signal poles, tree trunks)
    const posts = [...(knockdown?.near(P.x, P.z, 12) || []), ...cm.nearColliders(P.x, P.z, 12).filter((c) => c.maxX - c.minX < 1.4 && c.maxZ - c.minZ < 1.4 && c.maxY > P.y + 2).map((c) => ({ x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2 }))];
    const across = (a) => { const s = Math.sin(a), co = Math.cos(a), x = _d.x * co + _d.z * s, z = _d.z * co - _d.x * s; return posts.some((q) => { const dx = q.x - P.x, dz = q.z - P.z, along = dx * x + dz * z; return along > 1.5 && along < 11.5 && Math.abs(dx * z - dz * x) < 0.9; }); };
    const want = [0, 0.25, -0.25, 0.45, -0.45, 0.65, -0.65].find((a) => !across(a)) ?? 0;
    swing += (want - swing) * 0.2;
    _d.set(_d.x * Math.cos(swing) + _d.z * Math.sin(swing), 0, _d.z * Math.cos(swing) - _d.x * Math.sin(swing));
    const base = P.y - air * 0.4;
    let dist = 11;
    for (let d = 3; d <= 11; d += 1) if (blocked(P.x + _d.x * d, P.z + _d.z * d, base + 3)) { dist = Math.max(3, d - 1); break; }
    cam.position.set(P.x + _d.x * dist, base + 5.8, P.z + _d.z * dist);
    cam.lookAt(P.x, P.y + 1.8, P.z);
  }

  return {
    update, applyCamera, offer, eat, begin, get score() { return score; }, get goal() { return goal; }, get free() { return free; }, get target() { return target; },
    /** for checks: put him at (x, z) without it counting as a teleport */
    place(x, z) { const q = person().position; q.x = x; q.z = z; q.y = groundAt(x, z); last = { x, z }; }, get overShown() { return !!over && !over.hidden; }, end, kick, dartHit, blocked: (x, z, y = groundAt(x, z)) => blocked(x, z, y), wet,
    get active() { return active; }, get phase() { return phase; }, get darts() { return darts; }, get speed() { return speed; }, get air() { return air; }, get kicks() { return kicks; }, get stuck() { return built?.stuck.length || 0; },
    get kangaroo() { return built?.roo || null; }, get roll() { return roll; }, get rangers() { return rangers; }, get flying() { return flying; }
  };
}
