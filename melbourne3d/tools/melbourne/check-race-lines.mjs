// The street races' racing lines, checked in node in a few seconds: every half metre of every route with a car's box against the
// kerb islands (footpaths, medians) and the surveyed buildings, the gates' posts, and a whole race of the four racers on an
// empty road. (Landmarks, freeway piers, traffic and trams: tools/melbourne/test-street-race.cjs, in the game.)
// Run: node tools/melbourne/check-race-lines.mjs     Exits 1 on any failure.
import { readFile } from 'node:fs/promises';
const realFetch = globalThis.fetch;
globalThis.fetch = (u, ...a) => (String(u).startsWith('file:') ? readFile(new URL(u)).then((b) => new Response(b)) : realFetch(u, ...a));
const { BLOCKS } = await import('../../js/melbourne-config.js');
const { REAL_BUILDINGS } = await import('../../js/city-buildings.js');
const { createGps } = await import('../../js/gps.js');
const { buildRaceLine, createSolids } = await import('../../js/race-line.js');
const { createRacers } = await import('../../js/race-racers.js');
// (js/street-race.js itself needs three.js: only its table is read)
const src = await readFile(new URL('../../js/street-race.js', import.meta.url), 'utf8');
const ROUTES = new Function(`return ${src.match(/export const ROUTES = (\[[\s\S]*?\n\]);/)[1]}`)();
const buildings = REAL_BUILDINGS.flatMap((b) => b.polygons.map((polygon) => ({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, minY: 0, maxY: 20, polygon })));
const CELL = 48, grid = new Map();
for (const c of buildings) for (let i = Math.floor(c.minX / CELL); i <= Math.floor(c.maxX / CELL); i++) for (let j = Math.floor(c.minZ / CELL); j <= Math.floor(c.maxZ / CELL); j++) { const k = i * 100003 + j; (grid.get(k) || grid.set(k, []).get(k)).push(c); }
const colliders = (x, z, r) => { const s = new Set(); for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) for (const c of grid.get(i * 100003 + j) || []) s.add(c); return s; };
const solids = createSolids({ blocks: BLOCKS, colliders, ground: () => 0 }), gps = createGps();
let bad = 0;
const ok = (c, w) => { console.log(c ? '  ok  ' : '  FAIL', w); if (!c) bad++; };
for (const r of ROUTES) {
  const P = await buildRaceLine(r.anchors, { gps, solids });
  if (!P) { console.log(r.name); ok(false, 'no line'); continue; }
  const straight = r.anchors.slice(1).reduce((s, a, i) => s + Math.hypot(a[0] - r.anchors[i][0], a[1] - r.anchors[i][1]), 0);
  console.log(`${r.name}: ${Math.round(P.L)} m, ${P.cps.length} gates`);
  let off = 0, tight = 0;
  for (let i = 0; i < P.n - 1; i++) for (let t = 0; t < 1; t += 0.25) if (solids(P.X[i], P.Z[i], 6).box(P.X[i] + (P.X[i + 1] - P.X[i]) * t, P.Z[i] + (P.Z[i + 1] - P.Z[i]) * t, P.H[i], 0.95, 2.3)) off++;
  for (let i = 0; i < P.n; i++) tight = Math.max(tight, Math.abs(P.curv[i]));
  ok(off === 0, `a car on the line is clear of every kerb and building (${off} half metres are not)`);
  ok(1 / tight > 6.5, `tightest bend ${(1 / tight).toFixed(1)} m radius`);
  ok(P.L < straight * 1.12, `no detours (${(P.L / straight).toFixed(2)} of the straight lines between its anchors)`);
  ok(P.cps.every((c) => { const hit = solids(c.x, c.z, 40), at = (o) => hit(c.x - Math.cos(c.heading) * o, c.z + Math.sin(c.heading) * o); return !at(c.left + 0.35) && !at(c.right - 0.35) && !at((c.left + c.right) / 2); }), `gates stand between the kerbs: ${P.cps.map((c) => (c.right - c.left).toFixed(0)).join(', ')} m wide`);
  let seed = 7;
  const R = createRacers({ P, solids, defs: [{ skill: 0.95, nerve: 0.9 }, { skill: 0.8, nerve: 0.75 }, { skill: 0.68, nerve: 0.5 }, { skill: 0.5, nerve: 0.35 }], slots: [0, 1, 2, 3].map((k) => ({ s: 52 - k * 8, lat: k % 2 ? 1.5 : -1.5 })), rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
  let hits = 0, t = 0;
  for (; t < 400 && R.list.some((q) => !q.done); t += 1 / 30) { R.step(1 / 30, [], null, true); for (const q of R.list) if (!q.done && solids(q.x, q.z, 5).box(q.x, q.z, q.h, 0.9, 2.25)) hits++; }
  ok(R.list.every((q) => q.done), `everybody finishes: ${R.list.map((q) => q.finishT.toFixed(0)).join(', ')} s (${(P.L / R.list[0].finishT * 3.6).toFixed(0)} km/h for the winner)`);
  ok(hits === 0, `never on a kerb or in a building (${hits} frames)`);
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
