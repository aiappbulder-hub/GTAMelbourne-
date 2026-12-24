// Low graphics: a few city-wide static meshes were single draws, so every triangle in them was sent each frame whether it
// was on screen or not. Cut them into cells (the frustum then culls them; nothing looks different), and put cafe furniture
// out of the draw list once it is too far to see. ?notidy turns it off.
import * as THREE from 'three/webgpu';

const SPLIT = /^(TramPoles|ParkHedges|ParkLawnPatches|RailOverpasses-)/, CELL = 400, CAFE_SEE = 220;

export function createLowCull({ scene }) {
  if (new URLSearchParams(location.search).has('notidy')) return { update() {} };
  const done = new WeakSet(), v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  const child = (src, mesh) => {
    for (const k of ['name', 'castShadow', 'receiveShadow', 'renderOrder', 'visible']) mesh[k] = src[k];
    mesh.position.copy(src.position); mesh.quaternion.copy(src.quaternion); mesh.scale.copy(src.scale);
    mesh.userData = { ...src.userData };
    done.add(mesh); src.parent.add(mesh); mesh.updateMatrixWorld(true);
  };

  function splitInstances(o) {
    const cells = new Map();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      const k = key(m4.elements[12], m4.elements[14]);
      (cells.get(k) || cells.set(k, []).get(k)).push(i);
    }
    if (cells.size < 2) return;
    for (const list of cells.values()) {
      const part = new THREE.InstancedMesh(o.geometry, o.material, list.length);
      list.forEach((i, j) => {
        o.getMatrixAt(i, m4); part.setMatrixAt(j, m4);
        if (o.instanceColor) { const c = new THREE.Color(); o.getColorAt(i, c); part.setColorAt(j, c); }
      });
      part.computeBoundingSphere();
      child(o, part);
    }
    o.parent.remove(o);
  }

  // the parts share the original vertex buffers, each with its own index and bounds
  function splitTriangles(o) {
    const g = o.geometry, pos = g.attributes.position, idx = g.index, total = idx ? idx.count : pos.count;
    if (g.groups.length > 1 || Array.isArray(o.material) || g.drawRange.count < total) return;
    const cells = new Map();
    for (let t = 0; t + 2 < total; t += 3) {
      const a = idx ? idx.getX(t) : t, b = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2;
      const k = key(pos.getX(a), pos.getZ(a));
      (cells.get(k) || cells.set(k, []).get(k)).push(a, b, c);
    }
    if (cells.size < 2) return;
    for (const list of cells.values()) {
      const part = new THREE.BufferGeometry();
      for (const name in g.attributes) part.setAttribute(name, g.attributes[name]);
      part.setIndex(list);
      const box = new THREE.Box3();
      for (const i of list) box.expandByPoint(v.fromBufferAttribute(pos, i));
      part.boundingBox = box;
      part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      child(o, new THREE.Mesh(part, o.material));
    }
    o.parent.remove(o);
  }

  // each group of cafe furniture gets a distance at which it stops being drawn
  function capCafe(group) {
    for (const im of [...group.children]) {
      if (!im.isInstancedMesh || done.has(im)) continue;
      done.add(im);
      im.computeBoundingSphere();
      const lod = new THREE.LOD();
      lod.position.copy(im.boundingSphere.center);
      lod.updateMatrixWorld(true);
      // (the instances are placed in world space, so the LOD's own offset is taken back out)
      const hold = new THREE.Group();
      hold.position.copy(im.boundingSphere.center).negate();
      group.remove(im); hold.add(im);
      lod.addLevel(hold, 0);
      lod.addLevel(new THREE.Object3D(), CAFE_SEE + im.boundingSphere.radius);
      group.add(lod);
    }
  }

  function tidy() {
    const found = [], cafes = [];
    scene.traverse((o) => {
      if (o.name === 'CafeProps') cafes.push(o);
      else if (o.isMesh && !done.has(o) && SPLIT.test(o.name)) found.push(o);
    });
    for (const o of found) {
      done.add(o);
      if (!o.parent || Object.values(o.geometry.attributes).some((a) => a.isInstancedBufferAttribute)) continue;
      if (o.isInstancedMesh) splitInstances(o); else splitTriangles(o);
    }
    for (const g of cafes) capCafe(g);
  }

  // (some of these load after the city: look again every few seconds for the first couple of minutes)
  let timer = 1, left = 30;
  return {
    update(dt) { if (left > 0 && (timer -= dt) <= 0) { timer = 4; left--; tidy(); } },
    tidy
  };
}
