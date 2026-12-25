import { blockAt } from './city-config.js';
import { Q } from './quality.js';
import { terrainHeight } from './terrain.js';
import { createPedestrianRoutes } from './pedestrian-routes.js';
import { createCrossingCrowd } from './crossing-crowd.js';
import { PersonCrowd, PersonRig, PEDESTRIAN_DIVE_DURATION } from './pedestrians.js';
import { createMelbourneCharacterRig, MELBOURNE_CHARACTER_PRESETS } from './character-presets.js';
import { castHook, characterFor, isFemale } from './people.js';
import { OVERHEARD } from './melbourne-lines.js';

// Local pedestrian population: connected walks, curb queues, conversations and player avoidance.
// Traffic supplies crossing permissions and view checks; this system owns the crowd and its animation.
const NUM_PEDS = Q.peds; // 255 on high quality (js/quality.js's 340, thinned so people have room)
// (the same people kept nearer the player: a smaller area, so a busier street; they were spread over 320 m)
const PED_RADIUS = 230;
const NEAR_RADIUS = 360;
const PED_SPAWN_DISTANCE = 150;
const PED_AVOID_INTERVAL = 0.12;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// One person to a city block round the player (density.pedBlocks, counted by js/traffic.js), spread out: a new one is
// put at least PED_SPREAD m from everyone else, and one too many is taken away out of sight.
const PED_SPREAD = 9;
const PEDS_PER_BLOCK = 4; // (was one to a block: the streets felt empty)

function createPedestrianSystem(network, { player, nearEdges, nearSignals, mayCross, walkOn, visible, nearView, density = null }) {
  let clock = 0;
  let focusX = 0, focusZ = 140;
  let hasView = false;
  let pedRange = 0;
  let pedCursor = 0;

  for (const n of network.nodes) {
    n.walkers = []; // pedestrians on its crosswalks
    n.curb = []; // pedestrians at or approaching its curbs
  }

  // One instanced draw per level of detail; every pedestrian has a PersonRig that plants its footsteps on the
  // sidewalk (no sliding), with their own build, height, sex, hair, clothes and gait
  const pedCrowd = new PersonCrowd(NUM_PEDS);
  const hash = (i, salt) => {
    const v = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const peds = [];
  for (let i = 0; i < NUM_PEDS; i++) {
    // a role (a few police and gang members among the locals) and the cast member who plays them up close (js/people.js)
    const PRESET_ROLES = ['civilian', 'gang', 'civilian', 'gang', 'police'];
    const role = i < 5 ? PRESET_ROLES[i] : i % 31 === 9 ? 'police' : i % 17 === 5 ? 'gang' : 'civilian';
    const female = role === 'civilian' && hash(i, 1) < 0.48;
    const castId = characterFor(i, i < 5 ? MELBOURNE_CHARACTER_PRESETS[i].female && role === 'civilian' : female, role);
    const hairRoll = hash(i, 2);
    peds.push({
      placed: false,
      index: i,
      role,
      castId,
      female: isFemale(castId), // for the voice that answers (js/voice-manager.js)
      crossesStreets: i % 14 === 0, // some start near crossings; everyone can use them along their route
      x: 0,
      z: 0,
      ax: 0, // track: start, direction, length; position along it and walking direction
      az: 0,
      ux: 0,
      uz: 1,
      len: 1,
      t: 0,
      dir: 1,
      node: null, // the intersection of its crosswalk, which side of it, where along it
      side: 0,
      coord: 0,
      line: 0, // its line over the crosswalk, off the centre line
      waiting: false,
      wait: null, // their place in a bunch at a kerb (js/crossing-crowd.js)
      walkDelay: 0.2 + hash(i, 8) * 1.3,
      walkAt: -1,
      speed: 1.22 + (i % 5) * 0.1 + hash(i, 3) * 0.08, // preferred walking speed
      v: 0, // current speed, easing up to it and down to stops
      pause: 0,
      route: null,
      nextRoute: null,
      nextLeg: 0,
      goalX: 0,
      goalZ: 0,
      goalTime: 0,
      restTime: 0,
      socialTime: 0,
      conversation: null,
      activity: null, // 'phone' (looking at one) or 'lean' (waiting about) while clock < activityUntil
      activityUntil: 0,
      chatYaw: (hash(i, 12) < 0.5 ? -1 : 1) * (0.2 + hash(i, 13) * 0.2), // stands a little angled to whoever they talk to
      chatT: NaN, // where along its track a chatting person shuffles to (1.2 m from the others)
      glancer: hash(i, 11) < 0.55, // looks at the player when they pass close
      avoidUntil: 0,
      avoidCheck: 0,
      avoidSpeed: 0,
      avoidT: 0,
      resumeDir: 0,
      dodge: 0,
      dodgeTarget: 0,
      // on a footpath, people keep to one side for their direction (left, as Melbourne walks), each a little apart
      // from the next, so they don't all walk down the one line through each other
      lineOff: 0.15 + hash(i, 9) * 0.3, // (small: the footpath already has two lines, 1.7 and 2.8 m in from the kerb)
      lineCur: 0,
      sep: 0, // personal space: a sideways step away from whoever is too close (spread())
      sepWant: 0,
      diveStart: -Infinity,
      diveHeading: 0,
      diveT: 0,
      // the first five are the named Melbourne characters (js/character-presets.js)
      rig: i < 5 ? createMelbourneCharacterRig(i) : new PersonRig({
        seed: i * 1.6180339 + 0.13,
        female,
        scale: (female ? 0.91 : 0.97) + hash(i, 4) * 0.1,
        girth: 0.9 + hash(i, 5) * 0.24,
        hair: female ? (hairRoll < 0.68 ? 1 : 0.3 + hairRoll * 0.25) : hairRoll < 0.08 ? 1 : hairRoll * 0.35,
        armSwing: 0.75 + hash(i, 6) * 0.5,
        stride: 0.94 + hash(i, 7) * 0.12
      })
    });
  }

  const KERB = 1.6; // how far along a crosswalk track pedestrians wait to cross (the curb is 2 m along)
  const pedRoutes = createPedestrianRoutes(network, blockAt);
  const track = { ax: 0, az: 0, ux: 0, uz: 1, len: 1, node: null, side: 0, line: 0, route: null };

  function sidewalkTrack(e) {
    const choices = pedRoutes.along(e);
    if (!choices.length) return false;
    const route = choices[Math.floor(Math.random() * choices.length)];
    Object.assign(track, route, { route });
    return true;
  }

  function crosswalkTrack(n) {
    const choices = pedRoutes.across(n);
    if (!choices.length) return false;
    const route = choices[Math.floor(Math.random() * choices.length)];
    Object.assign(track, route, { route });
    return true;
  }

  // Bunches waiting at the signals (js/crossing-crowd.js)
  const crossing = createCrossingCrowd({
    peds, routes: pedRoutes, walkOn, visible, onSidewalk: network.onSidewalk, walkable: network.walkable,
    maxWaiting: Math.round(NUM_PEDS * 0.18)
  });

  // Who is at (or just past) the curbs of each intersection's crosswalks, for whoever comes up behind to queue
  const QUEUE_GAP = 0.85; // m from one person standing in a queue to the next
  const curbNodes = [];
  const curbProgress = (p) => (p.dir > 0 ? p.t : p.len - p.t); // m along its way over (the curb it waits at is KERB)
  function nextCrossingLeg(p) {
    const route = p.nextRoute;
    if (!route) return null;
    for (let i = p.nextLeg; i < route.length; i++) {
      if (route[i].track.node) return route[i];
    }
    return null;
  }
  function atCurb(p) {
    const crossing = p.node ? null : nextCrossingLeg(p);
    const n = p.node || crossing?.track.node;
    if (!n || (p.node && curbProgress(p) > KERB + 0.5) || p._curbNode === n) return;
    if (!n.curb.length) curbNodes.push(n);
    n.curb.push(p);
    p._curbNode = n;
  }
  function gatherCurbs() {
    for (const n of curbNodes) {
      for (let i = 0; i < n.curb.length; i++) n.curb[i]._curbNode = null;
      n.curb.length = 0;
    }
    curbNodes.length = 0;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (p.placed) atCurb(p);
    }
  }

  // Try crosswalks first for crossing pedestrians, then fall back to sidewalks if no suitable crossing fits.
  let spawnListener = null;
  function spawnPed(p, rMin, rMax, protectView) {
    p.dead = false;
    p.fleeUntil = 0;
    p.talkUntil = 0;
    p.activity = null;
    p.activityUntil = 0;
    const rMinSq = rMin * rMin, rMaxSq = rMax * rMax, gapSq = QUEUE_GAP * QUEUE_GAP;
    for (let attempt = 0; attempt < 10; attempt++) {
      const crosswalk = p.crossesStreets && nearSignals.length > 0 && attempt < 5;
      const ok = crosswalk
        ? crosswalkTrack(nearSignals[Math.floor(Math.random() * nearSignals.length)])
        : nearEdges.length > 0 && sidewalkTrack(nearEdges[Math.floor(Math.random() * nearEdges.length)]);
      if (!ok) continue;
      // short sidewalk pieces (corners) must not get as many people as long ones: that is where the crowd clumped
      if (!crosswalk && track.len < 40 && Math.random() > track.len / 40) continue;
      const along = (focusX - track.ax) * track.ux + (focusZ - track.az) * track.uz;
      const minT = Math.max(0, along - rMax), maxT = Math.min(track.len, along + rMax);
      if (minT > maxT) continue;
      const t = crosswalk ? (Math.random() < 0.5 ? Math.random() * KERB : track.len - Math.random() * KERB) : minT + Math.random() * (maxT - minT);
      const x = track.ax + track.ux * t;
      const z = track.az + track.uz * t;
      const dx = x - focusX, dz = z - focusZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < rMinSq || d2 > rMaxSq || (protectView && nearView(x, z, 2, PED_SPAWN_DISTANCE))) continue;
      if (player.active && (x - player.x) * (x - player.x) + (z - player.z) * (z - player.z) < 100) continue;
      // spread out: nobody within PED_SPREAD m (one to a block); without the block count, nobody within 3 m and no
      // more than two others within 10 m
      let crowd = 0;
      const spreadSq = density ? PED_SPREAD * PED_SPREAD : 9;
      for (let i = 0; i < peds.length; i++) {
        const q = peds[i];
        if (q === p || !q.placed) continue;
        const ex = q.x - x, ez = q.z - z, dd = ex * ex + ez * ez;
        if (dd < spreadSq) { crowd = 9; break; }
        if (dd < 100) crowd++;
      }
      if (crowd > 2) continue;
      if (crosswalk) {
        let crowded = false;
        const curb = track.node.curb;
        for (let i = 0; i < curb.length; i++) {
          const q = curb[i];
          if ((q.x - x) * (q.x - x) + (q.z - z) * (q.z - z) < gapSq) { crowded = true; break; }
        }
        if (crowded) continue;
      }
      if (p.conversation) endConversation(p.conversation);
      crossing.leave(p);
      Object.assign(p, track);
      p.t = t;
      p.dir = t < track.len * 0.5 ? 1 : -1;
      p.x = x;
      p.z = z;
      p.v = crosswalk ? 0 : p.speed;
      p.pause = 0;
      p.waiting = false;
      p.walkAt = -1;
      p.avoidUntil = 0;
      p.resumeDir = 0;
      p.dodge = p.dodgeTarget = 0;
      p.diveStart = -Infinity;
      p.avoidCheck = clock + Math.random() * PED_AVOID_INTERVAL;
      p.nextRoute = null;
      p.nextLeg = 0;
      p.goalTime = 0;
      p.restTime = clock + 25 + Math.random() * 45;
      p.socialTime = clock + 5 + Math.random() * 15;
      p._curbNode = null;
      p.rig.placed = false; // stands afresh where it now is
      p.placed = true;
      if (crosswalk) atCurb(p);
      p.cowerUntil = 0;
      if (spawnListener) spawnListener(p);
      return true;
    }
    return false;
  }

  // Continue through validated sidewalk corners. Crossing tracks retain their curb queues and right of way;
  // only a dead end needs a turnaround. Goals guide local choices without a city-wide path search.
  const PED_ACCEL = 1.3; // m/s^2 setting off
  const PED_BRAKE = 1.6; // m/s^2 easing to a stop
  const TURN_TIME = 0.85; // s turning round at the end of the track
  const PED_ESCAPE_SPEED = 5;
  const PED_ESCAPE_ACCEL = 9;
  const PED_ESCAPE_BRAKE = 6;
  const PED_LOOKAHEAD = 1.5;
  const PED_DIVE_DISTANCE = 1.9;
  const PED_DODGE_SPEED = PED_DIVE_DISTANCE / 0.5;

  // Limit an escape to the current validated track, respecting curbs and people in either direction.
  // Only threatened pedestrians do this local scan, at most once every 120 ms.
  function escapeRoom(p, dir) {
    let room = dir > 0 ? p.len - p.t : p.t;
    const s = dir > 0 ? p.t : p.len - p.t;
    if (p.node && s <= KERB + 1e-6 && !mayCross(p)) room = Math.min(room, Math.max(0, KERB - s));
    for (const q of peds) {
      if (q === p || !q.placed) continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      const forward = (dx * p.ux + dz * p.uz) * dir;
      if (forward <= 0 || forward > Math.min(room + QUEUE_GAP, 6)) continue;
      const side = dx * p.uz - dz * p.ux;
      if (Math.abs(side) < QUEUE_GAP) room = Math.min(room, Math.max(0, forward - Math.sqrt(QUEUE_GAP * QUEUE_GAP - side * side)));
    }
    return room;
  }

  // Sweep the pedestrian against the player's oriented footprint. Short linear segments account for braking,
  // acceleration and track ends without missing fast vehicles between samples or allocating temporary vectors.
  function playerContactTime(p, speed, room, emergency = true, dodgeTarget = p.dodgeTarget, diving = false) {
    const dir = speed < 0 ? -1 : speed > 0 ? 1 : p.dir;
    let v = diving ? speed : dir === p.dir ? p.v * p.dir : 0;
    let moved = 0;
    let side = p.dodge;
    const dx = p.x - player.x, dz = p.z - player.z;
    let x = dx * player.fz - dz * player.fx, z = dx * player.fx + dz * player.fz;
    const ux = p.ux * player.fz - p.uz * player.fx, uz = p.ux * player.fx + p.uz * player.fz;
    const vx = player.vx * player.fz - player.vz * player.fx, vz = player.vx * player.fx + player.vz * player.fz;
    const sideways = dodgeTarget !== p.dodge;
    const diveX = Math.abs(sideways ? uz : ux), diveZ = Math.abs(sideways ? ux : uz);
    // A prone pedestrian is longer than a standing one; project that body into the car's frame too.
    const halfW = player.halfW + (diving ? diveX + 0.4 * diveZ : 0.45);
    const halfL = player.halfL + (diving ? diveZ + 0.4 * diveX : 0.45);
    const acceleration = emergency ? PED_ESCAPE_ACCEL : PED_ACCEL;
    const braking = emergency ? PED_ESCAPE_BRAKE : 2 * PED_BRAKE;
    const step = 0.25;
    for (let time = 0; time < PED_LOOKAHEAD; time += step) {
      const rate = Math.abs(speed) > Math.abs(v) ? acceleration : braking;
      const nextV = diving ? speed : v + clamp(speed - v, -rate * step, rate * step);
      const distance = Math.min(room - moved, Math.abs((v + nextV) * 0.5 * step));
      moved += distance;
      const sideStep = clamp(dodgeTarget - side, -(diving || dodgeTarget ? PED_DODGE_SPEED : 1.8) * step, (diving || dodgeTarget ? PED_DODGE_SPEED : 1.8) * step);
      side += sideStep;
      const sx = ux * dir * distance + uz * sideStep - vx * step;
      const sz = uz * dir * distance - ux * sideStep - vz * step;
      let enter = 0, exit = 1;
      for (let axis = 0; axis < 2; axis++) {
        const pos = axis ? z : x, delta = axis ? sz : sx;
        const extent = axis ? halfL : halfW;
        if (Math.abs(delta) < 1e-6) {
          if (Math.abs(pos) > extent) { exit = -1; break; }
        } else {
          const a = (-extent - pos) / delta, b = (extent - pos) / delta;
          enter = Math.max(enter, Math.min(a, b));
          exit = Math.min(exit, Math.max(a, b));
        }
      }
      if (enter <= exit) return time + enter * step;
      x += sx; z += sz; v = nextV;
    }
    return Infinity;
  }

  function turnPed(p, dir) {
    p.walkAt = -1;
    p.dir = dir;
    p.v = 0;
    p.nextRoute = null;
    p.nextLeg = 0;
    p.waiting = false;
  }

  function dodgeClear(p, offset, diving = false) {
    // Reserve space for the outstretched body as well as its centre when landing.
    const end = offset + (diving ? Math.sign(offset - p.dodge) * 0.9 : 0);
    if (!pedRoutes.canDodge(p, end)) return false;
    const dx = p.uz * (end - p.dodge), dz = -p.ux * (end - p.dodge);
    const lengthSq = dx * dx + dz * dz;
    for (const q of peds) {
      if (q === p || !q.placed) continue;
      const t = clamp(((q.x - p.x) * dx + (q.z - p.z) * dz) / lengthSq, 0, 1);
      if ((p.x + dx * t - q.x) ** 2 + (p.z + dz * t - q.z) ** 2 < QUEUE_GAP ** 2) return false;
    }
    return true;
  }

  function avoidPlayer(p) {
    if (p.dead) return;
    // Commit to the landing and get-up; steering or walking during this pose would slide across the ground.
    if (clock - p.diveStart < PEDESTRIAN_DIVE_DURATION) return;
    // Stay off the walking line until the approaching vehicle has passed; returning is swept too.
    if (p.dodgeTarget && clock >= p.avoidUntil) {
      if ((!p.dodge || dodgeClear(p, 0)) && (!pedRange || playerContactTime(p, 0, 0, true, 0) === Infinity)) p.dodgeTarget = 0;
      else p.avoidUntil = clock + 0.6;
    }
    // A retreat is temporary: once clear, turn back toward the original destination instead of walking into
    // the people behind. Corner transitions below discard this old direction along with the escape boundary.
    if (p.resumeDir && (clock >= p.avoidUntil || !pedRange)) {
      if (p.dir !== p.resumeDir) {
        turnPed(p, p.resumeDir);
        p.pause = TURN_TIME;
      }
      p.resumeDir = 0;
      p.avoidCheck = 0;
    }
    if (!pedRange) { if (!p.dodgeTarget) p.avoidUntil = 0; return; }
    const dx = p.x - player.x, dz = p.z - player.z;
    if (dx * dx + dz * dz > pedRange * pedRange || clock < p.avoidCheck) return;
    p.avoidCheck = clock + PED_AVOID_INTERVAL;
    const ahead = p.dir > 0 ? p.len - p.t : p.t;
    const dodging = p.dodge !== 0 || p.dodgeTarget !== 0;
    const normalSpeed = dodging || p.pause > 0 || p.conversation || p.waiting ? 0 : p.speed;
    const normalRoom = p.node && curbProgress(p) <= KERB + 1e-6 && !mayCross(p) ? Math.max(0, KERB - curbProgress(p)) : ahead;
    const avoiding = clock < p.avoidUntil;
    const escapeAhead = Math.max(0, Math.min(ahead, (p.avoidT - p.t) * p.dir));
    const contact = playerContactTime(p, p.dir * normalSpeed, normalRoom, false);
    if (contact === Infinity
      && (!avoiding || playerContactTime(p, p.dir * p.avoidSpeed, escapeAhead) === Infinity)) return;

    const forward = escapeRoom(p, p.dir);
    const stop = playerContactTime(p, 0, forward);
    const inRoad = p.node && p.t > 2 && p.t < p.len - 2;
    let dir = p.dir, speed = 0, room = forward, best = stop, dodgeTarget = p.dodgeTarget;
    if (!dodging && ((inRoad && player.vx * player.vx + player.vz * player.vz > 1) || stop !== Infinity)) {
      speed = PED_ESCAPE_SPEED;
      best = playerContactTime(p, dir * speed, forward);
      // Corner connectors need their pending route; only full sidewalk/crosswalk tracks can turn around.
      if (p.node || p.route?.edge) {
        const back = escapeRoom(p, -dir);
        const retreat = playerContactTime(p, -dir * speed, back);
        if (retreat > best + (avoiding ? 0.2 : 0)
          || (!avoiding && retreat === Infinity && inRoad && ahead > p.len * 0.5)) {
          dir = -dir; room = back; best = retreat;
        }
      }
      if (stop > best) { dir = p.dir; speed = 0; room = forward; best = stop; }
    }
    if (!inRoad && player.vx * player.vx + player.vz * player.vz > 4 && best !== Infinity) {
      for (const offset of [p.dodge - PED_DIVE_DISTANCE, p.dodge + PED_DIVE_DISTANCE]) {
        if (!dodgeClear(p, offset, true)) continue;
        const escape = playerContactTime(p, 0, 0, true, offset, true);
        if (escape > best + 0.1) {
          best = escape; dodgeTarget = offset; dir = p.dir; speed = 0; room = 0;
        }
      }
    }
    const sideDive = Math.abs(dodgeTarget - p.dodgeTarget) > 0.5;
    const diveT = p.t + dir * PED_DIVE_DISTANCE;
    const flatLanding = !p.node || (Math.abs(diveT - 2) > 1 && Math.abs(diveT - (p.len - 2)) > 1);
    // In a crosswalk, dive along the checked escape route when the car is close. Include the prone body in
    // the room check and predict the stop at the landing, rather than assuming they keep running afterwards.
    const forwardDive = !dodging && !sideDive && contact < 1 && speed > 0 && room >= PED_DIVE_DISTANCE + 0.9 && flatLanding
      && player.vx * player.vx + player.vz * player.vz > 4
      && playerContactTime(p, dir * PED_DODGE_SPEED, PED_DIVE_DISTANCE, true, dodgeTarget, true) === Infinity;
    if (sideDive || forwardDive) {
      p.diveStart = clock;
      p.diveT = forwardDive ? diveT : p.t;
      const side = Math.sign(dodgeTarget - p.dodge);
      p.diveHeading = forwardDive ? Math.atan2(p.ux * dir, p.uz * dir) : Math.atan2(p.uz * side, -p.ux * side);
      speed = 0;
    }
    p.dodgeTarget = dodgeTarget;
    p.activityUntil = 0;
    p.activity = null;
    if (p.conversation) endConversation(p.conversation);
    if (!p.resumeDir) p.resumeDir = p.dir;
    if (dir !== p.dir) turnPed(p, dir);
    p.pause = 0;
    p.avoidSpeed = speed;
    p.avoidT = p.t + dir * room;
    p.avoidUntil = Math.max(clock + 0.6, p.diveStart + PEDESTRIAN_DIVE_DURATION);
    p.restTime = Math.max(p.restTime, clock + 5);
    p.socialTime = Math.max(p.socialTime, clock + 5);
  }

  const walkedNodes = [];
  function walk(p, dt) {
    if (p.dead) return;
    const avoiding = clock < p.avoidUntil;
    const diving = clock - p.diveStart < PEDESTRIAN_DIVE_DURATION;
    const dodging = p.dodge !== 0 || p.dodgeTarget !== 0;
    const brake = avoiding ? PED_ESCAPE_BRAKE : PED_BRAKE;
    if (p.pause > 0) p.pause = Math.max(0, p.pause - dt);
    const ahead = p.dir > 0 ? p.len - p.t : p.t;
    const gdx = p.x - p.goalX, gdz = p.z - p.goalZ;
    if (clock >= p.goalTime || gdx * gdx + gdz * gdz < 625) {
      const destination = nearEdges[Math.floor(Math.random() * nearEdges.length)];
      p.goalX = destination ? destination.sx + destination.dx * destination.len * 0.5 : p.x;
      p.goalZ = destination ? destination.sz + destination.dz * destination.len * 0.5 : p.z;
      p.goalTime = clock + 120 + Math.random() * 180;
    }
    if (!p.nextRoute && p.route && ahead < 4) {
      p.nextRoute = pedRoutes.next(p.route, p.dir, p.goalX, p.goalZ);
      p.nextLeg = 0;
      if (!p.node && p.nextRoute) atCurb(p);
    }
    if (!p.node && p.route?.edge && p.t > 6 && p.t < p.len - 6 && clock >= p.restTime) {
      p.pause = 1.5 + Math.random() * 3;
      p.restTime = clock + 35 + Math.random() * 55;
    }
    let vMax = avoiding ? p.avoidSpeed : p.pause > 0 || p.conversation ? 0 : p.speed * (p.pace || 1);
    // the player's game (js/gameplay.js): running away from gunfire, standing to talk
    if (clock < p.fleeUntil) vMax = Math.max(vMax, p.fleeSpeed);
    if (clock < p.talkUntil || clock < p.activityUntil || clock < (p.cowerUntil || 0)) vMax = 0;
    // chatting people walk the last bit to 1.2 m from the others, slowly
    let chatMove = 0;
    if (p.conversation && p.chatT === p.chatT && !dodging && !diving) {
      const off = p.chatT - p.t;
      if (Math.abs(off) > 0.05) { chatMove = clamp(off, -0.8 * dt, 0.8 * dt); vMax = 0; p.v = 0; }
    }
    if (dodging || diving) p.v = vMax = 0;
    if (!p.nextRoute) vMax = Math.min(vMax, Math.sqrt(2 * brake * ahead));
    let room = Infinity;
    if (!p.node && p.nextRoute) {
      // A queue can reach back onto the sidewalk. Keep clear before entering its track, including short corner
      // segments; actual separation matters where the approach meets the crossing at an angle.
      const crossing = nextCrossingLeg(p);
      if (crossing) {
        const entranceX = crossing.track.ax + (crossing.dir < 0 ? crossing.track.ux * crossing.track.len : 0);
        const entranceZ = crossing.track.az + (crossing.dir < 0 ? crossing.track.uz * crossing.track.len : 0);
        let leader = null, nearestSq = Infinity;
        for (const q of crossing.track.node.curb) {
          const next = q.node ? null : nextCrossingLeg(q);
          const queued = q.node ? q : next?.track;
          if (!queued || queued.node !== crossing.track.node || queued.side !== crossing.track.side || (q.node ? q.dir : next.dir) !== crossing.dir || Math.abs(queued.line - crossing.track.line) > 0.55) continue;
          const edx = q.x - entranceX, edz = q.z - entranceZ;
          const distSq = edx * edx + edz * edz;
          if (!q.node && distSq < nearestSq) { leader = q; nearestSq = distSq; }
          if (q === p) continue;
          const dx = q.x - p.x, dz = q.z - p.z;
          const forward = (dx * p.ux + dz * p.uz) * p.dir;
          const lateral2 = Math.max(0, dx * dx + dz * dz - forward * forward);
          if (forward >= 0 && lateral2 < QUEUE_GAP * QUEUE_GAP) {
            room = Math.min(room, Math.max(0, forward - Math.sqrt(QUEUE_GAP * QUEUE_GAP - lateral2)));
          }
        }
        if (leader && leader !== p) {
          // The closest arrival merges first. Keep other approaches outside its remaining walking lines,
          // so perpendicular queues cannot trap each other at the entrance after WALK turns green.
          const yieldToLine = (line) => {
            const side = (p.x - line.ax) * line.uz - (p.z - line.az) * line.ux;
            const toward = (p.ux * line.uz - p.uz * line.ux) * p.dir;
            if (side * toward < 0) room = Math.min(room, Math.max(0, (Math.abs(side) - QUEUE_GAP - 0.01) / Math.abs(toward)));
          };
          yieldToLine(leader);
          for (let i = leader.nextLeg; i < leader.nextRoute.length; i++) {
            yieldToLine(leader.nextRoute[i].track);
            if (leader.nextRoute[i].track.node) break;
          }
        }
      }
    }
    let canCross = true;
    const bunch = p.node ? p.wait : null; // their place in a bunch at the kerb
    const stopAt = bunch ? bunch.s : KERB;
    if (p.node) {
      // room to walk before standing: up to the curb unless p may cross, and up to the back of whoever is ahead
      const s = curbProgress(p);
      if (s <= KERB + 1e-6) {
        const walk = walkOn(p.side);
        if (!walk) p.walkAt = -1;
        else if (p.walkAt < 0) p.walkAt = clock + (bunch ? bunch.delay : p.walkDelay);
        // React to WALK independently of the queue or vehicles still clearing the crossing.
        canCross = walk && (avoiding || clock >= p.walkAt) && mayCross(p);
      }
      room = s <= KERB + 1e-6 && !canCross ? Math.max(0, stopAt - s) : Infinity;
      if (bunch) {
        bunch.crossing = canCross && (bunch.crossing || s <= KERB + 1e-6 || s > KERB);
        if (bunch.crossing) room = Math.min(room, crossing.room(p));
      } else for (const q of p.node.curb) {
        if (q.wait) continue; // (bunches are kept clear of below, by where they really are)
        if (q === p || q.node !== p.node || q.side !== p.side || q.dir !== p.dir || Math.abs(q.line - p.line) > 0.55) continue;
        const gap = curbProgress(q) - s;
        if (gap > 0) room = Math.min(room, Math.max(0, gap - QUEUE_GAP));
      }
      if (!bunch) room = Math.min(room, crossing.room(p)); // (stand behind a bunch, not in it)
      // out on the road nobody stops for anyone ahead: better to brush past than to stand in the traffic's way
      if (s > 2 && s < p.len - 2) room = Math.max(room, 0.35);
    }
    if (avoiding) room = Math.min(room, Math.max(0, (p.avoidT - p.t) * p.dir));
    vMax = Math.min(vMax, Math.sqrt(2 * brake * room));
    p.v += clamp(vMax - p.v, -(avoiding ? brake : 2 * brake) * dt, (avoiding ? PED_ESCAPE_ACCEL : PED_ACCEL) * dt);
    const movement = diving ? Math.min(Math.abs(p.diveT - p.t), PED_DODGE_SPEED * dt) : Math.min(p.v * dt, room);
    if (p.v * dt > room) p.v = 0;
    let t = p.t + p.dir * movement + chatMove;
    const reachesCurb = !!p.node && curbProgress(p) <= KERB + 1e-6 && (p.dir > 0 ? t : p.len - t) >= stopAt - 1e-6;
    p.waiting = !diving && reachesCurb && !canCross;
    if (p.waiting) {
      t = p.dir > 0 ? Math.min(t, stopAt) : Math.max(t, p.len - stopAt);
      p.v = 0;
    }
    if (!dodging && !diving && (p.dir > 0 ? t >= p.len : t <= 0)) {
      t = p.dir > 0 ? p.len : 0;
      if (p.nextRoute) {
        p.avoidUntil = 0;
        p.resumeDir = 0;
        p.avoidCheck = 0;
        const leg = p.nextRoute[p.nextLeg++];
        Object.assign(p, leg.track);
        p.route = leg.track;
        p.walkAt = -1;
        p.dir = leg.dir;
        t = p.dir > 0 ? 0 : p.len;
        p.t = t;
        if (p.node) atCurb(p); // later arrivals this frame must see the newly occupied entrance
        if (p.nextLeg === p.nextRoute.length) p.nextRoute = null;
      } else if (!avoiding) {
        p.dir = -p.dir;
        p.walkAt = -1;
        p.v = 0;
        p.pause = TURN_TIME;
      }
    }
    p.t = t;
    const dodgeStep = (diving || p.dodgeTarget ? PED_DODGE_SPEED : 1.8) * dt;
    p.dodge += clamp(p.dodgeTarget - p.dodge, -dodgeStep, dodgeStep);
    // their side of the footpath (not on a crosswalk, which has its own lines), eased across when they turn round
    const lineWant = bunch ? (bunch.crossing ? crossing.crossLat(p) : bunch.lat) - p.line : p.node ? 0 : -p.dir * p.lineOff;
    const drift = (bunch?.crossing ? 0.45 : 0.9) * dt; // (a bunch closes up to its side gently as it goes over)
    p.lineCur += clamp(lineWant - p.lineCur, -drift, drift);
    p.sep += clamp(p.sepWant - p.sep, -(p.round ? 1.3 : 0.5) * dt, (p.round ? 1.3 : 0.5) * dt);
    const side = p.dodge + p.lineCur + p.sep;
    p.x = p.ax + p.ux * t + p.uz * side;
    p.z = p.az + p.uz * t - p.ux * side;
    if (p.node && ((t > KERB && t < p.len - KERB) || (p.waiting && walkOn(p.side)))) {
      p.coord = p.side >= 2 ? p.x : p.z;
      if (!p.node.walkers.length) walkedNodes.push(p.node);
      p.node.walkers.push(p);
    }
  }

  function endConversation(conversation) {
    for (const m of conversation.members) {
      m.conversation = null;
      m.chatT = NaN;
      m.socialTime = clock + 30 + Math.random() * 60;
    }
    conversation.remaining = 0;
  }
  // (centre of the others in p's conversation, into _mate; false if none)
  const _mate = { x: 0, z: 0 };
  function mateOf(p) {
    const members = p.conversation?.members;
    if (!members) return false;
    let n = 0;
    _mate.x = _mate.z = 0;
    for (const q of members) if (q !== p) { _mate.x += q.x; _mate.z += q.z; n++; }
    if (!n) return false;
    _mate.x /= n;
    _mate.z /= n;
    return true;
  }
  let overheardListener = null;
  let nextOverheard = 20;
  const NEAR_SOCIAL = 80; // m from the player: people further off just walk on
  const CHAT_CAP = 5, ACTIVITY_CAP = 5; // at once near the player (modest, for phones)
  /** Sets up a chat among members (all on one footpath track if they share it, who then shuffle to 1.2 m apart) */
  function startChat(members, secs) {
    const conv = { a: members[0], b: members[1], members, remaining: secs };
    for (const m of members) {
      m.conversation = conv;
      m.activity = null;
      m.activityUntil = 0;
      m.v = 0;
      m.chatT = NaN;
    }
    const route = members[0].route;
    if (!members.some((m) => m.node || m.route !== route)) {
      const sorted = members.slice().sort((x, y) => x.t - y.t);
      let mid = 0;
      for (const m of sorted) mid += m.t;
      mid /= sorted.length;
      sorted.forEach((m, k) => { m.chatT = clamp(mid + (k - (sorted.length - 1) / 2) * 1.2, 2.5, m.len - 2.5); });
    }
    return conv;
  }

  const meetingCells = new Map();
  const usedMeetingCells = [];
  const meetingCellPool = [];
  const meetingKey = (ix, iz) => ((ix + 16384) << 15) | ((iz + 16384) & 0x7fff);
  let nextMeeting = 0;
  function meet(dt) {
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const conversation = p.conversation;
      if (p.activity && clock >= p.activityUntil) p.activity = null;
      if (!conversation || conversation.a !== p) continue;
      conversation.remaining -= dt;
      if (conversation.remaining <= 0) endConversation(conversation);
    }
    if (clock < nextMeeting) return;
    nextMeeting = clock + 1;
    // how many are social near the player already, and whether a chat close by has something to say (an overheard line)
    let chats = 0, activities = 0;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (!p.placed) continue;
      const dx = p.x - focusX, dz = p.z - focusZ, dSq = dx * dx + dz * dz;
      if (dSq > NEAR_SOCIAL * NEAR_SOCIAL) continue;
      if (p.activity) activities++;
      if (p.conversation?.a === p) {
        chats++;
        if (clock >= nextOverheard && overheardListener && p.conversation.remaining > 3) {
          for (const m of p.conversation.members) {
            if ((m.x - focusX) ** 2 + (m.z - focusZ) ** 2 < 16 && Math.random() < 0.3) {
              nextOverheard = clock + 18 + Math.random() * 20;
              overheardListener(OVERHEARD[Math.floor(Math.random() * OVERHEARD.length)], m);
              break;
            }
          }
        }
      }
    }
    for (let i = 0; i < usedMeetingCells.length; i++) {
      const list = usedMeetingCells[i];
      list.length = 0;
      meetingCellPool.push(list);
    }
    usedMeetingCells.length = 0;
    meetingCells.clear();
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (!p.placed || p.node || !p.route?.edge || p.conversation || clock < p.socialTime || p.t < 6 || p.t > p.len - 6) continue;
      const ix = Math.floor(p.x * 0.5), iz = Math.floor(p.z * 0.5);
      const near = (p.x - focusX) ** 2 + (p.z - focusZ) ** 2 < NEAR_SOCIAL * NEAR_SOCIAL;
      let partner = null;
      for (let dx = -2; dx <= 2 && !partner; dx++) {
        for (let dz = -2; dz <= 2 && !partner; dz++) {
          const list = meetingCells.get(meetingKey(ix + dx, iz + dz));
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const q = list[k];
            if (q.conversation || q.activity || p.route.block !== q.route.block) continue;
            const mdx = p.x - q.x, mdz = p.z - q.z;
            const distSq = mdx * mdx + mdz * mdz;
            // close by: anyone; up to 4 m on the same track they walk to each other. Only a few at once near the player
            const reach = p.route === q.route ? 16 : 4;
            if (distSq < 0.5625 || distSq > reach || Math.random() > (distSq > 4 ? 0.05 : 0.15)) continue;
            if (near && chats >= CHAT_CAP) continue;
            partner = q;
            break;
          }
        }
      }
      if (partner) {
        const members = [p, partner];
        // sometimes a third joins from the same track
        if (Math.random() < 0.3) {
          const list = meetingCells.get(meetingKey(Math.floor(partner.x * 0.5), Math.floor(partner.z * 0.5)));
          if (list) for (const r of list) if (r !== partner && !r.conversation && r.route === p.route && Math.hypot(r.x - p.x, r.z - p.z) < 3) { members.push(r); break; }
        }
        // (8-25 s near the player, where it shows; a short one out of sight)
        startChat(members, near ? 8 + Math.random() * 17 : 6 + Math.random() * 6);
        if (near) chats++;
      } else if (near && activities < ACTIVITY_CAP && !p.activity && Math.random() < 0.012) {
        // a phone user or a loiterer, standing on the footpath for a while
        p.activity = Math.random() < 0.6 ? 'phone' : 'lean';
        p.activityUntil = clock + 10 + Math.random() * 20;
        p.v = 0;
        activities++;
      } else {
        const key = meetingKey(ix, iz);
        let list = meetingCells.get(key);
        if (!list) {
          list = meetingCellPool.pop() || [];
          meetingCells.set(key, list);
          usedMeetingCells.push(list);
        }
        list.push(p);
      }
    }
  }

  // Walking surface around a pedestrian: sidewalks are 0.22 m above the road, and crosswalk tracks start and end
  // with 2 m of sidewalk (the rig steps down and up the curbs)
  const SIDEWALK_Y = 0.22;
  const CROSSWALK_Y = 0.012;
  function pedGround(p, x, z) {
    const h = terrainHeight(x, z); // (js/terrain.js)
    if (!p.node) return h + SIDEWALK_Y;
    const t = (x - p.ax) * p.ux + (z - p.az) * p.uz;
    return h + (t > 2 && t < p.len - 2 ? CROSSWALK_Y : SIDEWALK_Y);
  }

  // Visible people (and hidden ones within footstep/turn range) advance their gait; only those the camera may see
  // solve their bone transforms and are drawn, the far ones with the light LOD. Walkers also begin turning towards
  // the next leg of their route over its last metre so the body rounds corners instead of swinging about on the spot.
  let animFrame = 0;
  function renderPed(p, dt) {
    const draw = !hasView || visible(p.x, p.z, 7);
    // the dead fall as in a dive and stay down (prone from 0.72 s to 1.15 s of it)
    const diveTime = p.dead ? Math.min(clock - p.diveStart, 0.9) : clock - p.diveStart;
    const diving = diveTime < PEDESTRIAN_DIVE_DURATION;
    const dx = p.x - focusX, dz = p.z - focusZ;
    const distSq = dx * dx + dz * dz;
    if (!draw && !diving && distSq > 2500) {
      p.rig.placed = false;
      return;
    }
    if (draw && castCandidates) castCandidates.push({ p, d2: distSq });
    const partner = p.conversation && mateOf(p) ? _mate : null;
    const sideStep = p.dodgeTarget - p.dodge;
    let fx = p.ux * p.dir, fz = p.uz * p.dir;
    const ahead = p.dir > 0 ? p.len - p.t : p.t, leg = p.nextRoute?.[p.nextLeg];
    if (leg && ahead < 1 && p.v >= 0.3) {
      const nx = leg.track.ux * leg.dir, nz = leg.track.uz * leg.dir;
      if (fx * nx + fz * nz >= -0.9) {
        const w = 0.5 * (1 - ahead);
        fx += (nx - fx) * w;
        fz += (nz - fz) * w;
      }
    }
    const heading = diving ? p.diveHeading : clock < p.talkUntil ? Math.atan2(p.talkX - p.x, p.talkZ - p.z)
      : partner ? Math.atan2(partner.x - p.x, partner.z - p.z) + p.chatYaw
      : Math.abs(sideStep) > 0.01 ? Math.atan2(p.uz * Math.sign(sideStep), -p.ux * Math.sign(sideStep))
      : p.wait && !p.wait.crossing && p.v < 0.3 ? Math.atan2(fx, fz) + p.wait.yaw
      : Math.atan2(fx, fz);
    if (p.actor) {
      // a cast member plays them (js/people.js): the procedural figure stands down
      p.rig.placed = false;
      if (!draw) { castHook.cast.drop(p); return; }
      castHook.cast.posePed(p, pedGround(p, p.x, p.z), heading, dt, { dead: p.dead, talking: clock < p.talkUntil || !!partner, scared: clock < (p.fleeUntil || 0) });
      return;
    }
    // Animation LOD: the rig (footsteps, IK, the bones) steps every frame within 30 m, every second frame to 60 m and every
    // fourth beyond, with the skipped frames' time (people are staggered over the frames, so the cost is spread). Divers and
    // the falling dead keep the full rate
    p.animDt = (p.animDt || 0) + dt;
    const every = diving || distSq < 900 ? 1 : distSq < 3600 ? 2 : 4;
    if (every > 1 && p.rig.placed && (animFrame + p.index) % every !== 0) {
      if (draw) pedCrowd.add(p.rig, Math.sqrt(distSq));
      return;
    }
    const adt = p.animDt;
    p.animDt = 0;
    // social poses: talking with the others, a phone, leaning; a glance at the player passing close
    const rig = p.rig, still = p.v < 0.3 && !diving && !(p.chatT === p.chatT && Math.abs(p.chatT - p.t) > 0.3);
    rig.wantTalk = partner && still ? 1 : 0;
    rig.wantPhone = p.activity === 'phone' && still ? 1 : 0;
    rig.wantLean = p.activity === 'lean' && still ? 1 : 0;
    rig.sweep = p.conversation && p.conversation.members.length > 2 ? 0.55 : 0.3;
    rig.wantLook = 0;
    rig.wantHands = !p.dead && clock < (p.cowerUntil || 0) ? 1 : 0;
    const habit = p.wait && !p.wait.crossing && still ? p.wait.habit : null;
    if (habit === 'phone') rig.wantPhone = 1;
    if (habit === 'look') {
      // up the road for traffic, and about
      rig.wantLook = 1;
      rig.lookAt = Math.sin(clock * 0.55 + p.wait.phase) * 0.9;
    } else if (partner) {
      rig.wantLook = 1;
      rig.lookAt = -p.chatYaw * 0.9; // the head back towards them
    } else if (p.glancer && distSq < 36 && !p.activity && clock >= p.fleeUntil) {
      const rel = Math.atan2(focusX - p.x, focusZ - p.z) - rig.yaw;
      const w = Math.atan2(Math.sin(rel), Math.cos(rel));
      if (Math.abs(w) < 2) { rig.wantLook = 1; rig.lookAt = clamp(w, -1.1, 1.1); }
    }
    rig.update(adt, p.x, p.z, heading, pedGround, p, 0, draw, diving ? diveTime : -1);
    if (!draw) return;
    pedCrowd.add(p.rig, Math.sqrt(distSq));
  }

  // Personal space: people closer than SPACE to someone step sideways (across their footpath) away from them, and ease
  // back once clear, so a crowd spreads out instead of bunching into one another (waiting at a kerb too)
  const SPACE = 1.7;
  const BODY_SPACE = 1.4; // a prone body is about 1.4 m long
  const spaceGrid = new Map();
  const cellKey = (cx, cz) => (cx * 73856093) ^ (cz * 19349663);
  function spread() {
    spaceGrid.clear();
    const R = 90 * 90;
    for (const p of peds) {
      if (!p.placed) continue; // bodies stay in the grid: the living step round them
      if ((p.x - focusX) ** 2 + (p.z - focusZ) ** 2 > R) { p.sepWant = 0; continue; }
      const k = cellKey(Math.floor(p.x / 2), Math.floor(p.z / 2));
      let cell = spaceGrid.get(k);
      if (!cell) spaceGrid.set(k, (cell = []));
      cell.push(p);
    }
    for (const p of peds) {
      if (!p.placed || p.dead || (p.x - focusX) ** 2 + (p.z - focusZ) ** 2 > R) continue;
      if (p.wait || (p.node && p.waiting)) { p.sepWant = 0; continue; }
      let push = 0;
      p.round = false;
      p.pace = 1;
      const cx = Math.floor(p.x / 2), cz = Math.floor(p.z / 2);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const cell = spaceGrid.get(cellKey(cx + i, cz + j));
          if (!cell) continue;
          for (const q of cell) {
            if (q === p || (p.conversation && p.conversation === q.conversation)) continue;
            const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
            // walking up to a bunch: go round it, starting before reaching the person
            if (q.wait && !p.node && d < 2.6 && (dx * p.ux + dz * p.uz) * p.dir > -0.3) {
              const across = dx * p.uz - dz * p.ux;
              if (Math.abs(across) < 0.75) {
                push -= Math.sign(across || 1) * (0.75 - Math.abs(across)) * 2;
                p.round = true;
              }
              continue;
            }
            if (d >= (q.dead ? BODY_SPACE : SPACE) || d < 1e-4) continue;
            // which side of p (across its track) q is on: step the other way, harder the closer they are
            const across = dx * p.uz - dz * p.ux;
            // nobody walks on somebody's heels: they hang back a little
            if (!p.node && q.v > 0.3 && (q.ux * q.dir) * (p.ux * p.dir) + (q.uz * q.dir) * (p.uz * p.dir) > 0.7 && (dx * p.ux + dz * p.uz) * p.dir > 0.3 && Math.abs(across) < 0.8) p.pace = Math.min(p.pace, 0.7);
            push -= Math.sign(across || (p.index - q.index)) * ((q.dead ? BODY_SPACE : SPACE) - d);
          }
        }
      }
      const most = p.round ? 1.5 : 1.0;
      p.sepWant = clamp(push === 0 ? p.sepWant * 0.985 : p.sepWant + push * 0.35, -most, most);
      // ...but never off the footpath into the road, nor into a wall or a doorway (looked at three times a second)
      if (!p.node && Math.abs(p.sepWant) > 0.15) {
        if (clock >= (p.sideCheck || 0)) {
          p.sideCheck = clock + 0.33;
          p.sideMax = most;
          const dir = Math.sign(p.sepWant);
          for (let off = 0.4; off <= most + 0.01; off += 0.3) {
            const side = p.lineCur + dir * off, x = p.ax + p.ux * p.t + p.uz * side, z = p.az + p.uz * p.t - p.ux * side;
            if (!blockAt(x + p.uz * dir * 0.3, z - p.ux * dir * 0.3) || !network.walkable(x - 0.35, x + 0.35, z - 0.35, z + 0.35)) { p.sideMax = Math.max(0, off - 0.35); break; }
          }
          p.sideDir = dir;
        }
        if (p.sideDir === Math.sign(p.sepWant) && Math.abs(p.sepWant) > p.sideMax) p.sepWant = p.sideDir * p.sideMax;
      }
    }
  }
  let castCandidates = null, lastCandidates = null;
  function update(dt, elapsed, x, z, jump, view, activeMode) {
    dt = Math.min(Math.max(dt, 1e-4), 0.1); // the rig clamps the same way: a frame hitch must not make walkers lurch
    clock = elapsed;
    focusX = x;
    focusZ = z;
    hasView = view;
    pedRange = player.active && (activeMode === 'car' || activeMode === 'cyclist') && player.entity.position.y > -1
      ? Math.sqrt(player.vx * player.vx + player.vz * player.vz) * PED_LOOKAHEAD + player.halfL + 6 : 0;

    for (const n of walkedNodes) n.walkers.length = 0;
    walkedNodes.length = 0;
    const pedLimit = Math.max(8, Math.ceil(NUM_PEDS * Q.density));
    let pedBudget = jump ? NUM_PEDS : 6;
    // one person to a block: no more spawns once there are that many, and one too many out of sight goes
    const blockCap = density && density.pedBlocks ? Math.max(12, Math.round(density.pedBlocks * PEDS_PER_BLOCK * Math.min(1, Q.density))) : Infinity;
    let out = 0;
    for (let i = 0; i < NUM_PEDS; i++) if (peds[i].placed && !peds[i].dead) out++;
    if (out > blockCap) {
      for (let i = 0; i < NUM_PEDS; i++) {
        const p = peds[i];
        if (!p.placed || p.dead || p.actor || p.conversation || p.wait) continue;
        const dx = p.x - focusX, dz = p.z - focusZ;
        if (dx * dx + dz * dz < 3600 || (hasView && visible(p.x, p.z, 2))) continue;
        p.placed = false;
        out--;
        break;
      }
    }
    const keepRadius = jump ? NEAR_RADIUS : PED_RADIUS;
    const keepRadiusSq = keepRadius * keepRadius;
    for (let scanned = 0; scanned < NUM_PEDS && pedBudget > 0; scanned++) {
      const p = peds[pedCursor];
      const pi = pedCursor;
      pedCursor = (pedCursor + 1) % NUM_PEDS;
      if (pi >= pedLimit) continue; // governor: fewer people (Q.density)
      if (p.placed) {
        const dx = p.x - focusX, dz = p.z - focusZ;
        if (dx * dx + dz * dz <= keepRadiusSq) continue;
      }
      pedBudget--;
      if (p.placed && !p.dead) out--; // (being moved on)
      if (out >= blockCap) { p.placed = false; continue; }
      if (spawnPed(p, jump ? 0 : 60, jump ? NEAR_RADIUS : 300, !jump)) out++;
    }
    for (let i = 0; i < NUM_PEDS; i++) {
      const p = peds[i];
      if (p.placed) avoidPlayer(p);
      if (p.dead && p.upAt && clock > p.upAt) { p.upAt = 0; p.dead = false; p.diveStart = -Infinity; if (p.placed) scare(p.upX, p.upZ, Math.hypot(p.x - p.upX, p.z - p.upZ) + 0.1); } // (only knocked down)
      // bodies are cleared away after a while, but only out of sight and not close behind the camera
      if (p.dead && clock - p.diveStart > 45 && hasView && (p.x - focusX) ** 2 + (p.z - focusZ) ** 2 > 900 && !visible(p.x, p.z, 7)) { p.placed = false; p.dead = false; }
    }
    meet(dt);
    spread();
    crossing.update(clock, nearSignals, focusX, focusZ, jump, hasView);
    gatherCurbs();
    // the cast: last frame's visible people decide who gets a cast member this frame
    const cast = castHook.cast;
    if (cast && lastCandidates) cast.assign(lastCandidates);
    castCandidates = cast ? [] : null;
    pedCrowd.begin();
    animFrame++;
    for (let i = 0; i < NUM_PEDS; i++) {
      const p = peds[i];
      if (i >= pedLimit) p.placed = false;
      if (!p.placed) { if (p.actor) cast?.drop(p); continue; }
      walk(p, dt);
      // held by a street conversation (js/street-talk.js): a cast actor plays them, so the procedural figure isn't drawn
      if (p.held) { p.rig.placed = false; continue; }
      renderPed(p, dt);
    }
    pedCrowd.end();
    lastCandidates = castCandidates;
  }

  // --- The player's game (js/gameplay.js) --------------------------------------------------------------------------
  function leaveConversation(p) {
    crossing.leave(p); // (and their place at a kerb: shot, scared or spoken to)
    p.activity = null;
    p.activityUntil = 0;
    if (p.conversation) endConversation(p.conversation);
  }
  /** p is shot (or run down): crumples where they stand, leaning at most 0.6 rad from the way they face towards
   *  away from (fromX, fromZ), so no turn comes first, and stays down */
  function kill(p, fromX, fromZ) {
    if (p.dead) { p.upAt = 0; return; }
    p.upAt = 0;
    leaveConversation(p);
    p.dead = true;
    p.v = 0;
    p.diveStart = clock;
    const yaw = p.rig.yaw || 0, away = Math.atan2(p.x - fromX, p.z - fromZ) - yaw;
    p.diveHeading = yaw + clamp(away - Math.round(away / (Math.PI * 2)) * Math.PI * 2, -0.6, 0.6);
  }
  /** p is thrown to the ground by a blast, and gets up and runs `secs` later (js/gameplay.js explode) */
  function floorPed(p, fromX, fromZ, secs = 3) {
    if (p.dead) return;
    kill(p, fromX, fromZ);
    p.upAt = clock + secs; p.upX = fromX; p.upZ = fromZ;
  }
  /**
   * A moving car (centre x, z; heading yaw, 0 = +z; signed speed m/s; half width/length; dt) that reaches a living
   * pedestrian above HIT_SPEED knocks them down with kill(); returns how many. Reads last frame's spaceGrid, and covers the
   * ground the car crossed this frame (capped) so a hitch can't carry it through someone. Slower cars are left to the
   * walkers' own avoidance. A body is dead and skipped, so one car can't kill the same person twice.
   */
  const HIT_SPEED = 3, HIT_RADIUS = 0.3;
  let hitListener = null;
  function carContact(x, z, yaw, speed, halfW, halfL, dt, driven = false) {
    if (Math.abs(speed) < HIT_SPEED || (x - focusX) ** 2 + (z - focusZ) ** 2 > 8100) return 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), sweep = Math.min(Math.abs(speed) * dt, 4);
    const reach = Math.hypot(halfW, halfL) + sweep + HIT_RADIUS;
    const lo = -halfL - HIT_RADIUS - (speed > 0 ? sweep : 0), hi = halfL + HIT_RADIUS + (speed < 0 ? sweep : 0);
    const wide = halfW + HIT_RADIUS;
    let hits = 0;
    for (let cx = Math.floor((x - reach) / 2), cx1 = Math.floor((x + reach) / 2); cx <= cx1; cx++) {
      for (let cz = Math.floor((z - reach) / 2), cz1 = Math.floor((z + reach) / 2); cz <= cz1; cz++) {
        const cell = spaceGrid.get(cellKey(cx, cz));
        if (!cell) continue;
        for (const q of cell) {
          if (q.dead || !q.placed) continue;
          const dx = q.x - x, dz = q.z - z, along = dx * fx + dz * fz, side = dx * fz - dz * fx;
          if (side > wide || side < -wide || along < lo || along > hi) continue;
          const dir = speed > 0 ? 1 : -1;
          kill(q, q.x - fx * dir, q.z - fz * dir); // knocked the way the car goes
          hits++;
          if (hitListener) hitListener(q, driven, Math.abs(speed));
        }
      }
    }
    return hits;
  }
  /** Everyone within r of (x, z) runs off along their footpath, away from it */
  function scare(x, z, r, secs = 9) {
    const r2 = r * r;
    for (const p of peds) {
      if (!p.placed || p.dead) continue;
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz > r2) continue;
      leaveConversation(p);
      // turn to look at the noise first (a beat), then run; a second alarm while running just keeps them going
      const startled = clock >= p.fleeUntil;
      p.talkUntil = startled ? clock + 0.35 + Math.random() * 0.55 : 0;
      p.talkX = x;
      p.talkZ = z;
      p.pause = 0;
      // on a crosswalk's road run for the nearer end (at its kerbs they keep their way: walk() still holds them at a red)
      const onRoad = p.node && p.t > 2 && p.t < p.len - 2;
      const dir = p.node ? (onRoad ? (p.t < p.len * 0.5 ? -1 : 1) : p.dir) : dx * p.ux + dz * p.uz >= 0 ? 1 : -1;
      if (dir !== p.dir) { p.dir = dir; p.nextRoute = null; p.nextLeg = 0; }
      p.fleeUntil = Math.max(p.talkUntil, clock) + secs * (0.7 + Math.random() * 0.6);
      p.fleeSpeed = 3.6 + Math.random() * 1.6;
    }
  }
  /** p stops and turns to face (x, z) for secs */
  function talk(p, x, z, secs) {
    if (p.dead) return;
    leaveConversation(p);
    p.talkUntil = clock + secs;
    p.talkX = x;
    p.talkZ = z;
  }

  /** Debug: the nearest walkers to (x, z) on one footpath stop to chat (n = 2 or 3), or one stands at a phone/leans */
  function nearestOnFootpath(x, z, exclude = []) {
    let best = null, bd = Infinity;
    for (const p of peds) {
      if (!p.placed || p.dead || p.node || !p.route?.edge || p.actor || exclude.includes(p)) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function forceChat(x, z, n = 2) {
    const first = nearestOnFootpath(x, z);
    if (!first) return null;
    leaveConversation(first);
    first.t = clamp(first.t, 6, first.len - 6);
    const members = [first];
    for (let k = 1; k < n; k++) {
      const q = nearestOnFootpath(x, z, members);
      if (!q) break;
      leaveConversation(q);
      Object.assign(q, { ax: first.ax, az: first.az, ux: first.ux, uz: first.uz, len: first.len, node: null, side: first.side, line: first.line, route: first.route });
      q.t = first.t + k * 1.8 * (k % 2 ? 1 : -1);
      q.dir = -first.dir;
      members.push(q);
    }
    startChat(members, 20);
    for (const m of members) { m.x = m.ax + m.ux * m.t + m.uz * m.lineCur; m.z = m.az + m.uz * m.t - m.ux * m.lineCur; m.rig.placed = false; }
    return members;
  }
  function forceActivity(x, z, kind = 'phone', exclude = []) {
    const p = nearestOnFootpath(x, z, exclude);
    if (!p) return null;
    leaveConversation(p);
    p.activity = kind;
    p.activityUntil = clock + 60;
    p.v = 0;
    return p;
  }

  peds.crossing = crossing; // (for tests: traffic.js hands on `peds`)

  return {
    peds, meshes: pedCrowd.meshes, update, kill, floorPed, scare, talk, carContact, setHitListener: (fn) => { hitListener = fn; },
    /** fn(ped) runs each time a pedestrian is placed afresh (js/ped-brains.js gives it a type) */
    setSpawnListener: (fn) => { spawnListener = fn; },
    get clock() { return clock; },
    /** fn(line, ped) is called when the player stands near a chat and might overhear it */
    setOverheardListener: (fn) => { overheardListener = fn; },
    debug: { forceChat, forceActivity, crossing }
  };
}

export { createPedestrianSystem };
