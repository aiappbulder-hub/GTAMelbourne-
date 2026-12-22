// Standing about for a while: the picture cuts to the whole city from the air, turning slowly round where the player is. The moment
// he does anything (a key, the mouse, a touch, a pad) it swoops back down to him.
//
// Runs after the follow camera and before the scenes that take the camera over (js/main.js). It only moves the camera that the
// frame is drawn with: the follow camera carries on underneath, so there is always a place to come back to.
import * as THREE from 'three/webgpu';

export const IDLE = { after: 22, back: 1.5, radius: 640, height: 400, turn: 0.035 };

export function createIdleView({ cameraSystem, controllerManager, canvas, busy = () => false }) {
  const cam = cameraSystem.camera;
  const style = document.createElement('style');
  style.textContent = '.idle-hide { opacity: 0 !important; transition: opacity .4s; pointer-events: none; }';
  document.head.append(style);
  let idle = 0, phase = 'off', t = 0, angle = 0, hidden = [];
  const from = { p: new THREE.Vector3(), q: new THREE.Quaternion() }, to = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  const look = new THREE.Vector3(), last = new THREE.Vector3(), smooth = (k) => k * k * (3 - 2 * k);
  const wake = () => { idle = 0; if (phase === 'up') begin(); };
  for (const e of ['keydown', 'pointerdown', 'wheel', 'touchstart']) window.addEventListener(e, wake, { capture: true, passive: true });
  window.addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) wake(); }, { capture: true, passive: true });

  function hud(on) { // everything on the page but the picture itself
    for (const el of hidden) el.classList.remove('idle-hide');
    hidden = [];
    if (on) return;
    for (let n = canvas; n && n !== document.body; n = n.parentElement) for (const s of n.parentElement?.children || []) if (s !== n && s.nodeType === 1 && !/^(SCRIPT|STYLE|LINK)$/.test(s.tagName)) { s.classList.add('idle-hide'); hidden.push(s); }
  }
  function begin() { phase = 'down'; t = 0; from.p.copy(cam.position); from.q.copy(cam.quaternion); hud(true); }
  function stop() { if (phase === 'off') return; phase = 'off'; idle = 0; hud(true); }

  function update(dt) {
    const e = controllerManager.getActiveEntity(), P = e.position;
    const moved = Math.abs(e.speed || 0) > 0.2 || last.distanceToSquared(P) > 0.01;
    last.copy(P);
    if (controllerManager.activeMode !== 'person' || busy()) { if (phase === 'up') begin(); else if (phase === 'off') idle = 0; if (busy() === 'now') stop(); if (phase === 'off') return; }
    if (moved) wake(); else idle += dt;
    if (phase === 'off') {
      if (idle < IDLE.after) return;
      phase = 'up'; t = 0;
      angle = Math.atan2(cam.position.x - P.x, cam.position.z - P.z);
      hud(false);
    }
    t += dt;
    if (phase === 'up') {
      angle += IDLE.turn * dt;
      cam.position.set(P.x + Math.sin(angle) * IDLE.radius, P.y + IDLE.height, P.z + Math.cos(angle) * IDLE.radius);
      look.set(P.x, P.y + 40, P.z);
      cam.lookAt(look);
      from.p.copy(cam.position); from.q.copy(cam.quaternion);
    } else { // down: over to above him first, then down to the shoulder, so that it doesn't come through the towers
      const k = Math.min(1, t / IDLE.back);
      to.p.copy(cam.position); to.q.copy(cam.quaternion);
      if (k >= 1) { stop(); return; }
      const h = smooth(Math.min(1, k * 1.35)), v = k * k * (0.4 + 0.6 * k);
      cam.position.set(from.p.x + (to.p.x - from.p.x) * h, from.p.y + (to.p.y - from.p.y) * v, from.p.z + (to.p.z - from.p.z) * h);
      if (k < 0.75) { look.set(P.x + (cam.position.x - P.x) * 0.02, P.y + 1.6, P.z + (cam.position.z - P.z) * 0.02 + 0.01); cam.lookAt(look); from.q.copy(cam.quaternion); } else cam.quaternion.copy(from.q).slerp(to.q, smooth((k - 0.75) / 0.25));
    }
    cam.updateMatrixWorld();
  }
  return { update, stop, wake, get phase() { return phase; }, get idle() { return idle; }, set idle(v) { idle = v; } };
}
