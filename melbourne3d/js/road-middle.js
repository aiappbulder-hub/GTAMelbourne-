// Is this spot in the middle of a road? Poles (the trams' wire poles, street lights, signal masts) must stand at a road's side, never
// in a traffic lane, on a median strip, or on a bare strip between two carriageways or a carriageway and a tram reserve.
//   const mid = createRoadMiddle(network, tracks)     network: js/road-network.js; tracks: flat [x, z, ...] ways (optional)
//   mid.inLane(x, z, pad = 0.6)   within a traffic lane, or `pad` metres of it
//   mid.middle(x, z)              any of the above
import { ROADS, blockAt } from './city-config.js';

const CELL = 32, LANE = 1.6, ACROSS = 9, FOOTPATH = 260; // (m2: a kerb island bigger than this is a city block, not a traffic island)

export function createRoadMiddle(network, tracks = []) {
  const cells = () => {
    const m = new Map();
    return {
      add(ax, az, bx, bz, half) {
        const s = [ax, az, bx, bz, half], p = half + 1;
        for (let i = Math.floor((Math.min(ax, bx) - p) / CELL); i <= Math.floor((Math.max(ax, bx) + p) / CELL); i++) for (let j = Math.floor((Math.min(az, bz) - p) / CELL); j <= Math.floor((Math.max(az, bz) + p) / CELL); j++) {
          const k = i * 100000 + j;
          (m.get(k) || m.set(k, []).get(k)).push(s);
        }
      },
      hit(x, z, pad) {
        for (const [ax, az, bx, bz, half] of m.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL)) || []) {
          const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
          if (Math.hypot(ax + t * dx - x, az + t * dz - z) < half + pad) return true;
        }
        return false;
      }
    };
  };
  const lanes = cells(), ways = cells();
  for (const e of network?.edges || []) for (const o of e.lanes) {
    const x = e.x0 - e.dz * o, z = e.z0 + e.dx * o;
    lanes.add(x, z, x + e.dx * e.span, z + e.dz * e.span, LANE);
  }
  for (const r of ROADS) if (r.pts) for (let i = 0; i + 1 < r.pts.length; i++) ways.add(r.pts[i].x, r.pts[i].z, r.pts[i + 1].x, r.pts[i + 1].z, r.w / 2);
  for (const t of tracks) for (let i = 0; i + 3 < t.length; i += 2) ways.add(t[i], t[i + 1], t[i + 2], t[i + 3], 1.4);

  const inLane = (x, z, pad = 0.6) => lanes.hit(x, z, pad);
  function middle(x, z) {
    if (inLane(x, z)) return true;
    const b = blockAt(x, z);
    if (b && b.median) return true;
    if (b && (b.area || 0) > FOOTPATH) return false;
    if (!b && ways.hit(x, z, 0)) return true;
    // off the kerb islands, or on a small one: a road (or tram track) close by on two opposite sides
    for (let a = 0; a < 6; a++) {
      const ux = Math.cos((a * Math.PI) / 6), uz = Math.sin((a * Math.PI) / 6);
      let p = false, q = false;
      for (let d = 1.5; d <= ACROSS; d += 1.5) { p ||= ways.hit(x + ux * d, z + uz * d, 0); q ||= ways.hit(x - ux * d, z - uz * d, 0); }
      if (p && q) return true;
    }
    return false;
  }
  return { inLane, middle };
}
