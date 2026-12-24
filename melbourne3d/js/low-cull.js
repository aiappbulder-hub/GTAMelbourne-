// Low graphics: a few city-wide static meshes were single draws, so every triangle in them was sent each frame whether it
// was on screen or not. Cut them into cells (the frustum then culls them; nothing looks different), and put cafe furniture
// out of the draw list once it is too far to see. ?notidy turns it off.
import * as THREE from 'three/webgpu';

const SPLIT = /^(TramPoles|ParkHedges|ParkLawnPatches|RailOverpasses-|RailYards-|Bridges-)/, CELL = 700;
// m past which each is left out: cafe furniture, and paint, rails and wear lying flat on a road far off
const SEE = { CafeProps: 150, ParkHedges: 450, TramPoles: 650, RoadMarkingsChunk: 500, TramRails: 500, RoadWearChunk: 350 };

export function createLowCull({ scene }) {
  if (new URLSearchParams(location.search).has('notidy')) return { update() {} };
  const done = new WeakSet(), capped = new WeakSet(), v = new THREE.Vector3(), m4 = new THREE.Matrix4();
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

  // wrap a mesh so that it leaves the draw list beyond `see` metres
  function cap(mesh, see) {
    done.add(mesh);
    if (mesh.isInstancedMesh) mesh.computeBoundingSphere();
    else if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const sphere = mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry.boundingSphere, parent = mesh.parent;
    mesh.updateMatrixWorld(true);
    const lod = new THREE.LOD(), hold = new THREE.Group();
    lod.position.copy(sphere.center).applyMatrix4(mesh.matrix);
    hold.position.copy(lod.position).negate(); // (the mesh is placed in its parent's space: take the LOD's offset back out)
    lod.addLevel(hold, 0);
    lod.addLevel(new THREE.Object3D(), see + sphere.radius);
    parent.remove(mesh); hold.add(mesh); parent.add(lod);
    lod.updateMatrixWorld(true);
  }

  function tidy() {
    const found = [];
    scene.traverse((o) => { if (o.isMesh && !done.has(o) && SPLIT.test(o.name)) found.push(o); });
    for (const o of found) {
      done.add(o);
      if (!o.parent || Object.values(o.geometry.attributes).some((a) => a.isInstancedBufferAttribute)) continue;
      if (o.isInstancedMesh) splitInstances(o); else splitTriangles(o);
    }
    const far = [];
    scene.traverse((o) => {
      if (!o.isMesh || capped.has(o)) return;
      const see = SEE[o.name] ?? (o.parent?.name === 'CafeProps' ? SEE.CafeProps : 0);
      if (see) far.push([o, see]);
    });
    for (const [o, see] of far) { capped.add(o); cap(o, see); }
  }

  // An instanced mesh with nothing in it (wildlife that isn't out, say) still costs a draw's worth of set-up every frame:
  // out of the draw list until it has something again
  let pooled = [];
  const masks = new WeakMap();
  function pool() {
    pooled = [];
    scene.traverse((o) => { if (o.isInstancedMesh) pooled.push(o); });
  }
  let poolTimer = 0;

  // (some of these load after the city: look again every few seconds for the first couple of minutes)
  let timer = 0, left = 40;
  return {
    update(dt) {
      if (left > 0 && (timer -= dt) <= 0) { timer = 3; left--; tidy(); }
      if ((poolTimer -= dt) <= 0) { poolTimer = 3; pool(); }
      for (const o of pooled) { // (only undoes what it hid itself: js/potato.js uses the masks too)
        if (o.count === 0) { if (o.layers.mask) { masks.set(o, o.layers.mask); o.layers.mask = 0; } }
        else if (masks.has(o)) { o.layers.mask = masks.get(o); masks.delete(o); }
      }
    },
    tidy
  };
}
