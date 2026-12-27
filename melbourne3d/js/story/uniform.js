// js/story/uniform.js: Victoria Police blues on the game's own officer bodies ('ara:sgt' / 'ara:cons'), for filmed scenes: navy
// shirt and trousers, a POLICE vest, the cap with the blue and white checked band, a black belt. dress(actor) once; safe to repeat.
import * as THREE from 'three/webgpu';
import { texture, select, vec3 } from 'three/tsl';

let kit = null;
function parts() {
  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const std = (o) => new THREE.MeshStandardNodeMaterial({ roughness: 0.8, ...o });
  const band = canvas(96, 8, (x) => { for (let i = 0; i < 24; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#f4f6f8' : '#1546a0'; x.fillRect(i * 4, j * 4, 4, 4); } });
  band.magFilter = THREE.NearestFilter;
  const sign = canvas(128, 40, (x) => { x.fillStyle = '#10182c'; x.fillRect(0, 0, 128, 40); x.fillStyle = '#f4f6f8'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('POLICE', 64, 22, 118); });
  return { navy: std({ color: 0x0f1d3d }), black: std({ color: 0x08090c, roughness: 0.5 }), band: std({ map: band }), sign: new THREE.MeshBasicNodeMaterial({ map: sign, color: 0xbbbbbb }), tinted: new WeakMap() };
}
export function dress(a) {
  if (!a?.root || a.blues) return;
  a.blues = true;
  kit ||= parts();
  let own = false; // (the game's Police_Male bodies have a uniform and cap of their own: only its blue is taken down to navy)
  a.root.traverse((o) => {
    const m = o.isMesh && o.material;
    if (!m?.map || !/^m\d+_body$/.test(m.name)) return;
    own = true;
    let c = kit.tinted.get(m);
    if (!c) { c = new THREE.MeshStandardNodeMaterial({ normalMap: m.normalMap, roughness: 0.8 }); c.name = m.name; const t = texture(m.map); c.colorNode = t.rgb.mul(select(t.b.greaterThan(t.r.mul(1.15)), vec3(0.2, 0.24, 0.38), vec3(1, 1, 1))); kit.tinted.set(m, c); }
    o.material = c;
  });
  if (own) return;
  a.root.traverse((o) => {
    const m = o.isMesh && o.material;
    if (!m?.name || !/outfit|body|shoe|heel/i.test(m.name)) return;
    let c = kit.tinted.get(m);
    if (!c) { c = m.clone(); c.map = null; c.color.setHex(/shoe|heel/i.test(m.name) ? 0x0b0b0d : 0x141d36); kit.tinted.set(m, c); } // (no map: jeans and all become the one navy, the folds stay in the normal map)
    o.material = c;
  });
  a.group.updateMatrixWorld(true);
  const hold = (name) => { // a holder on a bone whose axes are the person's own, in metres
    const bone = a.root.getObjectByName(name) || a.root.getObjectByName(`Bip01_${name}`);
    if (!bone) return null;
    const h = new THREE.Group();
    h.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(a.group.getWorldQuaternion(new THREE.Quaternion())));
    const s = bone.getWorldScale(new THREE.Vector3());
    h.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
    bone.add(h);
    return h;
  };
  const add = (h, geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); h.add(o); return o; };
  const head = hold('Head'), chest = hold('Spine1'), hips = hold('Hips');
  if (head) { // the cap is set down from the top of this head, whatever its size
    const bone = (n) => a.root.getObjectByName(n) || a.root.getObjectByName(`Bip01_${n}`), v = new THREE.Vector3();
    const end = bone('HeadTop_End');
    const top = end ? end.getWorldPosition(v).y - bone('Head').getWorldPosition(new THREE.Vector3()).y : 0.155;
    add(head, new THREE.CylinderGeometry(0.103, 0.093, 0.042, 18), kit.navy, 0, top + 0.002, 0.012);
    add(head, new THREE.CylinderGeometry(0.094, 0.094, 0.032, 18, 1, true), kit.band, 0, top - 0.035, 0.012);
    add(head, new THREE.BoxGeometry(0.15, 0.007, 0.065), kit.black, 0, top - 0.052, 0.108).rotation.x = 0.2;
  }
  if (chest) {
    add(chest, new THREE.BoxGeometry(0.33, 0.27, 0.235), kit.navy, 0, 0.04, 0.025);
    add(chest, new THREE.PlaneGeometry(0.25, 0.08), kit.sign, 0, 0.1, 0.1435);
    add(chest, new THREE.PlaneGeometry(0.3, 0.095), kit.sign, 0, 0.1, -0.0935).rotation.y = Math.PI;
  }
  if (hips) add(hips, new THREE.BoxGeometry(0.34, 0.05, 0.24), kit.black, 0, 0.1, 0);
}
