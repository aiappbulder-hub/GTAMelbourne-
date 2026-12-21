// Flinders Street rail yard: the bare ground behind the station and out toward Jolimont, painted as one flat decal.
// The OSM rail-yard polygon west of the station and the ground behind it are draped on the terrain; a procedural TSL
// material draws the ballast from a per-vertex (along, across) metre coordinate, so one mesh = one draw call, no textures.
// The rails are the trains' own (js/trains.js).
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, uv, mix, smoothstep, fract, max, fwidth, floor, sin, dot, vec2 } from 'three/tsl';
import { GEO } from './melbourne-geodata.js';
import { drapeGeometry } from './terrain.js';

// [a point inside the OSM yard wanted, track direction (radians from +x toward +z)]: found by place, not by its number in
// GEO.railYards, which shifts whenever the map data is rebuilt (the old numbers had come to paint two yards out west)
const YARDS = [[[-400, 300], 0.06]];
// and the ground between the station's back wall and the river path, which OSM leaves out of its yard
const BEHIND = [[-332, 268], [-229, 263.6], [-72, 261.8], [-72, 362], [-140, 355], [-200, 347], [-260, 340], [-332, 330]];

const inRing = (r, x, z) => {
  let k = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
  return k;
};

export function buildRailYard() {
  const pos = [], nor = [], uvs = [], idx = [];
  const all = (GEO.railYards || []).map((y) => { const r = []; for (let i = 0; i < y.ring.length; i += 2) r.push([y.ring[i], y.ring[i + 1]]); return r; });
  const rings = YARDS.map(([[x, z], ang]) => [all.find((r) => inRing(r, x, z)), ang]).filter(([r]) => r);
  rings.push([BEHIND, 0.06]);
  for (const [ring, ang] of rings) {
    const ca = Math.cos(ang), sa = Math.sin(ang), base = pos.length / 3;
    for (const [x, z] of ring) {
      pos.push(x, 0, z); nor.push(0, 1, 0);
      uvs.push(x * ca + z * sa, -x * sa + z * ca);
    }
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const [a, b, c] of tris) {
      const ax = ring[a][0], az = ring[a][1];
      const cross = (ring[b][0] - ax) * (ring[c][1] - az) - (ring[b][1] - az) * (ring[c][0] - ax);
      if (cross > 0) idx.push(base + a, base + c, base + b); else idx.push(base + a, base + b, base + c);
    }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  drapeGeometry(g, { maxEdge: 6, lift: 0.025 }); // (under the trains' own ballast and rails, js/trains.js, at 0.05 and 0.12)

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.colorNode = Fn(() => {
    const p = uv();
    const along = p.x, across = p.y;
    const far = smoothstep(0.15, 0.6, max(fwidth(along), fwidth(across))); // the stones average out with distance, so they never shimmer
    const n = (k) => fract(sin(dot(floor(vec2(along, across).mul(k)), vec2(12.9898, 78.233))).mul(43758.5453));
    const stones = mix(n(7.0).mul(0.6).add(n(2.5).mul(0.4)), float(0.5), far);
    const oil = sin(across.mul(0.72)).mul(sin(along.mul(0.05).add(across.mul(0.2)))).mul(0.5).add(0.5); // darker, oily stretches
    return mix(vec3(0.33, 0.31, 0.28), vec3(0.23, 0.20, 0.17), oil).mul(stones.mul(0.5).add(0.75));
  })();
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'FlindersRailYard';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}
