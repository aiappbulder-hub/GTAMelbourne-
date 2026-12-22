// The freeways' lines made smooth (used by js/freeways.js at load, no three.js here so node can run it). The data
// (js/freeway-data.js) has a sample about every 8 m, its position rounded to 0.1 m and its height to 0.1 m over the
// ground: drawn as it is, the edges wobble and kink, and the grade breaks at every sample. smoothFreeways() returns the
// same ways with
//  1. the centre lines eased (each sample moves at most MOVE m) along whole chains of ways, straight through their joins;
//  2. one continuous height line per chain: vertical curves instead of breaks, always over the ground at grade, with the
//     headroom over a street kept, and a ramp that overlaps a bigger road tied to that road's surface;
//  3. new samples along a cubic through the eased ones, closer together the tighter the bend, each with its own heading
//     (ux, uz), normal (nx, nz), grade `g` and half width `hw` (a way that meets a wider one flares out to its width).
// Everything built from a way (deck, paint, barriers, undersides, walls, colliders, the ground under a car, the traffic's
// lanes) uses these samples, so it all shares one edge.
const MOVE = 0.22, MOVE_CUT = 0.04; // m a sample may move sideways; by an open cutting, whose hole in the land is already cut
const JOIN = 0.8; // m: samples of two ways this close are one point
const FLARE = 50; // m over which a way widens to a wider one it meets
const TURN = 0.022, BREAK = 0.006, MAX_SPLIT = 8; // radians of turn, and change of grade, per new sample

export function smoothFreeways(tuples, { terrain, level = () => false }) {
  const ways = tuples.map(([name, kind, width, lanes, flat, opts], wi) => ({ name, kind, width, lanes, opts, wi, N: [], fixed: !!(opts && opts.tube), flat }));
  // --- points: one per sample, shared where ways meet ---------------------------------------------------------------
  const nodes = [], grid = new Map();
  for (const w of ways) {
    const f = w.flat;
    for (let i = 0; i < f.length; i += 4) {
      const x = f[i], z = f[i + 1], ix = Math.floor(x / 4), iz = Math.floor(z / 4);
      let n = null;
      for (let a = -1; a <= 1 && !n; a++) for (let b = -1; b <= 1 && !n; b++) for (const q of grid.get((ix + a) * 65536 + iz + b) || []) if (q.w !== w.wi && Math.hypot(q.x0 - x, q.z0 - z) < JOIN && Math.abs(q.h - f[i + 2]) < 1) { n = q; break; }
      if (!n) {
        n = { x, z, x0: x, z0: z, h: f[i + 2], w: w.wi, uses: 0, cov: f[i + 3] === 1, move: MOVE, placed: false };
        nodes.push(n);
        const k = ix * 65536 + iz;
        (grid.get(k) || grid.set(k, []).get(k)).push(n);
      }
      n.uses++;
      if (w.fixed) n.move = 0;
      w.N.push(n);
    }
  }
  for (const w of ways) w.N.forEach((n, i) => {
    const deep = (q) => q && !q.cov && q.h < -0.05;
    if (deep(n) || deep(w.N[i - 1]) || deep(w.N[i + 1])) n.move = Math.min(n.move, MOVE_CUT);
    if (deep(n) && n.h < -0.3) { n.hole = true; } else if ((deep(w.N[i - 1]) && w.N[i - 1].h < -0.3) || (deep(w.N[i + 1]) && w.N[i + 1].h < -0.3)) n.byHole = true;
    if (w.opts && w.opts.street && (w.opts.street.includes(i) || w.opts.street.includes(i - 1))) n.street = true;
  });
  // --- chains: each way end goes on into the end that carries straight on ---------------------------------------------
  const ends = new Map();
  for (const w of ways) if (w.N.length > 1) for (const e of [0, 1]) {
    const n = e ? w.N[w.N.length - 1] : w.N[0], p = e ? w.N[w.N.length - 2] : w.N[1], L = Math.hypot(n.x - p.x, n.z - p.z) || 1;
    (ends.get(n) || ends.set(n, []).get(n)).push({ w, e, dx: (n.x - p.x) / L, dz: (n.z - p.z) / L, mate: null });
  }
  for (const list of ends.values()) {
    const pairs = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], d = -(a.dx * b.dx + a.dz * b.dz);
      if (a.w !== b.w && d > 0.94) pairs.push([d - Math.abs(a.w.width - b.w.width) * 0.004 - (a.e === b.e ? 0.03 : 0), a, b]);
    }
    for (const [, a, b] of pairs.sort((p, q) => q[0] - p[0])) if (!a.mate && !b.mate) { a.mate = b; b.mate = a; }
  }
  for (const w of ways) w.end = [0, 1].map((e) => (w.N.length > 1 ? ends.get(e ? w.N[w.N.length - 1] : w.N[0]).find((q) => q.w === w && q.e === e) : { mate: null }));
  const chains = [], used = new Set();
  for (const w0 of ways) {
    if (used.has(w0) || w0.N.length < 2) continue;
    // back to the chain's start, then forward
    let w = w0, e = 0;
    for (const seen = new Set([w0]); w.end[e].mate && !seen.has(w.end[e].mate.w);) { const m = w.end[e].mate; w = m.w; e = 1 - m.e; seen.add(w); }
    const P = [], parts = [];
    for (;;) {
      used.add(w);
      const L = e === 0 ? w.N : w.N.slice().reverse();
      parts.push([w, P.length ? P.length - 1 : 0, e === 1]);
      for (const n of L) if (n !== P[P.length - 1]) P.push(n);
      const m = w.end[1 - e].mate;
      if (!m || used.has(m.w)) break;
      w = m.w; e = m.e;
    }
    const len = P.reduce((s, n, i) => s + (i ? Math.hypot(n.x - P[i - 1].x, n.z - P[i - 1].z) : 0), 0);
    chains.push({ P, parts, rank: len * Math.max(...parts.map(([q]) => q.width)) * (parts.some(([q]) => q.kind === 0) ? 10 : 1) });
  }
  chains.sort((a, b) => b.rank - a.rank); // (the main roads first: the ramps then fit themselves to them)
  // each point's place on the cubic through its four neighbours: the weights (a line at the ends)
  const weights = (D) => D.map((d, i) => {
    if (i === 0 || i === D.length - 1) return null;
    const J = i > 1 && i < D.length - 2 ? [-2, -1, 1, 2] : i > 1 ? [-2, -1, 1] : i < D.length - 2 ? [-1, 1, 2] : [-1, 1];
    return J.map((j) => { let q = 1; for (const k of J) if (k !== j) q *= (d - D[i + k]) / (D[i + j] - D[i + k]); return [j, q]; });
  });
  const along = (P) => { const D = [0]; for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.max(0.3, Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z))); return D; };

  // --- 1. the centre lines ----------------------------------------------------------------------------------------------
  for (const c of chains) {
    const { P } = c, W = weights(along(P));
    for (let it = 0; it < 40; it++) for (let i = 1; i + 1 < P.length; i++) {
      const n = P[i];
      if (n.placed || !n.move) continue;
      let x = 0, z = 0;
      for (const [j, q] of W[i]) { x += P[i + j].x * q; z += P[i + j].z * q; }
      x = n.x + (x - n.x) * 0.5 - n.x0; z = n.z + (z - n.z) * 0.5 - n.z0;
      const d = Math.hypot(x, z), k = d > n.move ? n.move / d : 1;
      n.x = n.x0 + x * k; n.z = n.z0 + z * k;
    }
    for (const n of P) n.placed = true;
  }
  // --- half widths: flared to a wider way at a join ----------------------------------------------------------------------
  for (const w of ways) {
    const D = along(w.N), T = D[D.length - 1], flare = [0, 1].map((e) => {
      if (w.N.length < 2 || w.fixed) return 0;
      const me = w.end[e], at = ends.get(e ? w.N[w.N.length - 1] : w.N[0]);
      let most = w.width;
      for (const o of at) if (o.w !== w && o.w.width > most && Math.abs(me.dx * o.dx + me.dz * o.dz) > 0.94) most = o.w.width;
      return (most - w.width) / 2;
    });
    w.hwAt = (d) => { let m = 0; [d, T - d].forEach((q, e) => { if (flare[e] > 0) { const t = Math.max(0, 1 - q / Math.min(FLARE, Math.max(12, T))); m = Math.max(m, flare[e] * t * t * (3 - 2 * t)); } }); return w.width / 2 + m; };
    w.D = D;
  }
  // --- 2. the heights -----------------------------------------------------------------------------------------------------
  // the ground's highest point across the road at a sample
  const across = (n, u, hw) => { let m = -1e9; for (const o of [-1, -0.5, 0, 0.5, 1]) m = Math.max(m, terrain(n.x - u[1] * o * hw, n.z + u[0] * o * hw)); return m; };
  const done = [], dIndex = new Map(); // the segments whose heights are settled, by 32 m cell
  const deckAt = (x, z, y) => {
    let best = null;
    for (const s of dIndex.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32)) || []) {
      const dx = x - s.a.x, dz = z - s.a.z, a = dx * s.ux + dz * s.uz;
      if (a < 0 || a > s.L || Math.abs(dx * s.uz - dz * s.ux) > s.hw) continue;
      const q = s.a.y + ((s.b.y - s.a.y) * a) / s.L;
      if (Math.abs(q - y) < 0.9 && (best === null || Math.abs(q - y) < Math.abs(best - y))) best = q;
    }
    return best;
  };
  for (const n of nodes) { n.t = terrain(n.x, n.z); n.raw = n.t + n.h; n.y = null; }
  for (const c of chains) {
    const { P } = c, D = along(P), W = weights(D), own = new Array(P.length);
    for (const [w, i0, rev] of c.parts) for (let i = 0; i < w.N.length; i++) { const T = w.D[w.N.length - 1]; own[i0 + i] = { hw: w.hwAt(rev ? T - w.D[w.N.length - 1 - i] : w.D[i]), w }; }
    const heading = P.map((_, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / L, (b.z - a.z) / L]; });
    const lo = [], hi = [], y = [];
    P.forEach((n, i) => {
      const u = heading[i], hw = own[i].hw, end = i === 0 || i === P.length - 1;
      if (n.y !== null) { lo[i] = hi[i] = y[i] = n.y; return; }
      const g = n.cov || n.hole ? n.t : across(n, u, hw - 0.5);
      let a, b;
      if (n.cov) { a = n.raw - 0.45; b = n.raw + 0.15; }
      else if (n.hole) { a = n.raw - 0.35; b = Math.min(n.raw + 0.35, n.t - 0.05); }
      else if (n.h > 0.3) { const s = level(n.x, n.z); a = Math.max(g + 0.05, n.raw - (n.street ? 0 : s ? 0.12 : 0.35)); b = Math.max(a, n.raw + (s ? 0.12 : 0.6)); }
      else if (n.byHole) { a = Math.min(n.raw, n.t + 0.03); b = n.t + 0.4; }
      else { a = Math.min(g, n.t + 0.7) + 0.03; b = a + 0.35; if (end && n.uses === 1) b = a; }
      // over or beside a road already settled: on its surface
      if (!n.cov) {
        let sum = 0, k = 0, tight = false;
        for (const o of [0, -0.5, 0.5, -1, 1]) { const q = deckAt(n.x - u[1] * o * hw, n.z + u[0] * o * hw, n.raw); if (q !== null) { sum += q; k++; if (Math.abs(o) < 0.9) tight = true; } }
        if (k) { const q = sum / k, m = (tight ? 0.01 : 0.03) + Math.max(0, Math.abs(q - n.raw) - 0.3) * 1.6; a = Math.max(a, q - m); b = Math.min(b, q + m); if (a > b) a = b = Math.min(Math.max(q, a), Math.max(a, b)); }
      }
      lo[i] = a; hi[i] = Math.max(a, b); y[i] = Math.min(hi[i], Math.max(lo[i], n.raw));
    });
    const relax = (its) => {
      for (let it = 0; it < its; it++) for (let q = 1; q + 1 < P.length; q++) {
        const i = it & 1 ? P.length - 1 - q : q;
        if (lo[i] === hi[i]) continue;
        let v = 0;
        for (const [j, k] of W[i]) v += y[i + j] * k;
        v = y[i] + (v - y[i]) * 0.6;
        y[i] = v < lo[i] ? lo[i] : v > hi[i] ? hi[i] : v;
      }
    };
    relax(160);
    // the ground between two samples may bulge over the road: lift both
    for (let round = 0; round < 3; round++) {
      let any = false;
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], b = P[i + 1];
        if (a.cov || b.cov || a.hole || b.hole || a.byHole || b.byHole || Math.max(a.h, b.h) > 2) continue;
        let over = 0;
        for (const f of [0.25, 0.5, 0.75]) for (const k of [-1, 0, 1]) {
          const o = k * (own[i].hw - 0.5), u = heading[i];
          over = Math.max(over, terrain(a.x + (b.x - a.x) * f - u[1] * o, a.z + (b.z - a.z) * f + u[0] * o) + 0.025 - (y[i] + (y[i + 1] - y[i]) * f));
        }
        if (over <= 0.002) continue;
        any = true;
        for (const j of [i, i + 1]) if (P[j].y === null) { lo[j] = Math.max(lo[j], Math.min(y[j] + over, P[j].t + 0.9)); hi[j] = Math.max(hi[j], lo[j]); y[j] = Math.max(y[j], lo[j]); }
      }
      if (!any) break;
      relax(40);
    }
    P.forEach((n, i) => { n.y = y[i]; });
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      if ((a.cov && b.cov) || L < 0.05) continue;
      const s = { a, b, L, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L, hw: (own[i].hw + own[i + 1].hw) / 2 }, r = s.hw + 1;
      done.push(s);
      for (let ix = Math.floor((Math.min(a.x, b.x) - r) / 32); ix <= Math.floor((Math.max(a.x, b.x) + r) / 32); ix++) for (let iz = Math.floor((Math.min(a.z, b.z) - r) / 32); iz <= Math.floor((Math.max(a.z, b.z) + r) / 32); iz++) { const k = ix * 65536 + iz; (dIndex.get(k) || dIndex.set(k, []).get(k)).push(s); }
    }
    // the slope of the line at each point (per metre along it), for the cubic between them
    c.T = P.map((n, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], h0 = i ? D[i] - D[i - 1] : 0, h1 = i + 1 < P.length ? D[i + 1] - D[i] : 0;
      const d = (k) => (!h0 ? (b[k] - n[k]) / h1 : !h1 ? (n[k] - a[k]) / h0 : (((n[k] - a[k]) / h0) * h1 + ((b[k] - n[k]) / h1) * h0) / (h0 + h1));
      return [d('x'), d('z'), d('y')];
    });
  }
  // --- 3. the new samples -------------------------------------------------------------------------------------------------
  for (const c of chains) for (const [w, i0, rev] of c.parts) {
    const n = w.N.length, T = w.N.map((_, i) => { const t = c.T[i0 + (rev ? n - 1 - i : i)]; return rev ? t.map((v) => -v) : t; });
    const S = [], map = [];
    let d = 0;
    const put = (x, z, y, t, i, f, cov, dd) => {
      const L = Math.hypot(t[0], t[1]) || 1, ux = t[0] / L, uz = t[1] / L, g = terrain(x, z);
      S.push({ x, z, y, t: g, h: y - g, cov, tube: w.opts && w.opts.tube, oi: i, f, ux, uz, nx: -uz, nz: ux, g: t[2] / L, hw: w.hwAt(dd) });
    };
    for (let i = 0; i < n; i++) {
      const a = w.N[i], b = w.N[i + 1], ta = T[i], tb = T[i + 1];
      map.push(S.length);
      put(a.x, a.z, a.y, ta, i, 0, a.cov, d);
      if (!b) break;
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 0.01, cov = a.cov && b.cov;
      let turn = Math.abs(Math.atan2(ta[0], ta[1]) - Math.atan2(tb[0], tb[1]));
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      const flare = Math.abs(w.hwAt(d) - w.hwAt(d + L)) > 0.1 ? 2 : 1;
      const k = Math.max(1, Math.min(MAX_SPLIT, Math.floor(L / 1.2), Math.max(flare, Math.ceil(turn / TURN), Math.ceil(Math.abs(ta[2] - tb[2]) / BREAK))));
      for (let q = 1; q < k; q++) {
        const f = q / k, f2 = f * f, f3 = f2 * f, h0 = 2 * f3 - 3 * f2 + 1, h1 = (f3 - 2 * f2 + f) * L, h2 = 3 * f2 - 2 * f3, h3 = (f3 - f2) * L;
        const g0 = (6 * f2 - 6 * f) / L, g1 = 3 * f2 - 4 * f + 1, g3 = 3 * f2 - 2 * f, v = ['x', 'z', 'y'].map((m, j) => a[m] * h0 + ta[j] * h1 + b[m] * h2 + tb[j] * h3);
        put(v[0], v[1], v[2], ['x', 'z', 'y'].map((m, j) => (a[m] - b[m]) * g0 + ta[j] * g1 + tb[j] * g3), i, f, cov, d + f * L);
      }
      d += L;
    }
    S[0].end = -1; S[S.length - 1].end = 1;
    if (w.end[0].mate) S[0].straight = true;
    if (w.end[1].mate) S[S.length - 1].straight = true;
    w.S = S;
    if (w.opts) {
      const o = (w.outOpts = { ...w.opts });
      if (o.piers) o.piers = o.piers.map((i) => map[i]).filter((i) => i !== undefined);
      if (o.street) o.street = o.street.flatMap((i) => { const r = []; for (let k = map[i]; k < (map[i + 1] ?? map[i] + 1); k++) r.push(k); return r; });
    }
  }
  return ways.map((w) => ({ name: w.name, kind: w.kind, width: w.width, hw: w.width / 2, lanes: w.lanes, S: w.S, wi: w.wi, opts: w.outOpts || null, next: w.end[1].mate ? w.end[1].mate.w.wi : -1, prev: w.end[0].mate && w.end[0].mate.e === 1 ? w.end[0].mate.w.wi : -1 }));
}
