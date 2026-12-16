// Carjacking (Melbourne): the choreography of pulling a driver out of a car, shared by the player and by NPC carjackers.
// - jackPose(): the jacker's side, a pure function of time (about 1.8 s): round to the door, the door hauled open, both
//   hands on the driver, a step back as they are yanked out sideways, the door pulled shut, in.
// - Victims: the driver, a game model (cast.setActor) hauled out of the seat, thrown on to the road, up again, and then
//   running off (80%) or shoving back and shouting first (20%).
// - createCarjack(): owns the victims and the NPC carjackers (rare, near the player only, never on a job or in a cut scene).
// The player's own jack lives in gameplay.js (stepSeq) and calls jackPose / spawnVictim from here.
// There is no door node on the traffic cars (they're drawn by traffic.js as one body), so the door is faked: the hand
// goes to the handle and pulls out along the door's swing, then pulls it back shut.
// Clips: the cast has idle / walk / run / sprint / talk (Rocketbox) and the player's Ara rig has strafe / turn / sit;
// no stagger or fall clip exists for the crowd, so the fall is procedural (people.js `fall`, tipped over backwards) and the
// flailing arms are reachArm() targets (people.js: setActor `reach`).

export const JACK_STEPS = { turn: 0.2, door: 0.55, grab: 0.8, yank: 1.3, shut: 1.55, sink: 1.8 };
export const JACK_TIME = JACK_STEPS.sink;
export const JACK_EMPTY_TIME = 1.1; // an empty car: no grab, no yank (the door, then in)
export const VICTIM_LIFE = 9.5;
export const FIGHTBACK_CHANCE = 0.2; // of victims: shove and shout before running
export const NPC = {
  intervalMin: 150, intervalMax: 330, // s between NPC jacks in free roam
  range: 120, minRange: 18, // the car is this far from the player (m): near enough to be seen
  walkSpeed: 4.2, // the carjacker runs up to the car
  spawnOut: 11, // m out from the driver's door the carjacker starts
  driveAccel: 3.2, driveMax: 11, driveLife: 12 // pulling away (m/s^2, m/s, s)
};

export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const lerpAngle = (a, b, k) => a + wrapAngle(b - a) * k;
/** A point by car c ({ x, z, h }): `along` metres forward of its middle, `out` metres out on the driver's side */
export const besideCar = (c, along, out) => ({ x: c.x + Math.sin(c.h) * along - Math.cos(c.h) * out, z: c.z + Math.cos(c.h) * along + Math.sin(c.h) * out });

/**
 * The jacker at time t. c: the car { x, z, h }; o: { x0, z0, h0 (where they start), y (ground), victim: { x, z } | null (where the
 * driver is now), jack: bool }. Returns { x, z, heading, anim, timeScale, reach: [{ x, y, z, w, left }], inside, grabbing, done }
 */
export function jackPose(t, c, o) {
  const S = JACK_STEPS, face = c.h + Math.PI / 2;
  const stand = besideCar(c, -0.3, 1.45), seat = besideCar(c, 0.05, 0.38), handle = besideCar(c, -0.2, 0.95), open = besideCar(c, 0.25, 1.35);
  const aside = besideCar(c, -1.0, 1.6), chest = besideCar(c, 0.05, 0.5);
  const hy = o.y + 0.95, cy = o.y + 1.2;
  const out = { x: stand.x, z: stand.z, heading: face, anim: 'idle', timeScale: 1, reach: [], inside: false, grabbing: false, done: false };
  const total = o.jack ? S.sink : JACK_EMPTY_TIME;
  if (!o.jack) {
    // empty car: round to the door, the door open, in, the door shut behind
    const T = { turn: 0.25, door: 0.6, sink: JACK_EMPTY_TIME };
    if (t < T.turn) {
      const k = smooth(t / T.turn), dh = wrapAngle(face - o.h0);
      out.x = lerp(o.x0, stand.x, k); out.z = lerp(o.z0, stand.z, k); out.heading = lerpAngle(o.h0, face, k);
      if (Math.abs(dh) > 0.6) out.anim = dh > 0 ? 'turn_left' : 'turn_right';
    } else if (t < T.door) {
      const k = (t - T.turn) / (T.door - T.turn), kk = smooth((k - 0.5) / 0.5);
      out.reach.push({ x: lerp(handle.x, open.x, kk), y: hy, z: lerp(handle.z, open.z, kk), w: Math.min(1, k / 0.45) });
    } else if (t < T.sink) {
      const k = smooth((t - T.door) / (T.sink - T.door));
      out.x = lerp(stand.x, seat.x, k); out.z = lerp(stand.z, seat.z, k);
      out.heading = lerpAngle(face, c.h, k); out.anim = 'sit'; out.inside = true;
      out.reach.push({ x: open.x, y: hy, z: open.z, w: 1 - Math.min(1, k * 2.5) });
    } else out.done = true;
    out.total = total;
    return out;
  }
  const v = o.victim || chest;
  const right = (w) => ({ x: v.x + Math.cos(c.h) * 0.12, y: cy, z: v.z - Math.sin(c.h) * 0.12, w, left: false });
  const left = (w) => ({ x: v.x - Math.cos(c.h) * 0.12, y: cy, z: v.z + Math.sin(c.h) * 0.12, w, left: true });
  if (t < S.turn) {
    const k = smooth(t / S.turn), dh = wrapAngle(face - o.h0);
    out.x = lerp(o.x0, stand.x, k); out.z = lerp(o.z0, stand.z, k); out.heading = lerpAngle(o.h0, face, k);
    if (Math.abs(dh) > 0.6) out.anim = dh > 0 ? 'turn_left' : 'turn_right';
  } else if (t < S.door) {
    // the hand to the handle, and the door hauled open (out and towards the front)
    const k = (t - S.turn) / (S.door - S.turn), kk = smooth((k - 0.45) / 0.55);
    out.reach.push({ x: lerp(handle.x, open.x, kk), y: hy, z: lerp(handle.z, open.z, kk), w: Math.min(1, k / 0.4) });
  } else if (t < S.grab) {
    // both hands in on the driver's collar
    const k = (t - S.door) / (S.grab - S.door);
    out.grabbing = true;
    out.reach.push(right(smooth(k)), left(smooth(k)));
    out.x = lerp(stand.x, besideCar(c, -0.3, 1.25).x, k); out.z = lerp(stand.z, besideCar(c, -0.3, 1.25).z, k);
  } else if (t < S.yank) {
    // a step back along the car, hauling them out past (they go sideways from the seat), then let go
    const k = smooth((t - S.grab) / (S.yank - S.grab)), mid = besideCar(c, -0.3, 1.25);
    out.grabbing = true;
    out.x = lerp(mid.x, aside.x, k); out.z = lerp(mid.z, aside.z, k);
    out.anim = 'strafe_left'; out.timeScale = 1.2;
    const w = 1 - smooth((k - 0.75) / 0.25);
    out.reach.push(right(w), left(w));
  } else if (t < S.shut) {
    // back to the door, and it's pulled shut (the hand takes it from the open position to the handle)
    const k = smooth((t - S.yank) / (S.shut - S.yank));
    out.x = lerp(aside.x, stand.x, k); out.z = lerp(aside.z, stand.z, k);
    out.anim = 'strafe_right'; out.timeScale = 1.2;
    out.reach.push({ x: lerp(open.x, handle.x, k), y: hy, z: lerp(open.z, handle.z, k), w: 1 });
  } else if (t < S.sink) {
    const k = smooth((t - S.shut) / (S.sink - S.shut));
    out.x = lerp(stand.x, seat.x, k); out.z = lerp(stand.z, seat.z, k);
    out.heading = lerpAngle(face, c.h, k); out.anim = 'sit'; out.inside = true;
    out.reach.push({ x: handle.x, y: hy, z: handle.z, w: 1 - Math.min(1, k * 2.5) });
  } else out.done = true;
  out.total = total;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The driver dragged out. t runs from the moment the jacker's hands are on them.
// 0-0.25 s at the wheel, arms up; 0.25-0.75 dragged out sideways; 0.75-1.25 flung to the road; down until 2.2; up by 2.7;
// then running (flee) or, for a fight-back, a shove (2.7-3.1) and a shout (to 4.6) first.
export function victimPose(t, j) {
  const c = j.c, face = c.h + Math.PI / 2;
  const o = { x: j.seat.x, z: j.seat.z, heading: c.h, fall: 0, anim: 'idle', reach: [], speed: undefined, ease: 0 };
  const up = (w, high = 1.9) => [{ x: o.x, y: j.y + high, z: o.z, w, left: false }, { x: o.x, y: j.y + high, z: o.z, w, left: true }];
  if (t < 0.25) { o.anim = 'sit'; o.reach = up(smooth(t / 0.25) * 0.8, 1.45); }
  else if (t < 0.75) {
    const k = smooth((t - 0.25) / 0.5);
    o.x = lerp(j.seat.x, j.out1.x, k); o.z = lerp(j.seat.z, j.out1.z, k);
    o.heading = lerpAngle(c.h, face, k);
    o.reach = up(0.8, 1.5 + 0.4 * k);
  } else if (t < 2.7) {
    const k = smooth((t - 0.75) / 0.5);
    o.x = lerp(j.out1.x, j.out2.x, k); o.z = lerp(j.out1.z, j.out2.z, k);
    o.heading = face;
    o.fall = t < 2.2 ? k : 1 - smooth((t - 2.2) / 0.5);
    if (t < 1.4) o.reach = up(1 - k * 0.6, 1.7); // arms flung up as they go over
    else if (o.fall > 0.9) o.reach = [{ x: o.x, y: j.y + 0.9 + 0.2 * Math.sin(t * 9), z: o.z, w: 0.5, left: Math.sin(t * 7) > 0 }]; // flailing on the ground
  } else {
    if (!j.run) j.run = { x: j.out2.x, z: j.out2.z };
    o.x = j.run.x; o.z = j.run.z;
    const tr = t - 2.7;
    if (j.fightback && tr < 1.9) {
      // turned on the car: both hands shoved out at it, then a fist shaken (a shout)
      o.heading = face; // (the car is straight ahead of them)
      o.anim = tr < 0.4 ? 'idle' : 'talk';
      const fx = Math.sin(face), fz = Math.cos(face);
      const push = tr < 0.4 ? Math.sin(Math.PI * Math.min(1, tr / 0.4)) : 0;
      if (tr < 0.4) {
        const d = 0.3 + 0.5 * push;
        o.reach = [false, true].map((left) => ({ x: o.x + fx * d, y: j.y + 1.3, z: o.z + fz * d, w: 1, left }));
      } else o.reach = [{ x: o.x + fx * 0.25, y: j.y + 1.75 + 0.15 * Math.sin(tr * 14), z: o.z + fz * 0.25, w: 1, left: false }];
    } else {
      const rt = j.fightback ? tr - 1.9 : tr; // (the run's own clock)
      const sp = 4.4 * smooth(Math.min(1, rt / 0.4 + 0.25));
      j.run.x += Math.sin(j.runH) * sp * j.dt; j.run.z += Math.cos(j.runH) * sp * j.dt;
      o.x = j.run.x; o.z = j.run.z; o.heading = j.runH; o.speed = sp; o.ease = 7;
    }
  }
  return o;
}

/** A fresh victim record for the driver of the car c ({ x, z, h }): who (model id), y (ground) */
export function makeVictim({ id, c, y, key, rng = Math.random, fightback = null }) {
  const fx = Math.sin(c.h), fz = Math.cos(c.h), ox = -Math.cos(c.h), oz = Math.sin(c.h);
  const rx = ox - fx * 0.6, rz = oz - fz * 0.6; // away from the car and back along it (not in front of where the thief drives)
  return { id, key, t: 0, dt: 0, c, y, seat: besideCar(c, 0.05, 0.38), out1: besideCar(c, 0.1, 1.9), out2: besideCar(c, 0.1, 2.6),
    runH: Math.atan2(rx, rz), at: null, run: null, fightback: fightback ?? rng() < FIGHTBACK_CHANCE };
}

// ---------------------------------------------------------------------------------------------------------------------
/**
 * deps: { cast, trafficSystem, groundY(x, z), pickModel(v) (the driver's model id), pickThief(excludeId), playerPos(): { x, z },
 *   blocked(): true on a job, in a cut scene, or while the player is in the middle of a jack, reserved(v): the player's own target }
 */
export function createCarjack({ cast, trafficSystem, groundY, pickModel, pickThief, playerPos, blocked = () => false, reserved = () => false, rng = Math.random }) {
  const victims = [];
  let npc = null; // { v, c, thief: { id, key, x, z, h }, state: 'walk' | 'jack' | 'drive', t, victim }
  let nextAt = NPC.intervalMin + rng() * (NPC.intervalMax - NPC.intervalMin);
  let npcJacks = 0, log = [];
  let enabled = true;

  function spawnVictim(v, c, { key = `carjack:${victims.length}:${Math.floor(rng() * 1e6)}`, fightback = null } = {}) {
    const id = pickModel(v);
    if (!cast || !id) return null;
    const j = makeVictim({ id, c, y: v.y ?? groundY(v.x, v.z), key, rng, fightback });
    victims.push(j);
    return j;
  }
  function stepVictims(dt) {
    const me = playerPos();
    for (let i = victims.length - 1; i >= 0; i--) {
      const j = victims[i];
      j.t += dt; j.dt = dt;
      if (j.t > VICTIM_LIFE + (j.fightback ? 2 : 0) || (j.at && Math.hypot(j.at.x - me.x, j.at.z - me.z) > 70)) {
        cast?.setActor(j.key, j.id, null);
        victims.splice(i, 1);
        continue;
      }
      const o = victimPose(j.t, j);
      j.at = { x: o.x, z: o.z };
      j.pose = o;
      cast?.setActor(j.key, j.id, { x: o.x, y: j.y, z: o.z, heading: o.heading, fall: o.fall, reach: o.reach, ...(o.speed !== undefined ? { speed: o.speed, ease: o.ease } : {}) }, o.anim);
    }
  }

  // --- NPC carjackers ----------------------------------------------------------------------------------------------
  function candidate(strict) {
    const me = playerPos();
    let best = null, bd = Infinity;
    for (const v of trafficSystem.cars) {
      if (!v.edge || v.driven || v.parked || v.bus || v.isPolice || reserved(v)) continue;
      const d = Math.hypot(v.x - me.x, v.z - me.z);
      if (d > NPC.range || d < (strict ? NPC.minRange : 4)) continue;
      if (strict && !(v.speed < 0.3 && v.wait > 1.5)) continue; // at the lights: stopped a moment
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  function startNpc(v) {
    if (npc || !v) return false;
    const c = { x: v.x, z: v.z, h: v.yaw };
    const id = pickThief(pickModel(v));
    if (!cast || !id) return false;
    // the car stops where it is, parked, with its driver in it
    trafficSystem.takeCar(v);
    trafficSystem.parkCar(v);
    v.hasDriver = true;
    const from = besideCar(c, -2.5, NPC.spawnOut);
    npc = { v, c, thief: { id, key: 'npcjack:thief', x: from.x, z: from.z, h: Math.atan2(c.x - from.x, c.z - from.z) }, state: 'walk', t: 0, victim: null, speed: 0, drove: 0, y: groundY(from.x, from.z) };
    npcJacks++;
    log.push('start');
    return true;
  }
  function stepNpc(dt) {
    const n = npc, c = n.c, v = n.v, th = n.thief;
    n.t += dt;
    if (n.state === 'walk') {
      const stand = besideCar(c, -0.3, 1.45), dx = stand.x - th.x, dz = stand.z - th.z, d = Math.hypot(dx, dz);
      if (d < 0.5 || n.t > 8) {
        n.state = 'jack'; n.t = 0; n.start = { x: th.x, z: th.z, h: th.h };
        trafficSystem.scarePeds(v.x, v.z, 18, 6);
        log.push('jack');
      } else {
        const sp = Math.min(NPC.walkSpeed, d * 3 + 0.6);
        th.x += (dx / d) * sp * dt; th.z += (dz / d) * sp * dt; th.h = Math.atan2(dx, dz);
        n.y = groundY(th.x, th.z);
        cast?.setActor(th.key, th.id, { x: th.x, y: n.y, z: th.z, heading: th.h, speed: sp, ease: 9 });
        return;
      }
    }
    if (n.state === 'jack') {
      if (!n.victim && n.t >= JACK_STEPS.door) { n.victim = spawnVictim(v, c); log.push('victim'); }
      // (the victim's own clock starts when the hands are on them)
      const p = jackPose(n.t, c, { x0: n.start.x, z0: n.start.z, h0: n.start.h, y: n.y, victim: n.victim?.at || null, jack: true });
      if (p.done) {
        cast?.setActor(th.key, th.id, null);
        n.state = 'drive'; n.t = 0; n.speed = 0; v.hasDriver = false;
        log.push('drive');
      } else {
        // (inside the car the thief is out of sight: the car's body hides them; shown to the last step)
        cast?.setActor(th.key, th.id, p.inside && n.t > JACK_STEPS.shut + 0.15 ? null : { x: p.x, y: n.y, z: p.z, heading: p.heading, reach: p.reach }, p.anim);
        return;
      }
    }
    if (n.state === 'drive') {
      // pulling away, straight down the road, until it is well away; then the traffic takes the car back
      n.speed = Math.min(NPC.driveMax, n.speed + NPC.driveAccel * dt);
      v.x += Math.sin(v.yaw) * n.speed * dt; v.z += Math.cos(v.yaw) * n.speed * dt;
      v.npcDriver = true;
      const me = playerPos();
      if (n.t > NPC.driveLife || Math.hypot(v.x - me.x, v.z - me.z) > NPC.range + 60) {
        v.parked = false; v.npcDriver = false;
        log.push('gone');
        npc = null;
        nextAt = NPC.intervalMin + rng() * (NPC.intervalMax - NPC.intervalMin);
      }
    }
  }
  function step(dt) {
    stepVictims(dt);
    if (npc) { if (blocked() && npc.state === 'walk') abortNpc(); else stepNpc(dt); return; }
    if (!enabled) return;
    if ((nextAt -= dt) > 0) return;
    nextAt = 2; // (look again in a couple of seconds)
    if (blocked()) return;
    const v = candidate(true);
    if (v) { startNpc(v); nextAt = NPC.intervalMin + rng() * (NPC.intervalMax - NPC.intervalMin); }
  }
  function abortNpc() {
    cast?.setActor(npc.thief.key, npc.thief.id, null);
    npc.v.parked = false; npc.v.hasDriver = false;
    npc = null;
  }
  return {
    victims, spawnVictim, step,
    /** Debug: start an NPC jack now on the nearest traffic car within range (or `v`), whatever the timer says. Returns whether it began */
    debugNpcJack(v = null) { return startNpc(v || candidate(false)); },
    get npc() { return npc ? { state: npc.state, t: npc.t, car: npc.v, thief: npc.thief, victim: npc.victim } : null; },
    get npcJacks() { return npcJacks; },
    get log() { return log; },
    get enabled() { return enabled; },
    set enabled(b) { enabled = !!b; },
    get nextAt() { return nextAt; }
  };
}
