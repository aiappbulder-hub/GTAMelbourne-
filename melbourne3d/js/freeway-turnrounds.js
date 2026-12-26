// js/freeway-turnrounds.js: the freeways that ran past the playable area's edge (data only; js/freeway-data.js applies it,
// js/freeway-ends.js puts up the boards). The West Gate's two carriageways ended in mid air past the west edge: both are cut
// short and joined by a flat loop on piers, so a car heading west comes round and heads back east. CityLink's south-eastern
// deck has room for no loop: it is cut at the edge and closed there.
const WEST = { out: 1, back: 2, x: -7043 }; // way ids: westbound (ends west), eastbound (starts west); where both are cut
const CUT = { way: 130, from: 142 }; // CityLink: samples before this one are outside
const L = 70, R = 36, STEP = 7.5; // the loop's reach past the cut, its bulge, its sampling (m)

export const DEAD_ENDS = []; // { kind: 'loop' | 'closed', x, y, z, dx, dz (towards the end), hw }

const slice = (w, a, b) => {
  const [name, kind, width, lanes, flat, opts] = w;
  const o = opts ? { ...opts } : {};
  for (const k of ['piers', 'street']) if (o[k]) o[k] = o[k].filter((i) => i >= a && i < b).map((i) => i - a);
  return [name, kind, width, lanes, flat.slice(a * 4, b * 4), o];
};
const bez = (p, q, r, s, t) => { const u = 1 - t; return u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s; };

export function turnRounds(fw) {
  const ways = [...fw.ways], A = ways[WEST.out], B = ways[WEST.back];
  const a = A[4], b = B[4];
  let i = 0;
  while ((i + 1) * 4 < a.length && a[i * 4] > WEST.x) i++;
  const P = [a[i * 4], a[i * 4 + 1], a[i * 4 + 2]];
  let ux = P[0] - a[(i - 1) * 4], uz = P[1] - a[(i - 1) * 4 + 1];
  const un = Math.hypot(ux, uz); ux /= un; uz /= un;
  let j = 0, best = 1e9; // the eastbound sample abreast of the cut
  for (let k = 0; k * 4 < b.length; k++) { const d = Math.abs((b[k * 4] - P[0]) * ux + (b[k * 4 + 1] - P[1]) * uz); if (d < best) { best = d; j = k; } }
  const Q = [b[j * 4], b[j * 4 + 1], b[j * 4 + 2]];
  ways[WEST.out] = slice(A, 0, i + 1);
  ways[WEST.back] = slice(B, j, b.length / 4);
  const mx = (P[0] + Q[0]) / 2, mz = (P[1] + Q[1]) / 2;
  let nx = P[0] - mx, nz = P[1] - mz;
  const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
  const T = [mx + ux * L, mz + uz * L];
  const halves = [
    [P, [P[0] + ux * L * 0.5, P[1] + uz * L * 0.5], [T[0] + nx * R, T[1] + nz * R], T],
    [T, [T[0] - nx * R, T[1] - nz * R], [Q[0] + ux * L * 0.5, Q[1] + uz * L * 0.5], Q]
  ];
  const pts = [];
  halves.forEach(([p, q, r, s], h) => {
    const n = Math.ceil((Math.hypot(q[0] - p[0], q[1] - p[1]) + Math.hypot(r[0] - q[0], r[1] - q[1]) + Math.hypot(s[0] - r[0], s[1] - r[1])) / STEP);
    for (let k = h; k <= n; k++) {
      const t = k / n, y = P[2] + (Q[2] - P[2]) * ((h + t) / 2);
      pts.push(+bez(p[0], q[0], r[0], s[0], t).toFixed(1), +bez(p[1], q[1], r[1], s[1], t).toFixed(1), +y.toFixed(2), 0);
    }
  });
  const piers = [];
  for (let k = 2; k < pts.length / 4 - 2; k += 4) piers.push(k);
  const loop = ['West Gate Turn Round', A[1], A[2], A[3], pts, { piers, link: 1 }];
  DEAD_ENDS.length = 0;
  DEAD_ENDS.push({ kind: 'loop', x: P[0], z: P[1], y: P[2], dx: ux, dz: uz, hw: A[2] / 2, reach: L });

  const C = ways[CUT.way], c = slice(C, CUT.from, C[4].length / 4);
  ways[CUT.way] = c;
  const e = c[4], ex = e[0] - e[4], ez = e[1] - e[5], en = Math.hypot(ex, ez) || 1;
  DEAD_ENDS.push({ kind: 'closed', x: e[0], z: e[1], y: e[2], dx: ex / en, dz: ez / en, hw: C[2] / 2, reach: 0 });
  return { fw: { ...fw, ways }, loops: [loop] };
}
