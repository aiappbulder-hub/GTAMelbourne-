// Builds js/freeway-links.js: the ramps and carriageways OpenStreetMap's extract left out of js/melbourne-freeways.js, so a
// ramp that ended in the air (or beside the road it serves) meets it. Run through tools/melbourne/freeway-node.mjs's stubs:
//   node melbourne3d/tools/melbourne/build-freeway-links.mjs   (set THREE_DIR to an unpacked three@0.187 package)
// Every link is a Hermite path through `via` points between two ends. An end is a way's own end ({ way, e: 0|1 }), a place in
// a carriageway's outer lane ({ on: way, near: [x, z], side: -1 left, 1 right }) or a street ({ at: [x, z], dir: [x, z] }).
import fs from 'node:fs';
import { imp, JS } from './freeway-node.mjs';
const { terrainHeight: T } = await imp('terrain.js');
const { FREEWAYS_BASE } = await imp('freeway-data.js');
const { smoothFreeways } = await imp('freeway-smooth.js');
const { blockAt } = await imp('melbourne-config.js');
const { GEO } = await imp('melbourne-geodata.js');
const W = smoothFreeways(FREEWAYS_BASE.ways, { terrain: T });
const RG = GEO.roadGraph, SEG = [];
for (const l of RG.links) { const p = [RG.nodes[2 * l[0]], RG.nodes[2 * l[0] + 1], ...l[6], RG.nodes[2 * l[1]], RG.nodes[2 * l[1] + 1]]; for (let i = 0; i + 3 < p.length; i += 2) SEG.push([p[i], p[i + 1], p[i + 2], p[i + 3], l[3]]); }
const streetEdge = (x, z) => { let b = 1e9; for (const [ax, az, bx, bz, w] of SEG) { if (Math.abs(ax - x) > 400 || Math.abs(az - z) > 400) continue; const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); b = Math.min(b, Math.hypot(x - ax - dx * t, z - az - dz * t) - w / 2); } return b; };

const LINKS = [
  // CityLink citybound's exit to the West Gate Tunnel and Footscray Road, and the two ramps back on to CityLink outbound
  { name: 'Footscray Road Exit', w: 6.5, n: 1, a: { on: 47, near: [-2112, -2197], side: -1 }, via: [{ on: 47, near: [-2185, -2137], side: -1, gap: 0.8 }], b: { way: 28, e: 0 } },
  { name: 'CityLink Entry', w: 6.5, n: 1, a: { way: 42, e: 1 }, via: [{ on: 51, near: [-2275, -2085], side: -1, gap: 0.8 }], b: { on: 48, near: [-2190, -2152], side: -1 } },
  // the West Gate Tunnel's city end, down to Footscray Road
  { name: 'Footscray Road City Ramp', w: 9.5, n: 2, a: { way: 63, e: 1 }, via: [[-2500, -1790, 0.9, 0.43], [-2450, -1766, 0.9, 0.43], [-2396, -1745, 0.96, 0.27]], b: { at: [-2306, -1728.6], dir: [0.99, 0.08] } },
  { name: 'Power Street Entry', w: 6.5, n: 1, a: { way: 117, e: 1 }, via: [{ on: 114, near: [-598, 1120], side: -1, gap: 0.8 }], b: { on: 114, near: [-553, 1121.5], side: -1 } },
  { name: 'Batman Avenue Exit', w: 6.5, n: 1, a: { on: 129, near: [1252, 1880], side: -1 }, via: [{ on: 126, near: [1237, 1840], side: -1, gap: 0.8 }], b: { way: 125, e: 0 } },
  { name: 'Montague Street Entry', w: 6.5, n: 1, a: { way: 105, e: 1 }, b: { on: 99, near: [-2405, 397], side: 1 } },
  { name: 'Cook Street Entry', w: 6.5, n: 1, a: { way: 38, e: 1 }, b: { on: 33, near: [-3600, 72], side: -1 } },
  { name: 'Todd Road Exit', w: 6.5, n: 1, a: { on: 17, near: [-3470, 121], side: -1 }, b: { way: 44, e: 0 } },
  { name: 'Todd Road Link', w: 6.5, n: 1, a: { way: 44, e: 1 }, b: { on: 32, near: [-3850, 103], side: 1 } },
  { name: 'Cook Street Exit', w: 6.5, n: 1, a: { on: 19, near: [-4700, 185], side: -1 }, b: { way: 16, e: 0 } },
  { name: 'Cook Street Entry', w: 6.5, n: 1, a: { way: 23, e: 1 }, b: { on: 19, near: [-4250, 78], side: -1 } },
  { name: 'Prohasky Street Entry', w: 6.5, n: 1, a: { way: 24, e: 1 }, b: { way: 27, e: 0 } },
  { name: 'Todd Road Entry', w: 6.5, n: 1, a: { way: 27, e: 1 }, b: { on: 14, near: [-4948, 279], side: -1 } },
  // the West Gate Tunnel's road, which comes to the ground at Yarraville (js/freeway-data.js), out to Williamstown Road and back
  { name: 'Williamstown Road Exit', w: 9.5, n: 2, a: { way: 3, e: 1 }, via: [[-5270, -2167, -0.92, 0.38]], b: { at: [-5424, -2121], dir: [-0.97, 0.2] } },
  { name: 'Williamstown Road Entry', w: 9.5, n: 2, a: { at: [-5352, -2209], dir: [0.95, 0.3] }, b: { way: 4, e: 0 } },
  // the carriageways one way of each pair was missing: the West Gate Bridge inbound, and CityLink citybound from Flemington
  { name: 'West Gate Freeway', kind: 0, w: 16.5, n: 4, a: { way: 0, e: 1 }, b: { way: 13, e: 0 }, beside: [14, 15, 5, 6] },
  { name: 'CityLink', kind: 0, w: 16.5, n: 4, a: { free: 91, off: 17.4 }, b: { way: 92, e: 0 }, beside: [48, 93, 91] },
  { name: 'Flemington Road Exit', w: 9.5, n: 2, a: { way: 91, e: 1 }, via: [[-1290, -3650, 0.98, 0.2]], b: { at: [-1060, -3440], dir: [0.45, 0.89] } },
  { name: 'Flemington Road Entry', w: 9.5, n: 2, a: { at: [-1144, -3287], dir: [-0.45, -0.89] }, via: [[-1262, -3555, -0.8, -0.6]], b: { link: 'N', e: 0 } },
  // the West Gate Bridge's west end: off to Melbourne Road, and on from under the freeway round a loop
  { name: 'Melbourne Road Exit', w: 6.5, n: 1, a: { on: 5, near: [-6746, -1133], side: -1 }, via: [{ on: 5, near: [-6805, -1173], side: -1, gap: 0.8, h: 25.5 }, { on: 6, near: [-6962, -1260], side: -1, gap: 3, h: 13 }], b: { at: [-7054, -1120], dir: [-0.55, 0.83] } },
  { name: 'West Gate Entry', w: 6.5, n: 1, a: { at: [-6944, -1239], dir: [0.47, -0.88] }, via: [[-6914, -1318, 0, -1], [-6958, -1378, -0.97, -0.25], [-7070, -1401, -1, 0], [-7105, -1368, 0.05, 1], { on: 2, near: [-7070, -1321], side: -1, gap: 0.8 }], b: { on: 2, near: [-6992, -1290], side: -1 } }
];
const endOf = (w, e) => { const s = w.S[e ? w.S.length - 1 : 0]; return { x: s.x, z: s.z, ux: s.ux, uz: s.uz, h: s.h, g: s.g, tied: true }; };
const built = {};
const place = (q, w) => {
  if (q.way !== undefined) { const r = endOf(W[q.way], q.e), f = W[q.way]; return r; }
  if (q.link) return built[q.link];
  if (q.at) { const L = Math.hypot(...q.dir); return { x: q.at[0], z: q.at[1], ux: q.dir[0] / L, uz: q.dir[1] / L, h: 0, g: 0, street: true }; }
  let b = null, bd = 1e9; for (const s of W[q.on].S) { const d = Math.hypot(s.x - q.near[0], s.z - q.near[1]); if (d < bd) { bd = d; b = s; } }
  const o = q.side * (q.gap === undefined ? b.hw - w / 2 - 0.5 : b.hw + w / 2 + q.gap); // (its lane is the carriageway's outer one)
  return { x: b.x + b.nx * o, z: b.z + b.nz * o, ux: b.ux, uz: b.uz, h: b.h, g: b.g, on: q.on };
};
const herm = (p, q, out) => { const L = Math.hypot(q.x - p.x, q.z - p.z) * 1.02, N = Math.max(3, Math.round(L)); for (let i = out.length ? 1 : 0; i <= N; i++) { const t = i / N, t2 = t * t, t3 = t2 * t, a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, c = 3 * t2 - 2 * t3, d = t3 - t2; out.push([a * p.x + b * p.ux * L + c * q.x + d * q.ux * L, a * p.z + b * p.uz * L + c * q.z + d * q.uz * L]); } };
const resample = (P, step) => { const D = [0]; for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); const T0 = D[D.length - 1], n = Math.round(T0 / step), out = []; let k = 0; for (let i = 0; i <= n; i++) { const d = (T0 * i) / n; while (k < D.length - 2 && D[k + 1] < d) k++; const f = (d - D[k]) / (D[k + 1] - D[k] || 1); out.push([P[k][0] + (P[k + 1][0] - P[k][0]) * f, P[k][1] + (P[k + 1][1] - P[k][1]) * f, d]); } return out; };
const out = [];
for (const l of LINKS) {
  let P, H, A, B;
  if (l.beside) {
    // the neighbour's line, run backwards, moved over by the distance at its two tied ends
    let R = l.beside.flatMap((wi) => W[wi].S); // (in the neighbour's direction)
    R = R.filter((s, i) => !i || Math.hypot(s.x - R[i - 1].x, s.z - R[i - 1].z) > 0.5).reverse();
    B = place(l.b, l.w);
    const off = (e) => { let b = null, bd = 1e9, bi = 0; R.forEach((s, i) => { const d = Math.hypot(s.x - e.x, s.z - e.z); if (d < bd) { bd = d; b = s; bi = i; } }); return [bi, (e.x - b.x) * b.nx + (e.z - b.z) * b.nz]; };
    const [ib, ob] = off(B);
    if (l.a.free !== undefined) { const s = R[0], o = Math.sign(ob) * l.a.off; A = { x: s.x + s.nx * o, z: s.z + s.nz * o, ux: -s.ux, uz: -s.uz, h: s.h, g: 0 }; built.N = { ...A, tied: true }; } else A = place(l.a, l.w);
    const [ia, oa] = off(A);
    const Q = []; let run = 0; const all = [];
    for (let i = ia; i <= ib; i++) { if (i > ia) run += Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z); all.push(run); }
    for (let i = ia; i <= ib; i++) { const d = all[i - ia], e = run - d, mid = Math.sign(oa) * Math.max(l.w / 2 + R[i].hw + 0.1, 17.4), k = (q) => { const t = Math.min(1, q / 160); return t * t * (3 - 2 * t); };
      let o = mid; o = oa + (o - oa) * k(d); o = ob + (o - ob) * k(e);
      const x = R[i].x + R[i].nx * o, z = R[i].z + R[i].nz * o, yn = R[i].y - T(x, z);
      Q.push([x, z, A.h + (yn - A.h) * k(d) ]); const q = Q[Q.length - 1]; q[2] = B.h + (q[2] - B.h) * k(e); }
    Q[0][0] = A.x; Q[0][1] = A.z; Q[Q.length - 1][0] = B.x; Q[Q.length - 1][1] = B.z;
    P = resample(Q, 8); const D = [0]; for (let i = 1; i < Q.length; i++) D.push(D[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
    let k = 0; H = P.map(([, , d]) => { while (k < D.length - 2 && D[k + 1] < d) k++; const f = (d - D[k]) / (D[k + 1] - D[k] || 1); return Q[k][2] + (Q[k + 1][2] - Q[k][2]) * f; });
  } else {
    A = place(l.a, l.w); B = place(l.b, l.w);
    const keys = [];
    const pts = [A, ...(l.via || []).map((v) => { if (!Array.isArray(v)) { const q = place(v, l.w); if (v.h !== undefined) { q.h = v.h; q.g = -0.06; } return q; } const [x, z, ux, uz] = v; const L = Math.hypot(ux, uz); return { x, z, ux: ux / L, uz: uz / L }; }), B], fine = [];
    for (let i = 0; i + 1 < pts.length; i++) { if (pts[i].h !== undefined) keys.push([fine.length ? fine.length - 1 : 0, pts[i]]); herm(pts[i], pts[i + 1], fine); }
    keys.push([fine.length - 1, B]);
    const cum = [0]; for (let i = 1; i < fine.length; i++) cum.push(cum[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
    P = resample(fine, 8);
    // the height over the ground between the ends' absolute heights, easing in and out over the ends' own grades
    const low = keys.every(([, k]) => k.h < 1);
    H = P.map(([x, z, dd]) => {
      let j = 0; while (j < keys.length - 2 && cum[keys[j + 1][0]] < dd) j++;
      const p = keys[j][1], q = keys[j + 1][1], L = cum[keys[j + 1][0]] - cum[keys[j][0]], t = Math.min(1, (dd - cum[keys[j][0]]) / L), t2 = t * t, t3 = t2 * t;
      if (low) return p.h + (q.h - p.h) * t;
      const ya = T(p.x, p.z) + p.h, yb = T(q.x, q.z) + q.h, line = ya + (yb - ya) * t, cub = (2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * p.g * L + (3 * t2 - 2 * t3) * yb + (t3 - t2) * q.g * L;
      return Math.max(0, (Math.abs(p.g) + Math.abs(q.g) > 0.02 ? cub * 0.7 + line * 0.3 : line) - T(x, z));
    });
  }
  let kerb = 0; P.forEach(([x, z], i) => { const b = blockAt(x, z); if (b && H[i] < 1) kerb++; });
  const flat = []; P.forEach(([x, z], i) => flat.push(+x.toFixed(1), +z.toFixed(1), +H[i].toFixed(1), 0));
  const dirs = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; });
  const piers = [], street = []; let last = -9;
  P.forEach(([x, z], i) => { const off = l.w > 14 ? [-l.w / 4, l.w / 4] : [0]; if (i - last < 4 || H[i] < 3.2) return; if (off.every((o) => streetEdge(x - dirs[i][1] * o, z + dirs[i][0] * o) > 2)) { piers.push(i); last = i; } });
  P.forEach(([x, z], i) => { if (i + 1 < P.length && Math.max(H[i], H[i + 1]) > 0.6 && [-1, 0, 1].some((o) => streetEdge((x + P[i + 1][0]) / 2 - dirs[i][1] * o * l.w / 2, (z + P[i + 1][1]) / 2 + dirs[i][0] * o * l.w / 2) < 1)) street.push(i); });
  const opts = { piers, street }; opts.link = 1;
  let g = 0, turn = 0; for (let i = 1; i < P.length; i++) { const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); g = Math.max(g, Math.abs(T(P[i][0], P[i][1]) + H[i] - T(P[i - 1][0], P[i - 1][1]) - H[i - 1]) / L); turn = Math.max(turn, Math.abs(Math.asin(Math.max(-1, Math.min(1, dirs[i][0] * dirs[i - 1][1] - dirs[i][1] * dirs[i - 1][0])))) / L); }
  const wet = P.filter(([x, z], i) => H[i] < 1 && T(x, z) < -1).length;
  console.log(FREEWAYS_BASE.ways.length + out.length, l.name, `L${P[P.length - 1][2].toFixed(0)} h ${H[0].toFixed(1)}>${H[H.length - 1].toFixed(1)} grade ${(g * 100).toFixed(1)}% radius ${(1 / (turn || 1e-9)).toFixed(0)} kerb ${kerb} piers ${piers.length} street ${street.length} wet ${wet}`);
  out.push([l.name, l.kind ?? 1, l.w, l.n, flat, opts]);
}
fs.writeFileSync(JS + 'freeway-links.js', `// GENERATED by tools/melbourne/build-freeway-links.mjs (do not edit by hand): the ramps and carriageways that join up the\n// freeways' loose ends, appended to FREEWAYS.ways by js/freeway-data.js in the same form as js/melbourne-freeways.js.\nexport const FREEWAY_LINKS = [\n${out.map((w) => JSON.stringify(w)).join(',\n')}\n];\n`);
