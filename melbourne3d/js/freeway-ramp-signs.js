// The on and off ramps' signs (js/freeways.js, into js/freeway-furniture.js createSigns' one mesh): a green exit board on a
// cantilever before each exit, a black and yellow chevron board on the nose of every split, FREEWAY ENTRANCE signs where a ramp
// leaves its street, a direction board over the longer entries, and painted arrows on the ramps. The posts go into the cells' lit meshes.
const STEEL = [0.45, 0.47, 0.5];
// way name -> its board (js/freeway-furniture.js BOARDS)
const EXITS = { 'Footscray Road Exit': 0, 'Williamstown Road Exit': 1, 'Flemington Road Exit': 2, 'Batman Avenue Exit': 3, 'Todd Road Exit': 4, 'Cook Street Exit': 5, 'Melbourne Road Exit': 10, 'Footscray Road City Ramp': 0 };
const ENTRIES = [ // a ramp's first sample at its street -> where it goes
  [-2641, -1648, 6], [-2486, -1590, 7], [-2026, 579, 7], [-4078, 21, 9], [-4490, 10, 9], [-4615, 316, 7], [-4741, 331, 7], [-851, 987, 8], [-5352, -2209, 9], [-1144, -3287, 9], [-6944, -1239, 11]
];

export function rampSigns({ ways, surfaceAt, terrainHeight, signs, cellOf, colliders, deckBetween, posts }) {
  const post = (x, y0, z, s, y1, r = 0.12) => {
    const L = cellOf(x, z).lit; L.ctx = null; L.box(x, y0, z, s.ux, s.uz, r, r, y1, STEEL);
    colliders.push({ minX: x - 0.25, maxX: x + 0.25, minZ: z - 0.25, maxZ: z + 0.25, minY: y0 - 0.5, maxY: y1, freeway: true });
  };
  const at = (s, o) => [s.x + s.nx * o, 0, s.z + s.nz * o];
  // a small sign's post and board: no collider, js/knockdown.js breaks them off instead (`y`: the road beside it)
  const small = (x, y0, z, s, y1, r, y, board) => posts.push({ kind: 'post', x, z, y, base: y0, h: y1 - y0, w: r * 2, turn: Math.atan2(s.ux, s.uz), r: 0.35, board });
  const other = (w, x, z, y) => surfaceAt(x, z, y, w.wi) !== null;
  const arrow = (w, d) => {
    let i = 0; while (i < w.S.length - 1 && w.cum[i] < d) i++;
    const s = w.S[i];
    if (s.cov) return;
    for (let k = 0; k < w.nl; k++) signs.arrow(s, -s.hw + 0.7 + w.laneW * (k + 0.5), (x, z) => (surfaceAt(x, z, s.y + 0.2) ?? s.y) + 0.02);
  };
  const cantilever = (s, k) => { // over the left lane, its post outside the barrier
    const o = -(s.hw + 0.75), bw = Math.min(6.6, s.hw * 2 - 1), bh = bw / 2.7, y0 = s.y + 5.7, p = at(s, o);

    const c = -(s.hw - bw / 2 - 0.2), q = at(s, c);
    if (surfaceAt(q[0], q[2], s.y + 7) !== null && surfaceAt(q[0], q[2], s.y + 7) > s.y + 2) return false;
    post(p[0], Math.min(s.y - 1.2, s.y), p[2], s, y0 + bh * 0.75, 0.18);
    const L = cellOf(s.x, s.z).lit, m = at(s, (o + c + bw / 2) / 2); L.ctx = null;
    for (const y of [y0 + bh * 0.22, y0 + bh * 0.7]) L.box(m[0], y, m[2], s.nx, s.nz, Math.abs(c + bw / 2 - o) / 2, 0.07, y + 0.14, STEEL);
    signs.board([q[0] - s.ux * 0.14, 0, q[2] - s.uz * 0.14], s, bw, y0, y0 + bh, 'b' + k, 0, true);
    return true;
  };
  const along = (w, d) => { let i = 0; while (i < w.S.length - 1 && w.cum[i] < d) i++; return w.S[i]; };
  // the nose of a split: the first place where two roads that start as one have parted by 1.2 m
  const nose = (w) => {
    let was = false;
    for (let i = 0; i < w.S.length && w.cum[i] < 260; i++) {
      const s = w.S[i], e = [-1, 1].map((sd) => other(w, s.x + s.nx * sd * (s.hw + 0.3), s.z + s.nz * sd * (s.hw + 0.3), s.y));
      if (e[0] !== e[1] || (e[0] && e[1])) { was = was || (e[0] && !e[1] ? -1 : 1); continue; }
      if (!was) continue;
      const o = was * (s.hw + 0.75), p = at(s, o), y = s.y;
      if (other(w, p[0], p[2], y)) continue;
      small(p[0], y - 0.6, p[2], s, y + 1.75, 0.07, y, { range:
      signs.board([p[0] - s.ux * 0.1, 0, p[2] - s.uz * 0.1], s, 2.1, y + 1.25, y + 1.6, 'chevron', 0.15, true) });
      return true;
    }
    return false;
  };
  let count = 0;
  for (const w of ways) {
    const s0 = w.S[0], start = s0.end === -1 && other(w, s0.x, s0.z, s0.y);
    if (w.S.length < 5) continue;
    if (start && !s0.straight && nose(w)) count++;
    const ex = EXITS[w.name];
    if (ex !== undefined) {
      // the board stands on the road the ramp leaves, about 60 m before it, or a little way on to the ramp itself
      let main = null, i0 = 0, bd = 8;
      for (const m of ways) if (m !== w && m.kind === 0) m.S.forEach((s, i) => { const d = Math.hypot(s.x - s0.x, s.z - s0.z); if (d < bd && Math.abs(s.y - s0.y) < 1 && s.ux * s0.ux + s.uz * s0.uz > 0.9) { bd = d; main = m; i0 = i; } });
      let done = false;
      if (main) for (const back of [60, 45, 80, 25]) { let i = i0; while (i > 0 && main.cum[i0] - main.cum[i] < back) i--; if (main.cum[i0] - main.cum[i] >= back * 0.8 && !main.S[i].cov && cantilever(main.S[i], ex)) { done = true; break; } }
      if (!done) cantilever(along(w, 12), ex);
    }
    if (w.kind === 1) for (let d = 26, k = 0; d < w.cum[w.S.length - 1] - 20 && k < 3; d += 75, k++) arrow(w, d);
    const en = ENTRIES.find(([x, z]) => Math.hypot(x - s0.x, z - s0.z) < 4);
    if (en) {
      const s = along(w, 13);
      for (const sd of [-1, 1]) { // (either side of the ramp's mouth)
        const p = at(s, sd * (s.hw + 0.9)); if (other(w, p[0], p[2], s.y)) continue;
        const y = terrainHeight(p[0], p[2]);
        small(p[0], y - 0.3, p[2], s, y + 3.3, 0.06, y, { range:
        signs.board([p[0] - s.ux * 0.09, 0, p[2] - s.uz * 0.09], s, 2.3, y + 2.5, y + 3.25, 'entry', 0, true) });
      }
      if (w.cum[w.S.length - 1] > 40) cantilever(along(w, Math.min(34, w.cum[w.S.length - 1] - 8)), en[2]);
    }
  }
  return count;
}
