// The Yarra's road bridges (Melbourne only): a deck over the water from bank to bank for each road that crosses the
// river in the data (found by tools/melbourne/find-bridges.mjs), so cars and people cross on a bridge instead of on
// the river's surface.
//
//  - Princes Bridge (Swanston St / St Kilda Rd): three low iron arches between bluestone piers with cutwaters, a cast-
//    iron balustrade, and lamp standards on pedestals over the piers and abutments.
//  - Queens Bridge (Queens Bridge St): a low, flat five-span plate-girder bridge on bluestone piers, with an iron
//    balustrade and triple-globe lamp standards on bluestone plinths.
//  - Spencer St, Swan St, Punt Rd, Kings Way, Dynon Rd and Charles Grimes Bridges: a concrete girder deck on rounded
//    piers, faced in pale precast panels with a coping lip and a warm light strip under it (it glows over the water at
//    night), a solid parapet with a steel handrail, and modern LED street lights.
// (The Bolte and West Gate Bridges, past the map's west edge, are landmarks: js/landmark-bridges.js.)
//
// The decks are flat at road level (y = 0, the land deck's height), not cambered: AI traffic (js/traffic.js), the trams
// and their rails and wires (js/trams.js) and the road paint (js/road-paint.js) are all drawn at fixed heights above
// y = 0 rather than from the ground-height function, so a hump would bury them mid-span. The asphalt top meets the land
// deck flush at both banks (pushed back a little in depth, so where the two overlap on the bank the land wins), the
// footpaths are raised 0.22 m like every other kerb island, and the network's lane lines and tram rails, which run
// over the water already, now lie on the deck instead of floating above the river.
//
// Everything is merged into one mesh per material across all the bridges. createBridges returns the railings' colliders
// (oriented boxes, for js/controllers.js) and groundHeight(x, z, mode) for controllerManager.extraGround.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WATER, blockAt, ISLAND_BOUNDS } from './melbourne-config.js';
import { createRoadSurfaceMaterial, createSidewalkMaterial, createCurbMaterial, createParkLampGlobeMaterial } from './tsl-materials.js';

// The deck's height in the world: the roadway's top. Every piece below is built in a frame whose y = 0 is the deck's top
// (placed at DECK_Y), so the water, in that frame, sits at WL; terrain elevation later changes only this constant.
const DECK_Y = 0;
const WL = ISLAND_BOUNDS.waterLevel - DECK_Y; // the river's surface, below the deck (-1.6 m)
const FOOT_Y = ISLAND_BOUNDS.sidewalkHeight; // footpath top, as the kerb islands (0.22 m)

// Each bridge's axis (two points on it, either side of the river: the deck is trimmed to the water found along it),
// the roadway's width between the kerbs and each footpath's width. The axes are the middles of the two carriageways
// (and of the tram tracks) in GEO.roads; the widths cover both carriageways and the tracks between them.
export const BRIDGES = [
  // Swanston St to St Kilda Rd: carriageways at x 0..2 and 10..12, trams at x 4..9
  { name: 'Princes Bridge', style: 'princes', a: [5, 385], b: [7, 515], road: 19, foot: 4.5 },
  // Queens Bridge St: carriageways 13 m apart, trams in the middle
  { name: 'Queens Bridge', style: 'queens', a: [-593, 320], b: [-628, 426], road: 21, foot: 3.5, spans: 5 },
  // Spencer St to Clarendon St: carriageways at x -1162 and -1145, trams between
  { name: 'Spencer Street Bridge', style: 'girder', a: [-1153.5, 420], b: [-1153, 542], road: 25, foot: 3.5, spans: 3 },
  // Olympic Boulevard (Swan St) to Alexandra Ave and St Kilda Rd: one two-way centreline, 19 m
  { name: 'Swan Street Bridge', style: 'girder', a: [560, 1100], b: [667, 1148], road: 19, foot: 3, spans: 5 },
  // Charles Grimes Bridge: Wurundjeri Way to Montague St. Its western carriageway (Charles Grimes Bridge Road) is in the
  // data; the eastern one, curving in from Wurundjeri Way along the north bank, is a gap in it (from (-1831, 351) by
  // (-1826, 324) to (-1779, 267)), built here as two straight pieces meeting at the bend, overlapping by 3 m so the
  // outside of the bend has no gap (the railings are left out wherever they fall on another deck)
  // Punt Road: one two-way carriageway, 19 m, Richmond to South Yarra (the data's road runs 90 m over the water)
  { name: 'Punt Road Bridge', style: 'girder', a: [1288.5, 2048.6], b: [1230.2, 2164.4], road: 19, foot: 3, spans: 4 },
  // Kings Way: the two carriageways (x -934 and -924) end at the north quay with nothing across; the deck reaches the
  // south bank (the road data has no Kings Way again until Whiteman St, 170 m south, behind Southbank's buildings)
  { name: 'Kings Way Bridge', style: 'girder', a: [-929, 365], b: [-929, 520], road: 19, foot: 3, spans: 3 },
  // Dynon Road and Wurundjeri Way over the creek (Footscray's Dynon): a carriageway each way, 9 to 20 m apart
  { name: 'Dynon Road Bridge', style: 'girder', a: [-2114.4, -1962.9], b: [-2167.4, -2007.4], road: 18, foot: 2.5, spans: 2 },
  { name: 'Wurundjeri Way Bridge (north)', style: 'girder', a: [-2159.4, -2068.2], b: [-2104.5, -2014.7], road: 21, foot: 2.5, spans: 2 },
  { name: 'Charles Grimes Bridge', style: 'girder', a: [-1854, 362], b: [-1844.3, 218], road: 12, foot: 3, spans: 4 },
  { name: 'Charles Grimes Bridge (east, south half)', style: 'girder', a: [-1834.2, 368.2], b: [-1825.5, 321], road: 12, foot: 3, spans: 2 },
  { name: 'Charles Grimes Bridge (east, north half)', style: 'girder', a: [-1827.9, 326.3], b: [-1768.8, 254.6], road: 12, foot: 3, spans: 3 },
  // The west (the map reaches Spotswood): from tools/melbourne/find-bridges.mjs --all, each bank point 15 m further out
  // Footscray Road over Moonee Ponds Creek: one deck over both carriageways (their centrelines 21 m apart)
  { name: 'Footscray Road Bridge', style: 'girder', a: [-2377.0, -1518.8], b: [-2438.0, -1553.2], road: 39, foot: 2.5, spans: 2, lane: 10 }, // (lane: where tools/melbourne/test-bridges.cjs drives, off the median)
  // Footscray Road over the Maribyrnong
  { name: 'Footscray Road Maribyrnong Bridge', style: 'girder', a: [-4524.5, -2654.7], b: [-4599.2, -2716.5], road: 23, foot: 3, spans: 3 },
  // Hopkins Street over the Maribyrnong (Footscray): both carriageways, 9 m apart
  { name: 'Hopkins Street Bridge', style: 'girder', a: [-4113, -3134.7], b: [-4200.3, -3173.8], road: 18, foot: 3.5, spans: 3 },
  // Sims Street over a drain, and Douglas Parade over Stony Creek (Spotswood)
  { name: 'Sims Street Bridge', style: 'girder', a: [-4340.4, -2892.1], b: [-4361, -2872.1], road: 12, foot: 2.5, spans: 1 },
  { name: 'Douglas Parade Bridge', style: 'girder', a: [-6360.7, -896.2], b: [-6391.1, -850.3], road: 16, foot: 3, spans: 2 },
  // The footbridges (OSM's footways and cycleways over the river): road 0, the whole deck a footpath
  // Sandridge Bridge: the old Port Melbourne railway bridge, now a wide promenade between deep steel through-girders
  { name: 'Sandridge Bridge', style: 'sandridge', a: [-390, 342], b: [-571, 436], road: 0, foot: 6.5, spans: 3 },
  // the Southgate footbridge (Southbank to Flinders Walk): a single shallow steel arch
  // (reach: the deck's ends along the axis, since a small block in the river (the old Flinders Walk jetty) splits the water
  // there and cut the deck 18 m short of the north bank)
  { name: 'Southgate Footbridge', style: 'foot-arch', a: [-251, 352], b: [-292, 447], road: 0, foot: 2.6, arch: 'steel', reach: [3, 93.5], water: [5, 90.5], rise: 11 },
  // Morell Bridge (1899): one of the first reinforced-concrete arches in Victoria, with decorated spandrels
  { name: 'Morell Bridge', style: 'foot-arch', a: [1112, 1766], b: [1065, 1855], road: 0, foot: 2.4, arch: 'concrete' },
  // Docklands: Webb Bridge (a woven steel coil), Seafarers Bridge (leaning masts and stays), Jim Stynes Bridge
  { name: 'Webb Bridge', style: 'webb', a: [-1879, 189], b: [-1886, 321], road: 0, foot: 2.4, spans: 4 },
  { name: 'Seafarers Bridge', style: 'seafarers', a: [-1511, 381], b: [-1510, 508], road: 0, foot: 3, spans: 3 },
  { name: 'Jim Stynes Bridge', style: 'foot-girder', a: [-1826, 220], b: [-1737, 279], road: 0, foot: 2.4, spans: 3 }
];

// ---------------------------------------------------------------------------------------------------------------------
// Water near a bridge (GEO.water's rings, only those whose bounds reach it)
function pointInRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
function waterNear(x0, z0, x1, z1) {
  const near = [];
  for (const w of WATER) {
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const p of w.ring) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); }
    if (b >= x0 && a <= x1 && d >= z0 && c <= z1) near.push(w);
  }
  return (x, z) => near.some((w) => pointInRing(w.ring, x, z) && !w.holes.some((h) => pointInRing(h, x, z)));
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry helpers: every piece is built in the bridge's own frame (x across, y up, z along the axis from bank a) and
// collected per material, then moved into the world and merged.
function collector() {
  const parts = new Map();
  const add = (key, geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push(g);
  };
  const box = (key, w, h, d, x, y, z) => add(key, new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  // a box from y0 to y1, centred on (x, z)
  const slab = (key, w, d, y0, y1, x, z) => box(key, w, y1 - y0, d, x, (y0 + y1) / 2, z);
  const cyl = (key, r, y0, y1, x, z, seg = 12) => add(key, new THREE.CylinderGeometry(r, r, y1 - y0, seg).translate(x, (y0 + y1) / 2, z));
  return { parts, add, box, slab, cyl };
}

// A curved strip across the deck (x from -w/2 to w/2) through the (z, y) points of an arch: its soffit, seen from below
function vaultGeometry(pts, w) {
  const pos = [], nor = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [z0, y0] = pts[i], [z1, y1] = pts[i + 1];
    const dz = z1 - z0, dy = y1 - y0, L = Math.hypot(dz, dy) || 1;
    const ny = -dz / L, nz = dy / L; // facing down into the arch
    const quad = [[-w / 2, y0, z0], [w / 2, y0, z0], [w / 2, y1, z1], [-w / 2, y0, z0], [w / 2, y1, z1], [-w / 2, y1, z1]];
    for (const q of quad) { pos.push(...q); nor.push(0, ny, nz); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

// A segmental arch from (z0, spring) to (z1, spring) rising to `crown`, sampled every ~2 m
function archPoints(z0, z1, spring, crown) {
  const c = z1 - z0, h = crown - spring, R = (c * c / 4 + h * h) / (2 * h), mid = (z0 + z1) / 2, cy = crown - R;
  const n = Math.max(6, Math.ceil(c / 2));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const z = z0 + (c * i) / n;
    pts.push([z, cy + Math.sqrt(Math.max(0, R * R - (z - mid) * (z - mid)))]);
  }
  return pts;
}

// A lamp standard on (x, y, z): a fluted iron pole with a crossarm and three globes (Princes Bridge), or one globe
function lamp(C, x, y, z, triple) {
  C.cyl('iron', 0.24, y, y + 0.9, x, z, 10);
  C.add('iron', new THREE.CylinderGeometry(0.08, 0.13, 4.2, 8).translate(x, y + 0.9 + 2.1, z));
  if (triple) {
    C.box('iron', 0.08, 0.08, 1.5, x, y + 4.75, z);
    for (const dz of [-0.7, 0.7]) C.add('globe', new THREE.SphereGeometry(0.26, 8, 6).translate(x, y + 5.0, z + dz));
    C.add('globe', new THREE.SphereGeometry(0.3, 8, 6).translate(x, y + 5.45, z));
  } else {
    C.add('globe', new THREE.SphereGeometry(0.28, 8, 6).translate(x, y + 5.35, z));
  }
}

// A modern street light (the concrete bridges): a slim tapered pole, a short outreach arm over the roadway (dir: -1 or 1
// across), and a flat LED head
function ledLamp(C, x, y, z, dir) {
  C.cyl('steel', 0.16, y, y + 0.5, x, z, 8);
  C.add('steel', new THREE.CylinderGeometry(0.07, 0.12, 7.6, 8).translate(x, y + 0.5 + 3.8, z));
  C.box('steel', 1.6, 0.08, 0.08, x + dir * 0.75, y + 8.05, z);
  C.box('steel', 0.62, 0.12, 0.26, x + dir * 1.55, y + 8.02, z);
  C.box('globe', 0.54, 0.04, 0.2, x + dir * 1.55, y + 7.95, z);
}

// A railing along one side (x = ox) from z0 to z1 on a base at y, skipping the stretches in `gaps` ([z0, z1] pairs):
// posts every `step` m, a top rail and a bottom rail (balusters when `step` is small)
function railing(C, key, ox, z0, z1, y, step, gaps = []) {
  const open = (z) => !gaps.some(([g0, g1]) => z > g0 && z < g1);
  // the rails, broken at the gaps
  let start = null;
  const flush = (end) => {
    if (start === null || end - start < 0.2) return;
    const L = end - start, zc = (start + end) / 2;
    C.box(key, 0.1, 0.09, L, ox, y + 1.05, zc);
    C.box(key, 0.07, 0.07, L, ox, y + 0.12, zc);
  };
  for (let z = z0; z <= z1 + 1e-6; z += 0.25) {
    if (open(z)) { if (start === null) start = z; } else { flush(z); start = null; }
  }
  flush(z1);
  for (let z = z0; z <= z1 + 1e-6; z += step) if (open(z)) C.box(key, step < 1 ? 0.05 : 0.09, 1.0, step < 1 ? 0.05 : 0.09, ox, y + 0.55, z);
}

// ---------------------------------------------------------------------------------------------------------------------
// The footbridges, in the bridge's local frame (x across, z along the axis, y up from the deck's top; the deck is
// a footpath at FOOT_Y). Every one has its piers or arch down into the river, a handrail along both sides (the railing
// colliders follow the same lines), and its own structure:
//  - foot-arch: one or more shallow arches under the deck (steel or concrete), with spandrel faces and a balustrade;
//  - sandridge: deep riveted through-girders above the deck on both sides, on bluestone piers, with tall figures;
//  - webb: a coil of steel hoops woven over the deck, dense and tall at one end and loosening along it;
//  - seafarers: two masts leaning out over the water with fans of stays to the deck edge;
//  - foot-girder: a slim steel box girder with a glass balustrade.
function buildFootbridge(L, F, gaps, railRuns) {
  const { spec, s0, s1, half, waterStart: w0, waterEnd: w1 } = F;
  const len = s1 - s0, mid = (s0 + s1) / 2, y = FOOT_Y;
  const style = spec.style;
  const tube = (key, a, b, r) => { // a round member from a to b ([x, y, z] local)
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length();
    if (l < 1e-3) return;
    const g = new THREE.CylinderGeometry(r, r, l, 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    L.add(key, g);
  };
  // the deck's structure under the walkway
  const under = style === 'sandridge' ? -1.6 : -0.9;
  L.slab(style === 'foot-arch' && spec.arch === 'concrete' ? 'concrete' : 'steel', half * 2 - 0.4, len, under, -0.3, 0, mid);
  // abutments at the banks
  for (const z of [w0 - 0.4, w1 + 0.4]) L.slab('stone', half * 2 + 0.8, 1.6, WL - 1.2, -0.3, 0, z);
  const piers = (n, key, T, bottom) => {
    for (let k = 1; k < n; k++) {
      const z = w0 + ((w1 - w0) * k) / n;
      (F.pierAt ||= []).push([z, T]);
      L.slab(key, half * 2 - T, T, WL - 1.2, bottom, 0, z);
      for (const side of [-1, 1]) L.cyl(key, T / 2, WL - 1.2, bottom, side * (half - T / 2), z, 12);
      L.slab('shadow', half * 2 + 0.04, T + 0.04, WL - 0.3, WL + 0.5, 0, z);
    }
  };
  const rails = (key, step) => { for (const side of [-1, 1]) for (const [r0, r1] of railRuns(side * (half + 0.22))) railing(L, key, side * (half - 0.05), r0, r1, y, step, gaps); };

  if (style === 'foot-arch' && spec.arch === 'steel') {
    // a steel through-arch (the Southgate Footbridge): the deck hangs from two shallow arch ribs that rise above it,
    // springing from the abutments, with slim hangers, cross-bracing near the crown, a handrail and deck lights
    const H = spec.rise || 10, z0 = w0 + 0.5, z1 = w1 - 0.5, zm = (z0 + z1) / 2, hl = (z1 - z0) / 2;
    const lean = (side, u) => side * (half + 0.15 - 0.9 * (1 - u * u)); // the ribs lean in towards the crown
    const topAt = (u) => y - 0.2 + H * (1 - u * u);
    for (const side of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 32; k++) { const z = z0 + ((z1 - z0) * k) / 32, u = (z - zm) / hl; pts.push([lean(side, u), topAt(u), z]); }
      for (let k = 0; k + 1 < pts.length; k++) tube('steel', pts[k], pts[k + 1], 0.26);
      for (let z = z0 + 4; z < z1 - 3; z += 4) {
        const u = (z - zm) / hl;
        tube('steel', [lean(side, u), topAt(u), z], [side * (half - 0.05), y + 0.9, z], 0.05); // hangers
      }
    }
    for (const f of [-0.3, -0.15, 0, 0.15, 0.3]) { // cross-bracing between the ribs near the crown
      const z = zm + hl * f;
      tube('steel', [lean(-1, f), topAt(f), z], [lean(1, f), topAt(f), z], 0.11);
    }
    // a slim girder along each deck edge
    for (const side of [-1, 1]) L.slab('steel', 0.3, len, under, y + 0.05, side * (half - 0.15), mid);
    // the arch's skewbacks on the abutments
    for (const z of [z0, z1]) for (const side of [-1, 1]) L.slab('stone', 0.9, 1.4, WL - 1.2, y + 0.1, side * (half + 0.15), z);
    rails('steel', 1.2);
    for (let z = s0 + 3; z < s1 - 2; z += 10) for (const side of [-1, 1]) { L.cyl('steel', 0.05, y, y + 0.55, side * (half - 0.12), z, 6); L.add('globe', new THREE.SphereGeometry(0.1, 8, 6).translate(side * (half - 0.12), y + 0.62, z)); } // deck lights on the rail posts
  } else if (style === 'foot-arch') {
    const key = spec.arch === 'concrete' ? 'concrete' : 'steel';
    const n = spec.arches || 1, T = 3;
    const spring = WL + 0.2, crown = under - 0.05;
    const piersAt = Array.from({ length: n - 1 }, (_, k) => w0 + ((w1 - w0) * (k + 1)) / n);
    const edges = [w0 + 0.4, ...piersAt.flatMap((z) => [z - T / 2, z + T / 2]), w1 - 0.4];
    const yb = WL - 0.9, yt = y;
    const shape = new THREE.Shape();
    shape.moveTo(s0, yb); shape.lineTo(s1, yb); shape.lineTo(s1, yt); shape.lineTo(s0, yt); shape.closePath();
    for (let k = 0; k < n; k++) {
      const pts = archPoints(edges[2 * k], edges[2 * k + 1], spring, crown);
      const hole = new THREE.Path();
      hole.moveTo(edges[2 * k], yb + 0.2);
      for (const [z, yy] of pts) hole.lineTo(z, yy);
      hole.lineTo(edges[2 * k + 1], yb + 0.2);
      hole.closePath();
      shape.holes.push(hole);
      L.add(key, vaultGeometry(pts, half * 2 - 0.2));
      // the arch ribs, standing proud of each face
      for (const side of [-1, 1]) for (let i = 0; i + 1 < pts.length; i++) {
        const [za, ya] = pts[i], [zb, yb2] = pts[i + 1];
        tube(key, [side * (half + 0.12), ya + 0.15, za], [side * (half + 0.12), yb2 + 0.15, zb], 0.22);
      }
      // concrete: the open spandrel posts of Morell Bridge; steel: slim hangers from the arch to the deck edge
      for (let i = 1; i + 1 < pts.length; i += 2) {
        const [zz, yy] = pts[i];
        for (const side of [-1, 1]) L.box(key, 0.3, Math.max(0.1, under - yy), 0.3, side * (half - 0.2), (under + yy) / 2, zz);
      }
    }
    const face = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 1 });
    face.rotateY(-Math.PI / 2);
    for (const side of [-1, 1]) L.add(key, face.clone().translate(side > 0 ? half + 0.3 : -half, 0, 0));
    for (const z of piersAt) { (F.pierAt ||= []).push([z, T]); L.slab('stone', half * 2 + 0.6, T, WL - 1.2, under, 0, z); L.slab('shadow', half * 2 + 0.64, T + 0.04, WL - 0.3, WL + 0.5, 0, z); }
    rails(key === 'concrete' ? 'iron' : 'steel', key === 'concrete' ? 0.3 : 1.2);
    // lamps at the ends
    for (const z of [w0 + 1.5, w1 - 1.5]) for (const side of [-1, 1]) lamp(L, side * (half - 0.35), y, z, key === 'concrete');
  } else if (style === 'sandridge') {
    piers(spec.spans || 3, 'stone', 3.2, under);
    // the riveted through-girders: deep plate walls above the deck along both sides, with a top flange, stiffeners,
    // and the dark ends rising over the abutments
    for (const side of [-1, 1]) {
      const x = side * (half - 0.4);
      L.slab('steel', 0.45, len, under, y + 2.3, x, mid);
      L.slab('steel', 1.1, len, y + 2.3, y + 2.5, x, mid);
      L.slab('steel', 1.1, len, under - 0.2, under, x, mid);
      for (let z = s0 + 1; z < s1 - 0.5; z += 2.5) L.slab('steel', 0.7, 0.18, under, y + 2.3, x - side * 0.2, z);
    }
    // the Travellers: tall slender figures (coloured panels on poles) standing along one side of the promenade
    const cols = ['steel', 'iron', 'concrete'];
    for (let i = 0, z = s0 + len * 0.2; z < s1 - len * 0.15; z += len * 0.12, i++) {
      const x = (i % 2 ? 1 : -1) * (half - 2.4);
      L.cyl('iron', 0.12, y, y + 3.2, x, z, 6);
      L.box(cols[i % 3], 0.9, 3.8, 0.35, x, y + 4.8, z);
      L.add('globe', new THREE.SphereGeometry(0.35, 8, 6).translate(x, y + 7.0, z));
    }
    // modern lamps along the girders' inner face
    for (let z = s0 + 6; z < s1 - 3; z += 18) for (const side of [-1, 1]) ledLamp(L, side * (half - 1.0), y, z, -side);
  } else if (style === 'webb') {
    piers(spec.spans || 4, 'concrete', 1.4, under);
    // the coil: hoops of steel tube over the deck, each a half-loop leaning along the axis; dense and tall at the start,
    // lower and further apart towards the end, so the weave loosens into the plain deck
    for (let z = s0 + 1.5, i = 0; z < s1 - 2; i++) {
      const t = (z - s0) / len, H = 6.2 - t * 3.8, lean = 1.6 * Math.sin(i * 0.9);
      const pts = [];
      for (let k = 0; k <= 12; k++) {
        const a = (Math.PI * k) / 12;
        pts.push([-Math.cos(a) * (half + 0.3), y + Math.sin(a) * H, z + Math.sin(a) * lean]);
      }
      for (let k = 0; k + 1 < pts.length; k++) tube('steel', pts[k], pts[k + 1], 0.09);
      z += 1.4 + t * 6;
    }
    // the long rails tying the hoops
    for (const side of [-1, 1]) for (const hy of [1.2, 3.0]) tube('steel', [side * (half + 0.1), y + hy, s0 + 1.5], [side * (half + 0.1), y + hy * 0.6, s1 - 2], 0.07);
    rails('steel', 1.5);
  } else if (style === 'seafarers') {
    piers(spec.spans || 3, 'concrete', 1.6, under);
    // two tall masts on the downstream side leaning out over the water, each with a fan of stays to the deck's edge
    for (const f of [0.3, 0.7]) {
      const z = s0 + len * f, base = [-(half + 0.6), WL + 0.5, z], top = [-(half + 9), y + 26, z + (f < 0.5 ? -4 : 4)];
      tube('steel', base, top, 0.45);
      for (let k = -3; k <= 3; k++) if (k) tube('steel', [top[0], top[1] - 1.5, top[2]], [half - 0.2, y + 0.1, z + k * 7.5], 0.04);
      L.slab('concrete', 2.2, 2.2, WL - 1.2, WL + 0.6, base[0], z);
    }
    rails('steel', 1.2);
    for (let z = s0 + 5; z < s1 - 3; z += 16) ledLamp(L, half - 0.3, y, z, -1);
  } else {
    // foot-girder: a slim steel box with a glass-look balustrade (pale panels) and a steel handrail
    piers(spec.spans || 3, 'concrete', 1.2, under);
    for (const side of [-1, 1]) {
      L.slab('steel', 0.3, len, under, y + 0.05, side * (half - 0.15), mid);
      L.slab('fascia', 0.06, len - 1, y + 0.1, y + 1.0, side * (half - 0.1), mid);
      L.slab('steel', 0.12, len - 1, y + 1.0, y + 1.1, side * (half - 0.1), mid);
    }
    for (let z = s0 + 4; z < s1 - 3; z += 15) ledLamp(L, half - 0.3, y, z, -1);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The bridge's frame and extents: its axis, the deck's reach (to 2.5 m onto the land past the water at each end, over
// the quay walls) and the water along its centreline (between the abutments, where the piers go)
export function frameBridge(spec) {
  const [ax, az] = spec.a, [bx, bz] = spec.b;
  const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
  const half = spec.road / 2 + spec.foot; // to the outer edge of the footpaths
  const toWorld = (o, s) => ({ x: ax + uz * o + ux * s, z: az - ux * o + uz * s });
  const pad = half + 4;
  const wet = waterNear(Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad);
  const wetAt = (o, s) => { const p = toWorld(o, s); return wet(p.x, p.z); };

  // The wet stretch along the axis: over the deck's whole width (where the deck must reach), and on the centreline
  // (between the abutments, where the piers go). Each is the run of water containing the middle of the axis.
  const run = (test) => {
    let m = L / 2;
    if (!test(m)) for (let d = 1; d < L / 2; d++) { if (test(L / 2 + d)) { m = L / 2 + d; break; } if (test(L / 2 - d)) { m = L / 2 - d; break; } }
    let s0 = m, s1 = m;
    while (s0 > 0 && test(s0 - 0.5)) s0 -= 0.5;
    while (s1 < L && test(s1 + 0.5)) s1 += 0.5;
    return [s0, s1];
  };
  const offsets = [];
  for (let o = -half; o <= half + 1e-6; o += half / 6) offsets.push(o);
  const [d0, d1] = run((s) => offsets.some((o) => wetAt(o, s)));
  const [w0, w1] = run((s) => wetAt(0, s));
  // the deck reaches 2.5 m onto the land at each end, over the quay walls
  const s0 = spec.reach ? spec.reach[0] : Math.max(0, d0 - 2.5), s1 = spec.reach ? spec.reach[1] : Math.min(L, d1 + 2.5);
  const ws = spec.water || [w0, w1];
  return { spec, name: spec.name, ax, az, ux, uz, L, s0, s1, half, road: spec.road, waterStart: ws[0], waterEnd: ws[1], toWorld,
    minX: Math.min(ax + ux * s0, ax + ux * s1) - half - 1, maxX: Math.max(ax + ux * s0, ax + ux * s1) + half + 1,
    minZ: Math.min(az + uz * s0, az + uz * s1) - half - 1, maxZ: Math.max(az + uz * s0, az + uz * s1) + half + 1 };
}

// Is (x, z) on bridge b's deck (within `margin` of its edges)?
function onDeck(b, x, z, margin = 0) {
  const m = Math.max(0, margin); // (the box test grows with a positive margin, or it would cut the margin off at the deck's corners)
  if (x < b.minX - m || x > b.maxX + m || z < b.minZ - m || z > b.maxZ + m) return false;
  const dx = x - b.ax, dz = z - b.az, s = dx * b.ux + dz * b.uz, o = dx * b.uz - dz * b.ux;
  return s >= b.s0 - margin && s <= b.s1 + margin && Math.abs(o) <= b.half + margin;
}

function buildBridge(F, others, C) {
  const { spec, ax, az, ux, uz, s0, s1, half, toWorld, waterStart: w0, waterEnd: w1 } = F;
  const len = s1 - s0, mid = (s0 + s1) / 2;
  // the stretches of each side's railing line that aren't on another deck (where two pieces of a bridge overlap)
  const railRuns = (o, margin = -0.2) => {
    const runs = [];
    let start = null;
    const clear = (s) => { const p = toWorld(o, s); return !others.some((b) => onDeck(b, p.x, p.z, margin)); };
    for (let s = s0 + 0.3; s <= s1 - 0.3 + 1e-6; s += 0.5) {
      if (clear(s)) { if (start === null) start = s; } else if (start !== null) { runs.push([start, s - 0.5]); start = null; }
    }
    if (start !== null) runs.push([start, s1 - 0.3]);
    return runs.filter(([a, b]) => b - a > 0.6);
  };
  const lampClear = (o, s) => { const p = toWorld(o, s); return !others.some((b) => onDeck(b, p.x, p.z, 1)); };

  // the pieces in the bridge's frame, then moved into the world: start a fresh collector and copy its parts across
  const local = collector();
  const rd = spec.road / 2;

  // --- The deck: asphalt between the kerbs, raised footpaths with granite kerbs, the structure beneath -------------
  const foot = spec.road === 0;
  if (foot) local.slab('footpath', half * 2, len, -0.32, FOOT_Y + 0.015, 0, mid);
  else local.slab('asphalt', spec.road + 0.02, len, -0.32, 0, 0, mid);
  if (!foot) for (const side of [-1, 1]) {
    local.slab('curb', 0.3, len, -0.32, FOOT_Y - 0.005, side * (rd + 0.15), mid);
    local.slab('footpath', spec.foot - 0.3, len, -0.32, FOOT_Y + 0.015, side * (rd + 0.3 + (spec.foot - 0.3) / 2), mid);
  }

  const gaps = [];
  if (spec.style === 'princes') {
    // three iron arches between two bluestone piers and the abutments
    const T = 4.2; // pier thickness along the river
    const piers = [w0 + (w1 - w0) / 3, w0 + (2 * (w1 - w0)) / 3];
    const spring = WL - 0.35, crown = -0.62;
    const openings = [[w0 + 0.6, piers[0] - T / 2], [piers[0] + T / 2, piers[1] - T / 2], [piers[1] + T / 2, w1 - 0.6]];
    // the structure under the deck, the arch crowns just touching it
    local.slab('stone', half * 2, len, crown - 0.02, -0.3, 0, mid);
    // the iron spandrel girders along both faces: a band from below the water to the balustrade's sill, with the three
    // arch openings cut out of it
    const yb = WL - 0.9, yt = 0.32;
    const shape = new THREE.Shape();
    shape.moveTo(s0, yb); shape.lineTo(s1, yb); shape.lineTo(s1, yt); shape.lineTo(s0, yt); shape.closePath();
    for (const [o0, o1] of openings) {
      const pts = archPoints(o0, o1, spring, crown);
      const hole = new THREE.Path();
      hole.moveTo(o0, yb + 0.2);
      for (const [z, y] of pts) hole.lineTo(z, y);
      hole.lineTo(o1, yb + 0.2);
      hole.closePath();
      shape.holes.push(hole);
      // the arch's soffit across the full width, and an iron rib standing proud on each face
      local.add('stone', vaultGeometry(pts, half * 2));
    }
    const face = new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: false, curveSegments: 1 });
    // shape x (along the axis) -> local z, extrusion -> local -x
    face.rotateY(-Math.PI / 2);
    for (const side of [-1, 1]) local.add('iron', face.clone().translate(side > 0 ? half + 0.45 : -half, 0, 0));
    // arch rings: a thin moulding just outside each face, following the opening
    for (const [o0, o1] of openings) {
      const pts = archPoints(o0, o1, spring, crown);
      for (const side of [-1, 1]) {
        for (let i = 0; i + 1 < pts.length; i++) {
          const [za, ya] = pts[i], [zb, yb2] = pts[i + 1];
          const segL = Math.hypot(zb - za, yb2 - ya);
          const g = new THREE.BoxGeometry(0.2, 0.32, segL + 0.05);
          g.rotateX(-Math.atan2(yb2 - ya, zb - za));
          g.translate(side * (half + 0.55), (ya + yb2) / 2 + 0.12, (za + zb) / 2);
          local.add('iron', g);
        }
      }
    }
    // bluestone piers with rounded cutwaters up and downstream, rising to pedestals that carry the lamps
    const pedestal = (z, w) => {
      for (const side of [-1, 1]) {
        local.slab('stone', 1.8, w, yt - 0.02, 1.45, side * (half + 0.3), z);
        local.slab('stone', 2.1, w + 0.3, 1.45, 1.65, side * (half + 0.3), z);
        lamp(local, side * (half + 0.3), 1.65, z, true);
      }
      gaps.push([z - w / 2 - 0.05, z + w / 2 + 0.05]);
    };
    for (const z of piers) {
      (F.pierAt ||= []).push([z, T]);
      local.slab('stone', half * 2 + 1.0, T, WL - 1.2, -0.3, 0, z);
      for (const side of [-1, 1]) local.cyl('stone', T / 2, WL - 1.2, yt, side * (half + 0.5), z, 16);
      pedestal(z, 2.6);
    }
    // abutments at the banks, under the deck ends, with pedestals and lamps at the bridge's four corners
    for (const [z0, z1] of [[s0, w0 + 0.6], [w1 - 0.6, s1]]) {
      local.slab('stone', half * 2 + 1.0, z1 - z0, WL - 1.2, -0.3, 0, (z0 + z1) / 2);
      for (const side of [-1, 1]) local.slab('stone', 1.0, z1 - z0, WL - 1.2, yt, side * (half + 0.5), (z0 + z1) / 2);
    }
    pedestal(w0 - 0.9, 2.2);
    pedestal(w1 + 0.9, 2.2);
    // cast-iron balustrade: close-set balusters between the pedestals
    for (const side of [-1, 1]) railing(local, 'iron', side * (half + 0.22), s0 + 0.3, s1 - 0.3, yt, 0.32, gaps);
  } else if (foot) {
    buildFootbridge(local, F, gaps, railRuns);
  } else {
    // girder decks: Queens Bridge in painted steel plate girders on bluestone piers, the others in concrete
    const queens = spec.style === 'queens';
    const girder = queens ? 'steel' : 'concrete';
    const pierKey = queens ? 'stone' : 'concrete';
    const bottom = queens ? -1.85 : -1.7; // the girders' soffit (deep plate or precast girders; the river is well below)
    local.slab('concrete', half * 2, len, -0.75, -0.3, 0, mid);
    for (const side of [-1, 1]) {
      // the fascia girder, its bottom flange, and the web stiffeners every 3 m (Queens Bridge); on the concrete bridges a
      // pale precast fascia panel with a coping lip standing proud along its top, a shadow line under the lip, and a
      // warm light strip tucked under the panel's foot that glows over the water at night
      local.slab(queens ? girder : 'fascia', 0.5, len, bottom, 0.32, side * (half + 0.25), mid);
      if (!queens) {
        local.slab('fascia', 0.72, len, 0.1, 0.36, side * (half + 0.36), mid);
        local.slab('shadow', 0.06, len, -0.12, 0.1, side * (half + 0.53), mid);
        local.slab('globe', 0.1, len, bottom - 0.06, bottom + 0.02, side * (half + 0.48), mid);
      }
      if (queens) {
        local.slab(girder, 0.9, len, bottom, bottom + 0.12, side * (half + 0.35), mid);
        local.slab(girder, 0.9, len, 0.2, 0.32, side * (half + 0.35), mid);
        for (let z = s0 + 1.5; z < s1 - 1; z += 3) local.slab(girder, 0.14, 0.22, bottom + 0.1, 0.22, side * (half + 0.55), z);
      }
      // the inner girders under the deck, so the bridge doesn't look hollow from the water
      for (const f of [0.18, 0.5]) local.slab(girder, 0.45, len, bottom, -0.7, side * half * f, mid);
    }
    // piers splitting the river crossing into equal spans, each a wall across the deck with rounded ends
    const n = spec.spans || Math.max(2, Math.round((w1 - w0) / 30));
    const T = queens ? 2.4 : 1.8;
    for (let k = 1; k < n; k++) {
      const z = w0 + ((w1 - w0) * k) / n;
      (F.pierAt ||= []).push([z, T]);
      local.slab(pierKey, half * 2 - T, T, WL - 1.2, bottom - 0.6, 0, z);
      for (const side of [-1, 1]) local.cyl(pierKey, T / 2, WL - 1.2, bottom - 0.6, side * (half - T / 2), z, 14);
      // the pier's cap under the girders, a little wider than the pier, and a dark tide band at the water line
      local.slab(queens ? 'stone' : 'concrete', half * 2 + 0.4, T + 0.6, bottom - 0.6, bottom, 0, z);
      local.slab('shadow', half * 2 + 0.06, T + 0.06, WL - 0.3, WL + 0.6, 0, z);
    }
    // abutment walls at the banks
    for (const z of [w0 - 0.4, w1 + 0.4]) local.slab(pierKey, half * 2 + 1.0, 1.6, WL - 1.2, -0.3, 0, z);
    // Queens Bridge: an iron balustrade and the heritage triple-globe lamp standards on little bluestone plinths.
    // The concrete bridges: a solid precast parapet with a steel handrail on posts, and modern LED street lights.
    const lampEvery = (s1 - s0) / Math.max(2, Math.round((s1 - s0) / (queens ? 22 : 28)));
    for (const side of [-1, 1]) {
      const ox = side * (half + 0.22);
      for (const [r0, r1] of railRuns(ox)) {
        if (queens) { railing(local, 'iron', ox, r0, r1, 0.32, 0.36); continue; }
        const L = r1 - r0, zc = (r0 + r1) / 2;
        local.slab('fascia', 0.34, L, 0.32, 1.0, ox, zc); // the parapet
        local.slab('fascia', 0.44, L, 1.0, 1.06, ox, zc); // its capping
        local.box('steel', 0.09, 0.09, L, ox, 1.3, zc); // the handrail
        for (let z = r0 + 0.2; z <= r1 - 0.1; z += 2.4) local.box('steel', 0.06, 0.26, 0.06, ox, 1.18, z);
      }
      for (let z = s0 + lampEvery / 2; z < s1; z += lampEvery) {
        if (!lampClear(side * (half + 0.25), z)) continue;
        if (queens) { local.slab('stone', 0.9, 0.9, 0.32, 1.1, side * (half + 0.25), z); lamp(local, side * (half + 0.25), 1.1, z, true); }
        else ledLamp(local, side * (half + 0.3), 1.06, z, -side);
      }
    }
  }

  // move the pieces into the world: rotate the local frame (z along the axis) onto the bridge's heading
  const m = new THREE.Matrix4().makeRotationY(Math.atan2(ux, uz)).setPosition(ax, DECK_Y, az);
  for (const [key, list] of local.parts) for (const g of list) C.add(key, g.applyMatrix4(m));

  // the railings are solid: an oriented box along each stretch of railing, 1 m thick, its inner face on the balustrade
  const colliders = [];
  // (kept 1.2 m clear of any other deck: where two pieces of a bridge overlap at a bend, a railing's end used to stand in the other's lanes)
  for (const side of [-1, 1]) for (const [r0, r1] of railRuns(side * (half + 0.62), 1.2)) {
    const o = side * (half + 0.62), sc = (r0 + r1) / 2;
    const c = toWorld(o, sc);
    const hz = (r1 - r0) / 2, hx = 0.5;
    const ex = Math.abs(uz) * hx + Math.abs(ux) * hz, ez = Math.abs(ux) * hx + Math.abs(uz) * hz;
    colliders.push({
      minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez, minY: DECK_Y - 0.5, maxY: DECK_Y + 1.4,
      // controllers.js buildingContact: local x = dx*cs - dz*sn (across), local z = dx*sn + dz*cs (along)
      obb: { cx: c.x, cz: c.z, hx, hz, cs: uz, sn: ux }, bridge: spec.name
    });
  }
  // the piers in the river, for boats, jetskis and swimmers (their tops are under the deck, so nobody up there meets them)
  for (const [z, T] of F.pierAt || []) {
    const c = toWorld(0, z), hx = half + (spec.style === 'princes' ? 2.2 : 0.3), hz = T / 2, ex = Math.abs(uz) * hx + Math.abs(ux) * hz, ez = Math.abs(ux) * hx + Math.abs(uz) * hz;
    colliders.push({ minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez, minY: WL - 3, maxY: DECK_Y - 1.2, obb: { cx: c.x, cz: c.z, hx, hz, cs: uz, sn: ux }, bridge: spec.name, pier: true });
  }
  F.colliders = colliders;
  return F;
}

export function createBridges({ scene }) {
  const group = new THREE.Group();
  group.name = 'YarraBridges';
  const C = collector();
  const frames = BRIDGES.map(frameBridge);
  const built = frames.map((F) => buildBridge(F, frames.filter((b) => b !== F), C));

  const asphalt = createRoadSurfaceMaterial();
  // where the deck's ends overlap the land deck on the banks (both at y = 0, the same world-space asphalt), the land
  // draws on top
  asphalt.polygonOffset = true;
  asphalt.polygonOffsetFactor = 1;
  asphalt.polygonOffsetUnits = 2;
  const materials = {
    asphalt,
    footpath: createSidewalkMaterial(),
    curb: createCurbMaterial(),
    stone: new THREE.MeshStandardNodeMaterial({ color: 0x4a4c4f, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide }), // the quay walls' bluestone
    iron: new THREE.MeshStandardNodeMaterial({ color: 0x5a675e, roughness: 0.55, metalness: 0.4 }), // Princes Bridge's ironwork
    steel: new THREE.MeshStandardNodeMaterial({ color: 0x66707a, roughness: 0.5, metalness: 0.45 }),
    concrete: new THREE.MeshStandardNodeMaterial({ color: 0x9a968e, roughness: 0.85, metalness: 0.0 }),
    fascia: new THREE.MeshStandardNodeMaterial({ color: 0xc4bfb4, roughness: 0.8, metalness: 0.0 }), // the precast panels and parapets
    shadow: new THREE.MeshStandardNodeMaterial({ color: 0x2c2d2f, roughness: 0.9, metalness: 0.0 }),
    globe: createParkLampGlobeMaterial()
  };
  let triangles = 0;
  for (const [key, list] of C.parts) {
    const geo = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!geo) continue;
    geo.computeBoundingSphere();
    triangles += geo.attributes.position.count / 3;
    const mesh = new THREE.Mesh(geo, materials[key]);
    mesh.name = `Bridges-${key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = key !== 'asphalt' && key !== 'footpath' && key !== 'curb' && key !== 'globe';
    group.add(mesh);
  }
  scene.add(group);

  // The ground on a bridge: the roadway at y = 0, the footpaths at kerb height for people. Over the land at the deck's
  // ends, whichever is higher of the deck and the kerb island under it (the island's footpath covers the deck's asphalt)
  function groundHeight(x, z, mode) {
    for (const b of built) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const dx = x - b.ax, dz = z - b.az;
      const s = dx * b.ux + dz * b.uz;
      const o = dx * b.uz - dz * b.ux;
      if (s < b.s0 || s > b.s1 || Math.abs(o) > b.half + 0.45) continue;
      const deck = mode === 'person' && (b.road === 0 || Math.abs(o) > b.road / 2) ? DECK_Y + FOOT_Y : DECK_Y;
      if (deck > DECK_Y) return deck;
      const blk = mode === 'person' ? blockAt(x, z) : null;
      return blk && !(blk.park > 0.6 && !blk.median) ? DECK_Y + FOOT_Y : DECK_Y;
    }
    return null;
  }

  return {
    group,
    bridges: built,
    colliders: built.flatMap((b) => b.colliders),
    groundHeight,
    stats: { meshes: group.children.length, triangles }
  };
}
