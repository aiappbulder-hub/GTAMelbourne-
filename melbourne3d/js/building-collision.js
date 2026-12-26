// Big outlines (an irregular kerb island, a park, a long building: some have hundreds of corners) get a lazy grid of
// their edges, so a test only looks at the edges near the point: the road network's set-up spent ~0.6 s scanning whole
// rings. Same answers (the same edges that could matter are tested); small outlines are scanned as before.
const ACC_MIN = 40, ACC_CELL = 6;
const gridded = new Set();
/** Loading asks about almost every outline; afterwards a few grids come back where they are asked for (~14 MB) */
export function dropEdgeGrids() {
  for (const p of gridded) delete p._edgeGrid;
  gridded.clear();
}
function edgeGrid(polygon) {
  let n = polygon.outer.length;
  for (const h of polygon.holes) n += h.length;
  if (n < ACC_MIN) return null;
  const acc = polygon._edgeGrid;
  if (acc && acc.n === n && acc.outer === polygon.outer) return acc;
  const rows = new Map(), cells = new Map(), edges = [];
  let gx0 = Infinity, gx1 = -Infinity, gz0 = Infinity, gz1 = -Infinity;
  for (let r = -1; r < polygon.holes.length; r++) {
    const ring = r < 0 ? polygon.outer : polygon.holes[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i], id = edges.length / 2;
      edges.push(a, b);
      const z0 = Math.floor(Math.min(a.z, b.z) / ACC_CELL), z1 = Math.floor(Math.max(a.z, b.z) / ACC_CELL);
      const x0 = Math.floor(Math.min(a.x, b.x) / ACC_CELL), x1 = Math.floor(Math.max(a.x, b.x) / ACC_CELL);
      gx0 = Math.min(gx0, x0); gx1 = Math.max(gx1, x1); gz0 = Math.min(gz0, z0); gz1 = Math.max(gz1, z1);
      for (let zz = z0; zz <= z1; zz++) (rows.get(zz) || rows.set(zz, []).get(zz)).push(id);
      // the cells along the edge (not its bounding box: some outlines run kilometres out to the horizon), covered
      // conservatively: each half-cell piece of it adds the cells of its own bounds
      const L = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(L / (ACC_CELL * 0.5)));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps, t1 = (s + 1) / steps;
        const px = a.x + (b.x - a.x) * t0, pz = a.z + (b.z - a.z) * t0, qx = a.x + (b.x - a.x) * t1, qz = a.z + (b.z - a.z) * t1;
        for (let xx = Math.floor(Math.min(px, qx) / ACC_CELL); xx <= Math.floor(Math.max(px, qx) / ACC_CELL); xx++) {
          for (let zz = Math.floor(Math.min(pz, qz) / ACC_CELL); zz <= Math.floor(Math.max(pz, qz) / ACC_CELL); zz++) {
            const k = xx * 1048576 + zz;
            const l = cells.get(k) || cells.set(k, []).get(k);
            if (l[l.length - 1] !== id) l.push(id);
          }
        }
      }
    }
  }
  gridded.add(polygon);
  return (polygon._edgeGrid = { n, outer: polygon.outer, rows, cells, edges, gx0, gx1, gz0, gz1, stamp: new Uint32Array(edges.length / 2), tick: 0 });
}

function polygonContains(polygon, x, z) {
  const g = edgeGrid(polygon);
  if (g) {
    let inside = false;
    const l = g.rows.get(Math.floor(z / ACC_CELL));
    if (l) for (const id of l) {
      const b = g.edges[id * 2], a = g.edges[id * 2 + 1]; // (a = ring[i], b = ring[j], as below)
      if ((a.z > z) !== (b.z > z) && x < a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)) inside = !inside;
    }
    return inside;
  }
  let inside = false;
  for (let r = -1; r < polygon.holes.length; r++) {
    const ring = r < 0 ? polygon.outer : polygon.holes[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.z > z) !== (b.z > z) && x < a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)) inside = !inside;
    }
  }
  return inside;
}

// One edge (a -> b) against the box (half sizes hx, hz about (x, z), turned by cs, sn)
function edgeHitsBox(a, b, x, z, hx, hz, cs, sn) {
  const ax = (a.x - x) * cs - (a.z - z) * sn, az = (a.x - x) * sn + (a.z - z) * cs;
  const dx = (b.x - a.x) * cs - (b.z - a.z) * sn, dz = (b.x - a.x) * sn + (b.z - a.z) * cs;
  let lo = 0, hi = 1;
  if (Math.abs(dx) < 1e-10) {
    if (Math.abs(ax) >= hx) return false;
  } else {
    const t0 = (-hx - ax) / dx, t1 = (hx - ax) / dx;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
  }
  if (Math.abs(dz) < 1e-10) {
    if (Math.abs(az) >= hz) return false;
  } else {
    const t0 = (-hz - az) / dz, t1 = (hz - az) / dz;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
  }
  return hi - lo > 1e-10;
}

// Test the actual outline, including courtyards, after the caller's cheap bounds check.
function polygonBoxOverlaps(polygon, x, z, hx, hz, cs = 1, sn = 0) {
  if (polygonContains(polygon, x, z)) return true;
  const g = edgeGrid(polygon);
  if (g) {
    // the edges in the cells the box's bounds reach into (any turn: its bounding square), each tested once
    const rx = sn === 0 ? hx : Math.hypot(hx, hz), rz = sn === 0 ? hz : rx;
    // (clamped to the outline's own cells; a box that covers many of them scans the edges instead)
    const cx0 = Math.max(g.gx0, Math.floor((x - rx) / ACC_CELL)), cx1 = Math.min(g.gx1, Math.floor((x + rx) / ACC_CELL));
    const cz0 = Math.max(g.gz0, Math.floor((z - rz) / ACC_CELL)), cz1 = Math.min(g.gz1, Math.floor((z + rz) / ACC_CELL));
    if (!(cx0 <= cx1 && cz0 <= cz1)) return false; // (NaN, or no edge's cell anywhere near: no edge can cross the box)
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > g.edges.length) {
      for (let id = 0; id < g.edges.length / 2; id++) if (edgeHitsBox(g.edges[id * 2], g.edges[id * 2 + 1], x, z, hx, hz, cs, sn)) return true;
      return false;
    }
    const tick = g.tick = (g.tick + 1) >>> 0 || 1;
    for (let xx = cx0; xx <= cx1; xx++) {
      for (let zz = cz0; zz <= cz1; zz++) {
        const l = g.cells.get(xx * 1048576 + zz);
        if (l) for (const id of l) {
          if (g.stamp[id] === tick) continue;
          g.stamp[id] = tick;
          if (edgeHitsBox(g.edges[id * 2], g.edges[id * 2 + 1], x, z, hx, hz, cs, sn)) return true;
        }
      }
    }
    return false;
  }
  for (let r = -1; r < polygon.holes.length; r++) {
    const ring = r < 0 ? polygon.outer : polygon.holes[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      if (edgeHitsBox(ring[j], ring[i], x, z, hx, hz, cs, sn)) return true;
    }
  }
  return false;
}

function polygonContact(polygon, x, z, body, contact) {
  if (body.car) {
    const { hx, hz, cos, sin } = body;
    if (!polygonBoxOverlaps(polygon, x, z, hx, hz, cos, sin)) return false;
    if (!contact) return true;
    let best = Infinity, outNx = 0, outNz = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const tryDir = (ux, uz, dist) => {
      if (!(dist >= 0) || dist >= best || !Number.isFinite(ux + uz)) return;
      const step = dist + 1e-6;
      if (polygonBoxOverlaps(polygon, x + ux * step, z + uz * step, hx, hz, cos, sin)) return;
      best = dist; outNx = ux; outNz = uz;
    };
    const pushSigned = (ux, uz, s) => {
      if (s >= -1e-9) tryDir(ux, uz, Math.max(0, s));
      if (s <= 1e-9) tryDir(-ux, -uz, Math.max(0, -s));
    };
    const tryVec = (dx, dz) => {
      const length = Math.hypot(dx, dz);
      if (length > 0) tryDir(dx / length, dz / length, length);
    };
    // Whole-outline escape candidates avoid the internal seams of triangulated colliders.
    for (let r = -1; r < polygon.holes.length; r++) {
      const ring = r < 0 ? polygon.outer : polygon.holes[r];
      const n = ring.length;
      if (n === 0) continue;
      let prevNx = 0, prevNz = 0, prevSup = 0, hasPrev = false;
      for (let k = n - 1; k >= 0; k--) {
        const p0 = ring[k], p1 = ring[(k + 1) % n];
        const len0 = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        if (len0 > 0) {
          prevNx = -(p1.z - p0.z) / len0;
          prevNz = (p1.x - p0.x) / len0;
          prevSup = Math.abs(prevNx * cos - prevNz * sin) * hx + Math.abs(prevNx * sin + prevNz * cos) * hz;
          hasPrev = true;
          break;
        }
      }
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const a = ring[j], b = ring[i];
        if (a.x < minX) minX = a.x;
        if (a.x > maxX) maxX = a.x;
        if (a.z < minZ) minZ = a.z;
        if (a.z > maxZ) maxZ = a.z;
        const dx = a.x - x, dz = a.z - z;
        const ex = b.x - a.x, ez = b.z - a.z, length = Math.hypot(ex, ez);
        if (length > 0) {
          const nx = -ez / length, nz = ex / length;
          const d = dx * nx + dz * nz;
          const support = Math.abs(nx * cos - nz * sin) * hx + Math.abs(nx * sin + nz * cos) * hz;
          pushSigned(nx, nz, d + support);
          pushSigned(nx, nz, d - support);
          if (hasPrev) {
            const det = prevNx * nz - prevNz * nx;
            if (Math.abs(det) > 1e-6) {
              const d0 = dx * prevNx + dz * prevNz;
              for (const s0 of [-prevSup, prevSup]) {
                const c0 = d0 + s0;
                for (const s1 of [-support, support]) {
                  const c1 = d + s1;
                  tryVec((c0 * nz - c1 * prevNz) / det, (prevNx * c1 - nx * c0) / det);
                }
              }
            }
          }
          prevNx = nx; prevNz = nz; prevSup = support; hasPrev = true;
        }
        const u = dx * cos - dz * sin, v = dx * sin + dz * cos;
        pushSigned(cos, -sin, u + hx);
        pushSigned(cos, -sin, u - hx);
        pushSigned(sin, cos, v + hz);
        pushSigned(sin, cos, v - hz);
        for (const su of [-hx, hx]) {
          const du = u + su;
          for (const sv of [-hz, hz]) {
            const dv = v + sv;
            tryVec(du * cos + dv * sin, -du * sin + dv * cos);
          }
        }
        const d = Math.hypot(dx, dz);
        if (d > 0) {
          const support = (Math.abs(u) * hx + Math.abs(v) * hz) / d;
          pushSigned(dx / d, dz / d, d + support);
          pushSigned(dx / d, dz / d, d - support);
        }
      }
    }
    if (!Number.isFinite(best) && minX <= maxX) {
      const extX = Math.abs(cos) * hx + Math.abs(sin) * hz;
      const extZ = Math.abs(sin) * hx + Math.abs(cos) * hz;
      pushSigned(1, 0, maxX + extX - x);
      pushSigned(1, 0, minX - extX - x);
      pushSigned(0, 1, maxZ + extZ - z);
      pushSigned(0, 1, minZ - extZ - z);
    }
    if (!Number.isFinite(best)) return false;
    contact.nx = outNx; contact.nz = outNz; contact.depth = best + 1e-6;
    return true;
  }

  if (!circleContact(polygon, x, z, body.radius, contact)) return false;
  if (contact) {
    let dx = contact.nx * (contact.depth + 1e-6), dz = contact.nz * (contact.depth + 1e-6);
    // A concave corner may touch two walls. Resolve both before returning one combined push.
    for (let i = 0; i < 4; i++) {
      if (!circleContact(polygon, x + dx, z + dz, body.radius, contact)) {
        const depth = Math.hypot(dx, dz);
        if (depth > 0) {
          contact.depth = depth; contact.nx = dx / depth; contact.nz = dz / depth;
          return true;
        }
        break;
      }
      dx += contact.nx * (contact.depth + 1e-6); dz += contact.nz * (contact.depth + 1e-6);
    }
    // If dropped into a space narrower than the body, find an exit for its enclosing square.
    return polygonContact(polygon, x, z, { car: true, hx: body.radius, hz: body.radius, cos: 1, sin: 0 }, contact);
  }
  return true;
}

function circleContact(polygon, x, z, radius, contact) {
  const inside = polygonContains(polygon, x, z);
  let distance = Infinity, nx = 0, nz = 0, edgeX = 0, edgeZ = 0;
  for (let r = -1; r < polygon.holes.length; r++) {
    const ring = r < 0 ? polygon.outer : polygon.holes[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i], dx = b.x - a.x, dz = b.z - a.z;
      if (dx === 0 && dz === 0) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const qx = x - a.x - dx * t, qz = z - a.z - dz * t, d = Math.hypot(qx, qz);
      if (d < distance) { distance = d; nx = qx; nz = qz; edgeX = dx; edgeZ = dz; }
    }
  }
  if (!Number.isFinite(distance) || (!inside && distance >= radius)) return false;
  if (contact) {
    if (distance > 1e-10) {
      const sign = inside ? -1 : 1;
      nx *= sign / distance; nz *= sign / distance;
    } else {
      const length = Math.hypot(edgeX, edgeZ);
      nx = -edgeZ / length; nz = edgeX / length;
      if (polygonContains(polygon, x + nx * 1e-5, z + nz * 1e-5)) { nx = -nx; nz = -nz; }
    }
    contact.nx = nx; contact.nz = nz; contact.depth = radius + (inside ? distance : -distance);
  }
  return true;
}

// Fraction of a ray's clipped interval inside the footprint, used by the low-rate audio probes.
function polygonSegmentFraction(polygon, ax, az, dx, dz, enter, exit) {
  if (exit <= enter) return 0;
  const cuts = [enter, exit];
  for (let r = -1; r < polygon.holes.length; r++) {
    const ring = r < 0 ? polygon.outer : polygon.holes[r];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i], ex = b.x - a.x, ez = b.z - a.z;
      const cross = dx * ez - dz * ex;
      if (Math.abs(cross) < 1e-10) continue;
      const qx = a.x - ax, qz = a.z - az;
      const t = (qx * ez - qz * ex) / cross, u = (qx * dz - qz * dx) / cross;
      if (t > enter && t < exit && u >= 0 && u <= 1) cuts.push(t);
    }
  }
  cuts.sort((a, b) => a - b);
  let fraction = 0;
  for (let i = 1; i < cuts.length; i++) {
    const t = (cuts[i - 1] + cuts[i]) * 0.5;
    if (polygonContains(polygon, ax + dx * t, az + dz * t)) fraction += cuts[i] - cuts[i - 1];
  }
  return fraction;
}

export { polygonContains, polygonBoxOverlaps, polygonContact, polygonSegmentFraction };
