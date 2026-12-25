// Bunches of people waiting at the signals' crosswalks: they stand a few rows deep behind the kerb, facing the road
// (some on a phone or looking about), and set off together on the WALK. No extra people: walkers already in the crowd
// are moved to the corners near the player where nobody can see it happen, and those who walk up to a busy kerb take a
// place in the bunch. js/pedestrian-system.js still moves everyone; this only says where they stand and when.
//
// A crosswalk track (js/pedestrian-routes.js) starts 2 m behind one kerb and ends 2 m behind the other. `s` is metres
// along a walker's way over (the kerb is at s = 2), and a lateral is measured from the middle of the crosswalk.
const FRONT = 1.6;          // s of the front row: 0.4 m behind the kerb's edge
const ROW = 0.95, COL = 1.1; // (an arm's length apart: they stood shoulder to shoulder in one clump)
const COLS = [0, -1, 1, -2, 2];
const ROWS = 4;
const CLEAR = 0.85;         // m, nobody's place nearer than this to another's (nor to anyone standing there)
const NEED = 0.48;          // m between two people stepping out
const SHARE = 0.14;         // of everyone about, no more than this in bunches
const CORNERS = 3;          // busy intersections round the player at once
const CORNER_RANGE = 150;   // m
const UNSEEN = 70;          // m: beyond this a person moved to (or from) a corner is too small to be noticed
const EVERY = 0.5;          // s between recruiting rounds
const MAX_MOVES = 8;        // people moved a round

function createCrossingCrowd({ peds, routes, walkOn, visible, onSidewalk, walkable, maxWaiting }) {
  const corners = new Map();   // node -> its crosswalk ends
  const over = new Map();      // node -> who is on its crosswalks' tracks this frame
  let busy = [];
  let next = 0, clock = 0, count = 0, cap = maxWaiting;
  const stats = { ms: 0, updates: 0 };

  // The places behind one end of a crosswalk (dir 1: from its start; -1: from its far end), front row first
  function endsOf(node) {
    let ends = corners.get(node);
    if (ends) return ends;
    corners.set(node, (ends = []));
    const seen = new Set();
    for (const track of routes.across(node)) {
      if (seen.has(track.side)) continue; // (two walking lines, one crosswalk)
      seen.add(track.side);
      for (const dir of [1, -1]) {
        const slots = [];
        for (let row = 0; row < ROWS; row++) {
          for (const col of COLS) {
            const s = FRONT - row * ROW + (Math.random() - 0.5) * 0.14 - (row ? 0 : 0.06);
            const lat = col * COL + (row % 2 ? 0.2 : 0) + (Math.random() - 0.5) * 0.1;
            const t = dir > 0 ? s : track.len - s;
            const x = track.ax + track.ux * t + track.uz * (lat - track.line);
            const z = track.az + track.uz * t - track.ux * (lat - track.line);
            if (!onSidewalk(x, z) || !walkable(x - 0.25, x + 0.25, z - 0.25, z + 0.25)) continue;
            slots.push({ s, lat, x, z, row, by: null });
          }
        }
        if (slots.length) ends.push({ node, track, side: track.side, dir, slots, want: 0, have: 0 });
      }
    }
    return ends;
  }

  const bunchSize = () => 1 + Math.floor(Math.random() * 4);

  function leave(p) {
    const w = p.wait;
    if (!w) return;
    p.wait = null;
    count--;
    if (w.slot.by === p) { w.slot.by = null; w.end.have--; }
  }

  // Is the place free of other bunches' places, and of anyone standing about there?
  function free(slot, p) {
    if (slot.by) return false;
    for (const node of busy) {
      for (const end of endsOf(node)) {
        for (const o of end.slots) {
          if (o.by && o !== slot && (o.x - slot.x) ** 2 + (o.z - slot.z) ** 2 < CLEAR * CLEAR) return false;
        }
      }
    }
    for (const q of peds) {
      if (q !== p && q.placed && !q.wait && (q.x - slot.x) ** 2 + (q.z - slot.z) ** 2 < CLEAR * CLEAR) return false;
    }
    return true;
  }

  function take(p, end, slot) {
    slot.by = p;
    end.have++;
    count++;
    p.wait = {
      end, slot, s: slot.s, lat: slot.lat,
      // set off together, but not as one: the front first
      delay: 0.15 + slot.row * 0.12 + Math.random() * 0.5,
      yaw: (Math.random() - 0.5) * 0.5,
      habit: Math.random() < 0.2 ? 'phone' : Math.random() < 0.3 ? 'look' : null,
      phase: Math.random() * 6.28,
      crossing: false
    };
  }

  const usable = (p) => p.placed && !p.dead && !p.wait && !p.actor && !p.held && !p.conversation && !p.dodge && !p.dodgeTarget &&
    clock >= p.fleeUntil && clock >= p.talkUntil && clock >= (p.cowerUntil || 0) && clock >= p.avoidUntil;

  // A walker who has just come to the back of a busy kerb takes a free place further on
  function join(p) {
    const s = p.dir > 0 ? p.t : p.len - p.t;
    if (s > FRONT + 0.01 || !busy.includes(p.node) || count >= cap) return;
    const end = endsOf(p.node).find((e) => e.side === p.side && e.dir === p.dir);
    if (!end || walkOn(p.side) || end.have >= Math.max(2, end.want)) return; // (no more than a few to a kerb)
    if (p.cameOver === p.node && p.cameSide === p.side && clock < p.cameUntil) return; // (not straight back again)
    for (const slot of end.slots) {
      if (slot.s < s - 0.1 || !free(slot, p)) continue;
      // the walking line becomes the track of this end: same crosswalk, the person keeps where they are
      const lat = p.line + p.lineCur + p.sep + p.dodge;
      Object.assign(p, end.track);
      p.route = end.track;
      p.lineCur = lat - end.track.line;
      p.sep = p.sepWant = 0;
      p.nextRoute = null;
      p.nextLeg = 0;
      take(p, end, slot);
      return;
    }
  }

  // Moves someone nobody is looking at to a place at a kerb
  function move(p, end, slot) {
    const { track, dir } = end;
    Object.assign(p, track);
    p.route = track;
    p.dir = dir;
    p.t = dir > 0 ? slot.s : track.len - slot.s;
    p.lineCur = slot.lat - track.line;
    p.sep = p.sepWant = p.dodge = p.dodgeTarget = 0;
    p.x = slot.x;
    p.z = slot.z;
    p.v = 0;
    p.pause = 0;
    p.waiting = true;
    p.walkAt = -1;
    p.resumeDir = 0;
    p.nextRoute = null;
    p.nextLeg = 0;
    p.activity = null;
    p.activityUntil = 0;
    p.rig.placed = false;
    take(p, end, slot);
  }

  function recruit(nearSignals, fx, fz, jump, hasView) {
    const d2 = (n) => (n.x - fx) ** 2 + (n.z - fz) ** 2;
    busy = nearSignals.filter((n) => d2(n) < CORNER_RANGE * CORNER_RANGE).sort((a, b) => d2(a) - d2(b)).slice(0, CORNERS);
    // bunches at corners left behind break up (only where it can't be seen standing about)
    for (const p of peds) if (p.wait && !p.wait.crossing && !busy.includes(p.wait.end.node) && !walkOn(p.wait.end.side) && d2(p.wait.end.node) > CORNER_RANGE * CORNER_RANGE) leave(p);
    const unseen = (x, z) => jump || !hasView || (x - fx) ** 2 + (z - fz) ** 2 > UNSEEN * UNSEEN || !visible(x, z, 2);
    let moves = jump ? maxWaiting : MAX_MOVES, cursor = 0;
    let about = 0;
    for (const p of peds) if (p.placed) about++;
    cap = Math.min(maxWaiting, Math.round(about * SHARE));
    // nearest corner first, its ends taking turns so both sides of a road get people
    for (const node of busy) {
      const ends = endsOf(node).filter((e) => !walkOn(e.side));
      for (const e of ends) if (!e.want) e.want = bunchSize();
      for (let k = 0; k < 14 && moves > 0; k++) {
        for (const end of ends) {
          if (moves <= 0 || count >= cap) return;
          if (end.have > k || end.have >= end.want) continue;
          const slot = end.slots.find((o) => !o.by && unseen(o.x, o.z) && free(o, null));
          if (!slot) continue;
          let p = null;
          for (; cursor < peds.length && !p; cursor++) {
            const q = peds[cursor];
            // (from the footpaths further off, never from right by the player)
            if (usable(q) && !q.node && (q.x - fx) ** 2 + (q.z - fz) ** 2 > (jump ? 0 : 900) && unseen(q.x, q.z)) p = q;
          }
          if (!p) return;
          move(p, end, slot);
          moves--;
        }
      }
      // some of those walking about nearby head this way
      for (const p of peds) {
        if (usable(p) && !p.node && (p.index & 7) === 0 && (p.x - node.x) ** 2 + (p.z - node.z) ** 2 < 3600) {
          p.goalX = node.x;
          p.goalZ = node.z;
          p.goalTime = clock + 30;
        }
      }
    }
  }

  function update(now, nearSignals, fx, fz, jump, hasView) {
    const t0 = performance.now();
    clock = now;
    if (!api.enabled) { for (const p of peds) leave(p); busy = []; return; }
    for (const list of over.values()) list.length = 0;
    for (const p of peds) {
      if (!p.placed || !p.node || p.dead) continue; // (nobody queues behind a body)
      let list = over.get(p.node);
      if (!list) over.set(p.node, (list = []));
      list.push(p);
    }
    for (const p of peds) {
      const w = p.wait;
      if (w) {
        // over the road (or something else took them): back to walking about
        const s = p.dir > 0 ? p.t : p.len - p.t;
        const lost = !p.placed || p.dead || p.node !== w.end.node || p.dir !== w.end.dir || now < p.fleeUntil || now < p.avoidUntil || p.held;
        if (lost || s > p.len - 2.2) {
          if (!lost) { p.cameOver = w.end.node; p.cameSide = w.end.side; p.cameUntil = now + 45; }
          leave(p);
        } else if (s > FRONT + 0.5 && w.slot.by === p) {
          // stepped off: the place is free for the next bunch
          w.slot.by = null;
          w.end.have--;
          w.end.want = 0;
        }
      } else if (p.node && p.placed && usable(p)) {
        join(p);
      }
    }
    if (jump || now >= next) {
      next = now + EVERY;
      recruit(nearSignals, fx, fz, jump, hasView);
    }
    stats.ms += performance.now() - t0;
    stats.updates++;
  }

  // Where someone of a bunch walks across the road: their own side of the crosswalk (keep left), in the order they stood
  const crossLat = (p) => -p.dir * 0.56 + p.wait.slot.lat * 0.38;

  // How far p may walk over the crosswalk before running into someone going the same way ahead (or level, the one with the lower number)
  function room(p) {
    let free = Infinity;
    const s = p.dir > 0 ? p.t : p.len - p.t;
    const lat = p.line + p.lineCur;
    for (const q of over.get(p.node) || []) {
      if (q === p || q.node !== p.node || q.side !== p.side || q.dir !== p.dir) continue;
      const gap = (q.dir > 0 ? q.t : q.len - q.t) - s;
      const dl = Math.abs(q.line + q.lineCur - lat);
      if (dl >= NEED || gap < 0 || (gap < 0.02 && q.index > p.index)) continue;
      free = Math.min(free, Math.max(0, gap - Math.sqrt(NEED * NEED - dl * dl)));
    }
    return free;
  }

  const api = { enabled: true, update, leave, room, crossLat, stats, get count() { return count; }, get busy() { return busy; }, ends: endsOf };
  return api; // (enabled false: no bunches, for tests to compare with)
}

export { createCrossingCrowd };
