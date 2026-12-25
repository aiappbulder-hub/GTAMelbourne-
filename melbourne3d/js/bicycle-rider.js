// js/bicycle-rider.js: the player's own character on the bicycle (js/bicycle.js): sat on the saddle, leant to the bars, both hands
// closed round the grips, feet on the turning pedals, a foot down when stopped. Every bone it moves starts each frame from the
// same base pose and is solved in the bike's own space, so the rider leans, pitches and tips over with the bike.
// js/people.js calls poseBikeRider each frame and releaseBikeRider once they are off.
import * as THREE from 'three/webgpu';

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];
const ROCKETBOX = { Hips: 'Pelvis', Spine: 'Spine', Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head',
  Arm: 'UpperArm', ForeArm: 'Forearm', Hand: 'Hand', UpLeg: 'Thigh', Leg: 'Calf', Foot: 'Foot', ToeBase: 'Toe0' };

export function rigOf(a) {
  if (a.bikeRig) return a.bikeRig;
  const find = (n) => a.root.getObjectByName(n);
  const get = (n) => find(n) || find(`Bip01_${ROCKETBOX[n] || n}`);
  const side = (s, n) => find(`${s}${n}`) || find(`Bip01_${s[0]}_${ROCKETBOX[n] || n}`);
  const limb = (s) => ({
    arm: side(s, 'Arm'), fore: side(s, 'ForeArm'), hand: side(s, 'Hand'), leg: side(s, 'UpLeg'), shin: side(s, 'Leg'), foot: side(s, 'Foot'), toe: side(s, 'ToeBase'),
    fingers: FINGERS.map((f) => [1, 2, 3].map((k) => find(`${s}Hand${f}${k}`)).filter(Boolean))
  });
  const rig = { hips: get('Hips'), spine: [get('Spine'), get('Spine1'), get('Spine2')].filter(Boolean), neck: get('Neck'), head: get('Head'), L: limb('Left'), R: limb('Right') };
  const all = [rig.hips, ...rig.spine, rig.neck, rig.head];
  for (const l of [rig.L, rig.R]) all.push(l.arm, l.fore, l.hand, l.leg, l.shin, l.foot, l.toe, ...l.fingers.flat());
  rig.base = all.filter(Boolean).map((b) => [b, b.quaternion.clone()]);
  // the meshes that are all head: left out in first person (shrunk with the head they would streak across the view)
  rig.headMeshes = [];
  a.root.traverse((o) => { if (o.isMesh && o.visible && /hair|eye|teeth|tongue/i.test(o.name)) rig.headMeshes.push(o); });
  return (a.bikeRig = rig);
}

/** Off the bike: the bones back as they were */
export function releaseBikeRider(a) {
  if (!a.bikeRig) return;
  for (const [b, q] of a.bikeRig.base) b.quaternion.copy(q);
  a.bikeRig.head?.scale.setScalar(1);
  for (const m of a.bikeRig.headMeshes) m.visible = true;
  a.bikeRig = null;
  a.bikeLean = undefined;
}

const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
export const at = (o) => o.getWorldPosition(new THREE.Vector3());
/** Turn a bone by a world rotation */
function turn(bone, q) {
  bone.updateWorldMatrix(true, false);
  bone.getWorldQuaternion(_qw);
  bone.parent.getWorldQuaternion(_qp);
  _qw.premultiply(q);
  bone.quaternion.copy(_qp.invert().multiply(_qw));
  bone.updateWorldMatrix(false, true);
}
export const turnAbout = (bone, axis, angle) => bone && turn(bone, _q.setFromAxisAngle(axis, angle));
/** Point the line from `bone` to `child` along `dir` (world) */
export function aim(bone, child, dir) {
  bone.updateWorldMatrix(true, true);
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  turn(bone, new THREE.Quaternion().setFromUnitVectors(_c.subVectors(_b, _a).normalize(), _b.copy(dir).normalize()));
}
/** Two bones to a target, the middle joint bent towards `pole` */
function solve(upper, lower, end, target, pole) {
  if (!upper || !lower || !end) return;
  upper.updateWorldMatrix(true, true);
  const S = at(upper), K = at(lower), E = at(end);
  const l1 = S.distanceTo(K), l2 = K.distanceTo(E);
  const d = THREE.MathUtils.clamp(S.distanceTo(target), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const dir = target.clone().sub(S).normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const mid = S.clone().addScaledVector(dir, along).addScaledVector(p, out);
  aim(upper, lower, mid.sub(S));
  aim(lower, end, target.clone().sub(at(lower)));
}

/** Pose actor `a` on the bike `b` (the 'cyclist' entity). pov: seen from their own eyes (the helmet is left out of the view) */
export function poseBikeRider(a, b, { pov = false } = {}) {
  const rig = rigOf(a);
  if (!rig.hips || !rig.L.arm || !rig.L.leg) return false;
  for (const [bone, q] of rig.base) bone.quaternion.copy(q);
  const piv = b.leanPivot, fr = b.bikeFrame;
  b.mesh.updateWorldMatrix(true, true);
  const Q = piv.getWorldQuaternion(new THREE.Quaternion());
  const X = new THREE.Vector3(1, 0, 0).applyQuaternion(Q), Y = new THREE.Vector3(0, 1, 0).applyQuaternion(Q), Z = new THREE.Vector3(0, 0, 1).applyQuaternion(Q);
  const local = (x, y, z) => piv.localToWorld(new THREE.Vector3(x, y, z));
  const down = THREE.MathUtils.smoothstep(b.footDown || 0, 0, 1), stand = b.riderStanding || 0;

  a.group.visible = true;
  a.group.position.set(0, 0, 0);
  a.group.quaternion.copy(Q);
  a.group.updateMatrixWorld(true);
  // the hips: on the saddle; up and forward out of it on a sprint; slid forward off it when a foot is down
  const hipsTo = local(0, fr.seat.y + 0.105 + 0.08 * stand - 0.075 * down, fr.seat.z + 0.015 + 0.08 * stand + 0.15 * down);
  const settle = () => { a.group.position.add(hipsTo.clone().sub(at(rig.hips))); a.group.updateMatrixWorld(true); };
  settle();

  const wrist = (s) => (s > 0 ? b.grips[0] : b.grips[1]).getWorldPosition(new THREE.Vector3()).addScaledVector(Z, -0.07).addScaledVector(Y, 0.035);
  const bend = (lean) => {
    turnAbout(rig.hips, X, lean * 0.4);
    for (const s of rig.spine) turnAbout(s, X, lean * 0.6 / rig.spine.length);
    settle();
  };
  // how far to lean so the arms reach the bars with a little bend left in the elbows (found once for this body)
  if (a.bikeLean === undefined) {
    const arm = at(rig.L.arm).distanceTo(at(rig.L.fore)) + at(rig.L.fore).distanceTo(at(rig.L.hand));
    const saved = rig.base.map(([bone]) => bone.quaternion.clone());
    let lean = 0.42;
    for (; lean < 1.15; lean += 0.05) {
      rig.base.forEach(([bone], i) => bone.quaternion.copy(saved[i]));
      a.group.updateMatrixWorld(true);
      bend(lean);
      if (at(rig.L.arm).distanceTo(wrist(1)) <= arm * 0.93) break;
    }
    a.bikeLean = lean;
    rig.base.forEach(([bone], i) => bone.quaternion.copy(saved[i]));
    a.group.updateMatrixWorld(true);
    settle();
  }
  const lean = a.bikeLean + 0.1 * stand - 0.14 * down;
  bend(lean);
  turnAbout(rig.neck, X, -lean * 0.4); // (the head up, looking where they're going)
  turnAbout(rig.head, X, -lean * 0.42);

  // feet on the pedals (the ball of the foot on the spindle), or the right one down on the road
  const feet = [[rig.L, 1, b.pedals[0]], [rig.R, -1, b.pedals[1]]];
  const targets = feet.map(([limb, s, pedal]) => {
    const t = pedal.getWorldPosition(new THREE.Vector3()).addScaledVector(Y, 0.1).addScaledVector(Z, -0.085).addScaledVector(X, -s * 0.01);
    if (s < 0 && down > 0) t.lerp(b.mesh.localToWorld(new THREE.Vector3(-0.27, 0.095, 0.02)), down);
    return t;
  });
  if (down > 0.5 && rig.R.shin) { // (a short leg: sit a little lower rather than let the foot hang)
    const L = at(rig.R.leg).distanceTo(at(rig.R.shin)) + at(rig.R.shin).distanceTo(at(rig.R.foot));
    const over = at(rig.R.leg).distanceTo(targets[1]) - L * 0.995;
    if (over > 0) { a.group.position.addScaledVector(Y, -Math.min(0.14, over) * (down - 0.5) * 2); a.group.updateMatrixWorld(true); }
  }
  feet.forEach(([limb, s], i) => {
    solve(limb.leg, limb.shin, limb.foot, targets[i], Z.clone().addScaledVector(X, s * 0.1));
    if (!limb.toe) return;
    const flat = s < 0 ? down : 0;
    const flex = Math.sin(b.pedalPhase + (s > 0 ? 0 : Math.PI)) * 0.22 * (1 - flat);
    aim(limb.foot, limb.toe, Z.clone().addScaledVector(Y, -0.5 - flex + 0.05 * flat).addScaledVector(X, s * 0.06));
  });

  // hands: the wrist just behind the grip, palm down on it (js/people.js closes the fingers round it: js/hand-poses.js)
  for (const [limb, s] of [[rig.L, 1], [rig.R, -1]]) {
    solve(limb.arm, limb.fore, limb.hand, wrist(s), Y.clone().multiplyScalar(-1).addScaledVector(X, s * 0.55).addScaledVector(Z, -0.35));
    const [index, , , pinky] = limb.fingers;
    const middle = limb.fingers[1]?.[0];
    if (!middle) continue;
    const dir = Z.clone().addScaledVector(Y, -0.22).addScaledVector(X, -s * 0.12).normalize();
    aim(limb.hand, middle, dir);
    if (index?.[0] && pinky?.[0]) { // roll the hand so the knuckles run along the bar, the little finger outwards
      const across = at(pinky[0]).sub(at(index[0]));
      across.addScaledVector(dir, -across.dot(dir)).normalize();
      const want = X.clone().multiplyScalar(s).addScaledVector(dir, -s * X.dot(dir)).normalize();
      const angle = Math.atan2(across.clone().cross(want).dot(dir), across.dot(want));
      turnAbout(limb.hand, dir, angle);
    }
  }
  rig.head.scale.setScalar(pov ? 0.05 : 1);
  for (const m of rig.headMeshes) m.visible = !pov;
  a.group.updateMatrixWorld(true);

  // the helmet on their head
  if (b.helmet) {
    b.helmet.visible = !pov;
    b.helmet.quaternion.copy(Q).multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), 0.12));
    rig.head.getWorldPosition(b.helmet.position).addScaledVector(Y, 0.1).addScaledVector(Z, 0.015);
    b.helmet.updateMatrixWorld(true);
  }
  return true;
}
