import * as THREE from 'three/webgpu';
import { drapeGeometry, terrainBreaks } from './terrain.js';
import { CROSSWALK } from './road-network.js';
import { createRoadPaintMaterial } from './tsl-materials.js';
import { IS_MELBOURNE } from './city.js';
import { inFreewayCutting } from './freeway-footprint.js';
import { GEO } from './geodata.js';
import { AVENUES, STREETS } from './city-config.js';

// Road markings generated from the drivable road network (js/road-network.js), so the paint matches where traffic
// actually drives and stops: dashed lane lines, double yellow centre lines on two-way roads, stop bars at the stop
// lines, continental crosswalks across every intersection approach and green bike lanes along wide one-way avenues.

const WHITE = new THREE.Color(0xe6e2d6);
const YELLOW = new THREE.Color(0xe8ad22);
const GREEN = new THREE.Color(0x2a8a4e);
const BIKE_GREEN = new THREE.Color(0x2f7d4c);
const HEIGHT = 0.012; // above the asphalt
const PAINT_CELL_SIZE = 1200;
const PAINT_CULL_DISTANCE = 1650;
const PAINT_MAX_SEGMENT = 200;
const WIDEN_SPHERE_PAD = 16; // createRoadPaintMaterial widens thin distant strips up to 16x in screen space

// Spatial chunk builder shared by Manhattan street markings and perimeter highway markings (js/city-grid.js), so
// off-screen and distant (> 1.65 km) road paint is culled instead of transforming all 12.5 km of vertices every frame.
function createRoadPaintChunkBuilder(name, { cellSize = PAINT_CELL_SIZE, cullDistance = PAINT_CULL_DISTANCE, renderOrder = -1 } = {}) {
  const cells = new Map();

  function pushQuad(ax, ay, az, bx, by, bz, sx, sz, col, period, duty, u0, u1) {
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const key = (Math.floor(mx / cellSize) << 16) ^ (Math.floor(mz / cellSize) & 0xffff);
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { position: [], side: [], paint: [], colors: [], index: [] }));
    const i = cell.position.length / 3;
    for (const [x, y, z, s, u] of [[ax, ay, az, -1, u0], [ax, ay, az, 1, u0], [bx, by, bz, 1, u1], [bx, by, bz, -1, u1]]) {
      cell.position.push(x + sx * s, y, z + sz * s);
      cell.side.push(sx * s, sz * s);
      cell.paint.push(u, duty > 1.5 ? s : period, duty); // (wear, js below: u along, s across, duty its kind)
      cell.colors.push(col.r, col.g, col.b);
    }
    cell.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  function strip3D(ax, ay, az, bx, by, bz, w, col, period = 1, duty = 1, phase = 0, flow = 1) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const sx = ((az - bz) / len) * w * 0.5;
    const sz = ((bx - ax) / len) * w * 0.5;
    // (over a freeway's open cutting, js/freeway-footprint.js, the street's paint is left out in 2 m pieces: it would
    // float over the hole in the ground)
    let cuts = false;
    for (let t = 0; t <= len && !cuts; t += 4) cuts = inFreewayCutting(ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len, 2);
    // (otherwise cut where the line crosses the terrain grid, where the ground bends, js/terrain.js terrainBreaks: draped
    // in straight pieces between the bends, the paint stays on the road instead of sinking into a crest)
    const parts = cuts ? Math.ceil(len / 2) : Math.max(1, Math.ceil(len / PAINT_MAX_SEGMENT));
    const even = Array.from({ length: parts + 1 }, (_, k) => k / parts);
    const bends = cuts ? null : terrainBreaks(ax, az, bx, bz);
    const ts = bends && bends.length > parts ? bends : even;
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k];
      const t1 = ts[k + 1];
      if (cuts && inFreewayCutting(ax + (bx - ax) * (t0 + t1) / 2, az + (bz - az) * (t0 + t1) / 2)) continue;
      pushQuad(
        ax + (bx - ax) * t0,
        ay + (by - ay) * t0,
        az + (bz - az) * t0,
        ax + (bx - ax) * t1,
        ay + (by - ay) * t1,
        az + (bz - az) * t1,
        sx,
        sz,
        col,
        period,
        duty,
        phase + len * t0 * flow,
        phase + len * t1 * flow
      );
    }
  }

  function build() {
    const group = new THREE.Group();
    group.name = name;
    const material = createRoadPaintMaterial();
    let first = null;

    for (const cell of cells.values()) {
      if (!cell.index.length) continue;
      const vertCount = cell.position.length / 3;
      const normal = new Float32Array(cell.position.length);
      for (let i = 1; i < normal.length; i += 3) normal[i] = 1;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(cell.position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(cell.colors, 3));
      geometry.setAttribute('side', new THREE.Float32BufferAttribute(cell.side, 2));
      geometry.setAttribute('paint', new THREE.Float32BufferAttribute(cell.paint, 3));
      geometry.setIndex(
        vertCount <= 65535
          ? new THREE.Uint16BufferAttribute(cell.index, 1)
          : new THREE.Uint32BufferAttribute(cell.index, 1)
      );
      drapeGeometry(geometry, { maxEdge: 6, lift: 0.03 }); // follow the hills (js/terrain.js), within ~6 mm of the ground
      geometry.computeBoundingSphere();
      if (geometry.boundingSphere) geometry.boundingSphere.radius += WIDEN_SPHERE_PAD;

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${name}Chunk`;
      mesh.receiveShadow = true;
      mesh.renderOrder = renderOrder; // under the other see-through ground effects (contact shadows, headlight beams)
      mesh.userData.cullDistance = cullDistance;
      if (first) mesh.userData.sharesPipelineWith = first;
      else first = mesh;
      group.add(mesh);
    }
    return group;
  }

  return { strip3D, build };
}

// --- Wear (the same material, drawn just under the paint): tyre tracks, oil at the stop lines, utility pit lids. The
// asphalt itself already has its cracks, patches and round manholes (createRoadSurfaceMaterial). Nothing here reaches
// over a tram rail: the rails are solid and stand above this.
const TYRE = 2, OIL = 3, LID = 4;
const RUBBER = new THREE.Color(0x0d0d0f);
const GREASE = new THREE.Color(0x0b0806);
const IRON = new THREE.Color(0x4f4b45);
const WEAR_RANGE = 2600; // m round the city centre: further out the streets keep plain asphalt
const BIKE_STREETS = ['La Trobe', 'William', 'Exhibition'];

// Is (x, z) within d of a tram track? (tracks bucketed 32 m)
function createTrackTest() {
  const cells = new Map();
  for (const flat of GEO.tramTracks || []) {
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const s = flat.slice(i, i + 4);
      for (let cx = Math.floor((Math.min(s[0], s[2]) - 4) / 32); cx <= Math.floor((Math.max(s[0], s[2]) + 4) / 32); cx++) {
        for (let cz = Math.floor((Math.min(s[1], s[3]) - 4) / 32); cz <= Math.floor((Math.max(s[1], s[3]) + 4) / 32); cz++) {
          const k = cx * 65536 + cz;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(s);
        }
      }
    }
  }
  return (x, z, d) => (cells.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32)) || []).some(([ax, az, bx, bz]) => {
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < d * d;
  });
}

// The street of the Hoddle Grid an edge runs along, if it is one with green bike lanes
function bikeStreet(e) {
  const list = Math.abs(e.dx) < 0.02 ? AVENUES : Math.abs(e.dz) < 0.02 ? STREETS : null;
  const road = list?.find((r) => (list === AVENUES ? Math.abs(r.x - e.x0) : Math.abs(r.z - e.z0)) < 2);
  return !!road && BIKE_STREETS.some((n) => road.name.startsWith(n));
}

// A bicycle as it is painted: read by the rider coming up to it (x to their right, y ahead, drawn long)
const BICYCLE = (() => {
  const lines = [];
  for (const hub of [-0.33, 0.33]) {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2, b = ((k + 1) / 14) * Math.PI * 2;
      lines.push([hub + Math.cos(a) * 0.23, Math.sin(a) * 0.46, hub + Math.cos(b) * 0.23, Math.sin(b) * 0.46]);
    }
  }
  const path = (...p) => { for (let i = 0; i + 3 < p.length; i += 2) lines.push([p[i], p[i + 1], p[i + 2], p[i + 3]]); };
  path(-0.33, 0, -0.03, 0, -0.14, 0.6, -0.33, 0); // rear triangle
  path(-0.14, 0.6, 0.19, 0.6, -0.03, 0); // top and down tubes
  path(0.33, 0, 0.19, 0.6, 0.15, 0.85, 0.29, 0.85); // fork and handlebar
  path(-0.23, 0.72, -0.07, 0.72); // saddle
  return lines;
})();

function buildRoadWear(network, paint) {
  const wear = createRoadPaintChunkBuilder('RoadWear', { cellSize: 300, cullDistance: 300, renderOrder: -2 });
  const onTrack = createTrackTest();
  let seed = 7;
  const bikes = {};
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const at = (e, s, o) => [e.sx + e.dx * s + e.rx * o, e.sz + e.dz * s + e.rz * o];
  // a patch of length l and width w about (s, o): its `paint` runs -1 .. 1 both ways
  const patch = (e, s, o, l, w, col, kind) => {
    const [ax, az] = at(e, s - l / 2, o), [bx, bz] = at(e, s + l / 2, o);
    wear.strip3D(ax, HEIGHT, az, bx, HEIGHT, bz, w, col, 1, kind, -1, 2 / Math.hypot(bx - ax, bz - az));
  };
  for (const e of network.paintEdges || network.edges) {
    if (bikeStreet(e) && e.lanes.length) {
      const key = `${e.x0.toFixed(0)},${e.dz ? (e.dz > 0 ? "S" : "N") : "EW" + e.z0.toFixed(0)}`;
      bikes[key] = (bikes[key] || 0) + 1;
      // Green lane against the left kerb, a white line beside it and a bicycle every 36 m; left off where a tram runs
      const sign = Math.sign(e.lanes[0]) || -1;
      const outer = Math.max(...e.lanes.map((o) => o * sign));
      const c = Math.min(outer + 2.55, e.half - 0.8);
      if (c - outer > 1.7) {
        const run = (s0, s1, o, w, col) => paint.strip3D(...[at(e, s0, o * sign)].flatMap(([x, z]) => [x, HEIGHT, z]),
          ...[at(e, s1, o * sign)].flatMap(([x, z]) => [x, HEIGHT, z]), w, col);
        for (let s = 0.9; s < e.len - 1.9; s += 6) {
          const s1 = Math.min(s + 6, e.len - 0.9);
          if (onTrack(...at(e, (s + s1) / 2, c * sign), 1.4)) continue;
          run(s, s1, c, 1.4, BIKE_GREEN);
          run(s, s1, c - 0.78, 0.13, WHITE);
        }
        for (let s = 7; s < e.len - 5; s += 36) {
          if (onTrack(...at(e, s, c * sign), 1.6)) continue;
          // (x to the rider's right is e's right)
          for (const [x0, y0, x1, y1] of BICYCLE) {
            const [ax, az] = at(e, s + y0 * 1.5, c * sign + x0 * 1.05), [bx, bz] = at(e, s + y1 * 1.5, c * sign + x1 * 1.05);
            paint.strip3D(ax, HEIGHT, az, bx, HEIGHT, bz, 0.085, WHITE);
          }
        }
      }
    }
    if (Math.hypot(e.sx, e.sz) > WEAR_RANGE || e.len < 8) continue;
    for (const o of e.lanes) {
      for (const off of [-0.8, 0.8]) {
        const [ax, az] = at(e, 0.9, o + off), [bx, bz] = at(e, e.len - 0.9, o + off);
        wear.strip3D(ax, HEIGHT, az, bx, HEIGHT, bz, 0.7, RUBBER, 1, TYRE, random() * 100);
      }
      if (!e.to.shape && e.len > 16) {
        const l = 2.4 + random() * 3;
        patch(e, e.len - 1.6 - l / 2 - random() * 2.5, o + (random() - 0.5) * 0.4, l, 0.8 + random() * 0.7, GREASE, OIL);
      }
    }
    // pit lids here and there, any size and either way round, never on a track
    for (let s = 6 + random() * 40; s < e.len - 6; s += 22 + random() * 55) {
      const o = (random() * 2 - 1) * (e.half - 1.1);
      if (onTrack(...at(e, s, o), 1.3)) continue;
      const long = 0.6 + random() * 0.7, wide = 0.45 + random() * 0.35, turned = random() < 0.35;
      patch(e, s, o, turned ? wide : long, turned ? long : wide, IRON, LID);
    }
  }
  console.info(`[road wear] bike lanes on ${JSON.stringify(bikes)}`);
  return wear.build();
}

function buildRoadPaint(scene, network, sharedBuilder = null) {
  const builder = sharedBuilder || createRoadPaintChunkBuilder('RoadMarkings');
  const lines = [];
  const bends = new Map();

  // Flat strip w wide from a to b, with a dash pattern (period, duty cycle) running along it
  function strip(ax, az, bx, bz, w, col, period = 1, duty = 1, phase = 0, flow = 1) {
    builder.strip3D(ax, HEIGHT, az, bx, HEIGHT, bz, w, col, period, duty, phase, flow);
  }

  // Edges run between stop lines; s is measured from the start one and o to the right of the centre line
  const at = (e, s, o) => [e.sx + e.dx * s + e.rx * o, e.sz + e.dz * s + e.rz * o];
  const along = (e, o, w, col, period = 1, duty = 1) => {
    const start = (e.sx - e.x0) * e.dx + (e.sz - e.z0) * e.dz;
    const ends = [at(e, e.from.shape ? -start : 0.9, o), at(e, e.to.shape ? e.span - start : e.len - 0.9, o)];
    lines.push({ e, o, w, col, period, duty, ends, joins: [] });
  };
  const across = (e, s, o0, o1, w, col, period, duty) => strip(...at(e, s, o0), ...at(e, s, o1), w, col, period, duty);
  const clearCentre = (e, o) => {
    if (!network.isRoadClear) return false;
    const steps = Math.max(1, Math.ceil((e.len - 1.8) / 2.5));
    for (let i = 0; i <= steps; i++) {
      const s = 0.9 + (e.len - 1.8) * i / steps;
      for (const offset of [o - 0.12, o + 0.12]) if (!network.isRoadClear(...at(e, s, offset), 0.15)) return false;
    }
    return true;
  };

  // The one or two directed edges of each road between a pair of intersections
  const roads = new Map();
  for (const e of network.paintEdges || network.edges) {
    const key = Math.min(e.from.id, e.to.id) * 65536 + Math.max(e.from.id, e.to.id);
    if (roads.has(key)) roads.get(key).push(e);
    else roads.set(key, [e]);
  }

  for (const [e, back] of roads.values()) {
    const firstLine = lines.length;
    // Lanes of both directions, measured to the right of e, left to right
    const lanes = e.lanes.map((o) => ({ o, dir: 1 }));
    if (back) for (const o of back.lanes) lanes.push({ o: -o, dir: -1 });
    lanes.sort((p, q) => p.o - q.o);

    // Dashed white between lanes going the same way, double yellow between opposing ones
    // (nothing across a median or a lane closed off by an obstacle)
    for (let k = 0; k + 1 < lanes.length; k++) {
      const p = lanes[k];
      const q = lanes[k + 1];
      const mid = (p.o + q.o) / 2;
      if (q.o - p.o > 4.5 && (p.dir === q.dir || !clearCentre(e, mid))) continue;
      if (p.dir === q.dir) {
        along(e, mid, 0.13, WHITE, 12, 0.25);
      } else {
        if (IS_MELBOURNE) {
          // Australia: a broken white centre line between opposing lanes
          along(e, mid, 0.13, WHITE, 12, 0.3);
        } else {
          along(e, mid - 0.12, 0.11, YELLOW);
          along(e, mid + 0.12, 0.11, YELLOW);
        }
      }
    }

    // Wide one-way avenues: edge line, then a buffer and a green bike lane along the curb on the side left free
    if (!back && e.axis === 'ave' && lanes.length >= 4) {
      for (const [edge, sign] of [[lanes[lanes.length - 1].o + 1.8, 1], [lanes[0].o - 1.8, -1]]) {
        const curb = sign * e.half;
        if ((curb - edge) * sign < 3.5) continue;
        along(e, edge + sign * 0.2, 0.13, WHITE);
        along(e, curb - sign * 2.4, 0.13, WHITE);
        along(e, curb - sign * 1.3, 2.0, GREEN);
      }
    }

    // Stop bars across the lanes arriving at each stop line, from the centre line (or median) to the curb (none where a
    // street merely bends: a shape node of the centreline streets)
    for (const f of back ? [e, back] : [e]) {
      if (f.to.shape) continue;
      const left = back ? Math.max(0, f.lanes[0] - 1.8) : -f.half;
      across(f, f.len - 0.35, left + 0.1, f.half - 0.1, 0.45, WHITE);
    }

    // Continental crosswalks curb to curb, between the stop lines and the intersections at both ends
    if (!e.from.shape) across(e, -CROSSWALK / 2, -e.half, e.half, CROSSWALK - 0.3, WHITE, 1.2, 0.5);
    if (!e.to.shape) across(e, e.len + CROSSWALK / 2, -e.half, e.half, CROSSWALK - 0.3, WHITE, 1.2, 0.5);

    for (const [end, node] of [[0, e.from], [1, e.to]]) {
      if (!node.shape) continue;
      if (!bends.has(node.id)) bends.set(node.id, []);
      bends.get(node.id).push({ e, end, lines: lines.slice(firstLine) });
    }
  }

  // At a simple bend, corresponding offset lines meet at a bounded miter, without an intersection-sized gap.
  for (const roadsAtBend of bends.values()) {
    if (roadsAtBend.length !== 2) continue;
    const [a, b] = roadsAtBend;
    const sign = a.end === b.end ? -1 : 1;
    if ((a.e.dx * b.e.dx + a.e.dz * b.e.dz) * sign < 0.5) continue;
    for (const p of a.lines) {
      let q = null;
      let distance = 0.5;
      for (const line of b.lines) {
        const d = Math.abs(p.o - line.o * sign);
        if (!line.joins[b.end] && line.col === p.col && line.w === p.w && line.period === p.period &&
          line.duty === p.duty && d < distance) {
          q = line;
          distance = d;
        }
      }
      if (!q) continue;
      const A = p.ends[a.end];
      const B = q.ends[b.end];
      const dx = B[0] - A[0];
      const dz = B[1] - A[1];
      const cross = a.e.dx * b.e.dz - a.e.dz * b.e.dx;
      let join;
      if (Math.abs(cross) < 0.001) {
        if (Math.hypot(dx, dz) > 0.5) continue;
        join = [(A[0] + B[0]) * 0.5, (A[1] + B[1]) * 0.5];
      } else {
        const t = (dx * b.e.dz - dz * b.e.dx) / cross;
        const u = (dx * a.e.dz - dz * a.e.dx) / cross;
        const limit = Math.min(6, a.e.span * 0.25, b.e.span * 0.25);
        if (Math.abs(t) > limit || Math.abs(u) > limit) continue;
        join = [A[0] + a.e.dx * t, A[1] + a.e.dz * t];
      }
      p.ends[a.end] = q.ends[b.end] = join;
      p.joins[a.end] = [q, b.end];
      q.joins[b.end] = [p, a.end];
    }
  }

  // Continue the same dash phase around bends, even when adjacent road edges point in opposite directions.
  for (const line of lines) {
    // An unmatched marking keeps its original gap instead of extending towards a curb at a sharp bend.
    for (const end of [0, 1]) {
      if (!line.joins[end]) line.ends[end] = at(line.e, end ? line.e.len - 0.9 : 0.9, line.o);
    }
    line.len = Math.hypot(line.ends[1][0] - line.ends[0][0], line.ends[1][1] - line.ends[0][1]);
  }
  for (const root of lines) {
    if (root.phase !== undefined) continue;
    root.phase = 0;
    root.flow = 1;
    const stack = [root];
    while (stack.length) {
      const line = stack.pop();
      for (let end = 0; end < 2; end++) {
        if (!line.joins[end]) continue;
        const [next, nextEnd] = line.joins[end];
        if (next.phase !== undefined) continue;
        next.flow = line.flow * (end === nextEnd ? -1 : 1);
        next.phase = line.phase + end * line.len * line.flow - nextEnd * next.len * next.flow;
        next.phase = ((next.phase % next.period) + next.period) % next.period;
        stack.push(next);
      }
      strip(...line.ends[0], ...line.ends[1], line.w, line.col, line.period, line.duty, line.phase, line.flow);
    }
  }

  const t0 = performance.now();
  const wear = buildRoadWear(network, builder); // (before the lines below are built, so its bike lanes lie with them)
  const group = builder.build();
  const chunks = wear.children.length;
  group.add(...wear.children);
  console.info(`[road wear] ${chunks} chunks, built in ${(performance.now() - t0).toFixed(0)} ms (with the paint mesh)`);
  scene.add(group);
  return group;
}

export { buildRoadPaint, createRoadPaintChunkBuilder };
