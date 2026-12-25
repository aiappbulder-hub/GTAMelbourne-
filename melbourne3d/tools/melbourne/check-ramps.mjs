// Drives every freeway way (js/freeways.js), left lane, middle and right, both ways, in half-metre steps in plain node and
// fails on a step over 10 cm (30 cm where two carriageways' edges overlap), a solid thing in a lane, or a loose end in the
// air; then drives the joined routes (FREEWAYS.linkRoutes) end to end with the height carried along.
//   THREE_DIR=/path/to/three node tools/melbourne/check-ramps.mjs
import { imp } from './freeway-node.mjs';
const THREE = await import('three/webgpu');
const { createFreeways } = await imp('freeways.js'), { terrainHeight: T } = await imp('terrain.js'), { FREEWAYS } = await imp('freeway-data.js');
const f = createFreeways({ scene: new THREE.Scene() });
const G = new Map();
for (const c of f.colliders) for (let i = Math.floor(c.minX / 16); i <= Math.floor(c.maxX / 16); i++) for (let j = Math.floor(c.minZ / 16); j <= Math.floor(c.maxZ / 16); j++) { const k = i * 99991 + j; (G.get(k) || G.set(k, []).get(k)).push(c); }
const hit = (x, z, y, r = 0.95) => (G.get(Math.floor(x / 16) * 99991 + Math.floor(z / 16)) || []).find((c) => {
  if (y + 1.4 < c.minY || y + 0.5 > c.maxY) return false;
  const o = c.obb; let dx, dz;
  if (o) { const u = x - o.cx, v = z - o.cz; dx = Math.max(0, Math.abs(u * o.cs - v * o.sn) - o.hx); dz = Math.max(0, Math.abs(u * o.sn + v * o.cs) - o.hz); } else { dx = Math.max(c.minX - x, 0, x - c.maxX); dz = Math.max(c.minZ - z, 0, z - c.maxZ); }
  return Math.hypot(dx, dz) < r;
});
const EDGE_OF_MAP = [1, 2]; // (the West Gate Freeway's west ends, at the edge of the map)
const line = (S, side) => { const P = []; for (let i = 0; i + 1 < S.length; i++) { const a = S[i], b = S[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)); for (let k = 0; k < n; k++) { const t = k / n, o = side * (a.hw + (b.hw - a.hw) * t - 1.9); P.push([a.x + (b.x - a.x) * t + (a.nx + (b.nx - a.nx) * t) * o, a.z + (b.z - a.z) * t + (a.nz + (b.nz - a.nz) * t) * o, a.y + (b.y - a.y) * t]); } } return P; };
const bad = []; let metres = 0;
function run(P, what, most) {
  let y = P[0][2] + 0.05, px = P[0];
  for (const p of P) {
    const s = f.surfaceAt(p[0], p[1], y), g = s === null ? T(p[0], p[1]) : s, d = Math.hypot(p[0] - px[0], p[1] - px[1]);
    if (Math.abs(g - y) > most + d * 0.13 && p !== P[0]) bad.push(`${what}: step ${(g - y).toFixed(2)} at ${p[0].toFixed(0)}, ${p[1].toFixed(0)}`);
    const c = hit(p[0], p[1], g); if (c) bad.push(`${what}: ${c.what || 'pillar'} at ${p[0].toFixed(0)}, ${p[1].toFixed(0)}`);
    metres += d; px = p; y = g;
  }
}
for (const w of f.ways) if (!EDGE_OF_MAP.includes(w.wi)) for (const side of [-1, 0, 1]) { const P = line(w.S, side); run(P, `${w.wi} ${w.name} ${side}`, 0.3); run(P.reverse(), `${w.wi} ${w.name} ${side} back`, 0.3); }
let worst = 0;
for (const r of FREEWAYS.linkRoutes) { const P = r.flatMap((wi) => line(f.ways[wi].S, 0)).slice(r[0] === 2 ? 4 : 0), before = bad.length; let y = P[0][2] + 0.05;
  run(P, 'route ' + r.join('>'), 0.2); for (const p of P) { const g = f.surfaceAt(p[0], p[1], y) ?? T(p[0], p[1]); if (p !== P[0]) worst = Math.max(worst, Math.abs(g - y)); y = g; }
  console.log(`${bad.length === before ? 'ok  ' : 'BAD '} ${r.map((i) => f.ways[i].name + ' ' + i).join(' > ')}`); }
for (const w of f.ways) if (!EDGE_OF_MAP.includes(w.wi)) for (const s of [w.S[0], w.S[w.S.length - 1]]) if (Math.abs(s.h) > 1 && f.surfaceAt(s.x, s.z, s.y, w.wi) === null && !f.ways.some((o) => o !== w && o.S.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 2))) bad.push(`${w.wi} ${w.name}: loose end ${s.h.toFixed(1)} m up at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`);
// the traffic's lanes wired together (js/freeway-merge.js), and 10 minutes of it: every ramp used, nobody lost
const { wireRamps } = await imp('freeway-merge.js');
const lanes = f.lanes; let total = 0;
for (const l of lanes) { l.cum = [0]; for (let i = 1; i < l.pts.length; i++) l.cum.push(l.cum[i - 1] + l.pts[i].distanceTo(l.pts[i - 1])); l.len = l.cum[l.cum.length - 1]; l.cars = []; for (let u = 20; u < l.len - 12; u += 130) l.cars.push({ u, v: l.speed, y: 0, lane: l }); total += l.cars.length; }
const merge = wireRamps(lanes); let hops = 0; const used = new Set();
for (let t = 0; t < 600; t += 0.1) for (const l of lanes) for (const c of l.cars.slice()) { const b = c.u; c.v = Math.min(l.speed, c.v + 0.3); c.u += c.v * 0.1; const to = merge.step(c, l, b); if (to) { l.cars.splice(l.cars.indexOf(c), 1); c.u = to[1]; to[0].cars.push(c); hops++; used.add(l); used.add(to[0]); } else if (c.u >= l.len) c.u -= l.len; }
console.log(`${lanes.filter((l) => l.fwy).length} freeway lanes: ${lanes.filter((l) => l.join).length} run into another, ${lanes.reduce((s, l) => s + (l.exits || []).length, 0)} exits; ${hops} changes in 10 min, cars ${total} -> ${lanes.reduce((s, l) => s + l.cars.length, 0)}, emptiest lane ${Math.min(...lanes.map((l) => l.cars.length))}`);
if (total !== lanes.reduce((s, l) => s + l.cars.length, 0)) bad.push('cars lost');
console.log(`${f.ways.length} ways, ${FREEWAYS.linkRoutes.length} routes, ${(metres / 1000).toFixed(0)} km driven, biggest step on a route ${worst.toFixed(2)} m; faults: ${bad.length}`);
for (const b of bad.slice(0, 30)) console.log('  ' + b);
process.exit(bad.length ? 1 : 0);
