// Pedestrian brains: types with Melbourne haunts and how people react to the player (ported in spirit from Leonida's
// CivilianBrain/GangBrain, MIT, BridgeMind, as plain data + a staggered update; no behaviour tree is needed for this).
//
// Types (p.kind), picked when the pedestrian system places somebody (setPedSpawnListener):
//   local, jogger (the Tan, the river paths), tourist (Fed Square, Southbank: stop to take photos), elderly (slow),
//   worker (CBD by day, brisk), clubber (Chapel St and King St at night), dealer (laneways at night: fight back)
// Reactions: cower with hands up when a drawn gun is aimed at them; flee from gunfire, explosions and car crashes;
//   about 10% of witnesses stop and phone the police (wanted.witnessCall); gang types, and one in four others, fight back
//   with fists when punched (they stand their ground and hit the player when he is close; pedestrians follow footpath tracks,
//   so they do not chase).
// Cost: each frame looks at 1/SLICES of the crowd, nothing allocates, and events (shots, blasts, crashes) are polled.
import { fromLonLat, districtAt } from './melbourne-config.js';

const SLICES = 6;
const KINDS = {
  local:   { w: 0 },
  jogger:  { speed: [2.5, 3.5], call: 0.08 },
  tourist: { speed: [0.85, 1.1], call: 0.1 },
  elderly: { speed: [0.7, 0.95], call: 0.12 },
  worker:  { speed: [1.45, 1.75], call: 0.1 },
  clubber: { speed: [0.95, 1.3], call: 0.07 },
  dealer:  { speed: [0.8, 1.1], call: 0.0, fight: 1 }
};

const C = (name, lon, lat, r, weights, when = 'any') => {
  const p = fromLonLat(lon, lat);
  return { name, x: p.x, z: p.z, r, weights, when };
};
// Haunts: where (and when) a type is likely. when: 'day', 'night' or 'any'
export const HAUNTS = [
  C('The Tan', 144.9803, -37.8312, 800, { jogger: 14 }, 'any'),
  C('Birrarung Marr river path', 144.9730, -37.8185, 350, { jogger: 8, tourist: 3 }),
  C('Southbank promenade', 144.9640, -37.8232, 450, { jogger: 5, tourist: 8 }, 'day'),
  C('Federation Square', 144.9690, -37.8180, 260, { tourist: 14 }, 'day'),
  C('Chapel St', 144.9930, -37.8420, 800, { clubber: 14 }, 'night'),
  C('King St', 144.9550, -37.8185, 380, { clubber: 14, dealer: 2 }, 'night'),
  C('Hosier Lane', 144.9692, -37.8168, 140, { dealer: 12, clubber: 4 }, 'night'),
  C('Centre Place', 144.9657, -37.8167, 160, { dealer: 10, clubber: 4 }, 'night'),
  C('Howey Place', 144.9665, -37.8142, 150, { dealer: 8 }, 'night')
];

export function createPedBrains({ trafficSystem, controllerManager, gameplay = null, wanted = null, lightingSystem = null }) {
  const peds = trafficSystem.peds;
  const clock = () => trafficSystem.pedClock();
  const stats = { calls: 0, cowers: 0, flees: 0, fights: 0, spawned: {} };
  const pending = []; // phone calls to deliver: { t, x, z, heat }
  let own = 0, lastCall = -99, cursor = 0, seenShot = null, seenBlasts = 0, lastSpeed = 0, lastCrash = -99;
  const debug = { aim: false }; // tests: pretend the player is aiming a gun
  const night = () => (lightingSystem?.uNightFactor?.value ?? 0) > 0.5;

  function pickKind(x, z, isNight = night()) {
    const w = { local: 8, elderly: 1.3 };
    for (const h of HAUNTS) {
      if (h.when === 'day' && isNight) continue;
      if (h.when === 'night' && !isNight) continue;
      const d = Math.hypot(x - h.x, z - h.z);
      if (d > h.r) continue;
      const f = 1 - 0.5 * (d / h.r);
      for (const k in h.weights) w[k] = (w[k] || 0) + h.weights[k] * f;
    }
    if (!isNight && districtAt(x, z) === 'cbd') w.worker = (w.worker || 0) + 7;
    let sum = 0;
    for (const k in w) sum += w[k];
    let r = Math.random() * sum;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'local';
  }

  function assign(p, kind = pickKind(p.x, p.z)) {
    const k = KINDS[kind] || KINDS.local;
    if (p.baseSpeed === undefined) p.baseSpeed = p.speed;
    p.kind = kind;
    p.speed = k.speed ? k.speed[0] + Math.random() * (k.speed[1] - k.speed[0]) : p.baseSpeed;
    p.nextLook = clock() + 6 + Math.random() * 20; // tourists: when they next stop for a photo
    p.fightUntil = 0;
    stats.spawned[kind] = (stats.spawned[kind] || 0) + 1;
    if (kind === 'dealer' && Math.random() < 0.5) { p.activity = 'lean'; p.activityUntil = clock() + 40 + Math.random() * 60; }
  }
  trafficSystem.setPedSpawnListener((p) => assign(p));

  // ---- reactions -----------------------------------------------------------------------------------------------
  const nearbyWitnesses = (x, z, r, fn) => {
    const r2 = r * r;
    for (const p of peds) {
      if (!p.placed || p.dead) continue;
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz <= r2) fn(p);
    }
  };

  /** Trouble at (x, z): witnesses may phone the police (about 10%); `heat` is what each report adds */
  function witnessCalls(x, z, heat = 8, r = 35) {
    const t = clock();
    let caller = null;
    nearbyWitnesses(x, z, r, (p) => {
      if (caller || p.calling) return;
      const chance = (KINDS[p.kind]?.call ?? 0.1);
      if (Math.random() >= chance) return;
      caller = p;
    });
    if (!caller) return null;
    const p = caller;
    p.calling = true;
    p.fleeUntil = 0; p.talkUntil = 0; p.cowerUntil = 0;
    p.activity = 'phone'; p.activityUntil = t + 8;
    pending.push({ t: own + 2.5, x, z, heat, p });
    return p;
  }

  /** Gunfire at (x, z): everyone nearby runs (gangs and dealers hold their ground), and a witness may call */
  function gunshot(x, z, { flee = true } = {}) {
    if (flee) {
      trafficSystem.scarePeds(x, z, 40, 10);
      nearbyWitnesses(x, z, 40, (p) => { if (KINDS[p.kind]?.fight) { p.fleeUntil = 0; p.talkUntil = clock() + 3; p.talkX = x; p.talkZ = z; } });
      stats.flees++;
    }
    witnessCalls(x, z, 8);
  }
  function explosion(x, z) { trafficSystem.scarePeds(x, z, 60, 12); stats.flees++; witnessCalls(x, z, 10, 50); }
  function crash(x, z) { trafficSystem.scarePeds(x, z, 25, 8); stats.flees++; witnessCalls(x, z, 4, 30); }

  function fightBack(p, px, pz) {
    p.fightUntil = clock() + 10;
    p.fleeUntil = 0; p.cowerUntil = 0;
    p.talkUntil = clock() + 10; p.talkX = px; p.talkZ = pz;
    stats.fights++;
  }

  // ---- the staggered update ------------------------------------------------------------------------------------
  function update(dt) {
    own += dt;
    const t = clock();
    const e = controllerManager.getActiveEntity();
    const onFoot = controllerManager.activeMode === 'person' && e;
    const gs = gameplay?.state;
    const aiming = onFoot && (debug.aim || (gs && gs.armed && gs.aimHeld && !gs.dying));
    const px = e ? e.position.x : 0, pz = e ? e.position.z : 0, heading = e?.heading ?? 0;
    const fx = Math.sin(heading), fz = Math.cos(heading);

    // events (polled: shots, blasts, the player's car hitting something)
    if (gs && gs.lastShot && gs.lastShot !== seenShot) {
      seenShot = gs.lastShot;
      if (seenShot.weapon === 'fists') {
        if (seenShot.kind === 'ped') {
          let best = null, bd = 4;
          nearbyWitnesses(seenShot.x, seenShot.z, 4, (p) => { const d = Math.hypot(p.x - seenShot.x, p.z - seenShot.z); if (d < bd) { bd = d; best = p; } });
          if (best && !best.dead && (KINDS[best.kind]?.fight || Math.random() < 0.25)) fightBack(best, px, pz);
          witnessCalls(px, pz, 6, 25);
        }
      } else gunshot(px, pz, { flee: false }); // (gameplay.js already scares the crowd on a shot)
    }
    if (gameplay?.blastLog && gameplay.blastLog.length !== seenBlasts) {
      for (; seenBlasts < gameplay.blastLog.length; seenBlasts++) { const b = gameplay.blastLog[seenBlasts]; witnessCalls(b.x, b.z, 10, 50); }
    }
    if (e && controllerManager.activeMode === 'car') {
      const s = Math.abs(e.speed || 0);
      if (lastSpeed - s > 9 && t - lastCrash > 3) { lastCrash = t; crash(e.position.x, e.position.z); }
      lastSpeed = s;
    } else lastSpeed = 0;

    // phone calls going through
    for (let i = pending.length - 1; i >= 0; i--) {
      const c = pending[i];
      if (own < c.t) continue;
      pending.splice(i, 1);
      c.p.calling = false;
      if (!c.p.dead && own - lastCall > 12) { lastCall = own; if (wanted?.witnessCall?.(c.x, c.z, c.heat)) stats.calls++; }
    }

    // a slice of the crowd
    const n = peds.length;
    if (!n) return;
    const per = Math.ceil(n / SLICES);
    for (let k = 0; k < per; k++) {
      const p = peds[cursor]; cursor = (cursor + 1) % n;
      if (!p.placed || p.dead) continue;
      const dx = p.x - px, dz = p.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > 2500) continue; // nobody beyond 50 m reacts to the player
      // cower: a drawn gun aimed their way (within 14 m and in front of the muzzle, or point blank)
      if (aiming && !KINDS[p.kind]?.fight && d2 < 196) {
        const d = Math.sqrt(d2) || 1;
        const along = (dx * fx + dz * fz) / d; // cos of the angle between the muzzle and the person
        if (d < 2.5 || along > 0.93) {
          if (!(t < (p.cowerUntil || 0))) stats.cowers++;
          p.cowerUntil = t + 1.6; p.fleeUntil = 0; p.talkUntil = t + 0.4; p.talkX = px; p.talkZ = pz;
          if (p.conversation) trafficSystem.talkToPed(p, px, pz, 0.4);
          continue;
        }
      }
      // fighters hit back when the player is in reach
      if (t < (p.fightUntil || 0)) {
        p.talkUntil = Math.max(p.talkUntil, t + 0.5); p.talkX = px; p.talkZ = pz;
        if (d2 < 6 && onFoot && t > (p.nextPunch || 0)) { p.nextPunch = t + 1.1; gameplay?.hurtPlayer?.(4, p.x, p.z); }
        continue;
      }
      // tourists stop to look at the sights (a photo on the phone)
      if (p.kind === 'tourist' && t > p.nextLook && !p.activity && t >= p.fleeUntil && !p.conversation) {
        p.activity = 'phone'; p.activityUntil = t + 4 + Math.random() * 5; p.nextLook = p.activityUntil + 10 + Math.random() * 25;
      }
    }
  }

  return {
    update, pickKind, assign, gunshot, explosion, crash, witnessCalls, fightBack, debug, stats, HAUNTS, KINDS,
    counts() { const c = {}; for (const p of peds) if (p.placed && !p.dead) c[p.kind || 'local'] = (c[p.kind || 'local'] || 0) + 1; return c; }
  };
}
