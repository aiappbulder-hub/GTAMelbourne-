// The freeways as streets for the GPS (js/gps.js): one-way links along each carriageway's left lane (js/freeways.js ways),
// joined where ways meet, where a ramp merges or leaves part-way along, and to the street at a ramp's foot. No three.js here.
//   freewayGraph(ways, RG, firstNode) -> { nodes: [x, z, ...], links: [{ a, b, w, lanes, dir: 1, xs, zs, ys, fwy: true }] }
const AHEAD = 24; // m past its end (or before its start) that a ramp's line reaches the carriageway's own

export function freewayGraph(ways, RG, firstNode) {
  const nodes = [], ny = [], links = [];
  const node = (x, z, y) => { for (let i = 0; i < ny.length; i++) if (ny[i] !== null && Math.hypot(nodes[2 * i] - x, nodes[2 * i + 1] - z) < 2 && Math.abs(ny[i] - y) < 2) return firstNode + i; nodes.push(x, z); ny.push(y); return firstNode + ny.length - 1; };
  const W = ways.filter((w) => !/City Road/.test(w.name)).map((w) => {
    const S = w.S.filter((s, i) => s.f === 0 || i === w.S.length - 1), cum = [0], nl = Math.max(1, Math.round(w.lanes));
    for (let i = 1; i < S.length; i++) cum.push(cum[i - 1] + Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z));
    const lane = S.map((s) => { const o = nl > 1 ? -s.hw + 0.7 + (2 * s.hw - 1.4) / nl / 2 : 0; return [s.x + s.nx * o, s.z + s.nz * o, s.y]; });
    return { w, S, cum, nl, lane, cuts: new Map(), pre: null, post: null, a: -1, b: -1 };
  });
  // a node part-way along a way
  const cut = (o, i) => { let n = o.cuts.get(i); if (n === undefined) { nodes.push(o.S[i].x, o.S[i].z); ny.push(null); o.cuts.set(i, (n = firstNode + ny.length - 1)); } return n; };
  const street = (n, x, z, out) => { // the street under a ramp's foot: links along it to and from its two junctions
    let b = null;
    for (const l of RG.links) {
      const ax = RG.nodes[2 * l[0]], az = RG.nodes[2 * l[0] + 1];
      if (Math.abs(ax - x) > 900 || Math.abs(az - z) > 900) continue;
      const p = [ax, az, ...l[6], RG.nodes[2 * l[1]], RG.nodes[2 * l[1] + 1]];
      for (let k = 0, run = 0; k + 3 < p.length; k += 2) {
        const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], L = Math.hypot(dx, dz) || 1e-6, t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / (L * L))), d = Math.hypot(x - p[k] - dx * t, z - p[k + 1] - dz * t);
        if (d < 12 && (!b || d < b.d - 0.01)) b = { d, l, p, k, x: p[k] + dx * t, z: p[k + 1] + dz * t, s: run + t * L };
        run += L;
      }
    }
    if (!b) return false;
    const { l, p, k } = b, xy = (q) => [q.filter((_, i) => i % 2 === 0), q.filter((_, i) => i % 2 === 1)];
    const add = (a, c, q) => { const [xs, zs] = xy(q); links.push({ a, b: c, w: l[3], lanes: l[4], dir: 1, xs, zs, ys: null, fwy: true }); };
    const back = [b.x, b.z]; for (let i = k; i >= 0; i -= 2) back.push(p[i], p[i + 1]); // from the foot to the street's start
    const on = [b.x, b.z, ...p.slice(k + 2)]; // and to its end
    const rev = (q) => { const r = []; for (let i = q.length - 2; i >= 0; i -= 2) r.push(q[i], q[i + 1]); return r; };
    if (out) { if (l[5] >= 0) add(n, l[1], on); if (l[5] <= 0) add(n, l[0], back); } else { if (l[5] >= 0) add(l[0], n, rev(back)); if (l[5] <= 0) add(l[1], n, rev(on)); }
    return true;
  };
  for (const v of W) for (const e of [0, 1]) {
    const s = v.S[e ? v.S.length - 1 : 0];
    let n = -1;
    const meets = W.some((o) => o !== v && [o.S[0], o.S[o.S.length - 1]].some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 2 && Math.abs(q.y - s.y) < 2));
    if (!meets) {
      let b = null, bd = 9;
      for (const o of W) if (o !== v) for (let i = 0; i < o.S.length; i++) { const q = o.S[i], d = Math.hypot(q.x - s.x, q.z - s.z); if (d < bd && Math.abs(q.y - s.y) < 1.5 && q.ux * s.ux + q.uz * s.uz > 0.8) { bd = d; b = [o, i]; } }
      if (b) { // (it merges with, or leaves, the way b part-way along)
        const [o, i] = b; let j = i;
        if (e) while (j < o.S.length - 1 && o.cum[j] < o.cum[i] + AHEAD) j++; else while (j > 0 && o.cum[j] > o.cum[i] - AHEAD) j--;
        n = j === 0 ? node(o.S[0].x, o.S[0].z, o.S[0].y) : j === o.S.length - 1 ? node(o.S[j].x, o.S[j].z, o.S[j].y) : cut(o, j);
        if (e) v.post = o.lane[j]; else v.pre = o.lane[j];
      }
    }
    if (n < 0) { n = node(s.x, s.z, s.y); if (!meets && Math.abs(s.h) < 1) street(n, s.x, s.z, e === 1); }
    if (e) v.b = n; else v.a = n;
  }
  for (const v of W) {
    const at = [0, ...[...v.cuts.keys()].sort((a, b) => a - b), v.S.length - 1], N = (i) => (i === 0 ? v.a : i === v.S.length - 1 ? v.b : v.cuts.get(i));
    for (let k = 0; k + 1 < at.length; k++) {
      const pts = v.lane.slice(at[k], at[k + 1] + 1);
      if (k === 0 && v.pre) pts.unshift(v.pre);
      if (k + 2 === at.length && v.post) pts.push(v.post);
      links.push({ a: N(at[k]), b: N(at[k + 1]), w: v.w.width, lanes: v.nl, dir: 1, xs: pts.map((p) => p[0]), zs: pts.map((p) => p[1]), ys: pts.map((p) => p[2]), fwy: true });
    }
  }
  return { nodes, links };
}
