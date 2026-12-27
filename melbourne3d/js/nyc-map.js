import { PENTRIDGE_CENTRE } from './pentridge.js';
import { GEO } from './geodata.js';
import { IS_MELBOURNE } from './city.js';
import { createGps } from './gps.js';
import { FREEWAYS } from './freeway-data.js';
import { BRIDGES as YARRA_BRIDGES } from './bridges.js';
import {
  ROADS,
  BLOCKS,
  NYC_LANDMARKS,
  LANDMARK_SITES,
  ISLAND_BOUNDS,
  getIslandBoundsAtZ,
  MANHATTAN_COASTLINE,
  WATERFRONT_PIERS,
  NJ_SHORELINE_POLYGON,
  BROOKLYN_POLYGONS,
  QUEENS_POLYGONS,
  BRONX_POLYGONS,
  STATEN_ISLAND_POLYGON,
  UPPER_MANHATTAN_POLYGON,
  WESTCHESTER_POLYGON,
  NASSAU_POLYGON,
  ROOSEVELT_ISLAND_POLYGON,
  GOVERNORS_ISLAND_POLYGON,
  RANDALLS_ISLAND_POLYGON,
  LIBERTY_ISLAND_POLYGON,
  ELLIS_ISLAND_POLYGON,
  MILL_ROCK_POLYGON,
  EAST_RIVER_BRIDGES,
  OUTER_BRIDGES,
  getLocationLabel,
  isTypingInField
} from './city-config.js';

// Minimap and full-screen map drawn from the same geography and building footprints as the 3D city.
// World frame: 1 unit = 1 m, x = Manhattan-grid east, z = grid south. Both maps face grid north,
// about 29 degrees east of true north.

const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MIN_ZOOM = 0.015; // full map, pixels per metre: the whole harbour, Staten Island to the Bronx
const MAX_ZOOM = 3.0; // single lots
const RADAR_SCALE = 0.32; // radar pixels per metre on the ground (zooms out with altitude)
const GRID_BEARING = (GEO.frame && GEO.frame.bearingDeg) || 29.02; // Manhattan's grid north, degrees east of true north
// True north in the world frame (x east along the grid, z grid south): grid north turned by the grid's bearing
const NORTH = { x: -Math.sin((GRID_BEARING * Math.PI) / 180), z: -Math.cos((GRID_BEARING * Math.PI) / 180) };
// Real longitude & latitude -> world metres (the projection of tools/melbourne/osm.mjs, as melbourne-config.js fromLonLat)
function worldOfLonLat(lon, lat) {
  const { lat0 = 0, lon0 = 0 } = GEO.frame || {};
  const A = 6378137.0, E2 = 6.69437999014e-3, phi = (lat0 * Math.PI) / 180, s0 = Math.sin(phi);
  const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s0 * s0)) * Math.cos(phi);
  const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s0 * s0, 1.5));
  const t = (GRID_BEARING * Math.PI) / 180, e = (lon - lon0) * KX, n = (lat - lat0) * KY;
  return { x: e * Math.cos(t) - n * Math.sin(t), z: -(e * Math.sin(t) + n * Math.cos(t)) };
}

// Map palette, shared by the radar & the atlas (in step with css/style.css): graphite ground with the streets a shade
// lighter than the blocks they run between, muted parks & water; a taxi-yellow GPS route, white landmarks & player,
// cyan search hits and amber highways
const MAP = {
  water: '#0a1118',
  land: '#151a20',
  landEdge: '#252c35',
  islands: '#162019',
  islandsEdge: '#26392c',
  piers: '#283039',
  streets: '#363f4b', // Manhattan inside its bulkhead line: the roadway left between the blocks
  shore: '#4f5b6b',
  park: '#19301f',
  parkEdge: '#24432f',
  block: '#1c2128',
  blockEdge: '#272e37',
  lawn: '#1e3a26',
  drive: '#2c4033',
  transverse: '#22332a',
  pond: '#0f2535',
  pondEdge: '#1d3d54',
  buildings: ['#242a32', '#2b323c', '#343c48'],
  buildingEdge: '#171b21',
  landmarkFill: 'rgba(255, 255, 255, 0.06)',
  landmarkEdge: 'rgba(255, 255, 255, 0.38)',
  mainRoads: '#3a434f',
  highway: '#b27a35',
  bridge: '#c08a3e',
  route: '#ffc21a',
  search: '#5fd0ff',
  halo: 'rgba(8, 11, 15, 0.9)',
  // Melbourne: the streets drawn along their real centrelines at their real widths (the same GEO.roads the 3D streets and
  // the GPS use), the freeways (js/freeway-data.js) and the Yarra's bridges (js/bridges.js) on top
  road: '#4b5563',
  roadMajor: '#5a6574',
  freewayCase: '#1a1208',
  freeway: '#d08a32',
  freewayLink: '#b8792e',
  tunnel: 'rgba(208, 138, 50, 0.55)',
  bridgeDeck: '#6b7686',
  footbridge: '#8d97a5'
};

// Landmarks modelled by landmarks.js on their real OpenStreetMap lots (outlined in amber)
const MODELLED_LANDMARKS = IS_MELBOURNE ? [
  'Flinders Street Station', 'Federation Square', 'Eureka Tower', "St Paul's Cathedral", 'Melbourne Town Hall', 'State Library Victoria',
  'Parliament House', 'Royal Exhibition Building', 'Melbourne Cricket Ground', 'Southern Cross Station', 'Queen Victoria Market',
  'Arts Centre Melbourne', 'Crown Melbourne', 'Marvel Stadium', 'Shrine of Remembrance'
] : [
  'Empire State Building', 'Chrysler Building', 'One Vanderbilt', 'Grand Central Terminal', 'MetLife Building',
  'Stephen A. Schwarzman Building', 'One Times Square', '30 Rockefeller Plaza', 'Citigroup Center', 'Seagram Building',
  'Flatiron Building', 'One World Trade Center', 'New York Stock Exchange'
];

// Borough (0), waterway (1) & neighbourhood (2) names at their real places (world metres)
const AREA_LABELS = IS_MELBOURNE ? [
  ['MELBOURNE', -240, -230, 0],
  ['YARRA RIVER', 200, 500, 1], ['YARRA RIVER', 980, 1700, 1], ['VICTORIA HARBOUR', -2450, -150, 1], ['MOONEE PONDS CREEK', -2500, -1900, 1],
  ['SOUTHBANK', -450, 760, 2], ['DOCKLANDS', -1850, -450, 2], ['CARLTON', 150, -1350, 2], ['PARKVILLE', 420, -2700, 2], ['FITZROY', 1150, -1500, 2],
  ['EAST MELBOURNE', 1250, -350, 2], ['NORTH MELBOURNE', -1300, -1350, 2], ['SOUTH MELBOURNE', -1500, 1700, 2],
  ['KINGS DOMAIN', 300, 1500, 2], ['PILLARS OF WISDOM', 519, 1142, 2], ['YARRA PARK', 1300, 750, 2], ['SOUTH WHARF', -1350, 650, 2], ['WEST MELBOURNE', -2000, -1100, 2],
  ['ALBERT PARK', -1000, 3000, 2], ['ALBERT PARK LAKE', -650, 3650, 1], ['MIDDLE PARK', -2000, 3500, 2], ['ST KILDA', -300, 5400, 2],
  ['PORT MELBOURNE', -3300, 1900, 2], ['ST KILDA ROAD', -60, 3300, 2],
  // the west (the map reaches Spotswood): placed by their real longitude and latitude
  ...[['FOOTSCRAY', 144.8995, -37.7995, 2], ['SEDDON', 144.8905, -37.8075, 2], ['YARRAVILLE', 144.892, -37.816, 2],
    ['SPOTSWOOD', 144.886, -37.83, 2], ['COODE ISLAND', 144.913, -37.8155, 2], ['FISHERMANS BEND', 144.917, -37.829, 2],
    ['MARIBYRNONG RIVER', 144.9055, -37.8085, 1], ['HOBSONS BAY', 144.903, -37.848, 1], ['PORT PHILLIP BAY', 144.94, -37.862, 1]
  ].map(([t, lon, lat, k]) => { const p = worldOfLonLat(lon, lat); return [t, Math.round(p.x), Math.round(p.z), k]; })
] : [
  ['MANHATTAN', 120, -1500, 0], ['NEW JERSEY', -7000, 2000, 0], ['BROOKLYN', 7850, 8780, 0], ['QUEENS', 8810, -1680, 0],
  ['THE BRONX', 1010, -9640, 0], ['STATEN ISLAND', -1800, 19220, 0],
  ['HUDSON RIVER', -2680, -300, 1], ['HUDSON RIVER', -2650, -5600, 1], ['EAST RIVER', 1700, 800, 1],
  ['HARLEM RIVER', 220, -7930, 1], ['UPPER NEW YORK BAY', 130, 10530, 1],
  ['HARLEM', -320, -6750, 2], ['MORNINGSIDE HEIGHTS', -1600, -6160, 2], ['EAST HARLEM', 830, -5820, 2],
  ['UPPER WEST SIDE', -1410, -3070, 2], ['CENTRAL PARK', -430, -3280, 2], ['UPPER EAST SIDE', 590, -2680, 2],
  ['ROOSEVELT ISLAND', 1810, -2030, 2], ["HELL'S KITCHEN", -1350, -590, 2], ['MIDTOWN', 100, -500, 2],
  ['MURRAY HILL', 680, 330, 2], ['HUDSON YARDS', -1510, 770, 2], ['CHELSEA', -1030, 1650, 2],
  ['FLATIRON · GRAMERCY', 330, 1660, 2], ['GREENWICH VILLAGE', -540, 2830, 2], ['EAST VILLAGE', 1250, 2800, 2],
  ['SOHO', 200, 3560, 2], ['LOWER EAST SIDE', 1690, 3760, 2], ['TRIBECA', -140, 4460, 2], ['CHINATOWN', 850, 4420, 2],
  ['BATTERY PARK CITY', -370, 5540, 2], ['FINANCIAL DISTRICT', 455, 5715, 2], ['GOVERNORS ISLAND', 795, 7685, 2],
  ['LIBERTY ISLAND', -1234, 8849, 2], ['ELLIS ISLAND', -1427, 7648, 2], ["RANDALL'S ISLAND", 2268, -6301, 2],
  ['WASHINGTON HEIGHTS', -1690, -10270, 2], ['DOWNTOWN BROOKLYN', 2570, 6280, 2], ['WILLIAMSBURG', 3670, 2980, 2],
  ['GREENPOINT', 3305, 1277, 2], ['LONG ISLAND CITY', 2865, -473, 2], ['ASTORIA', 3345, -3699, 2],
  ['HOBOKEN', -3293, 3032, 2], ['JERSEY CITY', -2671, 6014, 2], ['WEEHAWKEN', -3670, 193, 2], ['FORT LEE', -4456, -9911, 2],
  ['RED HOOK', 2005, 8855, 2], ['BAYONNE', -5284, 13699, 2]
];

// Shorter map names for a few real street names
const LABEL_ALIAS = { 'Franklin D Roosevelt Dr': 'FDR Drive', 'Battery Park Underpass': 'Battery Underpass' };

// ---------------------------------------------------------------------------------------------------------------------
// World-space vector layers: built once into Path2D objects (world metres) and drawn through a canvas transform
// ---------------------------------------------------------------------------------------------------------------------

// Point accessors for rings / polylines given as [{x, z}, ...] or flat [x0, z0, x1, z1, ...]
function accessor(pts) {
  const flat = typeof pts[0] === 'number';
  return {
    n: flat ? pts.length >> 1 : pts.length,
    X: flat ? (i) => pts[2 * i] : (i) => pts[i].x,
    Z: flat ? (i) => pts[2 * i + 1] : (i) => pts[i].z
  };
}

function boundsOf(pts) {
  const { n, X, Z } = accessor(pts);
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < n; i++) {
    const x = X(i);
    const z = Z(i);
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (z < b.minZ) b.minZ = z;
    if (z > b.maxZ) b.maxZ = z;
  }
  return b;
}

// Match Path2D.rect winding so overlapping outlines unite; reverse courtyard holes.
function addRing(path, pts, hole = false) {
  if (!pts || pts.length < 3) return;
  const { n, X, Z } = accessor(pts);
  if (n < 3) return;
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += X(j) * Z(i) - X(i) * Z(j);
  if ((a >= 0) !== hole) {
    path.moveTo(X(0), Z(0));
    for (let i = 1; i < n; i++) path.lineTo(X(i), Z(i));
  } else {
    path.moveTo(X(n - 1), Z(n - 1));
    for (let i = n - 2; i >= 0; i--) path.lineTo(X(i), Z(i));
  }
  path.closePath();
}

function addLine(path, pts) {
  if (!pts || pts.length < 2) return;
  const { n, X, Z } = accessor(pts);
  path.moveTo(X(0), Z(0));
  for (let i = 1; i < n; i++) path.lineTo(X(i), Z(i));
}

/**
 * A vector layer split into square tiles of Path2D, so a view only rasterizes the tiles it overlaps. Every item goes
 * to the tile holding its centre; a tile's bounds grow to cover its items.
 */
class TiledLayer {
  constructor(size = 500) {
    this.size = size;
    this.tiles = new Map();
  }

  pathFor(b) {
    const ix = Math.floor((b.minX + b.maxX) * 0.5 / this.size);
    const iz = Math.floor((b.minZ + b.maxZ) * 0.5 / this.size);
    const key = `${ix},${iz}`;
    let t = this.tiles.get(key);
    if (!t) {
      t = { path: new Path2D(), minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
      this.tiles.set(key, t);
    } else {
      t.minX = Math.min(t.minX, b.minX);
      t.maxX = Math.max(t.maxX, b.maxX);
      t.minZ = Math.min(t.minZ, b.minZ);
      t.maxZ = Math.max(t.maxZ, b.maxZ);
    }
    return t.path;
  }

  ring(pts, holes = []) {
    if (!pts || pts.length < 3) return;
    const path = this.pathFor(boundsOf(pts));
    addRing(path, pts);
    for (const hole of holes) addRing(path, hole, true);
  }

  line(pts) {
    if (pts && pts.length > 1) addLine(this.pathFor(boundsOf(pts)), pts);
  }

  /** Calls fn(path) for every tile overlapping the view */
  each(v, fn) {
    for (const t of this.tiles.values()) {
      if (t.maxX < v.minX || t.minX > v.maxX || t.maxZ < v.minZ || t.minZ > v.maxZ) continue;
      fn(t.path);
    }
  }
}

let LAYERS = null;
function mapLayers() {
  if (LAYERS) return LAYERS;
  const L = {};
  const rings = (list) => list.filter((p) => p && p.length > 2);

  // Land around the harbour: New Jersey, Brooklyn, Queens, the Bronx, Staten Island and Upper Manhattan (outlined), the
  // horizon fillers beyond the city line (not outlined); the East River & harbour islands
  L.land = new Path2D();
  for (const ring of rings([NJ_SHORELINE_POLYGON, ...(BROOKLYN_POLYGONS || []), ...(QUEENS_POLYGONS || []), ...(BRONX_POLYGONS || []),
    STATEN_ISLAND_POLYGON, UPPER_MANHATTAN_POLYGON])) addRing(L.land, ring);
  L.fillers = new Path2D();
  for (const ring of rings([WESTCHESTER_POLYGON, NASSAU_POLYGON])) addRing(L.fillers, ring);
  L.islands = new Path2D();
  for (const ring of rings([RANDALLS_ISLAND_POLYGON, ROOSEVELT_ISLAND_POLYGON, GOVERNORS_ISLAND_POLYGON, LIBERTY_ISLAND_POLYGON,
    ELLIS_ISLAND_POLYGON, MILL_ROCK_POLYGON])) addRing(L.islands, ring);

  // Melbourne: the land exactly as the 3D ground has it (js/city-grid.js, js/water.js): GEO.landOuter (the coast, with
  // Port Phillip Bay outside it) with every water outline cut out of it (GEO.waterOutlines: the Yarra, Victoria Harbour,
  // the Maribyrnong, the docks and the lakes as rendered, not OSM's raw pieces, which sit metres off the quays)
  L.water = new Path2D();
  L.melbLand = null;
  if (IS_MELBOURNE && GEO.landOuter) {
    const flatRing = (path, r) => { if (r && r.length > 5) { path.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) path.lineTo(r[i], r[i + 1]); path.closePath(); } };
    L.melbLand = new Path2D();
    flatRing(L.melbLand, GEO.landOuter);
    for (const r of GEO.waterOutlines || []) { flatRing(L.melbLand, r); flatRing(L.water, r); }
  } else {
    for (const w of GEO.water || []) for (const r of w.rings || []) {
      const pts = [];
      for (let i = 0; i < r.length; i += 2) pts.push({ x: r[i], z: r[i + 1] });
      if (pts.length > 2) addRing(L.water, pts);
    }
  }

  // Melbourne's streets along their centrelines at their widths (by width, one stroke each), the freeways (elevated and
  // at grade solid, tunnels dashed) and the Yarra's road and foot bridges
  L.roads = null;
  L.freeways = [];
  L.bridgeDecks = [];
  if (IS_MELBOURNE) {
    L.roads = new Map();
    for (const r of ROADS) {
      if (!r.pts || r.pts.length < 2) continue;
      const w = Math.max(4, Math.round((r.w || 8) / 2) * 2);
      const major = !!r.highway || w >= 15; // arterials (OSM trunk & primary: Kings Way, Punt Rd, St Kilda Rd ...) and wide roads
      const key = `${major ? 1 : 0}|${String(w).padStart(3, '0')}`;
      let e = L.roads.get(key);
      if (!e) L.roads.set(key, (e = { w, major, layer: new TiledLayer(1000) }));
      e.layer.line(r.pts);
    }
    // minor roads first, then the arterials over them, narrowest first
    L.roads = [...L.roads.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, e]) => e);
    for (const way of (FREEWAYS && FREEWAYS.ways) || []) {
      const [, kind, width, , flat] = way;
      if (!flat || flat.length < 8) continue;
      // split into runs above ground (or at it) and in tunnels (covered, or deep in a cutting)
      let run = null, runTunnel = null;
      const flush = () => { if (run && run.pts.length > 1) L.freeways.push(run); };
      for (let i = 0; i < flat.length; i += 4) {
        const tunnel = flat[i + 3] > 0 || flat[i + 2] < -3;
        const pt = { x: flat[i], z: flat[i + 1] };
        if (tunnel !== runTunnel) {
          const last = run && run.pts[run.pts.length - 1];
          flush();
          run = { pts: last ? [last] : [], tunnel, link: kind === 1, width: width || 12 };
          runTunnel = tunnel;
        }
        run.pts.push(pt);
      }
      flush();
    }
    for (const f of L.freeways) { f.path = new Path2D(); addLine(f.path, f.pts); Object.assign(f, boundsOf(f.pts)); delete f.pts; }
    for (const br of YARRA_BRIDGES || []) {
      const path = new Path2D();
      path.moveTo(br.a[0], br.a[1]);
      path.lineTo(br.b[0], br.b[1]);
      L.bridgeDecks.push({ path, width: (br.road || 0) + 2 * (br.foot || 0), foot: !br.road });
    }
  }

  // Manhattan inside its bulkhead line, and its piers
  L.manhattan = new Path2D();
  addRing(L.manhattan, MANHATTAN_COASTLINE);
  L.piers = new Path2D();
  for (const p of WATERFRONT_PIERS) if (p.ring) addRing(L.piers, p.ring);

  // Parkland (NYC Parks properties), the curb islands (blocks: raised sidewalks & lots) and the park blocks, exactly
  // as city-grid.js / buildings.js treat them
  L.parkLand = new TiledLayer();
  for (const park of GEO.parks || []) for (const ring of park.rings || []) L.parkLand.ring(ring);
  L.blocks = new TiledLayer();
  L.parkBlocks = new TiledLayer();
  for (const b of BLOCKS) (b.park > 0.6 && !b.median ? L.parkBlocks : L.blocks).ring(b.poly);

  // Central Park: meadows, water bodies, the drives and the sunken transverse roads
  const cp = GEO.centralPark || {};
  L.cpBounds = cp.bounds || null;
  L.cpLawns = new Path2D();
  for (const l of cp.lawns || []) addRing(L.cpLawns, l.ring);
  L.cpWater = new Path2D();
  for (const w of cp.water || []) addRing(L.cpWater, w.ring);
  L.cpDrives = new Path2D();
  L.cpTransverses = new Path2D();
  for (const d of cp.drives || []) addLine(d.transverse ? L.cpTransverses : L.cpDrives, d.pts);

  // Street network at low zoom (avenues & wide streets, once the gaps between blocks are under a pixel) and the shore
  // highways (FDR Drive, West St / West Side Hwy, Harlem River Dr, Henry Hudson Pkwy)
  L.mainRoads = new TiledLayer(1000);
  L.highways = new Path2D();
  for (const r of ROADS) {
    if (r.highway) {
      if (!/Underpass|Tunnel/.test(r.name)) addLine(L.highways, r.pts);
    } else if (r.w >= 15) L.mainRoads.line(r.pts);
  }

  // Landmark lots
  L.landmarks = new Path2D();
  for (const name of MODELLED_LANDMARKS) {
    const s = LANDMARK_SITES[name];
    if (s && s.ring) addRing(L.landmarks, s.ring);
  }

  // Pentridge Prison (js/pentridge.js; no real lot here): its walls, D Division, the laundry, and the gravel drive to Poplar Road
  if (IS_MELBOURNE) {
    const { x, z } = PENTRIDGE_CENTRE, box = (x0, x1, z0, z1) => { const p = new Path2D(); p.rect(x + x0, z + z0, x1 - x0, z1 - z0); return p; };
    L.prison = { walls: box(-38, 38, -32, 32), blocks: [box(-32, -18, -27, 9), box(12, 28, 2, 20), box(-16.5, 0.5, 28, 37)], drive: new Path2D() };
    L.prison.drive.moveTo(x - 66, z + 40.5); L.prison.drive.lineTo(x + 44.5, z + 40.5); L.prison.drive.lineTo(x + 44.5, z + 2);
  }

  // Bridges, Manhattan landing to the far landing, deck width to scale
  L.bridges = [...EAST_RIVER_BRIDGES, ...OUTER_BRIDGES].map((br) => {
    const path = new Path2D();
    path.moveTo(br.a.x, br.a.z);
    path.lineTo(br.b.x, br.b.z);
    return { path, width: br.width || 25 };
  });

  LAYERS = L;
  return L;
}

// Building footprints as generated by buildings.js, by height: up to 45 m, 95 m, taller
let FOOTPRINTS = null;
function footprintLayers(all) {
  if (!all || !all.length) return null;
  if (FOOTPRINTS && FOOTPRINTS.src === all && FOOTPRINTS.n === all.length) return FOOTPRINTS;
  const tones = [new TiledLayer(), new TiledLayer(), new TiledLayer()];
  for (const blk of all) {
    for (const f of blk.footprints || []) {
      const layer = tones[f.h > 95 ? 2 : f.h > 45 ? 1 : 0];
      layer.ring(f.pts, f.holes);
    }
  }
  FOOTPRINTS = { src: all, n: all.length, tones, version: FOOTPRINTS ? FOOTPRINTS.version + 1 : 1 };
  return FOOTPRINTS;
}

// Street name labels: anchors every ~260 m along each straight run of a real centreline (fixed in the world, so labels
// never slide while the map pans), with the direction of the street there (never upside down: vertical names read
// upwards)
const ROAD_LABELS = [];
for (const r of ROADS) {
  const text = LABEL_ALIAS[r.name] || r.name;
  if (!text || /^Unnamed/.test(text)) continue;
  const anchors = [];
  const pts = r.pts;
  for (let i = 0; i + 1 < pts.length;) {
    // the straight run from pts[i]: consecutive segments within ~5° of its first one (the CSCL has a vertex at every
    // intersection, so an avenue is a chain of 80 m blocks)
    const a = pts[i];
    const dir = Math.atan2(pts[i + 1].z - a.z, pts[i + 1].x - a.x);
    let j = i + 1;
    while (j + 1 < pts.length) {
      const d = Math.atan2(pts[j + 1].z - pts[j].z, pts[j + 1].x - pts[j].x);
      let turn = Math.abs(d - dir);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (turn > 0.09) break;
      j++;
    }
    const c = pts[j];
    i = j;
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    if (len < 20) continue;
    let ang = Math.atan2(c.z - a.z, c.x - a.x);
    if (ang >= Math.PI * 0.5 - 0.01) ang -= Math.PI;
    else if (ang < -Math.PI * 0.5 - 0.01) ang += Math.PI;
    const k = Math.max(1, Math.round(len / 260));
    for (let m = 0; m < k; m++) {
      const t = (m + 0.5) / k;
      anchors.push({ x: a.x + (c.x - a.x) * t, z: a.z + (c.z - a.z) * t, ang, len: len / k });
    }
  }
  if (!anchors.length) continue;
  ROAD_LABELS.push({
    text,
    lower: text.toLowerCase(),
    raw: r.name.toLowerCase(),
    road: r,
    major: r.highway || r.w >= 15,
    highway: r.highway,
    anchors,
    ...boundsOf(r.pts)
  });
}
const ROAD_NAME_COUNT = new Set(ROAD_LABELS.map((l) => l.text)).size;

/** A map viewport: centre (cx, cz) in world metres, s pixels per metre, w x h CSS pixels on a canvas of pixel ratio dpr */
class MapView {
  constructor(cx, cz, s, w, h, dpr = 1) {
    this.cx = cx;
    this.cz = cz;
    this.s = s;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.minX = cx - w / (2 * s);
    this.maxX = cx + w / (2 * s);
    this.minZ = cz - h / (2 * s);
    this.maxZ = cz + h / (2 * s);
  }

  /** Canvas transform for world metres */
  world(ctx) {
    const { s, dpr } = this;
    ctx.setTransform(s * dpr, 0, 0, s * dpr, dpr * (this.w * 0.5 - this.cx * s), dpr * (this.h * 0.5 - this.cz * s));
  }

  /** Canvas transform for CSS pixels from the canvas centre (what toX / toY return) */
  screen(ctx) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, this.dpr * this.w * 0.5, this.dpr * this.h * 0.5);
  }

  toX(x) {
    return (x - this.cx) * this.s;
  }

  toY(z) {
    return (z - this.cz) * this.s;
  }

  sees(b) {
    return b && b.maxX >= this.minX && b.minX <= this.maxX && b.maxZ >= this.minZ && b.minZ <= this.maxZ;
  }
}

// Player heading arrow at the (already rotated) origin: white, on a dark halo
function drawPlayerArrow(ctx, tipY, halfWidth, tailY) {
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(halfWidth, tailY);
  ctx.lineTo(0, tailY * 0.45);
  ctx.lineTo(-halfWidth, tailY);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP.halo;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
}

// GPS route: a taxi-yellow line on a dark casing along the road graph's points (js/gps.js; pts are [x, y] canvas pixels),
// with a dashed link from the player (x0, y0) to its start and from its end to the target (x1, y1)
function drawRoute(ctx, x0, y0, pts, x1, y1, width) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const trace = (list) => {
    ctx.beginPath();
    ctx.moveTo(list[0][0], list[0][1]);
    for (let k = 1; k < list.length; k++) ctx.lineTo(list[k][0], list[k][1]);
  };
  const full = pts.length ? [[x0, y0], ...pts, [x1, y1]] : [[x0, y0], [x1, y1]];
  if (pts.length > 1) {
    trace(pts);
    ctx.strokeStyle = MAP.halo;
    ctx.lineWidth = width + 3;
    ctx.stroke();
    ctx.strokeStyle = MAP.route;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = MAP.route;
  ctx.lineWidth = Math.max(1.5, width - 1);
  if (pts.length) {
    trace([full[0], full[1]]);
    ctx.stroke();
    trace([full[full.length - 2], full[full.length - 1]]);
    ctx.stroke();
  } else {
    trace(full);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

// An arrow on the radar's edge pointing at an off-radar target (x, y: its offset from the centre, in pixels)
function drawEdgeArrow(ctx, x, y, w, h, margin) {
  const k = Math.min((w * 0.5 - margin) / (Math.abs(x) || 1e-6), (h * 0.5 - margin) / (Math.abs(y) || 1e-6));
  ctx.save();
  ctx.translate(x * k, y * k);
  ctx.rotate(Math.atan2(y, x));
  ctx.beginPath();
  ctx.moveTo(7, 0);
  ctx.lineTo(-5, 6);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-5, -6);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP.halo;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = MAP.route;
  ctx.fill();
  ctx.restore();
}

// The point where the ray from the player's point (the origin) towards (x, y) meets a box (l, r, t, b: its sides from
// the origin) inset by margin; (x, y) itself when that is inside
function clampToBox(x, y, box, margin) {
  const l = box.l + margin, r = box.r - margin, t = box.t + margin, b = box.b - margin;
  let k = 1;
  if (x > r) k = Math.min(k, r / x);
  if (x < l) k = Math.min(k, l / x);
  if (y > b) k = Math.min(k, b / y);
  if (y < t) k = Math.min(k, t / y);
  return [x * k, y * k];
}

// An arrow on the radar's rim pointing at an off-radar target (x, y: its offset from the player's point, in pixels)
function drawEdgeArrowBox(ctx, x, y, box, margin, color) {
  const [ex, ey] = clampToBox(x, y, box, margin);
  ctx.save();
  ctx.translate(ex, ey);
  ctx.rotate(Math.atan2(y, x));
  ctx.beginPath();
  ctx.moveTo(7, 0);
  ctx.lineTo(-5, 6);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-5, -6);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP.halo;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

// Blip colours by kind (a blip's own `color` wins)
const BLIP_COLORS = { enemy: '#e8413c', rival: '#ff3b30', target: '#e8413c', mission: '#ffc21a', friend: '#3f8cff', pickup: '#43c463', police: '#e8413c' };

// A blip: a coloured disc on a dark halo (police flash red and blue), with an optional letter in it
function drawBlip(ctx, x, y, b, now, k) {
  const r = (b.size || (b.kind === 'rival' ? 5.5 : 4.5)) * k;
  let color = b.color || BLIP_COLORS[b.kind] || '#e8413c';
  if (b.kind === 'police' && !b.color) color = Math.floor(now / 250) % 2 ? '#e8413c' : '#3f7dff';
  ctx.fillStyle = MAP.halo;
  ctx.beginPath();
  ctx.arc(x, y, r + 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (b.kind === 'rival' || b.ring) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
  if (b.icon && r >= 4.5) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(r * 1.35)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(b.icon).slice(0, 1), x, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }
}

// The police search circle (a blip with a world `radius`): a dashed ring that flashes red and blue, with a faint fill
function drawSearchCircle(ctx, x, y, r, now) {
  if (!(r > 2)) return;
  const flash = Math.floor(now / 400) % 2;
  ctx.save();
  ctx.fillStyle = 'rgba(80, 120, 255, 0.10)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.setLineDash([10, 7]);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = flash ? 'rgba(232, 65, 60, 0.95)' : 'rgba(80, 140, 255, 0.95)';
  ctx.stroke();
  ctx.restore();
}

// A helipad: a white H on a blue disc
function drawHelipadIcon(ctx, x, y, r) {
  ctx.fillStyle = MAP.halo;
  ctx.beginPath();
  ctx.arc(x, y, r + 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2f7de1';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.4, r * 0.28);
  ctx.lineCap = 'butt';
  const q = r * 0.5;
  ctx.beginPath();
  ctx.moveTo(x - q, y - q); ctx.lineTo(x - q, y + q);
  ctx.moveTo(x + q, y - q); ctx.lineTo(x + q, y + q);
  ctx.moveTo(x - q, y); ctx.lineTo(x + q, y);
  ctx.stroke();
}

// The airport: a white plane on a blue disc (js/airport.js)
function drawPlaneIcon(ctx, x, y, r) {
  ctx.fillStyle = MAP.halo;
  ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2f7de1';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  const s = r * 0.1;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  [[0, -8], [1.2, -6], [1.2, -2], [7.5, 2.4], [7.5, 4], [1.2, 2], [1, 5.4], [3, 7], [3, 8], [0, 7.2]].forEach(([a, b], i) => (i ? ctx.lineTo(x + a * s, y + b * s) : ctx.moveTo(x + a * s, y + b * s)));
  [[-3, 8], [-3, 7], [-1, 5.4], [-1.2, 2], [-7.5, 4], [-7.5, 2.4], [-1.2, -2], [-1.2, -6]].forEach(([a, b]) => ctx.lineTo(x + a * s, y + b * s));
  ctx.closePath(); ctx.fill();
}

// The balloon you can ride: a red one on a white disc (js/balloon-ride.js)
function drawBalloonIcon(ctx, x, y, r) {
  ctx.fillStyle = MAP.halo;
  ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d8322b';
  ctx.beginPath(); ctx.arc(x, y - r * 0.2, r * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(x - r * 0.18, y + r * 0.45, r * 0.36, r * 0.3);
}
const ICONS = { plane: drawPlaneIcon, balloon: drawBalloonIcon };

// Waypoint: a taxi-yellow target
function drawWaypoint(ctx, x, y, r) {
  ctx.fillStyle = MAP.halo;
  ctx.beginPath();
  ctx.arc(x, y, r + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = MAP.route;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = MAP.halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
}

const overlaps = (boxes, b) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);

class NYCMapSystem {
  constructor({ controllerManager, cameraSystem, allBlocks = [], onTeleport, onToggle, trafficSystem = null }) {
    this.trafficSystem = trafficSystem;
    this.gps = null; // the router over the road graph, built on first use (js/gps.js)
    this.route = null; // { pts, length, found, key, x, z, at }: the GPS route to the waypoint, recomputed as the player moves
    this.extraIcons = []; // { x, z }: helipad pins on the radar and the full map
    this.blips = new Map(); // id -> { x, z, kind, ... }: addBlip / updateBlip / removeBlip
    this.blipSources = new Set(); // functions giving live blips (the police cars, js/main.js)
    this.blipSeq = 0;
    this.miniRot = 0;
    this.controllerManager = controllerManager;
    this.cameraSystem = cameraSystem;
    this.allBlocks = allBlocks;
    this.onTeleport = onTeleport;
    this.onToggle = onToggle;

    this.miniCanvas = document.getElementById('minimap-canvas');
    this.miniCtx = this.miniCanvas ? this.miniCanvas.getContext('2d') : null;
    this.elMiniStreet = document.getElementById('minimap-street-label');
    this.miniStreetText = '';
    this.miniScale = RADAR_SCALE;
    this.miniCache = null; // { canvas, cx, cz, s, version }: the radar's ground layers, twice the radar's size
    const elCounts = document.getElementById('fullmap-counts');
    if (elCounts) elCounts.textContent = `${ROAD_NAME_COUNT} streets · ${BLOCKS.length.toLocaleString('en-US')} blocks`;

    // The map is drawn grid north up; the compass needle points to true north, 29° to its left
    const needle = document.getElementById('map-compass-needle');
    if (needle) needle.setAttribute('transform', `rotate(${-GRID_BEARING} 22 22)`);

    this.modal = document.getElementById('fullmap-modal');
    this.fullCanvas = document.getElementById('fullmap-canvas');
    this.fullCanvasWrap = document.getElementById('fullmap-canvas-wrap');
    this.fullCtx = this.fullCanvas ? this.fullCanvas.getContext('2d') : null;
    this.fullDpr = 1;
    this.fullStatic = null; // the full map's ground layers & labels for the current view
    this.fullStaticKey = '';
    this.elHoverInfo = document.getElementById('fullmap-hover-info');
    this.elPlayerInfo = document.getElementById('fullmap-player-info');
    this.elSearchInput = document.getElementById('fullmap-search');
    if (this.elSearchInput) this.elSearchInput.placeholder = `Search ${ROAD_NAME_COUNT} streets & landmarks…`;

    this.isFullMapOpen = false;
    // Full map viewport state (world metres; zoom in CSS pixels per metre)
    this.viewCenterX = 0;
    this.viewCenterZ = 0;
    this.viewZoom = 0.22;
    this.isPanning = false;
    this.panPointerId = null;
    this.panStart = { x: 0, y: 0, cx: 0, cz: 0 };
    this.dragMoved = false;

    this.searchHighlight = '';
    this.searchPath = null;
    this.textWidths = new Map();
    // No waypoint until a job or the player sets one (it used to start at Times Square, which in Melbourne is the map's origin)
    this.waypoint = null;

    // Street names measured before the web font arrived would be spaced for the fallback font: measure & draw again
    if (document.fonts) {
      document.fonts.ready.then(() => {
        this.textWidths.clear();
        this.miniCache = null;
        this.fullStaticKey = '';
      });
    }

    this.initEvents();
  }

  initEvents() {
    const closeBtn = document.getElementById('close-fullmap-btn');
    const miniCard = document.getElementById('minimap-card');
    const zoomInBtn = document.getElementById('map-zoom-in');
    const zoomOutBtn = document.getElementById('map-zoom-out');
    const centerPlayerBtn = document.getElementById('map-center-player');
    const fullIslandBtn = document.getElementById('map-view-all');

    if (miniCard) {
      miniCard.addEventListener('click', () => this.toggleFullMap(true));
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => this.toggleFullMap(false));
    }

    if (zoomInBtn) {
      zoomInBtn.addEventListener('click', () => {
        this.viewZoom = Math.min(MAX_ZOOM, this.viewZoom * 1.45);
        this.renderFullMap();
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener('click', () => {
        this.viewZoom = Math.max(MIN_ZOOM, this.viewZoom / 1.45);
        this.renderFullMap();
      });
    }
    if (centerPlayerBtn) {
      centerPlayerBtn.addEventListener('click', () => {
        const ent = this.controllerManager.getActiveEntity();
        this.viewCenterX = ent.position.x;
        this.viewCenterZ = ent.position.z;
        this.viewZoom = 0.9; // Street-by-street detail zoom
        this.renderFullMap();
      });
    }
    if (fullIslandBtn) {
      fullIslandBtn.addEventListener('click', () => {
        // Fits all of Manhattan, from the Harlem River to the Battery
        const b = ISLAND_BOUNDS;
        const { w, h } = this.fullSize();
        this.viewCenterX = (b.minX + b.maxX) * 0.5;
        this.viewCenterZ = (b.minZ + b.maxZ) * 0.5;
        this.viewZoom = Math.max(MIN_ZOOM, Math.min(w / ((b.maxX - b.minX) * 1.15), h / ((b.maxZ - b.minZ) * 1.06)));
        this.renderFullMap();
      });
    }

    if (this.elSearchInput) {
      this.elSearchInput.addEventListener('input', () => this.search(this.elSearchInput.value));
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.isFullMapOpen) {
        this.toggleFullMap(false);
      } else if (e.code === 'KeyM' && !isTypingInField(e)) {
        this.toggleFullMap(!this.isFullMapOpen);
      }
    });

    if (this.fullCanvas) {
      this.fullCanvas.style.touchAction = 'none';
      this.fullCanvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !this.isFullMapOpen || this.panPointerId !== null) return;
        e.preventDefault();
        this.panPointerId = e.pointerId;
        this.fullCanvas.setPointerCapture(e.pointerId);
        this.isPanning = true;
        this.dragMoved = false;
        this.panStart.x = e.clientX;
        this.panStart.y = e.clientY;
        this.panStart.cx = this.viewCenterX;
        this.panStart.cz = this.viewCenterZ;
        if (this.fullCanvasWrap) this.fullCanvasWrap.classList.add('is-panning');
      });

      this.fullCanvas.addEventListener('pointermove', (e) => {
        if (!this.isFullMapOpen || !this.fullCanvas) return;
        if (this.isPanning ? e.pointerId !== this.panPointerId : e.pointerType !== 'mouse') return;
        const rect = this.fullCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        if (this.isPanning) {
          e.preventDefault();
          const dx = e.clientX - this.panStart.x;
          const dy = e.clientY - this.panStart.y;
          if (Math.hypot(dx, dy) > 5) this.dragMoved = true;
          this.viewCenterX = this.panStart.cx - dx / this.viewZoom;
          this.viewCenterZ = this.panStart.cz - dy / this.viewZoom;
          this.renderFullMap();
          return;
        }

        if (mx >= 0 && mx <= rect.width && my >= 0 && my <= rect.height) {
          const wPos = this.screenToWorld(mx, my, rect.width, rect.height);
          if (this.elHoverInfo) {
            this.elHoverInfo.textContent = `${getLocationLabel(wPos.x, wPos.z)} · Click to set your waypoint`;
          }
        }
      });

      this.fullCanvas.addEventListener('pointerup', (e) => {
        if (e.pointerId !== this.panPointerId) return;
        const clicked = !this.dragMoved && Math.hypot(e.clientX - this.panStart.x, e.clientY - this.panStart.y) <= 5;
        this.cancelPan();
        if (clicked && this.isFullMapOpen && this.fullCanvas) {
          const rect = this.fullCanvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          if (mx >= 0 && mx <= rect.width && my >= 0 && my <= rect.height) {
            const wPos = this.clampToManhattan(this.screenToWorld(mx, my, rect.width, rect.height));
            const old = this.waypoint;
            if (old && Math.hypot(old.x - wPos.x, old.z - wPos.z) * this.viewZoom < 16) { this.onPick?.(old, true); return; } // (a click on the waypoint)
            this.waypoint = {
              x: wPos.x,
              z: wPos.z,
              name: getLocationLabel(wPos.x, wPos.z),
              custom: true, back: old?.custom ? old.back : old // (the player's own: the job's marker comes back once they are there)
            };
            // the waypoint (and the GPS route to it) is set: js/auto-drive.js asks whether to drive or skip there
            if (this.onPick) this.onPick(this.waypoint, false);
            else if (this.onTeleport && !e.shiftKey) this.onTeleport(wPos.x, wPos.z);
            this.renderFullMap();
          }
        }
      });
      for (const type of ['pointercancel', 'lostpointercapture']) {
        this.fullCanvas.addEventListener(type, (e) => {
          if (e.pointerId === this.panPointerId) this.cancelPan();
        });
      }
      window.addEventListener('blur', () => this.cancelPan());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.cancelPan();
      });

      // Wheel zoom about the cursor (the place under it stays put)
      this.fullCanvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = this.fullCanvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const before = this.screenToWorld(mx, my, rect.width, rect.height);
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        this.viewZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.viewZoom * factor));
        this.viewCenterX = before.x - (mx - rect.width * 0.5) / this.viewZoom;
        this.viewCenterZ = before.z - (my - rect.height * 0.5) / this.viewZoom;
        this.renderFullMap();
      }, { passive: false });
    }
  }

  /**
   * Street / landmark search: highlights every stretch of the matching streets and frames them (or flies to the
   * matching landmark)
   */
  search(text) {
    const q = String(text || '').trim().toLowerCase();
    this.searchHighlight = q;
    this.searchPath = null;
    if (q.length > 0) {
      const lmMatch = NYC_LANDMARKS.find((l) => l.name.toLowerCase().includes(q) || l.short.toLowerCase().includes(q));
      const roads = ROAD_LABELS.filter((l) => l.lower.includes(q) || l.raw.includes(q));
      if (roads.length) {
        this.searchPath = new Path2D();
        const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
        for (const l of roads) {
          addLine(this.searchPath, l.road.pts);
          b.minX = Math.min(b.minX, l.minX);
          b.maxX = Math.max(b.maxX, l.maxX);
          b.minZ = Math.min(b.minZ, l.minZ);
          b.maxZ = Math.max(b.maxZ, l.maxZ);
        }
        this.searchBounds = b;
      }
      if (lmMatch) {
        this.viewCenterX = lmMatch.x;
        this.viewCenterZ = lmMatch.z;
        this.viewZoom = Math.max(this.viewZoom, 0.9);
      } else if (roads.length) {
        const b = this.searchBounds;
        const { w, h } = this.fullSize();
        this.viewCenterX = (b.minX + b.maxX) * 0.5;
        this.viewCenterZ = (b.minZ + b.maxZ) * 0.5;
        const fit = Math.min(w / ((b.maxX - b.minX) * 1.3 + 1), h / ((b.maxZ - b.minZ) * 1.3 + 1));
        this.viewZoom = Math.max(0.05, Math.min(1.2, fit));
      }
    }
    this.renderFullMap();
  }

  cancelPan() {
    const id = this.panPointerId;
    this.panPointerId = null;
    this.isPanning = false;
    if (this.fullCanvasWrap) this.fullCanvasWrap.classList.remove('is-panning');
    if (id !== null && this.fullCanvas && this.fullCanvas.hasPointerCapture(id)) this.fullCanvas.releasePointerCapture(id);
  }

  toggleFullMap(open) {
    this.isFullMapOpen = Boolean(open);
    if (!this.isFullMapOpen) this.cancelPan();
    if (this.onToggle) this.onToggle(this.isFullMapOpen);
    if (!this.modal) return;
    this.modal.classList.toggle('hidden', !this.isFullMapOpen);
    if (this.isFullMapOpen) {
      // the HUD's popovers live in the top layer, above the map
      for (const pop of document.querySelectorAll('.popover[popover]')) {
        if (typeof pop.hidePopover === 'function' && pop.matches(':popover-open')) pop.hidePopover();
      }
      const ent = this.controllerManager.getActiveEntity();
      this.viewCenterX = ent.position.x;
      this.viewCenterZ = ent.position.z;
      this.resizeFullCanvas();
      this.renderFullMap();
    }
  }

  resizeFullCanvas() {
    if (!this.fullCanvas) return;
    // Layout size (the opening animation's transforms don't change it), at most ~6 megapixels however large the screen
    const w = this.fullCanvas.clientWidth || window.innerWidth;
    const h = this.fullCanvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6e6 / Math.max(1, w * h)));
    this.fullDpr = dpr;
    this.fullCanvas.width = Math.max(1, Math.floor(w * dpr));
    this.fullCanvas.height = Math.max(1, Math.floor(h * dpr));
  }

  // Full map size in CSS pixels
  fullSize() {
    const dpr = this.fullDpr || 1;
    if (!this.fullCanvas) return { w: 1200, h: 800 };
    return { w: this.fullCanvas.width / dpr, h: this.fullCanvas.height / dpr };
  }

  screenToWorld(sx, sy, width, height) {
    return {
      x: this.viewCenterX + (sx - width * 0.5) / this.viewZoom,
      z: this.viewCenterZ + (sy - height * 0.5) / this.viewZoom
    };
  }

  // Teleports land on Manhattan: inside the island's extent at that latitude
  clampToManhattan(p) {
    const z = Math.max(ISLAND_BOUNDS.minZ + 25, Math.min(ISLAND_BOUNDS.maxZ - 25, p.z));
    const shore = getIslandBoundsAtZ(z);
    return { x: Math.max(shore.westX + 12, Math.min(shore.eastX - 12, p.x)), z };
  }

  textWidth(ctx, text) {
    const key = `${ctx.font}|${ctx.letterSpacing || ''}|${text}`;
    let w = this.textWidths.get(key);
    if (w === undefined) {
      w = ctx.measureText(text).width;
      this.textWidths.set(key, w);
    }
    return w;
  }

  /**
   * The ground: land & water, Manhattan with its piers, parkland, blocks, Central Park, building footprints, landmark
   * lots, the main streets at low zoom, shore highways, bridges and the search highlight (world transform of view v)
   */
  drawWorld(ctx, v, isMinimap) {
    const L = mapLayers();
    const s = v.s;
    const px = (n) => n / s; // screen pixels -> metres (line widths)
    v.world(ctx);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Land around the harbour & the islands
    ctx.fillStyle = MAP.land;
    ctx.fill(L.fillers);
    ctx.fill(L.land);
    ctx.fillStyle = MAP.islands;
    ctx.fill(L.islands);
    if (!isMinimap) {
      ctx.lineWidth = px(1.4);
      ctx.strokeStyle = MAP.landEdge;
      ctx.stroke(L.land);
      ctx.strokeStyle = MAP.islandsEdge;
      ctx.stroke(L.islands);
    }

    if (L.melbLand) {
      // 2. Melbourne: the land inside the coast, the rivers, docks and lakes cut out of it (the bay is the background)
      ctx.fillStyle = MAP.land;
      ctx.fill(L.melbLand, 'evenodd');
      ctx.strokeStyle = MAP.shore;
      ctx.lineWidth = px(isMinimap ? 1.3 : 1.2);
      ctx.stroke(L.melbLand);
    } else {
      // 2. Piers, then Manhattan (roadway deck colour: the streets are the gaps between the blocks) in its bulkhead line
      ctx.fillStyle = MAP.piers;
      ctx.fill(L.piers);
      ctx.fillStyle = MAP.streets;
      ctx.fill(L.manhattan);
      ctx.strokeStyle = MAP.shore;
      ctx.lineWidth = px(isMinimap ? 1.6 : 2.0);
      ctx.stroke(L.manhattan);
      ctx.fillStyle = MAP.water;
      ctx.fill(L.water, 'evenodd');
      ctx.strokeStyle = MAP.shore;
      ctx.stroke(L.water);
    }

    // 3. Parkland, blocks (curb islands) and park blocks
    ctx.fillStyle = MAP.park;
    L.parkLand.each(v, (p) => ctx.fill(p));
    ctx.fillStyle = MAP.block;
    L.blocks.each(v, (p) => ctx.fill(p));
    if (s >= 0.22) {
      ctx.strokeStyle = MAP.blockEdge;
      ctx.lineWidth = px(Math.min(1.2, 0.5 + s));
      L.blocks.each(v, (p) => ctx.stroke(p));
    }
    ctx.fillStyle = MAP.park;
    L.parkBlocks.each(v, (p) => ctx.fill(p));
    if (s >= 0.1) {
      ctx.strokeStyle = MAP.parkEdge;
      ctx.lineWidth = px(1);
      L.parkBlocks.each(v, (p) => ctx.stroke(p));
    }

    // 4. Central Park: meadows, drives & transverses, water bodies
    if (v.sees(L.cpBounds)) {
      ctx.fillStyle = MAP.lawn;
      ctx.fill(L.cpLawns);
      ctx.strokeStyle = MAP.drive;
      ctx.lineWidth = Math.max(px(1), 7);
      ctx.stroke(L.cpDrives);
      ctx.strokeStyle = MAP.transverse;
      ctx.lineWidth = Math.max(px(1), 10);
      ctx.stroke(L.cpTransverses);
      ctx.fillStyle = MAP.pond;
      ctx.fill(L.cpWater);
      ctx.strokeStyle = MAP.pondEdge;
      ctx.lineWidth = px(1);
      ctx.stroke(L.cpWater);
    }

    // 5. Building footprints, lowest first
    if (s >= 0.18) {
      const fp = footprintLayers(this.allBlocks);
      if (fp) {
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = MAP.buildings[i];
          fp.tones[i].each(v, (p) => ctx.fill(p));
        }
        if (s >= 0.6) {
          ctx.strokeStyle = MAP.buildingEdge;
          ctx.lineWidth = px(0.8);
          for (let i = 0; i < 3; i++) fp.tones[i].each(v, (p) => ctx.stroke(p));
        }
      }
    }

    // 6. Landmark lots (real OpenStreetMap outlines)
    if (s >= 0.05) {
      ctx.fillStyle = MAP.block;
      ctx.fill(L.landmarks);
      ctx.fillStyle = MAP.landmarkFill;
      ctx.fill(L.landmarks);
      ctx.strokeStyle = MAP.landmarkEdge;
      ctx.lineWidth = px(Math.max(0.9, Math.min(1.6, 1.4 * s)));
      ctx.stroke(L.landmarks);
    }

    if (L.prison && s >= 0.05) {
      ctx.strokeStyle = MAP.road; ctx.lineWidth = Math.max(7, px(1.1)); ctx.stroke(L.prison.drive);
      ctx.fillStyle = MAP.block; ctx.fill(L.prison.walls); ctx.fillStyle = MAP.landmarkFill; ctx.fill(L.prison.walls);
      ctx.fillStyle = MAP.buildings[2]; for (const p of L.prison.blocks) ctx.fill(p);
      ctx.strokeStyle = '#ffffffb0'; ctx.lineWidth = Math.max(1.6, px(1.4)); ctx.stroke(L.prison.walls);
    }

    // 7. Melbourne: every street at its real width (a pixel or more), the arterials lighter; the bridges over the Yarra
    if (L.roads) {
      for (const e of L.roads) {
        if (!e.major && s < 0.05) continue;
        ctx.strokeStyle = e.major ? MAP.roadMajor : MAP.road;
        ctx.lineWidth = Math.max(e.w, px(e.major ? 1.5 : s < 0.12 ? 0.7 : 1.1));
        e.layer.each(v, (p) => ctx.stroke(p));
      }
      ctx.lineCap = 'butt';
      for (const br of L.bridgeDecks) {
        if (br.foot && s < 0.08) continue;
        ctx.strokeStyle = br.foot ? MAP.footbridge : MAP.bridgeDeck;
        ctx.lineWidth = Math.max(br.width, px(br.foot ? 1 : 1.6));
        ctx.stroke(br.path);
      }
      ctx.lineCap = 'round';
      // the freeways: tunnels dashed under everything, then a dark casing and the amber deck (ramps a shade darker)
      ctx.setLineDash([px(4), px(4)]);
      ctx.strokeStyle = MAP.tunnel;
      for (const f of L.freeways) {
        if (!f.tunnel || !v.sees(f)) continue;
        ctx.lineWidth = Math.max(px(1.4), f.width * 0.5);
        ctx.stroke(f.path);
      }
      ctx.setLineDash([]);
      for (const pass of [0, 1]) {
        for (const f of L.freeways) {
          if (f.tunnel || !v.sees(f)) continue;
          const wpx = Math.max(f.width, px(f.link ? 1.6 : 2.4));
          ctx.strokeStyle = pass ? (f.link ? MAP.freewayLink : MAP.freeway) : MAP.freewayCase;
          ctx.lineWidth = pass ? wpx : wpx + px(1.6);
          ctx.stroke(f.path);
        }
      }
    }

    // 7. Main streets as lines at low zoom
    if (!L.roads && s < 0.16) {
      ctx.strokeStyle = MAP.mainRoads;
      ctx.lineWidth = px(s < 0.05 ? 0.7 : 1.1);
      L.mainRoads.each(v, (p) => ctx.stroke(p));
    }

    // 8. Shore highways (New York; Melbourne's arterials are among its roads above)
    if (!L.roads) {
      ctx.strokeStyle = MAP.highway;
      ctx.lineWidth = Math.max(px(isMinimap ? 2.4 : 1.6), 14);
      ctx.stroke(L.highways);
    }

    // 9. Bridges
    ctx.strokeStyle = MAP.bridge;
    ctx.lineCap = 'butt';
    for (const br of L.bridges) {
      ctx.lineWidth = Math.max(px(2), br.width);
      ctx.stroke(br.path);
    }
    ctx.lineCap = 'round';

    // 10. Search highlight: every stretch of the matching streets
    if (this.searchPath && !isMinimap) {
      ctx.strokeStyle = MAP.search;
      ctx.lineWidth = Math.max(px(3), 9);
      ctx.stroke(this.searchPath);
    }
  }

  /**
   * Street names along the streets (screen transform of view v): the best anchor of each street that fits its name,
   * one label per street per `sameNameGap` pixels, none overlapping another (or the boxes already in `placed`)
   */
  drawRoadLabels(ctx, v, { fontPx = 10, maxLabels = 400, sameNameGap = 260, placed = [], majorOnly = false, collect = null } = {}) {
    const s = v.s;
    const q = this.searchHighlight;
    ctx.font = `600 ${fontPx}px ${FONT}`;
    const inset = (fontPx * 2.5) / s;
    const minX = v.minX + inset;
    const maxX = v.maxX - inset;
    const minZ = v.minZ + inset;
    const maxZ = v.maxZ - inset;
    const cands = [];
    for (const l of ROAD_LABELS) {
      if (l.maxX < minX || l.minX > maxX || l.maxZ < minZ || l.minZ > maxZ) continue;
      const hit = q.length > 0 && (l.lower.includes(q) || l.raw.includes(q));
      if (majorOnly && !l.major && !hit) continue;
      const width = this.textWidth(ctx, l.text);
      const need = (width + 14) / s;
      for (const a of l.anchors) {
        if (a.len < need || a.x < minX || a.x > maxX || a.z < minZ || a.z > maxZ) continue;
        const d = Math.hypot(a.x - v.cx, a.z - v.cz) * s;
        cands.push({ l, a, width, hit, score: (hit ? 1e6 : 0) + (l.highway ? 3000 : 0) + (l.major ? 2000 : 0) + Math.min(a.len * s, 400) - d * 0.5 });
      }
    }
    cands.sort((a, b) => b.score - a.score);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = MAP.halo;
    const byName = new Map();
    let n = 0;
    for (const c of cands) {
      if (n >= maxLabels) break;
      const X = v.toX(c.a.x);
      const Y = v.toY(c.a.z);
      const same = byName.get(c.l.text);
      if (same && same.some(([x, y]) => Math.hypot(x - X, y - Y) < sameNameGap)) continue;
      const hw = c.width * 0.5 + 3;
      const hh = fontPx * 0.5 + 2;
      const ca = Math.abs(Math.cos(c.a.ang));
      const sa = Math.abs(Math.sin(c.a.ang));
      const bx = hw * ca + hh * sa;
      const by = hw * sa + hh * ca;
      const box = [X - bx, Y - by, X + bx, Y + by];
      if (overlaps(placed, box)) continue;
      placed.push(box);
      if (same) same.push([X, Y]);
      else byName.set(c.l.text, [[X, Y]]);
      const fill = c.hit ? MAP.search : c.l.highway ? '#e3a857' : c.l.major ? '#e8ebf0' : '#9ba5b3';
      n++;
      // (the radar keeps its labels in the world and draws them itself, upright as the map turns)
      if (collect) { collect.push({ text: c.l.text, x: c.a.x, z: c.a.z, ang: c.a.ang, fill, r: Math.hypot(bx, by) }); continue; }
      ctx.save();
      ctx.translate(X, Y);
      ctx.rotate(c.a.ang);
      ctx.fillStyle = fill;
      ctx.strokeText(c.l.text, 0, 0);
      ctx.fillText(c.l.text, 0, 0);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';
  }

  update() {
    // The full map covers the whole screen, radar included
    if (this.isFullMapOpen) {
      this.renderFullMap();
    } else {
      // ~30 Hz is plenty for the radar and halves its canvas redraws (JS and raster) on 60 Hz screens
      const now = performance.now();
      if (now - (this._miniAt || 0) < 30) return;
      this._miniAt = now;
      this.renderMinimap();
    }
  }

  // The GPS route to the waypoint: recomputed when the waypoint moves, and as the player moves (after 15 m, at most twice a
  // second), not every frame. None within 14 m of the target (arrived).
  updateRoute(ent) {
    const wp = this.waypoint;
    if (!wp) { this.route = null; return null; }
    const px = ent.position.x, pz = ent.position.z;
    if (Math.hypot(wp.x - px, wp.z - pz) < 14) { this.route = null; return null; }
    const now = performance.now();
    const r = this.route;
    const key = `${Math.round(wp.x)}|${Math.round(wp.z)}`;
    if (r && r.key === key && (Math.hypot(px - r.x, pz - r.z) < 15 || now - r.at < 500)) return r;
    if (!this.gps) this.gps = createGps();
    const res = this.playerDeck ? this.gps.trip({ x: px, z: pz, y: this.playerDeck.y() }, wp.x, wp.z, this.playerDeck.layer) : this.gps.route(px, pz, wp.x, wp.z);
    this.route = { pts: res ? res.pts : [], length: res ? res.length : 0, found: !!res, key, x: px, z: pz, at: now };
    return this.route;
  }

  // The route, the target blip and (when it's off the radar) an arrow on the edge, in the frame centred on the view
  drawGps(ctx, ent, v, lineWidth, blipR, edgeArrow) {
    const wp = this.waypoint;
    if (!wp) return;
    const r = this.updateRoute(ent);
    const wx = v.toX(wp.x), wy = v.toY(wp.z);
    if (r) {
      const pts = r.pts.map((p) => [v.toX(p.x), v.toY(p.z)]);
      drawRoute(ctx, v.toX(ent.position.x), v.toY(ent.position.z), pts, wx, wy, lineWidth);
    }
    if (edgeArrow && (Math.abs(wx) > v.w * 0.5 - 8 || Math.abs(wy) > v.h * 0.5 - 8)) drawEdgeArrow(ctx, wx, wy, v.w, v.h, 9);
    else drawWaypoint(ctx, wx, wy, blipR);
  }

  // =========================================================================
  // 1. LIVE MINIMAP (BOTTOM-LEFT HUD)
  // =========================================================================
  renderMinimap() {
    if (!this.miniCtx || !this.miniCanvas) return;
    // Nothing to draw while the radar is hidden (narrow screens, clean view)
    if (!this.miniCanvas.offsetParent || document.body.classList.contains('hud-minimized')) return;
    const ctx = this.miniCtx;
    // Radar size in CSS pixels, backed at the device pixel ratio (crisp on HiDPI and phone screens)
    const w = this.miniCanvas.clientWidth;
    const h = this.miniCanvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (this.miniCanvas.width !== bw || this.miniCanvas.height !== bh) {
      this.miniCanvas.width = bw;
      this.miniCanvas.height = bh;
      this.miniCache = null;
    }

    const ent = this.controllerManager.getActiveEntity();
    const px = ent.position.x;
    const pz = ent.position.z;
    const mode = this.controllerManager.activeMode;
    // Zoom: closer on foot, ~800 m of the city in a car, a little further out at speed, and out as the camera climbs
    const speed = Math.abs(ent.speed || 0);
    const base = mode === 'person' ? RADAR_SCALE * 1.5 : RADAR_SCALE / (1 + Math.min(1, speed / 35) * 0.3);
    const target = Math.max(0.05, base / (1 + Math.max(0, ent.position.y - 25) / 180));
    this.miniScale += (target - this.miniScale) * 0.08;
    const scale = this.miniScale;

    if (this.elMiniStreet) {
      const label = getLocationLabel(px, pz);
      if (label !== this.miniStreetText) {
        this.miniStreetText = label;
        this.elMiniStreet.textContent = label;
      }
    }

    // The radar turns with the camera (what is ahead on screen is up on the radar), as in GTA. rot: the canvas rotation
    // that takes the camera's forward direction in the world (sin a, cos a) to straight up.
    const cam = this.cameraSystem;
    let a = ent.heading || 0;
    if (cam && cam.currentLookAt && cam.currentPos) {
      const dx = cam.currentLookAt.x - cam.currentPos.x, dz = cam.currentLookAt.z - cam.currentPos.z;
      if (dx * dx + dz * dz > 1e-6) a = Math.atan2(dx, dz);
    }
    const rot = a - Math.PI;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    this.miniRot = rot;
    // The player sits a little below the middle: more of the road ahead
    const ox = w * 0.5, oy = Math.round(h * 0.57);
    // world -> radar pixels from the player's point (unrotated canvas frame)
    const toS = (x, z) => {
      const lx = (x - px) * scale, ly = (z - pz) * scale;
      return [lx * cr - ly * sr, lx * sr + ly * cr];
    };
    const box = { l: -ox, r: w - ox, t: -oy, b: h - oy };

    // Ground layers come from a cached, unrotated, square render around the player, big enough for any turn of the
    // radar, redrawn when the player nears its edge or the zoom drifts (or the buildings arrive). Street names are
    // placed with it and drawn upright each frame.
    const R = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy)); // farthest radar corner from the player
    const fp = footprintLayers(this.allBlocks);
    const version = fp ? fp.version : 0;
    let c = this.miniCache;
    const half = Math.ceil(R * 1.7); // the cache's half side, CSS pixels
    const cdpr = Math.min(dpr, 1600 / (2 * half)); // (its backing store kept under ~1600 px a side)
    if (!c || c.version !== version || c.half !== half || c.dpr !== cdpr || Math.abs(scale / c.s - 1) > 0.12 ||
      Math.hypot(px - c.cx, pz - c.cz) * scale > half - R - 6) {
      if (!c || c.half !== half || c.dpr !== cdpr) {
        c = this.miniCache = { canvas: document.createElement('canvas'), half, dpr: cdpr };
        c.canvas.width = c.canvas.height = Math.round(2 * half * cdpr);
        c.ctx = c.canvas.getContext('2d');
      }
      c.cx = px;
      c.cz = pz;
      c.s = scale;
      c.version = version;
      c.ctx.setTransform(1, 0, 0, 1, 0, 0);
      c.ctx.fillStyle = MAP.water;
      c.ctx.fillRect(0, 0, c.canvas.width, c.canvas.height);
      const cv = new MapView(px, pz, scale, 2 * half, 2 * half, cdpr);
      this.drawWorld(c.ctx, cv, true);
      c.labels = [];
      this.drawRoadLabels(c.ctx, cv, { fontPx: 9.5, maxLabels: 60, sameNameGap: 170, collect: c.labels });
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = MAP.water;
    ctx.fillRect(0, 0, bw, bh);
    // the cached ground, turned about the player
    ctx.setTransform(dpr * cr, dpr * sr, -dpr * sr, dpr * cr, dpr * ox, dpr * oy);
    const k = scale / c.s;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c.canvas, (c.cx - half / c.s - px) * scale, (c.cz - half / c.s - pz) * scale, 2 * half * k, 2 * half * k);

    // From here on: CSS pixels from the player's point, unrotated (positions go through toS)
    ctx.setTransform(dpr, 0, 0, dpr, dpr * ox, dpr * oy);
    const inside = (x, y, m) => x > box.l + m && x < box.r - m && y > box.t + m && y < box.b - m;

    // Street names, upright whichever way the radar faces
    ctx.font = `600 9.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = MAP.halo;
    for (const l of c.labels || []) {
      const [x, y] = toS(l.x, l.z);
      if (!inside(x, y, l.r * k + 2) || Math.hypot(x, y) < l.r * k + 12) continue; // (never over the player's arrow)
      let ang = l.ang + rot;
      ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      if (ang > Math.PI * 0.5 + 0.01) ang -= Math.PI;
      else if (ang < -Math.PI * 0.5 - 0.01) ang += Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = l.fill;
      ctx.strokeText(l.text, 0, 0);
      ctx.fillText(l.text, 0, 0);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';

    // GPS route to the active waypoint, and its blip (an arrow on the radar's edge when it's off the radar)
    const wp = this.waypoint;
    if (wp) {
      const r = this.updateRoute(ent);
      const [wx, wy] = toS(wp.x, wp.z);
      if (r) drawRoute(ctx, 0, 0, r.pts.map((p) => toS(p.x, p.z)), wx, wy, 3);
      if (inside(wx, wy, 7)) drawWaypoint(ctx, wx, wy, 4.5);
      else drawEdgeArrowBox(ctx, wx, wy, box, 10, MAP.route);
    }
    for (const ic of this.extraIcons) {
      if (ic.kind === 'blip') continue;
      const [ix, iy] = toS(ic.x, ic.z);
      if (inside(ix, iy, 6)) (ICONS[ic.kind] || drawHelipadIcon)(ctx, ix, iy, 6);
    }

    // Landmark blips
    for (const lm of NYC_LANDMARKS) {
      const [lx, ly] = toS(lm.x, lm.z);
      if (!inside(lx, ly, 5)) continue;
      ctx.fillStyle = MAP.halo;
      ctx.beginPath();
      ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lx, ly, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Blips: police, the rival, mission targets ... (addBlip / addBlipSource); important ones stay on the edge
    const now = performance.now();
    for (const b of this.liveBlips()) {
      const [bx, by] = toS(b.x, b.z);
      if (b.radius) { drawSearchCircle(ctx, bx, by, b.radius * scale, now); continue; }
      if (inside(bx, by, 6)) drawBlip(ctx, bx, by, b, now, 1);
      else if (b.edge) {
        const q = clampToBox(bx, by, box, 8);
        drawBlip(ctx, q[0], q[1], b, now, 0.8);
      }
    }

    // The camera's view cone (always straight up) and the player's arrow
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 58);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 58, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.rotate(rot - ent.heading + Math.PI);
    drawPlayerArrow(ctx, -9, 6.5, 7);
    ctx.restore();

    // North: an N on the radar's rim, where true north is
    const nx = NORTH.x * cr - NORTH.z * sr, ny = NORTH.x * sr + NORTH.z * cr;
    const [qx, qy] = clampToBox(nx * 1e4, ny * 1e4, box, 13);
    ctx.fillStyle = 'rgba(10, 12, 15, 0.82)';
    ctx.beginPath();
    ctx.arc(qx, qy, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 9.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', qx, qy + 0.5);
    ctx.textBaseline = 'alphabetic';

    ctx.restore();
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Blips (README "Minimap"): other modules put markers on the radar and the full map.
  //   map.addBlip(id, { x, z, kind, color, label, icon, edge, size })  -> id   kind: 'police' | 'enemy' | 'rival' |
  //       'target' | 'mission' | 'friend' | 'pickup' (a colour each; `color` overrides). edge: true keeps it on the
  //       radar's rim, pointing the way, while it is off the radar. icon: one letter drawn in it. size: radius, px.
  //   map.updateBlip(id, { x, z, ... })   (merges; adds it if it is not there)
  //   map.removeBlip(id)
  //   map.addBlipSource(fn) -> remove()  fn() returns an array of blips ({ x, z, kind, ... }), read every radar frame
  // ---------------------------------------------------------------------------------------------------------------------
  addBlip(id, props = {}) {
    if (id === undefined || id === null) id = `blip${++this.blipSeq}`;
    this.blips.set(id, { kind: 'enemy', edge: false, ...props, id });
    return id;
  }

  updateBlip(id, props = {}) {
    const b = this.blips.get(id);
    if (b) Object.assign(b, props);
    else this.addBlip(id, props);
    return id;
  }

  removeBlip(id) {
    return this.blips.delete(id);
  }

  addBlipSource(fn) {
    this.blipSources.add(fn);
    return () => this.blipSources.delete(fn);
  }

  /** Every blip shown now: the fixed ones and those the sources give (bad entries skipped) */
  liveBlips() {
    const out = [];
    for (const b of this.blips.values()) if (b && b.hidden !== true && Number.isFinite(b.x) && Number.isFinite(b.z)) out.push(b);
    for (const fn of this.blipSources) {
      let list;
      try { list = fn(); } catch (e) { list = null; }
      if (list) for (const b of list) if (b && Number.isFinite(b.x) && Number.isFinite(b.z)) out.push(b);
    }
    return out;
  }

  // =========================================================================
  // 2. FULL NEW YORK CITY INTERACTIVE STREET MAP MODAL ([M])
  // =========================================================================
  renderFullMap() {
    if (!this.fullCtx || !this.fullCanvas || !this.isFullMapOpen) return;
    const ctx = this.fullCtx;
    const dpr = this.fullDpr || 1;
    const { w, h } = this.fullSize();
    const v = new MapView(this.viewCenterX, this.viewCenterZ, this.viewZoom, w, h, dpr);

    const ent = this.controllerManager.getActiveEntity();
    if (this.elPlayerInfo) {
      const text = `You are at ${getLocationLabel(ent.position.x, ent.position.z)}`;
      if (text !== this.playerInfoText) {
        this.playerInfoText = text;
        this.elPlayerInfo.textContent = text;
      }
    }

    // Ground layers, names & landmark pins: re-rendered only when the view, the search or the buildings change
    const fp = footprintLayers(this.allBlocks);
    const key = `${v.cx}|${v.cz}|${v.s}|${this.fullCanvas.width}|${this.fullCanvas.height}|${this.searchHighlight}|${fp ? fp.version : 0}`;
    if (!this.fullStatic) this.fullStatic = document.createElement('canvas');
    if (key !== this.fullStaticKey) {
      this.fullStaticKey = key;
      const sc = this.fullStatic;
      if (sc.width !== this.fullCanvas.width || sc.height !== this.fullCanvas.height) {
        sc.width = this.fullCanvas.width;
        sc.height = this.fullCanvas.height;
      }
      this.renderFullMapStatic(sc.getContext('2d'), v);
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.fullStatic, 0, 0);
    v.screen(ctx);
    const toX = (wx) => v.toX(wx);
    const toY = (wz) => v.toY(wz);

    // GPS route on the full map
    this.drawGps(ctx, ent, v, 4, 7, false);
    for (const ic of this.extraIcons) if (ic.kind !== 'blip') (ICONS[ic.kind] || drawHelipadIcon)(ctx, toX(ic.x), toY(ic.z), 8);
    const now = performance.now();
    for (const b of this.liveBlips()) { if (b.radius) drawSearchCircle(ctx, toX(b.x), toY(b.z), b.radius * v.s, now); else drawBlip(ctx, toX(b.x), toY(b.z), b, now, 1.25); }

    // Live Player Blip & Heading Arrow, with a slow pulse to find it at a glance
    const px = toX(ent.position.x);
    const py = toY(ent.position.z);

    ctx.save();
    ctx.translate(px, py);
    const pulse = (performance.now() % 1800) / 1800;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.24 * (1 - pulse)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 10 + pulse * 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(-ent.heading + Math.PI);
    drawPlayerArrow(ctx, -11, 7.5, 8);
    ctx.restore();

    ctx.restore();
  }

  renderFullMapStatic(ctx, v) {
    const { w, h, s } = v;
    ctx.save();
    // 1. Harbor & River Water Base
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = MAP.water;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // 2. The ground: boroughs, islands, Manhattan's blocks, parks, footprints, highways & bridges
    this.drawWorld(ctx, v, false);

    v.screen(ctx);
    const toX = (wx) => v.toX(wx);
    const toY = (wz) => v.toY(wz);

    // 3. Iconic Landmark Pins & Collision-Free Labels (placed first: their boxes keep the other names clear)
    ctx.font = `700 11px ${FONT}`;
    const placed = [];
    const pins = [];
    for (const lm of NYC_LANDMARKS) {
      const lx = toX(lm.x);
      const ly = toY(lm.z);
      if (Math.abs(lx) > w * 0.48 || Math.abs(ly) > h * 0.48) continue;
      const labelW = this.textWidth(ctx, lm.short) + 6;
      const box = [lx + 6, ly - 8, lx + 8 + labelW, ly + 7];
      const showLabel = !overlaps(placed, box);
      placed.push([lx - 6, ly - 6, lx + 6, ly + 6]);
      if (showLabel) placed.push(box);
      pins.push({ lm, lx, ly, showLabel });
    }

    // 4. Borough, waterway & neighbourhood watermark titles (wherever they fit), letter-spaced like a printed atlas
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tracking = 'letterSpacing' in ctx;
    for (const [label, x, z, kind] of AREA_LABELS) {
      if (kind === 0 && s > 0.07) continue;
      if (kind === 2 && (s < 0.035 || s > 1.2)) continue;
      const dx = toX(x);
      const dy = toY(z);
      if (Math.abs(dx) > w * 0.47 || Math.abs(dy) > h * 0.47) continue;
      if (kind === 0) {
        ctx.font = `700 15px ${FONT}`;
        ctx.fillStyle = 'rgba(168, 178, 192, 0.5)';
        if (tracking) ctx.letterSpacing = '3px';
      } else if (kind === 1) {
        ctx.font = `italic 500 12px ${FONT}`;
        ctx.fillStyle = 'rgba(112, 168, 214, 0.55)';
        if (tracking) ctx.letterSpacing = '1.5px';
      } else {
        ctx.font = `700 10.5px ${FONT}`;
        ctx.fillStyle = 'rgba(168, 178, 192, 0.46)';
        if (tracking) ctx.letterSpacing = '1.8px';
      }
      const half = this.textWidth(ctx, label) * 0.5 + 4;
      const box = [dx - half, dy - 8, dx + half, dy + 8];
      if (overlaps(placed, box)) continue;
      placed.push(box);
      ctx.fillText(label, dx, dy);
    }
    if (tracking) ctx.letterSpacing = '0px';
    ctx.textBaseline = 'alphabetic';

    // 5. Street & Avenue names along their real course (collision-free at all zoom levels)
    const fontPx = Math.max(9, Math.min(12, Math.round(9.5 * Math.sqrt(Math.max(s, 0.4)))));
    this.drawRoadLabels(ctx, v, { fontPx, maxLabels: 420, sameNameGap: 300, placed, majorOnly: s < 0.3 });

    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'left';
    for (const { lm, lx, ly, showLabel } of pins) {
      ctx.fillStyle = MAP.halo;
      ctx.beginPath();
      ctx.arc(lx, ly, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
      ctx.fill();
      if (showLabel) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = MAP.halo;
        ctx.strokeText(lm.short, lx + 9, ly + 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(lm.short, lx + 9, ly + 4);
      }
    }

    // 6. Scale bar (true metres); the true-north compass sits with the map controls (index.html)
    this.drawScaleBar(ctx, v);
    ctx.restore();
  }

  drawScaleBar(ctx, v) {
    const target = 120 / v.s; // metres in ~120 px
    const pow = Math.pow(10, Math.floor(Math.log10(target)));
    const step = [1, 2, 5, 10].map((m) => m * pow).filter((m) => m <= target).pop() || pow;
    const len = step * v.s;
    const x0 = -v.w * 0.5 + 24;
    const y0 = v.h * 0.5 - 26;
    const label = step >= 1000 ? `${step / 1000} km` : `${step} m`;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0 - 6);
    ctx.lineTo(x0, y0);
    ctx.lineTo(x0 + len, y0);
    ctx.lineTo(x0 + len, y0 - 6);
    ctx.strokeStyle = MAP.halo;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(236, 239, 244, 0.92)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = `650 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.lineWidth = 3;
    ctx.strokeStyle = MAP.halo;
    ctx.strokeText(label, x0 + len + 8, y0 + 3);
    ctx.fillStyle = 'rgba(236, 239, 244, 0.95)';
    ctx.fillText(label, x0 + len + 8, y0 + 3);
  }
}

export { NYCMapSystem };
