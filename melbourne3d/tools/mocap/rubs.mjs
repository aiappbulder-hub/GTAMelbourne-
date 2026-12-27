// Lists, per body and clip, when a hand comes to the head, neck, chest, belly or the other arm, and when it moves to and fro
// there (a "rub": what reads as scratching). The clips are played on the person's own skeleton with three.js.
// Usage (from melbourne3d/):  THREE=<three@0.187.0 package folder> node tools/mocap/rubs.mjs [--times]
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
const root = new URL('file://' + process.env.THREE.replace(/\/?$/, '/'));
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { if (s === 'three' || s === 'three/webgpu') return { url: ${JSON.stringify(new URL('build/three.module.js', root).href)}, shortCircuit: true }; return n(s, c); }`));
const THREE = await import('three');
const { standClips, unpackStands } = await import('../../js/stands.js');
const A = new URL('../../assets/', import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, A)));

function glb(file) {
  const b = readFileSync(new URL(file, A)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const nodes = j.nodes.map((d) => { const o = new THREE.Object3D(); o.name = THREE.PropertyBinding.sanitizeNodeName(d.name || ''); if (d.translation) o.position.fromArray(d.translation); if (d.rotation) o.quaternion.fromArray(d.rotation); if (d.scale) o.scale.fromArray(d.scale); if (d.matrix) o.applyMatrix4(new THREE.Matrix4().fromArray(d.matrix)); return o; });
  j.nodes.forEach((d, i) => (d.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const scene = new THREE.Object3D();
  for (const i of j.scenes[0].nodes) scene.add(nodes[i]);
  scene.updateMatrixWorld(true);
  const read = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], o = (v.byteOffset || 0) + (a.byteOffset || 0);
    const stride = v.byteStride || size * ({ 5126: 4, 5122: 2, 5120: 1 }[a.componentType]), out = new Float32Array(a.count * size);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < size; c++) { const p = o + k * stride; out[k * size + c] = a.componentType === 5126 ? bin.readFloatLE(p + c * 4) : a.componentType === 5122 ? Math.max(bin.readInt16LE(p + c * 2) / 32767, -1) : Math.max(bin.readInt8(p + c) / 127, -1); }
    return out; };
  const clips = (j.animations || []).map((an) => new THREE.AnimationClip(an.name, -1, an.channels.filter((c) => c.target.path !== 'weights').map((c) => { const s = an.samplers[c.sampler], name = `${nodes[c.target.node].name}.${c.target.path === 'rotation' ? 'quaternion' : c.target.path === 'translation' ? 'position' : 'scale'}`; return new (c.target.path === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack)(name, read(s.input), read(s.output)); })));
  // (the rest pose stands in for the bind pose)
  const bones = nodes.filter((o) => o.name), skin = new THREE.Object3D();
  skin.isSkinnedMesh = true;
  skin.skeleton = { bones, boneInverses: bones.map((o) => o.matrixWorld.clone().invert()) };
  scene.add(skin);
  return { scene, clips };
}
const parse = (f) => json(f).clips.map((c) => { const a = THREE.AnimationClip.parse(c); a.tracks = a.tracks.filter((t) => !t.name.startsWith('MotionExtractionHelper')); return a; });
const byName = (list) => Object.fromEntries(list.map((c) => [c.name, c]));

function bodies() {
  const out = [];
  for (const [id, sex] of [['people/Little_G.glb', 'm'], ['people/Female_Adult_04.glb', 'f']]) {
    const t = glb(id);
    out.push({ name: `Rocketbox ${sex}`, t: t.scene, base: byName([...parse(`people/clips-${sex}.json`), ...parse(`people/story-${sex}.json`), ...parse(`people/sit-${sex}.json`)]) });
  }
  const p = glb('ara/player.glb'), talk = byName(glb('ara/talk-clips.glb').clips), own = byName(p.clips);
  const mo = json('mocap/cast-clips.json').clips.idle, un = (s, k) => Float32Array.from(new Int16Array(Uint8Array.from(Buffer.from(s, 'base64')).buffer), (v) => v / k);
  const times = Float32Array.from({ length: mo.frames }, (_, i) => (i / (mo.frames - 1)) * mo.duration);
  const idle = new THREE.AnimationClip('idle', mo.duration, [new THREE.VectorKeyframeTrack('Hips.position', times, un(mo.hips, 10000)), ...Object.entries(mo.bones).map(([b, v]) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, un(v, 32767)))]);
  out.push({ name: 'Ara (player)', t: p.scene, base: { idle, talk: talk['UAL talk'], listen: talk['UAL fold arms'], phone: talk['UAL phone'], sit_talk: talk['UAL sit talk'] } });
  return out;
}
const bipName = { Head: 'Head', Neck: 'Neck', Hips: 'Pelvis', LeftArm: 'L_UpperArm', RightArm: 'R_UpperArm', LeftForeArm: 'L_Forearm', RightForeArm: 'R_Forearm', LeftHand: 'L_Hand', RightHand: 'R_Hand' };
function segDist(p, a, b) { const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1); return p.distanceTo(a.clone().addScaledVector(ab, t)); }

export function measure(template, clip, seconds = clip.duration) {
  const r = template.clone(true), mixer = new THREE.AnimationMixer(r);
  mixer.clipAction(clip).play();
  const B = Object.fromEntries(Object.entries(bipName).map(([k, v]) => [k, r.getObjectByName(k) || r.getObjectByName('Bip01_' + v)]));
  const at = (k) => B[k].getWorldPosition(new THREE.Vector3());
  mixer.setTime(0); r.updateMatrixWorld(true);
  const k = 0.6 / at('Head').distanceTo(at('Hips')); // (metres on a grown person)
  const dt = 1 / 20, rows = [];
  for (let t = 0; t < seconds; t += dt) {
    mixer.setTime(t % clip.duration); r.updateMatrixWorld(true);
    const P = Object.fromEntries(Object.keys(B).map((n) => [n, at(n).multiplyScalar(k)]));
    const row = {};
    for (const [S, O] of [['Left', 'Right'], ['Right', 'Left']]) {
      const hand = (X) => P[X + 'Hand'].clone().addScaledVector(P[X + 'Hand'].clone().sub(P[X + 'ForeArm']).normalize(), 0.08);
      const h = hand(S), head = P.Head.clone(); head.y += 0.08;
      let on = null;
      if (h.distanceTo(head) < 0.2) on = 'head';
      else if (segDist(h, P.Neck, P.Head) < 0.13) on = 'neck';
      else if (segDist(h, P.Hips, P.Neck) < 0.19) on = h.y > (P.Hips.y + P.Neck.y) / 2 ? 'chest' : 'belly';
      else if (Math.min(segDist(h, P[O + 'ForeArm'], hand(O)), segDist(h, P[O + 'Arm'], P[O + 'ForeArm'])) < 0.11) on = 'other arm';
      row[S] = { on, p: h.sub(P.Neck) };
    }
    rows.push(row);
  }
  const out = [];
  for (const S of ['Left', 'Right']) {
    for (let i = 0; i < rows.length;) {
      if (!rows[i][S].on) { i++; continue; }
      let j = i; while (j < rows.length && rows[j][S].on) j++;
      // to and fro: the path walked, and how often the way turns back
      let path = 0, turns = 0, last = null;
      for (let n = i + 1; n < j; n++) { const v = rows[n][S].p.clone().sub(rows[n - 1][S].p); path += v.length(); if (v.length() / dt > 0.02) { if (last && v.dot(last) < 0) turns++; last = v; } }
      const speed = path / Math.max(dt, (j - i - 1) * dt);
      out.push({ hand: S[0], on: rows[i][S].on, from: +(i * dt).toFixed(1), s: +((j - i) * dt).toFixed(1), rub: turns >= 2 && speed > 0.04 });
      i = j;
    }
  }
  return out;
}

const data = unpackStands(json('mocap/stands.json'), json('mocap/talk-twh.json'));
const times = process.argv.includes('--times');
for (const b of bodies()) {
  const after = standClips(data, b.t, b.base);
  console.log(`\n${b.name}: clip | before: contact s, rubs, where | after`);
  for (const name of [...new Set([...Object.keys(b.base), ...Object.keys(after)])]) {
    if (/walk|run|sprint|crouch|die|wave|cheer|laugh|nod|deny|^no$|shrug/.test(name) && !times) { if (!/shrug|laugh/.test(name)) continue; }
    const show = (c) => {
      if (!c) return '-';
      const e = measure(b.t, c), s = e.reduce((n, x) => n + x.s, 0);
      return `${s.toFixed(1)}/${c.duration.toFixed(0)}s ${e.filter((x) => x.rub).length} [${[...new Set(e.map((x) => x.on))].join(',')}]` + (times ? ' ' + e.map((x) => `${x.hand} ${x.on} ${x.from}+${x.s}${x.rub ? ' RUB' : ''}`).join('; ') : '');
    };
    console.log(`  ${name.padEnd(14)} | ${show(b.base[name])} | ${show(after[name] || b.base[name])}`);
  }
}
