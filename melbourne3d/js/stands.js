// Standing about, talking, arguing and listening from recorded human motion (CMU: assets/mocap/stands.json, cut by
// tools/mocap/build_stands.py), in place of the clips whose hands rubbed at the head and body. Each recording is fitted to the
// person's own skeleton as ordinary looping clips: the legs and hips stand as their first idle stood (so no foot slides),
// the spine, neck, head and arms move as the performer did. tools/mocap/rubs.py does the same sums to check the hands.
import * as THREE from 'three/webgpu';

export const STANDS_URL = new URL('../assets/mocap/stands.json', import.meta.url);
// Real conversations (Talking With Hands 16.2M, CC BY-NC 4.0, its own file: assets/mocap/LICENSE-talk-twh.txt): used for the
// talking and listening where it is there, the CMU loops where it isn't
export const TALK_TWH_URL = new URL('../assets/mocap/talk-twh.json', import.meta.url);

// the game's clip name -> [recording, speed, head bowed (rad)]
const PLAN = {
  idle: ['idle1'], wait: ['idle2'], look: ['look'], angry_idle: ['idle2', 1.15], nervous_idle: ['idle2', 0.8, 0.28], thoughtful: ['idle1', 0.8, 0.18],
  listen: ['listen1|listen'], listen_angry: ['listen2|idle1', 1.1],
  talk: ['talk1|talk1'], talk_assured: ['talk2|talk3'], talk_cool: ['talk3|talk2', 0.85], talk_excited: ['talk4|talk2', 1.1], talk_angry: ['angry'], talk_nervous: ['listen2|listen', 0.8, 0.24]
};
const SHARE = { Spine1: 0.7, Spine2: 0.7, Neck: 0.5, Head: 0.6 };
const BIP = { Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head', Shoulder: 'Clavicle', Arm: 'UpperArm', ForeArm: 'Forearm', Hand: 'Hand' };
const bip = (n) => { const side = n.startsWith('Left') ? 'L_' : n.startsWith('Right') ? 'R_' : ''; return `Bip01_${side}${BIP[n.replace(/^(Left|Right)/, '')]}`; };

/** The CMU file, and (optional) the conversation file, whose recordings are filed as 'twh:name' */
export function unpackStands(json, twh = null) {
  const all = { fps: json.fps, bones: json.bones, acts: {} };
  for (const [set, pre] of [[json, ''], [twh, 'twh:']]) {
    for (const [name, a] of Object.entries(set?.acts || {})) {
      const s = atob(a.q), b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
      all.acts[pre + name] = { ...a, data: new Int16Array(b.buffer), dirs: set.dirs };
    }
  }
  return all;
}

/** The clips of PLAN for one person (`template`: their loaded scene), each on top of the first frame of base.idle */
export function standClips(data, template, base) {
  if (!data || !base.idle) return null;
  const root = template.clone(true);
  root.updateMatrixWorld(true);
  // the bind pose is the template's own untouched nodes, seen from the person (the skin's bone matrices are no use here: the
  // Rocketbox skins are bound Z-up in centimetres, and laid on by those the guards doubled over)
  const bind = new Map();
  root.traverse((o) => {
    if (o.isBone && !bind.has(o.name)) bind.set(o.name, { p: o.getWorldPosition(new THREE.Vector3()), q: o.getWorldQuaternion(new THREE.Quaternion()) });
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
    // the collar bones are not taken from the recordings (theirs point up: they hunched everyone's shoulders by 9 cm): they stay as
    // they stood, carried by the chest (not by the neck, which is their parent on the Rocketbox skeleton)
    if (n.endsWith('Shoulder')) {
      const chest = rig.find((r) => r.n === 'Spine2')?.bone;
      if (chest) rig.push({ i, n, bone, chest, follow: chest.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(bone.getWorldQuaternion(new THREE.Quaternion())), was: bone.quaternion.clone() });
      continue;
    }
    const share = SHARE[n];
    let dir = null;
    if (!share) {
      const next = n.endsWith('ForeArm') ? root.getObjectByName(n.replace('ForeArm', 'Hand')) || root.getObjectByName(bip(n.replace('ForeArm', 'Hand')))
        : n.endsWith('Arm') ? root.getObjectByName(n.replace('Arm', 'ForeArm')) || root.getObjectByName(bip(n.replace('Arm', 'ForeArm')))
          : bone.children.find((c) => /(Middle1|Finger2)$/.test(c.name)) || bone.children.find((c) => c.isBone);
      const to = next && bind.get(next.name);
      if (!to) continue;
      dir = to.p.clone().sub(b.p).normalize();
    }
    rig.push({ i, n, bone, share, dir, bind: b.q, fit: b.q, was: bone.quaternion.clone() });
  }
  if (rig.length < 8) return null;
  const made = {}, q = new THREE.Quaternion(), pq = new THREE.Quaternion(), bow = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), one = new THREE.Quaternion();
  for (const [name, [rec, speed = 1, head = 0]] of Object.entries(PLAN)) {
    const [a, b = a] = rec.split('|');
    const act = data.acts['twh:' + a] && rec.includes('|') ? data.acts['twh:' + a] : data.acts[b];
    for (const r of rig) if (r.dir) r.fit = new THREE.Quaternion().setFromUnitVectors(r.dir, new THREE.Vector3().fromArray(act.dirs[r.n]).normalize()).multiply(r.bind);
    const frames = act.n + 1, duration = act.n / data.fps / speed; // (the last key is the first again: a seamless loop)
    const times = Float32Array.from({ length: frames }, (_, f) => (f / act.n) * duration);
    const values = rig.map(() => new Float32Array(frames * 4));
    for (let f = 0; f < frames; f++) {
      for (const r of rig) r.bone.quaternion.copy(r.was);
      root.updateMatrixWorld(true);
      for (const [k, r] of rig.entries()) {
        const o = ((f % act.n) * data.bones.length + r.i) * 4;
        q.fromArray(act.data, o).normalize();
        if (r.follow) r.chest.getWorldQuaternion(q).multiply(r.follow);
        else if (r.share) {
          q.slerp(one.identity(), 1 - r.share);
          if (head && (r.n === 'Neck' || r.n === 'Head' || r.n === 'Spine2')) q.premultiply(bow.setFromAxisAngle(X, head * (r.n === 'Head' ? 1 : r.n === 'Neck' ? 0.6 : 0.3)));
        }
        r.bone.parent.updateWorldMatrix(true, false);
        r.bone.parent.getWorldQuaternion(pq).invert();
        r.bone.quaternion.copy(pq.multiply(r.follow ? q : q.multiply(r.fit)));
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
