import * as THREE from 'three/webgpu';

// Walking in through a door: a short cut scene instead of a key press (js/casino.js, js/penthouse.js, js/interiors.js).
//
// When the player on foot walks into a doorway (heading into it, for a moment: watch()), the building's module calls
// play(): the camera cuts to a fixed shot outside the door, the player walks the last steps to it (the cast's own gait,
// feet planted: cast.setPlayerPose with a speed), reaches for the handle (arm IK, the hand on the handle as it moves),
// pulls the door open on its hinge and steps through; a fade to black, the module moves the player (swap), and the
// arrival plays from a shot inside: the player walks a couple of steps in while the door there swings shut behind.
// Lift doors (slide) open after a press of the call button. Any key or a tap skips to the end. While it plays:
// body.cinematic (the HUD hidden, letterbox bars) and body.door-scene, and the movement keys are held off.
//
//  - makeSwingDoor / makeSlideDoor build the door leaves as their own meshes (their frames stay in the module's mesh).
//    A swing door opens towards its `n` side (the side it is pulled from); both of a building's doors are pulled.
//  - main.js calls update(dt) after the controllers (before the cast poses the player) and applyCamera() after the
//    follow camera.

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, k) => a + wrap(b - a) * k;
const WALK = 1.45; // m/s
const FADE = 0.32;

const mat = (color) => new THREE.MeshBasicNodeMaterial({ color, fog: false });
function boxMesh(w, h, d, color, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  return m;
}

/**
 * A hinged door leaf. hinge: the bottom of the hinge edge {x, y, z}; t: unit direction hinge -> free edge {x, z};
 * n: the side it opens towards (the side it is pulled from); w, h: the leaf's size.
 * style: { frame, panel, glass, glassFrom, glassTo, handle, thick }
 */
export function makeSwingDoor({ hinge, t, n, w, h, style = {} }) {
  const S = { frame: 0x2a1a10, panel: 0x3a2314, glass: null, glassFrom: 0.9, glassTo: h - 0.18, handle: 0xc9a24a, thick: 0.05, ...style };
  const root = new THREE.Group();
  root.position.set(hinge.x, hinge.y, hinge.z);
  // local x along t, y up, z = x cross y
  const zx = -t.z, zz = t.x;
  const zs = zx * n.x + zz * n.z > 0 ? 1 : -1; // local z sign of the pull side
  root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(t.x, 0, t.z), new THREE.Vector3(0, 1, 0), new THREE.Vector3(zx, 0, zz)));
  const pivot = new THREE.Group();
  root.add(pivot);
  const th = S.thick, fw = 0.09;
  if (S.glass !== null) {
    // a framed leaf: rails and stiles round a pane (glass in its upper part, or all of it)
    pivot.add(boxMesh(fw, h, th, S.frame, fw / 2, h / 2, 0), boxMesh(fw, h, th, S.frame, w - fw / 2, h / 2, 0));
    pivot.add(boxMesh(w, fw, th, S.frame, w / 2, h - fw / 2, 0), boxMesh(w, 0.22, th, S.frame, w / 2, 0.11, 0));
    const g0 = Math.max(0.22, S.glassFrom), g1 = Math.min(h - fw, S.glassTo);
    if (g0 > 0.23) pivot.add(boxMesh(w - 2 * fw, g0 - 0.22, th * 0.8, S.panel, w / 2, 0.22 + (g0 - 0.22) / 2, 0));
    if (g1 < h - fw - 0.01) pivot.add(boxMesh(w - 2 * fw, h - fw - g1, th * 0.8, S.panel, w / 2, (g1 + h - fw) / 2, 0));
    const pane = boxMesh(w - 2 * fw, g1 - g0, th * 0.4, S.glass, w / 2, (g0 + g1) / 2, 0);
    if (S.glassOpacity) { pane.material.transparent = true; pane.material.opacity = S.glassOpacity; pane.material.depthWrite = false; pane.renderOrder = 2; }
    pivot.add(pane);
  } else pivot.add(boxMesh(w, h, th, S.panel, w / 2, h / 2, 0));
  // a pull handle on each face, near the free edge
  for (const s of [-1, 1]) {
    pivot.add(boxMesh(0.035, 0.42, 0.035, S.handle, w - 0.14, 1.02, s * (th / 2 + 0.055)));
    for (const y of [0.85, 1.19]) pivot.add(boxMesh(0.03, 0.03, 0.06, S.handle, w - 0.14, y, s * (th / 2 + 0.028)));
  }
  const grip = new THREE.Object3D();
  grip.position.set(w - 0.14, 1.02, zs * (th / 2 + 0.055));
  pivot.add(grip);
  let angle = 0;
  const _g = new THREE.Vector3();
  return {
    kind: 'swing', root, w, h, hinge, t, n,
    get open() { return angle; },
    /** opened by `a` radians, towards n */
    setOpen(a) { angle = a; pivot.rotation.y = -zs * a; },
    /** the handle on the pull side, in the world */
    handle() { root.updateMatrixWorld(true); return grip.getWorldPosition(_g); },
    /** a point in the door's frame: u along the door from the hinge, v out on the pull side */
    at(u, v) { return { x: hinge.x + t.x * u + n.x * v, z: hinge.z + t.z * u + n.z * v }; }
  };
}

/**
 * Lift doors: two leaves meeting in the middle that slide apart. left: the bottom of one end of the opening {x, y, z};
 * t: unit direction along the opening; n: the side the player waits on; w, h: the opening. button: the call button
 * {x, y, z} (pressed before they open).
 */
export function makeSlideDoor({ left, t, n, w, h, button = null, style = {} }) {
  const S = { leaf: 0xb8924a, seam: 0x141414, ...style };
  const root = new THREE.Group();
  root.position.set(left.x, left.y, left.z);
  root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(t.x, 0, t.z), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-t.z, 0, t.x)));
  const zs = -t.z * n.x + t.x * n.z > 0 ? 1 : -1;
  const leaves = [0, 1].map((i) => {
    const g = new THREE.Group();
    g.add(boxMesh(w / 2, h, 0.03, S.leaf, 0, h / 2, 0));
    g.add(boxMesh(0.012, h, 0.035, S.seam, i ? -w / 4 + 0.006 : w / 4 - 0.006, h / 2, 0));
    g.position.set(i ? w * 0.75 : w * 0.25, 0, zs * 0.03);
    root.add(g);
    return g;
  });
  let k = 0;
  return {
    kind: 'slide', root, w, h, t, n, button,
    hinge: left,
    get open() { return k; },
    setOpen(v) { k = clamp01(v); leaves[0].position.x = w * 0.25 - k * w * 0.48; leaves[1].position.x = w * 0.75 + k * w * 0.48; },
    handle() { return button; },
    at(u, v) { return { x: left.x + t.x * u + n.x * v, z: left.z + t.z * u + n.z * v }; }
  };
}

/** A doorway's view through: a soft lit opening (warm inside a building, or the street's blue) */
export function doorwayTexture(inner = '#ffcf8a', outer = '#3a2414') {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 70, 4, 32, 70, 80);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 116, 64, 12);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDoorScene({ cm, cameraSystem, cast }) {
  const style = document.createElement('style');
  style.textContent = `
.ds-fade { position: fixed; inset: 0; background: #000; opacity: 0; pointer-events: none; z-index: 70; }
.ds-bar { position: fixed; left: 0; right: 0; height: 9vh; background: #000; z-index: 60; pointer-events: none; transition: transform .45s ease; }
.ds-bar.top { top: 0; transform: translateY(-100%); } .ds-bar.bottom { bottom: 0; transform: translateY(100%); }
body.door-scene .ds-bar { transform: none; }
.ds-skip { position: fixed; right: 14px; bottom: calc(9vh + 10px); z-index: 71; color: #fff8; font: 600 12px/1 Inter, system-ui, sans-serif; letter-spacing: .08em; display: none; pointer-events: none; }
body.door-scene .ds-skip { display: block; }
body.door-scene .intro-skip, body.door-scene .in-prompt { display: none !important; }
`;
  document.head.append(style);
  const elFade = document.createElement('div'); elFade.className = 'ds-fade';
  const bars = ['top', 'bottom'].map((s) => { const d = document.createElement('div'); d.className = `ds-bar ${s}`; return d; });
  const elSkip = document.createElement('div'); elSkip.className = 'ds-skip'; elSkip.textContent = 'TAP OR ANY KEY TO SKIP';
  document.body.append(elFade, ...bars, elSkip);

  let sc = null; // the scene playing
  let clock = 0, endedAt = -10; // (no way straight back in through the door just come out of)
  const person = () => cm.entities.person;
  const eye = new THREE.Vector3(), look = new THREE.Vector3();

  // ---- the plan: a list of timed beats, built when it starts --------------------------------------------------------------
  function planA(sp, p0) {
    const d = sp.door, y = sp.y, beats = [];
    const face = Math.atan2(-d.n.x, -d.n.z); // facing the door from the pull side
    const C = d.at(d.w / 2, 0);
    if (d.kind === 'swing') {
      const r = d.w - 0.14, a1 = 0.66;
      const S0 = d.at(d.w - 0.36, 0.62);
      const S1 = d.at(r * Math.cos(a1) + 0.36, r * Math.sin(a1) + 0.36);
      const M1 = d.at(d.w * 0.55, 0.6), M2 = d.at(d.w * 0.5, -0.1); // (through into the dark: the fade is black as they reach the doorway)
      beats.push({ kind: 'walk', from: p0, to: S0, face });
      beats.push({ kind: 'reach', dur: 0.3, at: S0, face });
      beats.push({ kind: 'pull', dur: 0.62, from: S0, to: S1, face, a0: 0, a1 });
      beats.push({ kind: 'walk', from: S1, to: M1, release: true, swing: [a1, 1.75, 0.6] });
      beats.push({ kind: 'walk', from: M1, to: M2, fade: true });
    } else {
      const S0 = d.at(d.w / 2, 0.85), M2 = d.at(d.w / 2, -0.1);
      beats.push({ kind: 'walk', from: p0, to: S0, face });
      if (d.button) beats.push({ kind: 'press', dur: 0.55, at: S0, face });
      beats.push({ kind: 'slide', dur: 0.75, at: S0, face });
      beats.push({ kind: 'walk', from: S0, to: M2, fade: true });
    }
    // the shot: outside the door, off to the side of its free edge, looking at the doorway
    const side = sp.camSide ?? (d.kind === 'swing' ? 2.4 : 1.5);
    const out = sp.camOut ?? 4.4;
    const E = { x: C.x + d.n.x * out + d.t.x * side, z: C.z + d.n.z * out + d.t.z * side };
    const L = d.at(d.w * 0.6, 0.5);
    return { beats, y, cam: { eye: new THREE.Vector3(E.x, y + 1.9, E.z), look: new THREE.Vector3(L.x, y + 1.1, L.z) } };
  }
  function planB(sp) {
    const d = sp.door, y = sp.y, beats = [];
    const from = d.at(d.w / 2, 0.15);
    const to = sp.to || d.at(d.w / 2, 1.9);
    beats.push({ kind: 'walk', from, to, close: true, unfade: true, heading: sp.heading });
    beats.push({ kind: 'stand', dur: 0.35, at: to, face: sp.heading ?? Math.atan2(to.x - from.x, to.z - from.z), close: true });
    const dx = to.x - from.x, dz = to.z - from.z, dl = Math.hypot(dx, dz) || 1;
    const E = { x: to.x + (dx / dl) * 2.5 + d.t.x * 1.0, z: to.z + (dz / dl) * 2.5 + d.t.z * 1.0 };
    const L = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
    return { beats, y, cam: { eye: new THREE.Vector3(E.x, y + 1.6, E.z), look: new THREE.Vector3(L.x, y + 1.15, L.z) } };
  }

  /**
   * Play a way through. spec: { a: { door, y }, swap(), b: { door, y, to?, heading? }, hold?, onHold?(k), fadeEl?, done?() }
   */
  function play(spec) {
    if (sc) return false;
    const p = person();
    sc = { spec, leg: 'a', plan: planA(spec.a, { x: p.position.x, z: p.position.z }), i: 0, t: 0, x: p.position.x, z: p.position.z, h: p.heading,
      fadeT: 0, swapped: false, hold: 0, fadeEl: spec.fadeEl || elFade, reachW: 0, opened: 0 };
    spec.a.door.setOpen(0);
    document.body.classList.add('cinematic', 'door-scene');
    cm.resetInput();
    return true;
  }

  function swapNow() {
    const s = sc;
    s.swapped = true;
    s.spec.a.door.setOpen(0);
    s.spec.swap?.();
    s.leg = 'b';
    s.plan = s.spec.b ? planB(s.spec.b) : { beats: [], cam: null };
    s.i = 0; s.t = 0;
    if (s.spec.b) {
      const d = s.spec.b.door;
      d.setOpen(d.kind === 'swing' ? 1.75 : 1);
      const f = s.plan.beats[0].from;
      s.x = f.x; s.z = f.z;
      const to = s.plan.beats[0].to;
      s.h = Math.atan2(to.x - f.x, to.z - f.z);
    }
  }

  function finish() {
    const s = sc;
    if (!s) return;
    if (!s.swapped) swapNow();
    if (s.spec.b) {
      s.spec.b.door.setOpen(0);
      const last = s.plan.beats[0].to;
      const h = s.spec.b.heading ?? s.h;
      cm.placePerson(last.x, s.spec.b.y, last.z, h);
    }
    sc = null;
    endedAt = clock;
    s.fadeEl.style.opacity = '0';
    if (s.fadeEl !== elFade) s.fadeEl.style.opacity = '0';
    document.body.classList.remove('cinematic', 'door-scene');
    cast?.setPlayerPose(null);
    cameraSystem?.resetForTeleport?.();
    cm.resetInput();
    s.spec.done?.();
  }

  // ---- each frame ----------------------------------------------------------------------------------------------------
  function update(dt) {
    clock += dt;
    const s = sc;
    if (!s) return;
    cm.resetInput();
    if (cm.activeMode !== 'person') { finish(); return; }
    const p = person();
    // the fade and the hold (a lift ride) between the two legs
    if (s.fading) {
      s.fadeT += dt;
      s.fadeEl.style.opacity = String(clamp01(s.fadeT / FADE));
      if (s.fadeT >= FADE && !s.swapped) { swapNow(); s.hold = 0; }
      if (s.swapped) {
        s.hold += dt;
        const H = (s.spec.hold || 0) + 0.12;
        if (s.spec.onHold) s.spec.onHold(clamp01(s.hold / H));
        if (s.hold < H) { pose(p, s, 0, null); return; }
        s.fading = false; s.unfadeT = 0;
      } else { stepBeat(dt); return; }
    }
    if (s.unfadeT !== undefined) {
      s.unfadeT += dt;
      s.fadeEl.style.opacity = String(1 - clamp01(s.unfadeT / FADE));
    }
    stepBeat(dt);
  }

  function stepBeat(dt) {
    const s = sc, p = person();
    const b = s.plan.beats[s.i];
    if (!b) { if (s.leg === 'b') finish(); else pose(p, s, 0, null); return; }
    s.t += dt;
    const d = s.leg === 'a' ? s.spec.a.door : s.spec.b?.door;
    let speed = 0, reach = null, anim = 'idle', ts = 1;
    if (b.kind === 'walk') {
      b.len ??= Math.hypot(b.to.x - b.from.x, b.to.z - b.from.z);
      b.dur ??= Math.max(0.25, b.len / WALK);
      const k = clamp01(s.t / b.dur);
      // eased at the ends only when stopping (a start from standing is a step)
      s.x = lerp(b.from.x, b.to.x, k); s.z = lerp(b.from.z, b.to.z, k);
      speed = b.len > 0.05 ? WALK : 0;
      const dir = b.len > 0.05 ? Math.atan2(b.to.x - b.from.x, b.to.z - b.from.z) : s.h;
      const want = b.face !== undefined && k > 0.75 ? lerpAngle(dir, b.face, (k - 0.75) / 0.25) : dir;
      s.h = lerpAngle(s.h, want, Math.min(1, dt * 12));
      if (b.release) {
        s.reachW = Math.max(0, s.reachW - dt * 5);
        const [a0, a1, T] = b.swing;
        d.setOpen(lerp(a0, a1, 1 - (1 - clamp01(s.t / T)) ** 2));
      }
      if (b.fade && !s.fading) { s.fading = true; s.fadeT = 0; }
      if (b.close && d) {
        // the door swings to once the player is clear of it
        const far = Math.hypot(s.x - b.from.x, s.z - b.from.z);
        if (far > (d.kind === 'swing' ? d.w * 0.9 : 0.9)) {
          b.closeT = (b.closeT || 0) + dt;
          d.setOpen(d.kind === 'swing' ? 1.75 * (1 - smooth(b.closeT / 1.0)) : 1 - smooth(b.closeT / 0.8));
        }
      }
      if (s.reachW > 0.01 && d?.kind === 'swing') { const hp = d.handle(); reach = { x: hp.x, y: hp.y, z: hp.z, w: s.reachW, left: s.left }; }
      if (s.t >= b.dur) next(s);
    } else if (b.kind === 'reach' || b.kind === 'press') {
      s.x = b.at.x; s.z = b.at.z;
      s.h = lerpAngle(s.h, b.face, Math.min(1, dt * 12));
      const hp = b.kind === 'reach' ? d.handle() : d.button;
      s.left = leftHand(s, hp);
      const k = s.t / b.dur;
      s.reachW = b.kind === 'reach' ? smooth(k / 0.9) : Math.sin(Math.PI * clamp01(k));
      reach = { x: hp.x, y: hp.y, z: hp.z, w: s.reachW, left: s.left };
      if (s.t >= b.dur) { if (b.kind === 'press') s.reachW = 0; next(s); }
    } else if (b.kind === 'pull') {
      const k = clamp01(s.t / b.dur), kk = smooth(k);
      d.setOpen(lerp(b.a0, b.a1, kk));
      // a step back as the door comes, still facing it
      const kb = smooth((k - 0.2) / 0.8);
      s.x = lerp(b.from.x, b.to.x, kb); s.z = lerp(b.from.z, b.to.z, kb);
      s.h = lerpAngle(s.h, b.face, Math.min(1, dt * 12));
      const step = Math.hypot(b.to.x - b.from.x, b.to.z - b.from.z);
      if (k > 0.2 && k < 0.95) { anim = 'back'; ts = Math.max(0.5, (step / (b.dur * 0.8)) / 1.05); }
      const hp = d.handle();
      s.reachW = 1;
      reach = { x: hp.x, y: hp.y, z: hp.z, w: 1, left: s.left };
      if (s.t >= b.dur) next(s);
    } else if (b.kind === 'slide') {
      s.x = b.at.x; s.z = b.at.z;
      d.setOpen(smooth(s.t / b.dur));
      if (s.t >= b.dur) next(s);
    } else if (b.kind === 'stand') {
      s.x = b.at.x; s.z = b.at.z;
      s.h = lerpAngle(s.h, b.face, Math.min(1, dt * 8));
      if (b.close && d) { b.closeT = (b.closeT || 0) + dt; if (d.open > 0) d.setOpen(Math.max(0, d.open - dt * (d.kind === 'swing' ? 2.4 : 1.4))); }
      if (s.t >= b.dur) next(s);
    }
    // the last beat just ended the scene (next() -> finish(), which handed the body back to the controller): no pose
    // after that, or the cast's player pose is left set and the body stays at the arrival spot while the player walks
    // off without it (the "out of body" bug)
    if (sc !== s) return;
    pose(p, s, speed, reach, anim, ts);
  }
  function next(s) { s.i++; s.t = 0; if (!s.plan.beats[s.i] && s.leg === 'b') finish(); else if (!s.plan.beats[s.i] && s.leg === 'a' && !s.fading) { s.fading = true; s.fadeT = 0; } }
  // the hand nearer the handle
  function leftHand(s, hp) {
    const rx = -Math.cos(s.h), rz = Math.sin(s.h); // the right hand's side
    return (hp.x - s.x) * rx + (hp.z - s.z) * rz < 0;
  }
  function pose(p, s, speed, reach, anim = 'idle', ts = 1) {
    const y = s.leg === 'a' ? s.spec.a.y : s.spec.b?.y ?? p.position.y;
    p.position.set(s.x, y, s.z);
    p.heading = s.h;
    p.speed = 0;
    p.verticalVel = 0;
    if (p.mesh) { p.mesh.position.copy(p.position); p.mesh.rotation.y = s.h; }
    cast?.setPlayerPose(speed > 0 ? { x: s.x, y, z: s.z, heading: s.h, speed, reach } : { x: s.x, y, z: s.z, heading: s.h, anim, timeScale: ts, reach, fade: 0.2 });
  }

  function applyCamera() {
    const s = sc;
    if (!s || !s.plan.cam || !cameraSystem) return false;
    const c = s.plan.cam, cam = cameraSystem.camera;
    eye.copy(c.eye); look.copy(c.look);
    cameraSystem.currentPos.copy(eye);
    cameraSystem.currentLookAt.copy(look);
    cam.position.copy(eye);
    cam.lookAt(look);
    cam.updateMatrixWorld();
    return true;
  }

  // skip: any key, or a tap
  const onSkip = (e) => {
    if (!sc || (e.type === 'keydown' && e.repeat)) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    finish();
  };
  window.addEventListener('keydown', onSkip, true);
  window.addEventListener('pointerdown', onSkip, true);

  /**
   * Is the player walking into this door (from its pull side)? Call every frame with a state object of the caller's;
   * true once they have kept heading into it for a moment. zone: { u0, u1, v } in the door's frame.
   */
  function watch(state, door, zone, dt, allowed) {
    const p = person();
    let into = false;
    const k = cm.keys, steered = k.forward || k.backward || k.left || k.right; // (the player's own walk: not one to a car's door)
    if (allowed && !sc && steered && clock - endedAt > 1.5 && cm.activeMode === 'person') {
      const dx = p.position.x - door.hinge.x, dz = p.position.z - door.hinge.z;
      const u = dx * door.t.x + dz * door.t.z, v = dx * door.n.x + dz * door.n.z;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const facing = -(fx * door.n.x + fz * door.n.z);
      // really moving into it (the ground covered, not only the controller's speed: pressed against a wall, or just put
      // somewhere, is not walking in)
      const mx = state.px === undefined || dt <= 0 ? 0 : (p.position.x - state.px) / dt, mz = state.px === undefined || dt <= 0 ? 0 : (p.position.z - state.pz) / dt;
      const inward = -(mx * door.n.x + mz * door.n.z);
      into = u > zone.u0 && u < zone.u1 && v > 0.1 && v < zone.v && Math.abs(p.speed) > 0.5 && facing > 0.55 && inward > 0.4 && Math.hypot(mx, mz) < 12;
    }
    state.px = p.position.x; state.pz = p.position.z;
    state.dwell = into ? (state.dwell || 0) + dt : 0;
    return state.dwell > 0.18;
  }

  /** Not in a fight: no gun up, not dying, no gunmen on to the player */
  function calm() {
    if (cm.aiming) return false;
    const g = window.__city?.gameplay;
    if (g?.state?.dying) return false;
    return !g?.combat?.list?.some((m) => !m.dead && (m.alert || m.sees));
  }

  return {
    play, update, applyCamera, watch, calm, skip: finish,
    get active() { return !!sc; },
    debug() { return sc ? { leg: sc.leg, beat: sc.plan.beats[sc.i]?.kind ?? null, i: sc.i, swapped: sc.swapped, x: sc.x, z: sc.z } : null; }
  };
}
