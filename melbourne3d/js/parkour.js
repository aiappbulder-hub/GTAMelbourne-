// On-foot jump, vault and climb for the player (controllers.js updatePerson). All figures are in PARKOUR so they can be tuned.
// Jump: ballistic, a little air control. Vault: run or jump into something 0.5-1.3 m high and under ~1.2 m deep, hands
// planted, over. Climb: jump at a wall with a top 1.3-2.4 m up for a pull-up onto it (then walk about on top).
export const PARKOUR = {
  gravity: 14.5, jumpHeight: 0.9, jumpBuffer: 0.12,
  airAccel: 3.0, airTurn: 2.2, // m/s/s of speed change and rad/s of turning in the air
  stumbleDrop: 4, stumbleTime: 0.9, hurtDrop: 8, damagePerMetre: 6, maxFallDamage: 60,
  vaultMin: 0.5, vaultMax: 1.3, vaultDepth: 1.2, vaultTime: 0.6, vaultMinSpeed: 3.2,
  climbMax: 2.4, climbTime: 1.1, climbMinTop: 0.4, standDepth: 0.6,
  probeStep: 0.15, probeFirst: 0.45, probeReach: 3.2
};

const POINT = { car: false, radius: 0.12, extX: 0.12, extZ: 0.12, bottom: -1e6, top: 1e6 };
const CONTACT = { nx: 0, nz: 0, depth: 0 };
let contactFn = null;
export function setContactFn(fn) { contactFn = fn; } // buildingContact (controllers.js), set once to avoid a circular import

// The top of the highest solid thing at (x, z) that rises above `feet` by more than a step (static colliders, then the
// movable bodies from cm.obstacleProvider), or null. `list` is the collider list to look in.
export function topAt(cm, list, x, z, feet, minRise = 0.35) {
  let top = null;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if ((c.minY ?? -1e9) > feet + 1.2) continue; // (overhead: a canopy, a bridge deck over the path)
    const mx = c.maxY ?? 1e9;
    if (mx <= feet + minRise) continue;
    if (x < c.minX - 0.12 || x > c.maxX + 0.12 || z < c.minZ - 0.12 || z > c.maxZ + 0.12) continue;
    if (!contactFn(c, x, 0, z, POINT, CONTACT)) continue;
    if (top === null || mx > top) top = mx;
  }
  const bodies = cm._obstacleBodies;
  if (bodies) {
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const dx = x - b.x, dz = z - b.z, s = Math.sin(b.yaw), c2 = Math.cos(b.yaw);
      const lx = dx * c2 - dz * s, lz = dx * s + dz * c2; // (local: x across, z along the car)
      if (Math.abs(lx) > b.halfW + 0.08 || Math.abs(lz) > b.halfL + 0.08) continue;
      const t = b.base + b.h;
      if (t <= feet + minRise) continue;
      if (top === null || t > top) top = t;
    }
  }
  return top;
}

// The floor under the player: the ground, or the top of what they stand on (a roof, a planter, a car) when they are on
// or over one. Only looked up when airborne or perched, so walking about on the ground costs nothing extra.
export function floorUnder(cm, p, groundY) {
  if (!p.airborne && !p.perched) return groundY;
  const list = cm.nearColliders(p.position.x, p.position.z, 1);
  const feet = p.position.y;
  let best = groundY;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const mx = c.maxY;
    if (mx === undefined || mx > feet + 0.4 || mx <= best) continue;
    if ((c.minY ?? -1e9) > mx - 0.1) continue;
    const x = p.position.x, z = p.position.z;
    if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
    if (contactFn(c, x, 0, z, POINT, CONTACT)) best = mx;
  }
  cm._obstacleBodies && refreshBodies(cm, p);
  const bodies = cm._obstacleBodies;
  if (bodies) {
    for (const b of bodies) {
      const dx = p.position.x - b.x, dz = p.position.z - b.z, s = Math.sin(b.yaw), c2 = Math.cos(b.yaw);
      if (Math.abs(dx * c2 - dz * s) > b.halfW || Math.abs(dx * s + dz * c2) > b.halfL) continue;
      const t = b.base + b.h;
      if (t <= feet + 0.4 && t > best) best = t;
    }
  }
  p.perched = best > groundY + 0.05 && p.position.y <= best + 0.05;
  return best;
}

// Gather the movable bodies (traffic cars, the player's parked car) near (x, z) from cm.obstacleProvider into cm._obstacleBodies
export function refreshBodies(cm, p) {
  if (!cm.obstacleProvider) return null;
  const out = cm._obstacleBodies ||= [];
  out.length = 0;
  cm.obstacleProvider(p.position.x, p.position.z, 9, out);
  for (const b of out) b.base = cm.getGroundHeight(b.x, b.z, 'person', p.position.y);
  return out;
}
