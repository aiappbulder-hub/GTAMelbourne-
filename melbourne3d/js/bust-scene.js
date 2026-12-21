import * as THREE from 'three/webgpu';

// BUSTED: the arrest cut scene (the wanted level's bust, js/wanted.js busted(); skipped with Esc, any key or a tap).
//
//   1. close   two officers (the detailed Rocketbox police models) walk up; the player puts their hands up
//   2. turn    the player is turned round, hands still up, then the arms are brought down behind the back
//   3. cuff    the wrists are together behind the spine and a pair of handcuffs (two rings and a chain) is on them: held
//              until the station (the arm bones are solved to the points behind the back, people.js reachArm)
//   4. walk    the officers walk them to a police car, Sgt Dolan holding their arm
//   5. seat    the rear door opens, a hand on the head, in they go, the door shuts
//   6. drive   the car pulls away; a fade to black
//   7. station a simple station front with a blue POLICE sign; the cuffs come off at the front steps, the player is let go.
//      The fine and the wanted level were dealt with by wanted.js when the bust began (wanted 0 throughout).
//
// The bad cop is Senior Sergeant Rex Dolan (invented): sarcastic, crooked, menacing, a thick Aussie accent. His lines
// (data/character-voices.json, character 'dolan', made with tools/voices/generate.py) are picked at random per stage, so
// repeated busts vary. A line with no recording shows as a caption instead.
//
//  - main.js calls update(dt) before the cast poses the player, applyCamera() after the follow camera (it also keeps the
//    cuffs on the wrists, which have just been posed).
//  - body.cinematic and body.bust-scene while it plays (the HUD hidden); the movement keys are held off.

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, k) => a + wrap(b - a) * k;

const COP_A = 'Police_Male_01', COP_B = 'Police_Male_03'; // (Dolan, and his partner)
const WALK = 1.45; // m/s
const CAR_DIST = 7; // m from the arrest to the police car
const CUFF_AT = 0.8; // s into the cuffing stage
// the station: a free-standing front (the CBD, by Russell St x La Trobe St, where Victoria Police's old HQ was); its steps face +z
const STATION = { x: 262, z: -716 };
const DURS = { close: 2.8, turn: 2.2, cuff: 3.4, seat: 2.6, drive: 3.0, station: 6.2 };
const FALLBACK = {
  close: ["Easy now. You're not going anywhere, mate."],
  cuff: ["Turn around, sunshine. Hands behind your back."],
  walk: ['Move it. Mind your head, and mind your manners.'],
  seat: ["In you get. Watch the head. Oh, whoops."],
  release: ["Off you pop. And don't let me catch you on my patch again."]
};

const CSS = `
.bs-fade { position: fixed; inset: 0; background: #000; opacity: 0; pointer-events: none; z-index: 70; }
.bs-bar { position: fixed; left: 0; right: 0; height: 10vh; background: #000; z-index: 60; pointer-events: none; display: none; }
.bs-bar.top { top: 0; } .bs-bar.bottom { bottom: 0; }
body.bust-scene .bs-bar { display: block; }
.bs-title { position: fixed; left: 50%; top: 14vh; transform: translateX(-50%); z-index: 61; display: none; color: #ff3b3b; letter-spacing: .3em; text-shadow: 0 2px 8px #000;
  font: 900 34px/1 'JetBrains Mono', monospace; pointer-events: none; }
body.bust-scene .bs-title { display: block; }
.bs-skip { position: fixed; right: 14px; bottom: calc(10vh + 10px); z-index: 71; color: #fffa; font: 600 12px/1 Inter, system-ui, sans-serif; letter-spacing: .08em; display: none; pointer-events: none; }
body.bust-scene .bs-skip { display: block; }
.bs-cap { position: fixed; left: 50%; bottom: calc(10vh + 34px); transform: translateX(-50%); z-index: 61; max-width: min(640px, 90vw); padding: 6px 12px; border-radius: 8px;
  background: rgba(0,0,0,.6); color: #fff; font: 500 15px/1.4 Inter, system-ui, sans-serif; text-align: center; display: none; }
.bs-cap b { color: #7fb8ff; margin-right: 6px; }
body.bust-scene .hud, body.bust-scene .gp-say { display: none !important; }
`;

const metal = () => new THREE.MeshStandardNodeMaterial({ color: 0xc9ced6, roughness: 0.28, metalness: 0.9 });
const flat = (color) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.7 });

/** Handcuffs: two rings and a short chain, fitted to two wrist points each frame (fit(a, b)) */
function makeCuffs() {
  const g = new THREE.Group();
  g.name = 'Handcuffs';
  const m = metal();
  const ring = () => { const r = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.0095, 8, 18), m); g.add(r); return r; };
  const rings = [ring(), ring()];
  const links = [];
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0045, 6, 10), m); g.add(l); links.push(l); }
  g.visible = false;
  const up = new THREE.Vector3(0, 0, 1), d = new THREE.Vector3(), q = new THREE.Quaternion();
  g.userData.fit = (a, b) => {
    d.subVectors(b, a);
    const len = d.length() || 1e-3;
    d.divideScalar(len);
    // the rings lie round the wrists (their axis along the forearm, here along the line the wrists make with the world's up
    // dropped: a good enough tilt for pieces this small), the links bridge the gap
    q.setFromUnitVectors(up, new THREE.Vector3(0, 1, 0));
    rings[0].position.copy(a); rings[1].position.copy(b);
    rings.forEach((r) => r.quaternion.copy(q));
    links.forEach((l, i) => { l.position.lerpVectors(a, b, (i + 1) / 4); l.quaternion.setFromUnitVectors(up, d); l.rotation.z += i * 1.2; });
  };
  return g;
}

/** The police station front: a low civic building, a blue lamp and a lit POLICE sign over the door, steps down to the street */
function makeStation() {
  const g = new THREE.Group();
  g.name = 'PoliceStation';
  const add = (w, h, d, color, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || flat(color)); m.position.set(x, y, z); g.add(m); return m; };
  const glass = new THREE.MeshStandardNodeMaterial({ color: 0x2a4a68, roughness: 0.08, metalness: 0.4, transparent: true, opacity: 0.85 });
  add(18, 10, 4, 0xd9d4c8, 0, 5, -2.3); // the front: a cream render
  add(18.6, 0.5, 4.6, 0x8a857b, 0, 10.25, -2.3); // the cornice
  add(18.2, 0.9, 0.12, 0x0a3d9c, 0, 3.55, -0.26); // a blue band along the front
  for (const x of [-9, 9]) add(0.7, 10, 0.4, 0xb9b3a6, x, 5, -0.2); // corner pilasters
  for (const x of [-6.2, -3.4, 3.4, 6.2]) for (const y of [1.9, 6.4]) { // windows: frame, glass, sill
    add(1.9, 2.5, 0.1, 0xf2f2f2, x, y, -0.25); add(1.6, 2.2, 0.12, 0, x, y, -0.22, glass); add(2.2, 0.15, 0.3, 0xb9b3a6, x, y - 1.35, -0.12);
  }
  for (const x of [-2.1, 0.0, 2.1]) add(0.5, 2.2, 0.1, 0xf2f2f2, x, 6.4, -0.25); // (the middle floor's piers)
  // the entrance: a white frame, two glass doors with push bars, a canopy with a blue and white chequer edge
  add(4.0, 3.5, 0.2, 0xf2f2f2, 0, 1.75, -0.22);
  for (const x of [-0.95, 0.95]) { add(1.7, 3.1, 0.1, 0, x, 1.55, -0.1, glass); add(1.8, 0.1, 0.14, 0xf2f2f2, x, 3.1, -0.08); add(0.06, 1.0, 0.1, 0xcfd3d8, x + (x < 0 ? 0.65 : -0.65), 1.4, 0.0); }
  add(0.1, 3.1, 0.14, 0xf2f2f2, 0, 1.55, -0.08);
  add(5.2, 0.3, 1.8, 0x3a3f46, 0, 3.75, 0.7); // the canopy
  for (let i = 0; i < 13; i++) add(0.4, 0.2, 0.06, i % 2 ? 0xf2f2f2 : 0x0a3d9c, -2.4 + i * 0.4, 3.68, 1.62);
  for (let i = 0; i < 3; i++) add(6 - i * 0.2, 0.14 * (3 - i), 0.55, 0x9a968d, 0, 0.07 * (3 - i), 0.8 + i * 0.55); // the steps
  add(0.12, 0.9, 0.12, 0x333333, -2.5, 0.45 + 0.4, 2.2); add(0.12, 0.9, 0.12, 0x333333, 2.5, 0.45 + 0.4, 2.2); // (rail posts)
  // the sign: the classic blue and white POLICE, a lit panel over the door
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#0a3d9c'; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = '#fff'; x.lineWidth = 7; x.strokeRect(7, 7, 498, 114);
  x.fillStyle = '#fff'; x.font = '900 84px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('POLICE', 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), new THREE.MeshBasicNodeMaterial({ map: tex, fog: false }));
  sign.position.set(0, 4.75, -0.12);
  sign.name = 'PoliceSign';
  g.add(sign);
  // the blue lamp: a lantern on a bracket beside the door
  add(0.08, 0.08, 0.5, 0x333333, 2.9, 3.3, 0.1);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.45, 14), new THREE.MeshBasicNodeMaterial({ color: 0x3a86ff, fog: false }));
  lamp.position.set(2.9, 3.0, 0.4);
  g.add(lamp);
  g.visible = false;
  return g;
}

export function createBustScene({ scene, cm, cameraSystem, cast, voices = null, getGameplay = () => window.__city?.gameplay, selectMode = () => {} }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const elFade = Object.assign(document.createElement('div'), { className: 'bs-fade' });
  const bars = ['top', 'bottom'].map((s) => Object.assign(document.createElement('div'), { className: `bs-bar ${s}` }));
  const elTitle = Object.assign(document.createElement('div'), { className: 'bs-title', textContent: 'BUSTED' });
  const elSkip = Object.assign(document.createElement('div'), { className: 'bs-skip', textContent: 'ESC OR TAP TO SKIP' });
  const elCap = Object.assign(document.createElement('div'), { className: 'bs-cap' });
  document.body.append(elFade, ...bars, elTitle, elSkip, elCap);

  cast?.preload?.([COP_A, COP_B]);
  const person = () => cm.entities.person;
  const ground = (x, z) => cm.getGroundHeight(x, z, 'person') ?? 0;

  const cuffs = makeCuffs();
  const station = makeStation();
  scene.add(cuffs, station);
  let car = null; // { root, wheels, door }
  let sc = null;
  const eye = new THREE.Vector3(), look = new THREE.Vector3();
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();

  function buildCar() {
    return import('./rcc-police.js').then(({ buildPoliceCruiser }) => {
      const c = buildPoliceCruiser();
      // the rear door on the car's right (local -x): a leaf hinged at its front edge, swinging out
      const hinge = new THREE.Group();
      hinge.position.set(-0.94, 0, -0.1);
      // a real door: a skin below the window line with the blue band, a frame round a dark pane above it, a handle
      const white = flat(0xf2f4f6), glassM = new THREE.MeshStandardNodeMaterial({ color: 0x1a2430, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.75 });
      const part = (w, h, d, mat, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(0, y, z); hinge.add(m); return m; };
      part(0.075, 0.52, 0.98, white, 0.71, -0.5); // the skin (0.45 to 0.97 m)
      part(0.082, 0.14, 0.98, flat(0x0a3d9c), 0.62, -0.5); // the blue band
      part(0.07, 0.05, 0.98, white, 1.4, -0.5); // the top of the frame
      part(0.07, 0.4, 0.05, white, 1.2, -0.04); // the front pillar
      part(0.07, 0.4, 0.06, white, 1.2, -0.97); // the rear pillar
      part(0.02, 0.39, 0.86, glassM, 1.19, -0.5); // the window
      part(0.1, 0.03, 0.16, flat(0x2a2d31), 0.92, -0.18); // the handle
      c.root.add(hinge);
      hinge.visible = false;
      c.door = hinge;
      c.root.visible = false;
      scene.add(c.root);
      return c;
    });
  }
  buildCar().then((c) => { car = c; }).catch(() => {});

  // ---- the lines -----------------------------------------------------------------------------------------------------
  function dolan(stage) {
    const l = voices?.bustLine?.(stage, null);
    if (l) { l.play(); elCap.style.display = 'none'; return; }
    const t = FALLBACK[stage]?.[0];
    if (t) { elCap.innerHTML = ''; const b = document.createElement('b'); b.textContent = 'Sgt. Dolan'; elCap.append(b, t); elCap.style.display = 'block'; sc.capT = 3; }
  }

  // ---- starting ------------------------------------------------------------------------------------------------------
  /** Play the arrest. opts: { fine, onDone() }. false when one is already playing */
  function start(opts = {}) {
    if (sc) return false;
    sc = { opts, stage: 'wait', t: 0, clock: 0, said: new Set(), fadeK: 0, cuffed: false, capT: 0, hands: 0, behind: 0, hist: { wrist: null } };
    document.body.classList.add('cinematic', 'bust-scene');
    voices?.stopAll?.();
    cm.resetInput();
    const g = getGameplay();
    if (cm.activeMode !== 'person') { try { g?.exitCar?.(true); } catch { /* not in a car */ } if (cm.activeMode !== 'person') selectMode('person'); }
    return true;
  }

  // the arrest's frame: O the arrest point, F the way the officers come from, Rv across
  function frame() {
    const p = person();
    const O = { x: p.position.x, z: p.position.z };
    // the officers come from where the player is facing, unless nothing is there
    const F = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
    const Rv = { x: F.z, z: -F.x };
    const at = (f, r) => ({ x: O.x + F.x * f + Rv.x * r, z: O.z + F.z * f + Rv.z * r });
    // the car is behind the player once they have turned (at -F)
    const C = at(-CAR_DIST, 0);
    const hc = Math.atan2(F.z, -F.x); // the car's right side (local -x) faces +F: towards the arrest
    const cf = { x: Math.sin(hc), z: Math.cos(hc) }; // the car's forward
    const carAt = (side, lon) => ({ x: C.x + F.x * side + cf.x * lon, z: C.z + F.z * side + cf.z * lon }); // side: towards the arrest
    sc.fr = { O, F, Rv, at, C, hc, cf, carAt, h0: Math.atan2(F.x, F.z), y: ground(O.x, O.z) };
    sc.door = carAt(1.0, -0.6); // beside the rear door, outside it
    sc.seat = carAt(-0.38, -0.62); // (the rear seat on the near side)
    sc.carY = ground(C.x, C.z);
    sc.carOff = 0;
    sc.carAtCam = carAt;
    if (car) { car.root.visible = true; car.root.position.set(C.x, sc.carY, C.z); car.root.rotation.y = hc; car.door.visible = true; car.door.rotation.y = 0; }
  }

  const stageOrder = ['close', 'turn', 'cuff', 'walk', 'seat', 'drive', 'station'];
  function go(stage) { sc.stage = stage; sc.t = 0; sc.said.clear(); }
  const once = (key, fn) => { if (!sc.said.has(key)) { sc.said.add(key); fn(); } };

  // ---- the poses --------------------------------------------------------------------------------------------------------
  // the hands: up (w) or behind the back (b) of a body at (x, y, z) facing h
  function reachOf(x, y, z, h, up, behind) {
    const fw = { x: Math.sin(h), z: Math.cos(h) }, rt = { x: -Math.cos(h), z: Math.sin(h) }; // (the body's right)
    const out = [];
    for (const left of [false, true]) {
      const s = left ? -1 : 1;
      if (up > 0.01) out.push({ x: x + fw.x * 0.12 + rt.x * s * 0.3, y: y + 1.88, z: z + fw.z * 0.12 + rt.z * s * 0.3, w: up, left });
      if (behind > 0.01) out.push({ x: x - fw.x * 0.3 + rt.x * s * 0.055, y: y + 0.93, z: z - fw.z * 0.3 + rt.z * s * 0.055, w: behind, left });
    }
    return out;
  }
  function setPlayer(x, z, h, o = {}) {
    const y = o.y ?? ground(x, z);
    const reach = reachOf(x, y, z, h, o.up || 0, o.behind || 0);
    if (o.holdArm) reach.push(o.holdArm);
    const p = person();
    p.position.set(x, y, z);
    p.heading = h;
    p.speed = 0;
    p.verticalVel = 0;
    if (p.mesh) { p.mesh.position.copy(p.position); p.mesh.rotation.y = h; }
    cast?.setPlayerPose(o.speed ? { x, y, z, heading: h, speed: o.speed, reach } : { x, y, z, heading: h, anim: o.anim || 'idle', timeScale: 1, reach, fade: 0.25 });
    sc.px = x; sc.pz = z; sc.ph = h; sc.py = y;
  }
  function setCop(key, id, x, z, h, o = {}) {
    const y = ground(x, z);
    cast?.setActor(`bust_${key}`, id, { x, y, z, heading: h, ...(o.speed ? { speed: o.speed } : {}), reach: o.reach || [] }, o.anim || 'idle');
    sc[key] = { x, y, z, h };
  }

  function update(dt) {
    if (!sc) return;
    dt = Math.min(dt, 0.1);
    cm.resetInput();
    sc.clock += dt;
    if (sc.capT > 0) { sc.capT -= dt; if (sc.capT <= 0) elCap.style.display = 'none'; }
    if (sc.stage === 'wait') {
      // out of any car first (a frame or two)
      sc.t += dt;
      if (cm.activeMode === 'person' || sc.t > 1.5) { frame(); go('close'); } else return;
    }
    sc.t += dt;
    const S = sc.fr, t = sc.t, st = sc.stage;
    const F = S.F;
    const faceF = S.h0, faceAway = wrap(S.h0 + Math.PI);
    sc.fadeK = 0;

    if (st === 'close') {
      const k = smooth(t / 2.2);
      const aP = S.at(lerp(5.5, 1.5, k), 0.55), bP = S.at(lerp(6.2, 1.9, k), -0.8);
      const toP = wrap(S.h0 + Math.PI);
      setCop('a', COP_A, aP.x, aP.z, toP, { speed: k < 1 ? WALK + 0.3 : 0 });
      setCop('b', COP_B, bP.x, bP.z, toP, { speed: k < 1 ? WALK + 0.3 : 0 });
      sc.hands = smooth((t - 0.5) / 0.9);
      setPlayer(S.O.x, S.O.z, faceF, { up: sc.hands });
      once('l', () => dolan('close'));
      cam(S.at(-3.0, 2.4), 1.65, S.at(2.0, 0), 1.25);
      if (t > DURS.close) go('turn');
    } else if (st === 'turn') {
      const k = smooth(t / 1.6);
      const h = lerpAngle(faceF, faceAway, k);
      sc.hands = 1 - smooth((t - 0.9) / 0.9);
      sc.behind = smooth((t - 1.0) / 1.0);
      setPlayer(S.O.x, S.O.z, h, { up: sc.hands, behind: sc.behind });
      const aP = S.at(1.55, 0.55 - 0.55 * smooth(t / DURS.turn)), bP = S.at(1.9, -0.9);
      setCop('a', COP_A, aP.x, aP.z, wrap(S.h0 + Math.PI), { reach: [{ ...armAt(S.O, 1.25, k), w: 0.8 * k, left: false }] });
      setCop('b', COP_B, bP.x, bP.z, wrap(S.h0 + Math.PI));
      cam(S.at(3.4, 1.5), 1.6, S.O, 1.25);
      if (t > DURS.turn) go('cuff');
    } else if (st === 'cuff') {
      setPlayer(S.O.x, S.O.z, faceAway, { behind: 1 });
      const aP = S.at(0.95, 0.15), bP = S.at(1.9, -0.9);
      const wr = wristPoint();
      setCop('a', COP_A, aP.x, aP.z, wrap(S.h0 + Math.PI), { reach: wr ? [{ x: wr.x, y: wr.y, z: wr.z, w: 1, left: false }, { x: S.O.x + F.x * 0.1, y: S.y + 1.35, z: S.O.z + F.z * 0.1, w: 0.6, left: true }] : [] });
      setCop('b', COP_B, bP.x, bP.z, wrap(S.h0 + Math.PI));
      once('l', () => dolan('cuff'));
      if (t > CUFF_AT) { if (!sc.cuffed) { sc.cuffed = true; } }
      // the camera: close over the shoulder at the wrists
      cam(S.at(1.55, 0.95), 1.3, S.at(-0.3, 0), 0.98);
      if (t > DURS.cuff) { go('walk'); sc.walkLen = Math.hypot(sc.door.x - S.O.x, sc.door.z - S.O.z); sc.walkDur = sc.walkLen / WALK; }
    } else if (st === 'walk') {
      const k = clamp01(t / sc.walkDur);
      const x = lerp(S.O.x, sc.door.x, k), z = lerp(S.O.z, sc.door.z, k);
      const dir = Math.atan2(sc.door.x - S.O.x, sc.door.z - S.O.z);
      const moving = k < 1;
      setPlayer(x, z, dir, { behind: 1, speed: moving ? WALK : 0 });
      const bw = { x: -Math.cos(dir), z: Math.sin(dir) }, fw = { x: Math.sin(dir), z: Math.cos(dir) };
      // Dolan at the arm, his partner ahead
      const aX = x - bw.x * 0.75 - fw.x * 0.2, aZ = z - bw.z * 0.75 - fw.z * 0.2;
      const bk = clamp01((t + 0.8) / sc.walkDur);
      const bX = lerp(S.O.x, sc.door.x, bk) + fw.x * 1.5 - bw.x * 0.1, bZ = lerp(S.O.z, sc.door.z, bk) + fw.z * 1.5 - bw.z * 0.1;
      const wr = wristPoint();
      setCop('a', COP_A, aX, aZ, dir, { speed: moving ? WALK : 0, reach: wr ? [{ x: wr.x, y: wr.y, z: wr.z, w: 0.9, left: false }] : [] });
      setCop('b', COP_B, Math.min(1, bk) < 1 ? bX : sc.door.x + fw.x * 0.6 - bw.x * 0.9, Math.min(1, bk) < 1 ? bZ : sc.door.z + fw.z * 0.6 - bw.z * 0.9, dir, { speed: bk < 1 ? WALK : 0 });
      once('l', () => dolan('walk'));
      // a following shot from the side and a little ahead
      cam({ x: x + bw.x * 3.2 + fw.x * 1.6, z: z + bw.z * 3.2 + fw.z * 1.6 }, 1.5, { x, z }, 1.15);
      if (t > sc.walkDur + 0.4) go('seat');
    } else if (st === 'seat') {
      const into = smooth(t / 1.5);
      const sx = lerp(sc.door.x, sc.seat.x, into), sz = lerp(sc.door.z, sc.seat.z, into);
      const inCar = t > 0.9;
      const toDoor = Math.atan2(sc.seat.x - sc.door.x, sc.seat.z - sc.door.z);
      const h = inCar ? S.hc + 0 : toDoor;
      const bw = { x: -Math.cos(toDoor), z: Math.sin(toDoor) };
      if (car) car.door.rotation.y = 1.25 * smooth(t / 0.7) * (1 - smooth((t - 2.0) / 0.5));
      // Dolan's hand on the head as they duck in
      const head = { x: sx, y: S.y + 1.75 - 0.25 * into, z: sz };
      const push = t > 0.45 && t < 1.5;
      setPlayer(sx, sz, h, { behind: 1, y: ground(sx, sz) + (inCar ? 0.05 : 0), anim: inCar ? 'sit' : 'idle', speed: !inCar && t < 0.9 ? 0.9 : 0 });
      setCop('a', COP_A, sc.door.x + S.F.x * 0.5 - bw.x * 0.3 * 0, sc.door.z + S.F.z * 0.5, wrap(S.h0 + Math.PI), { reach: push ? [{ x: head.x, y: head.y + 0.08, z: head.z, w: 0.9, left: false }] : [] });
      setCop('b', COP_B, sc.door.x + S.F.x * 0.8 + S.Rv.x * 1.3, sc.door.z + S.F.z * 0.8 + S.Rv.z * 1.3, wrap(S.h0 + Math.PI));
      once('l', () => dolan('seat'));
      cam(sc.carAtCam(2.6, 0.6), 1.5, sc.carAtCam(0, -0.6), 1.05);
      if (t > DURS.seat) go('drive');
    } else if (st === 'drive') {
      const v = 1.8 * t * t; // accelerating
      sc.carOff = v;
      if (car) { car.root.position.set(S.C.x + S.cf.x * v, sc.carY, S.C.z + S.cf.z * v); if (car.door) car.door.rotation.y = 0; for (const w of car.wheels) w.children[0] && (w.children[0].rotation.x -= dt * 14); }
      const sx = sc.seat.x + S.cf.x * v, sz = sc.seat.z + S.cf.z * v;
      setPlayer(sx, sz, S.hc, { behind: 1, y: ground(sx, sz) + 0.05, anim: 'sit' });
      setCop('a', COP_A, sc.door.x + S.F.x * 0.5, sc.door.z + S.F.z * 0.5, wrap(S.h0 + Math.PI));
      setCop('b', COP_B, sc.door.x + S.F.x * 0.8 + S.Rv.x * 1.3, sc.door.z + S.F.z * 0.8 + S.Rv.z * 1.3, wrap(S.h0 + Math.PI));
      cam(sc.carAtCam(4.2, 1.5), 1.7, { x: S.C.x + S.cf.x * v, z: S.C.z + S.cf.z * v }, 1.0);
      sc.fadeK = smooth((t - (DURS.drive - 0.7)) / 0.7);
      if (t > DURS.drive) toStation();
    } else if (st === 'station') {
      const T = sc.sta;
      sc.fadeK = 1 - smooth(t / 0.7);
      const walkK = smooth((t - 3.9) / 1.6);
      const px = lerp(T.x, T.x, 0) + 0, pz = T.z + 1.6 + walkK * 2.2;
      sc.hands = 1;
      const free = t > 2.6 ? smooth((t - 2.6) / 0.6) : 0;
      sc.behind = 1 - free;
      if (t > 2.5) sc.cuffsOff = true;
      setPlayer(px, pz, 0, { behind: 1 - free, speed: walkK > 0.02 && walkK < 0.98 ? 1.1 : 0, y: T.y });
      setCop('a', COP_A, T.x - 0.5, T.z + 0.6 + (t > 3.2 ? 0 : 0), 0, { anim: 'idle' });
      setCop('b', COP_B, T.x + 2.3, T.z + 1.4, wrap(Math.PI + 0.3));
      if (t > 0.6) once('l', () => dolan('release'));
      cam({ x: T.x + 3.0, z: T.z + 8.5 }, 1.7, { x: T.x, z: T.z + 1.5 }, 2.3);
      if (t > DURS.station) finish();
    }
    if (!sc) return;
    elFade.style.opacity = String(sc.fadeK);
    // the cuffs: on from CUFF_AT, until they come off on the station's steps
    cuffs.visible = sc.cuffed && !sc.cuffsOff && !(st === 'drive' && sc.fadeK > 0.95);
  }

  // the wrist the officer holds (just behind the player's right hip)
  function wristPoint() {
    const out = new THREE.Vector3();
    if (!cast?.handPos?.('player', false, out)) return null;
    return { x: out.x, y: out.y, z: out.z };
  }
  // a point at the player's upper arm (for the officer's hand on it)
  function armAt(O, y, k) { const S = sc.fr; return { x: O.x + S.F.x * 0.15 + S.Rv.x * 0.25, y: S.y + y, z: O.z + S.F.z * 0.15 + S.Rv.z * 0.25 }; }

  function toStation() {
    // the front steps: the station faces +z, we stand on its steps (ground height there; the front stands on it)
    const y = ground(STATION.x, STATION.z + 2);
    sc.sta = { x: STATION.x, z: STATION.z, y };
    station.position.set(STATION.x, y, STATION.z);
    station.visible = true;
    if (car) car.root.visible = false;
    cast?.setActor('bust_a', null, null); cast?.setActor('bust_b', null, null);
    go('station');
    sc.cuffed = true;
    sc.cuffsOff = false;
    sc.fr = { ...sc.fr, y };
    sc.hide = false;
    // the world must stream in round the new spot
    person().position.set(STATION.x, y, STATION.z + 1.6);
    cameraSystem?.resetForTeleport?.();
    if (cm.cullAt) cm.cullAt(STATION.x, STATION.z);
  }

  // ---- the camera -----------------------------------------------------------------------------------------------------------
  function cam(e, ey, l, ly) { // heights are above the ground of the scene (the arrest's, or the station's)
    const y0 = sc.stage === 'station' ? sc.sta.y : sc.fr.y;
    sc.cam = { ex: e.x, ey: y0 + ey, ez: e.z, lx: l.x, ly: y0 + ly, lz: l.z };
  }

  function applyCamera() {
    const s = sc;
    if (!s) { cuffs.visible = false; return false; }
    // cuffs on the wrists (just posed)
    if (cuffs.visible && cast?.handPos) {
      const okL = cast.handPos('player', true, _a), okR = cast.handPos('player', false, _b);
      if (okL && okR) cuffs.userData.fit(_a, _b);
      else cuffs.visible = false;
    }
    if (!s.cam || !cameraSystem) return false;
    const c = s.cam, cm_ = cameraSystem.camera;
    eye.set(c.ex, c.ey, c.ez); look.set(c.lx, c.ly, c.lz);
    cameraSystem.currentPos.copy(eye);
    cameraSystem.currentLookAt.copy(look);
    cm_.position.copy(eye);
    cm_.lookAt(look);
    cm_.updateMatrixWorld();
    return true;
  }

  function finish() {
    const s = sc;
    if (!s) return;
    const T = s.sta || { x: STATION.x, z: STATION.z, y: ground(STATION.x, STATION.z + 2) };
    sc = null;
    cuffs.visible = false;
    station.visible = false;
    if (car) { car.root.visible = false; if (car.door) car.door.visible = false; }
    cast?.setActor('bust_a', null, null); cast?.setActor('bust_b', null, null);
    cast?.setPlayerPose(null);
    elFade.style.opacity = '0';
    elCap.style.display = 'none';
    document.body.classList.remove('cinematic', 'bust-scene');
    const z = T.z + 3.8;
    cm.placePerson(T.x, ground(T.x, z), z, 0);
    cameraSystem?.resetForTeleport?.();
    cm.resetInput();
    voices?.stopAll?.();
    s.opts.onDone?.();
  }

  // skip: Esc, any key or a tap (not a held key)
  const onSkip = (e) => {
    if (!sc || (e.type === 'keydown' && e.repeat)) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    finish();
  };
  window.addEventListener('keydown', onSkip, true);
  window.addEventListener('pointerdown', onSkip, true);

  return {
    start, update, applyCamera, skip: finish,
    get active() { return !!sc; },
    /** for checks: jump to a stage of the scene */
    seek(stage, t = 0) {
      if (!sc) return false;
      if (sc.stage === 'wait') { frame(); }
      if (stage === 'walk') { sc.walkLen = Math.hypot(sc.door.x - sc.fr.O.x, sc.door.z - sc.fr.O.z); sc.walkDur = sc.walkLen / WALK; }
      if (stage === 'station' && sc.stage !== 'station') { toStation(); sc.t = t; return true; }
      if (['cuff', 'walk', 'seat', 'drive'].includes(stage)) sc.cuffed = true;
      if (['turn', 'cuff', 'walk', 'seat', 'drive'].includes(stage)) sc.behind = 1;
      go(stage); sc.t = t;
      return true;
    },
    debug() {
      if (!sc) return null;
      const out = {};
      const L = cast?.handPos?.('player', true, _a), R = cast?.handPos?.('player', false, _b);
      const p = person();
      const fw = { x: Math.sin(sc.ph ?? p.heading), z: Math.cos(sc.ph ?? p.heading) };
      if (L && R) {
        out.wristGap = +_a.distanceTo(_b).toFixed(3);
        // behind the spine: the wrists' distance back from the body's centre line (the position the player is posed at)
        out.behindL = +((_a.x - p.position.x) * fw.x + (_a.z - p.position.z) * fw.z).toFixed(3);
        out.behindR = +((_b.x - p.position.x) * fw.x + (_b.z - p.position.z) * fw.z).toFixed(3);
      }
      return { stage: sc.stage, t: +sc.t.toFixed(2), cuffs: cuffs.visible, cuffed: sc.cuffed, ...out, a: sc.a || null, b: sc.b || null, carVisible: !!car?.root.visible, carReady: !!car, stationVisible: station.visible, door: car?.door ? +car.door.rotation.y.toFixed(2) : null };
    },
    get cuffsObject() { return cuffs; },
    /** the wrist-to-wrist cuff fit, for checks: distance from each ring to its wrist */
    cuffFit() {
      if (!cuffs.visible || !cast?.handPos) return null;
      cast.handPos('player', true, _a); cast.handPos('player', false, _b);
      const r = cuffs.children;
      return { left: +r[0].position.distanceTo(_a).toFixed(3), right: +r[1].position.distanceTo(_b).toFixed(3) };
    },
    STATION
  };
}
