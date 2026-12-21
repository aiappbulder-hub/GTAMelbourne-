// Where the Yarra's bike and foot paths run (js/river-path.js draws them): one centre line along each bank between
// x -650 and 420, following the merged water outline, and led INLAND ROUND THE END OF EVERY BRIDGE (js/bridges.js). The
// decks reach a few metres on to the bank, so a line that simply followed the quay ran through Sandridge's girders, the
// Southgate footbridge's handrails and the balustrades and lamp plinths of Princes and Queens Bridges.
//
// Pure data (no meshes, no ground heights), so street furniture and lamps can keep off the path before it is drawn:
// onRiverPath(x, z, pad).
import { GEO } from './melbourne-geodata.js';
import { BRIDGES, frameBridge } from './bridges.js';

export const LINE = {
  x0: -650, x1: 420, // the path's extent along the bank (world x)
  inset: 4.2, // metres inland of the bank line (the quay's edge)
  halfWidth: 1.9, // the strip is 3.8 m wide: two lanes
  step: 2, // the line's points, metres of x
  clear: 0.7 // between the strip's edge and a bridge's deck, railing or plinth
};

// The rendered water: the merged outline the land deck is cut by in js/city-grid.js, the ring that spans the whole reach
// (the raw OSM Yarra rings (GEO.water) sit up to 8 m off it, which put the old strip over the water)
const RINGS = (GEO.waterOutlines || []).map((flat) => {
  const o = [];
  for (let i = 0; i < flat.length; i += 2) o.push([flat[i], flat[i + 1]]);
  return o;
}).filter((r) => Math.min(...r.map((p) => p[0])) < LINE.x0 + 50 && Math.max(...r.map((p) => p[0])) > LINE.x1 - 50);
function bankZ(x, side = -1) { // side -1: north bank (smallest z), +1: south bank (largest z)
  let best = side < 0 ? Infinity : -Infinity;
  for (const r of RINGS) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[j], b = r[i];
      if ((a[0] > x) === (b[0] > x)) continue;
      const zc = a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
      if (zc > -900) best = side < 0 ? Math.min(best, zc) : Math.max(best, zc);
    }
  }
  return best;
}

/** The bridges over this reach: { name, road, half, corner(s, o), local(x, z) } */
export const PATH_BRIDGES = BRIDGES.map(frameBridge).filter((b) => b.maxX > LINE.x0 - 30 && b.minX < LINE.x1 + 30 && b.minZ > 200 && b.maxZ < 700);

/** How far (in z) the deck of b, grown by `grow`, reaches at x: [lowest z, highest z], or null when x is past it */
function deckSpan(b, x, grow) {
  const c = [[b.s0 - grow, -b.half - grow], [b.s1 + grow, -b.half - grow], [b.s1 + grow, b.half + grow], [b.s0 - grow, b.half + grow]].map(([s, o]) => b.toWorld(o, s));
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 4; i++) {
    const p = c[i], q = c[(i + 1) % 4];
    if ((p.x > x) === (q.x > x)) continue;
    const z = p.z + ((x - p.x) * (q.z - p.z)) / (q.x - p.x);
    lo = Math.min(lo, z); hi = Math.max(hi, z);
  }
  return lo < hi ? [lo, hi] : null;
}

// The nearest building's wall behind each bank (world z every 4 m of x from LINE.x0; 0: none within 30 m), from the game's
// colliders
const ROOM = {
  '-1': [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,317.9,319.0,320.4,321.1,321.1,318.1,320.5,320.9,321.0,321.4,321.6,321.9,322.0,322.4,322.5,322.8,322.8,322.8,0,322.4,322.9,323.1,323.3,323.5,323.8,324,324.3,324.5,324.8,324.8,324.8,0,0,0,0,330.4,330.8,331.0,331.4,331.6,331.8,331.8,331.8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,323.9,324.8,325.3,326.1,326.7,327.3,327.9,328.2,328.6,329.2,329.7,330.1,330.5,330.9,331.3,331.7,332.1,332.7,333.1,333.6,333.7,333.9,334.1,334.4,334.6,334.8,334.9,335.1,335.4,335.6,335.9,336.1,336.3,336.6,336.9,337.2,337.5,337.8,337.9,338.2,338.6,338.7,339.1,339.3,339.4,339.9,340.1,340.3,340.5,340.8,341.0,341.0,341.0,0,0,0,0,367.5,368.6,369.5,370.6,371.6,372.7,373.5,373.5,373.8,374.8,377,377.8,377.8,377.8,377.8,0,0,0,0,0,0,0,397.1,398.1,398.1,398.1,395.8,397.4,398.1,401.1,407.9,409.1,409.1,409.1,406.3,400.8,400.9,400.9,400.9,400.9,400.9,400.9,400.9,418.6,419.8,420.8,422.1,423.1,424.3,425.4,425.4,425.4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  '1': [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,456.6,456.6,456.6,0,0,0,454.2,454.2,454.2,454.2,454.2,454.3,454.3,454.3,454.6,454.6,454.7,0,0,0,0,0,0,0,0,457.1,457.0,457.0,457.1,457.1,457.1,457.2,457.1,457.1,457.3,457.2,457.2,457.3,457.3,457.4,457.4,457.7,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,464.9,463.6,463.6,464.2,0,0,0,0,0,463.2,461.6,461.6,459.6,459.6,459.6,459.8,462.0,462.0,462.0,462.0,462.1,462.1,468.0,468.0,468.0,465.2,465.0,465.0,465.1,465.2,465.2,468.0,468.0,468.0,468.1,468.0,468.0,468.2,470.2,470.4,470.4,470.6,474.0,474.0,474.1,474,474,474,477.7,483.6,0,0,0,0,0,0,0,0,0,0,0,0,0,501.5,499.6,498.2,497.4,497.2,497.2,497.3,497.8,498.4,490.8,490.8,490.8,491.6,492.1,499.8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,547.2,541.7,541.7,542.4,543.3,544.4,545.3,546.5,547.3,548.0,548.9,550.0,551.0,552.2,554.6,554.6,555.6,556.6,557.7,558.7,559.7,562.7,563.2,564.2,565.2,566.2,567.5,568.3,569.3,570.3,571.4,572.6,574.2,574.8,576.1,577.3,578.4,581.7,584.6,585,586.0,587.7,589.2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]
};

const lines = new Map();
/** The path's centre line on one bank: points every LINE.step m of x with the cumulative length. [{ x, z, cum, y }] */
export function buildPathLine(side = -1) {
  if (lines.has(side)) return lines.get(side).map((p) => ({ ...p }));
  // the bank every 10 m, a moving average so the quay's little steps don't wobble the path
  const raw = [];
  for (let x = LINE.x0; x <= LINE.x1; x += 10) {
    const z = bankZ(x, side);
    if (Number.isFinite(z)) raw.push([x, z + side * LINE.inset]);
  }
  const coarse = raw.map((p, i) => {
    let s = 0, n = 0;
    for (let k = -3; k <= 3; k++) { const q = raw[i + k]; if (q) { s += q[1]; n++; } }
    return [p[0], s / n];
  });
  const pts = [];
  for (let i = 0; i + 1 < coarse.length; i++) {
    const [xa, za] = coarse[i], [xb, zb] = coarse[i + 1];
    for (let x = xa; x < xb; x += LINE.step) pts.push({ x, z: za + ((zb - za) * (x - xa)) / (xb - xa), cum: 0, y: 0 });
  }
  // The room at each point, measured inland (t = side * z): at least `lo` (off the quay's edge and round every deck), at most
  // `hi` (short of the buildings, which stand 12 m from the water by Princes Bridge). The line is then pulled taut between
  // them like an elastic band, leaning gently towards the bank it follows.
  const W = LINE.halfWidth, grow = W + LINE.clear, room = ROOM[side];
  const pref = pts.map((p) => side * p.z);
  const lo0 = pts.map((p) => {
    let t = side * bankZ(p.x, side) + W + 0.6;
    for (const b of PATH_BRIDGES) { const s = deckSpan(b, p.x, grow); if (s) t = Math.max(t, side < 0 ? -s[0] : s[1]); }
    return t;
  });
  const hi0 = pts.map((p) => {
    const wall = room[Math.max(0, Math.min(room.length - 1, Math.round((p.x - LINE.x0) / 4)))];
    return wall ? side * wall - W - 0.35 : Infinity;
  });
  // (spread along the path: the smoothing at the end would otherwise cut the corner of a deck or a wall)
  const at = (a, i) => a[Math.max(0, Math.min(a.length - 1, i))];
  const spread = (a, f) => a.map((_, i) => f(...[-3, -2, -1, 0, 1, 2, 3].map((k) => at(a, i + k))));
  const lo = spread(lo0, Math.max), hi = spread(hi0, Math.min);
  const clamp = (v, i) => (lo[i] > hi[i] ? hi[i] : Math.max(lo[i], Math.min(hi[i], v)));
  let t = pref.map(clamp);
  for (let k = 0; k < 600; k++) t = t.map((v, i) => clamp(0.5 * v + 0.25 * (at(t, i - 1) + at(t, i + 1)) + 0.012 * (pref[i] - v), i));
  for (let k = 0; k < 2; k++) t = t.map((v, i) => (at(t, i - 2) + at(t, i - 1) + v + at(t, i + 1) + at(t, i + 2)) / 5); // (takes the corners off)
  pts.forEach((p, i) => { p.z = side * t[i]; });
  for (let i = 1; i < pts.length; i++) pts[i].cum = pts[i - 1].cum + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  lines.set(side, pts);
  return pts.map((p) => ({ ...p }));
}

/** Is (x, z) on either bank's path, widened by `pad` m? */
export function onRiverPath(x, z, pad = 0) {
  if (x < LINE.x0 - 5 || x > LINE.x1 + 5 || z < 200 || z > 700) return false;
  for (const side of [-1, 1]) {
    if (!lines.has(side)) buildPathLine(side);
    const L = lines.get(side), r = LINE.halfWidth + pad;
    if (!L.length) continue;
    const c = Math.round((x - L[0].x) / LINE.step), w = Math.ceil(r / LINE.step) + 1;
    for (let i = Math.max(0, c - w); i <= Math.min(L.length - 1, c + w); i++) if ((L[i].x - x) ** 2 + (L[i].z - z) ** 2 < r * r) return true;
  }
  return false;
}
