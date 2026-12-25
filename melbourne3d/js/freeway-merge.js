// Freeway traffic on the ramps: joins the ambient highway lanes (js/traffic.js createHighwayTraffic) where one runs into
// another, so a car on an entry ramp merges into the carriageway, some leave it by the exits, and one that reaches a loose end
// (a street, the edge of the map) starts again on whichever entry is short of cars. The fleet's size never changes.
//   const merge = wireRamps(lanes)       after each lane has `pts` and `cum`, `len` and `cars` (lanes with `fwy` take part)
//   merge.step(car, lane, before)        car.u has just moved on from `before`; returns [lane, u] to change to, or null
const NEAR = 5, STREAM = 60; // m: how close a ramp's end lies to the lane it meets; the clear room a merging car wants

export function wireRamps(lanes) {
  const all = lanes.filter((l) => l.fwy);
  const at = (l, end) => { const P = l.pts, i = end ? P.length - 1 : 0, j = end ? i - 1 : 1, s = end ? 1 : -1, L = Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z) || 1; return { x: P[i].x, y: P[i].y, z: P[i].z, ux: (s * (P[i].x - P[j].x)) / L, uz: (s * (P[i].z - P[j].z)) / L }; };
  const meet = (self, p) => {
    let best = null, bd = NEAR;
    for (const l of all) {
      if (l === self) continue;
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const a = l.pts[i], b = l.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, q = dx * dx + dz * dz;
        if (q < 0.01 || Math.abs(a.x - p.x) > 60 || Math.abs(a.z - p.z) > 60 || Math.abs(a.y - p.y) > 1.5) continue;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / q)), d = Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
        if (d < bd && (dx * p.ux + dz * p.uz) / Math.sqrt(q) > 0.85) { bd = d; best = { lane: l, u: l.cum[i] + t * (l.cum[i + 1] - l.cum[i]) }; }
      }
    }
    return best;
  };
  for (const l of all) { l.exits = []; l.want = l.cars.length; }
  for (const l of all) {
    const j = meet(l, at(l, true)), s = meet(l, at(l, false));
    l.join = j && j.u < j.lane.len - 30 ? j : null;
    l.fed = !!s; // (its cars come off another lane: at that one's end, or by an exit part-way)
    if (s && s.u > 30 && s.u < s.lane.len - 30) s.lane.exits.push({ u: s.u, lane: l });
  }
  const open = all.filter((l) => !l.fed);
  return {
    step(c, lane, before) {
      if (!lane.fwy || c.wreck) return null;
      for (const e of lane.exits) if (before < e.u && c.u >= e.u && e.lane.cars.length < e.lane.want) return [e.lane, c.u - e.u];
      if (c.u < lane.len) return null;
      const j = lane.join;
      if (j) {
        // (room for it, or it waits at the ramp's end)
        for (const o of j.lane.cars) { const d = o.u - j.u; if (d > -(6 + Math.max(0, o.v - c.v) * 2) && d < 9 && Math.abs(o.y - c.y) < 3) { c.u = lane.len - 0.1; c.v = Math.min(c.v, 3); return null; } }
        return [j.lane, j.u + c.u - lane.len];
      }
      let best = lane.fed ? open[0] : lane, need = lane.fed ? -1e9 : 0;
      for (const l of open) { const n = (l.want - l.cars.length) / Math.max(1, l.want); if (n > need && !l.cars.some((o) => o.u < STREAM / 2)) { need = n; best = l; } }
      return best && best !== lane ? [best, 0] : null;
    }
  };
}
