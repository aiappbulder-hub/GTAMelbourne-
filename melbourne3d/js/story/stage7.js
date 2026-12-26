// js/story/stage7.js: directed scenes for parts 7 to 9 of the main story (docs/story/SCRIPT_2026.md): people doing things while
// they talk, with the camera cutting between a few angles. A job step with `stage: scene` plays one (two lines of hook in
// js/missions.js). A scene:
//   { anchor: { x, z, y?, rot }, cast: { Nan: { at: [x, z], h, anim, seated, model? } }, filter, fade (card text),
//     setup(c), tick(c, t, dt), beats: [ [who, text, { cam: [eye, look], do(c) }], { t: seconds, cam, do, text? } ], end(c) }
// Places are local to the anchor ([x, y, z], x/z turned by rot; y over the floor, or over the ground where there's no anchor.y).
// Cast keys are the speakers' names ('You' is the player), so heads turn to whoever is speaking.
// A step with `ally: 'Tess'` puts her beside the player in a fight, shooting.
import * as THREE from 'three/webgpu';
import { STORY_CAST } from '../people.js';
import { terrainHeight } from '../terrain.js';
import { makeProp, giveProp, pour } from './props7.js';

const lineGap = (text) => (/\?["')]*\s*$/.test(text) ? 0.5 : 0.25);

export function createStage({ scene, controllerManager, cameraSystem, voices, cast, gameplay = () => null, traffic = () => null }) {
  let S = null; // the scene playing
  let ally = null;
  const person = () => controllerManager.entities.person;

  const elCap = document.createElement('div');
  elCap.className = 'gm-cut';
  elCap.hidden = true;
  const elFade = document.createElement('div');
  elFade.className = 'gm-black';
  document.body.append(elCap, elFade);

  // ---- the scene's own frame ------------------------------------------------------------------------------------------
  function context(def) {
    const A = def.anchor, rot = A.rot || 0, cs = Math.cos(rot), sn = Math.sin(rot);
    const xz = (x, z) => ({ x: A.x + x * cs + z * sn, z: A.z - x * sn + z * cs });
    const base = A.y ?? controllerManager.getGroundHeight(A.x, A.z, 'person') ?? terrainHeight(A.x, A.z);
    const floor = (x, z) => (A.y !== undefined ? A.y : controllerManager.getGroundHeight(x, z, 'person') ?? base);
    /** local [x, y, z] → a world Vector3 (y over the anchor's floor) */
    const w = (x, y, z) => { const q = xz(x, z); return new THREE.Vector3(q.x, base + y, q.z); };
    const group = new THREE.Group();
    group.position.set(A.x, base, A.z);
    group.rotation.y = rot;
    scene.add(group);
    const c = {
      def, A, rot, base, floor, xz, w, group, scene, cast, a: {}, props: [], mine: [group], timers: [], pours: [], state: {},
      voices, gameplay: gameplay(), traffic: traffic(),
      add(mesh) { scene.add(mesh); c.mine.push(mesh); return mesh; },
      /** a loose prop in the scene, at local [x, y, z] */
      prop(kind, x, y, z, yaw = 0) { const p = c.add(makeProp(scene, kind)); p.position.copy(w(x, y, z)); p.rotation.y = yaw + rot; return p; },
      give(who, kind, opts) { const p = giveProp(cast, scene, who === 'You' ? 'player' : `cut_${who}`, kind, opts); c.props.push(p); c.mine.push(p); return p; },
      pour(vessel, glass, secs, color) { const p = pour(scene, vessel, glass, secs, color); c.mine.push(...p.meshes); c.pours.push(p); return p; },
      later(t, fn) { c.timers.push({ t, fn }); },
      /** an arm's target, local */
      reach(who, x, y, z, left = false, k = 1) { const q = w(x, y, z); const a = c.a[who]; (a.reaching ||= []).push({ x: q.x, y: q.y, z: q.z, w: k, left }); },
      reachAt(who, v, left = false, k = 1) { (c.a[who].reaching ||= []).push({ x: v.x, y: v.y, z: v.z, w: k, left }); },
      /** walk someone through local points [[x, z], ...] */
      walk(who, path, speed = 1.2) { c.a[who].path = path.map(([x, z]) => [x, z]); c.a[who].speed = speed; },
      set(who, o) { Object.assign(c.a[who], o); if (o.at) { c.a[who].x = o.at[0]; c.a[who].z = o.at[1]; } }
    };
    for (const [who, o] of Object.entries(def.cast || {})) c.a[who] = { who, x: o.at[0], z: o.at[1], h: o.h ?? 0, anim: o.anim || 'idle', ...o };
    return c;
  }

  const modelOf = (a) => a.model || STORY_CAST[a.who];
  function poseAll(c, dt) {
    const line = S?.line;
    for (const [who, a] of Object.entries(c.a)) {
      let speed = 0, h = a.h, anim = a.anim;
      if (a.path?.length) {
        const [tx, tz] = a.path[0], dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz), step = a.speed * dt;
        if (d <= step) { a.x = tx; a.z = tz; a.path.shift(); } else { a.x += (dx / d) * step; a.z += (dz / d) * step; }
        if (d > 1e-3) a.walkH = Math.atan2(dx, dz);
        if (a.path.length) { speed = a.speed; h = a.walkH; }
      }
      if (!speed && a.face) { const t = typeof a.face === 'string' ? c.a[a.face] : { x: a.face[0], z: a.face[1] }; if (t) h = Math.atan2(t.x - a.x, t.z - a.z); }
      if (!speed && line && line.who === who && !a.quiet && (anim === 'idle' || anim === 'sit')) anim = anim === 'sit' ? 'sit_talk' : 'talk';
      const q = c.xz(a.x, a.z), y = c.floor(q.x, q.z) + (a.y || 0);
      a.pos = { x: q.x, y, z: q.z };
      if (a.hidden) { if (who !== 'You') cast.setActor(`cut_${who}`, modelOf(a), null); continue; }
      if (who === 'You') cast.setPlayerSeat({ x: q.x, y, z: q.z, heading: h + c.rot }, speed ? 'walk' : anim);
      else {
        const pose = { x: q.x, y, z: q.z, heading: h + c.rot, ease: 6, reach: a.reaching, fall: a.fall || 0 };
        if (speed) pose.speed = speed;
        cast.setActor(`cut_${who}`, modelOf(a), pose, speed ? (a.anim === 'sit' ? 'idle' : anim) : anim);
      }
      a.reaching = null;
    }
  }
  const ready = (c) => Object.entries(c.a).every(([who, a]) => a.hidden || cast.actor(who === 'You' ? 'player' : `cut_${who}`)?.group.visible);

  function converse() {
    const l = S.line;
    if (!l) { cast.setConversation(null); return; }
    const others = Object.keys(S.c.a);
    const addressee = l.to || (l.who === 'You' ? others.find((k) => k !== 'You' && !S.c.a[k].hidden) : 'You');
    cast.setConversation({ k: S.i, speaker: l.who, addressee, mood: /\?\s*$/.test(l.text) ? 'talk_cool' : 'talk_assured', question: /\?\s*$/.test(l.text), lineT: l.t, left: Math.max(0, l.dur - l.t) });
  }

  function caption(who, text) {
    elCap.replaceChildren();
    const b = document.createElement('b'), t = document.createElement('span');
    b.textContent = who; t.textContent = text;
    elCap.append(b, t);
    elCap.hidden = !text;
  }

  function shot(cam) {
    if (!cam) return;
    const [e, l, push = 0.06] = cam;
    S.cam = { eye: S.c.w(...e), look: S.c.w(...l), push };
  }

  function beat(i) {
    const c = S.c, def = c.def;
    S.i = i;
    if (i >= def.beats.length) return finish();
    const b = def.beats[i], o = Array.isArray(b) ? b[2] || {} : b;
    S.bt = 0;
    S.beatOver = null;
    if (o.cam) shot(o.cam);
    if (Array.isArray(b)) {
      const [who, text] = b;
      const line = S.line = { who, text, to: o.to, t: 0, dur: 1 + text.length / 14, ended: null };
      caption(who === 'You' ? 'Callum' : who, text);
      const at = c.a[who]?.pos;
      const said = voices?.sayText(text, { subtitle: false, who, phone: !!o.phone, onEnd: (ok) => { if (ok && S?.line === line) line.ended = line.t; } });
      if (said) line.dur = said.duration * (said.speech ? 1.4 : 1);
      line.min = o.min || 0;
      void at;
    } else {
      S.line = null;
      caption(o.who || '', o.text || '');
    }
    o.do?.(c);
  }

  function play(def, done) {
    stop();
    const c = context(def);
    S = { c, def, done, i: -1, t: 0, bt: 0, wait: 0, line: null, cam: null, saved: { x: person().position.x, y: person().position.y, z: person().position.z, heading: person().heading } };
    document.body.classList.add('cinematic', 'cutscene');
    voices?.stopStory();
    voices?.preload?.(def.beats.filter(Array.isArray).map((b) => b[1]));
    elFade.replaceChildren();
    if (def.fade) { const b = document.createElement('b'), s = document.createElement('small'); b.textContent = def.fade[0]; s.textContent = def.fade[1] || ''; elFade.append(b, s); }
    elFade.classList.add('on');
    S.fade = def.fade ? 2.2 : 0.4;
    const canvas = document.querySelector('canvas');
    if (def.filter && canvas) canvas.style.filter = def.filter;
    def.setup?.(c);
    shot(def.cam);
  }

  function update(dt) {
    if (ally) stepAlly(dt);
    if (!S) return;
    const c = S.c;
    S.t += dt;
    if (gameplay()?.combat?.alive) gameplay().combat.clear();
    for (const q of traffic()?.peds || []) if (q.placed && !q.dead && Math.hypot(q.x - c.A.x, q.z - c.A.z) < (c.def.clear ?? 14)) q.placed = false;
    c.def.tick?.(c, S.t, dt);
    for (let i = 0; i < c.timers.length;) { if ((c.timers[i].t -= dt) <= 0) c.timers.splice(i, 1)[0].fn(); else i++; }
    for (const p of c.pours) p.update(dt);
    poseAll(c, dt);
    for (const p of c.props) p.grab?.();
    converse();
    if (S.i < 0) {
      // behind the black until everybody is there (12 s at most on a first load)
      S.fade -= dt;
      if (S.fade <= 0 && (ready(c) || S.t > 14)) { elFade.classList.remove('on'); beat(0); }
      return;
    }
    S.bt += dt;
    const l = S.line, b = c.def.beats[S.i];
    if (l) {
      l.t += dt;
      const over = l.ended !== null ? l.t > Math.max(l.ended + lineGap(l.text), l.min) : l.t > Math.max(l.dur + 1.2, l.min);
      if (over) beat(S.i + 1);
    } else if (S.bt >= (b.t ?? 2)) beat(S.i + 1);
  }

  /** The camera of the shot (every frame, after the follow camera) */
  function camera(dt) {
    if (!S) return false;
    controllerManager.resetInput();
    const k = S.cam, cam = cameraSystem?.camera;
    if (!k || !cam) return false;
    k.t = (k.t || 0) + dt;
    const eye = k.eye.clone().lerp(k.look, Math.min(0.5, k.t * k.push * 0.25));
    const look = k.look;
    cameraSystem.currentPos.copy(eye);
    cameraSystem.currentLookAt.copy(look);
    cam.position.copy(eye);
    cam.lookAt(look);
    cam.updateMatrixWorld();
    // (the player's body is posed by the scene; the controller's own stands where the camera is, so no room's camera code pulls it about)
    person().position.set(eye.x, eye.y - 1.55, eye.z);
    person().speed = 0;
    return true;
  }

  function clear() {
    const c = S.c;
    for (const who of Object.keys(c.a)) if (who !== 'You') { cast.setHand(`cut_${who}`, 'right', null); cast.setHand(`cut_${who}`, 'left', null); cast.setActor(`cut_${who}`, modelOf(c.a[who]), null); }
    cast.setHand('player', 'right', null); cast.setHand('player', 'left', null);
    cast.setPlayerSeat(null);
    cast.setConversation(null);
    c.def.end?.(c);
    for (const m of c.mine) scene.remove(m);
    const canvas = document.querySelector('canvas');
    if (canvas) canvas.style.filter = '';
    elCap.hidden = true;
    elFade.classList.remove('on');
    document.body.classList.remove('cinematic', 'cutscene');
    const p = S.saved;
    person().position.set(p.x, p.y, p.z);
    person().heading = p.heading;
    cameraSystem?.resetForTeleport?.();
  }
  function finish() {
    const done = S.done;
    voices?.stopStory();
    clear();
    S = null;
    done?.();
  }
  /** Skip: the rest of the scene's doings are run at once, so the world is left as the scene would have left it */
  function skip() {
    if (!S) return;
    const c = S.c;
    for (let i = Math.max(0, S.i + 1); i < c.def.beats.length; i++) { const b = c.def.beats[i], o = Array.isArray(b) ? b[2] : b; if (o?.keep) o.do?.(c); }
    finish();
  }
  function stop() {
    stopAlly();
    if (!S) return;
    voices?.stopStory();
    clear();
    S = null;
  }

  // ---- somebody fighting beside the player ------------------------------------------------------------------------------
  function stepAlly(dt) {
    const { who, targets } = ally, p = person().position, G = gameplay();
    const live = (targets() || []).filter((q) => !q.dead);
    const h = person().heading || 0;
    if (ally.x === undefined) { ally.x = p.x + Math.cos(h) * 1.6; ally.z = p.z - Math.sin(h) * 1.6; }
    let speed = 0, heading = h;
    const far = Math.hypot(p.x - ally.x, p.z - ally.z);
    if (far > 4) { speed = 3; const k = Math.min(1, (speed * dt) / far); ally.x += (p.x - ally.x) * k; ally.z += (p.z - ally.z) * k; heading = Math.atan2(p.x - ally.x, p.z - ally.z); }
    const t = live.sort((a, b) => Math.hypot(a.x - ally.x, a.z - ally.z) - Math.hypot(b.x - ally.x, b.z - ally.z))[0];
    if (t && !speed) heading = Math.atan2(t.x - ally.x, t.z - ally.z);
    ally.cool -= dt;
    const fire = !!t && !speed && ally.cool <= 0 && Math.hypot(t.x - ally.x, t.z - ally.z) < 45;
    if (fire) { ally.cool = 2.6 + Math.random() * 1.2; G?.combat?.hurt(t, 34, ally.x, ally.z); window.__city?.audio?.gunshot?.('pistol'); }
    cast.setGunman('rat_ally', STORY_CAST[who], { x: ally.x, y: controllerManager.getGroundHeight(ally.x, ally.z, 'person'), z: ally.z, heading, speed, weapon: 'pistol', armed: true, aiming: !!t && !speed, fire, dt });
  }
  function startAlly(who, targets) { if (!ally) ally = { who, targets, cool: 1.5 }; }
  function stopAlly() { if (ally) { cast.setGunman('rat_ally', STORY_CAST[ally.who], null); ally = null; } }

  window.addEventListener('keydown', (e) => {
    if (!S) return;
    if (e.code === 'Escape') { e.preventDefault(); skip(); } else if ((e.code === 'Enter' || e.code === 'Space') && S.i >= 0) { e.preventDefault(); voices?.stopStory(); beat(S.i + 1); }
  });
  elCap.addEventListener('click', () => { if (S && S.i >= 0) { voices?.stopStory(); beat(S.i + 1); } });

  return {
    play, update, camera, skip, stop, startAlly, stopAlly,
    next() { if (S && S.i >= 0) beat(S.i + 1); },
    get active() { return !!S; },
    /** For scripted checks */
    debug() { return S ? { i: S.i, n: S.def.beats.length, name: S.def.name, t: S.t, people: Object.fromEntries(Object.entries(S.c.a).filter(([, a]) => !a.hidden && a.pos).map(([k, a]) => [k, a.pos])) } : null; }
  };
}
