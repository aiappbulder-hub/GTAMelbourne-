// The terrain draping kernel (no three.js, so a Web Worker can run it: js/drape-worker.js). js/terrain.js wraps it for
// geometries (drapeGeometry, on the main thread) and farms the city's ground out to workers (drapeGroupAsync), as the
// streamed-terrain browser games do with their geometry, so the start-up's biggest build step runs on other cores.
//
// A geometry (world coordinates) is draped over the terrain: edges longer than maxEdge (inside the terrain's extent) are
// bisected, interpolating every attribute, then each vertex's y is raised by the terrain under it + lift, and upward
// normals take the slope's.
// Adaptive (the city's ground, kerbs and parks): an edge over maxEdge is only bisected where the terrain under it bends
// away from the straight line between its ends by more than tol (sampled at 5 points), and always above cap. A triangle
// is split, always on its longest edge (so the splitting ends), if any long edge of it bends; when that longest edge is
// itself straight ground, its midpoint stays on the chord (its lift is the mean of its ends'), so a neighbour that
// leaves the edge whole meets it with no crack. Flat ground keeps its big triangles. Not adaptive: every edge over
// maxEdge is split (thin overlays such as road paint and rails, 3 cm up, which must not dip under the road).

const SAMPLES = [0.125, 0.3, 0.5, 0.7, 0.875];

/**
 * Height over the terrain grid ({ x0, z0, cell, nx, nz, grid }) and its slope normal (js/terrain.js uses this too, so the
 * drawn ground, the cars and the people all read one surface). The grid's cells are the control points of a quadratic
 * B-spline: a surface whose slope never jumps. (Read bilinearly, the road's grade kinked at every 25 m grid line, which a
 * car felt as a bump.) A cell of zeros among zeros stays exactly 0.
 */
export function makeTerrainSampler({ x0: X0, z0: Z0, cell: CELL, nx: NX, nz: NZ, grid: GRID }) {
  const X1 = X0 + (NX - 1) * CELL, Z1 = Z0 + (NZ - 1) * CELL;
  const R = CELL / 2; // (the surface runs out to 0 half a cell past the grid)
  const height = (x, z) => {
    if (!(x > X0 - R && x < X1 + R && z > Z0 - R && z < Z1 + R)) return 0;
    const fx = (x - X0) / CELL, fz = (z - Z0) / CELL;
    const i = Math.round(fx), j = Math.round(fz); // the nearest cell, and the point's place in it (-0.5..0.5)
    const u = fx - i, v = fz - j;
    if (i < 1 || j < 1 || i > NX - 2 || j > NZ - 2) { // (the rim: level ground beyond it)
      let h = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if (i + a < 0 || j + b < 0 || i + a >= NX || j + b >= NZ) continue;
        h += GRID[(j + b) * NX + i + a] * (a ? 0.5 * (0.5 + a * u) ** 2 : 0.75 - u * u) * (b ? 0.5 * (0.5 + b * v) ** 2 : 0.75 - v * v);
      }
      return h;
    }
    const a0 = 0.5 * (0.5 - u) * (0.5 - u), a1 = 0.75 - u * u, a2 = 0.5 * (0.5 + u) * (0.5 + u);
    const k = j * NX + i, p = k - NX, q = k + NX;
    return (GRID[p - 1] * a0 + GRID[p] * a1 + GRID[p + 1] * a2) * 0.5 * (0.5 - v) * (0.5 - v)
      + (GRID[k - 1] * a0 + GRID[k] * a1 + GRID[k + 1] * a2) * (0.75 - v * v)
      + (GRID[q - 1] * a0 + GRID[q] * a1 + GRID[q + 1] * a2) * 0.5 * (0.5 + v) * (0.5 + v);
  };
  const normal = (x, z, out, d = 1.5) => {
    const dx = (height(x + d, z) - height(x - d, z)) / (2 * d);
    const dz = (height(x, z + d) - height(x, z - d)) / (2 * d);
    const L = Math.hypot(dx, 1, dz);
    out.x = -dx / L; out.y = 1 / L; out.z = -dz / L;
    return out;
  };
  return { height, normal, X0, X1, Z0, Z1 };
}

/**
 * attrs: [{ name, size, norm, array }] (typed arrays, 'position' among them), index: a typed array or null.
 * opts: { maxEdge, lift, adaptive, tol, cap, stats }. Returns { attrs, index, stats } with new arrays.
 */
export function drapeArrays(attrs, index0, { maxEdge = 25, lift = 0, adaptive = false, tol = 0.015, cap: DCAP = 100, stats = false }, S) {
  const { height: terrainHeight, normal: terrainNormal, X0, X1, Z0, Z1 } = S;
  const FULL = !adaptive;
  const pa0 = attrs.find((a) => a.name === 'position');
  const vcount0 = pa0.array.length / pa0.size;
  let cap = vcount0 * 2 + 64;
  const arrays = attrs.map((a) => {
    const data = new Float64Array(cap * a.size);
    data.set(a.array);
    return { name: a.name, size: a.size, norm: a.norm, data, ctor: a.array.constructor };
  });
  const PA = arrays[attrs.indexOf(pa0)];
  const index = index0 || Uint32Array.from({ length: vcount0 }, (_, i) => i);
  let count = vcount0;
  // midpoint cache: an open-addressed hash of the edge (lo, hi) -> new vertex
  let hcap = 1 << 14;
  while (hcap < vcount0 * 4) hcap <<= 1;
  let hA = new Int32Array(hcap).fill(-1), hB = new Int32Array(hcap), hM = new Int32Array(hcap), hUsed = 0;
  const slot = (a, b) => {
    let h = (Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA77)) & (hcap - 1);
    while (hA[h] !== -1 && (hA[h] !== a || hB[h] !== b)) h = (h + 1) & (hcap - 1);
    return h;
  };
  const grow = () => {
    const oA = hA, oB = hB, oM = hM;
    hcap <<= 1; hA = new Int32Array(hcap).fill(-1); hB = new Int32Array(hcap); hM = new Int32Array(hcap);
    for (let i = 0; i < oA.length; i++) if (oA[i] !== -1) { const h = slot(oA[i], oB[i]); hA[h] = oA[i]; hB[h] = oB[i]; hM[h] = oM[i]; }
  };
  const edgeLong = (a, b) => {
    const P = PA.data;
    const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2];
    if ((ax > bx ? ax : bx) < X0 || (ax < bx ? ax : bx) > X1 || (az > bz ? az : bz) < Z0 || (az < bz ? az : bz) > Z1) return 0;
    const dx = ax - bx, dy = P[a * 3 + 1] - P[b * 3 + 1], dz = az - bz;
    const l2 = dx * dx + dz * dz;
    return l2 > maxEdge * maxEdge ? Math.sqrt(l2 + dy * dy) : 0;
  };
  // the terrain under each vertex (cached; a straight edge's midpoint holds the mean of its ends' instead)
  let thc = new Float64Array(cap).fill(NaN);
  const th = (i) => {
    if (i >= thc.length) { const n = new Float64Array(cap).fill(NaN); n.set(thc); thc = n; }
    let h = thc[i];
    if (h !== h) h = thc[i] = terrainHeight(PA.data[i * 3], PA.data[i * 3 + 2]);
    return h;
  };
  // a long edge whose terrain bends away from its chord
  const bends = (a, b) => {
    if (FULL) return true;
    const P = PA.data;
    const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2];
    if ((ax - bx) ** 2 + (az - bz) ** 2 > DCAP * DCAP) return true;
    const ha = th(a), hb = th(b);
    for (const f of SAMPLES) if (Math.abs(terrainHeight(ax + (bx - ax) * f, az + (bz - az) * f) - (ha + (hb - ha) * f)) > tol) return true;
    return false;
  };
  const mid = (a, b) => {
    if (a > b) { const t = a; a = b; b = t; }
    let h = slot(a, b);
    if (hA[h] !== -1) return hM[h];
    if ((hUsed + 1) * 2 > hcap) { grow(); h = slot(a, b); }
    hA[h] = a; hB[h] = b; hUsed++;
    if (count >= cap) {
      cap *= 2;
      for (const A of arrays) { const d = new Float64Array(cap * A.size); d.set(A.data); A.data = d; }
    }
    const m = count++;
    hM[h] = m;
    for (const A of arrays) { const D = A.data, s = A.size; for (let c = 0; c < s; c++) D[m * s + c] = (D[a * s + c] + D[b * s + c]) / 2; }
    return m;
  };
  const split = (a, b) => {
    const before = count, d = mid(a, b);
    if (d >= before && !bends(a, b)) { th(d); thc[d] = (th(a) + th(b)) / 2; } // (a new midpoint: decided once, from the edge alone)
    return d;
  };
  let out = new Uint32Array(index.length + 1024), outN = 0;
  let stack = new Int32Array(3 * 1024), sp = 0;
  const emit = (a, b, c) => {
    if (outN + 3 > out.length) { const n = new Uint32Array(out.length * 2); n.set(out); out = n; }
    out[outN++] = a; out[outN++] = b; out[outN++] = c;
  };
  const push2 = (a, b, c, d, e, f) => {
    if (sp + 6 > stack.length) { const n = new Int32Array(stack.length * 2); n.set(stack); stack = n; }
    stack[sp++] = a; stack[sp++] = b; stack[sp++] = c; stack[sp++] = d; stack[sp++] = e; stack[sp++] = f;
  };
  for (let t = 0; t < index.length; t += 3) {
    stack[0] = index[t]; stack[1] = index[t + 1]; stack[2] = index[t + 2]; sp = 3;
    while (sp) {
      const c = stack[--sp], b = stack[--sp], a = stack[--sp];
      const l0 = edgeLong(a, b), l1 = edgeLong(b, c), l2 = edgeLong(c, a);
      const m = Math.max(l0, l1, l2);
      if (m === 0 || !((l0 && bends(a, b)) || (l1 && bends(b, c)) || (l2 && bends(c, a)))) { emit(a, b, c); continue; }
      if (m === l0) { const d = split(a, b); push2(a, d, c, d, b, c); }
      else if (m === l1) { const d = split(b, c); push2(a, b, d, a, d, c); }
      else { const d = split(c, a); push2(a, b, d, d, b, c); }
    }
  }
  out = out.subarray(0, outN);
  const st = { tris: outN / 3, verts: count, maxErr: 0, sumErr: 0, n: 0 };
  if (stats) {
    const D = PA.data;
    for (let t = 0; t < out.length; t += 3) {
      const a = out[t], b = out[t + 1], c = out[t + 2];
      const cx = (D[a * 3] + D[b * 3] + D[c * 3]) / 3, cz = (D[a * 3 + 2] + D[b * 3 + 2] + D[c * 3 + 2]) / 3;
      const e = Math.abs((th(a) + th(b) + th(c)) / 3 - terrainHeight(cx, cz));
      st.n++; st.sumErr += e; if (e > st.maxErr) st.maxErr = e;
    }
  }
  const result = arrays.map((A) => ({ name: A.name, size: A.size, norm: A.norm, array: new A.ctor(A.data.subarray(0, count * A.size)) }));
  const P = result[attrs.indexOf(pa0)].array, ps = pa0.size;
  for (let i = 0; i < count; i++) P[i * ps + 1] = P[i * ps + 1] + (FULL ? terrainHeight(P[i * ps], P[i * ps + 2]) : th(i)) + lift;
  const N = result.find((a) => a.name === 'normal');
  if (N) { // upward faces take the slope's normal
    const t = { x: 0, y: 1, z: 0 }, A = N.array, s = N.size;
    for (let i = 0; i < count; i++) if (A[i * s + 1] > 0.9) { terrainNormal(P[i * ps], P[i * ps + 2], t); A[i * s] = t.x; A[i * s + 1] = t.y; A[i * s + 2] = t.z; }
  }
  return { attrs: result, index: count > 65535 ? out.slice() : Uint16Array.from(out), stats: st };
}
