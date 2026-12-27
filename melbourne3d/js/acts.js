// Motion-captured upper-body actions (drinking, passing, pouring, talking, mopping) from the CMU capture: the data and how to
// cut it is in tools/mocap/build_acts.py. They play over whatever the body is doing (sitting, standing): the spine, neck and head
// take the performer's *movement* on top of the person's own posture, the acting arm takes the performer's pose.
// A request is { name, t (s into the action), mirror (the other hand), speed, hold (s: stop there and stay), w (0..1), arms ('R', 'L', 'LR', '': body only) }.
import * as THREE from 'three/webgpu';

export const PASS_AT = 0.55; // s into 'give' and 'take' when the hands meet
let DATA = null;
if (typeof fetch === 'function') {
  fetch(new URL('../assets/mocap/acts.json', import.meta.url)).then((r) => r.json()).then((j) => {
    for (const a of Object.values(j.acts)) { const s = atob(a.q), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); a.data = new Int16Array(b.buffer); }
    DATA = j;
  }).catch((e) => console.warn('[acts] not loaded', e));
}
const swap = (n) => (n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n);
const BIP = { Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head', Shoulder: 'Clavicle', Arm: 'UpperArm', ForeArm: 'Forearm', Hand: 'Hand' };
const bip = (n) => { const side = n.startsWith('Left') ? 'L_' : n.startsWith('Right') ? 'R_' : ''; return `Bip01_${side}${BIP[n.replace(/^(Left|Right)/, '')]}`; };
const BODY = /^(Spine|Neck|Head|.*Shoulder)/; // (these move by how much the performer moved; the arms take the pose itself)
const MOST = { Spine1: 0.06, Spine2: 0.1, Neck: 0.18, Head: 0.26 }; // rad from where it was
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
const _d = new THREE.Quaternion(), _d0 = new THREE.Quaternion(), _g = new THREE.Quaternion(), _gi = new THREE.Quaternion(), _w = new THREE.Quaternion(), _pq = new THREE.Quaternion();

// this body's bones, and for the arms the turn from its bind pose to the performer's T pose
function rigOf(a) {
  if (a.actRig !== undefined) return a.actRig;
  const bind = new Map();
  a.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.bones.forEach((b, i) => { if (!bind.has(b.name)) { const p = new THREE.Vector3(), q = new THREE.Quaternion(); _m.copy(o.skeleton.boneInverses[i]).invert().decompose(p, q, _s); bind.set(b.name, { p: p.applyQuaternion(a.root.quaternion), q: q.premultiply(a.root.quaternion) }); } }); });
  const rig = {};
  for (const n of DATA.bones) { const bone = a.root.getObjectByName(n) || a.root.getObjectByName(bip(n)); if (bone && bind.has(bone.name)) rig[n] = { bone, was: new THREE.Quaternion() }; }
  for (const n of DATA.bones) {
    const r = rig[n];
    if (!r || BODY.test(n)) continue;
    const next = n.endsWith('ForeArm') ? rig[n.replace('ForeArm', 'Hand')]?.bone : n.endsWith('Arm') ? rig[n.replace('Arm', 'ForeArm')]?.bone
      : r.bone.children.find((c) => /(Middle1|Finger2)$/.test(c.name)) || r.bone.children.find((c) => c.isBone);
    const to = next && bind.get(next.name);
    if (!to) continue;
    const dir = to.p.clone().sub(bind.get(r.bone.name).p).normalize();
    r.fit = new THREE.Quaternion().setFromUnitVectors(dir, _v.fromArray(DATA.dirs[n]).normalize()).multiply(bind.get(r.bone.name).q);
  }
  return (a.actRig = rig.RightHand ? rig : null);
}
function read(act, i, frame, out, mirror) {
  const n = DATA.bones.length, o = (frame * n + i) * 4, d = act.data;
  out.set(d[o], d[o + 1], d[o + 2], d[o + 3]).normalize();
  if (mirror) { out.y = -out.y; out.z = -out.z; }
  return out;
}
function sample(act, name, f, out, mirror) {
  const i = DATA.bones.indexOf(mirror ? swap(name) : name), k = Math.floor(f);
  read(act, i, k, out, mirror);
  return out.slerp(read(act, i, act.loop ? (k + 1) % act.n : Math.min(k + 1, act.n - 1), _d0, mirror), f - k);
}
const ease = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** Where a request stands this frame: { act, f, w, arms, near: { R, L } } or null. Eased in and out over 0.3 s; a request
 *  taken away all at once fades from where it was */
export function stepAct(a, req, dt) {
  let s = null;
  const act = DATA && req && DATA.acts[req.name];
  if (act) {
    const t = Math.min(req.t * (req.speed || 1), req.hold ?? Infinity), len = act.n / DATA.fps;
    if (t >= 0 && (act.loop || t < len)) {
      const w = (req.w ?? 1) * ease(t / 0.3) * (act.loop ? 1 : ease((len - t) / 0.35));
      const arms = req.arms ?? (req.mirror && act.arms === 'R' ? 'L' : act.arms);
      const f = act.loop ? (t * DATA.fps) % act.n : Math.min(t * DATA.fps, act.n - 1);
      const near = (S) => (act['near' + (req.mirror ? (S === 'R' ? 'L' : 'R') : S)]?.[Math.floor(f)] || 0) * w;
      s = { act, f, w, arms, mirror: !!req.mirror, near: { R: arms.includes('R') ? near('R') : 0, L: arms.includes('L') ? near('L') : 0 } };
    }
  }
  if (!s && a.actLast && a.actLast.w > 0.02) s = { ...a.actLast, w: a.actLast.w * Math.exp(-dt * 9), near: { R: 0, L: 0 } };
  return (a.actLast = s);
}
/** Lay the action over the pose (after the clips; world matrices up to date) */
export function poseAct(a, s) {
  const rig = s && rigOf(a);
  if (!rig) return;
  a.group.getWorldQuaternion(_g); _gi.copy(_g).invert();
  for (const r of Object.values(rig)) r.bone.getWorldQuaternion(r.was);
  for (const n of DATA.bones) {
    const r = rig[n];
    if (!r) continue;
    const side = n.startsWith('Left') ? 'L' : n.startsWith('Right') ? 'R' : null;
    if (side && !s.arms.includes(side)) continue;
    if (BODY.test(n)) { // the movement since the action began, on top of their own posture
      sample(s.act, n, s.f, _d, s.mirror);
      _d.multiply(sample(s.act, n, 0, _w, s.mirror).invert());
      // (at part strength: a bottle's full head-back tilt was too much for a glass, and it swung the resting arm up with it)
      _d.slerp(_w.identity(), n.startsWith('Spine') ? 0.6 : 0.4);
      const most = MOST[n], ang = 2 * Math.acos(Math.min(1, Math.abs(_d.w))); // (and never further than a person at a table goes)
      if (most && ang > most) _d.slerp(_w.identity(), 1 - most / ang);
      _w.copy(_g).multiply(_d).multiply(_gi).multiply(r.was);
    } else {
      if (!r.fit) continue;
      sample(s.act, n, s.f, _d, s.mirror);
      _w.copy(_g).multiply(_d).multiply(r.fit);
    }
    r.bone.parent.updateWorldMatrix(true, false);
    r.bone.parent.getWorldQuaternion(_pq).invert();
    r.bone.quaternion.slerp(_pq.multiply(_w), s.w);
    r.bone.updateWorldMatrix(false, true);
  }
}
