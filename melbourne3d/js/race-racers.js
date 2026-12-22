// The drivers of a street race (js/street-race.js): cars that are steered, not slid along a line. No three.js here, so
// tools/melbourne/check-race-lines.mjs runs whole races in node.
//
// Each racer looks along the racing line (js/race-line.js), picks a place across the road (a few times a second, over the
// room there really is: round slower cars, beside another racer, over the middle only while nothing comes the other way),
// steers at a point ahead with real front wheels and a real grip limit, and brakes for corners and for whatever it can't get
// round. Cars are solid to each other, the player, the traffic, trams, kerb islands and buildings. Each has its own skill
// (corner speed), nerve (how late it brakes, how small a gap it takes), reaction time and favourite line, and makes a mistake
// now and then. A jammed car backs off and goes round.
import { vehicleContact, resolveVehicleContact } from './vehicle-physics.js';
import { LINE_STEP, CAR_HALF_W as HW, CAR_HALF_L as HL } from './race-line.js';

const BASE = 2.7, MASS = 1500; // wheelbase (m), kg
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * P: buildRaceLine()'s line; solids(x, z, r) -> (px, pz) => boolean; defs: [{ skill, nerve }] (0..1); `slots`: [{ s, lat }] on the grid.
 * step(dt, others, playerS): others [{ x, z, h, v, hl, hw, mass, player?, vx?, vz?, w?, hit?(body) }], the traffic, trams and the player.
 */
export function createRacers({ P, solids, defs, slots, vTop = 38, rand = Math.random }) {
  const n = P.n, ci = (i) => clamp(i, 0, n - 1);
  // --- along the line
  const frame = (s, lat, out = {}) => { // the point `lat` right of the line at s
    const i = clamp(Math.floor(s / LINE_STEP), 0, n - 2);
    let k = i; while (k > 0 && P.S[k] > s) k--; while (k < n - 2 && P.S[k + 1] < s) k++;
    const t = clamp((s - P.S[k]) / (P.S[k + 1] - P.S[k] || 1), 0, 1), h = P.H[k] + wrap(P.H[k + 1] - P.H[k]) * t;
    out.x = P.X[k] + (P.X[k + 1] - P.X[k]) * t - Math.cos(h) * lat; out.z = P.Z[k] + (P.Z[k + 1] - P.Z[k]) * t + Math.sin(h) * lat;
    out.h = h; out.i = k;
    return out;
  };
  // where (x, z) is along the line, looked for between stations i0 and i1: { i, s, lat, d }
  function locate(x, z, i0, i1, out = {}, stride = 1) {
    let b = -1, bd = Infinity;
    for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i += stride) { const d = (P.X[i] - x) ** 2 + (P.Z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } }
    if (b < 0) b = ci(i0);
    const h = P.H[b], dx = x - P.X[b], dz = z - P.Z[b];
    out.i = b; out.s = P.S[b] + dx * Math.sin(h) + dz * Math.cos(h); out.lat = -dx * Math.cos(h) + dz * Math.sin(h); out.d = Math.sqrt(bd); out.h = h;
    return out;
  }
  // how fast it dares go at each point: the bend, and braking in time for the bends after it
  function profile(aLat, aBrake, top) {
    const p = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let k = -1; k <= 1; k++) c += Math.abs(P.curv[ci(i + k)]) / 3;
      p[i] = Math.min(top, Math.sqrt(aLat / Math.max(c, 1e-4)));
    }
    for (let i = n - 2; i >= 0; i--) p[i] = Math.min(p[i], Math.sqrt(p[i + 1] ** 2 + 2 * aBrake * LINE_STEP));
    return p;
  }

  const list = defs.map((def, k) => {
    const skill = def.skill, nerve = def.nerve ?? 0.5, g = frame(slots[k].s, slots[k].lat);
    return {
      def, k, x: g.x, z: g.z, h: g.h, v: 0, vl: 0, w: 0, steer: 0, brake: 0, acc: 0, i: g.i, s: slots[k].s, lat: slots[k].lat, lane: slots[k].lat, aim: slots[k].lat,
      top: vTop * (0.9 + 0.1 * skill), grip: 8.6 + 2.6 * skill, brk: 6.2 + 2.4 * nerve, room: 0.5 - 0.3 * nerve, pro: profile(6.6 + 2.6 * skill, 5 + 2 * nerve, vTop * (0.9 + 0.1 * skill)),
      pref: [-0.7, 0.8, -0.1, 0.4, -0.4][k % 5], react: 0.18 + 0.42 * rand() * (1.3 - skill), thinkT: 0.05 * k, oopsT: 14 + 30 * rand(), oops: 0, oopsKind: 0,
      stuckT: 0, backT: 0, jams: 0, stuckAll: 0, wallT: 0, place: 0, done: false, finishT: 0, hits: 0, solid: null, sx: 1e9, sz: 1e9, body: { mass: MASS, halfW: HW, halfL: HL }
    };
  });
  let clock = 0, order = 0;
  const contact = {}, tmp = {}, ob = { mass: 0 };
  const near = []; // what is round this racer: { o, s, lat, vs, vlat, hs, hl }

  const solidFor = (r) => { if (Math.abs(r.x - r.sx) + Math.abs(r.z - r.sz) > 5) { r.solid = solids(r.x, r.z, 14); r.sx = r.x; r.sz = r.z; } return r.solid; };
  // any of it in something solid?
  const inSolid = (r, x = r.x, z = r.z, h = r.h) => solidFor(r).box(x, z, h, HW, HL) > 0;

  function look(r, others) {
    near.length = 0;
    const add = (o, x, z, h, v, hl, hw) => {
      const dx = x - r.x, dz = z - r.z;
      if (dx * dx + dz * dz > 110 * 110) return;
      const q = locate(x, z, r.i - 14, r.i + 60, {}, 2), a = h - q.h, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
      if (q.d > 22) return;
      near.push({ o, s: q.s - r.s, lat: q.lat, vs: v * Math.cos(a), vlat: -v * Math.sin(a), hs: hl * c + hw * sn, hw: hw * c + hl * sn });
    };
    for (const o of list) if (o !== r) add(o, o.x, o.z, o.h, o.v, HL, HW);
    for (const o of others) add(o, o.x, o.z, o.h, o.v, o.hl, o.hw);
  }
  // the speed it can carry down `lat` without running into anything there
  function clearSpeed(r, lat, want, from = lat) {
    let v = want;
    const l0 = Math.min(lat, from), l1 = Math.max(lat, from);
    for (const q of near) {
      const gap = q.s - q.hs - HL;
      if (q.s < 0.5) continue;
      const t = clamp(gap / Math.max(4, r.v - q.vs), 0, 2.2), side = q.lat + (Math.abs(q.vlat) > 0.8 ? q.vlat * t : 0);
      const reach = q.hw + HW + r.room;
      const over = gap > 14 ? Math.abs(side - lat) < reach : side > l0 - reach && side < l1 + reach;
      if (!over && !(Math.abs(q.lat - lat) < reach && gap < 25)) continue;
      const oncoming = q.vs < -2;
      const c = oncoming ? Math.sqrt(2 * r.brk * Math.max(0, gap * 0.5 - 3)) : Math.max(0, q.vs) + Math.sqrt(2 * r.brk * 0.8 * Math.max(0, gap - 1.6 - r.room * 2)) - (gap < 1.6 ? 1.5 : 0);
      v = Math.min(v, Math.max(0, c));
    }
    return v;
  }
  function think(r, want) {
    const ia = ci(r.i + Math.round((6 + r.v * 0.9) / LINE_STEP)), lo = Math.max(P.lo[ia], P.lo[ci(r.i + 3)]), hi = Math.min(P.hi[ia], P.hi[ci(r.i + 3)]), mid = Math.min(P.mid[ia], P.mid[ci(r.i + 3)]) - HW;
    const pref = clamp(r.pref * (Math.abs(P.curv[ia]) > 0.02 ? 0.3 : 1), lo, hi);
    let best = r.lane, bc = Infinity;
    const N = Math.max(1, Math.ceil((hi - lo) / 0.9));
    for (let k = -1; k <= N; k++) {
      const c = k < 0 ? clamp(r.lane, lo, hi) : lo + ((hi - lo) * k) / N;
      let cost = Math.abs(c - pref) * 0.35 + Math.abs(c - r.lane) * 0.3 + Math.abs(c - r.lat) * 0.15;
      cost += Math.max(0, want - clearSpeed(r, c, want)) * 0.9;
      if (c > mid) { // over the middle: only with a clear road
        cost += 1.2 + (c - mid) * 0.35;
        for (const q of near) if (q.vs < -1 && q.s > -4 && q.s < 30 + r.v * 2.6 && q.lat > mid - 1.5) { cost += 60; break; }
      }
      // somebody is alongside, on the way there or in it
      for (const q of near) if (Math.abs(q.s) < q.hs + HL + 1.2) {
        const l0 = Math.min(r.lat, c), l1 = Math.max(r.lat, c), reach = q.hw + HW + 0.25;
        if (q.lat > l0 - reach && q.lat < l1 + reach && Math.abs(q.lat - c) < Math.abs(q.lat - r.lat) + 0.01) cost += 40;
        else if (Math.abs(q.lat - c) < reach) cost += 25;
      }
      if (cost < bc - 0.05) { bc = cost; best = c; }
    }
    r.lane = best;
  }

  function drive(r, dt, others, playerS, racing) {
    locate(r.x, r.z, r.i - 6, r.i + 10, tmp); r.i = tmp.i; r.s = tmp.s; r.lat = tmp.lat;
    if (!racing || clock < r.react) { r.v = 0; r.brake = racing ? 0 : 1; return; }
    look(r, others);
    // a light rubber band: a few per cent of pace either way
    const gap = playerS === null ? 0 : playerS - r.s, band = 1 + clamp(gap / 1800, -0.09, 0.08);
    r.oopsT -= dt; r.oops = Math.max(0, r.oops - dt);
    if (r.oopsT <= 0) { r.oopsT = (16 + 40 * rand()) * (0.6 + r.def.skill); r.oops = 0.7 + rand() * 0.9; r.oopsKind = rand() < 0.5 ? 1 : 2; r.jams += 0; }
    let want = r.pro[r.i] * band;
    if (r.oops > 0) want *= r.oopsKind === 1 ? 1.1 : 0.78; // too hot into it (it runs wide), or a missed gear
    if (r.done) want = r.s > P.L - 14 ? 0 : Math.min(want, Math.sqrt(2 * 5 * Math.max(0, P.L - 10 - r.s)));
    r.thinkT -= dt;
    if (r.thinkT <= 0) { r.thinkT = 0.12 + 0.12 * rand(); think(r, Math.max(want, 6)); }
    const lo = P.lo[ci(r.i + 2)], hi = P.hi[ci(r.i + 2)];
    // --- jammed: back off, then go round the other way
    if (r.backT > 0) {
      r.backT -= dt;
      const behind = near.some((q) => q.s < 0 && -q.s - q.hs - HL < 1.2 && Math.abs(q.lat - r.lat) < q.hw + HW);
      r.v += clamp((behind ? 0 : -4.5) - r.v, -9 * dt, 9 * dt);
      const e = wrap(P.H[r.i] - r.h); // (backing round to point down the road again)
      r.steer += clamp(clamp(-e * 1.5 + (r.lat - r.lane) * 0.06, -0.5, 0.5) - r.steer, -2.5 * dt, 2.5 * dt);
      r.brake = 0;
    } else {
      // --- steering: at a point ahead on its way across to its lane
      const ld = 5.5 + r.v * 0.5, rate = 1.6 + r.v * 0.07;
      r.aim += clamp(clamp(r.lane, lo, hi) - r.aim, -rate * dt * 1.6, rate * dt * 1.6);
      r.aim = clamp(r.aim, r.lat - 2.2, r.lat + 2.2);
      const g = frame(r.s + ld, clamp(r.aim, P.lo[ci(r.i + Math.round(ld / 2))], P.hi[ci(r.i + Math.round(ld / 2))]), tmp);
      const a = wrap(Math.atan2(g.x - r.x, g.z - r.z) - r.h), D = Math.hypot(g.x - r.x, g.z - r.z);
      const lim = Math.min(0.62, Math.atan((r.grip * 1.15 * BASE) / Math.max(9, r.v * r.v)));
      const st = clamp(Math.atan((2 * BASE * Math.sin(a)) / Math.max(3, D)), -lim, lim);
      r.steer += clamp(st - r.steer, -2.6 * dt, 2.6 * dt);
      want = Math.min(want, clearSpeed(r, r.lane, want, r.lat));
      if (Math.abs(a) > 0.5) want = Math.min(want, 9);
      const dv = want - r.v;
      const go = 7.4 * (0.9 + 0.1 * r.def.skill) * (1 - (Math.max(0, r.v) / (r.top * 1.12)) ** 1.7) * band;
      const acc = dv > 0 ? Math.min(go, dv / dt) : Math.max(-r.brk * 1.25, dv / dt);
      r.v = Math.max(0, r.v + acc * dt); r.acc += (acc - r.acc) * Math.min(1, dt * 8);
      r.brake = acc < -1.5 || (want < 0.5 && r.v < 1) ? 1 : 0;
      r.stuckT = r.v < 1.2 && !r.done ? r.stuckT + dt : Math.max(0, r.stuckT - dt * 2);
      if (r.stuckT > 1.5) {
        // (only waiting for a car that is moving off: no need to back up)
        const front = near.find((q) => q.s > 0 && q.s - q.hs - HL < 3.5 && Math.abs(q.lat - r.lat) < q.hw + HW + 0.3);
        if (!front || Math.abs(front.vs) < 1.5) { r.backT = 0.9 + rand() * 0.6; r.jams++; }
        r.stuckT = 0;
      }
    }
    r.stuckAll = Math.abs(r.v) < 1.5 && !r.done ? r.stuckAll + dt : Math.max(0, r.stuckAll - dt * 3);
  }

  function move(r, dt) {
    const ox = r.x, oz = r.z, oh = r.h;
    const yaw = clamp((r.v * Math.tan(r.steer)) / BASE, -r.grip / Math.max(3, Math.abs(r.v)), r.grip / Math.max(3, Math.abs(r.v)));
    r.yawRate = yaw;
    r.h = wrap(r.h + (yaw + r.w) * dt);
    r.w *= Math.exp(-5 * dt); r.vl *= Math.exp(-4.5 * dt);
    const fx = Math.sin(r.h), fz = Math.cos(r.h);
    r.x += (fx * r.v - fz * r.vl) * dt; r.z += (fz * r.v + fx * r.vl) * dt;
    settle(r, ox, oz, oh);
  }
  // kept out of kerb islands and walls: back towards the line first, else where it was
  function settle(r, ox, oz, oh) {
    if (!inSolid(r)) return;
    const q = locate(r.x, r.z, r.i - 8, r.i + 10, tmp), h = q.h, side = q.lat > 0 ? -1 : 1, x = r.x, z = r.z;
    for (let d = 0.1; d <= 1.6; d += 0.15) {
      const nx = x - Math.cos(h) * side * d, nz = z + Math.sin(h) * side * d;
      if (!inSolid(r, nx, nz)) { r.x = nx; r.z = nz; r.vl = 0; r.v *= 1 - Math.min(0.12, d * 0.08); r.wall = (r.wall || 0) + 1; return; }
    }
    // (turned into it: the heading it had, or the road's)
    if (!inSolid(r, x, z, oh)) { r.h = oh; r.w = 0; r.v *= 0.9; return; }
    r.x = ox; r.z = oz; r.h = oh; r.v *= -0.15; r.vl = r.w = 0;
    if (inSolid(r) && !inSolid(r, ox, oz, h)) r.h = h;
  }

  const read = (r) => { const b = r.body; b.x = r.x; b.z = r.z; b.sin = Math.sin(r.h); b.cos = Math.cos(r.h); b.vx = b.sin * r.v - b.cos * r.vl; b.vz = b.cos * r.v + b.sin * r.vl; b.angularVel = r.w; return b; };
  const write = (r) => { const b = r.body; r.v = b.vx * b.sin + b.vz * b.cos; r.vl = -b.vx * b.cos + b.vz * b.sin; r.w = clamp(b.angularVel, -2.5, 2.5); };
  let onHit = null;
  function collide(others) {
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        for (let j = i + 1; j < list.length; j++) {
          const o = list[j];
          if (Math.abs(r.x - o.x) > 5.5 || Math.abs(r.z - o.z) > 5.5 || !vehicleContact(read(r), read(o), contact)) continue;
          any = true;
          const sp = resolveVehicleContact(r.body, o.body, contact), d = contact.depth / 2 + 0.01;
          write(r); write(o); if (sp > 1) { r.hits++; o.hits++; }
          shove(r, contact.nx * d, contact.nz * d); shove(o, -contact.nx * d, -contact.nz * d);
        }
        for (const o of others) {
          const reach = o.hl + HL + 0.6;
          if (Math.abs(r.x - o.x) > reach || Math.abs(r.z - o.z) > reach) continue;
          ob.x = o.x; ob.z = o.z; ob.sin = Math.sin(o.h); ob.cos = Math.cos(o.h); ob.halfW = o.hw; ob.halfL = o.hl; ob.mass = o.mass;
          ob.vx = o.vx ?? ob.sin * o.v; ob.vz = o.vz ?? ob.cos * o.v; ob.angularVel = o.w || 0;
          if (!vehicleContact(read(r), ob, contact)) continue;
          any = true;
          const sp = resolveVehicleContact(r.body, ob, contact);
          write(r);
          const mine = o.push ? 0.5 : 1, d = contact.depth + 0.02;
          const bx = r.x, bz = r.z;
          shove(r, contact.nx * d * mine, contact.nz * d * mine);
          const left = d - ((r.x - bx) * contact.nx + (r.z - bz) * contact.nz);
          if (o.push && left > 0) { o.push(-contact.nx * left, -contact.nz * left); o.x -= contact.nx * left; o.z -= contact.nz * left; }
          if (sp > 0) { if (sp > 1) r.hits++; o.vx = ob.vx; o.vz = ob.vz; o.hit?.(ob, sp, contact); if (onHit) onHit(r, o, sp, contact); }
        }
      }
      if (!any) break;
    }
  }
  function shove(r, dx, dz) { const x = r.x, z = r.z; r.x += dx; r.z += dz; if (inSolid(r) && !inSolid(r, x, z)) { r.x = x; r.z = z; } }

  function step(dt, others, playerS = null, racing = true, far = null) {
    if (racing) clock += dt;
    for (const r of list) drive(r, dt, others, playerS, racing);
    if (racing) for (const r of list) move(r, dt);
    collide(others);
    for (const r of list) {
      if (!r.done && r.s >= P.cps[P.cps.length - 1].s) { r.done = true; r.finishT = clock; r.place = ++order; }
      // hopelessly wedged and nobody there to see: put right a little further on
      if (r.stuckAll > 12 && far && far(r)) {
        for (let d = 8; d < 80; d += 6) { const g = frame(r.s + d, 0); if (others.some((o) => Math.hypot(o.x - g.x, o.z - g.z) < 9) || list.some((o) => o !== r && Math.hypot(o.x - g.x, o.z - g.z) < 9)) continue; r.x = g.x; r.z = g.z; r.h = g.h; r.i = g.i; r.v = 5; r.vl = r.w = 0; r.lane = r.aim = 0; r.stuckAll = 0; r.moved = (r.moved || 0) + 1; break; }
      }
    }
  }
  return { list, step, frame, locate, inSolid, setHit(fn) { onHit = fn; }, get clock() { return clock; }, countFinisher() { return ++order; } };
}
