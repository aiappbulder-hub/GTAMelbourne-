// Hands: a set of finger poses for the people's real finger bones, blended smoothly, and the things they hold sat properly in the
// fingers. js/people.js runs applyHands() once a frame for each person near enough to see, after the clip and the arms.
//
//   cast.setHand(who, 'right' | 'left', pose, opts)   pose: a name below, a pose object, or null (back to a relaxed hand)
//     opts.blend (s, 0.22), opts.prop (an Object3D carried in the grip: placed each frame), opts.lean (rad: a prop tipped in the fingers)
//   cast.gripAt(who, left, grip, out)                 where the thumb and fingers meet, and which way a held thing points
//
// Poses are angles about each hand's own axes, worked out from the bind pose (js/arms.js handRig), so one set does for the Ara and
// the Rocketbox rigs. Each finger is [knuckle, middle, tip] curl in rad; `spread` fans them; the thumb has a curl and `opp`, how far
// it swings across the palm
import * as THREE from 'three/webgpu';
import { handRig, poseFingers, handWorldQuat, orientHand, wristFor, HAND_POSE } from './arms.js';
import { GRIPS } from './hand-grips.js';

// The things with a fitted grip (js/hand-grips.js, written by tools/ara/fit_grips.py from Handcraft's finger poses, MIT): a prop's
// kind (its name, 'Prop:kind') to the grip it takes. The finger curls of the pose asked for are replaced, and the thing sits where
// the grip was fitted to it
const GRIP_FOR = { phone: 'phone', vape: 'vape', tumbler: 'tumbler', glass: 'tumbler', cup: 'mug', bottle: 'bottle', teapot: 'teapot', envelope: 'envelope', pistol: 'pistol', notebook: 'notebook' };
const gripOf = (pose, prop) => (prop ? GRIP_FOR[prop.name.slice(5)] : pose === 'wheel' ? 'wheel' : null) || null;

Object.assign(HAND_POSE, {
  // hanging or resting: each finger a little more curled than the one before it, the thumb beside the first
  relaxed: { thumb: [0.12, 0.22, 0.25], opp: 0.42, index: [0.3, 0.42, 0.24], middle: [0.42, 0.52, 0.3], ring: [0.5, 0.58, 0.34], pinky: [0.54, 0.6, 0.36], spread: 0.0 },
  // talking with the hands: open, the fingers easy, not a paddle
  open: { thumb: [-0.05, 0.12, 0.15], opp: 0.18, index: [0.1, 0.2, 0.12], middle: [0.2, 0.28, 0.16], ring: [0.28, 0.34, 0.2], pinky: [0.26, 0.36, 0.22], spread: 0.07 },
  flat: { thumb: [0, 0.05, 0.05], opp: 0.1, index: [0.02, 0.04, 0.02], middle: [0.03, 0.04, 0.02], ring: [0.04, 0.05, 0.03], pinky: [0.05, 0.06, 0.03], spread: 0.02 },
  point: { thumb: [0.3, 0.45, 0.4], opp: 0.7, index: [0.04, 0.08, 0.05], middle: [1.25, 1.45, 0.8], ring: [1.35, 1.5, 0.85], pinky: [1.4, 1.5, 0.85] },
  pinch: { thumb: [-0.23, 0.56, 0.92], opp: 0.58, index: [0.88, 0.56, 0.1], middle: [0.97, 0.62, 0.1], ring: [0.7, 0.8, 0.45], pinky: [0.62, 0.72, 0.42] },
  // a stick of a thing between the thumb and the first two fingers, the last two curled out of the way
  vape: { thumb: [-0.19, 0.47, 0.91], opp: 0.58, index: [0.68, 0.51, 0.1], middle: [0.78, 0.59, 0.11], ring: [0.95, 0.95, 0.5], pinky: [1.0, 1.0, 0.52] },
  phone: { thumb: [0.05, 0.15, 0.15], opp: 0.45, index: [0.42, 0.62, 0.42], middle: [0.5, 0.72, 0.45], ring: [0.56, 0.76, 0.46], pinky: [0.62, 0.76, 0.46] },
  // round a rim about 32 mm thick, the thumb along it on the near side
  wheel: { thumb: [0.05, 0.22, 0.2], opp: 0.4, index: [0.92, 1.12, 0.62], middle: [1.0, 1.16, 0.65], ring: [1.06, 1.18, 0.66], pinky: [1.1, 1.18, 0.66] },
  // round a cup about 80 mm across
  cup: { thumb: [0.0, 0.3, 0.35], opp: 0.75, index: [0.42, 0.62, 0.46], middle: [0.46, 0.66, 0.48], ring: [0.5, 0.68, 0.5], pinky: [0.56, 0.7, 0.5], spread: 0.03 }
});
export { HAND_POSE };
const NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const SIDE = (s) => (s === 'left' || s === 'L' || s === true ? 'L' : 'R');

const flat = (p) => { const v = []; for (const n of NAMES) for (let i = 0; i < 3; i++) v.push(p[n]?.[i] ?? 0); v.push(p.opp || 0, p.spread || 0); return v; };
const FLAT = {};
const flatOf = (p) => (typeof p === 'string' ? FLAT[p] || (FLAT[p] = flat(HAND_POSE[p] || HAND_POSE.relaxed)) : flat(p));
const newHand = () => ({ pose: null, cur: null, now: { thumb: [0, 0, 0], index: [0, 0, 0], middle: [0, 0, 0], ring: [0, 0, 0], pinky: [0, 0, 0], opp: 0, spread: 0 }, blend: 0.22, prop: null, lean: 0, seed: Math.random() * 9, t: 0 });
const handsOf = (a) => a.handPose || (a.handPose = { R: newHand(), L: newHand() });

/** Ask for a hand's pose (see the top of the file) */
export function setHand(a, side, pose, { blend = 0.22, prop = null, lean = 0, grip = null } = {}) {
  const h = handsOf(a)[SIDE(side)];
  if (h.prop && h.prop !== prop) h.prop.visible = false;
  h.pose = pose; h.blend = blend; h.prop = prop; h.lean = lean; h.grip = grip;
  h.fit = pose ? gripOf(pose, prop) : null;
}
/** One frame: both hands towards their poses. o: { fist (0..1: closing as a run quickens), talk [left, right] (0..1: opened by a gesture), skip ('R', 'L': solved elsewhere) } */
export function applyHands(a, dt, o = {}) {
  if (!handRig(a)) return;
  const H = handsOf(a);
  for (const side of ['R', 'L']) {
    if (o.skip && o.skip.includes(side)) { H[side].cur = null; continue; }
    const h = H[side], want = flatOf(h.pose || 'relaxed'), talk = !h.pose && o.talk ? o.talk[side === 'L' ? 0 : 1] : 0, open = talk > 0.01 ? flatOf('open') : null, fist = !h.pose && o.fist > 0.01 ? flatOf('fist') : null;
    if (!h.cur) h.cur = want.slice();
    h.t += dt;
    const k = 1 - Math.exp(-dt * 2.6 / Math.max(0.02, h.blend)), c = h.cur;
    for (let i = 0; i < c.length; i++) {
      let w = want[i];
      if (open) w += (open[i] - w) * talk;
      if (fist) w += (fist[i] - w) * o.fist * 0.55;
      c[i] += (w - c[i]) * k;
    }
    // (a live hand is never frozen: the fingers drift a degree or two, each in its own time)
    const live = h.pose ? 0.012 : 0.035, P = h.now;
    for (let f = 0; f < 5; f++) { const d = live * Math.sin(h.t * (0.5 + f * 0.13) + h.seed + f * 1.7); for (let i = 0; i < 3; i++) P[NAMES[f]][i] = c[f * 3 + i] + (f ? d : 0); }
    P.opp = c[15]; P.spread = c[16];
    poseFingers(a, side, P, 1);
    h.fitW = Math.max(0, Math.min(1, (h.fitW || 0) + (h.fit ? dt : -dt) / Math.max(0.05, h.blend)));
    if (h.fit) h.fitLast = h.fit;
    if (h.fitW > 0) for (const [b, q] of fitted(a, side, h.fitLast)) b.quaternion.slerp(q, h.fitW);
  }
}

/** The finger bones' turns for a grip on this body: [bone, quaternion] (worked out once a body) */
function fitted(a, side, name) {
  const key = side + name, cache = a.fitted || (a.fitted = new Map());
  let out = cache.get(key);
  if (out) return out;
  cache.set(key, out = []);
  const h = handRig(a)[side];
  for (const fg of h.fingers) {
    const qp = new THREE.Quaternion(); // (the bone above, in the hand's own space)
    let along = null;
    fg.segs.forEach((s, i) => {
      const next = fg.segs[i + 1]?.b || s.b.children.find((o) => o.isBone);
      if (next) along = next.position.clone().normalize(); // (the way the bone runs, in its own space)
      const d = GRIPS[name][fg.name][i];
      const want = new THREE.Vector3().addScaledVector(h.t, d[0]).addScaledVector(h.f, d[1]).addScaledVector(h.p, d[2]).normalize();
      const q = qp.clone().multiply(s.bindQ);
      q.premultiply(_q.setFromUnitVectors(_a.copy(along).applyQuaternion(q), want));
      out.push([s.b, qp.clone().invert().multiply(q)]);
      qp.copy(q);
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// What the fingers hold
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
/** The pad of a finger (world): a little short of its end. The last joint's length is taken as 0.85 of the one before it */
export function fingerPad(a, side, name, out, off = 0.008) {
  const h = handRig(a)?.[side], f = h?.fingers.find((x) => x.name === name);
  if (!f) return null;
  const n = f.segs.length, tip = f.segs[n - 1].b, before = f.segs[n - 2].b;
  tip.updateWorldMatrix(true, false);
  tip.getWorldPosition(_a);
  const end = tip.children.find((o) => o.isBone);
  if (end) { end.updateWorldMatrix(false, false); end.getWorldPosition(out).sub(_a); } else out.copy(tip.position).multiplyScalar(0.8).transformDirection(tip.matrixWorld).multiplyScalar(0.8 * _a.distanceTo(before.getWorldPosition(_b)));
  // (from the bone out to the skin of the pad: on the side the finger curls to)
  _b.copy(out).normalize();
  h.hand.getWorldQuaternion(_q);
  _c.copy(h.p).applyQuaternion(_q); // the palm's way
  return out.multiplyScalar(0.72).add(_a);
}
/** The grip between the thumb and the first two fingers: { at, along (the way a held stick points, out past the first finger), out (from the thumb to the fingers) } in `g` */
export function pinchOf(a, side, g) {
  const h = handRig(a)?.[side];
  if (!h) return null;
  g.at ||= new THREE.Vector3(); g.along ||= new THREE.Vector3(); g.out ||= new THREE.Vector3(); g.i ||= new THREE.Vector3(); g.m ||= new THREE.Vector3(); g.th ||= new THREE.Vector3();
  if (!fingerPad(a, side, 'index', g.i) || !fingerPad(a, side, 'middle', g.m) || !fingerPad(a, side, 'thumb', g.th)) return null;
  g.at.copy(g.i).lerp(g.m, 0.42);
  g.out.copy(g.at).sub(g.th).normalize();
  g.at.lerp(g.th, 0.5);
  g.along.copy(g.i).sub(g.m); // (from the second finger to the first)
  g.along.addScaledVector(g.out, -g.along.dot(g.out)).normalize();
  g.gap = g.i.distanceTo(g.th);
  return g;
}
const _g = {}, _k = {}, _w = new THREE.Vector3(), _F = new THREE.Vector3(), _P = new THREE.Vector3(), _qw = new THREE.Quaternion(), _qa = new THREE.Quaternion();
/** Reach for something with the hand turned to it. r: { x, y, z, w, left, f, p (world directions: the way the fingers go, and the way the
 *  palm faces), pole (world: the way the elbow goes; down and out if not given), grip: 'fist' (the point is what the closed hand goes round) or 'pinch' (it is between the thumb and the first two fingers, or,
 *  with `up` metres, that far along what they hold), along (world: which way the held thing points) }. `arm(target, w)` solves the arm to a wrist */
export function reachWith(a, r, w, arm) {
  const side = r.left ? 'L' : 'R', h = handRig(a)?.[side];
  if (!h || !r.f || !r.p) { arm(r, w); return; }
  _F.copy(r.f); _P.copy(r.p);
  _w.set(r.x, r.y, r.z);
  if (r.grip === 'bottle') {
    // Invert placeFitted: target the bottle origin, compensating for the wrist offset.
    const [x, y, z] = GRIPS.bottle.at;
    handWorldQuat(h, side, _F, _P, _qw);
    _w.sub(_a.set(0, 0, 0).addScaledVector(h.t, x).addScaledVector(h.f, y)
      .addScaledVector(h.p, z).applyQuaternion(_qw));
  } else if (r.grip === 'pinch') {
    h.hand.updateWorldMatrix(true, true);
    const g = pinchOf(a, side, _k);
    h.hand.getWorldPosition(_a);
    h.hand.getWorldQuaternion(_q).invert();
    g.at.sub(_a).applyQuaternion(_q); g.along.applyQuaternion(_q); // (both in the hand's own space, in metres)
    handWorldQuat(h, side, _F, _P, _qw);
    if (r.along) { // the hand turned the last bit, so what it holds points exactly that way
      _b.copy(g.along).applyQuaternion(_qw);
      _qw.premultiply(_qa.setFromUnitVectors(_b, _c.copy(r.along).normalize()));
      _F.copy(h.f).applyQuaternion(_qw); _P.copy(h.p).applyQuaternion(_qw);
    }
    _w.sub(g.at.addScaledVector(g.along, r.up || 0).applyQuaternion(_qw));
  } else if (r.grip === 'fist') wristFor(a, side, _c.copy(_w), _F, _P, _w, 0.95, 0.03);
  arm({ x: _w.x, y: _w.y, z: _w.z, left: r.left, pole: r.pole }, w);
  orientHand(a, side, _F, _P, w, 0.6);
}
/** Put what each hand holds in its fingers: the last thing in a frame, when the arms are where they will be */
export function placeProps(a) {
  if (!a.handPose) return;
  for (const side of ['R', 'L']) { const h = a.handPose[side]; if (h.prop) { h.prop.visible = a.group.visible; placeProp(a, side, h); h.prop.userData.afterPlacement?.(); } }
}
const _hq = new THREE.Quaternion(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _r = new THREE.Quaternion();
const PIVOT = { teapot: new THREE.Vector3(0, 0, -0.137) }; // (a leaned thing tips about where it is held)
/** A thing with a fitted grip: fixed in the hand where the grip was made for it */
function placeFitted(a, side, h) {
  const r = handRig(a)[side], g = GRIPS[h.fit], [qx, qy, qz, qw] = g.q;
  r.hand.updateWorldMatrix(true, false);
  r.hand.getWorldPosition(h.prop.position);
  r.hand.getWorldQuaternion(_hq);
  const world = (v, out) => out.set(0, 0, 0).addScaledVector(r.t, v.x).addScaledVector(r.f, v.y).addScaledVector(r.p, v.z).applyQuaternion(_hq);
  h.prop.position.add(world(_x.set(g.at[0], g.at[1], g.at[2]), _z));
  _r.set(qx, qy, qz, qw);
  world(_x.set(0, 1, 0).applyQuaternion(_r), _y);
  world(_x.set(0, 0, 1).applyQuaternion(_r), _z);
  _m.makeBasis(_a.crossVectors(_y, _z), _y, _z);
  h.prop.quaternion.setFromRotationMatrix(_m);
  if (h.lean) {
    const pivot = PIVOT[h.fit] || _x.set(0, 0, 0);
    h.prop.position.add(_b.copy(pivot).applyQuaternion(h.prop.quaternion));
    h.prop.quaternion.multiply(_r.setFromAxisAngle(_c.set(1, 0, 0), h.lean));
    h.prop.position.sub(_b.copy(pivot).applyQuaternion(h.prop.quaternion));
  }
}
function placeProp(a, side, h) {
  if (h.fit) { placeFitted(a, side, h); return; }
  const g = pinchOf(a, side, _g);
  if (!g) return;
  // the prop's own +y runs along the grip (out past the first finger), +z from the thumb to the fingers; `lean` tips it towards the fingers' far side
  _b.copy(g.along);
  if (h.lean) _b.addScaledVector(g.out, Math.tan(h.lean)).normalize();
  _c.copy(g.out).addScaledVector(_b, -g.out.dot(_b)).normalize();
  _m.makeBasis(_a.crossVectors(_b, _c), _b, _c);
  h.prop.quaternion.setFromRotationMatrix(_m);
  h.prop.position.copy(g.at);
  if (h.prop.userData.inPalm) { // a gun's grip sits in the fist, not out at the finger pads
    const r = handRig(a)[side];
    r.hand.getWorldPosition(_a);
    const k = r.fingers.find((f) => f.name === 'middle').segs[0].b.getWorldPosition(new THREE.Vector3());
    h.prop.position.copy(_a).lerp(k, 0.75);
  }
  if (h.grip) h.prop.position.addScaledVector(_b, -h.grip); // (h.grip: how far up the prop, along its own +y, it is held)
}
