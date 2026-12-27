// js/story/clear-set.js: room to film in. When a scene of js/story/shots.js starts, the player may have just parked right where
// it plays: any vehicle standing over the marks, or over or between the camera and the people, is moved off to a free spot at
// the kerb (traffic on the move is left out of the picture until the scene ends). `safeCamera` is the net under that: a camera
// that would be inside something, or can't see who is speaking, is put somewhere it can.
import * as THREE from 'three/webgpu';
import { ROADS, blockAt } from '../city-config.js';

const inBox = (b, x, z, m) => {
  const f = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = x - b.x, dz = z - b.z;
  return Math.abs(dx * f + dz * c) < b.halfL + m && Math.abs(dx * c - dz * f) < b.halfW + m;
};
const trafficBox = (v) => ({ v, x: v.x, y: v.gy ?? v.y ?? 0, z: v.z, yaw: v.yaw + (v.yawOffset || 0), halfL: v.halfL ?? v.half, halfW: v.halfWidth });
const traffic = () => { const t = window.__city?.trafficSystem; return t ? [...t.cars, ...(t.buses || [])] : []; };

/** Every vehicle within r of (x, z) that can be seen, as boxes { x, y, z, yaw, halfL, halfW } */
export function vehiclesNear(x, z, r = 40) {
  const c = window.__city, out = [];
  for (const v of traffic()) if (!v.sceneHidden && !v.driven && Math.abs(v.x - x) < r && Math.abs(v.z - z) < r) out.push(trafficBox(v));
  for (const b of [...(c.gameplay?.sportsBoxes?.() || []), ...(c.missions?.carBoxes?.() || []), ...(c.wanted?.boxes?.() || []).filter((w) => w.key)]) if (Math.abs(b.x - x) < r && Math.abs(b.z - z) < r) out.push(b);
  return out;
}

/** Is any of the set (segments { a, b: Vector3, r }) under or through box b? */
function onSet(b, set, m = 0) {
  for (const s of set) {
    if (Math.abs((b.y ?? s.a.y) - s.a.y) > 4) continue; // (a deck above, a road below)
    const n = Math.ceil(Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) / 0.3) || 1;
    for (let i = 0; i <= n; i++) if (inBox(b, s.a.x + ((s.b.x - s.a.x) * i) / n, s.a.z + ((s.b.z - s.a.z) * i) / n, s.r + m)) return true;
  }
  return false;
}

/** A free spot on the road by the kerb, 8 m or more from (b.x, b.z) and off the set: { x, z, heading } or null */
export function kerbPlace(b, set, others) {
  const c = window.__city, A = c.missions.staging.around(b.x, b.z, 45);
  let best = null, bd = Infinity;
  for (const road of ROADS) {
    if (road.highway) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const p = road.pts[i - 1], q = road.pts[i], L = Math.hypot(q.x - p.x, q.z - p.z);
      if (L < 0.1) continue;
      const ux = (q.x - p.x) / L, uz = (q.z - p.z) / L, t0 = (b.x - p.x) * ux + (b.z - p.z) * uz;
      if (Math.abs((b.x - p.x) * uz - (b.z - p.z) * ux) > 50 || t0 < -40 || t0 > L + 40) continue;
      for (let t = Math.max(0, t0 - 36); t <= Math.min(L, t0 + 36); t += 1) for (const side of [1, -1]) {
        for (let off = road.w / 2 - 1.2; off > 0.8; off -= 0.7) {
          const x = p.x + ux * t - uz * off * side, z = p.z + uz * t + ux * off * side, d = Math.hypot(x - b.x, z - b.z);
          const score = Math.abs(d - 10) + (d < 8 ? 100 : 0) + (road.w / 2 - 1.2 - off); // (8 to 12 m off, hard by the kerb)
          if (score >= bd) continue;
          const heading = Math.atan2(ux * side, uz * side); // (the way the traffic on that side goes)
          const box = { x, y: b.y, z, yaw: heading, halfL: b.halfL, halfW: b.halfW };
          if (onSet(box, set, 0.5)) continue;
          const pts = [];
          for (const a of [-b.halfL, -b.halfL / 2, 0, b.halfL / 2, b.halfL]) for (const s of [-b.halfW, 0, b.halfW]) pts.push([x + ux * a - uz * s, z + uz * a + ux * s]);
          if (pts.some(([px, pz]) => blockAt(px, pz) || A.wall(px, pz, 0.15) || others.some((o) => inBox(o, px, pz, 0.35)))) continue;
          best = { x, z, heading };
          bd = score;
        }
      }
    }
  }
  return best;
}

/** Move what stands on the set; returns how many were moved. `release()` brings the hidden traffic back */
export function clearSet(set, centre) {
  const c = window.__city, hidden = [];
  let moved = 0;
  for (const v of traffic()) {
    if (v.driven || v.parked || !onSet(trafficBox(v), set, 6) && Math.hypot(v.x - centre.x, v.z - centre.z) > 16) continue;
    v.sceneHidden = true;
    hidden.push(v);
  }
  const all = vehiclesNear(centre.x, centre.z, 60);
  for (const b of all) {
    if (!onSet(b, set)) continue;
    const to = kerbPlace(b, set, all.filter((o) => o !== b));
    if (!to) continue;
    if (b.v) {
      const v = b.v;
      v.x = v.prevX = to.x; v.z = v.prevZ = to.z; v.yaw = to.heading - (v.yawOffset || 0);
      v.y = c.controllerManager.getGroundHeight(to.x, to.z, 'car'); v.vx = v.vz = v.yawVel = 0;
    } else if (!c.gameplay?.moveParked?.(b, to.x, to.z, to.heading)) continue;
    b.x = to.x; b.z = to.z; b.yaw = to.heading;
    moved++;
  }
  return { moved, release() { for (const v of hidden) v.sceneHidden = false; hidden.length = 0; } };
}

const _p = new THREE.Vector3();
/** Can a camera at `from` see `head`? (not inside a car or wall, none in the way). walls: false indoors */
export function sees(from, head, walls = true) {
  const mx = (from.x + head.x) / 2, mz = (from.z + head.z) / 2, r = from.distanceTo(head) / 2 + 8;
  const cars = vehiclesNear(mx, mz, r), A = walls ? window.__city.missions.staging.around(mx, mz, r) : null;
  const n = Math.ceil(from.distanceTo(head) / 0.2) || 1;
  for (let i = 0; i < n; i++) { // (not the last step: that is the head itself)
    _p.lerpVectors(from, head, i / n);
    if (cars.some((b) => _p.y < (b.y ?? 0) + (i ? 1.75 : 2.2) && _p.y > (b.y ?? 0) - 0.5 && inBox(b, _p.x, _p.z, i ? 0.05 : 0.3))) return false;
    if (A && i / n < 0.85 && A.wall(_p.x, _p.z, i ? 0 : 0.12)) return false;
  }
  return true;
}

/** null if the camera going from a to b sees `head` all the way; else a place near a from which it does */
export function safeCamera(a, b, head, walls) {
  if (sees(a, head, walls) && sees(b, head, walls)) return null;
  const at = new THREE.Vector3(), dx = a.x - head.x, dz = a.z - head.z;
  for (const up of [0, 0.5, 1]) for (const k of [1, 0.75, 0.55, 0.4]) for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.4, -2.4]) {
    const s = Math.sin(turn), c = Math.cos(turn);
    at.set(head.x + (dx * c + dz * s) * k, a.y + up, head.z + (dz * c - dx * s) * k);
    if (sees(at, head, walls)) return at;
  }
  return new THREE.Vector3(head.x + dx * 0.3, head.y + 1.6, head.z + dz * 0.3);
}
