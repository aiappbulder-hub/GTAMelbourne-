// Park ground cover (Melbourne), built from the plan js/park-plan.js made: soft dark "ambient occlusion" patches on the grass
// under every park tree, hedges, shrub clumps and colourful flower beds (instanced low blobs, one draw call per kind), and the
// gravel walks of the formal gardens' avenues.
import { POTATO } from './quality.js';
import * as THREE from 'three/webgpu';
import { float, vec3, vec4, uv, length, smoothstep, positionLocal } from 'three/tsl';
import { Q } from './quality.js';
import { terrainHeight } from './terrain.js';

const SHRUB_CAP = Q.treeDist < 0.5 ? 6000 : Q.treeDist < 0.8 ? 12000 : 24000;
// crown radius (m) at scale 1, per species: plane, locust, elm, gum, palm, oak
const CROWN = [5.2, 4.2, 6.5, 5.0, 2.6, 6.0];

export function createParkGreenery({ trees, greenery }) {
  const group = new THREE.Group();
  group.name = 'ParkGreenery';
  const stats = { aoPatches: 0, hedges: 0, shrubs: 0, flowers: 0, pathPieces: 0 };
  if (POTATO) return { group, stats }; // (never drawn there, js/potato.js: not built either)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const Y = new THREE.Vector3(0, 1, 0);

  // (the instanced meshes are built flat: street-details.js lifts every instanced mesh onto the terrain afterwards)
  // 1. AO patches under the park trees
  const parkTrees = trees.filter((t) => t.fixed);
  if (parkTrees.length) {
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const d = length(uv().sub(0.5)).mul(2.0);
    mat.colorNode = vec4(0.01, 0.045, 0.012, float(1.0).sub(smoothstep(0.15, 1.0, d)).mul(0.42));
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(geo, mat, parkTrees.length);
    mesh.name = 'ParkTreeShade';
    parkTrees.forEach((t, i) => {
      const r = (CROWN[t.species] || 5) * t.scale * 1.05;
      pos.set(t.x, (t.y || 0) + 0.06, t.z);
      mesh.setMatrixAt(i, m4.compose(pos, q.identity(), sc.set(r * 2, 1, r * 2)));
    });
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    stats.aoPatches = parkTrees.length;
  }

  // 2. hedges, shrubs, flowers
  const shrubs = (greenery && greenery.shrubs) || [];
  const stride = Math.max(1, Math.ceil(shrubs.length / SHRUB_CAP));
  const kinds = { hedge: [], shrub: [], flower: [] };
  shrubs.forEach((s, i) => { if (i % stride === 0 || s.kind === 'flower') kinds[s.kind].push(s); });
  const mk = (list, geo, name, make) => {
    if (!list.length) return;
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.name = name;
    list.forEach((s, i) => {
      make(s, i);
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, col);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };
  const blob = new THREE.IcosahedronGeometry(0.5, 1).translate(0, 0.28, 0);
  const hash = (s) => { const v = Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453; return v - Math.floor(v); };
  mk(kinds.hedge, blob, 'ParkHedges', (s) => {
    const r = hash(s);
    m4.compose(pos.set(s.x, s.y, s.z), q.setFromAxisAngle(Y, r * 6.28), sc.set(1.5 * s.s, 1.35 * s.s, 1.5 * s.s));
    col.setHex(0x2f5a26).lerp(col.clone().setHex(0x3f7a30), r);
  });
  mk(kinds.shrub, blob, 'ParkShrubs', (s) => {
    const r = hash(s);
    m4.compose(pos.set(s.x, s.y, s.z), q.setFromAxisAngle(Y, r * 6.28), sc.set(1.6 * s.s, 1.1 * s.s, 1.6 * s.s));
    col.setHex(r < 0.3 ? 0x4a6a2c : r < 0.7 ? 0x2d5a2f : 0x557a34);
  });
  mk(kinds.flower, new THREE.IcosahedronGeometry(0.2, 1).translate(0, 0.25, 0), 'ParkFlowers', (s) => {
    m4.compose(pos.set(s.x, s.y, s.z), q.identity(), sc.set(s.s * 1.3, s.s, s.s * 1.3));
    col.setHex(s.col);
  });
  stats.hedges = kinds.hedge.length; stats.shrubs = kinds.shrub.length; stats.flowers = kinds.flower.length;

  // 3. gravel walks along the avenues
  const paths = (greenery && greenery.paths) || [];
  const P = [], I = [];
  for (const path of paths) {
    const pts = path.pts;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / len * path.w / 2, nz = (bx - ax) / len * path.w / 2, base = P.length / 3, y = path.y + 0.07;
      for (const [x, z] of [[ax - nx, az - nz], [ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz]]) P.push(x, y + terrainHeight(x, z), z);
      I.push(base, base + 2, base + 1, base, base + 3, base + 2);
      stats.pathPieces++;
    }
  }
  if (P.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xb9ab8c, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'ParkGravelWalks';
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  group.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return { group, stats };
}
