// Where a police car goes while it is searching (js/wanted.js): road waypoints to and around the search circle, from the
// traffic's road network (trafficSystem.network.edges: each a straight directed lane group with `moves` onto the next
// edges). No physics here, only points; js/pursuit.js drives them.
//
// Also the helper roadblocks use to find a road ahead of the player (js/roadblock.js).

const CELL = 80;
const key = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);

export function createRoadIndex(network) {
  let grid = null;
  const centre = (e) => (e.lanes && e.lanes.length ? e.lanes.reduce((a, b) => a + b, 0) / e.lanes.length : 0);
  const at = (e, s, out = {}) => {
    const off = centre(e);
    out.x = e.sx + e.dx * s + e.rx * off;
    out.z = e.sz + e.dz * s + e.rz * off;
    return out;
  };
  function build() {
    grid = new Map();
    for (const e of network.edges) {
      if (!(e.len > 0) || e.sx === undefined) continue;
      for (let s = 0; s <= e.len + 1; s += 30) {
        const q = at(e, Math.min(s, e.len));
        const k = key(Math.floor(q.x / CELL), Math.floor(q.z / CELL));
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        if (list[list.length - 1] !== e) list.push(e);
      }
    }
  }
  /** Edges with a sampled point within `r` of (x, z) */
  function near(x, z, r) {
    if (!grid) build();
    const out = new Set();
    for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
      for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
        const list = grid.get(key(ix, iz));
        if (list) for (const e of list) out.add(e);
      }
    }
    return out;
  }
  /** The edge nearest (x, z) that runs roughly along heading h (if given): { e, s, d } */
  function nearest(x, z, h = null, r = 60, minLen = 0) {
    let best = null;
    for (const e of near(x, z, r)) {
      if (e.len < minLen || e.bridge) continue;
      const along = (x - e.sx) * e.dx + (z - e.sz) * e.dz;
      const s = Math.max(0, Math.min(e.len, along));
      const q = at(e, s);
      let d = Math.hypot(q.x - x, q.z - z);
      if (h !== null) { const dot = e.dx * Math.sin(h) + e.dz * Math.cos(h); if (dot < 0.5) d += 40 * (1 - dot); }
      if (!best || d < best.d) best = { e, s, d };
    }
    return best;
  }
  return { at, near, nearest, centre };
}

/**
 * The way by road from (x, z) to (tx, tz): points { x, z } along the lanes, the first at the start and the last as near the
 * goal as the road comes, or null. A* over the directed edges and their turns (at most `cap` edges looked at).
 */
export function driveRoute(index, x, z, tx, tz, cap = 900) {
  const a = index.nearest(x, z, null, 60, 8), b = index.nearest(tx, tz, null, 90, 8);
  if (!a || !b) return null;
  const h = (e) => { const q = index.at(e, e.len); return Math.hypot(q.x - tx, q.z - tz); };
  const open = [{ e: a.e, g: a.e.len - a.s, f: 0, from: null }], best = new Map([[a.e, 0]]);
  const goal = (e) => { // the lane by the goal, or the one that runs the other way along the same street
    const q = Math.max(0, Math.min(e.len, (tx - e.sx) * e.dx + (tz - e.sz) * e.dz)), p = index.at(e, q);
    return Math.hypot(p.x - tx, p.z - tz) < b.d + 14 ? q : -1;
  };
  for (let n = 0; n < cap && open.length; n++) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[k].f) k = i;
    const c = open.splice(k, 1)[0], q = goal(c.e);
    if (q >= 0 && !(c.e === a.e && q < a.s)) {
      const es = [];
      for (let o = c; o; o = o.from) es.unshift(o.e);
      const out = [];
      es.forEach((e, i) => {
        const s0 = i ? 0 : a.s, s1 = i === es.length - 1 ? q : e.len, m = Math.max(1, Math.ceil((s1 - s0) / 12));
        for (let j = 0; j <= m; j++) { const p = index.at(e, s0 + ((s1 - s0) * j) / m); out.push({ x: p.x, z: p.z }); }
      });
      return out;
    }
    for (const m of c.e.moves || []) {
      const f = m.to;
      if (!f || !(f.len > 0) || f.sx === undefined) continue;
      const g = c.g + f.len;
      if (best.has(f) && best.get(f) <= g) continue;
      best.set(f, g);
      open.push({ e: f, g, f: g + h(f), from: c });
    }
  }
  return null;
}

/**
 * A patrol route of `legs` road edges starting from (x, z) heading `h`, wandering toward and around the circle (cx, cz, radius):
 * outside the circle every junction takes the turn that closes on it; inside, a random turn that stays inside it.
 * Returns points { x, z } (the start and end of each edge), or [] when there is no road there.
 */
export function patrolRoute(index, x, z, h, cx, cz, radius, legs = 5) {
  const first = index.nearest(x, z, h, 70, 12);
  if (!first) return [];
  const pts = [];
  let e = first.e, s = first.s;
  for (let leg = 0; leg < legs && e; leg++) {
    const a = index.at(e, Math.max(s, 0)), b = index.at(e, e.len);
    if (leg > 0 || Math.hypot(a.x - x, a.z - z) > 6) pts.push(a);
    pts.push(b);
    const outside = Math.hypot(b.x - cx, b.z - cz) > radius * 0.9;
    let pick = null, bw = -Infinity;
    for (const m of e.moves || []) {
      const f = m.to;
      if (!f || !(f.len > 12) || f.sx === undefined) continue;
      const fe = index.at(f, f.len), dist = Math.hypot(fe.x - cx, fe.z - cz);
      let w;
      if (outside) w = -dist + Math.random() * 25; // closing on the circle
      else w = (dist < radius ? 60 : -60) + Math.random() * 80 + (m.turn === 'S' ? 10 : 0); // roaming inside it
      if (w > bw) { bw = w; pick = f; }
    }
    e = pick; s = 0;
  }
  return pts;
}
