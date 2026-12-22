// js/arms.js: arms, hands and fingers for the people of js/people.js holding guns (the player and armed hostiles).
//
// Over whatever the clip does:
//  - the gun is placed first (where a person holds it: a pistol out in both hands at shoulder height, an Uzi in both hands at
//    the chest, the long guns with the stock in the shoulder pocket, the rocket on the shoulder; lowered: the pistol and the Uzi
//    in the right hand at the side, the long guns at low ready, muzzle down and across), then each arm is solved to its hand on it
//    (two-bone IK with an elbow pole), and the hand is turned so the grip lies in the palm (part of the wrist's turn goes to the
//    forearm, as a real forearm rolls);
//  - the fingers close round the grip (the trigger finger along the trigger, the thumb over), the other hand wraps the first or
//    holds the fore-end; free hands rest slightly curled instead of the capture's flat palms;
//  - the aim eases up over ~0.2 s and follows the camera with a little lag, the recoil is a spring (a kick, then a settle with a
//    small overshoot), a lowered gun swings with the clip's own arm swing (damped), and an aimed one sways with the breath.
// The hands' frames (which way the fingers point, the palm faces, the knuckles curl) are worked out once per body from the bind
// pose, so the same code holds for the Ara rig (RightHand, RightHandIndex1..) and the Rocketbox one (Bip01_R_Hand, Bip01_R_Finger1..).
import * as THREE from 'three/webgpu';

const smoothK = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const wrapPi = (d) => Math.atan2(Math.sin(d), Math.cos(d));
const Y = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------------------------------------------------------
// The hands' rig
const FINGERS = [['thumb', /Thumb|Finger0$/], ['index', /Index|Finger1$/], ['middle', /Middle|Finger2$/], ['ring', /Ring|Finger3$/], ['pinky', /Pinky|Finger4$/]];
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _s = new THREE.Vector3();
function bindOf(skel, bone) {
  const i = skel.bones.indexOf(bone);
  if (i < 0) return null;
  const m = new THREE.Matrix4().copy(skel.boneInverses[i]).invert();
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  m.decompose(p, q, _s);
  return { m, p, q };
}
/** The hands of a body: per side { hand, fore, upper, f, t, p (hand-local unit axes: fingers, thumb side, palm), fingers: [...] }, or null */
export function handRig(a) {
  if (a.hands !== undefined) return a.hands;
  a.hands = null;
  let skel = null;
  a.root.traverse((o) => { if (!skel && o.isSkinnedMesh && o.skeleton) skel = o.skeleton; });
  if (!skel) return null;
  const rig = {};
  for (const side of ['R', 'L']) {
    const hand = a.root.getObjectByName(side === 'R' ? 'RightHand' : 'LeftHand') || a.root.getObjectByName(`Bip01_${side}_Hand`);
    if (!hand || !hand.parent?.parent) return null;
    const HB = bindOf(skel, hand);
    if (!HB) return null;
    const qHi = HB.q.clone().invert();
    const chains = {};
    for (const c of hand.children) {
      if (!c.isBone) continue;
      const kind = FINGERS.find(([, re]) => re.test(c.name));
      if (!kind || chains[kind[0]]) continue;
      const chain = [c];
      while (chain.length < 3) { const n = chain[chain.length - 1].children.find((o) => o.isBone); if (!n) break; chain.push(n); }
      chains[kind[0]] = chain;
    }
    if (!chains.index || !chains.middle || !chains.pinky) return null;
    const local = (b) => { const B = bindOf(skel, b); return B ? B.p.clone().sub(HB.p).applyQuaternion(qHi) : new THREE.Vector3(); };
    const f = local(chains.middle[0]).normalize();
    const t = local(chains.index[0]).sub(local(chains.pinky[0]));
    t.addScaledVector(f, -t.dot(f)).normalize();
    const p = side === 'R' ? new THREE.Vector3().crossVectors(t, f) : new THREE.Vector3().crossVectors(f, t);
    const curl = new THREE.Vector3().crossVectors(f, p).normalize(); // (turning about it takes the fingers towards the palm)
    const fingers = [];
    for (const [name] of FINGERS) {
      const chain = chains[name];
      if (!chain) continue;
      let flexH = curl, oppH = null;
      if (name === 'thumb' && chain.length > 1) {
        const d = local(chain[1]).sub(local(chain[0])).normalize();
        flexH = new THREE.Vector3().crossVectors(d, p).normalize();
        oppH = f.clone().multiplyScalar(side === 'R' ? -1 : 1); // (the thumb swung across the palm)
      }
      const segs = chain.map((b) => {
        const B = bindOf(skel, b), P = bindOf(skel, b.parent);
        if (!B || !P) return null;
        const qPi = P.q.clone().invert();
        const toParent = (v) => v.clone().applyQuaternion(HB.q).applyQuaternion(qPi).normalize();
        const bindQ = new THREE.Quaternion();
        _m1.copy(P.m).invert().multiply(B.m).decompose(new THREE.Vector3(), bindQ, _s);
        return { b, bindQ, axis: toParent(flexH), opp: oppH ? toParent(oppH) : null, fan: name === 'thumb' ? null : toParent(p) };
      });
      if (segs[0] && name !== 'thumb' && chain[1]) { // how far this finger is fanned in the bind pose (rad about the palm's normal)
        const d = local(chain[1]).sub(local(chain[0])), s = new THREE.Vector3().crossVectors(p, f);
        segs[0].fan0 = Math.atan2(d.dot(s), d.dot(f));
      }
      if (segs.every(Boolean)) fingers.push({ name, segs });
    }
    rig[side] = { hand, fore: hand.parent, upper: hand.parent.parent, f, t, p, fingers, len: 0 };
  }
  return (a.hands = rig);
}

// Finger poses: per finger [knuckle, middle, tip] curl (rad); the thumb's own curl and its swing across the palm (opp)
export const HAND_POSE = {
  relaxed: { thumb: [0.1, 0.2, 0.2], opp: 0.4, index: [0.32, 0.45, 0.28], middle: [0.42, 0.55, 0.32], ring: [0.5, 0.6, 0.36], pinky: [0.58, 0.65, 0.4] },
  fist: { thumb: [0.3, 0.5, 0.45], opp: 0.75, index: [1.3, 1.55, 0.9], middle: [1.35, 1.6, 0.9], ring: [1.4, 1.6, 0.9], pinky: [1.45, 1.6, 0.9] },
  // the shooting hand: three fingers wrapped round the grip, the index along the trigger, the thumb over the other side
  grip: { thumb: [-0.15, 0.1, 0.1], opp: 0.05, index: [0.85, 0.95, 0.3], middle: [1.45, 1.3, 0.3], ring: [1.5, 1.3, 0.3], pinky: [1.5, 1.25, 0.3] },
  // the support hand round the shooting hand (pistol), or round a fore-end
  wrap: { thumb: [-0.1, 0.1, 0.1], opp: 0.05, index: [1.15, 1.0, 0.3], middle: [1.2, 1.05, 0.3], ring: [1.25, 1.05, 0.3], pinky: [1.3, 1.05, 0.3] },
  fore: { thumb: [0.0, 0.15, 0.1], opp: 0.1, index: [1.0, 0.9, 0.35], middle: [1.1, 0.95, 0.35], ring: [1.15, 1.0, 0.35], pinky: [1.2, 1.0, 0.35] }
};
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), FAN = { index: 1, middle: 0.2, ring: -0.6, pinky: -1.4 }, FAN_R = -1;
/** One hand's fingers to a pose (HAND_POSE key or object) by w (0..1), over the clip's (which the mixer wrote this frame) */
export function poseFingers(a, side, pose, w = 1) {
  const h = handRig(a)?.[side];
  if (!h || w <= 0.001) return;
  const P = typeof pose === 'string' ? HAND_POSE[pose] : pose;
  for (const fg of h.fingers) {
    const ang = P[fg.name];
    if (!ang) continue;
    for (let i = 0; i < fg.segs.length; i++) {
      const s = fg.segs[i];
      _qa.setFromAxisAngle(s.axis, ang[i] ?? 0);
      // (a pose with a `spread`, js/hand-poses.js, lays the fingers side by side whatever the bind pose's fan, then fans them that much)
      if (i === 0 && s.fan && P.spread !== undefined) _qa.multiply(_qb.setFromAxisAngle(s.fan, (P.spread + 0.025) * FAN[fg.name] * (side === 'R' ? FAN_R : -FAN_R) - (s.fan0 || 0)));
      _qa.multiply(s.bindQ);
      if (i === 0 && s.opp) _qa.premultiply(_qb.setFromAxisAngle(s.opp, P.opp || 0));
      if (w >= 0.999) s.b.quaternion.copy(_qa); else s.b.quaternion.slerp(_qa, w);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Arms
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion();
/** turn bone so the direction to child points along dir (world), by w (0..1) */
function pointBone(bone, child, dir, w) {
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  _c.subVectors(_b, _a).normalize();
  _q.setFromUnitVectors(_c, dir);
  if (w < 1) _q.slerp(_qw.identity(), 1 - w);
  bone.getWorldQuaternion(_qw);
  _qw.premultiply(_q);
  bone.parent.getWorldQuaternion(_qp);
  bone.quaternion.copy(_qp.invert().multiply(_qw));
  bone.updateWorldMatrix(false, true);
}
const _S = new THREE.Vector3(), _E = new THREE.Vector3(), _H = new THREE.Vector3(), _T = new THREE.Vector3(), _dir = new THREE.Vector3(), _pole = new THREE.Vector3(), _el = new THREE.Vector3();
/** Two-bone IK: the wrist of `side` ('R' | 'L') to T (world), the elbow bending towards `pole` (world direction), by w */
export function solveArm(a, side, T, pole, w = 1) {
  const h = handRig(a)?.[side];
  if (!h || w <= 0.001) return;
  const U = h.upper, F = h.fore, H = h.hand;
  U.parent.updateWorldMatrix(true, false);
  U.updateWorldMatrix(false, true);
  U.getWorldPosition(_S); F.getWorldPosition(_E); H.getWorldPosition(_H);
  const L1 = _S.distanceTo(_E), L2 = _E.distanceTo(_H);
  const d = Math.max(1e-3, Math.min(_S.distanceTo(T), L1 + L2 - 1e-3));
  _dir.subVectors(T, _S).normalize();
  const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
  _pole.copy(pole).addScaledVector(_dir, -pole.dot(_dir)).normalize();
  _el.copy(_S).addScaledVector(_dir, along).addScaledVector(_pole, up);
  pointBone(U, F, _el.sub(_S).normalize(), w);
  F.getWorldPosition(_E);
  _T.copy(T).sub(_E).normalize();
  pointBone(F, H, _T, w);
}
const _mw = new THREE.Matrix4(), _ml = new THREE.Matrix4(), _Fw = new THREE.Vector3(), _Tw = new THREE.Vector3(), _Pw = new THREE.Vector3();
const _qh = new THREE.Quaternion(), _qf = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _ax = new THREE.Vector3(), _qi = new THREE.Quaternion();
/** The world rotation that puts a hand's fingers along F with the palm facing P (world directions) */
export function handWorldQuat(h, side, F, P, out) {
  _Fw.copy(F).normalize();
  _Pw.copy(P).addScaledVector(_Fw, -P.dot(_Fw)).normalize();
  if (side === 'R') _Tw.crossVectors(_Fw, _Pw); else _Tw.crossVectors(_Pw, _Fw);
  _mw.makeBasis(_Fw, _Tw, _Pw);
  _ml.makeBasis(h.f, h.t, h.p).transpose();
  return out.setFromRotationMatrix(_mw.multiply(_ml));
}
/** Turn a hand so its fingers point along F and its palm faces P (world), by w; `roll` of the wrist's twist goes to the forearm */
export function orientHand(a, side, F, P, w = 1, roll = 0.5) {
  const h = handRig(a)?.[side];
  if (!h || w <= 0.001) return;
  handWorldQuat(h, side, F, P, _qh);
  const Fo = h.fore, H = h.hand;
  // the forearm rolls part of the way (about its own length), the wrist does the rest
  Fo.getWorldQuaternion(_qf);
  _qt.copy(_qf).invert().multiply(_qh); // the hand's wanted rotation in the forearm's frame
  _ax.copy(H.position).normalize();
  const dp = _ax.x * _qt.x + _ax.y * _qt.y + _ax.z * _qt.z;
  _qi.set(_ax.x * dp, _ax.y * dp, _ax.z * dp, _qt.w);
  if (_qi.lengthSq() > 1e-8) {
    _qi.normalize();
    _qt.identity().slerp(_qi, roll * w);
    Fo.quaternion.multiply(_qt);
    Fo.updateWorldMatrix(false, false);
    Fo.getWorldQuaternion(_qf);
  }
  _qt.copy(_qf).invert().multiply(_qh);
  if (w >= 0.999) H.quaternion.copy(_qt); else H.quaternion.slerp(_qt, w);
  H.updateWorldMatrix(false, true);
}
/** Where the hand's wrist must be for the centre of what it holds (a grip, a fore-end) to sit at C, the hand turned as
 *  orientHand(F, P) would: C less the hand's own offset to its fist (along the fingers, and off the palm) */
const _off = new THREE.Vector3();
export function wristFor(a, side, C, F, P, out, along = 0.78, off = 0.026) {
  const h = handRig(a)[side];
  if (!h.len) {
    const m = h.fingers.find((f) => f.name === 'middle');
    h.hand.getWorldPosition(_a); m.segs[0].b.getWorldPosition(_b);
    h.len = _a.distanceTo(_b) || 0.09;
  }
  handWorldQuat(h, side, F, P, _qh);
  _off.copy(h.f).multiplyScalar(h.len * along).addScaledVector(h.p, off).applyQuaternion(_qh);
  return out.copy(C).sub(_off);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Holding a gun. Points on each model (js/weapons.js: built down +z, y up, x to the holder's left), metres:
//   grip: the pistol grip's centre (in the shooting hand's fist), fore: [y, z, half thickness] of what the other hand holds
//   from below (a fore-end), or foreGrip: a second upright grip it holds like the first, butt: what goes to the shoulder (for
//   the rocket, the underside of the tube where it sits on the shoulder), bore: the barrel's height
const HOLD = {
  pistol: { grip: [-0.035, -0.02], bore: 0.055 },
  uzi: { grip: [-0.035, -0.03], fore: [0.05, 0.17, 0.035], bore: 0.055 },
  shotgun: { grip: [-0.04, 0.0], fore: [0.0, 0.3, 0.023], butt: [0.0, -0.37], bore: 0.06 },
  m4: { grip: [-0.04, -0.025], fore: [0.05, 0.32, 0.026], butt: [0.035, -0.31], bore: 0.055 },
  sniper: { grip: [-0.04, -0.03], fore: [0.012, 0.34, 0.026], butt: [0.01, -0.37], bore: 0.066 },
  rocket: { grip: [-0.03, 0.0], foreGrip: [-0.03, 0.28], butt: [0.065, -0.06], bore: 0.12, onShoulder: true }
};
const v3 = () => new THREE.Vector3();
const W = { fw: v3(), rt: v3(), dir: v3(), upA: v3(), fwA: v3(), rtA: v3(), SR: v3(), SL: v3(), M: v3(), inw: v3(), look: v3(), up: v3(), x: v3(),
  G: v3(), lowLook: v3(), lowUp: v3(), aimPos: v3(), lowPos: v3(), grip: v3(), fore: v3(), wr: v3(), wl: v3(), F: v3(), P: v3(), t1: v3(), t2: v3(),
  hc: v3(), pole: v3(), chest: v3(), belt: v3(), mag: v3(), lp: v3() };
const _gm = new THREE.Matrix4();
/** Put gun model g in hand and the arms on it. gs: the gun state (people.js newGunState), spec: WEAPON_BY_ID entry,
 *  k: { draw (0..1, how far out the gun is), rl (reload progress 0..1, 0 = none), rlE (how far in to the chest a reload has it),
 *  rec: { rise, back } (recoil per weapon), fired (a shot this frame), moving (0..1 walking or more), run (0..1 running) } */
export function holdGun(a, gs, spec, g, dt, k) {
  const rig = handRig(a);
  if (!rig) return false;
  const id = gs.shownId, H = HOLD[id] || HOLD.pistol, long = !!H.butt, draw = k.draw, rl = k.rl, rlE = k.rlE;
  const r = gs.raise;
  // ---- the aim: eased after the camera (a little lag), the breath, the recoil spring
  if (gs.ay === undefined) { gs.ay = gs.yaw; gs.ap = gs.pitch; gs.rx = 0; gs.rv = 0; }
  const ka = 1 - Math.exp(-dt * (gs.player ? 60 : 16)); // (the player's goes with the view; a lag there reads as a wobble)
  gs.ay += wrapPi(gs.yaw - gs.ay) * ka;
  gs.ap += (gs.pitch - gs.ap) * ka;
  if (k.fired) gs.rv = Math.min(gs.rv, 0) + (spec.auto ? 15 : 36);
  for (let n = Math.ceil(dt / 0.008), i = 0, h = dt / Math.max(1, n); i < n; i++) { // (a spring: ω 26/s; held fire is damped so it judders into the shoulder and never swings, a single shot has a small overshoot)
    gs.rv += (-676 * gs.rx - (spec.auto ? 44 : 32) * gs.rv) * h;
    gs.rx += gs.rv * h;
  }
  gs.rx = THREE.MathUtils.clamp(gs.rx, -0.4, 1.4);
  gs.recoil = gs.rx;
  const still = 1 - (k.moving || 0);
  const breath = Math.sin(gs.t * 1.9), sway = Math.sin(gs.t * 1.25 + 0.7);
  const pitch = gs.ap + gs.rx * k.rec.rise * (long ? 0.8 : 1) + r * still * 0.006 * breath;
  const yaw = gs.ay + r * still * 0.005 * sway;
  const cp = Math.cos(pitch);
  W.dir.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
  W.fwA.set(Math.sin(yaw), 0, Math.cos(yaw)); W.rtA.set(-Math.cos(yaw), 0, Math.sin(yaw));
  W.upA.crossVectors(W.rtA, W.dir).normalize();
  const hd = a.heading;
  W.fw.set(Math.sin(hd), 0, Math.cos(hd)); W.rt.set(-Math.cos(hd), 0, Math.sin(hd));
  rig.R.upper.getWorldPosition(W.SR); rig.L.upper.getWorldPosition(W.SL);
  // aimed, the gun hangs off steadied shoulders: where they've been on average, in the aim's own frame, not where this
  // instant of the step has thrown them. The arms take up the difference, as a person's do
  {
    const ca = Math.cos(gs.ay), sa = Math.sin(gs.ay), P = a.group.position, kk = 1 - Math.exp(-dt * 7);
    if (r < 0.02) gs.steady = null;
    else {
      const S = gs.steady || (gs.steady = [null, null]);
      [W.SR, W.SL].forEach((w, i) => {
        const dx = w.x - P.x, dz = w.z - P.z, lx = dx * ca - dz * sa, lz = dx * sa + dz * ca, ly = w.y - P.y;
        const q = S[i] || (S[i] = new THREE.Vector3(lx, ly, lz));
        q.x += (lx - q.x) * kk; q.y += (ly - q.y) * kk; q.z += (lz - q.z) * kk;
        w.lerp(W.t1.set(P.x + q.x * ca + q.z * sa, P.y + q.y, P.z - q.x * sa + q.z * ca), r);
      });
    }
  }
  W.M.addVectors(W.SR, W.SL).multiplyScalar(0.5);
  W.inw.subVectors(W.SL, W.SR).setY(0).normalize(); // (from the right shoulder in towards the chest)
  // the clip's own right-hand swing (its hand position less a slow average): a lowered gun keeps a share of it
  rig.R.hand.getWorldPosition(W.hc).sub(a.group.position);
  if (!gs.hAvg) gs.hAvg = W.hc.clone();
  gs.hAvg.lerp(W.hc, 1 - Math.exp(-dt * 1.6));
  const osc = W.t2.subVectors(W.hc, gs.hAvg);
  const run = k.run || 0;
  // ---- where the gun is: aimed, lowered, and blended by the raise
  let anchorAim = null, anchorLow = null;
  if (long) {
    // the butt to the shoulder pocket (just in from the shoulder joint); low ready: still at the shoulder, lower, muzzle down and across
    if (H.onShoulder) {
      anchorAim = W.aimPos.copy(W.SR).addScaledVector(Y, 0.1).addScaledVector(W.inw, -0.015).addScaledVector(W.fwA, -0.01);
      anchorLow = W.lowPos.copy(W.SR).addScaledVector(Y, 0.095).addScaledVector(W.inw, -0.02);
      W.lowLook.copy(W.fw).multiplyScalar(0.94).addScaledVector(Y, -0.33).normalize();
    } else {
      anchorAim = W.aimPos.copy(W.SR).addScaledVector(W.inw, 0.075).addScaledVector(W.fwA, 0.05).addScaledVector(Y, -0.035);
      anchorLow = W.lowPos.copy(W.SR).addScaledVector(W.inw, 0.06).addScaledVector(W.fw, 0.1).addScaledVector(Y, -0.12 - 0.03 * run);
      anchorLow.addScaledVector(osc, 0.15);
      W.lowLook.copy(W.fw).multiplyScalar(0.85).addScaledVector(Y, -0.45 + 0.12 * run).addScaledVector(W.inw, 0.3).normalize();
    }
  } else if (id === 'uzi') {
    // aimed: both hands, at the chest, elbows out. Lowered: in the right hand at the hip, pointing ahead and down
    W.aimPos.copy(W.M).addScaledVector(W.dir, 0.36).addScaledVector(W.rtA, 0.08).addScaledVector(W.upA, -0.2);
    W.lowPos.copy(W.SR).addScaledVector(W.fw, 0.2 + 0.06 * run).addScaledVector(W.rt, 0.0).addScaledVector(Y, -0.44 + 0.06 * run).addScaledVector(osc, 0.4);
    W.lowLook.copy(W.fw).multiplyScalar(0.9).addScaledVector(Y, -0.38).addScaledVector(W.inw, 0.12).normalize();
  } else {
    // the pistol aimed: out in front in both hands, at shoulder height, arms nearly straight. Lowered: at the side, pointing
    // down and ahead (running: the elbow bent, higher)
    W.aimPos.copy(W.M).addScaledVector(W.dir, 0.47).addScaledVector(W.rtA, 0.03).addScaledVector(W.upA, -0.07);
    W.lowPos.copy(W.SR).addScaledVector(W.fw, 0.08 + 0.12 * run).addScaledVector(W.rt, 0.05 - 0.02 * run).addScaledVector(Y, -0.53 + 0.16 * run).addScaledVector(osc, 0.55);
    W.lowLook.copy(W.fw).multiplyScalar(0.5 + 0.3 * run).addScaledVector(Y, -0.85 + 0.25 * run).addScaledVector(W.inw, 0.08).normalize();
  }
  // the gun's direction and its up (the top of the gun), blended aimed <-> lowered
  W.lowUp.copy(Y).addScaledVector(W.lowLook, -W.lowLook.y).normalize();
  const rr = r * (1 - 0.8 * rlE);
  W.look.copy(W.lowLook).lerp(W.dir, rr).normalize();
  W.up.copy(W.lowUp).lerp(W.upA, rr);
  if (rlE > 0) { W.look.addScaledVector(Y, rlE * 0.65).normalize(); W.up.addScaledVector(W.fw, -rlE * 0.5); } // (a reload tips the gun up, in front of the chest)
  W.up.addScaledVector(W.look, -W.up.dot(W.look)).normalize();
  W.x.crossVectors(W.up, W.look).normalize(); // the gun's left
  // the reload's places: in front of the chest, the magazines on the left hip
  W.chest.copy(W.M).addScaledVector(W.fw, 0.3).addScaledVector(W.rt, 0.02).addScaledVector(Y, -0.3);
  W.belt.copy(W.M).addScaledVector(W.fw, 0.1).addScaledVector(W.rt, -0.2).addScaledVector(Y, -0.52);
  const G = W.G;
  const gp = W.t1;
  if (long) {
    // the gun from its butt: G = anchor less the butt's offset along the gun
    const an = W.t1.copy(anchorLow).lerp(anchorAim, rr);
    an.addScaledVector(W.dir, -gs.rx * k.rec.back); // (the recoil drives the gun back into the shoulder)
    if (rlE > 0) an.lerp(W.chest, rlE * 0.8);
    G.copy(an).addScaledVector(W.look, -H.butt[1]).addScaledVector(W.up, -H.butt[0]);
  } else {
    gp.copy(W.lowPos).lerp(W.aimPos, rr);
    gp.addScaledVector(W.dir, -gs.rx * k.rec.back);
    if (rlE > 0) gp.lerp(W.chest, rlE * 0.85);
    G.copy(gp).addScaledVector(W.look, -H.grip[1]).addScaledVector(W.up, -H.grip[0]);
    G.addScaledVector(Y, (1 - r) * still * 0.004 * breath);
  }
  G.addScaledVector(Y, -(1 - draw) * 0.25); // (drawing: it comes up from the hip)
  // ---- the shooting hand on the grip
  const at = (pt, out) => out.copy(G).addScaledVector(W.up, pt[0]).addScaledVector(W.look, pt[1]);
  at(H.grip, W.grip);
  // fingers along the gun, tipped down 15 degrees (the grip's rake); the palm against the grip's right side (facing the gun's left)
  W.F.copy(W.look).multiplyScalar(0.966).addScaledVector(W.up, -0.259);
  W.P.copy(W.x);
  wristFor(a, 'R', W.grip, W.F, W.P, W.wr);
  W.pole.copy(Y).multiplyScalar(-1).addScaledVector(W.rt, long ? 0.9 : 0.55).addScaledVector(W.fw, -0.25); // (the elbow down and out)
  solveArm(a, 'R', W.wr, W.pole, draw);
  orientHand(a, 'R', W.F, W.P, draw, 0.5);
  // the arm can't always reach (a short arm, a long stretch): the gun follows the hand rather than float off it
  if (draw > 0.5) {
    rig.R.hand.getWorldPosition(W.t2);
    W.t2.sub(W.wr);
    if (W.t2.lengthSq() > 1e-5) { G.add(W.t2); W.grip.add(W.t2); }
  }
  poseFingers(a, 'R', 'grip', draw);
  // ---- the other hand
  let lw = 0, pose = 'wrap';
  if (H.fore || H.foreGrip) {
    if (H.foreGrip) {
      // an upright front grip: held as the shooting hand holds its own (the palm against its left side)
      at(H.foreGrip, W.fore);
      W.F.copy(W.look).multiplyScalar(0.966).addScaledVector(W.up, -0.259);
      W.P.copy(W.x).multiplyScalar(-1);
    } else {
      // under the fore-end, palm up, the fingers round its right side
      at(H.fore, W.fore);
      W.F.copy(W.look).multiplyScalar(0.55).addScaledVector(W.x, -0.83);
      W.P.copy(W.up).addScaledVector(W.x, 0.2);
    }
    let tgt = W.fore;
    if (rl > 0) {
      // a reload: the hand to the belt, to the magazine, a slap, back
      W.mag.copy(G).addScaledVector(W.look, ((H.fore || H.foreGrip)[1] + H.grip[1]) * 0.35).addScaledVector(W.up, -0.12);
      const P0 = W.lp.copy(W.fore);
      if (rl < 0.22) P0.lerp(W.belt, smoothK(rl / 0.22));
      else if (rl < 0.5) P0.copy(W.belt).lerp(W.mag, smoothK((rl - 0.22) / 0.28));
      else if (rl < 0.72) P0.copy(W.mag).addScaledVector(Y, 0.05 * Math.sin((rl - 0.5) * 30));
      else P0.copy(W.mag).lerp(W.fore, smoothK((rl - 0.72) / 0.28));
      if (id === 'shotgun' && rl > 0.3 && rl < 0.9) P0.copy(W.fore).addScaledVector(W.look, -0.13 * (0.5 - 0.5 * Math.cos((rl - 0.3) / 0.6 * Math.PI * 4))); // (pumped twice)
      tgt = P0;
    }
    wristFor(a, 'L', tgt, W.F, W.P, W.wl, H.foreGrip ? 0.78 : 0.62, H.foreGrip ? 0.026 : 0.012 + H.fore[2]);
    // the Uzi is one-handed until it comes up; the long guns keep both hands on
    lw = (id === 'uzi' ? smoothK(rr * 1.4) : 1) * draw;
    pose = H.foreGrip ? 'grip' : 'fore';
    W.pole.copy(Y).multiplyScalar(-1).addScaledVector(W.rt, id === 'uzi' ? -0.9 : -0.35).addScaledVector(W.fw, -0.1);
  } else {
    // the pistol: the left hand cups the right, fingers under the trigger guard, the thumb along the frame
    W.F.copy(W.look).multiplyScalar(0.6).addScaledVector(W.up, -0.78).addScaledVector(W.x, -0.15);
    W.P.copy(W.x).multiplyScalar(-1);
    W.lp.copy(W.grip).addScaledVector(W.x, 0.014).addScaledVector(W.up, -0.02).addScaledVector(W.look, 0.005);
    if (rl > 0) { // (the reload: to the belt for a magazine and up into the grip)
      W.mag.copy(W.grip).addScaledVector(W.up, -0.1);
      if (rl < 0.3) W.lp.lerp(W.belt, smoothK(rl / 0.3));
      else if (rl < 0.6) W.lp.copy(W.belt).lerp(W.mag, smoothK((rl - 0.3) / 0.3));
      else W.lp.copy(W.mag).lerp(W.lp, smoothK((rl - 0.6) / 0.4));
    }
    wristFor(a, 'L', W.lp, W.F, W.P, W.wl, 0.72, 0.045);
    lw = smoothK(rr * 1.25 + (rl > 0 ? smoothK(Math.min(1, rl * 8, (1 - rl) * 8)) : 0)) * draw;
    W.pole.copy(Y).multiplyScalar(-1).addScaledVector(W.rt, -0.6).addScaledVector(W.fw, -0.2);
  }
  if (lw > 0.001) {
    solveArm(a, 'L', W.wl, W.pole, lw);
    orientHand(a, 'L', W.F, W.P, lw, 0.5);
    poseFingers(a, 'L', pose, lw);
  }
  if (lw < 0.999) poseFingers(a, 'L', 'relaxed', 1 - lw);
  // ---- the model
  _gm.makeBasis(W.x, W.up, W.look);
  g.quaternion.setFromRotationMatrix(_gm);
  g.position.copy(G);
  g.scale.setScalar(0.6 + 0.4 * draw);
  g.visible = true;
  g.updateMatrixWorld(true);
  gs.muzzle.copy(G).addScaledVector(W.look, spec.muzzle * g.scale.x).addScaledVector(W.up, H.bore);
  gs.muzzleValid = true;
  gs.look = gs.look || new THREE.Vector3();
  gs.look.copy(W.look);
  return true;
}
/** Free hands: slightly curled (the capture's are flat), closing to loose fists as the run quickens */
export function relaxHands(a, fist = 0, sides = 'RL') {
  if (!handRig(a)) return;
  for (const s of sides) {
    poseFingers(a, s, 'relaxed', 1);
    if (fist > 0.01) poseFingers(a, s, 'fist', fist * 0.55);
  }
}
