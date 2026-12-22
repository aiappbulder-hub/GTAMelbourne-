// A head of curly hair for a cast member (js/people.js): a few hundred small rings of hair over a close-fitting cap, one merged mesh
// hung on the head bone, so it goes wherever the head does and every copy of the person shares it.
import * as THREE from 'three/webgpu';

export function addCurls(root, { color = 0x15100e, head = 'Bip01_Head', center = [0, 0.112, 0.022], skull = [0.079, 0.112, 0.1], n = 520 } = {}) {
  root.updateMatrixWorld(true);
  const bone = root.getObjectByName(head);
  if (!bone) return null;
  let s = 11;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // where hair grows: down to the forehead in front, past the ears at the sides, to the nape behind (d: a direction from the skull's middle)
  const line = (d) => { const f = d.z / (Math.hypot(d.x, d.z) || 1); return f > 0 ? -0.02 + 0.6 * f ** 1.5 : -0.02 + 0.5 * f; };
  const pos = [], nor = [], idx = [];
  const add = (g, m) => {
    const base = pos.length / 3, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < g.attributes.position.count; i++) {
      v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
  };
  // the cap: a sphere's faces above the hairline
  const cap = new THREE.SphereGeometry(1, 30, 22), P = cap.attributes.position, keep = [], q = new THREE.Vector3();
  const grows = (i) => { q.fromBufferAttribute(P, i).normalize(); return q.y > line(q) + 0.03; };
  for (let i = 0; i < cap.index.count; i += 3) { const t = [0, 1, 2].map((k) => cap.index.getX(i + k)); if (t.every(grows)) keep.push(...t); }
  cap.setIndex(keep);
  add(cap, new THREE.Matrix4().makeScale(skull[0] + 0.008, skull[1] + 0.008, skull[2] + 0.008));
  // the curls: even over the head (a golden spiral), each ring turned its own way, bigger and looser on top
  const o = new THREE.Object3D(), d = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    if (y < line(d)) continue;
    const top = Math.max(0, y), R = 0.0095 + rnd() * 0.005 + top * 0.004, out = 0.012 + rnd() * (0.012 + top * 0.022);
    for (let k = 0; k < 2; k++) {
      o.position.set(d.x * (skull[0] + out + k * 0.009), d.y * (skull[1] + out + k * 0.009), d.z * (skull[2] + out + k * 0.009));
      o.position.x += (rnd() - 0.5) * 0.012; o.position.y += (rnd() - 0.5) * 0.012; o.position.z += (rnd() - 0.5) * 0.012;
      o.rotation.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28);
      o.updateMatrix();
      add(new THREE.TorusGeometry(R, 0.003 + rnd() * 0.0013, 4, 12, 4.6 + rnd() * 1.6), o.matrix);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  const w = bone.getWorldPosition(new THREE.Vector3());
  g.applyMatrix4(new THREE.Matrix4().makeTranslation(w.x + center[0], w.y + center[1], w.z + center[2]));
  g.applyMatrix4(new THREE.Matrix4().copy(bone.matrixWorld).invert());
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.5, side: THREE.DoubleSide }));
  mesh.name = 'Curls';
  mesh.castShadow = true;
  bone.add(mesh);
  return mesh;
}
