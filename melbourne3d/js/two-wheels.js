// Bikies (js/bikies.js) and delivery scooters (js/delivery-scooters.js) as solid things: what they brake for, and what
// happens when the player runs into one. No allocations: both are asked every frame.

/** How fast a bike at (x, z) heading (fx, fz) may go for what is in front of it (Infinity: clear road) */
export function roomAhead(x, z, fx, fz, cars, peds, player = null) {
  let v = Infinity;
  for (const c of cars) {
    if (c.driven || !(c.edge || c.parked)) continue;
    const ax = c.x - x, az = c.z - z;
    if (ax > 14 || ax < -14 || az > 14 || az < -14) continue;
    const a = ax * fx + az * fz;
    if (a > 0.5 && a < 14 && Math.abs(ax * fz - az * fx) < 1.7) v = Math.min(v, a < 4.5 ? 0 : Math.max(0, (c.speed || 0) * 0.9 + (a - 5) * 0.5));
  }
  for (const q of peds) {
    if (!q.placed || q.dead) continue;
    const ax = q.x - x, az = q.z - z;
    if (ax > 9 || ax < -9 || az > 9 || az < -9) continue;
    const a = ax * fx + az * fz;
    if (a > 0.3 && a < 9 && Math.abs(ax * fz - az * fx) < 0.9) v = Math.min(v, a < 2.5 ? 0 : (a - 2) * 0.8);
  }
  if (player) {
    const ax = player.x - x, az = player.z - z, a = ax * fx + az * fz;
    if (a > 0.5 && a < 12 && Math.abs(ax * fz - az * fx) < 1.6) v = Math.min(v, a < 4 ? 0 : 3);
  }
  return v;
}

/** The player against a bike at (x, z): they are kept apart. Returns how fast a car ran into it (m/s; 0: it didn't) */
export function meetPlayer(cm, x, z) {
  const mode = cm.activeMode;
  if (mode !== 'person' && mode !== 'car' && mode !== 'cyclist') return 0;
  const e = cm.getActiveEntity(), P = e.position, dx = P.x - x, dz = P.z - z;
  if (dx > 4 || dx < -4 || dz > 4 || dz < -4) return 0;
  if (mode === 'car') {
    const fx = Math.sin(e.heading), fz = Math.cos(e.heading), a = -dx * fx - dz * fz, s = -dx * fz + dz * fx, pa = 2.9 - Math.abs(a), ps = 1.25 - Math.abs(s);
    if (pa <= 0 || ps <= 0) return 0;
    const speed = Math.abs(e.speed || 0);
    if (speed > 4) return speed; // (the bike goes over)
    if (ps < pa) { const k = Math.sign(s || 1) * ps; P.x += fz * k; P.z -= fx * k; } else { const k = Math.sign(a || 1) * pa; P.x -= fx * k; P.z -= fz * k; if ((e.speed || 0) * a > 0) e.speed = 0; }
    return 0;
  }
  const r = mode === 'cyclist' ? 1.15 : 0.8, d = Math.hypot(dx, dz);
  if (d >= r) return 0;
  const k = d > 1e-3 ? (r - d) / d : 0;
  P.x += dx * k; P.z += dz * k;
  cm.resolveHorizontalCollision(P, 0.42);
  if (mode === 'cyclist') e.speed *= 0.6;
  return 0;
}
