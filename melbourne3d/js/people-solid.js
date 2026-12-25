// People are solid: on foot the player can't walk through the street crowd, a mission's cast, gunmen, the crowds of the city's
// events or the people who belong to a place. They are gently pushed apart: the player slides round, a passer-by gives a step
// the other way. Nobody can pen the player in: press on against someone and after half a second they let you squeeze past.
// A car can't be driven through a mission's cast either (it is stopped and slides off them); the people who belong to a place
// go down when a car runs into them, as the street crowd already does (js/pedestrian-system.js carContact).
// No meshes, no allocation per frame: a scan of the people within a few metres. Checked by tools/melbourne/test-people-solid.cjs.
import { placedGroups } from './placed-people.js';

export const PERSON_GAP = 0.56; // m between the player's middle and theirs (two bodies about 0.45 m wide, shoulders overlapping a little)
const NEAR = PERSON_GAP + 0.2, PRESS = 0.5, SQUEEZE = 0.2; // s pressed against somebody before they give way, and the gap then

export function createPeopleSolid({ cm, traffic, cast, events = null, knockdown = null }) {
  let press = 0, squeeze = false, atX = 0, atZ = 0, near = false, carX = NaN, carZ = NaN;
  const stats = { pushes: 0, carStops: 0, placedHit: 0 };
  let px = 0, py = 0, pz = 0, gap = PERSON_GAP, pushX = 0, pushZ = 0, fwdX = 0, fwdZ = 0;

  /** One person against the player: adds the push that parts them; true if they touch */
  function touch(x, y, z) {
    const r = gap;
    let dx = px - x, dz = pz - z;
    if (dx > NEAR || dx < -NEAR || dz > NEAR || dz < -NEAR || Math.abs(py - y) > 1.2) return false;
    let d = Math.sqrt(dx * dx + dz * dz);
    if (d < NEAR) near = true; // (a bit further than the push, or being pushed clear would end the squeeze every other frame)
    if (d >= r) return false;
    if (d < 0.02) { dx = fwdZ; dz = -fwdX; d = 1; } // (exactly on top of them: out to the side)
    else {
      dx /= d; dz /= d;
      // walked straight into: round them rather than stuck on them
      if (dx * fwdX + dz * fwdZ < -0.97) { const s = dx * fwdZ - dz * fwdX < 0 ? -0.3 : 0.3; dx += fwdZ * s; dz -= fwdX * s; const n = Math.hypot(dx, dz); dx /= n; dz /= n; }
    }
    pushX += dx * (r - d); pushZ += dz * (r - d);
    stats.pushes++;
    return true;
  }

  function onFoot(dt) {
    const p = cm.entities.person, P = p.position;
    if (cm.beast || p.ghost || p.move || cm.jumpBlocked()) { press = 0; squeeze = false; return; } // (a kangaroo, a vault, a cut scene or a sequence places the player itself)
    px = P.x; py = P.y; pz = P.z; pushX = pushZ = 0; fwdX = Math.sin(p.heading); fwdZ = Math.cos(p.heading);
    gap = squeeze ? SQUEEZE : PERSON_GAP;
    let hit = false;
    near = false;
    for (const q of traffic.peds) {
      if (!q.placed || q.dead) continue;
      const dx = q.x - px, dz = q.z - pz;
      if (dx > 1.4 || dx < -1.4 || dz > 1.4 || dz < -1.4) continue;
      if (touch(q.x, py, q.z)) {
        hit = true;
        // they step aside, across their footpath
        if (!q.wait && !q.held) { const side = -(px - q.x) * q.uz + (pz - q.z) * q.ux; q.sepWant = Math.max(-1, Math.min(1, q.sep + Math.sign(side || 1) * 0.5)); q.nudged = 0.6; }
      }
    }
    cast?.eachBody?.((x, y, z) => { if (touch(x, y, z)) hit = true; });
    events?.eachBody?.((x, z) => { if (touch(x, py, z)) hit = true; });
    for (const g of placedGroups) if (g.visible) for (const q of g.userData.people) if (!q.down && touch(q.x, q.y, q.z)) hit = true;
    const n = Math.hypot(pushX, pushZ);
    if (hit && n > 1e-4) {
      const k = Math.min(1, 0.6 / n);
      P.x += pushX * k; P.z += pushZ * k;
      cm.resolveHorizontalCollision(P, 0.42); // (never through a wall)
    }
    // held up: moving the keys but getting nowhere
    // (within a metre of where they first ran into somebody); then everyone gives way until they are clear of them all
    if (press === 0 || Math.hypot(P.x - atX, P.z - atZ) > 1) { atX = P.x; atZ = P.z; press = 0; }
    if (hit && Math.abs(p.speed) > 0.5) press += dt;
    else if (!near) press = Math.max(0, press - dt);
    if (press > PRESS) squeeze = true;
    if (!near) squeeze = false;
  }

  function inCar() {
    const c = cm.entities.car, P = c?.position;
    if (!P) return;
    const speed = Math.hypot(Math.sin(c.heading) * c.speed + (c.vx || 0), Math.cos(c.heading) * c.speed + (c.vz || 0));
    if (speed > 1.5 && !(Math.hypot(P.x - carX, P.z - carZ) > 8)) {
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading), HL = 2.25 + 0.25, HW = 0.92 + 0.25;
      for (const g of placedGroups) if (g.visible) for (const q of g.userData.people) {
        if (q.down) continue;
        const dx = q.x - P.x, dz = q.z - P.z;
        if (Math.abs(dx * fx + dz * fz) < HL && Math.abs(dx * fz - dz * fx) < HW && Math.abs(q.y - P.y) < 1.5 && speed > 3) { q.down = 1e-3; q.fallHeading = Math.atan2(fx * Math.sign(c.speed || 1), fz * Math.sign(c.speed || 1)); stats.placedHit++; }
      }
      if (!cm.noJump && !document.body.classList.contains('cinematic')) cast?.eachBody?.((x, y, z) => {
        const dx = x - P.x, dz = z - P.z, a = dx * fx + dz * fz, s = dx * fz - dz * fx;
        const pa = HL - Math.abs(a), ps = HW - Math.abs(s);
        if (pa <= 0 || ps <= 0 || Math.abs(y - P.y) > 1.5) return;
        // out along the shallower side; into someone head-on the car stops, along them it slides by
        if (ps < pa * 0.5) { const k = Math.sign(s || 1) * ps; P.x -= fz * k; P.z += fx * k; }
        else { const k = Math.sign(a || 1) * pa; P.x -= fx * k; P.z -= fz * k; if (c.speed * a > 0) { c.speed *= -0.08; c.vx = c.vz = 0; } }
        stats.carStops++;
      }, true);
    }
    carX = P.x; carZ = P.z;
  }

  // on the bicycle: the people of a place and the street's poles are solid too (the cars are js/traffic.js's)
  function onBike() {
    const b = cm.entities.cyclist, P = b.position;
    px = P.x; py = P.y; pz = P.z; pushX = pushZ = 0; fwdX = Math.sin(b.heading); fwdZ = Math.cos(b.heading); gap = 0.9;
    let hit = false;
    for (const g of placedGroups) if (g.visible) for (const q of g.userData.people) if (!q.down && touch(q.x, q.y, q.z)) hit = true;
    const pole = knockdown?.()?.standing(px + fwdX * 0.6, pz + fwdZ * 0.6, 0.35);
    if (pole) { const dx = px - pole.x, dz = pz - pole.z, d = Math.hypot(dx, dz) || 1; if (d < 1.05) { pushX += (dx / d) * (1.05 - d); pushZ += (dz / d) * (1.05 - d); hit = true; } }
    if (!hit) return;
    P.x += pushX; P.z += pushZ; b.speed *= 0.6;
    cm.resolveHorizontalCollision(P, 0.65, null, b);
  }

  function update(dt) {
    if (cm.activeMode === 'cyclist') onBike();
    else if (cm.activeMode === 'person') onFoot(dt);
    else if (cm.activeMode === 'car') inCar();
  }
  return { update, stats, get press() { return press; } };
}
