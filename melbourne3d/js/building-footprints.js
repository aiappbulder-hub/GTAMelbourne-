import { NumList, indexArray } from './num-list.js';
import * as THREE from 'three/webgpu';
import { WALL_KINDS } from './tsl-materials.js';
import { polygonContains } from './building-collision.js';
import { terrainHeight } from './terrain.js';

function partyWallHeight(record, a, b, neighbours) {
  const dx = b.x - a.x, dz = b.y - a.y, length = Math.hypot(dx, dz);
  let height = 0;
  // Sample along the wall so a single touching corner does not blank the entire facade.
  for (const t of [0.15, 0.5, 0.85]) {
    const x = a.x + dx * t - dz / length, z = a.y + dz * t + dx / length;
    let roof = 0;
    for (const n of neighbours) {
      if (n.polygons === record.polygons || n.height <= 0 ||
        x < n.x0 || x > n.x1 || z < n.z0 || z > n.z1) continue;
      if (n.polygons.some(p => polygonContains(p, x, z))) roof = Math.max(roof, n.height);
    }
    if (!roof) return 0;
    height = Math.max(height, roof);
  }
  return height;
}

// Outside corners are rounded: each is cut 60 cm back along both walls and the cut's normals turn from one wall's to the other's, so
// a corner catches the light as a curve and the outline has no knife edge. Left square: slight bends (already-curved fronts), walls too
// short to cut, and corners against a joined neighbour (a cut there would open a notch between the two).
const CORNER = 0.6, ROUND_FROM = 9; // (metres; lower buildings, houses mostly, stay square: rounding them all made half as many triangles again)
function roundCorners(ring, joined) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], q = ring[i], t = ring[(i + 1) % n];
    const ux = q.x - p.x, uz = q.y - p.y, vx = t.x - q.x, vz = t.y - q.y, lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    const turn = (uz * vx - ux * vz) / (lu * lv || 1); // (1: a square outside corner; negative: an inside one)
    if (turn < 0.5 || lu < 3 || lv < 3 || joined(p, q) || joined(q, t)) { out.push(q); continue; }
    const a = new THREE.Vector2(q.x - ux / lu * CORNER, q.y - uz / lu * CORNER);
    a.arc = [-uz / lu, ux / lu, -vz / lv, vx / lv]; // (the wall from here to the next point is the curve: its first and last normals)
    out.push(a, new THREE.Vector2(q.x + vx / lv * CORNER, q.y + vz / lv * CORNER));
  }
  return out;
}

// box (width, height, exposed height, seed + tone) in sixty-fourths, 8 bytes a corner instead of 16: good to 1023 m
const boxVertex = (list, ...values) => list.push(...values.map((v) => Math.min(65535, Math.round(v * 64))));
// facadeWall in four bytes a corner (12 bytes as floats): along the wall (0 or 1), whether this corner is the building's
// full height below the top (the shader multiplies by box.y), and the wall kind (read back as value * 255)
// The unused fourth byte carries occlusion. No extra geometry or texture.
const wallVertex = (list, along, full, kind, shade = 0) => list.push(along * 255, full ? 255 : 0, kind, shade);

// Trace a few short horizontal probes from the wall when building the mesh.
// Reject neighbours by bounds before consulting the actual footprint and holes.
function streetShade(record, a, b, width, nearby) {
  const nx = (a.y - b.y) / width, nz = (b.x - a.x) / width;
  const x = (a.x + b.x) / 2, z = (a.y + b.y) / 2;
  let lane = 0, cover = 0;
  for (const d of [3, 7, 11]) {
    const px = x + d * nx, pz = z + d * nz;
    for (const n of nearby) {
      if (n.polygons === record.polygons || n.height < 3 || px < n.x0 || px > n.x1 || pz < n.z0 || pz > n.z1) continue;
      if (n.polygons.some(p => polygonContains(p, px, pz))) {
        lane = Math.max(lane, (14 - d) * 0.024 * Math.min(1, n.height / d));
      }
    }
  }
  for (const aw of record.awnings || []) {
    const dx = aw.x - x, dz = aw.z - z;
    if (Math.abs(dx * nx + dz * nz - 1) < 0.25 && Math.abs(dx * nz - dz * nx) < width / 2)
      cover += aw.d / width;
  }
  return Math.round(255 * (0.16 + lane + 0.22 * Math.min(1, cover)));
}

// One merged facade/roof mesh per 1 km cell. Explicit wall coordinates keep window bays metre-sized on any angle.
function createBuildingFootprints(material, records, getNeighbours, masonry = true) {
  const cells = new Map();
  records.forEach((record, index) => {
    if (!(record.height > 0)) return;
    const key = Math.floor(record.cx / 1000) + ',' + Math.floor(record.cz / 1000);
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { positions: new NumList(), normals: new NumList(), indices: new NumList(Uint32Array), boxes: new NumList(Uint16Array), walls: new NumList(Uint8Array) }));
    const base = record.baseY || 0; // lifted rigidly on a hill, with a skirt down to the ground on the low side
    const height = record.height, top = height + 0.22 + base, y0 = 0.22 + base;
    const seed = Math.floor(record.seed ?? index * 29) % 1000 + 0.1 + 0.8 * (record.tone ?? 0.5);
    const nearby = getNeighbours ? getNeighbours(record) : [];
    const neighbours = masonry && height <= 60 ? nearby : [];

    for (const polygon of record.polygons) {
      const rings = [polygon.outer, ...(polygon.holes || [])].map((ring, i) => {
        const points = ring.map(p => new THREE.Vector2(p.x, p.z));
        if (points.length > 1 && points[0].equals(points[points.length - 1])) points.pop();
        // Clockwise outer walls face away from the building; courtyard walls face into their holes.
        if (THREE.ShapeUtils.isClockWise(points) !== (i === 0)) points.reverse();
        return i || points.length < 3 || height < ROUND_FROM ? points : roundCorners(points, (a, b) => neighbours.length && partyWallHeight(record, a, b, neighbours));
      });
      if (rings[0].length < 3) continue;
      rings.forEach((ring, i) => {
        for (let j = 0; j < ring.length; j++) {
          const a = ring[j], b = ring[(j + 1) % ring.length];
          const dx = b.x - a.x, dz = b.y - a.y, width = Math.hypot(dx, dz);
          if (width === 0) continue;
          const offset = cell.positions.length / 3;
          const adjacentHeight = !i && neighbours.length ? partyWallHeight(record, a, b, neighbours) : 0;
          const kind = i ? WALL_KINDS.rear : a.arc || adjacentHeight ? WALL_KINDS.lotLine
            : record.storefronts ? WALL_KINDS.shop : WALL_KINDS.front;
          const shade = streetShade(record, a, b, width, nearby);
          const exposedHeight = adjacentHeight ? Math.max(0, top - adjacentHeight) : height;
          // Match the positive-world-axis tangent used by the shared interior-map view ray.
          const reverse = (Math.abs(dz) >= Math.abs(dx) ? dz : dx) < 0;
          cell.positions.push(a.x, y0, a.y, b.x, y0, b.y, a.x, top, a.y, b.x, top, b.y);
          for (let k = 0; k < 4; k++) {
            if (a.arc) cell.normals.push(a.arc[k % 2 * 2], 0, a.arc[k % 2 * 2 + 1]); else cell.normals.push(-dz / width, 0, dx / width);
            // Footprint walls use the box's unused depth for the exposed height above adjoining roofs.
            boxVertex(cell.boxes, width, height, exposedHeight, seed);
            wallVertex(cell.walls, reverse ? 1 - k % 2 : k % 2, k < 2, kind, shade);
          }
          cell.indices.push(offset, offset + 1, offset + 2, offset + 2, offset + 1, offset + 3);
          // the skirt: a blank wall from the base down to the footpath on the ground (0.17 m under its top)
          const ga = terrainHeight(a.x, a.y) + 0.05, gb = terrainHeight(b.x, b.y) + 0.05;
          if (base > 0.02 && (y0 - ga > 0.02 || y0 - gb > 0.02)) {
            const so = cell.positions.length / 3;
            cell.positions.push(a.x, Math.min(ga, y0), a.y, b.x, Math.min(gb, y0), b.y, a.x, y0, a.y, b.x, y0, b.y);
            for (let k = 0; k < 4; k++) {
              cell.normals.push(-dz / width, 0, dx / width);
              boxVertex(cell.boxes, width, height, 0, seed);
              wallVertex(cell.walls, reverse ? 1 - k % 2 : k % 2, true, WALL_KINDS.lotLine, shade);
            }
            cell.indices.push(so, so + 1, so + 2, so + 2, so + 1, so + 3);
          }
        }
      });
      const triangles = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
      const points = rings.flat(), offset = cell.positions.length / 3;
      for (const p of points) {
        cell.positions.push(p.x, top, p.y);
        cell.normals.push(0, 1, 0);
        boxVertex(cell.boxes, 1, height, height, seed);
        wallVertex(cell.walls, 0, false, WALL_KINDS.front);
      }
      for (const [a, b, c] of triangles) cell.indices.push(offset + a, offset + c, offset + b);
    }
  });

  const group = new THREE.Group();
  group.name = 'SurveyedBuildings';
  let first;
  for (const cell of cells.values()) {
    if (cell.indices.length === 0) continue;
    const geometry = new THREE.BufferGeometry(), vertices = cell.positions.length / 3;
    geometry.setAttribute('position', new THREE.BufferAttribute(cell.positions.take(), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(cell.normals.take(), 3));
    geometry.setAttribute('box', new THREE.BufferAttribute(cell.boxes.take(), 4, true));
    geometry.setAttribute('facadeWall', new THREE.BufferAttribute(cell.walls.take(), 4, true));
    geometry.setIndex(new THREE.BufferAttribute(indexArray(cell.indices, vertices), 1));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'SurveyedBuildingChunk';
    mesh.castShadow = mesh.receiveShadow = true;
    // Most cells are too small for scene-culling.js to pick them as big casters on its own: opt in to its stand-ins.
    mesh.userData.shadowStandIn = true;
    mesh.userData.viewCap = true; // (scene-culling.js hides it beyond the tier's view distance, like the big cells it splits)
    if (first) mesh.userData.sharesPipelineWith = first;
    else first = mesh;
    group.add(mesh);
  }
  return group;
}

export { createBuildingFootprints };
