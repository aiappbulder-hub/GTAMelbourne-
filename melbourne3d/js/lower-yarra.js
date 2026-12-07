// The lower Yarra, past the west edge of the map: from the Bolte Bridge, where the OSM water the game was built from is
// cut off (a point at (-3073, -439) on the Yarra's merged outline), west past Coode Island and under the West Gate Bridge,
// then south to the top of the river's mouth channel in the coastline (GEO.landOuter, x -6161 .. -5982 at z ~680).
//
// It is scenery for the two landmark bridges (js/landmark-bridges.js): the land deck out there is flat at y = 0 and
// unplayable, but without the river both bridges would stand over dry land. The centreline is hand-traced from the
// river's real course (latitude/longitude through fromLonLat, js/melbourne-config.js) and smoothed; the widths are the
// river's own, roughly (170 m at the Bolte, 270 m at the West Gate).
//
// extendYarra(GEO) splices the new banks into the Yarra's ring in GEO.waterOutlines in place of the cut-off point, so the
// land deck (js/city-grid.js), the water's shore mask (js/water.js) and everything else that reads the outlines sees one
// river. It runs once, from js/melbourne-geodata.js itself (the generator, tools/melbourne/build-geodata.mjs, writes the
// call), so the modules that read the outlines as they load (js/river-path.js, js/river-boats.js) already get it; both only
// look at the reach between x -700 and 450, which this leaves as it was. The ring stops 4 m short of the coast: a hole in
// the land deck must not touch its outer edge.

// [x, z, width] along the river, downstream
export const LOWER_YARRA = [
  [-2968, -446, 165], [-3300, -515, 172], [-3674, -572, 180], [-4282, -701, 190], [-4761, -797, 205],
  [-5292, -746, 225], [-5795, -639, 250], [-6249, -539, 270], [-6330, -250, 245], [-6270, 150, 220],
  [-6140, 480, 195], [-6072, 664, 178]
];
// the ends of the banks at the mouth channel (just north of its top edge, (-6161, 673) to (-5982, 690))
const END_W = [-6157, 669], END_E = [-5986, 686];
const TIP = [-3073, -439];

// The centreline, smoothed (Catmull-Rom) and sampled every ~30 m: [{ x, z, w, tx, tz }] (t: unit direction downstream)
export function lowerYarraLine(step = 30) {
  const P = LOWER_YARRA, out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: cr(p0[0], p1[0], p2[0], p3[0]), z: cr(p0[1], p1[1], p2[1], p3[1]), w: p1[2] + (p2[2] - p1[2]) * t });
    }
  }
  const L = P[P.length - 1];
  out.push({ x: L[0], z: L[1], w: L[2] });
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out[i].tx = (b.x - a.x) / d; out[i].tz = (b.z - a.z) / d;
  }
  return out;
}

export function extendYarra(GEO) {
  const rings = GEO.waterOutlines || [];
  for (let r = 0; r < rings.length; r++) {
    const flat = rings[r], n = flat.length / 2;
    let tip = -1;
    for (let i = 0; i < n; i++) if (Math.abs(flat[i * 2] - TIP[0]) < 1.5 && Math.abs(flat[i * 2 + 1] - TIP[1]) < 1.5) { tip = i; break; }
    if (tip < 0) continue;
    // which side of the tip the ring arrives from: the north bank (smaller z) or the south
    const prevX = flat[((tip - 1 + n) % n) * 2], prevZ = flat[((tip - 1 + n) % n) * 2 + 1];
    const nextX = flat[((tip + 1) % n) * 2], nextZ = flat[((tip + 1) % n) * 2 + 1];
    const line = lowerYarraLine();
    const north = [], south = [];
    // (no bank point east of the ring's own corners at the cut, nor within 15 m of the coast at the mouth channel)
    const westOf = Math.min(prevX, nextX) - 10;
    for (let i = 1; i < line.length - 1; i++) {
      const c = line[i], h = c.w / 2;
      if (c.z > END_W[1] - 15 - h) continue;
      // north (and, round the bend, west) bank: the left of the way downstream, (-tz, tx)... seen from above with z south
      north.push(c.x - c.tz * h, c.z + c.tx * h);
      south.push(c.x + c.tz * h, c.z - c.tx * h);
    }
    // the north bank's offset is (-tz, tx) only if that points to smaller z heading west: check, and swap if not
    if (north[1] > south[1]) { const t = north.slice(); north.length = 0; north.push(...south); south.length = 0; south.push(...t); }
    const trim = (B) => { let k = 0; while (k < B.length && B[k] > westOf) k += 2; return B.slice(k); };
    const n2 = trim(north), s2 = trim(south);
    north.length = 0; north.push(...n2); south.length = 0; south.push(...s2);
    const southRev = [];
    for (let i = south.length - 2; i >= 0; i -= 2) southRev.push(south[i], south[i + 1]);
    const mid = prevZ < nextZ
      ? [...north, ...END_W, ...END_E, ...southRev] // arriving from the north bank: down it, across the mouth, up the south
      : [...south, ...END_E, ...END_W, ...north.slice().reverse().reduce((a, v, i, arr) => (i % 2 ? a : a.concat([arr[i + 1], v])), [])];
    rings[r] = [...flat.slice(0, tip * 2), ...mid.map((v) => Math.round(v * 10) / 10), ...flat.slice(tip * 2 + 2)];
    return true;
  }
  return false;
}
