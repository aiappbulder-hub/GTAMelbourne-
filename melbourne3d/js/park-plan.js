// Park planting plan (Melbourne): fills a park's lawn polygon with naturalistic trees (Poisson-disk spacing, groves and
// glades), elm avenues along the main axes of the formal gardens (Fitzroy, Treasury, Carlton...), hedges round the lawn
// edge, shrub clumps and flower beds along the garden paths. Pure geometry: city-grid.js's park loop supplies the
// polygon, the holes (water), a `blocked(x, z)` predicate (race track, freeway decks) and the surveyed trees, and keeps
// the result in parkTreeSites / parkGreenery for street-details.js (trees) and park-greenery.js (the rest).
// Species indices: 0 plane, 1 honey locust, 2 elm, 3 eucalypt, 4 palm, 5 oak (js/trees.js).

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MIXES = {
  garden: [[2, 0.34], [5, 0.26], [0, 0.14], [3, 0.16], [1, 0.1]],
  botanic: [[3, 0.3], [5, 0.2], [2, 0.14], [0, 0.14], [1, 0.1], [4, 0.04], [3, 0.08]],
  park: [[3, 0.46], [5, 0.14], [2, 0.14], [0, 0.1], [1, 0.1], [4, 0.06]],
  square: [[2, 0.4], [0, 0.35], [5, 0.15], [1, 0.1]]
};
const GARDEN_RE = /Gardens|Gardens'|Treasury|Fitzroy|Alexandra|Wellington Park|Carlton/i;
const AVENUE_RE = /^(Fitzroy Gardens|Treasury Gardens|Carlton Gardens|Flagstaff Gardens|Royal Botanic Gardens|Alexandra Gardens|Wellington Park|College of Surgeons' Gardens)$/;

export function parkKind(name, area) {
  if (/Botanic/i.test(name)) return 'botanic';
  if (/Square/i.test(name)) return 'square';
  if (GARDEN_RE.test(name) && area < 400000) return 'garden';
  return 'park';
}
const pick = (mix, r) => { let a = 0; for (const [sp, w] of mix) { a += w; if (r < a) return sp; } return mix[0][0]; };

// smooth 0..1 grove noise
const grove = (x, z) => 0.5 + 0.25 * Math.sin(x * 0.0113 + 1.7) * Math.cos(z * 0.0131 + 0.4) + 0.25 * Math.sin((x + z * 0.8) * 0.021 + 2.3);

function poisson(b, r, inside, seeds, rand, cap) {
  const cell = r / Math.SQRT2, W = Math.ceil((b.maxX - b.minX) / cell) + 1, H = Math.ceil((b.maxZ - b.minZ) / cell) + 1;
  const grid = new Int32Array(W * H).fill(-1), pts = [], active = [];
  const gi = (x, z) => Math.floor((x - b.minX) / cell) + Math.floor((z - b.minZ) / cell) * W;
  const ok = (x, z) => {
    const cx = Math.floor((x - b.minX) / cell), cz = Math.floor((z - b.minZ) / cell);
    for (let i = Math.max(0, cx - 2); i <= Math.min(W - 1, cx + 2); i++) for (let j = Math.max(0, cz - 2); j <= Math.min(H - 1, cz + 2); j++) {
      const k = grid[i + j * W];
      if (k >= 0 && (pts[k].x - x) ** 2 + (pts[k].z - z) ** 2 < r * r) return false;
    }
    return true;
  };
  const add = (x, z, fixed, real) => { pts.push({ x, z, fixed, real }); grid[gi(x, z)] = pts.length - 1; active.push(pts.length - 1); };
  for (const s of seeds) if (ok(s.x, s.z)) add(s.x, s.z, true, s.real);
  for (let tries = 0; tries < 60 && !pts.length; tries++) {
    const x = b.minX + rand() * (b.maxX - b.minX), z = b.minZ + rand() * (b.maxZ - b.minZ);
    if (inside(x, z)) add(x, z, false);
  }
  while (active.length && pts.length < cap) {
    const ai = Math.floor(rand() * active.length), p = pts[active[ai]];
    let found = false;
    for (let k = 0; k < 14; k++) {
      const a = rand() * Math.PI * 2, d = r * (1 + rand());
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ || !inside(x, z) || !ok(x, z)) continue;
      add(x, z, false); found = true; break;
    }
    if (!found) { active[ai] = active[active.length - 1]; active.pop(); }
  }
  return pts;
}

/**
 * @param o { name, area, bbox:{minX,maxX,minZ,maxZ}, lawn: [{x,z}], inLawn(x,z), blocked(x,z), real: [x,z,...] (surveyed trees,
 *   already filtered to this park), lawnY, scale (spacing multiplier: 1 high quality, larger sparser), seed, cap }
 * @returns { trees: [{x,y,z,scale,species,tier:0,fixed:true,yaw?}], shrubs: [{x,y,z,s,kind,col}], paths: [{pts:[[x,z]...],w,y}] }
 */
export function planPark(o) {
  const rand = mulberry32(o.seed | 0);
  const kind = parkKind(o.name || '', o.area);
  const huge = o.area > 150000;
  const sports = /Reserve|Oval|Murphy/i.test(o.name || '') && o.area > 40000;
  const mixes = MIXES[kind];
  const formal = AVENUE_RE.test(o.name || '') && o.area > 5000;
  const trees = [], shrubs = [], paths = [];
  const { minX, maxX, minZ, maxZ } = o.bbox;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const edgeDist = (x, z) => {
    let d = Infinity;
    for (let i = 0, j = o.lawn.length - 1; i < o.lawn.length; j = i++) {
      const a = o.lawn[i], c = o.lawn[j], dx = c.x - a.x, dz = c.z - a.z, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
      d = Math.min(d, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
    }
    return d;
  };
  const free = (x, z) => o.inLawn(x, z) && !o.blocked(x, z);

  // avenues: through the lawn's centroid along its principal axis and the perpendicular (the formal gardens' main walks)
  const avenueLines = [];
  if (formal) {
    let sxx = 0, szz = 0, sxz = 0, n = 0;
    for (const p of o.lawn) { sxx += (p.x - cx) ** 2; szz += (p.z - cz) ** 2; sxz += (p.x - cx) * (p.z - cz); n++; }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    const R = Math.hypot(maxX - minX, maxZ - minZ);
    for (const a of [ang, ang + Math.PI / 2, ...(o.area > 120000 ? [ang + Math.PI / 4] : [])]) {
      const dx = Math.cos(a), dz = Math.sin(a);
      // longest run of steps inside the lawn through the centre
      let run = [], best = [];
      for (let t = -R; t <= R; t += 3) {
        const x = cx + dx * t, z = cz + dz * t;
        if (free(x, z)) run.push([x, z]); else { if (run.length > best.length) best = run; run = []; }
      }
      if (run.length > best.length) best = run;
      if (best.length * 3 > 70) avenueLines.push({ dx, dz, pts: best });
    }
  }
  const nearAvenue = (x, z, w) => {
    for (const L of avenueLines) {
      const a = L.pts[0], b = L.pts[L.pts.length - 1];
      const t = (x - a[0]) * L.dx + (z - a[1]) * L.dz;
      if (t < -2 || t > (b[0] - a[0]) * L.dx + (b[1] - a[1]) * L.dz + 2) continue;
      if (Math.abs((x - a[0]) * L.dz - (z - a[1]) * L.dx) < w) return true;
    }
    return false;
  };
  for (const L of avenueLines) {
    paths.push({ pts: L.pts.map((p) => [p[0], p[1]]), w: 3.2, y: o.lawnY });
    let step = 0;
    for (let i = 0; i < L.pts.length; i += 3) { // every 9 m, both sides
      for (const side of [-1, 1]) {
        const x = L.pts[i][0] - L.dz * 5.2 * side + (rand() - 0.5) * 0.8, z = L.pts[i][1] + L.dx * 5.2 * side + (rand() - 0.5) * 0.8;
        if (!free(x, z)) continue;
        trees.push({ x, y: o.lawnY, z, scale: 1.15 + rand() * 0.25, species: 2, tier: 0, fixed: true, avenue: true });
      }
      step++;
    }
  }

  // the survey's trees in this park are kept (and seed the fill, so it grows round them)
  const seeds = [];
  for (const t of trees) seeds.push({ x: t.x, z: t.z });
  if (o.real) for (let i = 0; i < o.real.length; i += 2) {
    const x = o.real[i], z = o.real[i + 1];
    if (!free(x, z) || nearAvenue(x, z, 3.2)) continue;
    seeds.push({ x, z, real: true });
  }
  const baseR0 = (kind === 'garden' || kind === 'botanic' ? 8.2 : kind === 'square' ? 8 : huge ? 17 : 11) * o.scale;
  const cap = Math.min(o.cap || 9000, 9000);
  const baseR = Math.max(baseR0, Math.sqrt(o.area / (cap * 0.9)));
  const fill = poisson(o.bbox, baseR, (x, z) => free(x, z) && !nearAvenue(x, z, 3.6), seeds, rand, cap);
  const open = kind === 'garden' || kind === 'botanic' ? 0.55 : kind === 'square' ? 0.8 : 0.12;
  for (const p of fill) {
    if (p.fixed && !p.real) continue; // avenue trees were placed already
    const g = grove(p.x, p.z);
    if (!p.real) {
      let keep = open + (1 - open) * Math.min(1, Math.max(0, (g - 0.38) / 0.3));
      if (sports) keep = edgeDist(p.x, p.z) < 14 ? 0.8 : 0.03;
      if (rand() > keep) continue;
    }
    const sp = pick(mixes, rand());
    const under = rand() < 0.2;
    const scale = (under ? 0.55 + rand() * 0.2 : 0.85 + Math.pow(rand(), 0.7) * 0.6) * (sp === 4 ? 0.9 : 1);
    trees.push({ x: p.x, y: o.lawnY, z: p.z, scale, species: sp, tier: 0, fixed: true, real: !!p.real });
  }

  // hedges round the lawn edge of formal gardens, with gaps for the gates
  if (kind === 'garden' || kind === 'botanic' || kind === 'square') {
    const L = o.lawn;
    let run = 0;
    for (let i = 0; i < L.length; i++) {
      const a = L[i], c = L[(i + 1) % L.length], len = Math.hypot(c.x - a.x, c.z - a.z);
      if (len < 1) continue;
      const nx = -(c.z - a.z) / len, nz = (c.x - a.x) / len;
      // inward normal: test
      const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
      const sgn = o.inLawn(mx + nx * 2, mz + nz * 2) ? 1 : -1;
      for (let t = 1; t < len - 1; t += 1.3) {
        run += 1.3;
        if (run % 46 < 5) continue; // gate gap
        const x = a.x + (c.x - a.x) * t / len + nx * sgn * 1.4, z = a.z + (c.z - a.z) * t / len + nz * sgn * 1.4;
        if (!free(x, z)) continue;
        shrubs.push({ x, y: o.lawnY, z, s: 1.0 + rand() * 0.25, kind: 'hedge', col: 0 });
      }
    }
  }
  // flower & shrub beds along the avenue walks (every ~26 m, both sides) and a round bed at the garden's heart
  const FLOWER = [0xd8283a, 0xf2c230, 0xe86aa6, 0x8b4fc4, 0xf4f1e8, 0xf08a24, 0xe84a5f];
  const bed = (x, z, rx, rz, ang, nFlow, nShrub) => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const c1 = FLOWER[Math.floor(rand() * FLOWER.length)], c2 = FLOWER[Math.floor(rand() * FLOWER.length)];
    for (let k = 0; k < nShrub; k++) {
      const u = (rand() * 2 - 1) * rx, v = (rand() * 2 - 1) * rz;
      if (u * u / (rx * rx) + v * v / (rz * rz) > 1) continue;
      const px = x + u * ca - v * sa, pz = z + u * sa + v * ca;
      if (free(px, pz)) shrubs.push({ x: px, y: o.lawnY, z: pz, s: 0.8 + rand() * 0.6, kind: 'shrub', col: 0 });
    }
    for (let k = 0; k < nFlow; k++) {
      const u = (rand() * 2 - 1) * rx * 0.9, v = (rand() * 2 - 1) * rz * 0.9;
      if (u * u / (rx * rx) + v * v / (rz * rz) > 1) continue;
      const px = x + u * ca - v * sa, pz = z + u * sa + v * ca;
      if (free(px, pz)) shrubs.push({ x: px, y: o.lawnY, z: pz, s: 0.7 + rand() * 0.5, kind: 'flower', col: rand() < 0.65 ? c1 : c2 });
    }
  };
  for (const L of avenueLines) {
    for (let i = 4; i < L.pts.length - 4; i += 9) {
      for (const side of [-1, 1]) {
        const off = 3.4 * side;
        bed(L.pts[i][0] - L.dz * off, L.pts[i][1] + L.dx * off, 3.2, 1.0, Math.atan2(L.dz, L.dx), 16, 6);
      }
    }
  }
  if (kind === 'garden' || kind === 'botanic') {
    // a few beds on open lawn, the way the formal gardens have them
    const nb = Math.min(10, Math.floor(o.area / 12000) + 1);
    for (let k = 0; k < nb; k++) {
      const x = minX + rand() * (maxX - minX), z = minZ + rand() * (maxZ - minZ);
      if (free(x, z) && edgeDist(x, z) > 8 && !nearAvenue(x, z, 7)) bed(x, z, 3 + rand() * 2, 2 + rand(), rand() * 3, 22, 8);
    }
  }
  // shrub clumps at the feet of some trees
  for (const t of trees) if (!t.avenue && rand() < (kind === 'park' ? 0.04 : 0.12)) {
    const a = rand() * 6.28, d = 2.5 + rand() * 2;
    const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
    if (free(x, z)) bed(x, z, 1.8, 1.4, a, 0, 5);
  }
  return { trees, shrubs, paths, kind };
}
