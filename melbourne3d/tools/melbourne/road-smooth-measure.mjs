// tools/melbourne/road-smooth-measure.mjs: how smooth the roads are, in numbers (test-road-smooth.cjs runs it in a page; any
// three.js-capable module loader will do). measure(jsUrl) loads the game's own js/terrain.js and js/freeways.js and drives:
//  - every street of the map down its centre line, and every freeway way in each lane, reading the height under a car every
//    0.25 m: `jump` = change of grade from one step to the next (%), `step` = a change of height the grade doesn't explain (m);
//  - both edges of every freeway way: the corner at each point of the edge (degrees), and `wobble`, corners that turn one
//    way and then straight back (what makes an edge look jagged from the driver's seat).
export async function measure(jsUrl) {
  const { terrainHeight } = await import(jsUrl + 'terrain.js');
  const { createFreeways } = await import(jsUrl + 'freeways.js');
  const { GEO } = await import(jsUrl + 'melbourne-geodata.js');
  const t0 = performance.now();
  const F = createFreeways({ scene: { add() {} } });
  const buildMs = Math.round(performance.now() - t0);
  const D = 0.25, LIM = [0.5, 1, 2, 4];
  const tally = () => ({ km: 0, over: LIM.map(() => 0), max: 0, steps: 0, maxStep: 0, bad: [] });
  const run = (T, name, pts, height, start) => {
    // pts: a polyline; the height is read every D m along it
    let y = start, h = [], P = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / D));
      T.km += L / 1000;
      for (let k = 0; k < n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; const v = height(x, z, y); if (v === null) { h.push(null); } else { h.push(v); y = v; } P.push([x, z, L / n]); }
    }
    for (let i = 1; i + 1 < h.length; i++) {
      if (h[i - 1] === null || h[i] === null || h[i + 1] === null) continue;
      const j = Math.abs((h[i + 1] - h[i]) / P[i][2] - (h[i] - h[i - 1]) / P[i - 1][2]) * 100, st = j > 6 ? (j / 100) * P[i][2] : 0;
      LIM.forEach((l, q) => { if (j > l) T.over[q]++; });
      if (st) { T.steps++; T.maxStep = Math.max(T.maxStep, st); }
      if (j > T.max) T.max = j;
      if (j > 1) T.bad.push([+j.toFixed(1), name, Math.round(P[i][0]), Math.round(P[i][1])]);
    }
  };
  const streets = tally(), freeways = tally(), edge = { n: 0, over1_5: 0, over2_5: 0, over4: 0, max: 0, wobble: 0, joins: 0, maxJoin: 0, bad: [] };
  for (const r of GEO.roads) for (let i = 0; i + 3 < r[5].length; i += 2) run(streets, r[0], [[r[5][i], r[5][i + 1]], [r[5][i + 2], r[5][i + 3]]], terrainHeight, 0);
  const deg = 180 / Math.PI, turnOf = (a, b, c) => { let d = Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]); return (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d) * deg; };
  const edges = [];
  for (const w of F.ways) {
    const S = w.S, hw = (s) => s.hw ?? w.hw, nl = Math.max(1, Math.min(5, Math.round(w.lanes)));
    for (let k = 0; k < nl; k++) {
      const pts = S.map((s) => { const o = -hw(s) + 0.7 + ((2 * hw(s) - 1.4) * (k + 0.5)) / nl; return [s.x + s.nx * o, s.z + s.nz * o]; });
      run(freeways, w.name, pts, (x, z, y) => F.surfaceAt(x, z, y), S[0].y);
    }
    for (const side of [-1, 1]) {
      const E = S.map((s) => [s.x + s.nx * side * hw(s), s.z + s.nz * side * hw(s)]);
      let last = 0;
      for (let i = 1; i + 1 < E.length; i++) {
        const t = turnOf(E[i - 1], E[i], E[i + 1]), a = Math.abs(t);
        edge.n++; if (a > 1.5) edge.over1_5++; if (a > 2.5) edge.over2_5++; if (a > 4) edge.over4++;
        edge.max = Math.max(edge.max, a);
        if (a > 0.25 && Math.abs(last) > 0.25 && t * last < 0) edge.wobble++;
        if (a > 2.5) edge.bad.push([+a.toFixed(1), w.name, Math.round(E[i][0]), Math.round(E[i][1])]);
        last = t;
      }
      edges.push({ w, side, a: E[0], a2: E[1], b: E[E.length - 1], b2: E[E.length - 2] });
    }
  }
  // the edges' gaps where one way's end carries straight on as the next way's start
  for (const p of edges) for (const q of edges) {
    if (p.w === q.w || p.side !== q.side) continue;
    const A = p.w.S[p.w.S.length - 1], B = q.w.S[0];
    if (Math.hypot(A.x - B.x, A.z - B.z) > 1 || A.ux * B.ux + A.uz * B.uz < 0.97) continue;
    const g = Math.hypot(p.b[0] - q.a[0], p.b[1] - q.a[1]);
    if (g > 0.05) edge.joins++;
    edge.maxJoin = Math.max(edge.maxJoin, g);
  }
  const tidy = (T) => ({ km: +T.km.toFixed(0), jumpsPerKm: Object.fromEntries(LIM.map((l, q) => [`>${l}%`, +(T.over[q] / T.km).toFixed(2)])), maxJump: +T.max.toFixed(1), steps: T.steps, maxStep: +T.maxStep.toFixed(3), worst: T.bad.sort((a, b) => b[0] - a[0]).slice(0, 12) });
  edge.bad = edge.bad.sort((a, b) => b[0] - a[0]).slice(0, 8); edge.max = +edge.max.toFixed(1); edge.maxJoin = +edge.maxJoin.toFixed(2);
  return { buildMs, triangles: F.stats.triangles, streets: tidy(streets), freeways: tidy(freeways), edge };
}
