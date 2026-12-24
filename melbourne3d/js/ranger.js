// The zoo keeper's uniform (js/people.js, a body id ending in '#ranger'): the body's own jacket and trousers re-dyed khaki, and
// a wide-brimmed bush hat on the head bone. No extra download: the textures are redrawn once on a canvas.
import * as THREE from 'three/webgpu';

const KHAKI = [0.50, 0.52, 0.32]; // (olive: a paler khaki read as bare skin)
/** The body texture with its clothes dyed: cloth is what is darker and browner than skin (skin and the white of the shirt stay) */
function dye(map) {
  const im = map.image, c = document.createElement('canvas');
  c.width = im.width; c.height = im.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255, l = r * 0.3 + g * 0.59 + b * 0.11;
    const leather = Math.min(1, Math.max(0, (r - g) / Math.max(0.02, r) * 4 - 0.75)) * Math.min(1, Math.max(0, (0.5 - l) * 7)) * Math.min(1, Math.max(0, (l - 0.05) * 14));
    if (leather <= 0) continue;
    const k = Math.min(1.25, 0.55 + l * 1.9);
    for (let j = 0; j < 3; j++) p[i + j] = 255 * ((1 - leather) * [r, g, b][j] + leather * KHAKI[j] * k);
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  Object.assign(t, { flipY: map.flipY, colorSpace: map.colorSpace, wrapS: map.wrapS, wrapT: map.wrapT, anisotropy: map.anisotropy, channel: map.channel });
  return t;
}
function hat() {
  const felt = new THREE.MeshStandardMaterial({ color: 0xb09a6c, roughness: 0.95, side: THREE.DoubleSide }), band = new THREE.MeshStandardMaterial({ color: 0x3f2c1c, roughness: 0.7 });
  const g = new THREE.Group();
  // the crown, pinched along the top, and the brim, turned up at the sides
  const crown = new THREE.LatheGeometry([[0.0, 0.112], [0.045, 0.116], [0.078, 0.108], [0.093, 0.085], [0.1, 0.04], [0.104, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const P = crown.attributes.position;
  for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y > 0.08) P.setY(i, y - 0.022 * Math.exp(-((P.getX(i) / 0.022) ** 2))); }
  const brim = new THREE.RingGeometry(0.1, 0.185, 40, 5).rotateX(-Math.PI / 2), B = brim.attributes.position;
  for (let i = 0; i < B.count; i++) { const x = B.getX(i), r = Math.hypot(x, B.getZ(i)), o = (r - 0.1) / 0.085; B.setY(i, o * o * (0.04 * (x / r) ** 2 - 0.012)); }
  crown.scale(0.92, 1, 1.12); brim.scale(0.95, 1, 1.1);
  crown.computeVertexNormals(); brim.computeVertexNormals();
  const ring = new THREE.CylinderGeometry(0.1035, 0.106, 0.02, 32, 1, true).scale(0.92, 1, 1.12).translate(0, 0.012, 0);
  for (const [geo, m] of [[crown, felt], [brim, felt], [ring, band]]) { const o = new THREE.Mesh(geo, m); o.castShadow = true; g.add(o); }
  g.name = 'RangerHat';
  return g;
}
export function dressRanger(root, { head = 'Bip01_Head', up = 0.118, fwd = 0.012, tilt = -0.1 } = {}) {
  root.traverse((o) => {
    if (o.isMesh) for (const m of [].concat(o.material)) if (m.map?.image && !/head|hair|opacity/i.test(m.name) && !m.userData.dyed) { m.map = dye(m.map); m.userData.dyed = true; m.needsUpdate = true; }
  });
  root.updateMatrixWorld(true);
  const bone = root.getObjectByName(head);
  if (!bone) return null;
  const w = bone.getWorldPosition(new THREE.Vector3()), g = hat();
  g.position.set(w.x, w.y + up, w.z + fwd); g.rotation.x = tilt;
  g.updateMatrixWorld(true);
  bone.attach(g);
  return g;
}
