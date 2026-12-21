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
  '-1': [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,317.9,319.2,320.3,321.1,321.1,318.0,320.4,320.9,321.1,321.2,321.6,321.7,322.1,322.4,322.5,322.8,322.8,322.8,0,322.5,322.8,323,323.2,323.5,323.7,324.2,324.4,324.5,324.8,324.8,324.8,0,0,0,0,330.4,330.7,330.9,331.3,331.6,331.8,331.8,331.8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,367.5,368.6,369.5,370.6,371.5,372.5,373.7,373.7,373.9,374.8,377.2,377.8,377.9,377.9,377.9,0,0,0,0,0,0,0,397.2,398.1,398.1,398.1,395.9,397.4,398.0,401.1,408.0,409.3,409.3,409.3,406.3,400.9,400.9,400.9,400.9,400.9,400.9,400.9,400.9,418.6,419.8,420.8,422.0,423.1,424.3,425.3,425.3,425.3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,479.0,479.0,479.0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,549.8,549.9,549.9,0,0],
  '1': [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,459.6,456.5,456.5,456.5,461.9,0,0,454.3,454.2,454.2,454.3,454.3,454.3,454.4,454.4,454.4,454.5,454.6,0,0,0,0,0,0,0,0,457.0,457.0,457,457,457,457.0,457.1,457.1,457.1,457.2,457.2,457.3,457.4,457.4,457.4,457.5,457.6,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,465.0,463.5,463.5,464.2,0,0,0,0,0,463.2,461.6,461.6,459.6,459.5,459.5,459.6,462.0,462.1,462.1,462.1,462.1,462.1,440.4,440.4,468.0,465.0,442,442,442.5,465.2,465.2,468.0,468.0,468.1,468.0,468.0,468.0,468.1,470.2,449.9,449.9,470.7,474.0,474.0,474.0,474.0,474.0,474.0,456.3,456.3,456.3,0,0,0,0,0,0,0,0,0,0,0,0,501.6,499.6,498.1,497.3,497.2,497.2,497.3,497.9,498.3,490.8,490.8,490.8,491.5,492.0,499.9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,547.3,541.7,541.7,542.2,543.3,544.2,545.3,546.5,547.3,547.9,549.0,549.9,551.1,552.1,554.6,554.6,555.6,556.6,557.6,558.7,559.7,562.7,563.2,564.2,565.2,566.2,567.5,568.3,569.3,570.3,571.6,572.6,574.4,574.9,576.0,577.3,578.4,581.8,584.8,585.1,585.9,587.6,589.3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]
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
  const lo = pts.map((p) => {
    let t = side * bankZ(p.x, side) + W + 0.6;
    for (const b of PATH_BRIDGES) { const s = deckSpan(b, p.x, grow); if (s) t = Math.max(t, side < 0 ? -s[0] : s[1]); }
    return t;
  });
  const hi = pts.map((p) => {
    const wall = room[Math.max(0, Math.min(room.length - 1, Math.round((p.x - LINE.x0) / 4)))];
    return wall ? side * wall - W - 0.35 : Infinity;
  });
  const clamp = (v, i) => (lo[i] > hi[i] ? (lo[i] + hi[i]) / 2 : Math.max(lo[i], Math.min(hi[i], v)));
  let t = pref.map(clamp);
  const at = (a, i) => a[Math.max(0, Math.min(a.length - 1, i))];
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
