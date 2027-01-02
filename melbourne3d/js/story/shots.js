// js/story/shots.js: a short filmed scene from data: the camera is placed, people walk between marks and do things, lines are
// said, with no controls. A mission step switches it on with `shots: scene`, and the next step follows when the last shot ends.
//
// scene = { at: PLACE, turn: deg, time: 'midnight' (a sky preset of js/lighting.js), shots: [shot, ...] }        (shot.at, shot.turn override; `scene` may be a function)
// PLACE: anything a step's `at` takes ({ place: 'ID' }, { cross: [..] }, { x, z, y? }). Every [x, z] below is in metres from it
// (turned by `turn`), every height from the ground there (or from PLACE's own y, indoors).
// shot = {
//   seconds: at least this long (it also waits for its lines),
//   cam: { from: [x, y, z], look: [x, y, z], to?: [..], lookTo?: [..], fov?, close? }   (moves from -> to over the shot; close:
//          head and shoulders on whoever speaks while they do)
//   people: [{ who: 'Davo' | 'You', lean?: rad, id?: model, as?: key (a second unnamed one), at: [x, z], y?, path: [[x, z], ...], speed: m/s,
//              wait: s before setting off, face: deg | 'Name' | 'cam' | [x, z], anim, hold: 'cup' | ['cup', 'left'],
//              do: [[t, patch]] (change any of these t seconds in) }]     (someone listed with no `at` carries on from the shot before)
//   props: [{ key, kind (js/story/props.js), at: [x, y, z], turn: deg }]
//   lines: [[who, text, t?]]   said one after another (not before t)
//   bow: rad (in a person, head down; negative, up)
//   glow: 0xrrggbb (in a person: lit by a screen or a lamp of that colour)
//   hips (in a person): sitting with the hips that high; phone: the lines come down a phone; scene.end(api): tidy up
//   card: ['TITLE', 'small'] (a black card), html: an overlay, update(t, api, dt), enter(api)
// }
// api: world(x, y, z) -> Vector3, pos(who) -> Vector3, hand(who, left) -> Vector3, key(who), prop(key), cast, person(who) -> its state
import * as THREE from 'three/webgpu';
import { STORY_CAST } from '../people.js';
import { makeProp, giveProp, dropProps, stopPours } from './props.js';
import { dress } from './uniform.js';
import { clearSet, safeCamera, sees } from './clear-set.js';

// how each of them walks (js/people.js M2M_WALK; `walk` on a person in a shot says otherwise)
const WALKS = { Vince: 'formal', Marsh: 'formal', 'Little G': 'relaxed', Brayden: 'happy', Tess: 'female' };
// ways of standing while others talk, and of talking: by who it is, so no two beside each other move alike
const STAND = ['idle', 'm_idle_subtle', 'm_idle_listening', 'm_idle_a'];
const TALK = ['talk', 'm_idle_talking'];

const CSS = `
body.cutscene .gp-hp, body.cutscene .gp-shield, body.cutscene .gp-name, body.cutscene .gm-sub, body.cutscene #potato-hint, body.cutscene .gm-event, body.cutscene .mu-toast { display: none !important; }
body.cutscene .gm-cut.shot-line { background: rgba(10,10,14,.86); border: 1px solid rgba(255,255,255,.16); border-radius: 12px; box-sizing: border-box; height: auto; line-height: 1.35; }`;
// a soft fill on whoever is in a scene: their own colours glow a little (no light added: it costs nothing on Low)
const FILL = 0.2;
const lit = new Map(); // tint -> (material -> its lit copy)
function fill(root, on, tint = 0) {
  if (!root) return;
  root.traverse((o) => {
    if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
    if (!on) { if (o.userData.unlit) { o.material = o.userData.unlit; o.userData.unlit = null; } return; }
    if (o.userData.unlit || !o.material.map || !o.material.emissive) return;
    let by = lit.get(tint);
    if (!by) lit.set(tint, by = new WeakMap());
    let m = by.get(o.material);
    if (!m) { m = o.material.clone(); if (tint) m.emissive.setHex(tint); else m.emissive.setScalar(FILL); m.emissiveMap = o.material.map; m.emissiveIntensity = 1; by.set(o.material, m); }
    o.userData.unlit = o.material;
    o.material = m;
  });
}

export function createShots({ scene, cast, cameraSystem, controllerManager, voices, resolve, peds = () => null }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  const filled = new Set();
  let run = null;
  const el = (cls) => { const e = document.createElement('div'); e.className = cls; document.body.append(e); return e; };
  let elLine = null, elCard = null, elHtml = null;
  const state = new Map(); // who/as -> { x, z, y, h, patch, t }
  const props = new Map();
  const keyOf = (n) => (n === 'You' ? 'player' : `cut_${n}`);
  const R = (deg) => (deg * Math.PI) / 180;

  function world(x, y, z) {
    const c = Math.cos(run.turn), s = Math.sin(run.turn), o = run.origin;
    const wx = o.x + x * c + z * s, wz = o.z - x * s + z * c;
    return new THREE.Vector3(wx, (o.y ?? controllerManager.getGroundHeight(o.x, o.z, 'person')) + y, wz);
  }
  const groundAt = (x, z) => (run.origin.y ?? controllerManager.getGroundHeight(x, z, 'person'));

  const api = {
    cast,
    world,
    key: keyOf,
    time: () => run?.clock, // (s since the scene began: it doesn't start again with each shot)
    pos(n) { const q = state.get(n); return q ? new THREE.Vector3(q.x, q.y, q.z) : world(0, 0, 0); },
    hand(n, left = false) { const v = new THREE.Vector3(); return cast.handPos(keyOf(n), left, v) ? v : api.pos(n).add(new THREE.Vector3(0, 1, 0)); },
    prop: (k) => props.get(k) || null,
    person: (n) => state.get(n)
  };

  function play(data, done) {
    stop();
    if (!style.parentNode) document.head.append(style); // (only once a scene is played: without ?rat the page is untouched)
    const def = typeof data === 'function' ? data() : data;
    const names = new Set();
    for (const s of def.shots) for (const p of s.people || []) if (p.who !== 'You') names.add(p.id || STORY_CAST[p.who]);
    cast.preload([...names]);
    elLine ||= el('gm-cut shot-line');
    elCard ||= el('gm-black');
    elHtml ||= el('gm-shot-overlay');
    elHtml.style.cssText = 'position:fixed;inset:0;z-index:72;pointer-events:none;display:flex;align-items:center;justify-content:center';
    elLine.hidden = true;
    elCard.innerHTML = '<b></b>';
    elCard.classList.add('on'); // black until everyone has arrived
    document.body.classList.add('cinematic', 'cutscene');
    voices?.stopStory?.();
    run = { def, done, k: -1, t: 0, wait: 0, names: [...names], fov: cameraSystem.camera.fov, origin: resolve(def.at || { x: 0, z: 0 }), turn: R(def.turn || 0) };
    if (def.time) { run.timeWas = window.__city?.timeId?.() || 'golden'; window.__city?.selectTime?.(def.time); }
    voices?.preload?.(def.shots.flatMap((s) => (s.lines || []).map((l) => l[1])).slice(0, 4));
  }

  // where this scene puts people and its camera, over all its shots: nothing on wheels may stand there (js/story/clear-set.js)
  function makeRoom() {
    const set = [], was = { origin: run.origin, turn: run.turn };
    let marks = new Map(), centre = null;
    for (const s of run.def.shots) {
      run.origin = resolve(s.at || run.def.at || { x: 0, z: 0 });
      run.turn = R(s.turn ?? run.def.turn ?? 0);
      const at = (p) => world(p[0], 0, p[1]), seg = (a, b, r) => set.push({ a, b, r });
      centre ||= at([0, 0]);
      const here = new Map();
      for (const p of s.people || []) {
        const n = p.as || p.who, pts = p.at ? [at(p.at)] : [...(marks.get(n) || [at([0, 0])])].slice(-1);
        for (const path of [p.path, ...(p.do || []).map((d) => d[1].path)]) for (const q of path || []) pts.push(at(q));
        pts.forEach((q, i) => seg(pts[Math.max(0, i - 1)], q, 0.6));
        here.set(n, pts);
      }
      marks = here;
      for (const p of s.props || []) { const q = at([p.at[0], p.at[2]]); seg(q, q, 0.4); }
      if (!s.cam) continue;
      const from = at([s.cam.from[0], s.cam.from[2]]), to = s.cam.to ? at([s.cam.to[0], s.cam.to[2]]) : from;
      seg(from, to, 0.6);
      for (const pts of here.values()) for (const q of pts) { seg(from, q, 0.3); seg(to, q, 0.3); }
    }
    Object.assign(run, was);
    return clearSet(set, centre || world(0, 0, 0));
  }

  function enter(k) {
    stopPours();
    const s = run.def.shots[k];
    run.k = k; run.t = 0; run.said = 0; run.endedAt = -1; run.line = null; run.busy = false; run.gap = 0;
    run.origin = resolve(s.at || run.def.at || { x: 0, z: 0 });
    run.turn = R(s.turn ?? run.def.turn ?? 0);
    elLine.hidden = true;
    elHtml.innerHTML = s.html || '';
    elCard.innerHTML = '';
    if (s.card) { const b = document.createElement('b'), m = document.createElement('small'); b.textContent = s.card[0]; m.textContent = s.card[1] || ''; elCard.append(b, m); }
    elCard.classList.toggle('on', !!s.card);
    run.people = (s.people || []).map((p) => {
      const n = p.as || p.who;
      let q = state.get(n);
      if (!q || p.at) {
        const at = world(p.at?.[0] || 0, 0, p.at?.[1] || 0);
        state.set(n, q = { x: at.x, z: at.z, h: null });
        q.y = p.y !== undefined ? world(0, p.y, 0).y : groundAt(at.x, at.z);
      }
      q.cfg = { ...p }; q.path = [...(p.path || [])]; q.t = 0; q.done = 0;
      return { n, q };
    });
    // whoever isn't in this shot is put away, with whatever they held
    const here = new Set(run.people.map((p) => p.n));
    for (const n of state.keys()) if (!here.has(n)) { if (n !== 'You') cast.setActor(keyOf(n), null, null); state.delete(n); }
    const want = new Set();
    for (const p of s.props || []) {
      want.add(p.key);
      let o = props.get(p.key);
      if (!o) { props.set(p.key, o = makeProp(p.kind)); scene.add(o); }
      o.position.copy(world(p.at[0], p.at[1], p.at[2]));
      o.rotation.set(0, run.turn + R(p.turn || 0), 0);
    }
    for (const [key, o] of props) if (!want.has(key)) { o.removeFromParent(); props.delete(key); }
    s.enter?.(api);
  }

  function heading(q, face) {
    if (typeof face === 'number') return run.turn + R(face);
    const cam = cameraSystem.camera.position;
    const to = face === 'cam' ? cam : Array.isArray(face) ? world(face[0], 0, face[1]) : state.get(face) || cam;
    return Math.atan2(to.x - q.x, to.z - q.z);
  }

  function update(dt) {
    if (!run || run.held) return;
    if (run.k < 0) { // waiting for the people (12 s at most)
      run.wait += dt;
      if (run.wait < 12 && run.names.some((id) => !cast.isLoaded(id))) return;
      if (controllerManager.activeMode === 'car') window.__city?.gameplay?.leaveCarNow?.();
      run.room = makeRoom();
      enter(0);
    }
    const s = run.def.shots[run.k];
    run.t += dt;
    run.clock = (run.clock || 0) + dt;
    const time = s.time || run.def.time;
    // (and once more shortly after: a room just left puts back the light it found, under the same name)
    if (time && (window.__city?.timeId?.() !== time || (run.relit !== run.k && run.t > 0.4))) { window.__city?.selectTime?.(time); if (run.t > 0.4) run.relit = run.k; }
    for (const q of peds() || []) if (q.placed && !q.dead && Math.hypot(q.x - run.origin.x, q.z - run.origin.z) < 14) q.placed = false;
    // the lines, one after another
    const lines = s.lines || [];
    if (run.line && !run.busy) { run.gap += dt; }
    if (run.line && run.busy && !voices?.pendingStory) { run.lineT += dt; if (run.lineT > run.dur * 1.5 + 1.5) run.busy = false; }
    if (run.said < lines.length && !run.busy && (!run.line || run.gap > 0.3) && run.t >= (lines[run.said][2] ?? 0.3)) {
      const [who, text] = lines[run.said++];
      const line = run.line = { who, text, k: run.said };
      run.busy = true; run.gap = 0; run.lineT = 0;
      const said = voices?.sayText(text, { subtitle: false, who, phone: !!s.phone, onEnd: () => { if (run?.line === line) run.busy = false; } });
      run.dur = said ? said.duration * (said.speech ? 1.3 : 1) : 0.8 + text.length / 14;
      if (!said) run.busy = false, run.gap = -run.dur;
      elLine.innerHTML = '';
      const b = document.createElement('b'), t = document.createElement('span');
      b.textContent = who; t.textContent = text;
      elLine.append(b, t);
      elLine.hidden = false;
    }
    if (run.line && !run.busy && run.gap > 1.2 && run.said >= lines.length) elLine.hidden = true;
    // the people
    let playerIn = false;
    for (const { n, q } of run.people) {
      q.t += dt;
      const c = q.cfg;
      q.leanK = (q.leanK || 0) + ((c.lean || 0) - (q.leanK || 0)) * (1 - Math.exp(-dt * 3));
      while (c.do && q.done < c.do.length && q.t >= c.do[q.done][0]) { const patch = c.do[q.done++][1]; Object.assign(c, patch); if (patch.path) q.path = [...patch.path]; if (patch.at) { const w = world(patch.at[0], 0, patch.at[1]); q.x = w.x; q.z = w.z; } }
      let speed = 0, h = null;
      if (q.path.length && q.t >= (c.wait || 0)) {
        const to = world(q.path[0][0], 0, q.path[0][1]), dx = to.x - q.x, dz = to.z - q.z, d = Math.hypot(dx, dz), v = c.speed || 1.3, step = v * dt;
        if (d <= step) { q.x = to.x; q.z = to.z; q.path.shift(); if (!q.path.length && c.loop) q.path = [...c.loop]; } else { q.x += (dx / d) * step; q.z += (dz / d) * step; }
        speed = v; if (!c.back) h = Math.atan2(dx, dz); // (back: stepping away still facing `face`)
        if (c.y === undefined) q.y = groundAt(q.x, q.z);
      }
      if (c.y !== undefined) q.y = world(0, c.y, 0).y;
      if (c.yAt) q.y = c.yAt(q.x, q.z);
      const want = h ?? (c.face !== undefined ? heading(q, c.face) : q.h ?? run.turn);
      // a big turn on the spot is stepped round (a turn clip while the heading follows), not spun
      const off = q.h === null ? 0 : Math.atan2(Math.sin(want - q.h), Math.cos(want - q.h));
      if (!q.turn && !speed && c.hips === undefined && !c.anim && Math.abs(off) > 0.9 && cast.hasClip?.(keyOf(n), 'm_turn_left_90'))
        q.turn = { from: q.h, by: off, t: 0, dur: Math.abs(off) > 2.4 ? 1.7 : 1.15, clip: `m_turn_${off > 0 ? 'left' : 'right'}_${Math.abs(off) > 2.4 ? 180 : 90}` };
      if (q.turn && speed) q.turn = null;
      if (q.turn) {
        q.turn.t += dt;
        const k = Math.min(1, q.turn.t / q.turn.dur);
        q.h = q.turn.from + q.turn.by * k * k * (3 - 2 * k);
      } else q.h = q.h === null ? want : q.h + off * Math.min(1, dt * 7);
      const talking = run.line?.who === n && run.busy;
      const nth = [...String(n)].reduce((s, ch) => s + ch.charCodeAt(0), 0);
      let anim = q.turn?.clip || c.anim || (c.reach || c.act ? (talking ? 'talk' : 'idle') : talking ? TALK[nth % TALK.length] : STAND[nth % STAND.length]); // (reaches and actions were set up over the plain two)
      if (anim === 'sit' && c.hips !== undefined && cast.hasClip?.(n === 'You' ? 'player' : keyOf(n), 'm_sitting_idle')) anim = talking ? 'm_sitting_talking' : 'm_sitting_idle';
      const reach = c.reach ? c.reach(q.t, api) : null;
      const pose = { x: q.x, y: q.y, z: q.z, heading: q.h, reach: reach ? [].concat(reach) : undefined };
      if (c.hips !== undefined) { pose.hips = true; pose.y = world(0, c.hips, 0).y; } // (sitting: where the hips go)
      if (speed) { pose.speed = speed; pose.walk = c.walk ?? WALKS[n]; }
      if (q.turn) { pose.rate = (/left_180/.test(q.turn.clip) ? 2.48 : /right_180/.test(q.turn.clip) ? 3.97 : 1.98) / q.turn.dur; if (q.turn.t >= q.turn.dur) q.turn = null; }
      if (c.tilt) pose.tilt = c.tilt; // (js/people.js tiltHead)
      if (c.upright !== undefined) pose.upright = c.upright; // (sat back in a car seat: js/people.js sitUp)
      // a motion-captured action (js/acts.js): { name, at (s into the shot it starts), ... }, or (t, api) => the request
      if (c.act) pose.act = typeof c.act === 'function' ? c.act(q.t, api) : { ...c.act, t: q.t - (c.act.at || 0) };
      const actor = cast.actor(keyOf(n));
      if (actor && (c.uniform || /^ara:(sgt|cons)/.test(c.id || STORY_CAST[c.who] || ''))) dress(actor);
      if (actor) actor.inScene = true;
      if (actor?.root) { fill(actor.root, true, c.glow); filled.add(actor.root); }
      if (n === 'You') { playerIn = true; cast.setPlayerPose({ ...pose, anim, speed: speed || undefined }); } else cast.setActor(keyOf(n), c.id || STORY_CAST[c.who], pose, anim);
      const hands = { right: null, left: null };
      if (c.hold) for (const [kind, side] of Array.isArray(c.hold[0]) ? c.hold : [Array.isArray(c.hold) ? c.hold : [c.hold, 'right']]) hands[side || 'right'] = kind;
      for (const side of ['right', 'left']) giveProp(keyOf(n), hands[side], side);
    }
    if (!playerIn) { const o = run.origin; cast.setPlayerPose({ x: o.x, y: (o.y ?? 0) - 60, z: o.z, heading: 0, anim: 'idle' }); } // (not in this shot)
    // the player is only drawn on foot: out of any car they are still in, or have just got back into
    if (playerIn && controllerManager.activeMode === 'car') window.__city?.gameplay?.leaveCarNow?.();
    // heads to whoever speaks
    const sp = run.busy ? run.line?.who : null;
    const other = run.people.find((p) => p.n !== sp);
    cast.setConversation(sp ? { k: run.k * 10 + run.line.k, speaker: sp, addressee: s.to?.[sp] || (sp !== 'You' && state.has('You') ? 'You' : other?.n), mood: 'talk', question: /\?\s*$/.test(run.line.text), lineT: run.lineT, left: Math.max(0, run.dur - run.lineT) } : null);
    s.update?.(run.t, api, dt);
    const spoken = run.said >= lines.length && (!lines.length || (!run.busy && run.gap > 0.35));
    if (run.t >= (s.seconds || 2) && spoken) { if (run.k + 1 < run.def.shots.length) enter(run.k + 1); else finish(); }
  }

  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  // cam.close: while a line is said, head and shoulders on the speaker, seen past the shoulder of whoever they talk to (who stays
  // at the edge of the picture); the side with nobody in the way. false (the shot's own camera) when nobody in the shot speaks
  function closeUp(s) {
    const sp = run.line?.who, q = sp && run.people.find((p) => p.n === sp)?.q;
    if (!q) return false;
    const toName = s.to?.[sp] || (sp !== 'You' && run.people.some((p) => p.n === 'You') ? 'You' : run.people.find((p) => p.n !== sp)?.n);
    const other = run.people.find((p) => p.n === toName)?.q;
    const head = (n, p) => p.y + (p.cfg.hips !== undefined ? 0.68 : 1.56);
    const fx = other ? other.x - q.x : Math.sin(q.h), fz = other ? other.z - q.z : Math.cos(q.h), d = Math.hypot(fx, fz) || 1, f = { x: fx / d, z: fz / d };
    const reach = other ? Math.min(2.6, Math.max(1.5, d + 0.55)) : 1.5;
    let best = null, bs = -1e9;
    for (const side of [1, -1]) for (const off of [0.5, 0.75]) {
      const a = Math.atan2(f.x, f.z) + side * off, x = q.x + Math.sin(a) * reach, z = q.z + Math.cos(a) * reach;
      let free = 0.6;
      for (const p of run.people) { if (p.q === q) continue; const ux = x - q.x, uz = z - q.z, k = Math.max(0, Math.min(1, ((p.q.x - q.x) * ux + (p.q.z - q.z) * uz) / (ux * ux + uz * uz))); free = Math.min(free, Math.hypot(p.q.x - q.x - ux * k, p.q.z - q.z - uz * k)); }
      const v = free - off * 0.1 + (side === (s.cam.side || 1) ? 0.05 : 0);
      if (v > bs) { bs = v; best = { x, z }; }
    }
    _a.set(best.x, head(sp, q) + 0.1, best.z);
    _b.set(q.x, head(sp, q) - 0.17, q.z);
    if (other) _b.lerp(new THREE.Vector3(other.x, _b.y, other.z), 0.12);
    return true;
  }
  function camera() {
    if (!run) return false;
    controllerManager.resetInput();
    if (run.k < 0) return false;
    const s = run.def.shots[run.k], c = s.cam;
    if (!c) return false;
    const k = Math.min(1, run.t / (s.seconds || 2)), e = k * k * (3 - 2 * k), cam = cameraSystem.camera;
    _a.copy(world(...c.from)); if (c.to) _a.lerp(world(...c.to), e);
    _b.copy(world(...c.look)); if (c.lookTo) _b.lerp(world(...c.lookTo), e);
    const near = c.close && closeUp(s);
    // the net under it all: never from inside a car or a wall, and whoever speaks is in sight (decided once a line, so it holds still)
    const who = run.people.find((p) => p.n === run.line?.who) || run.people[0];
    if (who && !c.free) { // (free: a camera put exactly, close to or inside a car)
      const key = c.group ? `${run.k}|group` : `${run.k}|${who.n}|${near}`;
      if (run.safeKey !== key) {
        run.safeKey = key;
        const head = new THREE.Vector3(who.q.x, who.q.y + (who.q.cfg.hips !== undefined ? 0.68 : 1.56), who.q.z);
        const from = near ? _a.clone() : world(...c.from), to = near || !c.to ? from : world(...c.to);
        const walls = run.origin.y === undefined;
        const visibleGroup = p => run.people.every(({q}) =>
          [1.56, 0.95].every(y => sees(p, new THREE.Vector3(q.x, q.y + y, q.z), walls)));
        // An optional ensemble shot keeps its authored composition; if the parked
        // traffic blocks a torso or a face, choose a clear wider camera once.
        const alt = c.group && (!visibleGroup(from) || !visibleGroup(to))
          ? (c.alternates || []).map(p => world(...p)).find(visibleGroup) : null;
        run.safe = alt || (c.group && visibleGroup(from) && visibleGroup(to) ? null : safeCamera(from, to, head, walls));
        run.safeLook = run.safe && (alt ? world(...c.look) : head.setY(head.y - 0.25));
      }
      if (run.safe) { _a.copy(run.safe); _b.copy(run.safeLook); }
    }
    cameraSystem.currentPos.copy(_a); cameraSystem.currentLookAt.copy(_b);
    cam.position.copy(_a); cam.lookAt(_b);
    const fov = near ? 40 : c.fov || run.fov;
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    // heads bowed (`bow`: rad, in a person): after the clips have posed them
    for (const { n, q } of run.people) {
      // and leaning out sideways (`lean`: rad, to their left when positive): Davo peering round a corner
      if (Math.abs(q.leanK || 0) > 0.01) {
        const root = cast.actor(keyOf(n))?.root;
        for (const [name, share] of [['Spine', 0.4], ['Spine1', 0.35], ['Spine2', 0.25], ['Head', -0.4]]) {
          const bone = root?.getObjectByName(name);
          if (!bone) continue;
          bone.parent.updateWorldMatrix(true, false);
          const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
          const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(q.h), 0, Math.cos(q.h)), -q.leanK * share);
          bone.quaternion.premultiply(pq.clone().invert().multiply(turn).multiply(pq));
        }
      }
      q.bowK = (q.bowK || 0) + ((q.cfg.bow || 0) - (q.bowK || 0)) * 0.06;
      if (Math.abs(q.bowK) < 0.02) continue; // (less than none: chin up)
      const root = cast.actor(keyOf(n))?.root;
      for (const [name, share] of [['Spine2', 0.25], ['Neck', 0.35], ['Head', 0.55]]) {
        const bone = root?.getObjectByName(name) || root?.getObjectByName(`Bip01_${name}`);
        if (!bone) continue;
        bone.parent.updateWorldMatrix(true, false);
        const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
        const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(q.h), 0, -Math.sin(q.h)), q.bowK * share);
        bone.quaternion.premultiply(pq.clone().invert().multiply(turn).multiply(pq));
      }
    }
    return true;
  }

  function stop() {
    if (!run) return;
    const cam = cameraSystem.camera;
    cam.fov = run.fov; cam.updateProjectionMatrix();
    for (const n of state.keys()) if (n !== 'You') cast.setActor(keyOf(n), null, null);
    state.clear();
    for (const o of props.values()) o.removeFromParent();
    props.clear();
    stopPours();
    dropProps();
    for (const root of filled) fill(root, false);
    filled.clear();
    cast.setPlayerPose(null);
    cast.setConversation(null);
    elLine.hidden = true; elHtml.innerHTML = '';
    elCard.classList.remove('on');
    document.body.classList.remove('cinematic', 'cutscene');
    voices?.stopStory?.();
    if (run.timeWas) window.__city?.selectTime?.(run.timeWas);
    run.room?.release();
    run.def.end?.(api);
    run = null;
  }
  function finish() {
    const done = run.done;
    // (the story's link to the next part keeps the last picture, people and all, and calls stop() itself once it is dark)
    if (out.hold?.()) { if (!run.held) { run.held = true; elLine.hidden = true; done?.(); } return; }
    stop();
    done?.();
  }
  const skip = () => { if (run) finish(); };
  window.addEventListener('keydown', (e) => { if (run && e.code === 'Escape') { e.preventDefault(); skip(); } });

  const out = { play, update, camera, stop, skip, /** (scripted checks: straight to `t` s into shot `k`) */ jump(k, t = 0) { if (run) { enter(k); run.t = t; } }, get active() { return !!run; }, get shot() { return run ? run.k : -1; }, get at() { return run ? run.t : 0; },
    get count() { return run ? run.def.shots.length : 0; }, get seconds() { return run && run.k >= 0 ? run.def.shots[run.k].seconds || 2 : 0; }, get people() { return run ? run.people?.map((p) => p.n) || [] : []; }, api };
  if (window.__city) window.__city.shots = out; // (for scripted checks)
  return out;
}
