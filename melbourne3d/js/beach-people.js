// The people on St Kilda beach (js/beach-life.js): the street crowd's own adult bodies (js/pedestrians.js) with bare arms, legs and
// feet, in bikinis, one-pieces, boardshorts, rash vests and T-shirts drawn on by a material of their own, and the poses the street
// has no use for: lying on a towel, sitting, propped on the elbows. Everyone here is an adult of 1.6 m or more.
// Two draws for the lot (near and far bodies), as the street's crowd.
import * as THREE from 'three/webgpu';
import { Fn, abs, attribute, color, float, floor, fract, instanceIndex, int, max, mix, normalize, sin, smoothstep, step, varying, vec2, vec3, vec4, vertexStage } from 'three/tsl';
import { PersonCrowd, PersonRig, PERSON_BONES as B } from './pedestrians.js';

const STRIDE = 31, INFO = (STRIDE - 1) * 4;
export const OUTFIT = { bikini: 0, onepiece: 1, rashie: 2, boardies: 3, lifeguard: 4, tee: 5 };
const SKIN = [0xe2b08c, 0xd49c74, 0xc68863, 0xb57d56, 0xa96f4c, 0x8a5535, 0x6b3d24];
const HAIR = [0x1a1512, 0x3a2a1a, 0x584022, 0x9c968e, 0x2a2624, 0xb08c56, 0x7a3a20, 0x4a3020, 0xc9a56c];
const SUIT = [0xc8283c, 0x14508c, 0x101418, 0x0f8a80, 0xe8a21c, 0xe6e2d8, 0x7a2a66, 0x2f6b3a, 0xe0607a];
const TRIM = [0xf4f0e6, 0xf2c53a, 0x1b2f4a, 0xe05a3c, 0x49b4c4];

// bare limbs: calves, ankles, arms and feet slimmer than the street's trousers, sleeves and shoes; the men's shorts stand off the leg
const geos = new Map();
function swimGeometry(src, detail) {
  if (geos.has(detail)) return geos.get(detail);
  const g = src.clone(), P = g.attributes.position, D = g.attributes.femaleDelta, S = g.attributes.skin, X = g.attributes.extra;
  for (let v = 0; v < P.count; v++) {
    const part = S.getW(v), y = P.getY(v);
    let dx = 0, dy = 0, dz = 0, both = false;
    if (part === 1) { const k = y < 0.62 ? -0.14 : y < 0.7 ? 0.17 : y < 0.8 ? 0.1 : 0.02; dx = X.getX(v) * k; dz = X.getY(v) * k; }
    else if (part === 3) { dx = X.getX(v) * -0.07; dz = X.getY(v) * -0.07; }
    else if (part === 2) { both = true; const x = P.getX(v); dx = (Math.sign(x) * 0.09 - x) * 0.14; dy = y > 0.05 ? (0.05 - y) * 0.12 : 0; }
    P.setXYZ(v, P.getX(v) + dx, y + dy, P.getZ(v) + dz);
    if (!both) D.setXYZ(v, D.getX(v) - dx, D.getY(v) - dy, D.getZ(v) - dz); // (the women's shape is left as it was)
  }
  geos.set(detail, g);
  return g;
}

const pick = (list, t) => { let c = color(list[0]); for (let i = 1; i < list.length; i++) c = mix(c, color(list[i]), step(i, t.mul(list.length))); return c; };
const soft = (a, b, x) => smoothstep(a, b, x);
const E = 0.003;
const above = (x, y) => soft(float(y).sub(E), float(y).add(E), x), below = (x, y) => above(x, y).oneMinus();

function dress(mat, pose) {
  const info = pose.element(int(instanceIndex).mul(STRIDE).add(STRIDE - 1)); // outfit * 1000 + seed, female, girth, hair
  const seed = info.x.sub(floor(info.x.div(1000)).mul(1000));
  const lane = (salt) => fract(sin(seed.add(salt).mul(12.9898)).mul(43758.5453));
  const skinAt = attribute('skin', 'vec4');
  const vPos = varying(vertexStage(vec4(attribute('position', 'vec3'), skinAt.w)), 'vSwimPos');
  const vSkin = varying(vertexStage(vec4(pick(SKIN, lane(17)), attribute('extra', 'vec3').z)), 'vSwimSkin');
  const vHair = varying(vertexStage(vec4(pick(HAIR, lane(3)), floor(info.x.div(1000)))), 'vSwimHair');
  const vSuit = varying(vertexStage(vec4(pick(SUIT, lane(29)), lane(61))), 'vSwimSuit');
  const vTrim = varying(vertexStage(vec4(pick(TRIM, lane(71)), step(0.5, lane(89)))), 'vSwimTrim');
  const vWho = varying(vertexStage(vec2(info.y, step(lane(41), 0.08).mul(info.y.oneMinus()))), 'vSwimWho');
  mat.colorNode = Fn(() => {
    const q = vPos.xyz, part = vPos.w, ax = abs(q.x), o = vHair.w, female = vWho.x;
    const is = (id) => step(abs(part.sub(id)), 0.3), wears = (k) => step(abs(o.sub(k)), 0.3);
    const front = soft(0.0, 0.03, q.z), body = is(0), leg = is(1), arm = is(3);
    const two = wears(OUTFIT.bikini), one = wears(OUTFIT.onepiece), rash = wears(OUTFIT.rashie), guard = wears(OUTFIT.lifeguard), tee = wears(OUTFIT.tee);
    const shorts = max(max(wears(OUTFIT.boardies), guard), max(tee, rash)), shirt = max(max(rash, guard), tee);
    // the top: a banded bikini top with shoulder straps and a back strap; the one-piece up to the same neckline
    const neckY = soft(0.0, 0.08, ax).mul(0.035).add(1.33);
    const straps = above(ax, 0.066).mul(below(ax, 0.086)).mul(above(q.y, 1.32));
    const top = mix(above(q.y, 1.272).mul(below(q.y, 1.296)), above(q.y, 1.245).mul(below(q.y, neckY)), front);
    const suitTop = max(top, straps.mul(below(q.y, 1.5)));
    const whole = max(mix(below(q.y, 1.24), below(q.y, neckY), front), straps.mul(below(q.y, 1.5)));
    const brief = max(body.mul(below(q.y, 0.985)), leg.mul(above(q.y, ax.sub(0.03).mul(0.55).add(0.848))));
    const shortsOn = max(body.mul(below(q.y, 1.005)), leg.mul(above(q.y, mix(0.635, 0.735, female))));
    const shirtOn = max(body.mul(above(q.y, 0.985)).mul(below(q.y, 1.492)), arm.mul(below(vSkin.w, mix(0.44, 0.86, rash))));
    // the cloth's own pattern: plain, stripes round, or a side panel on shorts
    const stripes = step(0.62, vSuit.w).mul(below(q.y, 1.325)).mul(soft(-0.2, 0.2, sin(q.y.mul(190))));
    const suit = mix(vSuit.xyz, vTrim.xyz, stripes.mul(shorts.oneMinus()));
    const side = above(ax, 0.128).mul(vTrim.w), hem = below(q.y, mix(0.652, 0.75, female)).mul(leg);
    const shortsCol = mix(mix(vSuit.xyz, vTrim.xyz, max(side, hem.mul(0.8))), color(0xc01f26), guard);
    const shirtCol = mix(mix(vTrim.xyz, vSuit.xyz, vTrim.w), color(0xf3c51c), guard);
    // skin, face and hair
    const out = vec3(vSkin.xyz).toVar();
    out.assign(mix(out, suit, max(two.mul(max(body.mul(suitTop), brief)), one.mul(max(body.mul(whole), brief)))));
    out.assign(mix(out, shortsCol, shorts.mul(shortsOn)));
    out.assign(mix(out, shirtCol, shirt.mul(shirtOn)));
    const hd = normalize(vec2(q.x, q.z.add(0.01)));
    const hairline = hd.y.mul(0.055).add(1.62).sub(hd.x.mul(hd.x).sub(hd.y.mul(hd.y)).mul(0.005)).add(vWho.y.mul(0.3));
    const face = soft(0.06, 0.08, q.z), eyeX = abs(ax.sub(0.031));
    const eyes = soft(0.011, 0.006, eyeX).mul(soft(0.0055, 0.002, abs(q.y.sub(1.627)))).mul(face);
    const brows = soft(0.016, 0.01, eyeX).mul(soft(0.0035, 0.0012, abs(q.y.sub(1.646)))).mul(face);
    const mouth = soft(0.022, 0.014, ax).mul(soft(0.0045, 0.0015, abs(q.y.sub(1.549)))).mul(face);
    const shades = max(soft(0.026, 0.021, eyeX).mul(soft(0.017, 0.013, abs(q.y.sub(1.626)))).mul(soft(0.03, 0.05, q.z)), soft(0.004, 0.002, abs(q.y.sub(1.634))).mul(soft(0.0, 0.02, q.z))).mul(step(0.45, fract(vSuit.w.mul(7.3))));
    const skinFace = mix(mix(vSkin.xyz.mul(eyes.mul(0.7).add(brows.mul(0.45)).oneMinus()), vSkin.xyz.mul(color(0xb06a5c)).mul(1.15), mouth.mul(0.7)), color(0x101114), shades);
    out.assign(mix(out, mix(skinFace, vHair.xyz, above(q.y, hairline)), is(5)));
    const strands = vHair.xyz.mul(sin(q.x.mul(170).add(q.z.mul(130))).mul(0.06).add(0.97));
    out.assign(mix(out, mix(strands, vSkin.xyz, vWho.y.mul(step(q.y, 1.755))), step(5.5, part)));
    return out;
  })();
  mat.roughnessNode = float(0.72);
}

export function createSwimCrowd(maxCount, farDistance) {
  const crowd = new PersonCrowd(maxCount, { farDistance, castShadow: false });
  crowd.lods.forEach((l, i) => { l.mesh.geometry = swimGeometry(l.mesh.geometry, i); dress(l.mesh.material, l.pose); l.mesh.name = i ? 'BeachPeopleFar' : 'BeachPeopleNear'; });
  return crowd;
}

export function createSwimmer(o) {
  const rig = new PersonRig(o);
  rig.pose[INFO] = o.outfit * 1000 + (o.seed % 900);
  return rig;
}

// ---- poses ---------------------------------------------------------------------------------------------------------
// In metres before the person's height, from the ground under the pelvis, +z the way they face: the pelvis's height, the pitch of
// pelvis, chest and head (+ forward), the head's turn, hands [x, y, z] and feet [x, y, z, pitch], left then right.
export const POSES = {
  back: { y: 0.125, p: -1.5, c: -1.5, h: -1.32, t: 0, hands: [[0.33, 0.06, 0.06], [-0.33, 0.06, 0.02]], feet: [[0.12, 0.09, 0.88, -1.15], [-0.12, 0.09, 0.88, -1.15]] },
  knee: { y: 0.125, p: -1.48, c: -1.46, h: -1.2, t: 0.25, hands: [[0.17, 0.12, -0.72], [-0.34, 0.06, 0.04]], feet: [[0.12, 0.09, 0.88, -1.15], [-0.13, 0.085, 0.46, 0]] },
  front: { y: 0.115, p: 1.5, c: 1.47, h: 1.3, t: 0.9, hands: [[0.2, 0.06, 0.66], [-0.2, 0.06, 0.66]], feet: [[0.12, 0.11, -0.9, 1.3], [-0.12, 0.11, -0.9, 1.3]] },
  read: { y: 0.115, p: 1.5, c: 1.02, h: 0.35, t: 0, hands: [[0.1, 0.09, 0.72], [-0.1, 0.09, 0.72]], feet: [[0.12, 0.11, -0.9, 1.3], [-0.12, 0.11, -0.9, 1.3]] },
  sit: { y: 0.125, p: -0.2, c: 0.16, h: 0.02, t: 0, hands: [[0.1, 0.4, 0.4], [-0.1, 0.4, 0.4]], feet: [[0.13, 0.085, 0.5, 0], [-0.13, 0.085, 0.47, 0]] },
  prop: { y: 0.125, p: -0.55, c: -0.42, h: -0.05, t: 0, hands: [[0.3, 0.07, -0.42], [-0.3, 0.07, -0.42]], feet: [[0.12, 0.09, 0.84, -1.1], [-0.13, 0.085, 0.5, 0]] },
  chair: { y: 0.36, p: -0.42, c: -0.34, h: -0.02, t: 0, hands: [[0.3, 0.5, 0.18], [-0.3, 0.5, 0.18]], feet: [[0.13, 0.085, 0.62, 0], [-0.13, 0.085, 0.56, 0]] },
  crouch: { y: 0.5, p: 0.45, c: 0.6, h: 0.05, t: 0, hands: [[0.26, 0.3, 0.42], [-0.24, 0.45, 0.35]], feet: [[0.1, 0.085, 0.12, 0], [-0.1, 0.12, -0.22, 0.5]] },
  stand: { y: 0.957, p: 0.035, c: 0.05, h: 0.05, t: 0, hands: [[0.27, 0.82, 0.05], [-0.27, 0.82, 0.05]], feet: [[0.075, 0.08, 0, 0], [-0.075, 0.08, 0, 0]] }
};
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const root = new THREE.Quaternion(), qp = new THREE.Quaternion(), qc = new THREE.Quaternion(), qh = new THREE.Quaternion(), qt = new THREE.Quaternion();
const pel = new THREE.Vector3(), che = new THREE.Vector3(), tmp = new THREE.Vector3(), sho = new THREE.Vector3(), tgt = new THREE.Vector3(), pole = new THREE.Vector3(), fr = new THREE.Vector3();
const lerp = (a, b, k) => a + (b - a) * k;
const UPPER = [B.UPPER_ARM_L, B.UPPER_ARM_R], FORE = [B.FOREARM_L, B.FOREARM_R], THIGH = [B.THIGH_L, B.THIGH_R], SHIN = [B.SHIN_L, B.SHIN_R];

/** Put a rig in the pose k of the way from a to b, at (x, y, z) facing yaw on ground falling away at `slope` (rad) ahead of them */
export function strike(rig, a, b, k, x, y, z, yaw, slope, breath = 0, look = 0) {
  const s = rig.s, v = (key) => lerp(a[key], b[key], k);
  rig.yaw = yaw; rig.placed = false; // (the walking rig starts afresh when they are up)
  root.setFromAxisAngle(Y, yaw).multiply(qt.setFromAxisAngle(X, slope * (1 - v('y'))));
  const local = (out, lx, ly, lz) => { out.set(lx, ly, lz).multiplyScalar(s).applyQuaternion(root); out.x += x; out.y += y; out.z += z; return out; };
  const pitch = v('p');
  qp.copy(root).multiply(qt.setFromAxisAngle(X, pitch));
  local(pel, 0, v('y'), 0);
  rig.writeBone(B.PELVIS, qp, pel);
  qc.copy(root).multiply(qt.setFromAxisAngle(X, v('c') + breath));
  rig.writeBone(B.CHEST, qc, rig.jointFrom(B.PELVIS, B.CHEST, qp, pel, che));
  const hp = v('h');
  qh.copy(root).multiply(qt.setFromAxisAngle(X, hp)).multiply(qt.setFromAxisAngle(Y, v('t') + look));
  rig.writeBone(B.HEAD, qh, rig.jointFrom(B.CHEST, B.HEAD, qc, che, tmp));
  for (let i = 0; i < 2; i++) {
    const side = i ? -1 : 1, H = a.hands[i], I = b.hands[i], F = a.feet[i], G = b.feet[i];
    rig.jointFrom(B.CHEST, UPPER[i], qc, che, sho);
    local(tgt, lerp(H[0], I[0], k), lerp(H[1], I[1], k), lerp(H[2], I[2], k));
    pole.set(side * (Math.abs(pitch) > 1.1 ? 1 : 0.45), Math.abs(pitch) > 1.1 ? 0.1 : -0.6, -0.35).applyQuaternion(root);
    fr.set(0, 0, 1).applyQuaternion(qc);
    rig.limb(UPPER[i], FORE[i], sho, tgt, 0.3 * s, 0.325 * s, pole, fr, side * 0.14);
    rig.jointFrom(B.PELVIS, THIGH[i], qp, pel, sho);
    local(tgt, lerp(F[0], G[0], k), lerp(F[1], G[1], k), lerp(F[2], G[2], k));
    // the knees bend the way the front of the body faces, and up when they are down on the sand
    fr.set(0, 0, 1).applyQuaternion(qp); if (v('y') < 0.7) fr.y += 0.8;
    pole.copy(fr).addScaledVector(tmp.set(side, 0, 0).applyQuaternion(root), 0.12);
    const ankle = rig.limb(THIGH[i], SHIN[i], sho, tgt, 0.42 * s, 0.42 * s, pole, fr);
    rig.writeFoot(i, ankle, qh.copy(root).multiply(qt.setFromAxisAngle(X, lerp(F[3], G[3], k))), 0);
  }
}

/** Reach a hand (0 left, 1 right) of a posed rig to a point in the world */
export function reach(rig, i, x, y, z) {
  const a = rig.pose, o = B.CHEST * 8, s = rig.s, side = i ? -1 : 1;
  qc.set(a[o], a[o + 1], a[o + 2], a[o + 3]);
  sho.copy(rig.bind[UPPER[i]]).multiplyScalar(s).applyQuaternion(qc); sho.x += a[o + 4]; sho.y += a[o + 5]; sho.z += a[o + 6];
  fr.copy(Z).applyQuaternion(qc); pole.set(side * 0.8, -0.8, -0.3).applyQuaternion(qc);
  rig.limb(UPPER[i], FORE[i], sho, tgt.set(x, y, z), 0.3 * s, 0.325 * s, pole, fr, side * 0.14);
}

/** The matrix that carries something modelled on the standing body's head (bind pose, metres) on to this rig's head */
export function headMatrix(rig, out) {
  const a = rig.pose, o = B.HEAD * 8;
  return out.compose(tmp.set(a[o + 4], a[o + 5], a[o + 6]), qh.set(a[o], a[o + 1], a[o + 2], a[o + 3]), sho.setScalar(a[o + 7]));
}
