// js/story/props.js: small things in people's hands for the story's scenes. giveProp(person, kind) takes a setActor person
// (cast.actor(key)) and parents a few triangles to a hand bone, once; showProps(person, kinds) says which are out.
import * as THREE from 'three/webgpu';

const mat = (color, basic = false) => new (basic ? THREE.MeshBasicNodeMaterial : THREE.MeshLambertNodeMaterial)({ color });
let M = null;
const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); return q; };
// kind -> [hand, parts] (axes: the person's own at the moment it is handed over: x left, y up, z forward, metres)
const KINDS = {
  phone: ['Right', () => [box(0.038, 0.14, 0.012, M.black, 0, -0.07, 0.03), box(0.028, 0.11, 0.002, M.screen, 0, -0.07, 0.037)]],
  torch: ['Right', () => [box(0.04, 0.04, 0.17, M.black, 0, -0.08, 0.05), box(0.052, 0.052, 0.02, M.glow, 0, -0.08, 0.145)]],
  cigarette: ['Left', () => [box(0.012, 0.012, 0.085, M.white, 0, -0.09, 0.05), box(0.014, 0.014, 0.014, M.ember, 0, -0.09, 0.098)]]
};

/** cast.setActor, with the hands' reaches at full weight unless they say (js/people.js wants a `w` on each) */
export const act = (cast, key, id, pose, anim) => cast.setActor(key, id, pose?.reach ? { ...pose, reach: pose.reach.map((r) => ({ w: 1, ...r })) } : pose, anim);

export function giveProp(person, kind) {
  if (!person) return null;
  person.storyProps ||= {};
  if (person.storyProps[kind]) return person.storyProps[kind];
  const [side, make] = KINDS[kind] || [];
  const bone = side && (person.root.getObjectByName(`${side}Hand`) || person.root.getObjectByName(`Bip01_${side[0]}_Hand`));
  if (!bone) return null;
  M ||= { black: mat(0x15171a), white: mat(0xeeeade), screen: mat(0x7fb7ff, true), glow: mat(0xfff2c0, true), ember: mat(0xff6a1a, true) };
  person.group.updateMatrixWorld(true);
  const q = bone.getWorldQuaternion(new THREE.Quaternion()), gq = person.group.getWorldQuaternion(new THREE.Quaternion()), s = bone.getWorldScale(new THREE.Vector3());
  const holder = new THREE.Group();
  holder.quaternion.copy(q.invert().multiply(gq));
  holder.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
  holder.add(...make());
  bone.add(holder);
  return (person.storyProps[kind] = holder);
}
/** Hand over every kind in `kinds` and put the rest of this person's things away */
export function showProps(person, kinds = []) {
  if (!person) return;
  for (const k of kinds) giveProp(person, k);
  for (const [k, h] of Object.entries(person.storyProps || {})) h.visible = kinds.includes(k);
}
