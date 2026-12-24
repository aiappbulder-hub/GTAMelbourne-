// The people seen in mission cars (chase cars and tails): a head, shoulders and lap each, low-poly and shared, no skinning,
// so it costs next to nothing on a phone. Parked empty cars get none.
import * as THREE from 'three/webgpu';

let parts = null;
function shared() {
  if (parts) return parts;
  const mat = (color) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.8 });
  parts = {
    head: new THREE.SphereGeometry(0.115, 10, 8),
    torso: new THREE.CapsuleGeometry(0.15, 0.24, 2, 10).scale(1.3, 1, 0.8),
    skin: mat(0xc48c6c), hair: mat(0x241a12), top: [mat(0x6d7681), mat(0x8a3b34)]
  };
  parts.cap = new THREE.SphereGeometry(0.122, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
  return parts;
}

/** Puts `n` people (driver first: right-hand drive, so -x; then the front passenger) into a car body, and clears its glass a little */
export function addOccupants(body, n = 2) {
  const P = shared();
  body.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body);
  const headY = box.max.y - 0.25; // (under the roof lining)
  let glass = null;
  body.traverse((o) => {
    if (!o.isMesh || o.material?.name !== 'Glass') return;
    if (!glass) { glass = o.material.clone(); glass.opacity = 0.42; glass.depthWrite = false; }
    o.material = glass;
  });
  const group = new THREE.Group();
  group.name = 'Occupants';
  for (let i = 0; i < n; i++) {
    const who = new THREE.Group();
    const torso = new THREE.Mesh(P.torso, P.top[i % 2]);
    torso.position.y = -0.37;
    const head = new THREE.Mesh(P.head, P.skin);
    const hair = new THREE.Mesh(P.cap, P.hair);
    hair.position.set(0, 0.012, -0.012);
    hair.rotation.x = -0.25;
    who.add(torso, head, hair);
    who.position.set(i ? 0.38 : -0.38, headY, -0.25);
    group.add(who);
  }
  body.add(group);
  return group;
}
