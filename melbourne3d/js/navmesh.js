// Recast navigation for the on-foot AI (gunmen, officers on foot, Snake's gunman: all js/combat.js gunmen).
//
// The library: recast-navigation-js 0.44.0 (Isaac Mason, MIT; Recast & Detour by Mikko Mononen, zlib), vendored in
// js/vendor/recast/ (the core ESM build and the WASM build with its .wasm; no build step). It is loaded lazily, the first
// time anything asks for a path; if the WASM fails to load, everything here answers null and the AI walks straight lines.
//
// The navmesh is tiled (24 m tiles, 0.25 m cells) and built on demand round the player while any gunman is about, from:
//   - the ground: a 1 m grid of cm.getGroundHeight (roads, footpaths, plazas, park beds; water below the quays is cut out)
//   - the solid colliders (cm.nearColliders: building outlines, boxes and turned boxes, the same list combat's free()
//     walks against) as flat lids 1.5 m over the ground: the ground under a lid has no headroom, so Recast leaves it out,
//     and the lid itself is marked unwalkable. Walls are thus where the colliders are, eroded by the agent's radius.
// Tiles are built a few milliseconds a frame (nearest first), the far ones dropped past 300. Path queries are rationed
// (a few a frame); an agent re-paths on a timer, when its goal moves, or when it is stuck.
//
// ?navmesh draws the built tiles (green) and each agent's current path (yellow).
// The per-tile build follows @recast-navigation/generators' generateTileNavMeshData (MIT), with our own area marking.
import * as THREE from 'three/webgpu';
import { inWater, ISLAND_BOUNDS } from './melbourne-config.js';

const CS = 0.25, CH = 0.2, TILE = 96, TW = TILE * CS; // 24 m tiles
const AGENT_R = 0.45, AGENT_H = 1.7, CLIMB = 0.6;
const BORDER = Math.ceil(AGENT_R / CS) + 3;
const LID = 1.5; // metres over the ground: a collider's lid
const MAX_TILES = 300;
const WALK = 63; // RC_WALKABLE_AREA
const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('navmesh');

export function createNavigation({ cm, scene }) {
  let R = null, navMesh = null, query = null, state = 'idle', error = null;
  const tiles = new Map(); // "tx,ty" -> { ref, used, mesh }
  const wanted = []; // interest circles this frame
  let queue = [], budgetMs = 3, queriesLeft = 0, frameDt = 0.016, frame = 0;
  const stats = { built: 0, buildMs: 0, maxTileMs: 0, queries: 0, queryMs: 0, failedTiles: 0 };
  const groundAt = (x, z) => cm.getGroundHeight(x, z, 'person') ?? 0;
  const solid = (c) => (c.minY ?? 0) - (c.groundY ?? 0) < 2 && (c.maxY === undefined || c.maxY > 0.3);

  async function load() {
    state = 'loading';
    try {
      const t0 = performance.now();
      R = await import('./vendor/recast/recast-core.js');
      const wasm = (await import('./vendor/recast/recast-navigation.wasm.js')).default;
      await R.init(() => wasm());
      navMesh = new R.NavMesh();
      const params = R.NavMeshParams.create({ orig: { x: 0, y: 0, z: 0 }, tileWidth: TW, tileHeight: TW, maxTiles: 512, maxPolys: 1 << 13 });
      if (!navMesh.initTiled(params)) throw new Error('initTiled failed');
      query = new R.NavMeshQuery(navMesh, { maxNodes: 4096 });
      stats.loadMs = performance.now() - t0;
      state = 'ready';
    } catch (e) {
      error = String(e && e.message || e);
      state = 'failed';
      console.warn('navmesh: WASM navigation unavailable, AI walks straight lines', error);
    }
  }

  // ---- one tile ------------------------------------------------------------------------------------------------------
  function geometry(x0, z0, x1, z1) {
    const pos = [], idx = [], areas = [];
    // the ground grid (world aligned, so the tiles agree at their seams)
    const gx0 = Math.floor(x0), gz0 = Math.floor(z0), nx = Math.ceil(x1) - gx0, nz = Math.ceil(z1) - gz0;
    let ylo = Infinity, yhi = -Infinity;
    const wl = ISLAND_BOUNDS.waterLevel + 0.6;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const y = groundAt(gx0 + i, gz0 + j);
      pos.push(gx0 + i, y, gz0 + j);
      ylo = Math.min(ylo, y); yhi = Math.max(yhi, y);
    }
    const W = nx + 1;
    // water: test the cell centres only where the ground is down at the water's level (cheap: most tiles have none)
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      let area = WALK;
      if (Math.min(pos[a * 3 + 1], pos[d * 3 + 1]) < wl && inWater(gx0 + i + 0.5, gz0 + j + 0.5)) area = 0;
      idx.push(a, c, b, b, c, d); areas.push(area, area);
    }
    // the colliders' lids
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const add = (xz) => { // xz: flat [x, z, ...] of a convex/triangulated set -> returns base index
      const base = pos.length / 3;
      for (let k = 0; k < xz.length; k += 2) { const y = groundAt(xz[k], xz[k + 1]) + LID; pos.push(xz[k], y, xz[k + 1]); yhi = Math.max(yhi, y); }
      return base;
    };
    for (const c of cm.nearColliders(cx, cz, (x1 - x0) * 0.75)) {
      if (!solid(c) || c.maxX < x0 || c.minX > x1 || c.maxZ < z0 || c.minZ > z1) continue;
      if (c.polygon) {
        const t = c._navLid || (c._navLid = triangulate(c.polygon));
        if (!t) continue;
        const base = add(t.xz);
        for (let k = 0; k < t.tris.length; k++) idx.push(base + t.tris[k]);
        for (let k = 0; k < t.tris.length / 3; k++) areas.push(0);
      } else {
        const o = c.obb;
        let xz;
        if (o) {
          const ux = o.cs, uz = -o.sn, vx = o.sn, vz = o.cs; // local -> world (inverse of the collider's lx/lz rotation)
          xz = [];
          for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) xz.push(o.cx + ux * sx * o.hx + vx * sz * o.hz, o.cz + uz * sx * o.hx + vz * sz * o.hz);
        } else xz = [c.minX, c.minZ, c.maxX, c.minZ, c.maxX, c.maxZ, c.minX, c.maxZ];
        const base = add(xz);
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        areas.push(0, 0);
      }
    }
    return { pos, idx, areas, ylo, yhi };
  }
  function triangulate(poly) {
    try {
      const ring = (r) => { const pts = r.map((p) => new THREE.Vector2(p.x, p.z)); if (pts.length > 1 && pts[0].equals(pts[pts.length - 1])) pts.pop(); return pts; };
      const outer = ring(poly.outer), holes = (poly.holes || []).map(ring);
      const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
      const all = [outer, ...holes].flat(), xz = [];
      for (const p of all) xz.push(p.x, p.y);
      return { xz, tris: tris.flat() };
    } catch (e) { return null; }
  }

  function buildTile(tx, ty) {
    const t0 = performance.now();
    const x0 = tx * TW - BORDER * CS, z0 = ty * TW - BORDER * CS, x1 = (tx + 1) * TW + BORDER * CS, z1 = (ty + 1) * TW + BORDER * CS;
    const g = geometry(x0, z0, x1, z1);
    const ctx = new R.RecastBuildContext();
    const cfg = R.createRcConfig({ cs: CS, ch: CH, walkableSlopeAngle: 50, walkableHeight: Math.ceil(AGENT_H / CH), walkableClimb: Math.floor(CLIMB / CH),
      walkableRadius: Math.ceil(AGENT_R / CS), maxEdgeLen: 12 / CS, maxSimplificationError: 1.3, minRegionArea: 8, mergeRegionArea: 20, maxVertsPerPoly: 6,
      detailSampleDist: 0, detailSampleMaxError: 1, tileSize: TILE, borderSize: BORDER });
    cfg.minRegionArea = 64; cfg.mergeRegionArea = 400;
    cfg.width = TILE + BORDER * 2; cfg.height = TILE + BORDER * 2;
    const bmin = [x0, g.ylo - 1, z0], bmax = [x1, g.yhi + 2, z1];
    const verts = new R.VerticesArray(); verts.copy(g.pos);
    const tris = new R.TrianglesArray(); tris.copy(g.idx);
    const areas = new R.TriangleAreasArray(); areas.copy(g.areas);
    const hf = R.allocHeightfield();
    let chf = null, cset = null, pmesh = null, dmesh = null, out = null;
    const free = () => {
      verts.destroy(); tris.destroy(); areas.destroy();
      if (hf) R.freeHeightfield(hf);
      if (chf) R.freeCompactHeightfield(chf);
      if (cset) R.freeContourSet(cset);
      if (pmesh) R.freePolyMesh(pmesh);
      if (dmesh) R.freePolyMeshDetail(dmesh);
      ctx.destroy();
    };
    try {
      if (!R.createHeightfield(ctx, hf, cfg.width, cfg.height, bmin, bmax, CS, CH)) throw new Error('heightfield');
      if (!R.rasterizeTriangles(ctx, verts, g.pos.length / 3, tris, areas, g.idx.length / 3, hf, cfg.walkableClimb)) throw new Error('rasterize');
      R.filterLowHangingWalkableObstacles(ctx, cfg.walkableClimb, hf);
      R.filterLedgeSpans(ctx, cfg.walkableHeight, cfg.walkableClimb, hf);
      R.filterWalkableLowHeightSpans(ctx, cfg.walkableHeight, hf);
      chf = R.allocCompactHeightfield();
      if (!R.buildCompactHeightfield(ctx, cfg.walkableHeight, cfg.walkableClimb, hf, chf)) throw new Error('compact');
      if (!R.erodeWalkableArea(ctx, cfg.walkableRadius, chf)) throw new Error('erode');
      if (!R.buildDistanceField(ctx, chf)) throw new Error('distance');
      if (!R.buildRegions(ctx, chf, BORDER, cfg.minRegionArea, cfg.mergeRegionArea)) throw new Error('regions');
      cset = R.allocContourSet();
      if (!R.buildContours(ctx, chf, cfg.maxSimplificationError, cfg.maxEdgeLen, cset, R.Recast.RC_CONTOUR_TESS_WALL_EDGES)) throw new Error('contours');
      pmesh = R.allocPolyMesh();
      if (!R.buildPolyMesh(ctx, cset, cfg.maxVertsPerPoly, pmesh)) throw new Error('polymesh');
      dmesh = R.allocPolyMeshDetail();
      // (2 m height samples: a sample distance of 0 reads out of bounds in this WASM build)
      if (!R.buildPolyMeshDetail(ctx, pmesh, chf, 2, CH, dmesh)) throw new Error('detail');
      if (pmesh.npolys() > 0) {
        for (let i = 0; i < pmesh.npolys(); i++) if (pmesh.areas(i) === WALK) { pmesh.setAreas(i, 0); pmesh.setFlags(i, 1); }
        const p = new R.NavMeshCreateParams();
        p.setPolyMeshCreateParams(pmesh);
        p.setPolyMeshDetailCreateParams(dmesh);
        p.setWalkableHeight(AGENT_H); p.setWalkableRadius(AGENT_R); p.setWalkableClimb(CLIMB);
        p.setCellSize(CS); p.setCellHeight(CH); p.setBuildBvTree(true);
        p.setTileX(tx); p.setTileY(ty);
        const res = R.createNavMeshData(p);
        p.destroy();
        if (res.success) {
          const old = navMesh.getTileRefAt(tx, ty, 0);
          if (old) navMesh.removeTile(old);
          const add = navMesh.addTile(res.navMeshData, R.Detour.DT_TILE_FREE_DATA, 0);
          if (R.statusFailed(add.status)) { res.navMeshData.destroy(); stats.failedTiles++; } else out = add.tileRef;
        } else stats.failedTiles++;
      }
    } catch (e) { stats.failedTiles++; stats.lastError = String(e.message || e); }
    free();
    const ms = performance.now() - t0;
    stats.built++; stats.buildMs += ms; stats.maxTileMs = Math.max(stats.maxTileMs, ms);
    return out;
  }

  // ---- tiles round the points of interest ----------------------------------------------------------------------------
  /** Ask for the navmesh within r of (x, z) this frame */
  function want(x, z, r = 60) { wanted.push(x, z, r); if (state === 'idle') load(); }

  function update(dt) {
    frameDt = Math.min(0.1, dt || 0.016);
    frame++;
    queriesLeft = 6;
    if (state !== 'ready' || !wanted.length) { wanted.length = 0; if (DEBUG) drawPaths(); return; }
    // the tiles wanted, nearest to an interest point first
    if (frame % 10 === 1 || !queue.length) {
      const need = new Map();
      for (let k = 0; k < wanted.length; k += 3) {
        const x = wanted[k], z = wanted[k + 1], r = wanted[k + 2];
        for (let ty = Math.floor((z - r) / TW); ty <= Math.floor((z + r) / TW); ty++) for (let tx = Math.floor((x - r) / TW); tx <= Math.floor((x + r) / TW); tx++) {
          const d = Math.hypot((tx + 0.5) * TW - x, (ty + 0.5) * TW - z);
          if (d > r + TW * 0.71) continue;
          const key = tx + ',' + ty, t = tiles.get(key);
          if (t) { t.used = frame; continue; }
          if (!need.has(key) || need.get(key).d > d) need.set(key, { tx, ty, d, key });
        }
      }
      queue = [...need.values()].sort((a, b) => a.d - b.d);
    }
    wanted.length = 0;
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < budgetMs) {
      const q = queue.shift();
      if (tiles.has(q.key)) continue;
      const ref = buildTile(q.tx, q.ty);
      const t = { ref, used: frame, tx: q.tx, ty: q.ty, mesh: null };
      tiles.set(q.key, t);
      if (DEBUG && ref) drawTile(t);
    }
    // drop the least recently wanted tiles past the cap
    if (tiles.size > MAX_TILES) {
      const old = [...tiles.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, tiles.size - MAX_TILES);
      for (const [key, t] of old) {
        const ref = navMesh.getTileRefAt(t.tx, t.ty, 0);
        if (ref) navMesh.removeTile(ref);
        if (t.mesh) { scene?.remove(t.mesh); t.mesh.geometry.dispose(); }
        tiles.delete(key);
      }
    }
    if (DEBUG) drawPaths();
  }
  const tileReady = (x, z) => tiles.has(Math.floor(x / TW) + ',' + Math.floor(z / TW));

  // ---- paths ---------------------------------------------------------------------------------------------------------
  const HALF = { x: 2, y: 4, z: 2 };
  /** Corners of a path from a to b over the navmesh ([{x, y, z}], the first the start), or null (no navmesh there yet) */
  function path(ax, az, bx, bz) {
    if (state !== 'ready' || !tileReady(ax, az) || !tileReady(bx, bz)) return null;
    const t0 = performance.now();
    let res = null;
    try {
      res = query.computePath({ x: ax, y: groundAt(ax, az), z: az }, { x: bx, y: groundAt(bx, bz), z: bz }, { halfExtents: HALF, maxPathPolys: 512, maxStraightPathPoints: 64 });
    } catch (e) { res = null; }
    stats.queries++; stats.queryMs += performance.now() - t0;
    return res && res.success && res.path.length ? res.path : null;
  }

  const agents = new Set();
  /**
   * Steer agent `a` ({x, z}) towards (tx, tz) along the navmesh. Returns a unit direction {x, z}, or null once there.
   * Keeps its state in a.nav; with no navmesh ready it points straight at the goal (the old behaviour).
   */
  function follow(a, tx, tz, arrive = 0.8) {
    want(a.x, a.z, 30); want(tx, tz, 30);
    const s = a.nav || (a.nav = { pts: null, i: 1, t: 0, tx: NaN, tz: NaN, px: a.x, pz: a.z, stillT: 0 });
    agents.add(a);
    s.seen = frame;
    s.t -= frameDt;
    const dGoal = Math.hypot(tx - a.x, tz - a.z);
    if (dGoal < arrive) return null;
    // stuck (pushed against something the navmesh doesn't know, e.g. a parked car): re-path soon
    if (Math.hypot(a.x - s.px, a.z - s.pz) < 0.4 * frameDt) s.stillT += frameDt; else s.stillT = 0;
    s.px = a.x; s.pz = a.z;
    const goalMoved = Math.hypot(tx - s.tx, tz - s.tz) > Math.max(1.5, dGoal * 0.25);
    if ((!s.pts || s.t <= 0 || goalMoved || s.stillT > 0.6) && queriesLeft > 0 && state === 'ready') {
      queriesLeft--;
      s.pts = path(a.x, a.z, tx, tz);
      s.i = 1; s.tx = tx; s.tz = tz; s.stillT = 0;
      s.t = s.pts ? 1 + Math.random() * 0.5 : 0.3;
    }
    if (s.pts) {
      while (s.i < s.pts.length - 1 && Math.hypot(s.pts[s.i].x - a.x, s.pts[s.i].z - a.z) < 0.5) s.i++;
      const p = s.pts[Math.min(s.i, s.pts.length - 1)];
      let dx = p.x - a.x, dz = p.z - a.z, d = Math.hypot(dx, dz);
      if (s.i >= s.pts.length - 1 && d < 0.4) { // the end of a partial path: no way further from here
        if (Math.hypot(p.x - tx, p.z - tz) > arrive) return null;
      }
      if (d > 1e-3) { s.mode = 'path'; return { x: dx / d, z: dz / d }; }
    }
    s.mode = 'direct';
    return { x: (tx - a.x) / dGoal, z: (tz - a.z) / dGoal };
  }

  /** A navmesh point within r of (x, z) that `blocked(px, pz)` accepts (e.g. out of the player's sight), or null */
  function pointNear(x, z, r, blocked, tries = 6) {
    if (state !== 'ready' || !tileReady(x, z) || queriesLeft <= 0) return null;
    queriesLeft--;
    for (let k = 0; k < tries; k++) {
      let res;
      try { res = query.findRandomPointAroundCircle({ x, y: groundAt(x, z), z }, r, { halfExtents: HALF }); } catch (e) { return null; }
      if (res.success && Math.hypot(res.randomPoint.x - x, res.randomPoint.z - z) <= r && (!blocked || blocked(res.randomPoint.x, res.randomPoint.z))) return { x: res.randomPoint.x, z: res.randomPoint.z };
    }
    return null;
  }

  // ---- ?navmesh: the debug view ----------------------------------------------------------------------------------------
  let navMat = null, lineMat = null;
  const lines = new Map();
  function drawTile(t) {
    if (!scene) return;
    const tile = navMesh.getTileAt(t.tx, t.ty, 0);
    const h = tile && tile.header();
    if (!h) return;
    const pos = [];
    for (let pi = 0; pi < h.polyCount(); pi++) {
      const poly = tile.polys(pi);
      if (poly.getType() === 1) continue;
      const nv = poly.vertCount(), dm = tile.detailMeshes(pi);
      for (let k = 0; k < dm.triCount(); k++) {
        const b = (dm.triBase() + k) * 4;
        for (let q = 0; q < 3; q++) {
          const vi = tile.detailTris(b + q);
          const base = vi < nv ? poly.verts(vi) * 3 : null;
          if (base !== null) pos.push(tile.verts(base), tile.verts(base + 1) + 0.12, tile.verts(base + 2));
          else { const db = (dm.vertBase() + vi - nv) * 3; pos.push(tile.detailVerts(db), tile.detailVerts(db + 1) + 0.12, tile.detailVerts(db + 2)); }
        }
      }
    }
    if (!pos.length) return;
    navMat ||= new THREE.MeshBasicMaterial({ color: 0x22dd55, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const wire = new THREE.Mesh(geo, navMat);
    wire.frustumCulled = false;
    wire.renderOrder = 5;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), new THREE.LineBasicMaterial({ color: 0x0a7a2a }));
    wire.add(edges);
    t.mesh = wire;
    scene.add(wire);
  }
  function drawPaths() {
    if (!scene) return;
    lineMat ||= new THREE.LineBasicMaterial({ color: 0xffee00, depthTest: false });
    for (const a of agents) {
      const s = a.nav, gone = !s || frame - s.seen > 30 || a.dead;
      let l = lines.get(a);
      if (gone) { if (l) { scene.remove(l); l.geometry.dispose(); lines.delete(a); } agents.delete(a); continue; }
      const pts = s.pts ? [{ x: a.x, z: a.z }, ...s.pts.slice(s.i)] : [];
      if (!l) { l = new THREE.Line(new THREE.BufferGeometry(), lineMat); l.frustumCulled = false; l.renderOrder = 10; scene.add(l); lines.set(a, l); }
      const arr = [];
      for (const p of pts) arr.push(p.x, groundAt(p.x, p.z) + 0.35, p.z);
      l.geometry.setAttribute('position', new THREE.Float32BufferAttribute(arr.length ? arr : [0, -999, 0, 0, -999, 0], 3));
    }
  }

  return {
    want, update, path, follow, pointNear, load,
    get state() { return state; },
    get ready() { return state === 'ready'; },
    get error() { return error; },
    set budget(ms) { budgetMs = ms; },
    get pending() { return queue.length; },
    tileReady,
    /** For checks: build counts and times, tiles loaded, the WASM heap */
    stats() {
      return { state, tiles: tiles.size, pending: queue.length, ...stats, avgTileMs: stats.built ? stats.buildMs / stats.built : 0,
        avgQueryMs: stats.queries ? stats.queryMs / stats.queries : 0, heapMB: R?.Raw?.Module?.HEAPU8 ? R.Raw.Module.HEAPU8.length / 1048576 : null };
    }
  };
}
