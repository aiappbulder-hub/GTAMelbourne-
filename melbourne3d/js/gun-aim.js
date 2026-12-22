// js/gun-aim.js: where the player on foot is looking and aiming, as in a shooter.
//
//  - The mouse: a click on the view captures it (pointer lock, raw movement where the browser has it) and it stays captured
//    until Esc, a menu, a car or a cut scene. It turns the view the whole time, gun up or not. Nothing else ever turns it:
//    no lock-on, no aim assist with a mouse.
//  - The aim: the right button, Q or AIM holds the sights up (`ads`): the view closes in, the player walks, the cone tightens.
//    The left button does it too: it shoots as it goes down, and kept down it brings the sights up (LEFT_AIM); the click that
//    first takes the mouse aims without shooting.
//    A weapon with a scope looks through it (the wheel changes its power). Mouse speed drops with the zoom, so a move of the
//    mouse covers about the same distance on screen at any power.
//  - Recoil: each shot pushes the view by the weapon's own pattern (js/weapons.js `recoil`); it settles back once firing
//    stops, and pulling the mouse down against it uses the kick up first, so the view never dips below where you aimed.
//
// `view` is what the camera draws from (js/cameras.js updateLook) and what a shot is cast along (js/gameplay.js): the same
// numbers in the same frame, so the bullet goes where the crosshair is.
import { settings } from './settings.js';

const PITCH_MAX = (80 * Math.PI) / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const FOV_THIRD = 58, FOV_FIRST = 70;
const LEFT_AIM = 180; // ms the left button is down before the sights come up (a quick click stays a shot from the hip)
const TOUCH_SENS = 0.0055; // radians per pixel of a finger drag

export function createGunAim({ canvas, cameraSystem, onFoot, canCapture, onTrigger, onZoom }) {
  let yaw = null, pitch = 0; // where the mouse has put the view
  const kick = { p: 0, y: 0, showP: 0, showY: 0, n: 0, since: 9 }; // the recoil: where it's going, and what's shown of it
  const held = { mouse: false, key: false, button: false, pad: false }; // what is holding the sights up
  let adsK = 0, zoomStep = 0, locked = false, wantLock = false, refused = 0, dropFirst = false, soft = 0;
  let lastX = null, lastY = null, avg = 0;
  const view = { on: false, yaw: 0, pitch: 0, first: false, scoped: false, k: 0, fov: FOV_THIRD };

  // ---- the mouse
  const capture = () => {
    if (locked || !canvas.requestPointerLock) return;
    wantLock = true;
    // (raw movement: no pointer acceleration from the system. Browsers without it refuse, and are asked again plainly)
    const plain = () => { try { canvas.requestPointerLock()?.catch?.(() => { refused++; }); } catch { refused++; } };
    try {
      const r = canvas.requestPointerLock({ unadjustedMovement: true });
      r?.catch?.((e) => { if (e?.name === 'NotSupportedError') plain(); else refused++; });
    } catch { plain(); }
  };
  let ours = false, triedAt = 0; // (let go of by the game, not with Esc: it may be taken back)
  const release = () => { if (document.pointerLockElement === canvas) { ours = true; document.exitPointerLock(); } };
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    if (locked) { refused = 0; dropFirst = true; avg = 0; ours = false; } else {
      if (!ours) wantLock = false;
      held.mouse = false; onTrigger(false); }
    lastX = lastY = null;
  });
  const effSens = () => settings.num('aimSens') * Math.tan((cameraSystem.camera.fov * Math.PI) / 360) / Math.tan(((view.first ? FOV_FIRST : FOV_THIRD) * Math.PI) / 360);
  /** Turn the view: dx right, dy down (pixels), k radians per pixel */
  function turn(dx, dy, k = effSens()) {
    seed();
    yaw = wrap(yaw - dx * k);
    let d = -dy * k;
    if (d < 0 && kick.showP > 0) { // (pulling down against the kick)
      const take = Math.min(kick.showP, -d);
      kick.showP -= take; kick.p = Math.max(0, kick.p - take); d += take;
    }
    pitch = clamp(pitch + d, -PITCH_MAX, PITCH_MAX);
  }
  window.addEventListener('mousemove', (e) => {
    if (!onFoot() || (!locked && !view.on && !left)) { lastX = lastY = null; return; }
    let dx, dy;
    if (locked) {
      dx = e.movementX || 0; dy = e.movementY || 0;
      if (dropFirst) { dropFirst = false; return; }
      // Chrome on Windows now and then reports a jump of half the screen as the cursor is put back in the middle. A real
      // flick builds up over several events; a jump comes out of nowhere
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      if (m > 350 && m > avg * 10 + 60) return;
      avg += (m - avg) * 0.3;
    } else {
      // (no capture to be had: the pointer's own travel turns the view)
      dx = lastX === null ? 0 : e.clientX - lastX; dy = lastX === null ? 0 : e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      if (!held.mouse && !held.key && !left && refused < 2) return;
    }
    if (dx || dy) turn(dx, dy);
  });

  const offUi = (e) => !(e.target instanceof Element && e.target.closest('button, input, select, a, [role=dialog], .pop-item, .gm-cut, .intro-card'));
  let left = false, leftAt = 0; // the left button is down, since when
  const leftAim = () => left && performance.now() - leftAt > LEFT_AIM;
  window.addEventListener('mousedown', (e) => {
    if (!offUi(e) || !onFoot() || !canCapture()) return;
    if (e.button === 2) { held.mouse = true; if (!locked) capture(); e.preventDefault(); return; }
    if (e.button !== 0) return;
    // the first click takes the mouse; from then on a click is a shot, the moment the button goes down
    if (!locked && !held.mouse) {
      if (e.target !== canvas) return;
      capture();
      left = true; leftAt = performance.now() - LEFT_AIM; seed();
      if (refused < 2) return;
      soft = 4;
    }
    left = true; leftAt = performance.now();
    onTrigger(true);
  }, true);
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) held.mouse = false;
    if (e.button === 0 && left) { left = false; onTrigger(false); }
  }, true);
  window.addEventListener('contextmenu', (e) => { if (onFoot() && offUi(e)) e.preventDefault(); });
  window.addEventListener('blur', () => { held.mouse = held.key = held.button = false; left = false; onTrigger(false); });

  // where the camera is looking now: the view takes over from there, so it never jumps
  function seed() {
    if (yaw !== null) return;
    const a = cameraSystem.currentPos, b = cameraSystem.currentLookAt, dx = b.x - a.x, dz = b.z - a.z;
    yaw = Math.atan2(dx, dz);
    pitch = clamp(Math.atan2(b.y - a.y, Math.hypot(dx, dz) || 1), -0.5, 0.3);
  }

  return {
    view, held, turn, capture, release,
    recapture() { const t = performance.now(); if (!ours || t - triedAt < 1500 || document.hidden || !document.hasFocus()) return; triedAt = t; if (refused > 3) { wantLock = false; return; } capture(); },
    turnTouch(dx, dy) { soft = Infinity; turn(clamp(dx, -120, 120), clamp(dy, -120, 120), TOUCH_SENS * (cameraSystem.camera.fov / FOV_THIRD)); },
    turnPad(x, y, dt) { if (!x && !y) return; soft = Math.max(soft, 3); const k = 2.9 * dt * (cameraSystem.camera.fov / FOV_THIRD); turn(x * Math.abs(x), y * Math.abs(y) * 0.7, k); },
    get locked() { return locked; },
    get wantsMouse() { return wantLock; },
    get ads() { return leftAim() || held.mouse || held.key || held.button || held.pad; },
    get sens() { return effSens(); },
    /** Look over the shoulder for `s` seconds more though the mouse isn't captured (a shot with J, or FIRE) */
    nudge(s) { soft = Math.max(soft, s); seed(); },
    setHeading(h, p = 0) { yaw = wrap(h); pitch = p; },
    /** Back to the follow camera at once */
    rest() { soft = 0; view.on = false; yaw = null; },
    dropAim() { held.mouse = held.key = held.button = held.pad = false; onTrigger(false); left = false; },
    /** The wheel through a scope: true when it was used */
    wheel(dir, w) {
      if (!view.scoped) return false;
      zoomStep = clamp(zoomStep - dir, 0, w.scope.length - 1);
      onZoom?.();
      return true;
    },
    /** A shot: the view kicks by the weapon's pattern */
    recoil(w, steady = 1) {
      const r = w.recoil;
      if (!r) return;
      kick.n = kick.since > w.rate * 2.2 ? 0 : kick.n + 1;
      kick.since = 0;
      const n = kick.n, climb = n < r.hold ? 1 : 0.22;
      kick.p = Math.min(0.24, kick.p + r.up * climb * steady);
      kick.y += (r.hold > 50 ? (Math.random() - 0.5) * 2 * r.side : r.side * Math.sin(n * 0.52) * Math.min(1, n / 5)) * steady;
    },
    get shotsInRow() { return kick.n; },
    resetScope() { zoomStep = 0; },
    /** One frame, before anything is posed. o: { allowed, armed, weapon, first, ready (the sights can be up), touch } */
    update(dt, o) {
      if (!Number.isFinite(soft) && !o.touch) soft = 3;
      soft = Math.max(0, soft - dt);
      const ads = o.allowed && o.armed && !o.weapon.melee && o.ready && (leftAim() || held.mouse || held.key || held.button || held.pad);
      view.on = o.allowed && (locked || ads || soft > 0 || o.first);
      if (!view.on) { yaw = null; pitch = 0; kick.p = kick.y = kick.showP = kick.showY = 0; adsK = 0; view.k = 0; view.scoped = false; view.first = false; zoomStep = 0; return ads; }
      seed();
      kick.since += dt;
      // the kick comes on fast but smoothly (two frames or so), and settles once the shots stop
      const on = 1 - Math.exp(-dt * 38);
      kick.showP += (kick.p - kick.showP) * on;
      kick.showY += (kick.y - kick.showY) * on;
      if (kick.since > Math.min(0.22, (o.weapon.rate || 0) * 1.4)) { const off = Math.exp(-dt * 8); kick.p *= off; kick.y *= off; }
      adsK = clamp(adsK + (ads ? dt / 0.13 : -dt / 0.13), 0, 1);
      view.k = adsK * adsK * (3 - 2 * adsK);
      const scoped = !!(ads && o.weapon.scope && adsK > 0.95);
      if (!scoped && !ads) zoomStep = 0;
      view.scoped = scoped;
      view.first = !!o.first;
      view.yaw = wrap(yaw + kick.showY);
      view.pitch = clamp(pitch + kick.showP, -1.5, 1.5);
      const base = view.first ? FOV_FIRST : FOV_THIRD;
      view.fov = scoped ? o.weapon.scope[zoomStep] : ads ? (o.weapon.zoom || 44) + (view.first ? 8 : 0) : base;
      return ads;
    }
  };
}
