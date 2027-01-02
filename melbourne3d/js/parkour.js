// On-foot jump, vault and climb for the player (controllers.js updatePerson). All figures are in PARKOUR so they can be tuned.
// Jump: ballistic, a little air control. Vault: run or jump into something 0.5-1.3 m high and under ~1.2 m deep, hands
// planted, over. Climb: jump at a wall with a top 1.3-2.4 m up for a pull-up onto it (then walk about on top).
export const PARKOUR = {
  gravity: 14.5, jumpHeight: 0.9, jumpBuffer: 0.12,
  airAccel: 3.0, airTurn: 2.2, // m/s/s of speed change and rad/s of turning in the air
  autoVault: false, autoVaultDrop: 0.8, // as GTA V: a vault or climb needs the jump button; running into something just stops you (autoVault: true vaults level obstacles on a run)
  stumbleDrop: 4, stumbleTime: 0.9, hurtDrop: 8, damagePerMetre: 6, maxFallDamage: 60,
  vaultMin: 0.5, vaultMax: 1.4, vaultDepth: 1.2, vaultTime: 0.6, vaultMinSpeed: 3.2,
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
  if (!p.airborne && !p.perched) { p.onBody = false; p.floorY = groundY; p.ghost = !!p.move; return groundY; }
  const list = cm.nearColliders(p.position.x, p.position.z, 1);
  const feet = p.position.y;
  let best = groundY, onBody = false;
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
      if (t <= feet + 0.4 && t > best) { best = t; onBody = true; }
    }
  }
  p.perched = best > groundY + 0.05 && p.position.y <= best + 0.05;
  p.floorY = best;
  p.onBody = onBody && p.perched;
  p.ghost = !!(p.move || p.onBody);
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

const BODY = { car: false, radius: 0.42, extX: 0.42, extZ: 0.42, bottom: 0, top: 1.9 };
const clearAt = (cm, list, x, z, y) => {
  for (let i = 0; i < list.length; i++) if (contactFn(list[i], x, y, z, BODY, CONTACT)) return false;
  return true;
};
// A movable body (car) under the point? (bodies from cm._obstacleBodies, footprint grown by `grow`)
const bodyAt = (bodies, x, z, grow) => {
  if (!bodies) return false;
  for (const b of bodies) {
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw)) < b.halfW + grow && Math.abs(dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw)) < b.halfL + grow) return true;
  }
  return false;
};
// Something solid a short way ahead? (the cheap test run each frame while sprinting at a car)
export function bodyAhead(cm, p, dx, dz, reach = 0.95) {
  const bodies = refreshBodies(cm, p);
  return bodyAt(bodies, p.position.x + dx * reach, p.position.z + dz * reach, 0.0);
}

const PLAN = {};
// Probe ahead (dx, dz unit) for a vault or a climb. Returns the plan (shared object) or null. `allowClimb`: a jump was pressed
// while holding into it. Cost: ~20 samples of the nearby colliders, run only when a jump is pressed or running into something.
export function probe(cm, p, dx, dz, allowClimb) {
  refreshBodies(cm, p);
  const x0 = p.position.x, z0 = p.position.z, feet = p.position.y;
  const list = cm.nearColliders(x0 + dx * 1.5, z0 + dz * 1.5, 3.2);
  const N = Math.floor((PARKOUR.probeReach - PARKOUR.probeFirst) / PARKOUR.probeStep);
  const tops = [];
  for (let i = 0; i <= N; i++) {
    const d = PARKOUR.probeFirst + i * PARKOUR.probeStep;
    tops.push(topAt(cm, list, x0 + dx * d, z0 + dz * d, feet));
  }
  const dist = (i) => PARKOUR.probeFirst + i * PARKOUR.probeStep;
  let f = -1;
  for (let i = 0; i <= N; i++) if (tops[i] !== null) { f = i; break; }
  if (f < 0 || dist(f) > 0.95) return null;
  let runTop = tops[f], e = f;
  while (e <= N && tops[e] !== null) { runTop = Math.max(runTop, tops[e]); e++; }
  const H = runTop - feet;
  if (H < PARKOUR.vaultMin || H > PARKOUR.climbMax) return null;
  const depth = (e - f) * PARKOUR.probeStep;
  // a car (only a movable body in the way, roof under ~1.6 m): at a run it is slid or hopped over, bonnet to boot or side to side
  let bodyOnly = !!cm._obstacleBodies?.length;
  for (let i = f; bodyOnly && i < e; i++) bodyOnly = bodyAt(cm._obstacleBodies, x0 + dx * dist(i), z0 + dz * dist(i), 0.1);
  const carVault = bodyOnly && H <= 1.6 && (Math.abs(p.speed) >= PARKOUR.vaultMinSpeed || !allowClimb);
  // the landing on the far side: the first two clear samples after the run (clear at the player's height or the top's)
  const landing = () => {
    for (let i = e; i < N; i++) {
      const x = x0 + dx * dist(i), z = z0 + dz * dist(i);
      if (tops[i] !== null) continue;
      const g = cm.getGroundHeight(x, z, 'person', feet);
      const y = Math.max(g, feet);
      if (clearAt(cm, list, x, z, y) && !bodyAt(cm._obstacleBodies, x, z, 0.42)) return { x, z, g };
    }
    return null;
  };
  PLAN.dx = dx; PLAN.dz = dz; PLAN.x0 = x0; PLAN.y0 = feet; PLAN.z0 = z0; PLAN.top = runTop; PLAN.front = dist(f); PLAN.over = false;
  if (H <= PARKOUR.vaultMax || carVault) {
    if (depth > (carVault ? 2.6 : PARKOUR.vaultDepth)) return null;
    const L = landing();
    if (!L) return null;
    // any drop beyond (a bridge railing over the river, a freeway edge): only on a jump press, never by just running into it.
    // Running into something auto-vaults it only when the far side is about level (a bench, a bin, a low fence on a footpath)
    if (!allowClimb && L.g < feet - PARKOUR.autoVaultDrop) return null;
    PLAN.kind = 'vault'; PLAN.dur = PARKOUR.vaultTime;
    PLAN.x1 = L.x; PLAN.z1 = L.z; PLAN.y1 = Math.max(L.g, (carVault ? feet : runTop) - 0.25);
    return PLAN;
  }
  if (!allowClimb) return null;
  // climb: stand on top if the top is a surface (the same top for standDepth along, with room for a body), else over a thin wall
  const s = f + Math.ceil(PARKOUR.standDepth / PARKOUR.probeStep);
  let flat = s <= N;
  for (let i = f; flat && i <= s; i++) flat = tops[i] !== null && Math.abs(tops[i] - runTop) < 0.2;
  if (flat) {
    const x = x0 + dx * dist(s), z = z0 + dz * dist(s);
    if (clearAt(cm, list, x, z, runTop + 0.02)) {
      PLAN.kind = 'climb'; PLAN.dur = PARKOUR.climbTime; PLAN.x1 = x; PLAN.z1 = z; PLAN.y1 = runTop;
      return PLAN;
    }
  }
  if (depth <= 0.9) {
    const L = landing();
    if (L) { PLAN.kind = 'climb'; PLAN.over = true; PLAN.dur = PARKOUR.climbTime + 0.3; PLAN.x1 = L.x; PLAN.z1 = L.z; PLAN.y1 = Math.max(L.g, runTop - 0.25); return PLAN; }
  }
  return null;
}

const sstep = (t) => t * t * (3 - 2 * t);
export function startMove(p, plan) {
  p.move = { kind: plan.kind, over: plan.over, t: 0, dur: plan.dur, x0: plan.x0, y0: plan.y0, z0: plan.z0, x1: plan.x1, y1: plan.y1, z1: plan.z1, top: plan.top, front: plan.front,
    dx: plan.dx, dz: plan.dz, speed: plan.kind === 'vault' ? Math.max(Math.abs(p.speed), 4) : 0 };
  p.heading = Math.atan2(plan.dx, plan.dz);
  p.verticalVel = 0;
  p.ghost = true;
}
// Advance a vault / climb; returns true while it runs. The path is scripted (no collision: the obstacle is what we go over)
export function stepMove(cm, p, dt) {
  const m = p.move;
  m.t = Math.min(1, m.t + dt / m.dur);
  const k = m.t;
  let hk, y;
  if (m.kind === 'vault') {
    hk = k;
    const apex = m.top + 0.12;
    y = k < 0.45 ? m.y0 + (apex - m.y0) * Math.sin(k / 0.45 * Math.PI / 2) : apex + (m.y1 - apex) * sstep((k - 0.45) / 0.55);
  } else {
    const xe = m.over ? 0.35 : 0.0;
    hk = m.over ? (k < 0.55 ? 0.12 * sstep(k / 0.55) : 0.12 + 0.88 * sstep((k - 0.55) / 0.45)) : (k < 0.65 ? 0 : sstep((k - 0.65) / 0.35));
    const hop = Math.min(0.35, (m.top - 1.7) > m.y0 ? 0.35 : 0.2);
    const up = k < 0.12 ? hop * sstep(k / 0.12) : hop + (m.top + 0.02 - m.y0 - hop) * sstep(Math.min(1, (k - 0.12) / (m.over ? 0.5 : 0.58)));
    y = m.y0 + up;
    if (m.over && k > 0.6) y = Math.min(y, m.top + 0.02) + (m.y1 - m.top - 0.02) * sstep((k - 0.6) / 0.4);
    else if (!m.over) y = Math.min(y, m.top + 0.02) ;
    void xe;
  }
  p.position.x = m.x0 + (m.x1 - m.x0) * hk;
  p.position.z = m.z0 + (m.z1 - m.z0) * hk;
  p.position.y = y;
  p.speed = m.kind === 'vault' ? m.speed : 0;
  if (k >= 1) {
    const g = cm.getGroundHeight(p.position.x, p.position.z, 'person', m.y1 + 0.1);
    p.move = null;
    p.verticalVel = m.y1 > g + 0.05 && !(m.kind === 'climb' && !m.over) ? -1.5 : 0;
    if (m.kind === 'climb' && !m.over) { p.position.y = m.top; p.perched = true; p.floorY = m.top; }
    p.ghost = false;
    return false;
  }
  return true;
}
