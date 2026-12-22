// js/bicycle.js: the player's bicycle. The city bike's model (built here, no downloads), how it rides, the bikes left standing
// about the city (walk up, F to get on, F to get off), the handlebar speed display and the first-person view over the bars.
// The rider's pose is js/bicycle-rider.js. The bike is the controllers.js 'cyclist' entity (its forward is +z, its origin on the
// ground between the wheels, +x is the rider's left); js/controllers.js, cameras.js, gameplay.js and main.js only call in here.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createContactShadowMaterial } from './tsl-materials.js';
import { PersonCrowd, PersonRig } from './pedestrians.js';
import { TELEPORT_LOCATIONS, SPAWN } from './city-config.js';

/** Everything to tune (metres, seconds, m/s; the HUD shows real km/h for the bike) */
export const BIKE = {
  top: 8.4, // pedalling flat out: 30 km/h
  sprintTop: 9.2, // Shift, out of the saddle: 33 km/h
  accel: 2.6, sprintAccel: 3.2,
  downhillMax: 11, // coasting down a hill
  rolling: 0.12, drag: 0.004, // freewheeling: m/s^2, and per (m/s)^2
  brake: 6.5,
  walkBack: 1.2, walkBackAfter: 0.6, // holding brake once stopped walks it backwards (to get off a wall)
  slopeGravity: 3.5, // how much a slope pulls (m/s^2 per unit gradient)
  yawRate: 1.9, latAccel: 6.5, steerEase: 7, // turning: quick when slow, steadier the faster you go
  maxLean: 0.55,
  crashSpeed: 6, // into a wall square on faster than this (or knocked this much slower at once): down you go
  crashTime: 2.2, crashDamage: 6,
  stepMax: 0.45, // a kerb or a step rides up; anything taller is a wall
  offSpeed: 3, // F gets off below this
  reach: 2.6, // how near to a standing bike F gets you on
  parkedShow: 130 // standing bikes are drawn within this
};

/** Where the bikes stand: a teleport place (js/melbourne-config.js) or a point, nudged off the road to the nearest clear spot */
const SPOTS = [
  { x: SPAWN.x + 6.5, z: SPAWN.z - 4, heading: 0 }, // the start
  { at: 'flinders' }, { at: 'southerncross' }, { at: 'parliament' }, { at: 'latrobe' }, { at: 'bourke' },
  { at: 'shrine', dx: 5 }, { at: 'albertpark', dx: 4 },
  { river: -1 }, { river: 1 } // the Yarra path, both banks
];
const COLOURS = [0x1668c7, 0xc62b2b, 0x1d8a5b, 0xe9a115, 0x22252b, 0xe8e6df, 0x0e9aa7];

// ---------------------------------------------------------------------------------------------------------------------
// Frame geometry (metres)
const R = 0.335; // wheel radius (outside of the tyre)
const FRONT = 0.56, REAR = -0.52;
const BB = new THREE.Vector3(0, 0.29, -0.07);
const SEAT_TOP = new THREE.Vector3(0, 0.82, -0.225);
const HEAD_TOP = new THREE.Vector3(0, 0.83, 0.37);
const HEAD_BOT = new THREE.Vector3(0, 0.67, 0.42);
const STEM_TOP = new THREE.Vector3(0, 0.97, 0.33);
const SADDLE = new THREE.Vector3(0, 0.93, -0.255);
const GRIP = new THREE.Vector3(0.255, 0.995, 0.295);
const CRANK = 0.17;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
function tube(a, b, r0, r1 = r0, seg = 10) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const curve = (pts, r, n = 16, seg = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, seg, false);
const ball = (p, r) => new THREE.SphereGeometry(r, 10, 8).translate(p.x, p.y, p.z);
const box = (w, h, d, x, y, z, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
const ring = (r, t, x, y, z, seg = 40, arc = Math.PI * 2, start = 0) =>
  new THREE.TorusGeometry(r, t, 8, seg, arc).rotateZ(start).rotateY(-Math.PI / 2).translate(x, y, z);
const merge = (list) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose(); return n; }));

let GEO = null;
/** The bike's shared geometry, built once: body, steering (about the steering head), a wheel, the cranks, a pedal */
function geometry() {
  if (GEO) return GEO;
  const paint = [], black = [], metal = [], red = [];
  // main tubes
  paint.push(tube(BB, SEAT_TOP, 0.021), tube(BB, HEAD_BOT, 0.027), tube(V(0, 0.775, -0.212), V(0, 0.805, 0.378), 0.019),
    tube(HEAD_BOT, HEAD_TOP, 0.028), ball(BB, 0.035));
  for (const s of [1, -1]) {
    paint.push(tube(V(s * 0.05, R, REAR), V(s * 0.022, BB.y, BB.z), 0.011), tube(V(s * 0.05, R, REAR), V(s * 0.02, 0.775, -0.212), 0.01));
  }
  // seat post and saddle (wide at the back, narrow nose)
  metal.push(tube(SEAT_TOP, V(0, 0.915, -0.253), 0.012));
  const saddle = new THREE.SphereGeometry(1, 20, 12);
  const sp = saddle.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
    const w = 0.035 + 0.05 * Math.pow(Math.max(0, (1 - z) / 2), 1.6);
    sp.setXYZ(i, x * w, y * 0.022, z * 0.135);
  }
  saddle.computeVertexNormals();
  black.push(saddle.translate(SADDLE.x, SADDLE.y - 0.005, SADDLE.z));
  // rear mudguard, rack and tail light
  paint.push(ring(R + 0.028, 0.012, 0, R, REAR, 28, Math.PI * 0.78, Math.PI * 0.2).scale(1, 1, 1));
  black.push(box(0.11, 0.012, 0.25, 0, 0.73, REAR - 0.02));
  for (const s of [1, -1]) metal.push(tube(V(s * 0.05, R, REAR), V(s * 0.05, 0.725, REAR - 0.06), 0.006), tube(V(s * 0.05, 0.725, REAR + 0.09), V(s * 0.02, 0.775, -0.212), 0.005));
  red.push(box(0.05, 0.035, 0.022, 0, 0.705, REAR - 0.155));
  // chainring, sprocket, chain (on the right)
  metal.push(ring(0.092, 0.006, -0.048, BB.y, BB.z, 32), ring(0.04, 0.007, -0.048, R, REAR, 16), tube(V(-0.04, BB.y, BB.z), V(0.04, BB.y, BB.z), 0.016));
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5;
    metal.push(tube(V(-0.048, BB.y, BB.z), V(-0.048, BB.y + Math.sin(a) * 0.09, BB.z + Math.cos(a) * 0.09), 0.006));
  }
  black.push(tube(V(-0.05, BB.y + 0.092, BB.z), V(-0.05, R + 0.04, REAR), 0.005), tube(V(-0.05, BB.y - 0.092, BB.z), V(-0.05, R - 0.04, REAR), 0.005));
  // bottle cage with a bottle on the down tube
  metal.push(tube(V(0, 0.45, 0.14), V(0, 0.59, 0.27), 0.033, 0.033, 12));
  black.push(tube(V(0, 0.59, 0.27), V(0, 0.625, 0.302), 0.018));

  // --- the steering assembly, built in bike space then moved so the steering axis passes through its origin ---
  const sPaint = [], sBlack = [], sMetal = [], sLight = [];
  for (const s of [1, -1]) sPaint.push(curve([V(s * 0.038, HEAD_BOT.y - 0.015, HEAD_BOT.z + 0.004), V(s * 0.05, 0.52, 0.475), V(s * 0.052, R, FRONT)], 0.012));
  sPaint.push(box(0.1, 0.035, 0.05, 0, HEAD_BOT.y - 0.015, HEAD_BOT.z + 0.004, -0.3));
  sPaint.push(ring(R + 0.028, 0.012, 0, R, FRONT, 24, Math.PI * 0.62, Math.PI * 0.22));
  sMetal.push(tube(HEAD_TOP, V(0, 0.92, 0.343), 0.015), tube(V(0, 0.92, 0.343), STEM_TOP, 0.018));
  for (const s of [1, -1]) {
    sMetal.push(curve([STEM_TOP, V(s * 0.08, 0.975, 0.34), V(s * 0.17, 0.99, 0.318), V(s * (GRIP.x + 0.06), GRIP.y, GRIP.z - 0.006)], 0.0125, 20, 8));
    sBlack.push(tube(V(s * (GRIP.x - 0.055), GRIP.y - 0.001, GRIP.z + 0.004), V(s * (GRIP.x + 0.065), GRIP.y, GRIP.z - 0.007), 0.02));
    // brake lever and its cable
    sMetal.push(curve([V(s * 0.175, 0.99, 0.33), V(s * 0.19, 0.985, 0.375), V(s * 0.265, 0.975, 0.37)], 0.006, 10, 5));
    sBlack.push(curve([V(s * 0.175, 0.99, 0.335), V(s * 0.12, 0.93, 0.46), V(s * 0.04, 0.78, 0.45), V(s * 0.04, 0.66, 0.43)], 0.0032, 20, 4));
  }
  sMetal.push(ball(V(0.12, 1.012, 0.325), 0.022)); // the bell
  sBlack.push(tube(V(0, 0.92, 0.37), V(0, 0.92, 0.43), 0.022));
  sLight.push(ball(V(0, 0.92, 0.432), 0.019));

  // --- a wheel, about its own hub ---
  const tyre = [new THREE.TorusGeometry(R - 0.022, 0.022, 10, 48).rotateY(Math.PI / 2)];
  const rim = [new THREE.TorusGeometry(R - 0.05, 0.01, 6, 48).rotateY(Math.PI / 2).scale(1.3, 1, 1), tube(V(-0.055, 0, 0), V(0.055, 0, 0), 0.016)];
  for (let i = 0; i < 20; i++) {
    const a = i * Math.PI * 2 / 20, side = i % 2 ? 0.03 : -0.03;
    rim.push(tube(V(side, Math.sin(a) * 0.015, Math.cos(a) * 0.015), V(0, Math.sin(a + 0.35) * (R - 0.055), Math.cos(a + 0.35) * (R - 0.055)), 0.0022, 0.0022, 4));
  }
  rim.push(box(0.012, 0.05, 0.03, 0.012, R - 0.1, 0)); // a reflector, so the turning shows

  // --- the cranks, about the bottom bracket (left arm down at angle 0), and one pedal about its own spindle ---
  const cranks = [tube(V(0.075, 0, 0), V(0.075, -CRANK, 0), 0.014, 0.011), tube(V(-0.075, 0, 0), V(-0.075, CRANK, 0), 0.014, 0.011), tube(V(-0.075, 0, 0), V(0.075, 0, 0), 0.012)];
  const pedal = [box(0.09, 0.022, 0.085, 0, 0, 0), tube(V(-0.055, 0, 0), V(0.01, 0, 0), 0.007)];

  const pivot = HEAD_TOP;
  const off = (list) => { const g = merge(list); g.translate(-pivot.x, -pivot.y, -pivot.z); return g; };
  GEO = {
    paint: merge(paint), black: merge(black), metal: merge(metal), red: merge(red),
    sPaint: off(sPaint), sBlack: off(sBlack), sMetal: off(sMetal), sLight: off(sLight),
    tyre: merge(tyre), rim: merge(rim), cranks: merge(cranks), pedal: merge(pedal)
  };
  return GEO;
}

let MATS = null;
function materials() {
  if (MATS) return MATS;
  MATS = {
    black: new THREE.MeshStandardNodeMaterial({ color: 0x17181b, roughness: 0.72 }),
    metal: new THREE.MeshStandardNodeMaterial({ color: 0xc4cad2, roughness: 0.3, metalness: 0.75 }),
    red: new THREE.MeshStandardNodeMaterial({ color: 0xc8161c, emissive: 0x6a0508, roughness: 0.35 }),
    lamp: new THREE.MeshStandardNodeMaterial({ color: 0xfff6d8, emissive: 0x8a7a48, roughness: 0.2 })
  };
  return MATS;
}
const paintMaterial = (colour) => new THREE.MeshStandardNodeMaterial({ color: colour, roughness: 0.3, metalness: 0.45 });

/** A bicycle: the moving parts apart. { group, lean, steer, frontWheel, rearWheel, crankPivot, pedals [left, right], grips [left, right], paint } */
export function buildBicycleModel(colour = COLOURS[0]) {
  const G = geometry(), M = materials(), paint = paintMaterial(colour);
  const mesh = (g, m, parent) => { const o = new THREE.Mesh(g, m); o.castShadow = true; parent.add(o); return o; };
  const group = new THREE.Group(), lean = new THREE.Group();
  group.add(lean);
  mesh(G.paint, paint, lean); mesh(G.black, M.black, lean); mesh(G.metal, M.metal, lean); mesh(G.red, M.red, lean);
  const head = new THREE.Group(); // the steering axis, raked back
  head.position.copy(HEAD_TOP);
  lean.add(head);
  const steer = new THREE.Group();
  head.add(steer);
  mesh(G.sPaint, paint, steer); mesh(G.sBlack, M.black, steer); mesh(G.sMetal, M.metal, steer); mesh(G.sLight, M.lamp, steer);
  const wheel = (parent, y, z) => { const w = new THREE.Group(); w.position.set(0, y, z); parent.add(w); mesh(G.tyre, M.black, w); mesh(G.rim, M.metal, w); return w; };
  const frontWheel = wheel(steer, R - HEAD_TOP.y, FRONT - HEAD_TOP.z);
  const rearWheel = wheel(lean, R, REAR);
  const crankPivot = new THREE.Group();
  crankPivot.position.copy(BB);
  lean.add(crankPivot);
  mesh(G.cranks, M.metal, crankPivot);
  const pedals = [1, -1].map((s) => {
    const p = new THREE.Group();
    p.position.set(s * 0.13, -s * CRANK, 0);
    mesh(G.pedal, M.black, p);
    crankPivot.add(p);
    return p;
  });
  const grips = [1, -1].map((s) => { const o = new THREE.Object3D(); o.position.set(s * GRIP.x, GRIP.y, GRIP.z).sub(HEAD_TOP); steer.add(o); return o; });
  return { group, lean, steer, frontWheel, rearWheel, crankPivot, pedals, grips, paint };
}

/** A standing bike: the whole model merged to a few meshes, leaning on its stand */
const standGeo = new Map();
function buildStandingBike(colour) {
  if (!standGeo.size) {
    const m = buildBicycleModel(colour);
    m.group.updateMatrixWorld(true);
    const byMat = new Map();
    m.group.traverse((o) => {
      if (!o.isMesh) return;
      const key = o.material === m.paint ? 'paint' : o.material;
      if (!byMat.has(key)) byMat.set(key, []);
      byMat.get(key).push(o.geometry.clone().applyMatrix4(o.matrixWorld));
    });
    byMat.get(materials().metal).push(tube(V(0.03, BB.y, BB.z - 0.08), V(0.2, 0.02, BB.z - 0.2), 0.011).toNonIndexed());
    for (const [key, list] of byMat) standGeo.set(key, mergeGeometries(list));
    m.paint.dispose();
  }
  const group = new THREE.Group(), lean = new THREE.Group();
  group.add(lean);
  const paint = paintMaterial(colour);
  for (const [key, g] of standGeo) { const o = new THREE.Mesh(g, key === 'paint' ? paint : key); o.castShadow = true; lean.add(o); }
  lean.rotation.z = -0.13; // on its stand (to the left)
  return group;
}

// ---------------------------------------------------------------------------------------------------------------------
// The handlebar speed display
function createSpeedDisplay(steer) {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const unit = new THREE.Group();
  unit.position.set(0, STEM_TOP.y + 0.035, STEM_TOP.z + 0.01).sub(HEAD_TOP);
  unit.rotation.x = -0.75; // tipped back to the rider's eyes
  unit.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.085), materials().black));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.096, 0.072), new THREE.MeshBasicNodeMaterial({ map: tex, toneMapped: false }));
  face.rotation.set(-Math.PI / 2, 0, Math.PI, 'XYZ'); // flat on top, the right way up from behind
  face.position.y = 0.0125;
  unit.add(face);
  steer.add(unit);
  let shown = -1;
  const draw = (kmh) => {
    const v = Math.round(kmh);
    if (v === shown) return;
    shown = v;
    ctx.fillStyle = '#0b1612'; ctx.fillRect(0, 0, 128, 96);
    ctx.fillStyle = '#8cf7c0'; ctx.textAlign = 'center';
    ctx.font = '700 58px Arial, sans-serif'; ctx.fillText(String(v), 64, 58);
    ctx.font = '600 20px Arial, sans-serif'; ctx.fillText('km/h', 64, 86);
    tex.needsUpdate = true;
  };
  draw(0);
  return { draw, get shown() { return shown; } };
}

// ---------------------------------------------------------------------------------------------------------------------
/** The 'cyclist' entity for js/controllers.js (same fields as the car and the rest; the stand-in rider until the cast is in) */
export function createBicycleEntity(cm, x, z) {
  const root = new THREE.Group();
  root.name = 'PlayerCyclist';
  root.rotation.order = 'YXZ';
  const model = buildBicycleModel(COLOURS[0]);
  const leanPivot = model.lean;
  root.add(leanPivot);
  const display = createSpeedDisplay(model.steer);

  const riderCrowd = new PersonCrowd(1, { farDistance: Infinity });
  riderCrowd.meshes.forEach((m) => cm.scene.add(m));
  const riderRig = new PersonRig({ seed: 12.8, scale: 1.0, girth: 0.97, hair: 0.1 });

  const helmet = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.128, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardNodeMaterial({ color: 0xf4f7fb, roughness: 0.3, metalness: 0.15 }));
  shell.scale.set(0.98, 0.95, 1.2);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.129, 0.008, 6, 24, Math.PI), materials().black);
  stripe.rotation.y = Math.PI / 2;
  stripe.scale.set(1.2, 0.95, 1);
  helmet.add(shell, stripe);
  helmet.visible = false;
  cm.scene.add(helmet);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 2.0).rotateX(-Math.PI / 2), createContactShadowMaterial());
  shadow.position.y = 0.02;
  shadow.renderOrder = 998;
  root.add(shadow);

  const headLight = new THREE.SpotLight(0xf2f7ff, 0, 20, 0.34, 0.76, 1.25);
  headLight.position.set(0, 0.92, 0.46);
  headLight.target.position.set(0, 0.0, 7.6);
  leanPivot.add(headLight, headLight.target);

  cm.scene.add(root);

  const bikeFrame = { seat: SADDLE.clone(), bars: V(0, GRIP.y, GRIP.z), gripHalf: GRIP.x, bracket: BB.clone(), crankLength: CRANK };
  const entity = {
    type: 'cyclist', label: 'Bicycle', mesh: root, leanPivot, model, display, bikeFrame, riderCrowd, riderRig, helmet, headLight,
    frontWheel: model.frontWheel, rearWheel: model.rearWheel, crankPivot: model.crankPivot, pedals: model.pedals, grips: model.grips,
    position: new THREE.Vector3(x, 0, z), heading: 0, speed: 0, leanAngle: 0, pedalPhase: 0, steer: 0, footDown: 1, riderStanding: 0,
    pitch: 0, crash: null,
    cameraTargetOffset: new THREE.Vector3(0, -0.55, 0), chaseDistance: 4.1, chaseHeight: 2.0,
    povCamera: (cameraSystem, dt) => povCamera(entity, cameraSystem, dt)
  };
  return entity;
}

// ---------------------------------------------------------------------------------------------------------------------
/** First person: from the rider's eyes, looking down over the bars (js/cameras.js) */
const _from = new THREE.Vector3();
function povCamera(b, cs) {
  const yaw = b.heading + cs.orbitYawOffset;
  b.mesh.updateWorldMatrix(true, true);
  b.leanPivot.localToWorld(_from.set(0, 1.56, -0.04));
  const pitch = -0.55 - (cs.orbitPitchOffset - 0.09);
  const cp = Math.cos(pitch);
  cs.currentPos.copy(_from);
  cs.currentLookAt.set(_from.x + Math.sin(yaw) * cp * 10, _from.y + Math.sin(pitch) * 10, _from.z + Math.cos(yaw) * cp * 10);
  cs.initialized = true;
  cs.followEntity = null;
  const cam = cs.camera;
  cam.position.copy(cs.currentPos);
  cam.up.set(0, 1, 0);
  cam.lookAt(cs.currentLookAt);
  cam.rotateZ(b.leanAngle * -0.35); // (a little of the lean in the view)
  // (the near plane cuts away their own neck and shoulders, the head is shrunk out of the way; the arms are beyond it)
  if (cam.fov !== 78 || cam.near !== 0.22) { cam.fov = 78; cam.near = 0.22; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld();
}

// ---------------------------------------------------------------------------------------------------------------------
// Riding
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const groundAt = (cm, x, z, y) => cm.getGroundHeight(x, z, 'person', y + 0.3); // (footpaths, park walks, bridges: what a person stands on)

/** Put a bike upright and still (a teleport, getting on, coming back to it) */
export function resetBicycle(cm, b) {
  b.speed = 0; b.steer = 0; b.pitch = 0; b.leanAngle = 0; b.footDown = 1; b.riderStanding = 0; b.crash = null; b._lastV = 0;
  b.leanPivot.rotation.set(0, 0, 0.09);
  b.model.steer.rotation.y = 0;
  b.mesh.rotation.x = 0;
}

function startCrash(b, speed) {
  const side = b.steer < 0 ? 1 : -1; // over to the outside
  b.crash = { t: 0, side, speed };
  b.speed = -Math.min(1.5, speed * 0.15);
  b.onCrash?.(speed);
}

export function stepBicycle(cm, b, dt) {
  if (!(dt > 0)) return;
  const keys = cm.keys;
  let fwd = keys.forward || 0, back = keys.backward || 0;
  let turn = (keys.left || 0) - (keys.right || 0);
  // knocked (a car's shove, anything that took a lot of speed at once since the last step)
  if (!b.crash && (b._lastV || 0) > BIKE.crashSpeed && b._lastV - b.speed > BIKE.crashSpeed * 0.8) startCrash(b, b._lastV);
  if (b.crash) {
    b.crash.t += dt;
    fwd = back = turn = 0;
    if (b.crash.t >= BIKE.crashTime) b.crash = null;
  }
  let v = b.speed;
  if (back <= 0) b.held = 0;
  const sprint = !!keys.sprint && fwd > 0;
  if (b.crash) {
    v = Math.sign(v) * Math.max(0, Math.abs(v) - 4 * dt);
  } else if (back > 0) {
    if (v > 0.05) v = Math.max(0, v - BIKE.brake * back * dt);
    else if (v < -0.05 || (b.held = (b.held || 0) + dt) > BIKE.walkBackAfter) v = Math.max(-BIKE.walkBack * back, v - 2.5 * dt);
    else v = 0;
  } else if (fwd > 0) {
    if (v < 0) v = Math.min(0, v + BIKE.brake * dt);
    else {
      const top = (sprint ? BIKE.sprintTop : BIKE.top) * Math.min(1, fwd), a = sprint ? BIKE.sprintAccel : BIKE.accel;
      if (v < top) v = Math.min(top, v + a * Math.max(0.18, 1 - (v / top) ** 3) * dt);
      else v = Math.max(top, v - (BIKE.rolling + BIKE.drag * v * v) * dt);
    }
  } else {
    v = Math.sign(v) * Math.max(0, Math.abs(v) - (v < 0 ? 4 : BIKE.rolling + BIKE.drag * v * v + (v < 0.8 ? 0.7 : 0)) * dt); // (feet down going backwards)
  }
  // hills
  const slope = Math.tan(b.pitch);
  if (!b.crash && back <= 0 && (Math.abs(v) > 0.8 || fwd > 0)) v = Math.min(BIKE.downhillMax, v - slope * BIKE.slopeGravity * dt);

  // steering: the bars ease over; the turn is tighter when slow and steadier at speed
  b.steer = ease(b.steer, turn, BIKE.steerEase, dt);
  const av = Math.abs(v);
  const yawMax = Math.min(BIKE.yawRate, BIKE.latAccel / Math.max(1, av)) * Math.min(1, av / 1.4);
  const yawRate = b.steer * yawMax * (v < 0 ? -1 : 1);
  b.heading = b.heading + yawRate * dt;

  const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  const px = b.position.x, pz = b.position.z, py = b.position.y;
  b.position.x += fx * v * dt;
  b.position.z += fz * v * dt;
  // too tall a step ahead: a wall
  const dir = v >= 0 ? 1 : -1;
  if (av > 0.05 && groundAt(cm, b.position.x + fx * dir * 0.6, b.position.z + fz * dir * 0.6, py) - py > BIKE.stepMax) {
    b.position.x = px; b.position.z = pz;
    if (!b.crash && av > BIKE.crashSpeed) startCrash(b, av), v = b.speed; else v = 0;
  }
  // walls: square on stops (hard enough and you're off), a glancing touch scrapes along
  const wx = b.position.x, wz = b.position.z;
  cm.resolveHorizontalCollision(b.position, 0.65, null, b);
  const ox = b.position.x - wx, oz = b.position.z - wz, push = Math.hypot(ox, oz);
  if (push > 1e-4 && av > 0.05) {
    const into = Math.max(0, -((fx * ox + fz * oz) / push) * dir);
    if (!b.crash && into > 0.75 && Math.abs(v) > BIKE.crashSpeed) { startCrash(b, Math.abs(v)); v = b.speed; }
    else if (into > 0.2) {
      v *= Math.max(0, 1 - into * into * Math.min(1, dt * 14));
      if (into > 0.9) v = 0;
      else b.heading += Math.sign(wrapPi(Math.atan2(ox, oz) - (b.heading + (dir < 0 ? Math.PI : 0)))) * (1 - into) * 1.6 * dt;
    }
  }
  b.speed = v;
  b._lastV = v;

  // the ground under both wheels: height and pitch, eased so a kerb is a bump and not a jump
  const hf = groundAt(cm, b.position.x + fx * FRONT, b.position.z + fz * FRONT, py);
  const hr = groundAt(cm, b.position.x + fx * REAR, b.position.z + fz * REAR, py);
  const okF = Math.abs(hf - py) < 0.9 ? hf : py, okR = Math.abs(hr - py) < 0.9 ? hr : py;
  const ty = (okF + okR) / 2;
  b.position.y = Math.abs(ty - py) > 2.5 || py === 0 ? ty : ease(py, ty, 20, dt);
  b.pitch = ease(b.pitch, THREE.MathUtils.clamp(Math.atan2(okF - okR, FRONT - REAR), -0.35, 0.35), 16, dt);
  b.mesh.rotation.order = 'YXZ';
  b.mesh.rotation.x = -b.pitch;

  // the lean: into the turn as much as the speed and the turn ask; a foot down (and the bike tipped to it) when stopped;
  // over on its side after a crash, then picked up
  const stopped = !b.crash && Math.abs(v) < 0.45 && fwd <= 0;
  b.footDown = ease(b.footDown, stopped ? 1 : 0, stopped ? 7 : 5, dt);
  let lean = -THREE.MathUtils.clamp(Math.atan(Math.abs(v) * yawRate * dir / 9.81), -BIKE.maxLean, BIKE.maxLean);
  lean += 0.09 * b.footDown;
  b.riderStanding = ease(b.riderStanding, sprint && v > 1 ? 1 : 0, 4, dt);
  lean += Math.sin(b.pedalPhase) * 0.06 * b.riderStanding;
  if (b.crash) {
    const t = b.crash.t, up = BIKE.crashTime - 0.7;
    b.leanAngle = ease(b.leanAngle, t < up ? b.crash.side * 1.22 : 0.09, t < up ? 9 : 5, dt);
  } else b.leanAngle = ease(b.leanAngle, lean, 8, dt);
  b.leanPivot.rotation.z = b.leanAngle;
  b.model.steer.rotation.y = b.steer * Math.min(0.45, 0.14 + 1 / Math.max(1.5, Math.abs(v)));

  // wheels and pedals: the cranks turn with the wheel through the gear while pedalling, and rest with the left foot up and
  // forward when stopped (ready to push off)
  const roll = v / R * dt;
  b.frontWheel.rotation.x += roll;
  b.rearWheel.rotation.x += roll;
  if (!b.crash) {
    if (fwd > 0 && v > 0.02) b.pedalPhase += Math.max(roll / 3, dt * 2);
    else if (stopped) b.pedalPhase += wrapPi(2.3 - b.pedalPhase) * (1 - Math.exp(-dt * 4));
  }
  b.crankPivot.rotation.x = b.pedalPhase;
  for (const p of b.pedals) p.rotation.x = -b.pedalPhase;
  b.display.draw(Math.abs(v) * 3.6);
}

// ---------------------------------------------------------------------------------------------------------------------
// The bikes standing about the city, and getting on and off
/**
 * { near(x, z, reach), mount(spot), dismount(instant), update(dt), spots }
 * selectMode: main.js' (it keeps the HUD, touch and pad in step).
 */
export function createBicycles({ scene, controllerManager: cm, selectMode, getGameplay = () => null, riverLine = null }) {
  const bike = cm.entities.cyclist;
  const root = new THREE.Group();
  root.name = 'StandingBicycles';
  scene.add(root);
  const probe = new THREE.Vector3();

  function clear(x, z, raised) {
    const y = cm.getGroundHeight(x, z, 'person');
    if (raised && y - cm.getGroundHeight(x, z, 'car') < 0.15) return false; // (up on a footpath or in a park)
    probe.set(x, y, z);
    cm.resolveHorizontalCollision(probe, 0.8);
    return Math.hypot(probe.x - x, probe.z - z) < 0.02;
  }
  function settle(s) {
    if (s.settled) return;
    s.settled = true;
    let found = null;
    for (const raised of s.anywhere ? [false] : [true, false]) for (let r = 0; r <= 30 && !found; r += 1) {
      const n = r ? Math.ceil(r * 4) : 1;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
        if (clear(x, z, raised)) { found = [x, z]; break; }
      }
    }
    if (found) [s.x, s.z] = found;
    place(s, s.x, s.z, s.heading);
  }
  function place(s, x, z, heading) {
    s.x = x; s.z = z; s.heading = heading;
    s.y = cm.getGroundHeight(x, z, 'person', s.y === undefined ? undefined : s.y + 0.3);
    s.mesh.position.set(x, s.y, z);
    s.mesh.rotation.y = heading;
    s.mesh.updateMatrixWorld(true);
  }
  function makeSpot(x, z, heading, colour) {
    const mesh = buildStandingBike(colour);
    mesh.visible = false;
    root.add(mesh);
    return { x, z, heading, colour, mesh, taken: false, settled: false };
  }

  const spots = [];
  for (const def of SPOTS) {
    let x = def.x, z = def.z, heading = def.heading || 0;
    if (def.at) {
      const t = TELEPORT_LOCATIONS?.[def.at];
      if (!t) continue;
      x = t.x + (def.dx || 2.5); z = t.z + (def.dz || 3); heading = t.heading;
    } else if (def.river) {
      const line = riverLine?.(def.river);
      if (!line?.length) continue;
      const p = line.reduce((a, q) => (Math.abs(q.x - SPAWN.x) < Math.abs(a.x - SPAWN.x) ? q : a));
      x = p.x; z = p.z - def.river * 2.2; heading = Math.PI / 2;
    }
    const s = makeSpot(x, z, heading, COLOURS[spots.length % COLOURS.length]);
    if (def.river) s.anywhere = true;
    spots.push(s);
  }
  // the one the player last got off, wherever that was
  const own = makeSpot(0, 0, 0, COLOURS[0]);
  own.settled = true;
  own.taken = true;
  spots.push(own);

  const paintBike = (colour) => { bike.model.paint.color.setHex(colour); bike.colour = colour; };

  /** The nearest standing bike within `reach` of (x, z): { spot, x, z, dist } or null */
  function near(x, z, reach = BIKE.reach) {
    let best = null;
    for (const s of spots) {
      if (s.taken || !s.settled) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < reach && (!best || d < best.dist)) best = { spot: s, x: s.x, z: s.z, dist: d };
    }
    return best;
  }

  let mounting = null;
  function mount(spot) {
    if (cm.activeMode !== 'person' || spot.taken) return false;
    mounting = spot;
    selectMode('cyclist');
    mounting = null;
    return cm.activeMode === 'cyclist';
  }

  // Every way on to the bike comes through here (F, the vehicle window, a key): from a standing one, or the bike is brought
  cm.onBikeMount = (prev) => {
    const spot = mounting;
    resetBicycle(cm, bike);
    if (spot) {
      spot.taken = true;
      spot.mesh.visible = false;
      bike.position.set(spot.x, spot.y, spot.z);
      bike.heading = spot.heading;
      paintBike(spot.colour);
    } else {
      const from = cm.entities[prev];
      if (from) {
        bike.position.set(from.position.x, cm.getGroundHeight(from.position.x, from.position.z, 'person'), from.position.z);
        bike.heading = from.heading;
      }
      own.taken = true; own.mesh.visible = false;
    }
    bike.mesh.position.copy(bike.position);
    bike.mesh.rotation.y = bike.heading;
  };
  // Off it by any road: it stays standing where it was
  cm.onBikeLeave = () => {
    own.taken = false;
    own.settled = true;
    own.colour = bike.colour ?? COLOURS[0];
    own.mesh.children[0].children.forEach((o) => { if (o.material.metalness === 0.45) o.material.color.setHex(own.colour); });
    own.y = bike.position.y;
    place(own, bike.position.x, bike.position.z, bike.heading);
    own.mesh.visible = true;
    resetBicycle(cm, bike);
    bike.mesh.visible = false;
    bike.helmet.visible = false;
  };

  /** Off the bike, standing beside it. instant (a mission, being hurt badly): whatever the speed */
  function dismount(instant = false) {
    if (cm.activeMode !== 'cyclist') return false;
    if (!instant && Math.abs(bike.speed) > BIKE.offSpeed) { getGameplay()?.sayHint?.('Slow down before you get off.'); return false; }
    const h = bike.heading, x = bike.position.x, z = bike.position.z;
    selectMode('person');
    if (cm.activeMode !== 'person') return false;
    let at = null;
    for (const side of [0.7, -0.7, 0]) { // the left of the bike, else the right
      const px = x + Math.cos(h) * side, pz = z - Math.sin(h) * side, y = cm.getGroundHeight(px, pz, 'person', own.y + 0.3);
      probe.set(px, y, pz);
      cm.resolveHorizontalCollision(probe, 0.42);
      at = [probe.x, y, probe.z];
      if (Math.hypot(probe.x - px, probe.z - pz) < 0.05) break;
    }
    cm.placePerson(at[0], at[1], at[2], h);
    return true;
  }

  bike.onCrash = () => getGameplay()?.hurtPlayer?.(BIKE.crashDamage);

  function update() {
    const p = cm.getActiveEntity().position;
    for (const s of spots) {
      if (s === own) { s.mesh.visible = !s.taken && Math.hypot(s.x - p.x, s.z - p.z) < BIKE.parkedShow; continue; }
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < BIKE.parkedShow && !s.settled) settle(s);
      if (s.taken && d > 160) s.taken = false; // (another one there next time)
      s.mesh.visible = s.settled && !s.taken && d < BIKE.parkedShow;
    }
    if (cm.activeMode !== 'cyclist') { bike.mesh.visible = false; bike.helmet.visible = false; }
  }
  if (cm.activeMode !== 'cyclist') { bike.mesh.visible = false; bike.helmet.visible = false; }
  return { near, mount, dismount, update, spots, settle };
}
