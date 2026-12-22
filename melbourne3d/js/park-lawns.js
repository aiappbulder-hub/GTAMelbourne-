// Lawns, paths and trees on the OSM parks that the kerb-island pass draws as bare paving: a block is only built as a park
// when more than 60% of it is one (js/city-grid.js), so Birrarung Marr (55%), Yarra Park's edge, Batman Park and two dozen
// others were flat concrete. Here each park outline is cut to those paved blocks (triangle by triangle, so nothing ever
// reaches a road), grassed just above the slab, and planted; the trees join the city's own (parkTreeSites).
import * as THREE from 'three/webgpu';
import { BLOCKS, blockAt } from './city-config.js';
import { GEO } from './melbourne-geodata.js';
import { REAL_BUILDINGS } from './city-buildings.js';
import { createParkLawnMaterial } from './tsl-materials.js';
import { drapeGeometry } from './terrain.js';
import { PLACES } from './story/places.js';

const LAWN_Y = 0.235, PATH_Y = 0.25;
const pairs = (flat) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] }); return out; };
const triangles = (pts) => THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p.x, p.z)), []).map((t) => t.map((i) => pts[i]));
const bounds = (pts) => pts.reduce((b, p) => [Math.min(b[0], p.x), Math.min(b[1], p.z), Math.max(b[2], p.x), Math.max(b[3], p.z)], [Infinity, Infinity, -Infinity, -Infinity]);
const meet = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const inside = (pts, x, z) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].z > z) !== (pts[j].z > z) && x < ((pts[j].x - pts[i].x) * (z - pts[i].z)) / (pts[j].z - pts[i].z) + pts[i].x) c = !c;
  return c;
};
// the part of polygon `subject` inside triangle `tri` (Sutherland-Hodgman)
function clip(subject, tri) {
  const s = Math.sign((tri[1].x - tri[0].x) * (tri[2].z - tri[0].z) - (tri[1].z - tri[0].z) * (tri[2].x - tri[0].x)) || 1;
  let out = subject;
  for (let e = 0; e < 3 && out.length; e++) {
    const a = tri[e], b = tri[(e + 1) % 3], nx = -(b.z - a.z) * s, nz = (b.x - a.x) * s;
    const side = (p) => (p.x - a.x) * nx + (p.z - a.z) * nz;
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i], q = out[(i + 1) % out.length], dp = side(p), dq = side(q);
      if (dp >= 0) next.push(p);
      if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); next.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }); }
    }
    out = next;
  }
  return out;
}

export function createParkLawns({ scene, treeSites = [], quality = 1 }) {
  const paved = BLOCKS.filter((b) => b.park <= 0.6 && !b.median && b.area > 250 && b.poly);
  const group = new THREE.Group();
  group.name = 'ParkLawns';
  const places = Object.values(PLACES);
  const solids = [];
  for (const b of REAL_BUILDINGS) for (const p of b.polygons) solids.push({ box: [b.minX - 2, b.minZ - 2, b.maxX + 2, b.maxZ + 2], ring: p.outer });
  const rnd = (x, z, k) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
  const stats = { parks: 0, trees: 0, tris: 0 };
  const lawn = [], path = [];
  const fan = (list, poly, y) => {
    for (let i = 1; i + 1 < poly.length; i++) {
      const a = poly[0], b = poly[i], c = poly[i + 1];
      const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z); // (the normal's y)
      if (Math.abs(up) < 0.02) continue;
      const [p, q] = up > 0 ? [b, c] : [c, b];
      list.push(a.x, y, a.z, p.x, y, p.z, q.x, y, q.z);
    }
  };
  for (const park of GEO.parks) {
    for (const flat of park.rings || []) {
      const ring = pairs(flat);
      const box = bounds(ring);
      const under = paved.filter((b) => meet(box, [b.minX, b.minZ, b.maxX, b.maxZ]));
      if (!under.length) continue;
      const parkTris = triangles(ring);
      const blockTris = under.flatMap((b) => triangles(b.poly)).map((t) => ({ t, box: bounds(t) }));
      let area = 0;
      for (const pt of parkTris) {
        const pb = bounds(pt);
        for (const bt of blockTris) {
          if (!meet(pb, bt.box)) continue;
          const c = clip(pt, bt.t);
          if (c.length >= 3) { fan(lawn, c, LAWN_Y); area++; }
        }
      }
      if (!area) continue;
      stats.parks++;
      // a winding gravel walk down the park's longer axis
      const w = box[2] - box[0], d = box[3] - box[1];
      if (Math.max(w, d) > 70 && Math.min(w, d) > 22) {
        const alongX = w > d, len = alongX ? w : d, n = Math.ceil(len / 5);
        const at = (i) => {
          const t = i / n, o = Math.sin(t * Math.PI * 2.3 + box[0]) * Math.min(w, d) * 0.18;
          return alongX ? { x: box[0] + w * t, z: (box[1] + box[3]) / 2 + o } : { x: (box[0] + box[2]) / 2 + o, z: box[1] + d * t };
        };
        for (let i = 0; i < n; i++) {
          const a = at(i), b = at(i + 1), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, ox = (-(b.z - a.z) / l) * 1.4, oz = ((b.x - a.x) / l) * 1.4;
          const quad = [{ x: a.x + ox, z: a.z + oz }, { x: b.x + ox, z: b.z + oz }, { x: b.x - ox, z: b.z - oz }, { x: a.x - ox, z: a.z - oz }];
          const qb = bounds(quad);
          for (const pt of parkTris) {
            if (!meet(qb, bounds(pt))) continue;
            const inPark = clip(quad, pt);
            if (inPark.length < 3) continue;
            for (const bt of blockTris) if (meet(qb, bt.box)) { const c = clip(inPark, bt.t); if (c.length >= 3) fan(path, c, PATH_Y); }
          }
        }
      }
      // gums, elms and planes in loose groups, clear of the walk's middle, the kerbs, buildings and mission places
      const step = 14 / Math.sqrt(quality);
      for (let gx = box[0]; gx < box[2]; gx += step) for (let gz = box[1]; gz < box[3]; gz += step) {
        const x = gx + (rnd(gx, gz, 1) - 0.5) * step * 0.8, z = gz + (rnd(gx, gz, 2) - 0.5) * step * 0.8;
        if (rnd(Math.floor(x / 34), Math.floor(z / 34), 3) < 0.3 || !inside(ring, x, z)) continue; // (glades)
        const clear = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].every(([ox, oz]) => { const k = blockAt(x + ox, z + oz); return k && k.park <= 0.6 && !k.median; });
        if (!clear || places.some((p) => Math.hypot(p.x - x, p.z - z) < 9)) continue;
        if (solids.some((s) => x > s.box[0] && x < s.box[2] && z > s.box[1] && z < s.box[3] && [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([ox, oz]) => inside(s.ring, x + ox, z + oz)))) continue;
        const sp = rnd(x, z, 4);
        treeSites.push({ x, y: LAWN_Y, z, scale: 0.75 + rnd(x, z, 5) * 0.45, species: sp < 0.45 ? 3 : sp < 0.75 ? 2 : 0, tier: 1 });
        stats.trees++;
      }
    }
  }
  const add = (pos, mat, name) => {
    if (!pos.length) return;
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nor = new Float32Array(pos.length);
    for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    drapeGeometry(geo, { maxEdge: 12 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
    stats.tris += mesh.geometry.attributes.position.count / 3;
  };
  const lawnMat = createParkLawnMaterial(false);
  lawnMat.polygonOffset = true; lawnMat.polygonOffsetFactor = -1; lawnMat.polygonOffsetUnits = -2;
  add(lawn, lawnMat, 'ParkLawnPatches');
  const gravel = new THREE.MeshStandardNodeMaterial({ color: 0x9c8a6a, roughness: 0.95 });
  gravel.polygonOffset = true; gravel.polygonOffsetFactor = -2; gravel.polygonOffsetUnits = -4;
  add(path, gravel, 'ParkLawnPaths');
  scene.add(group);
  console.info(`[parkLawns] ${JSON.stringify(stats)}`);
  return { group, stats };
}
