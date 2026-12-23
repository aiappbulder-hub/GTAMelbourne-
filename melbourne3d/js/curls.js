// A head of curly hair for a cast member (js/people.js): several hundred corkscrew ringlets, each growing out of the scalp and falling
// under its own weight, over a close-fitting cap; darker at the root and browner at the tip. One merged mesh hung on the head bone, so it
// goes wherever the head does and every copy of the person shares it.
import * as THREE from 'three/webgpu';

export function addCurls(root, { color = 0x17100c, tip = 0x38241a, head = 'Bip01_Head', center = [0, 0.112, 0.022], skull = [0.077, 0.108, 0.098], n = 1500 } = {}) {
  root.updateMatrixWorld(true);
  const bone = root.getObjectByName(head);
  if (!bone) return null;
  let s = 11;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // where hair grows: down to the forehead in front, past the ears at the sides, to the nape behind (d: a direction from the skull's middle)
  const line = (d) => { const f = d.z / (Math.hypot(d.x, d.z) || 1); return f > 0 ? 0.02 + 0.45 * f ** 1.3 : 0.02 + 0.5 * f; };
  const pos = [], nor = [], col = [], idx = [], cA = new THREE.Color(color), cB = new THREE.Color(tip), c = new THREE.Color();
  // the cap: a sphere's faces above the hairline
  const cap = new THREE.SphereGeometry(1, 36, 26), P = cap.attributes.position, q = new THREE.Vector3();
  const grows = (i) => { q.fromBufferAttribute(P, i).normalize(); return q.y > line(q) + 0.12; };
  for (let i = 0; i < P.count; i++) { q.fromBufferAttribute(P, i); pos.push(q.x * (skull[0] + 0.006), q.y * (skull[1] + 0.006), q.z * (skull[2] + 0.006)); nor.push(q.x, q.y, q.z); col.push(cA.r * 0.6, cA.g * 0.6, cA.b * 0.6); }
  for (let i = 0; i < cap.index.count; i += 3) { const t = [0, 1, 2].map((k) => cap.index.getX(i + k)); if (t.every(grows)) idx.push(...t); }
  // the ringlets: even over the head (a golden spiral), longer on top, finer and shorter at the edges
  const d = new THREE.Vector3(), g = new THREE.Vector3(), p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), o = new THREE.Vector3(), was = new THREE.Vector3(), t = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), m = new THREE.Vector3();
  const SEG = 18, SIDES = 3;
  for (let i = 0; i < n; i++) {
    const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), th = i * 2.39996;
    d.set(Math.cos(th) * r, y, Math.sin(th) * r);
    const in_ = y - line(d) + (rnd() - 0.5) * 0.06; // (how far inside the hairline: its edge is never a clean cut)
    if (in_ < 0) continue;
    const full = Math.min(1, in_ / 0.4), len = (0.02 + 0.016 * full + 0.01 * Math.max(0, y)) * (0.75 + rnd() * 0.5), R = (0.0042 + 0.0036 * full) * (0.8 + rnd() * 0.5), turns = 1.5 + rnd() * 0.9, thick = 0.0017 + 0.0014 * full, ph = rnd() * 6.28, way = rnd() < 0.5 ? 1 : -1, shade = 0.85 + rnd() * 0.3;
    g.set((rnd() - 0.5) * 1.5, (rnd() - 0.5) * 1.1, (rnd() - 0.5) * 1.5 + (d.z > 0.5 ? 0.3 : 0)).addScaledVector(d, 0.8).normalize(); // the way it sets out
    p.set(d.x * (skull[0] + 0.002), d.y * (skull[1] + 0.002), d.z * (skull[2] + 0.002));
    const base = pos.length / 3;
    was.copy(p);
    for (let k = 0; k <= SEG; k++) {
      const f = k / SEG;
      if (k) { g.y -= 0.17 * (0.5 + f); g.normalize(); p.addScaledVector(g, len / SEG); }
      // (never back into the head)
      const e = Math.hypot(p.x / (skull[0] + 0.007), p.y / (skull[1] + 0.007), p.z / (skull[2] + 0.007));
      if (k > 2 && e < 1) p.multiplyScalar(1 / e);
      a.set(g.z, 0, -g.x); if (a.lengthSq() < 1e-4) a.set(1, 0, 0); a.normalize(); b.crossVectors(g, a);
      const an = ph + way * f * turns * 6.283, rr = R * Math.min(1, f * 4);
      o.copy(p).addScaledVector(a, Math.cos(an) * rr).addScaledVector(b, Math.sin(an) * rr);
      t.copy(o).sub(was); if (t.lengthSq() < 1e-10) t.copy(g); t.normalize(); was.copy(o);
      u.crossVectors(t, d); if (u.lengthSq() < 1e-4) u.copy(a); u.normalize(); w.crossVectors(u, t);
      const th2 = thick * (1 - 0.65 * f * f);
      m.set(d.x, d.y, d.z);
      c.copy(cA).lerp(cB, f * f * 0.75).multiplyScalar(shade * (0.7 + 0.3 * f));
      for (let q2 = 0; q2 < SIDES; q2++) {
        const v = q2 / SIDES * 6.283, cx = Math.cos(v), sx = Math.sin(v);
        const nx = u.x * cx + w.x * sx, ny = u.y * cx + w.y * sx, nz = u.z * cx + w.z * sx;
        pos.push(o.x + nx * th2 * 1.5, o.y + ny * th2 * 1.5, o.z + nz * th2 * 1.5);
        nor.push(nx * 0.25 + m.x * 0.75, ny * 0.25 + m.y * 0.75, nz * 0.25 + m.z * 0.75); // (lit mostly as the head it sits on: strands lit each on its own are thinner than a pixel from the dash, and sparkle)
        col.push(c.r, c.g, c.b);
        if (k) { const A = base + (k - 1) * SIDES + q2, B = base + (k - 1) * SIDES + (q2 + 1) % SIDES; idx.push(A, A + SIDES, B, B, A + SIDES, B + SIDES); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.normalizeNormals();
  const at = bone.getWorldPosition(new THREE.Vector3());
  geo.applyMatrix4(new THREE.Matrix4().makeTranslation(at.x + center[0], at.y + center[1], at.z + center[2]));
  geo.applyMatrix4(new THREE.Matrix4().copy(bone.matrixWorld).invert());
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.FrontSide }));
  mesh.name = 'Curls';
  mesh.castShadow = true;
  bone.add(mesh);
  return mesh;
}
