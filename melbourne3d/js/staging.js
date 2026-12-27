// Where people stand and walk in the story, and where the camera goes: clear of cars and walls.
//  - walker(w, tx, tz, top, dt): one frame of someone walking to (tx, tz): round buildings by the navmesh (js/navmesh.js), round
//    cars along their sides, setting off and pulling up over a few steps
//  - stand(at, from, others): how the player and the others are placed round whoever they talk to, so that nobody is in a car or
//    a wall and the camera has room on at least one side
//  - eye(from, to, prefer): where to film `to` from, seen past `from`: over a shoulder, the other shoulder, side on, or close up
import { polygonContains } from './building-collision.js';
import { blockAt } from './city-config.js';

export function createStaging({ controllerManager, combat = () => null }) {
  const boxes = (x, z, r) => combat()?.boxesNear?.(x, z, r) || [];
  const inBox = (b, x, z, m) => { const f = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = x - b.x, dz = z - b.z; return Math.abs(dx * f + dz * c) < b.halfL + m && Math.abs(dx * c - dz * f) < b.halfW + m; };
  const walls = (x, z, r) => (controllerManager.nearColliders?.(x, z, r) || []).filter((c) => (c.minY ?? 0) - (c.groundY ?? 0) < 2 && (c.maxY === undefined || c.maxY - (c.groundY ?? c.minY ?? 0) > 0.9));
  function inWall(list, x, z, m) {
    for (const c of list) {
      if (x < c.minX - m || x > c.maxX + m || z < c.minZ - m || z > c.maxZ + m) continue;
      if (c.obb) { const o = c.obb, dx = x - o.cx, dz = z - o.cz; if (Math.abs(dx * o.cs - dz * o.sn) > o.hx + m || Math.abs(dx * o.sn + dz * o.cs) > o.hz + m) continue; return true; }
      if (!c.polygon || polygonContains(c.polygon, x, z) || (m > 0 && [[m, 0], [-m, 0], [0, m], [0, -m]].some(([a, b]) => polygonContains(c.polygon, x + a, z + b)))) return true;
    }
    return false;
  }
  /** What is round (x, z), gathered once for a run of questions */
  function around(x, z, r) {
    const B = boxes(x, z, r), W = walls(x, z, r);
    const clear = (px, pz, m = 0.45) => !B.some((b) => inBox(b, px, pz, m)) && !inWall(W, px, pz, m);
    const line = (ax, az, bx, bz) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3); for (let i = 0; i <= n; i++) if (!clear(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, 0.12)) return false; return true; };
    return { clear, line, wall: (px, pz, m = 0) => inWall(W, px, pz, m) };
  }

  // ---- the camera -----------------------------------------------------------------------------------------------------
  // the places to film `to` from, best first: { x, z, h (over the heads' height), wide }
  function eyes(from, to) {
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1, f = { x: dx / d, z: dz / d }, r = { x: -f.z, z: f.x };
    const mx = (from.x + to.x) / 2, mz = (from.z + to.z) / 2, out = [];
    for (const s of [1, -1]) out.push({ x: from.x - f.x * 0.9 + r.x * 0.62 * s, z: from.z - f.z * 0.9 + r.z * 0.62 * s, h: 0.1, kind: 'shoulder' });
    for (const s of [1, -1]) out.push({ x: mx + r.x * 2.5 * s - f.x * 0.7, z: mz + r.z * 2.5 * s - f.z * 0.7, h: -0.05, kind: 'side' });
    for (const s of [1, -1]) out.push({ x: to.x - f.x * 1.15 + r.x * 0.6 * s, z: to.z - f.z * 1.15 + r.z * 0.6 * s, h: 0, kind: 'close' });
    return out;
  }
  const good = (A, e, to) => A.clear(e.x, e.z, 0.3) && A.line(e.x, e.z, to.x, to.z);
  /** Where to film `to` from. prefer: a kind to try first ('side': both of them in the picture) */
  function eye(from, to, prefer = null) {
    const A = around((from.x + to.x) / 2, (from.z + to.z) / 2, 6), all = eyes(from, to);
    const list = prefer ? [...all.filter((e) => e.kind === prefer), ...all.filter((e) => e.kind !== prefer)] : all;
    return list.find((e) => good(A, e, to)) || all[4];
  }

  // the ground under a pair of feet is level (nobody talks with one leg in the gutter)
  const ground = (x, z) => controllerManager.getGroundHeight(x, z, 'person') ?? 0;
  const level = (x, z) => { const h = ground(x, z); return [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([a, b]) => Math.abs(ground(x + a, z + b) - h) < 0.05); };

  // ---- standing -------------------------------------------------------------------------------------------------------
  /** at: whoever is talked to; from: where the player comes from; n: how many others. { at, me, spots } */
  function stand(at, from, n = 0) {
    let best = null, bs = -Infinity;
    const A = around(at.x, at.z, 12), a0 = Math.atan2(from.x - at.x, from.z - at.z);
    const tries = [[0, 0]];
    if (!A.clear(at.x, at.z, 0.5) || !level(at.x, at.z)) for (const r of [1.2, 2.2, 3.4, 5]) for (let i = 0; i < 12; i++) tries.push([Math.sin((i * Math.PI) / 6) * r, Math.cos((i * Math.PI) / 6) * r]);
    for (const [ox, oz] of tries) {
      const g = { x: at.x + ox, z: at.z + oz };
      if (!A.clear(g.x, g.z, 0.5)) { if (ox || oz || tries.length === 1) continue; }
      for (let i = 0; i < 16; i++) {
        const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8), f = { x: Math.sin(a), z: Math.cos(a) };
        const me = { x: g.x + f.x * 1.7, z: g.z + f.z * 1.7 }, spots = [];
        for (let k = 0; k < n; k++) { const s = (k % 2 ? -1 : 1) * (1.15 + 0.5 * (k >> 1)); spots.push({ x: g.x - f.z * s - f.x * -0.2, z: g.z + f.x * s - f.z * -0.2 }); }
        let v = -0.05 * i - 0.6 * Math.hypot(ox, oz);
        v += A.clear(me.x, me.z, 0.5) ? 6 : -20;
        for (const q of spots) v += A.clear(q.x, q.z, 0.45) ? 2 : -10;
        for (const q of [g, me, ...spots]) if (!level(q.x, q.z)) v -= 2.5;
        for (const q of [g, me, ...spots]) if (blockAt(q.x, q.z)) v += 0.8; // (on the footpath, not in the road)
        const E1 = eyes(me, g), E2 = eyes(g, me);
        for (const E of [E1, E2]) { if (E.slice(0, 2).some((e) => good(A, e, E === E1 ? g : me))) v += 3; else if (!E.some((e) => good(A, e, E === E1 ? g : me))) v -= 6; }
        if (E1.slice(2, 4).some((e) => good(A, e, g))) v += 1.5;
        if (v > bs) { bs = v; best = { at: g, me, spots }; }
      }
      if (bs > 8 && (ox || oz)) break;
    }
    return best || { at, me: { x: at.x + Math.sin(a0) * 1.7, z: at.z + Math.cos(a0) * 1.7 }, spots: Array.from({ length: n }, () => ({ x: at.x, z: at.z })) };
  }

  // ---- walking --------------------------------------------------------------------------------------------------------
  function walker(w, tx, tz, top, dt) {
    const d = Math.hypot(tx - w.x, tz - w.z), nav = combat()?.nav;
    let want = d > 0.2 ? Math.min(top, 0.5 + d * 1.6) : 0; // (slowing for the last metre)
    nav?.want(w.x, w.z, 25);
    let dir = null;
    if (want) dir = (d > 1.5 ? nav?.follow(w, tx, tz, 0.3) : null) || { x: (tx - w.x) / d, z: (tz - w.z) / d };
    w.v = (w.v || 0) + Math.max(-5 * dt, Math.min(3 * dt, want - (w.v || 0)));
    if (!want && w.v < 0.15) { w.v = 0; return 0; }
    if (dir) {
      // cars in the way: the shortest way round them, corner to corner (looked for again twice a second, as cars come and go)
      const B = boxes(w.x, w.z, 11).filter((b) => !inBox(b, tx, tz, 0.4));
      w.seek = (w.seek || 0) - dt;
      if (w.seek <= 0) { w.seek = 0.5; w.via = B.length ? detour(w, dir, tx, tz, Math.min(d, 8), B) : null; }
      while (w.via?.length && Math.hypot(w.via[0].x - w.x, w.via[0].z - w.z) < 0.3) w.via.shift();
      if (w.via?.length) { const k = Math.hypot(w.via[0].x - w.x, w.via[0].z - w.z); dir = { x: (w.via[0].x - w.x) / k, z: (w.via[0].z - w.z) / k }; }
      const l = w.dir ? Math.min(1, dt * 7) : 1;
      w.dir = w.dir || { ...dir };
      w.dir.x += (dir.x - w.dir.x) * l; w.dir.z += (dir.z - w.dir.z) * l;
      const n = Math.hypot(w.dir.x, w.dir.z) || 1;
      w.x += (w.dir.x / n) * w.v * dt; w.z += (w.dir.z / n) * w.v * dt;
      for (const b of B) push(w, b);
    }
    return w.v;
  }
  // corner points round the cars B on the way to a point `reach` metres on: [] when the way is clear
  function detour(w, dir, tx, tz, reach, B) {
    const M = 0.42, open = (a, b) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2); for (let i = 1; i <= n; i++) { const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n; if (B.some((q) => inBox(q, x, z, M))) return false; } return true; };
    const goal = reach >= Math.hypot(tx - w.x, tz - w.z) - 0.01 ? { x: tx, z: tz } : { x: w.x + dir.x * reach, z: w.z + dir.z * reach };
    for (let i = 0; i < 12 && B.some((q) => inBox(q, goal.x, goal.z, M)); i++) { goal.x += dir.x * 0.6; goal.z += dir.z * 0.6; }
    if (open(w, goal)) return null;
    const A = around(w.x, w.z, 12), N = [{ x: w.x, z: w.z, g: 0 }];
    for (const b of B) for (const a of [1, -1]) for (const s of [1, -1]) {
      const f = Math.sin(b.yaw), c = Math.cos(b.yaw), l = (b.halfL + 0.6) * a, k = (b.halfW + 0.6) * s, q = { x: b.x + f * l + c * k, z: b.z + c * l - f * k, g: Infinity };
      if (A.clear(q.x, q.z, 0.3)) N.push(q);
    }
    N.push({ ...goal, g: Infinity });
    const last = N[N.length - 1], left = new Set(N);
    while (left.size) {
      let u = null;
      for (const q of left) if (!u || q.g < u.g) u = q;
      if (!u || u.g === Infinity) return null;
      left.delete(u);
      if (u === last) break;
      for (const q of left) { const g = u.g + Math.hypot(q.x - u.x, q.z - u.z); if (g < q.g && open(u, q)) { q.g = g; q.from = u; } }
    }
    const out = [];
    for (let q = last; q && q !== N[0]; q = q.from) out.unshift({ x: q.x, z: q.z });
    return out;
  }
  function push(w, b, m = 0.4) { // out of a car's footprint, by the shorter way
    const f = { x: Math.sin(b.yaw), z: Math.cos(b.yaw) }, dx = w.x - b.x, dz = w.z - b.z, a = dx * f.x + dz * f.z, s = dx * f.z - dz * f.x;
    const pa = b.halfL + m - Math.abs(a), ps = b.halfW + m - Math.abs(s);
    if (pa <= 0 || ps <= 0) return false;
    if (ps < pa) { const k = Math.sign(s || 1) * ps; w.x += f.z * k; w.z -= f.x * k; } else { const k = Math.sign(a || 1) * pa; w.x += f.x * k; w.z += f.z * k; }
    return true;
  }
  return { walker, stand, eye, around, boxes, push };
}
