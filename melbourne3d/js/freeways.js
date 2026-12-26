// Melbourne's freeways: CityLink, the West Gate Freeway and their ramps on viaducts, embankments and in open cuttings,
// and the Burnley and Domain Tunnels, from js/melbourne-freeways.js (tools/melbourne/build-freeways.mjs, OSM).
//
// Built once at load, cheaply:
//  - Everything is merged per 500 m cell into at most two meshes (one lit material with vertex colours and a dry asphalt
//    grain for the decks, lane paint, barriers, pillars, poles and cutting walls, js/tsl-materials.js
//    js/freeway-look.js createFreewayDeckMaterial, after Skyline Run's expressway; one unlit for the tunnels' inside and the lamp heads), so a cell costs at most two draws.
//    Cells beyond the tier's view distance (Q.viewDist) are hidden, checked four times a second against the camera.
//  - Tunnel walls are unlit with their lighting baked into the vertex colours (bright under each ceiling light), so the
//    sun doesn't light the inside and no light sources are added.
//
// Driving: groundHeight(x, z, mode, y) is the surface under (x, z) for something at height y. It is layered: a deck
// counts only for something up on it (so traffic and people under a viaduct stay on the street), a tunnel's floor only
// for something already inside it, and an open cutting for anything over it (the cutting's walls are solid at ground
// level, so it is entered only along the ramp). Without a y (AI traffic, pedestrians, spawns) it returns null. The
// barriers, pillars, cutting walls and tunnel walls are colliders with a height range (js/controllers.js buildingContact),
// so a car on the deck meets the barrier and a car under it passes the deck's edge. lanes are centre lines for the
// ambient highway traffic (js/traffic.js createHighwayTraffic).
//
// Usage (js/main.js):
//   const freeways = createFreeways({ scene });
//   allColliders.push(...freeways.colliders);
//   controllerManager.extraGround.unshift(freeways.groundHeight);
//   ...each frame: freeways.update(camera.position);
import * as THREE from 'three/webgpu';
import { FREEWAYS } from './freeway-data.js';
import { terrainHeight } from './terrain.js';
import { BRIDGES } from './bridges.js';
import { Q } from './quality.js';
import { buildCityRoadWay } from './city-road-bridge.js';
import { createFreewayDeckMaterial, createTunnelMaterial, createGantrySignMaterial, signRect, SIGN_BACK_UV } from './freeway-look.js';
import { smoothFreeways } from './freeway-smooth.js';
import { tunnelLining, tunnelFittings, tunnelName, portal, createSigns } from './freeway-furniture.js';
import { rampSigns } from './freeway-ramp-signs.js';
import { fromLonLat, inWater, ISLAND_BOUNDS } from './melbourne-config.js';
import { BIG_BRIDGES } from './big-bridges.js';

const CELL = 500;
const INDEX = 32; // ground-query grid
const TUNNEL_H = 5.4; // floor to ceiling
const DECK_T = 1.4; // a viaduct deck's depth
const BARRIER_H = 1.0;
const HIGH_EDGE = 4; // a deck higher than this keeps solid barriers (falling off); lower ones are drive-through
const TAPER = 14; // m over which a barrier that just ends slopes down to the road
const PILLAR_EVERY = 4; // samples (about 32 m)
// the spans of the West Gate and Bolte Bridges, carried by their own towers and piers (js/landmark-bridges.js): no
// freeway pillars under them
const BIG_SPANS = Object.values(BIG_BRIDGES).map((b) => ({ ...fromLonLat(b.lon, b.lat), r: b.clear }));
const inBigSpan = (x, z) => BIG_SPANS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r);
const LAMP_EVERY = 6; // samples (about 48 m)
const TUNNEL_SEEN = 260;
const FOOT = 26, FOOT_LIFT = 0.03; // m over which a road's loose end takes the ground's cross-slope, and how far above it

const C = {
  asphalt: [0.25, 0.255, 0.265], paint: [0.9, 0.885, 0.84], concrete: [0.62, 0.61, 0.58], concreteDark: [0.42, 0.41, 0.39],
  pole: [0.45, 0.47, 0.5], lamp: [1.0, 0.86, 0.6], tunnelFloor: [0.13, 0.13, 0.14], tunnelWall: [0.78, 0.78, 0.72],
  tunnelCeil: [0.16, 0.17, 0.18], tunnelLight: [1.0, 0.97, 0.88], tunnelPaint: [0.6, 0.6, 0.56], portal: [0.55, 0.53, 0.5]
};

const NO_LINES = [0, 1];
class Buf {
  // (`ctx`, when set, is the segment being built: every vertex then gets the road frame the deck material reads, the
  // `fw` attribute of js/freeway-look.js: lane coordinate, metres along, metres to the nearest lamp, that lamp's lane
  // coordinate; `noLamp` keeps the lamp pools off what is built meanwhile (the piers, the poles);
  // `flat` keeps a box's own flat faces; `lines` ([lanes, lane width], or null) has the material paint the lane lines on
  // what is built meanwhile (js/freeway-look.js laneLines))
  constructor() { this.count = 0; this.room(3000); this.ctx = null; this.noLamp = false; this.flat = false; this.lines = null; }
  room(n) {
    const grow = (a, k) => { const b = new Float32Array(n * k); if (a) b.set(a); return b; };
    this.cap = n; this.p = grow(this.p, 3); this.c = grow(this.c, 3); this.n = grow(this.n, 3); this.f = grow(this.f, 4); this.l = grow(this.l, 2);
  }
  vert(v, col, N, l) {
    const i = this.count++, i3 = i * 3, F = this.fwOf(v), n = this.nrm(v, N);
    this.p[i3] = v[0]; this.p[i3 + 1] = v[1]; this.p[i3 + 2] = v[2];
    this.c[i3] = col[0]; this.c[i3 + 1] = col[1]; this.c[i3 + 2] = col[2];
    this.n[i3] = n[0]; this.n[i3 + 1] = n[1]; this.n[i3 + 2] = n[2];
    this.f[i * 4] = F[0]; this.f[i * 4 + 1] = F[1]; this.f[i * 4 + 2] = F[2]; this.f[i * 4 + 3] = F[3];
    this.l[i * 2] = l[0]; this.l[i * 2 + 1] = l[1];
  }
  // The shading normal of a face at one of its corners: along the road the face's own cross-section angle is carried on the
  // road's heading and grade at that corner, so a barrier or a deck shades as one curved surface, not a facet per sample
  nrm(v, N) {
    const s = this.ctx;
    if (!s || this.flat) return N;
    const alongN = N[0] * s.ux + N[2] * s.uz;
    if (Math.abs(alongN) > 0.3) return N; // (an end face)
    const acrossN = -N[0] * s.uz + N[2] * s.ux;
    const e = (v[0] - s.a.x) * s.ux + (v[2] - s.a.z) * s.uz > s.L / 2 ? s.b : s.a;
    const x = acrossN * e.nx - N[1] * e.g * e.ux, y = N[1], z = acrossN * e.nz - N[1] * e.g * e.uz, L = Math.hypot(x, y, z) || 1;
    return [x / L, y / L, z / L];
  }
  fwOf(v) {
    const s = this.ctx;
    if (!s) return [0, 0, 999, 0];
    const dx = v[0] - s.a.x, dz = v[2] - s.a.z;
    const da = dx * s.a.ux + dz * s.a.uz, db = (s.b.x - v[0]) * s.b.ux + (s.b.z - v[2]) * s.b.uz;
    const t = da <= 0 ? 0 : db <= 0 ? 1 : da / (da + db);
    const nx = s.a.nx + (s.b.nx - s.a.nx) * t, nz = s.a.nz + (s.b.nz - s.a.nz) * t, nl = Math.hypot(nx, nz) || 1;
    const cx = s.a.x + (s.b.x - s.a.x) * t, cz = s.a.z + (s.b.z - s.a.z) * t;
    const across = ((v[0] - cx) * nx + (v[2] - cz) * nz) / nl;
    const near = t < 0.5 ? s.lampA : s.lampB;
    const hw = s.a.hw + (s.b.hw - s.a.hw) * t; // (the lanes widen with the road where it flares)
    return [(across + hw - 0.7) / (2 * hw - 1.4) * s.nl, s.da + t * s.L, this.noLamp ? 600 : s.ldA + (s.ldB - s.ldA) * t, near];
  }
  // (the world frame is x east, z south, y up: seen from the front, a quad's corners listed a-b-c-d run clockwise in x-z
  // terms, so the triangles are stored a-c-b to face the right way)
  tri(a, b, c, col) {
    const e0 = c[0] - a[0], e1 = c[1] - a[1], e2 = c[2] - a[2], g0 = b[0] - a[0], g1 = b[1] - a[1], g2 = b[2] - a[2];
    const nx = e1 * g2 - e2 * g1, ny = e2 * g0 - e0 * g2, nz = e0 * g1 - e1 * g0, L = Math.hypot(nx, ny, nz) || 1;
    const N = [nx / L, ny / L, nz / L];
    const l = this.lines || NO_LINES;
    if (this.count + 3 > this.cap) this.room(this.cap * 2);
    this.vert(a, col, N, l); this.vert(c, col, N, l); this.vert(b, col, N, l);
  }
  // a quad a-b-c-d (counter-clockwise seen from the front)
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  // both faces
  quad2(a, b, c, d, col) { this.quad(a, b, c, d, col); this.quad(a, d, c, b, col); }
  // an axis-free box from a centre, half sizes and a heading (ux, uz)
  box(cx, y0, cz, ux, uz, hl, hw, y1, col) {
    const nx = -uz, nz = ux;
    const P = (s, o, y) => [cx + ux * s + nx * o, y, cz + uz * s + nz * o];
    const a = P(-hl, -hw, y0), b = P(hl, -hw, y0), c = P(hl, hw, y0), d = P(-hl, hw, y0);
    const e = P(-hl, -hw, y1), f = P(hl, -hw, y1), g = P(hl, hw, y1), h = P(-hl, hw, y1);
    this.flat = true;
    this.quad(e, h, g, f, col); this.quad(a, b, f, e, col); this.quad(b, c, g, f, col); this.quad(c, d, h, g, col); this.quad(d, a, e, h, col);
    this.flat = false;
  }
  geometry(lit) {
    if (!this.count) return null;
    const cut = (a, k) => new THREE.BufferAttribute(a.slice(0, this.count * k), k);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', cut(this.p, 3));
    // (colours in bytes and normals in shorts, four apiece: the ramps and tunnel linings added since cost no more memory in all)
    const pack = (a, T, one) => { const o = new T(this.count * 4); for (let i = 0; i < this.count; i++) { for (let k = 0; k < 3; k++) o[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, a[i * 3 + k])) * one); o[i * 4 + 3] = one; } return new THREE.BufferAttribute(o, 4, true); };
    g.setAttribute('color', pack(this.c, Uint8Array, 255));
    g.setAttribute('fw', cut(this.f, 4));
    g.setAttribute('lines', cut(this.l, 2));
    if (lit) g.setAttribute('normal', pack(this.n, Int16Array, 32767));
    g.computeBoundingSphere();
    return g;
  }
}

export function createFreeways({ scene }) {
  const group = new THREE.Group();
  group.name = 'Freeways';
  // (one lit material, js/freeway-look.js, for the decks' own tops with their lane paint: no second road layer
  // over them to pop in and out or fight them for depth, and no puddles)
  const litMat = createFreewayDeckMaterial();
  const glowMat = createTunnelMaterial();
  const cells = new Map();
  const cellOf = (x, z) => {
    const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = { lit: new Buf(), glow: new Buf(), x: (Math.floor(x / CELL) + 0.5) * CELL, z: (Math.floor(z / CELL) + 0.5) * CELL }));
    return c;
  };

  // --- Ways: samples in the world ----------------------------------------------------------------------------------
  // City Road's underpass beneath St Kilda Road (js/city-road-bridge.js) is one more way after the data's, so the chains'
  // indices stay valid; its cutting's water and land-deck holes are cut in js/city-grid.js. `opts.piers` names the
  // samples that get a pier pair (every way's, from the refine pass, which keeps them out of the streets),
  // `opts.street` the segments a street crosses under, `opts.tube` a lower tunnel height than TUNNEL_H; any way's barriers are left off where its deck is within 0.7 m
  // of the ground (ramps meeting their streets)
  const cityRoad = buildCityRoadWay(terrainHeight);
  // (the samples eased into one smooth line in plan and in height through every join, js/freeway-smooth.js)
  const ways = smoothFreeways([...FREEWAYS.ways, cityRoad.way], { terrain: terrainHeight, level: inBigSpan });

  // --- Ground index: every segment in the 32 m cells it touches ------------------------------------------------------
  const segs = [];
  const index = new Map();
  const key = (ix, iz) => ix * 65536 + iz;
  // a way's end that meets another way (a join, a merge): the ground there is rounded (see surfaceAt), elsewhere square
  const joined = (s, wi) => ways.some((o) => o.wi !== wi && o.S.some((p) => Math.abs(p.x - s.x) < 2 && Math.abs(p.z - s.z) < 2));
  for (const w of ways) {
    const j0 = joined(w.S[0], w.wi), j1 = joined(w.S[w.S.length - 1], w.wi);
    for (let i = 0; i + 1 < w.S.length; i++) {
      const a = w.S[i], b = w.S[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
      if (L < 0.01) continue;
      const seg = { w: w.wi, ax: a.x, az: a.z, ux: dx / L, uz: dz / L, L, hw: Math.max(a.hw, b.hw), ha: a.hw, hb: b.hw, ya: a.y, yb: b.y, ga: a.g * L, gb: b.g * L, uax: a.ux, uaz: a.uz, ubx: b.ux, ubz: b.uz, bx: b.x, bz: b.z, ta: a.t, tb: b.t,
        sa: a, sb: b, cov: a.cov && b.cov, ceilA: ceilingAt(a), ceilB: ceilingAt(b), capA: i > 0 || j0, capB: i + 2 < w.S.length || j1 };
      segs.push(seg);
      const r = Math.max(a.hw, b.hw) + 1;
      for (let ix = Math.floor((Math.min(a.x, b.x) - r) / INDEX); ix <= Math.floor((Math.max(a.x, b.x) + r) / INDEX); ix++)
        for (let iz = Math.floor((Math.min(a.z, b.z) - r) / INDEX); iz <= Math.floor((Math.max(a.z, b.z) + r) / INDEX); iz++) {
          const k = key(ix, iz);
          (index.get(k) || index.set(k, []).get(k)).push(seg);
        }
    }
  }
  function ceilingAt(s) { return Math.max(s.y + 2.4, Math.min(s.y + (s.tube || TUNNEL_H), s.t - 0.3)); } // (`opts.tube`: a way's own floor-to-ceiling height)

  // The surface under (x, z) for something at height y (see the header); `skipWay` leaves one way out (barrier test)
  function surfaceAt(x, z, y, skipWay = -1, out = null) {
    const list = index.get(key(Math.floor(x / INDEX), Math.floor(z / INDEX)));
    if (!list) return null;
    // (two picks: among the segments the point lies along, and among the caps past segment ends; a cap counts only where
    // no segment does, and carries its segment's slope on rather than holding its end's height: held flat, the next
    // segment's start cap lifted the road a step ahead of every sample on a ramp, and the car jolted up each one)
    let best = null, bestSeg = null, cap = null, capSeg = null;
    // (the highest within 0.25 m above y, its own road's rise; failing that within a kerb's height, or 1 m, a step up; failing that the lowest: on a deck that
    // another one crosses a little higher, the car stays on its own instead of being thrown up onto the other)
    const rank = (v) => (v <= y + 0.25 ? 0 : v <= y + 0.45 ? 1 : v <= y + 1.0 ? 2 : 3);
    const better = (cur, surf) => { if (cur === null) return true; const r = rank(surf), q = rank(cur); return r !== q ? r < q : r === 3 ? surf < cur : surf > cur; };
    for (const s of list) {
      if (s.w === skipWay) continue;
      const dx = x - s.ax, dz = z - s.az;
      const along = dx * s.ux + dz * s.uz;
      const off = dx * s.uz - dz * s.ux;
      if (Math.abs(off) > s.hw + 0.25) continue;
      // past a segment's end: square at a way's free end, rounded at a joint (the outside of a bend, a join with another
      // way), so the deck has no wedge-shaped gaps where a car could drop through (to the street or the river below)
      if (along < -0.5 && !(s.capA && along * along + off * off < (s.hw + 0.25) ** 2)) continue;
      if (along > s.L + 0.5 && !(s.capB && (along - s.L) ** 2 + off * off < (s.hw + 0.25) ** 2)) continue;
      // how far between the two samples, measured from the line across the road at each (which the next segment shares): on
      // the inside of a bend two segments' squares overlap, and picking between them jolted a car on a slope
      const da = dx * s.uax + dz * s.uaz, db = (s.bx - x) * s.ubx + (s.bz - z) * s.ubz;
      const onSeg = da >= -0.02 && db >= -0.02;
      const f = onSeg ? Math.max(0, Math.min(1, da / (da + db || 1))) : along < s.L / 2 ? 0 : 1;
      if (s.ha !== s.hb && Math.abs(off) > s.ha + (s.hb - s.ha) * f + 0.25) continue; // (a flaring stretch)
      // (the height between two samples follows their grades, so the slope under a car never jumps; the drawn deck is the
      // chord of it, a few mm off at most; past an end the slope carries on)
      let surf = !onSeg ? (f ? s.yb - (s.gb * db) / s.L : s.ya + (s.ga * da) / s.L)
        : s.ya + f * (s.ga + f * (3 * (s.yb - s.ya) - 2 * s.ga - s.gb + f * (s.ga + s.gb - 2 * (s.yb - s.ya))));
      if (s.sa.foot || s.sb.foot) { const k = (s.sa.foot || 0) + ((s.sb.foot || 0) - (s.sa.foot || 0)) * f; surf += (terrainHeight(x, z) + FOOT_LIFT - surf) * k; } // (see `foot`)
      if (s.cov) {
        const ceil = s.ceilA + (s.ceilB - s.ceilA) * f;
        if (!(y < ceil - 0.8)) continue; // on the ground above the tunnel
      } else {
        const ground = s.ta + (s.tb - s.ta) * f;
        // a raised deck counts for something up near it; a cutting (below the ground) for anything over it
        if (surf > ground + 0.05 && y < surf - 1.6) continue;
      }
      // of several (stacked decks, a ramp beside its road): the highest not far above
      if (onSeg) { if (better(best, surf)) { best = surf; bestSeg = s; } }
      else if (better(cap, surf)) { cap = surf; capSeg = s; }
    }
    if (best === null) { best = cap; bestSeg = capSeg; }
    if (out) out.seg = bestSeg;
    return best;
  }
  // A road's loose end at the ground (a ramp's foot at its street): over its last FOOT m the flat road takes the ground's
  // own cross-slope, so its corners neither stand proud of the street nor dip under it
  for (const w of ways) for (const e of [0, 1]) {
    const S = w.S, s = S[e ? S.length - 1 : 0];
    if (S.length < 2 || s.cov || Math.abs(s.h) > 1 || joined(s, w.wi) || surfaceAt(s.x, s.z, s.y, w.wi) !== null) continue;
    let d = 0, flat = 0; // (a foot that runs on at the ground, over a cross street, takes its shape all that way)
    for (let i = e ? S.length - 1 : 0, p = s; S[i] && flat < 44 && Math.abs(S[i].h) < 0.32; i += e ? -1 : 1) { flat += Math.hypot(S[i].x - p.x, S[i].z - p.z); p = S[i]; }
    flat = flat > 30 ? flat : 0;
    for (let i = e ? S.length - 1 : 0, p = s; S[i] && d < FOOT + flat; i += e ? -1 : 1) {
      d += Math.hypot(S[i].x - p.x, S[i].z - p.z); p = S[i];
      if (d >= FOOT + flat || S[i].cov) break;
      const t = 1 - Math.max(0, d - flat) / FOOT;
      S[i].foot = Math.max(S[i].foot || 0, t * t * (3 - 2 * t));
    }
  }
  function groundHeight(x, z, mode, y) {
    if (y === undefined || y === null) return null;
    return surfaceAt(x, z, y);
  }

  // --- Geometry ----------------------------------------------------------------------------------------------------------
  const colliders = [];
  const obb = (ax, az, bx, bz, thick, minY, maxY, what) => {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, hx = L / 2 + 0.1, hz = thick / 2;
    const ex = Math.abs(ux) * hx + Math.abs(uz) * hz, ez = Math.abs(uz) * hx + Math.abs(ux) * hz;
    colliders.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY, maxY, obb: { cx, cz, hx, hz, cs: ux, sn: -uz }, freeway: true, what });
  };
  const lerp = (a, b, f) => a + (b - a) * f;
  // is (x, z) over the roadway of one of the Yarra's road bridges (js/bridges.js BRIDGES, by their axes), with `pad` to spare?
  const onBridgeRoad = (x, z, pad) => BRIDGES.some((br) => {
    if (!br.road) return false;
    const dx = br.b[0] - br.a[0], dz = br.b[1] - br.a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const s = (x - br.a[0]) * ux + (z - br.a[1]) * uz, o = (x - br.a[0]) * uz - (z - br.a[1]) * ux;
    return s > -20 && s < L + 20 && Math.abs(o) < br.road / 2 + pad;
  });
  let triangles = 0;
  const signs = createSigns();
  const posts = []; // lamp poles and small signs' posts, which fall when hit (buildPosts below)
  // another way's open deck or carriageway at (x, z) with its top between y0 and y1 (a lamp pole or pier of one way
  // must not stand through the deck of a way beside, over or under it: merges, diverges and the interchanges' crossings)
  const deckBetween = (x, z, y0, y1, wi, pad = 0.6) => {
    for (const s of index.get(key(Math.floor(x / INDEX), Math.floor(z / INDEX))) || []) {
      if (s.w === wi || s.cov) continue;
      const dx = x - s.ax, dz = z - s.az, along = dx * s.ux + dz * s.uz;
      if (along < -pad || along > s.L + pad || Math.abs(dx * s.uz - dz * s.ux) > s.hw + pad) continue;
      const y = s.ya + (s.yb - s.ya) * Math.max(0, Math.min(1, along / s.L));
      if (y > y0 && y - DECK_T < y1) return true;
    }
    return false;
  };

  // The lamps (one side, alternating, every LAMP_EVERY original samples along the motorways) are placed first, so every
  // vertex of a way knows its distance to the nearest one: the deck material's fake light pools (js/freeway-look.js)
  for (const w of ways) {
    const S = w.S;
    w.cum = [0];
    for (let i = 1; i < S.length; i++) w.cum.push(w.cum[i - 1] + Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z));
    w.nl = Math.max(1, Math.min(5, Math.round(w.lanes)));
    w.laneW = (2 * w.hw - 1.4) / w.nl;
    w.lamps = new Map();
    for (let i = 0; i + 1 < S.length; i++) { // (the ramps too: a ramp was unlit at night)
      const a = S[i], hw = a.hw;
      if ((a.cov && S[i + 1].cov) || !(a.f === 0 && a.oi % LAMP_EVERY === 0)) continue;
      const side = (a.oi / LAMP_EVERY) % 2 ? 1 : -1, o = side * (hw + 0.45);
      const px = a.x + a.nx * o, pz = a.z + a.nz * o;
      const hx = px - a.nx * side * 2.2, hz = pz - a.nz * side * 2.2;
      if (!deckBetween(px, pz, a.y - 3, a.y + 11.5, w.wi) && !deckBetween(hx, hz, a.y + 1, a.y + 11.5, w.wi))
        w.lamps.set(i, { side, px, pz, hx, hz, lx: (o - side * 2.2 + hw - 0.7) / w.laneW });
    }
    const at = [...w.lamps.keys()];
    w.ld = S.map((s, i) => {
      let best = 500, lx = 0;
      for (const j of at) { const d = Math.abs(w.cum[i] - w.cum[j]); if (d < best) { best = d; lx = w.lamps.get(j).lx; } }
      return [best, lx];
    });
  }

  // (the dashes run on through a join: each way starts where the one before it left off)
  for (const w of ways) if (w.prev < 0) for (let v = w, d = 0, k = 0; v && v.phase === undefined && k < 200; v = v.next >= 0 && ways[v.next].prev === v.wi ? ways[v.next] : null, k++) { v.phase = d % 1296; d += v.cum[v.cum.length - 1]; }
  for (const w of ways) {
    const S = w.S;
    const E = (s, o, dy = 0) => [s.x + s.nx * o, s.y + dy, s.z + s.nz * o];
    // is the point at offset o of sample s on another way's deck, floor or cutting (a merge or a split)
    const met = {};
    const onOther = (s, o, sameWay = false) => surfaceAt(s.x + s.nx * o, s.z + s.nz * o, s.y, w.wi, met) !== null && !(sameWay && met.seg && met.seg.ux * s.ux + met.seg.uz * s.uz < -0.5);
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y: (a.y + b.y) / 2, nx: (a.nx + b.nx) / 2, nz: (a.nz + b.nz) / 2, hw: (a.hw + b.hw) / 2 });
    // another way's road anywhere along segment i at offset o (a barrier, a cutting's or a tunnel's wall there would stand
    // across that way's lanes: at a split or a merge, the walls between the two ways are left out so neither is blocked)
    const otherAlong = (i, side, d, sw) => { const m = mid(S[i], S[i + 1]); return onOther(S[i], side * (S[i].hw + d), sw) || onOther({ ...m, ux: S[i].ux, uz: S[i].uz }, side * (m.hw + d), sw) || onOther(S[i + 1], side * (S[i + 1].hw + d), sw); };
    const n = S.length - 1, segLen = (i) => Math.hypot(S[i + 1].x - S[i].x, S[i + 1].z - S[i].z);
    // Which segments have a barrier on each side: where the deck stands 0.7 m or more over the ground, out of a cutting
    // and a tunnel, and its edge nowhere along the segment on another way's deck (a merge, a diverge, a join at an angle);
    // then gaps under 12 m between two runs are filled (where nothing else is in the way) and runs under 24 m that don't
    // reach the way's end dropped, so a barrier is a tidy continuous run or nothing, never a stray stub
    const fence = [-1, 1].map((side) => {
      const other = [], want = [], open = [];
      for (let i = 0; i < n; i++) {
        const a = S[i], b = S[i + 1], covered = a.cov && b.cov, cut = !covered && Math.min(a.h, b.h) < -0.6;
        // (tested just inside the edge, so a carriageway beside this one keeps both barriers, and at the wall's own line)
        // (and a deck coming the other way right beside this one, the West Gate Bridge's two halves, has a barrier between them)
        other.push(otherAlong(i, side, -0.6) || otherAlong(i, side, covered ? 0.6 : cut ? 0.7 : 0.2, !covered && !cut));
        open.push(!(a.cov && b.cov) && Math.min(a.h, b.h) >= -0.6 && !other[i]);
        want.push(open[i] && Math.max(a.h, b.h) >= 0.7);
      }
      for (let i = 0; i < n;) {
        let j = i, len = 0;
        while (j < n && !want[j]) len += segLen(j++);
        if (i > 0 && j < n && len < 12 && open.slice(i, j).every(Boolean)) for (let k = i; k < j; k++) want[k] = true;
        i = Math.max(j, i + 1);
      }
      for (let i = 0; i < n;) {
        let j = i, len = 0;
        while (j < n && want[j]) len += segLen(j++);
        if (j > i && len < 24 && i > 0 && j < n) for (let k = i; k < j; k++) want[k] = false;
        i = Math.max(j, i + 1);
      }
      // the barrier's height at each sample: a run that just stops (not at a join its road goes straight on through, nor on a
      // high deck, where it guards a drop) slopes down to the road over its last TAPER m instead of ending in a square block
      const top = S.map(() => BARRIER_H);
      for (let i = 0; i < n;) {
        if (!want[i]) { i++; continue; }
        let j = i; while (j < n && want[j]) j++;
        for (const [e, dir] of [[i, 1], [j, -1]]) {
          if ((e === 0 || e === n) ? S[e].straight || S[e].h > HIGH_EDGE : S[e].h > HIGH_EDGE) continue;
          for (let k = e; k >= i && k <= j; k += dir) { const d = Math.abs(w.cum[k] - w.cum[e]); if (d > TAPER) break; const f = d / TAPER; top[k] = Math.min(top[k], 0.06 + (BARRIER_H - 0.06) * f * f * (3 - 2 * f)); }
        }
        i = j;
      }
      return { other, want, top };
    });
    // A point of this way's road that lies on a way ranked above it (a motorway over its ramp, then the earlier way): the
    // road there sits 4 cm under that way's, so where a ramp's end overlaps the carriageway it joins there is one surface
    // (no step, no overlapping slab fighting it for depth) and no paint of the ramp's across the carriageway's lanes
    const out = {};
    const ranked = (o) => ways[o].kind < w.kind || (ways[o].kind === w.kind && o < w.wi);
    const roadY = (s, o) => {
      const y2 = surfaceAt(s.x + s.nx * o, s.z + s.nz * o, s.y, w.wi, out);
      return y2 !== null && out.seg && ranked(out.seg.w) && Math.abs(y2 - s.y) < 0.8 ? y2 - 0.04 : null;
    };
    const RE = (s, o) => { const y = roadY(s, o); if (y === null && s.foot) { const p = E(s, o); p[1] += (terrainHeight(p[0], p[2]) + FOOT_LIFT - p[1]) * s.foot; return p; } return y === null ? E(s, o) : [s.x + s.nx * o, y, s.z + s.nz * o]; };
    // (a tunnel's mouths, metres along: the threshold lighting there is half as bright again, easing off over 45 m)
    const mouths = []; for (let i = 1; i < S.length; i++) if (S[i].cov !== S[i - 1].cov) mouths.push((w.phase || 0) + w.cum[S[i].cov ? i : i - 1]);
    for (let i = 0; i + 1 < S.length; i++) {
      const a = S[i], b = S[i + 1];
      const cell = cellOf((a.x + b.x) / 2, (a.z + b.z) / 2);
      const L = cell.lit, G = cell.glow;
      L.ctx = { a, b, ux: (b.x - a.x) / (segLen(i) || 1), uz: (b.z - a.z) / (segLen(i) || 1), L: segLen(i) || 1, nl: w.nl,
        da: (w.phase || 0) + w.cum[i], ldA: w.ld[i][0], ldB: w.ld[i + 1][0], lampA: w.ld[i][1], lampB: w.ld[i + 1][1] };
      if (G !== L) G.ctx = L.ctx;
      const ha = a.hw, hb = b.hw, hw = (ha + hb) / 2;
      const covered = a.cov && b.cov;
      const raised = Math.min(a.h, b.h) > 0.3;
      const cut = !covered && Math.min(a.h, b.h) < -0.6;
      const roadCol = covered ? C.tunnelFloor : C.asphalt;
      const paint = covered ? C.tunnelPaint : C.paint;
      const R = covered ? G : L;
      // a street crosses under this segment (tools/melbourne/refine-freeways.mjs): no walls or colliders down to it
      const overStreet = !!(w.opts && w.opts.street && w.opts.street.includes(i));
      // roadway
      // (a cutting's floor runs on to its retaining walls, 0.7 m beyond the kerb, so nothing below shows between)
      const rwA = cut ? ha + 0.7 : ha, rwB = cut ? hb + 0.7 : hb;
      const underOther = !covered && roadY(a, 0) !== null && roadY(b, 0) !== null;
      // (the edge lines and the dashes between lanes are painted by the material, js/freeway-look.js laneLines: as thin
      // strips of geometry they broke up into dots a little way off)
      R.lines = underOther ? null : [w.nl, w.laneW];
      R.quad(RE(a, -rwA), RE(b, -rwB), RE(b, rwB), RE(a, rwA), roadCol);
      R.lines = null;
      // (the side of a road that stands a little over the ground: no gap to look under)
      if (!covered && !raised && !cut) for (const sd of [-1, 1]) {
        const p = RE(a, sd * ha), q = RE(b, sd * hb), gp = terrainHeight(p[0], p[2]), gq = terrainHeight(q[0], q[2]);
        if (Math.max(p[1] - gp, q[1] - gq) > 0.05) L.quad2(p, q, [q[0], Math.min(q[1], gq) - 0.1, q[2]], [p[0], Math.min(p[1], gp) - 0.1, p[2]], C.asphalt);
      }
      if (covered) {
        // the tube: walls, ceiling and a strip light; brightness baked (lights over every other sample)
        const ca = ceilingAt(a), cb = ceilingAt(b);
        const W = (s, o, y) => { const k = o + Math.sign(o) * (Math.abs(o) > 1 ? s.hw - hw : 0); return [s.x + s.nx * k, y, s.z + s.nz * k]; };
        const o = hw + 0.6;
        // (each wall left out where another way's road runs through it: a split or a merge inside the tunnel, see `fence`)
        const wallR = !fence[0].other[i], wallL = !fence[1].other[i];
        const g0 = G.count;
        const stripe = tunnelName(w) === 'domain' ? 'green' : 'blue';
        tunnelLining(G, a, b, ca, cb, [wallR, wallL], stripe);
        // the roof slab and walls seen from outside (only where it shows: in a cutting's end, from above it's buried)
        L.quad(W(a, -o - 0.4, ca + 0.3), W(b, -o - 0.4, cb + 0.3), W(b, o + 0.4, cb + 0.3), W(a, o + 0.4, ca + 0.3), C.concreteDark);
        if (wallR) obb(...[a.x - a.nx * o, a.z - a.nz * o, b.x - b.nx * o, b.z - b.nz * o], 0.6, Math.min(a.y, b.y) - 1, Math.max(ca, cb), 'tunnel wall');
        if (wallL) obb(...[a.x + a.nx * o, a.z + a.nz * o, b.x + b.nx * o, b.z + b.nz * o], 0.6, Math.min(a.y, b.y) - 1, Math.max(ca, cb), 'tunnel wall');
        // portals: where the tube opens into a cutting, a headwall from the roof up to the ground
        for (const [s, n, sign] of [[a, i > 0 ? S[i - 1] : null, -1], [b, S[i + 2] || null, 1]]) {
          if (!n || n.cov) continue;
          const top = Math.max(s.t + 1.2, ceilingAt(s) + 1.2), ce = ceilingAt(s), oo = o + 2.5;
          const P = (off, y) => [s.x + s.nx * off, y, s.z + s.nz * off];
          const face = (p, q, r, t) => L.quad2(p, q, r, t, C.portal);
          face(P(-oo, ce), P(oo, ce), P(oo, top), P(-oo, top));
          // solid above the opening: something on the ground over the tunnel can't drive off the headwall into the cutting
          obb(s.x - s.nx * oo, s.z - s.nz * oo, s.x + s.nx * oo, s.z + s.nz * oo, 1.0, ce + 0.2, top + 2, 'portal');
          face(P(-oo, s.y - 0.5), P(-o, s.y - 0.5), P(-o, ce), P(-oo, ce));
          face(P(o, s.y - 0.5), P(oo, s.y - 0.5), P(oo, ce), P(o, ce));
          portal(L, s, sign, ce, s.hw + 0.5, top, signs, w); // (its concrete frame, name and height bar)
        }
        if (mouths.length) for (let v = g0; v < G.count; v++) { let d = 45; for (const m of mouths) d = Math.min(d, Math.abs(G.f[v * 4 + 1] - m)); if (d < 45) { const k = 1 + 0.5 * (1 - d / 45) ** 2; for (let q = 0; q < 3; q++) G.c[v * 3 + q] *= k; } }
        continue;
      }

      // barriers on both sides (left out where the edge lies on another way's deck: a merge or a diverge)
      for (const side of [-1, 1]) {
        const oA = side * (ha + 0.2), oB = side * (hb + 0.2), F = fence[side > 0 ? 1 : 0];
        if (F.other[i]) continue;
        // at grade (a ramp meeting its street, a carriageway on the ground) no barriers: the streets stay passable (a
        // cutting keeps its walls, below); see `fence`
        const noBarrier = !F.want[i];
        const bA = [a.x + a.nx * oA, a.y, a.z + a.nz * oA], bB = [b.x + b.nx * oB, b.y, b.z + b.nz * oB];
        const lowA = F.top[i], lowB = F.top[i + 1];
        const tA = [bA[0], a.y + lowA, bA[2]], tB = [bB[0], b.y + lowB, bB[2]];
        const at = (s, o, d, h) => [s.x + s.nx * (o - side * d), s.y + h, s.z + s.nz * (o - side * d)];
        const iA = at(a, oA, 0.25, lowA), iB = at(b, oB, 0.25, lowB), fA = at(a, oA, 0.45, 0), fB = at(b, oB, 0.45, 0);
        // inner face (sloped), top, outer face down to the deck's underside (raised) or the ground
        const low = raised ? -DECK_T : cut ? 0 : -0.3;
        if (!noBarrier) {
          L.quad2(fA, fB, iB, iA, C.concrete);
          L.quad2(iA, iB, tB, tA, C.concrete);
          L.quad2(bA, bB, [bB[0], b.y + low, bB[2]], [bA[0], a.y + low, bA[2]], C.concreteDark);
          L.quad2(tA, tB, [bB[0], b.y + low, bB[2]], [bA[0], a.y + low, bA[2]], C.concrete);
          // a run's ends closed off square
          if (i === 0 || !F.want[i - 1]) L.quad2(fA, iA, tA, [bA[0], a.y + low, bA[2]], C.concrete);
          if (i === n - 1 || !F.want[i + 1]) L.quad2(fB, iB, tB, [bB[0], b.y + low, bB[2]], C.concrete);
        }
        // the barriers are drive-through (easy on and off from any angle) except along a high deck, where they keep
        // the car from going over the edge; there they are solid from the deck up only
        if (!noBarrier && Math.min(a.h, b.h) > HIGH_EDGE && ![bA, bB, [(bA[0] + bB[0]) / 2, 0, (bA[2] + bB[2]) / 2]].some((q) => deckBetween(q[0], q[2], Math.min(a.y, b.y) - 1.5, Math.max(a.y, b.y) + 1.5, w.wi, 0.3))) obb(bA[0], bA[2], bB[0], bB[2], 0.7, Math.min(a.y, b.y) - 0.4, Math.max(a.y, b.y) + BARRIER_H + 0.2, 'edge barrier');
        // an embankment (raised a little): a solid wall down to the ground (not over a street: it passes under)
        if (!raised && Math.max(a.h, b.h) > 0.05 && !cut && !overStreet && !noBarrier) {
          L.quad2(bA, bB, [bB[0], b.t - 0.2, bB[2]], [bA[0], a.t - 0.2, bA[2]], C.concreteDark);
        }
        if (raised && Math.max(a.h, b.h) < 4.5 && !overStreet) {
          // a low viaduct end: retaining wall to the ground (an embankment between walls)
          L.quad2([bA[0], a.y - DECK_T, bA[2]], [bB[0], b.y - DECK_T, bB[2]], [bB[0], b.t - 0.2, bB[2]], [bA[0], a.t - 0.2, bA[2]], C.concreteDark);
          if (Math.min(a.h, b.h) > 1.6) obb(bA[0], bA[2], bB[0], bB[2], 0.7, Math.min(a.t, b.t) - 1, Math.max(a.y, b.y) - DECK_T, 'retaining wall');
        }
        // a ramp's foot or end with no join, over a street or not: the hollow between its two retaining walls was open to
        // the end, a square wall end and a dark gap; each side's wall is closed across to the centreline with a face
        // from the ground to the deck's underside (an embankment's fill, a low viaduct's end)
        if (!cut && !overStreet && Math.max(a.h, b.h) > 0.3 && Math.max(a.h, b.h) < 4.5 && (i === 0 || i === n - 1) && !joined(i === 0 ? a : b, w.wi)) {
          const e = i === 0 ? a : b, bE = i === 0 ? bA : bB, low2 = raised ? e.y - DECK_T : e.y;
          L.quad2(bE, [e.x, e.y, e.z], [e.x, low2, e.z], [bE[0], Math.min(low2, e.t - 0.2), bE[2]], C.concreteDark);
          L.quad2([e.x, low2, e.z], bE, [bE[0], Math.min(low2, e.t - 0.2), bE[2]], [e.x, e.t - 0.2, e.z], C.concreteDark);
        }
        // a cutting: the retaining wall from the road up past the ground
        if (cut) {
          const woA = side * (ha + 0.7), woB = side * (hb + 0.7);
          // a wall's end where the cutting runs out into the ground (or a way's loose end) tapers down to the road, inside the
          // land deck's hole, instead of standing 1.4 m square; against a tunnel's portal or another cut segment it stays full
          const cutAt = (j) => j >= 0 && j + 1 < S.length && !(S[j].cov && S[j + 1].cov) && Math.min(S[j].h, S[j + 1].h) < -0.6;
          const covAt = (j) => j >= 0 && j + 1 < S.length && S[j].cov && S[j + 1].cov;
          const taper = (j, e) => (j >= 0 && j + 1 < S.length ? !cutAt(j) && !covAt(j) : !joined(e, w.wi));
          const tpA = taper(i - 1, a), tpB = taper(i + 1, b);
          const hA = tpA ? a.y + 0.05 : a.t + 0.7, hB = tpB ? b.y + 0.05 : b.t + 0.7;
          const gA = [a.x + a.nx * woA, a.y - 0.2, a.z + a.nz * woA], gB = [b.x + b.nx * woB, b.y - 0.2, b.z + b.nz * woB];
          L.quad2(gA, gB, [gB[0], hB, gB[2]], [gA[0], hA, gA[2]], C.concrete);
          L.quad2([gA[0], hA, gA[2]], [gB[0], hB, gB[2]], [gB[0] + b.nx * side * 0.4, hB, gB[2] + b.nz * side * 0.4], [gA[0] + a.nx * side * 0.4, hA, gA[2] + a.nz * side * 0.4], C.concreteDark);
          if (Math.max(a.h, b.h) < -1.6) obb(gA[0], gA[2], gB[0], gB[2], 0.8, Math.min(a.y, b.y) - 1, Math.max(a.t, b.t) + 0.7, 'cutting wall');
        }
      }
      if (raised) {
        // the deck's underside
        L.quad(E(a, -ha - 0.2, -DECK_T), E(a, ha + 0.2, -DECK_T), E(b, hb + 0.2, -DECK_T), E(b, -hb - 0.2, -DECK_T), C.concrete);
        // pillars (and a crosshead under the deck) every few samples, where the deck stands clear of the ground
        if ((w.opts && w.opts.piers ? w.opts.piers.includes(i) : a.f === 0 && a.oi % PILLAR_EVERY === 0) && a.h > 3.2 && !inBigSpan(a.x, a.z)) {
          const n = hw > 7 ? 2 : 1;
          const ph = 0.8 + Math.max(0, a.h - 10) * 0.025; // (thicker under a high deck: 1.6 m square at 10 m, 4 m at 58 m)
          for (let k = 0; k < n; k++) {
            const off = n === 1 ? 0 : (k ? 1 : -1) * hw * 0.5;
            const px = a.x + a.nx * off, pz = a.z + a.nz * off;
            if (deckBetween(px, pz, a.t - 0.5, a.y - DECK_T - 0.2, w.wi, 1.0)) continue;
            if (onBridgeRoad(px, pz, ph + 0.5)) continue; // (a pillar must not stand in a Yarra bridge's lanes: js/bridges.js)
            const foot = inWater(px, pz) ? ISLAND_BOUNDS.waterLevel - 1.2 : a.t - 0.5; // (in the river: down into the water)
            L.noLamp = true;
            L.box(px, foot, pz, a.ux, a.uz, ph, ph, a.y - DECK_T, C.concrete);
            L.noLamp = false;
            colliders.push({ minX: px - ph - 0.3, maxX: px + ph + 0.3, minZ: pz - ph - 0.3, maxZ: pz + ph + 0.3, minY: a.t - 1, maxY: a.y - DECK_T, freeway: true });
          }
          // (the crosshead only where no other deck runs through it, and its top 2 cm under the deck's underside)
          L.noLamp = true;
          if (![-0.85, 0, 0.85].some((f) => deckBetween(a.x + a.nx * hw * f, a.z + a.nz * hw * f, a.y - DECK_T - 1.0, a.y - DECK_T, w.wi, 0.3)))
            L.box(a.x, a.y - DECK_T - 1.0, a.z, a.ux, a.uz, 0.9, hw * 0.85, a.y - DECK_T - 0.02, C.concrete);
          L.noLamp = false;
        }
      }
      // lamp poles (one side, alternating), with a glowing head over the road
      // (placed above, with the pools)
      const lamp = w.lamps.get(i);
      if (lamp) {
        const { side, px, pz, hx, hz } = lamp;
        // (an instance, so a car can bring it down: js/knockdown.js; the arm reaches over the road)
        posts.push({ kind: 'lamp', x: px, z: pz, y: a.y, base: a.y + BARRIER_H, turn: Math.atan2(a.nz * side, -a.nx * side), r: 0.75 }); // (reached by a car scraping the barrier it stands on)
      }
    }
  }

  for (const w of ways) if (w.S.some((s) => s.cov)) {
    const S = w.S, n = S.length - 1, segL = (i) => Math.hypot(S[i + 1].x - S[i].x, S[i + 1].z - S[i].z) || 1;
    tunnelFittings(w, { cum: w.cum, ceilingAt, signs,
      buffer: (i) => { const j = Math.min(i, n - 1), a = S[j], b = S[j + 1], B = cellOf((a.x + b.x) / 2, (a.z + b.z) / 2).glow; B.ctx = { a, b, ux: (b.x - a.x) / segL(j), uz: (b.z - a.z) / segL(j), L: segL(j), nl: w.nl, da: (w.phase || 0) + w.cum[j], ldA: 600, ldB: 600, lampA: 0, lampB: 0 }; return B; },
      open: (i, sd) => surfaceAt(S[i].x + S[i].nx * sd * (S[i].hw + 0.6), S[i].z + S[i].nz * sd * (S[i].hw + 0.6), S[i].y, w.wi) === null });
  }
  rampSigns({ ways, surfaceAt, terrainHeight, signs, cellOf, colliders, deckBetween, posts });
  for (const c of cells.values()) c.lit.ctx = c.glow.ctx = null;

  // A way's end that meets another way at an angle (a ramp leaving or joining, a split): a half-disc of deck beyond the
  // end, 2 cm under the road, filling the wedge-shaped gaps between the square end and the way it meets (the ground there
  // is rounded the same way, see surfaceAt), with its underside under a raised deck
  for (const w of ways) {
    for (const [s, sgn] of [[w.S[0], -1], [w.S[w.S.length - 1], 1]]) {
      if (w.S.length < 2 || s.cov || s.straight || !joined(s, w.wi)) continue;
      const cell = cellOf(s.x, s.z), N = 8, ux = s.ux * sgn, uz = s.uz * sgn;
      const P = (k, dy) => { const t = -Math.PI / 2 + (Math.PI * k) / N; const c = Math.cos(t), sn = Math.sin(t); return [s.x + (ux * c + s.nx * sn) * s.hw, s.y + dy, s.z + (uz * c + s.nz * sn) * s.hw]; };
      for (let k = 0; k < N; k++) {
        const top = [P(k, -0.02), P(k + 1, -0.02)], C0 = [s.x, s.y - 0.02, s.z];
        cell.lit.tri(C0, top[0], top[1], C.asphalt); cell.lit.tri(C0, top[1], top[0], C.asphalt);
        if (s.h > 0.3) {
          const bot = [P(k, -DECK_T), P(k + 1, -DECK_T)], C1 = [s.x, s.y - DECK_T, s.z];
          cell.lit.tri(C1, bot[0], bot[1], C.concrete); cell.lit.tri(C1, bot[1], bot[0], C.concrete);
          cell.lit.quad2(top[0], top[1], bot[1], bot[0], C.concreteDark);
        }
      }
    }
  }

  // A tunnel or cutting that stops underground with nothing beyond (no join with another way): a closed concrete end
  // wall across it, solid, so it never leads into the ground
  for (const w of ways) {
    for (const [s, n] of [[w.S[0], w.S[1]], [w.S[w.S.length - 1], w.S[w.S.length - 2]]]) {
      if (!n || joined(s, w.wi) || !(s.cov || s.h < -0.6)) continue;
      const o = s.hw + 0.7, top = s.cov ? ceilingAt(s) : s.t + 0.7, cell = cellOf(s.x, s.z);
      const P = (off, y) => [s.x + s.nx * off, y, s.z + s.nz * off];
      (s.cov ? cell.glow : cell.lit).quad2(P(-o, s.y - 0.3), P(o, s.y - 0.3), P(o, top), P(-o, top), C.portal);
      obb(s.x - s.nx * o, s.z - s.nz * o, s.x + s.nx * o, s.z + s.nz * o, 1.2, s.y - 1, top, 'tunnel end');
    }
  }

  // A raised end with nothing beyond (a deck that stops in the air, at the map's edge or where the data's ramp ends: no
  // join, and no other deck within a lane's width at that height): a closed abutment face from the deck's top down to the
  // ground, deck-wide, so the underside of the deck never shows as an open slab and the road can't be driven off the end
  for (const w of ways) {
    for (const [s, n] of [[w.S[0], w.S[1]], [w.S[w.S.length - 1], w.S[w.S.length - 2]]]) {
      if (!n || s.cov || s.h < 1.2 || joined(s, w.wi)) continue;
      const meets = ways.some((v) => v !== w && v.S.some((q) => Math.abs(q.x - s.x) < w.hw + 6 && Math.abs(q.z - s.z) < w.hw + 6 && Math.hypot(q.x - s.x, q.z - s.z) < w.hw + 6 && Math.abs(q.h - s.h) < 3));
      if (meets) continue;
      const o = w.hw + 0.2, cell = cellOf(s.x, s.z);
      const P = (off, y) => [s.x + s.nx * off, y, s.z + s.nz * off];
      const dir = Math.sign((s.x - n.x) * s.ux + (s.z - n.z) * s.uz) || 1;
      const e = (off, y) => { const q = P(off, y); q[0] += s.ux * dir * 0.02; q[2] += s.uz * dir * 0.02; return q; };
      cell.lit.quad2(e(-o, s.t - 0.5), e(o, s.t - 0.5), e(o, s.y + BARRIER_H), e(-o, s.y + BARRIER_H), C.concreteDark);
      obb(s.x - s.nx * o, s.z - s.nz * o, s.x + s.nx * o, s.z + s.nz * o, 0.8, s.t - 1, s.y + BARRIER_H + 0.2, 'abutment');
    }
  }

  // --- Overhead gantry signs (js/freeway-look.js): a steel gantry every ~650 m along the motorways, on a straight
  // stretch clear of other decks, carrying one or two green route boards that face the traffic (the ways run in their
  // direction of travel). The steel goes into the cells' lit meshes; every board is in one mesh with one atlas texture.
  const signPos = [], signUv = [], signN = [];
  {
    const CBD = fromLonLat(144.9631, -37.8136);
    const pick = (w, a) => {
      const tx = CBD.x - a.x, tz = CBD.z - a.z, d = Math.hypot(tx, tz) || 1;
      const wg = /west gate/i.test(w.name);
      if ((a.ux * tx + a.uz * tz) / d > 0.35) return d < 2500 ? [7, wg ? 5 : 4] : [2, wg ? 5 : 4];
      if (wg) return [0, 6];
      return a.z < CBD.z ? [1, 0] : [3, 4];
    };
    const face = (pts, uvs, nx, nz) => {
      for (const k of [0, 1, 2, 0, 2, 3]) { signPos.push(...pts[k]); signUv.push(...uvs[k]); signN.push(nx, 0, nz); }
    };
    for (const w of ways) {
      if (w.kind !== 0 || w.S.length < 30) continue;
      const S = w.S;
      let next = 220;
      for (let i = 2; i + 2 < S.length; i++) {
        const a = S[i];
        if (w.cum[i] < next || a.cov || S[i - 1].cov || S[i + 1].cov || a.h < -0.6 || w.lamps.has(i)) continue;
        if (S[i - 2].ux * S[i + 2].ux + S[i - 2].uz * S[i + 2].uz < 0.995) continue; // (straight)
        const hw = a.hw, o = hw - 0.05;
        const lx = a.x - a.nx * o, lz = a.z - a.nz * o, rx = a.x + a.nx * o, rz = a.z + a.nz * o;
        if ([[lx, lz], [rx, rz], [a.x, a.z]].some(([x, z]) => deckBetween(x, z, a.y + 0.5, a.y + 10.5, w.wi, 1.5))) continue;
        if (surfaceAt(lx, lz, a.y, w.wi) !== null || surfaceAt(rx, rz, a.y, w.wi) !== null) continue;
        next = w.cum[i] + 650;
        const L = cellOf(a.x, a.z).lit;
        for (const [x, z] of [[lx, lz], [rx, rz]]) {
          L.box(x, a.y - 0.05, z, a.ux, a.uz, 0.2, 0.2, a.y + 9.45, C.pole);
          colliders.push({ minX: x - 0.35, maxX: x + 0.35, minZ: z - 0.35, maxZ: z + 0.35, minY: a.y - 1, maxY: a.y + 9.5, freeway: true });
        }
        // the truss: top and bottom chords across the road
        L.box(a.x, a.y + 9.0, a.z, a.nx, a.nz, o + 0.2, 0.3, a.y + 9.45, C.pole);
        L.box(a.x + a.ux * 0.05, a.y + 6.2, a.z + a.uz * 0.05, a.nx, a.nz, o, 0.12, a.y + 6.4, C.pole);
        // the boards (front facing back down the road, toward the oncoming traffic; +n is the drivers' right)
        const pair = pick(w, a), two = hw > 6;
        const bw = two ? Math.min(8.4, hw - 0.6) : Math.min(8.4, 2 * hw - 1.4), bh = bw / 3.29;
        const centres = two ? [-(bw / 2 + 0.25), bw / 2 + 0.25] : [0];
        centres.forEach((c, k) => {
          const [u0, v0, u1, v1] = signRect(pair[k]);
          const P = (off, y, back) => [a.x + a.nx * off - a.ux * (back ? 0.2 : 0.32), y, a.z + a.nz * off - a.uz * (back ? 0.2 : 0.32)];
          const y0 = a.y + 6.45, y1 = y0 + bh;
          face([P(c - bw / 2, y0), P(c + bw / 2, y0), P(c + bw / 2, y1), P(c - bw / 2, y1)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], -a.ux, -a.uz);
          const bk = SIGN_BACK_UV;
          face([P(c - bw / 2, y0, 1), P(c - bw / 2, y1, 1), P(c + bw / 2, y1, 1), P(c + bw / 2, y0, 1)], [bk, bk, bk, bk], a.ux, a.uz);
          // edges, so the board has thickness seen from the side
          face([P(c - bw / 2, y0), P(c - bw / 2, y1), P(c - bw / 2, y1, 1), P(c - bw / 2, y0, 1)], [bk, bk, bk, bk], -a.nx, -a.nz);
          face([P(c + bw / 2, y0), P(c + bw / 2, y0, 1), P(c + bw / 2, y1, 1), P(c + bw / 2, y1)], [bk, bk, bk, bk], a.nx, a.nz);
          face([P(c - bw / 2, y1), P(c + bw / 2, y1), P(c + bw / 2, y1, 1), P(c - bw / 2, y1, 1)], [bk, bk, bk, bk], 0, 0);
        });
      }
    }
  }

  for (const c of cells.values()) {
    c.meshes = [];
    for (const [buf, mat, lit] of [[c.lit, litMat, true], [c.glow, glowMat, false]]) {
      const geo = buf.geometry(lit);
      if (!geo) continue;
      triangles += geo.attributes.position.count / 3;
      const m = new THREE.Mesh(geo, mat);
      m.name = lit ? 'Freeway' : 'FreewayTunnel';
      m.receiveShadow = lit;
      m.castShadow = false;
      group.add(m);
      c.meshes.push(m);
    }
    c.lit = c.glow = null;
  }
  if (signPos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(signPos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(signN, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(signUv, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, createGantrySignMaterial());
    m.name = 'FreewaySigns'; m.receiveShadow = true;
    group.add(m);
    triangles += signPos.length / 9;
  }
  { const m = signs.mesh(); m.receiveShadow = true; group.add(m); triangles += signs.triangles; buildPosts(m); }
  scene.add(group);

  // --- The things that fall: one instanced shape for the lamp poles (and one for their glowing heads) and one for the sign
  // posts, per POSTS m square, so they cull with distance like the rest --------------------------------------------------
  function buildPosts(signMesh) {
    const POSTS = 600, H = 11 - BARRIER_H, shape = (lit, fn) => { const B = new Buf(); fn(B); return B.geometry(lit); };
    const shapes = {
      lamp: [shape(true, (B) => { B.box(0, 0, 0, 0, 1, 0.12, 0.12, H, C.pole); B.box(1.1, H - 0.15, 0, 1, 0, 1.15, 0.08, H, C.pole); }), litMat],
      head: [shape(false, (B) => B.box(2.2, H - 0.35, 0, 0, 1, 0.45, 0.22, H - 0.15, C.lamp)), glowMat],
      post: [shape(true, (B) => B.box(0, 0, 0, 0, 1, 0.5, 0.5, 1, C.pole)), litMat]
    };
    const cells = new Map();
    for (const p of posts) {
      const k = `${Math.floor(p.x / POSTS)},${Math.floor(p.z / POSTS)}`;
      for (const kind of p.kind === 'lamp' ? ['lamp', 'head'] : ['post']) (cells.get(k + kind) || cells.set(k + kind, { kind, list: [] }).get(k + kind)).list.push(p);
      if (p.board) p.board.mesh = signMesh;
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3();
    for (const { kind, list } of cells.values()) {
      const [geo, mat] = shapes[kind], m = new THREE.InstancedMesh(geo, mat, list.length);
      m.name = 'FreewayPosts'; m.castShadow = false; m.receiveShadow = kind !== 'head';
      list.forEach((p, i) => {
        m.setMatrixAt(i, m4.compose(at.set(p.x, p.base, p.z), q.setFromAxisAngle(UP, p.turn), p.h ? size.set(p.w, p.h, p.w) : size.set(1, 1, 1)));
        (p.pieces || (p.pieces = [])).push({ mesh: m, i, glow: kind === 'head' });
      });
      m.computeBoundingSphere();
      group.add(m);
      triangles += (geo.attributes.position.count / 3) * list.length;
    }
  }

  // --- Ambient traffic lanes along the long chains -----------------------------------------------------------------------
  const lanes = cityRoad.lanes.map((l) => ({ pts: l.map(([x, y, z]) => new THREE.Vector3(x, (surfaceAt(x, z, y + 0.6) ?? y - 0.02) + 0.02, z)), speed: 13, noDip: true }));
  for (const chain of FREEWAYS.chains || []) {
    const pts = [];
    let nl = 3;
    for (const wi of chain) {
      const w = ways[wi];
      nl = Math.min(nl, Math.max(1, Math.round(w.lanes)));
      for (const s of w.S) if (!pts.length || Math.hypot(s.x - pts[pts.length - 1].s.x, s.z - pts[pts.length - 1].s.z) > 1) pts.push({ s, hw: s.hw });
    }
    if (pts.length < 10) continue;
    const use = Math.min(2, nl);
    for (let k = 0; k < use; k++) {
      const P = pts.map(({ s, hw }) => {
        const o = -hw + 0.7 + ((2 * hw - 1.4) * (k + 0.5)) / Math.max(use, Math.round(nl));
        return new THREE.Vector3(s.x + s.nx * o, s.y + 0.02, s.z + s.nz * o);
      });
      lanes.push({ pts: P, speed: (chain.every((wi) => ways[wi].kind === 1 || (ways[wi].opts && ways[wi].opts.link)) && nl < 3 ? 15 : 21) + k * 2.5, noDip: true, fwy: true });
    }
  }

  // --- Distance culling: cells beyond the view distance hidden, four times a second ----------------------------------
  // (by each mesh's bounding sphere: the lit structure to 70% of the view distance, where the fog has nearly hidden it;
  // a tunnel's inside only within TUNNEL_SEEN m, since from further off it is underground or deep in a cutting)
  const meshList = group.children.map((m) => ({ m, s: m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere, tunnel: m.name === 'FreewayTunnel' }));
  let clock = 0;
  function update(camPos, dt = 0.016) {
    clock -= dt;
    if (clock > 0) return;
    clock = 0.25;
    const far = Number.isFinite(Q.viewDist) ? Q.viewDist * 0.7 : 1e9;
    for (const e of meshList) {
      const d = Math.hypot(e.s.center.x - camPos.x, e.s.center.z - camPos.z) - e.s.radius;
      e.m.visible = d < (e.tunnel ? Math.min(far, TUNNEL_SEEN) : far);
    }
  }

  // What carries something at height y over (x, z): 'tunnel', 'cutting', 'deck', or null (the ground). js/main.js uses it
  // for the safety net that brings a car stuck down a tunnel or a cutting back to a street.
  const kindOut = {};
  function layerKind(x, z, y) {
    if (surfaceAt(x, z, y, -1, kindOut) === null || !kindOut.seg) return null;
    const g = kindOut.seg;
    return g.cov ? 'tunnel' : Math.min(g.ya - g.ta, g.yb - g.tb) < -0.6 ? 'cutting' : 'deck';
  }

  return { group, colliders, posts, ways, groundHeight, surfaceAt, layerKind, lanes, update, stats: { signs: signPos.length / 18 / 5, cells: cells.size, meshes: group.children.length, triangles, colliders: colliders.length, lanes: lanes.length } };
}
