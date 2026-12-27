// Standing about, talking, arguing and listening from recorded human motion (CMU: assets/mocap/stands.json, cut by
// tools/mocap/build_stands.py), in place of the clips whose hands rubbed at the head and body. Each recording is fitted to the
// person's own skeleton as ordinary looping clips: the legs and hips stand as their first idle stood (so no foot slides),
// the spine, neck, head and arms move as the performer did. tools/mocap/rubs.py does the same sums to check the hands.
import * as THREE from 'three/webgpu';

export const STANDS_URL = new URL('../assets/mocap/stands.json', import.meta.url);

// the game's clip name -> [recording, speed, head bowed (rad)]
const PLAN = {
  idle: ['idle1'], wait: ['idle2'], look: ['look'], angry_idle: ['idle2', 1.15], nervous_idle: ['idle2', 0.8, 0.28], thoughtful: ['idle1', 0.8, 0.18],
  listen: ['listen'], listen_angry: ['idle1', 1.1],
  talk: ['talk1'], talk_assured: ['talk3'], talk_cool: ['talk2', 0.85], talk_excited: ['talk2', 1.1], talk_angry: ['angry'], talk_nervous: ['listen', 0.8, 0.24]
};
const SHARE = { Spine1: 0.7, Spine2: 0.7, Neck: 0.5, Head: 0.6 };
const BIP = { Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head', Shoulder: 'Clavicle', Arm: 'UpperArm', ForeArm: 'Forearm', Hand: 'Hand' };
const bip = (n) => { const side = n.startsWith('Left') ? 'L_' : n.startsWith('Right') ? 'R_' : ''; return `Bip01_${side}${BIP[n.replace(/^(Left|Right)/, '')]}`; };

export function unpackStands(json) {
  for (const a of Object.values(json.acts)) { const s = atob(a.q), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); a.data = new Int16Array(b.buffer); }
  return json;
}

/** The clips of PLAN for one person (`template`: their loaded scene), each on top of the first frame of base.idle */
export function standClips(data, template, base) {
  if (!data || !base.idle) return null;
  const root = template.clone(true);
  root.updateMatrixWorld(true);
  const bind = new Map();
  template.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton.bones.forEach((b, i) => {
      if (bind.has(b.name)) return;
      const p = new THREE.Vector3(), q = new THREE.Quaternion();
      new THREE.Matrix4().copy(o.skeleton.boneInverses[i]).invert().decompose(p, q, new THREE.Vector3());
      bind.set(b.name, { p: p.applyQuaternion(template.quaternion), q: q.premultiply(template.quaternion) });
    });
  });
  // the standing pose everything sits on: the old idle's first frame
  const still = new Map();
  for (const t of base.idle.tracks) {
    const [name, prop] = t.name.split('.');
    if (prop !== 'quaternion' && prop !== 'position') continue;
    const bone = root.getObjectByName(name);
    if (!bone) continue;
    bone[prop].fromArray(t.values);
    still.set(t.name, { bone, prop, value: Array.from(t.values.slice(0, t.getValueSize())) });
  }
  root.updateMatrixWorld(true);
  const rig = [];
  for (const [i, n] of data.bones.entries()) {
    const bone = root.getObjectByName(n) || root.getObjectByName(bip(n));
    const b = bone && bind.get(bone.name);
    if (!b) continue;
    const share = SHARE[n];
    let fit = b.q;
    if (!share) {
      const next = n.endsWith('ForeArm') ? root.getObjectByName(n.replace('ForeArm', 'Hand')) || root.getObjectByName(bip(n.replace('ForeArm', 'Hand')))
        : n.endsWith('Arm') ? root.getObjectByName(n.replace('Arm', 'ForeArm')) || root.getObjectByName(bip(n.replace('Arm', 'ForeArm')))
          : bone.children.find((c) => /(Middle1|Finger2)$/.test(c.name)) || bone.children.find((c) => c.isBone);
      const to = next && bind.get(next.name);
      if (!to) continue;
      const dir = to.p.clone().sub(b.p).normalize();
      fit = new THREE.Quaternion().setFromUnitVectors(dir, new THREE.Vector3().fromArray(data.dirs[n]).normalize()).multiply(b.q);
    }
    rig.push({ i, n, bone, share, fit, was: bone.quaternion.clone() });
  }
  if (rig.length < 10) return null;
  const made = {}, q = new THREE.Quaternion(), pq = new THREE.Quaternion(), bow = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), one = new THREE.Quaternion();
  for (const [name, [rec, speed = 1, head = 0]] of Object.entries(PLAN)) {
    const act = data.acts[rec];
    const frames = act.n + 1, duration = act.n / data.fps / speed; // (the last key is the first again: a seamless loop)
    const times = Float32Array.from({ length: frames }, (_, f) => (f / act.n) * duration);
    const values = rig.map(() => new Float32Array(frames * 4));
    for (let f = 0; f < frames; f++) {
      for (const r of rig) r.bone.quaternion.copy(r.was);
      root.updateMatrixWorld(true);
      for (const [k, r] of rig.entries()) {
        const o = ((f % act.n) * data.bones.length + r.i) * 4;
        q.fromArray(act.data, o).normalize();
        if (r.share) {
          q.slerp(one.identity(), 1 - r.share);
          if (head && (r.n === 'Neck' || r.n === 'Head' || r.n === 'Spine2')) q.premultiply(bow.setFromAxisAngle(X, head * (r.n === 'Head' ? 1 : r.n === 'Neck' ? 0.6 : 0.3)));
        }
        r.bone.parent.updateWorldMatrix(true, false);
        r.bone.parent.getWorldQuaternion(pq).invert();
        r.bone.quaternion.copy(pq.multiply(q.multiply(r.fit)));
        r.bone.updateWorldMatrix(false, false);
        r.bone.quaternion.toArray(values[k], f * 4);
      }
    }
    const tracks = rig.map((r, k) => new THREE.QuaternionKeyframeTrack(`${r.bone.name}.quaternion`, times, values[k]));
    const moved = new Set(tracks.map((t) => t.name));
    for (const [track, s] of still) {
      if (moved.has(track)) continue;
      const Track = s.prop === 'position' ? THREE.VectorKeyframeTrack : THREE.QuaternionKeyframeTrack;
      tracks.push(new Track(track, [0], s.value));
    }
    made[name] = new THREE.AnimationClip(name, duration, tracks);
  }
  // sitting: the hands stay put where the clip begins (they rubbed each other in the lap)
  for (const [name, clip] of Object.entries(base)) {
    if (!/^sit/.test(name)) continue;
    const c = clip.clone();
    c.tracks = c.tracks.map((t) => {
      if (!/(Arm|Forearm|Hand|Finger\w*|Hand(Thumb|Index|Middle|Ring|Pinky)\d)\.quaternion$/.test(t.name)) return t;
      return new THREE.QuaternionKeyframeTrack(t.name, [0], Array.from(t.values.slice(0, 4)));
    });
    made[name] = c;
  }
  return made;
}
