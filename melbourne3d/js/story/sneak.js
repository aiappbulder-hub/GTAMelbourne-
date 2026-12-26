// js/story/sneak.js: the sneaking rules of mission 6, "Breakout" (docs/story/SCRIPT_2026.md): guards on rounds with torches, the
// prison's two tower lights, cover to hide behind, a meter that fills while you are seen, and a quick black fade back to the last
// cover when it is full. Forgiving on purpose. No weapon needed, only walking.
import * as THREE from 'three/webgpu';
import { giveProp, act } from './props.js';

export const SNEAK = {
  range: 9, fov: 70, eye: 1.6, chest: 1.05,
  seen: 0.65, near: 1.25, // meter per second at the far end of the torch, and up close
  light: 0.55, fall: 0.5, warn: 0.2, hide: 1.3, grace: 2,
  speed: 1.15, pause: 2.2
};
const D2R = Math.PI / 180;

/** The fraction of the way from a to b at which a box in `list` taller than `top` is first met, or 1 */
export function hitAt(list, a, b) {
  let best = 1;
  const d = [b.x - a.x, b.y - a.y, b.z - a.z], o = [a.x, a.y, a.z];
  for (const c of list) {
    const lo = [c.minX, c.minY ?? -1e9, c.minZ], hi = [c.maxX, c.maxY ?? 1e9, c.maxZ];
    let t0 = 0, t1 = best;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-6) { if (o[k] < lo[k] || o[k] > hi[k]) { t1 = -1; break; } continue; }
      let u = (lo[k] - o[k]) / d[k], v = (hi[k] - o[k]) / d[k];
      if (u > v) [u, v] = [v, u];
      t0 = Math.max(t0, u); t1 = Math.min(t1, v);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t1 >= 0) best = Math.min(best, t0);
  }
  return best;
}

const CSS = `
.sn-meter { position: fixed; left: 50%; top: 24%; transform: translateX(-50%); z-index: 45; display: flex; gap: 8px; align-items: center; pointer-events: none;
  padding: 6px 12px; border-radius: 999px; background: rgba(6,8,12,.72); color: #fff; font: 800 14px/1 Inter, system-ui, sans-serif; transition: opacity .2s; }
.sn-meter svg { width: 28px; height: 18px; }
.sn-meter i { display: block; width: 110px; height: 8px; border-radius: 4px; background: rgba(255,255,255,.18); overflow: hidden; }
.sn-meter b { display: block; height: 100%; background: #ffd23f; }
.sn-meter.hot b { background: #ff3b30; }
.sn-black { position: fixed; inset: 0; z-index: 46; background: #000; opacity: 0; pointer-events: none; transition: opacity .3s; display: flex; align-items: center; justify-content: center;
  color: #fff; font: 900 30px/1 Inter, system-ui, sans-serif; letter-spacing: .12em; }`;

export function createSneak({ scene, cast, controllerManager, pentridge, sub, voices }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const meter = document.createElement('div'); meter.className = 'sn-meter';
  meter.innerHTML = '<svg viewBox="0 0 28 18"><path d="M1 9C6 1 22 1 27 9C22 17 6 17 1 9Z" fill="none" stroke="#fff" stroke-width="2"/><circle cx="14" cy="9" r="4" fill="#fff"/></svg><i><b></b></i>';
  const black = document.createElement('div'); black.className = 'sn-black'; black.textContent = 'SEEN';
  document.body.append(meter, black);
  meter.style.opacity = '0';
  const bar = meter.querySelector('b');
  const C = pentridge.centre, Y = () => controllerManager.getGroundHeight(C.x, C.z - 12, 'person');
  const W = (x, z) => ({ x: C.x + x, z: C.z + z });
  // the guards' rounds (local to the prison): the north end, across the middle of the yard, and in front of the laundry
  const ROUNDS = [[[-3, -26], [8, -26], [8, -17], [-3, -17]], [[-10, 1.6], [5, 1.6]], [[10, -13], [10, -1]]];
  const MODELS = ['Police_Male_01', 'Police_Male_03', 'Police_Male_01']; // (uniforms: the game's police bodies)
  const guards = ROUNDS.map((r, i) => ({ key: `r6_guard${i}`, pts: r.map(([x, z]) => W(x, z)), id: MODELS[i], x: 0, z: 0, h: 0, leg: 1, pause: 0, sees: false }));
  const fanMat = () => new THREE.MeshBasicNodeMaterial({ color: 0xfff0b0, vertexColors: true, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const g of guards) {
    const geo = new THREE.CircleGeometry(SNEAK.range, 20, -Math.PI / 2 - (SNEAK.fov / 2) * D2R, SNEAK.fov * D2R).rotateX(-Math.PI / 2);
    const col = new Float32Array(geo.attributes.position.count * 3).fill(0.08); col.set([1, 1, 1], 0); // (bright at his feet, nothing much at the far edge)
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.fan = new THREE.Mesh(geo, fanMat()); g.fan.visible = false; g.fan.renderOrder = 9; scene.add(g.fan);
  }
  let level = 0, check = null, caughtT = 0, graceT = 0, warned = false, t = 0;
  const reset = () => {
    for (const g of guards) { g.x = g.pts[0].x; g.z = g.pts[0].z; g.leg = 1; g.pause = 0; g.h = Math.atan2(g.pts[1].x - g.x, g.pts[1].z - g.z); }
    level = 0; warned = false; graceT = SNEAK.grace;
  };
  const tall = () => pentridge.colliders.filter((c) => c.maxY - Y() > 1.05);

  function walkGuards(dt) {
    for (const [i, g] of guards.entries()) {
      let speed = 0;
      const to = g.pts[g.leg % g.pts.length], dx = to.x - g.x, dz = to.z - g.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      if (g.pause > 0) g.pause -= dt;
      else {
        const turn = Math.atan2(Math.sin(want - g.h), Math.cos(want - g.h));
        g.h += Math.max(-2.6 * dt, Math.min(2.6 * dt, turn));
        if (Math.abs(turn) < 0.4) {
          speed = SNEAK.speed;
          if (d <= speed * dt) { g.x = to.x; g.z = to.z; g.leg++; if (g.pts.length === 2 || g.leg % 2) g.pause = SNEAK.pause; }
          else { g.x += (dx / d) * speed * dt; g.z += (dz / d) * speed * dt; }
        }
      }
      // standing at the end of a leg: the torch sweeps, and the second one has a smoke
      const smoking = g.pause > 0 && i === 1;
      const h = g.pause > 0 ? g.h + Math.sin(t * 1.4 + i) * 0.45 : g.h;
      const y = controllerManager.getGroundHeight(g.x, g.z, 'person');
      const hand = { x: g.x + Math.sin(h) * 0.42 - Math.cos(h) * 0.22, y: y + 1.12, z: g.z + Math.cos(h) * 0.42 + Math.sin(h) * 0.22 };
      const reach = [hand];
      if (smoking) reach.push({ x: g.x + Math.sin(h) * 0.2 + Math.cos(h) * 0.07, y: y + 1.52 - Math.max(0, Math.sin(t * 2.2)) * 0.25, z: g.z + Math.cos(h) * 0.2 - Math.sin(h) * 0.07, left: true });
      act(cast, g.key, g.id, { x: g.x, y, z: g.z, heading: h, speed, ease: 5, reach }, 'idle');
      giveProp(g.key, 'torch'); giveProp(g.key, smoking ? 'cigarette' : null, 'left');
      g.look = h; g.y = y;
      g.fan.position.set(g.x, y + 0.08, g.z); g.fan.rotation.y = h; g.fan.visible = true;
    }
  }

  /** Set the player down at the last cover, facing the laundry */
  function backToCover() {
    const p = controllerManager.entities.person, door = pentridge.spots.laundryDoor;
    p.position.set(check.x, controllerManager.getGroundHeight(check.x, check.z, 'person'), check.z);
    p.speed = 0; p.heading = Math.atan2(door.x - check.x, door.z - check.z);
    reset();
  }

  return {
    get level() { return level; },
    get checkpoint() { return check; },
    get caught() { return caughtT > 0; },
    guards,
    start() { check = { ...pentridge.spots.start }; caughtT = 0; reset(); },
    update(dt) {
      t += dt;
      const P = controllerManager.entities.person, p = P.position;
      if (caughtT > 0) {
        const was = caughtT;
        caughtT -= dt;
        controllerManager.resetInput();
        if (was > 1.1 && caughtT <= 1.1) backToCover();
        if (caughtT <= 0.7) black.style.opacity = '0';
        walkGuards(0);
        return;
      }
      walkGuards(dt);
      // the covers: each one reached becomes where a catch puts you back
      let hidden = false;
      for (const [i, c] of [...pentridge.spots.cover, pentridge.spots.laundryDoor].entries()) {
        const d = Math.hypot(p.x - c.x, p.z - c.z);
        if (d < SNEAK.hide) hidden = true;
        if (d < 2 && i >= (check.i ?? -1) && level < 0.3) check = { x: c.x, z: c.z, i };
      }
      let rate = 0;
      const boxes = tall();
      for (const g of guards) {
        const dx = p.x - g.x, dz = p.z - g.z, d = Math.hypot(dx, dz);
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - g.look), Math.cos(Math.atan2(dx, dz) - g.look)));
        g.sees = (d < 1 || d < SNEAK.range && off < (SNEAK.fov / 2) * D2R) && hitAt(boxes, { x: g.x, y: g.y + SNEAK.eye, z: g.z }, { x: p.x, y: p.y + SNEAK.chest, z: p.z }) === 1;
        g.fan.material.color.setHex(g.sees ? 0xffa040 : 0xfff0b0);
        g.fan.material.opacity = g.sees ? 0.5 : 0.34;
        if (g.sees) rate = Math.max(rate, SNEAK.near - (SNEAK.near - SNEAK.seen) * Math.min(1, d / SNEAK.range));
      }
      if (!hidden && pentridge.lit(p.x, p.z) && p.x < C.x + 12) rate = Math.max(rate, SNEAK.light);
      if (graceT > 0) { graceT -= dt; rate = 0; }
      level = Math.max(0, Math.min(1, level + (rate > 0 ? rate : -SNEAK.fall) * dt));
      if (level > SNEAK.warn && !warned) {
        warned = true;
        sub('Guard: Oi! Who\'s that?', 2.5);
        voices?.sayText('Oi! Who\'s that?', { subtitle: false, who: 'Guard' });
      }
      if (level <= 0.02) warned = false;
      meter.style.opacity = level > 0.02 ? '1' : '0';
      meter.classList.toggle('hot', level > 0.55);
      bar.style.width = `${Math.round(level * 100)}%`;
      if (level >= 1) {
        caughtT = 1.4; level = 0;
        meter.style.opacity = '0'; black.style.opacity = '1';
        sub('Guard: Got you! Back inside.', 1.6);
      }
    },
    stop() {
      for (const g of guards) { g.fan.visible = false; giveProp(g.key, null); giveProp(g.key, null, 'left'); act(cast, g.key, null, null); }
      meter.style.opacity = '0'; black.style.opacity = '0'; level = 0; caughtT = 0;
    }
  };
}
