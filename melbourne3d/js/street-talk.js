import * as THREE from 'three/webgpu';
import { pinchOf } from './hand-poses.js';

// Talking to someone on the street (and holding them up): a short film-style scene instead of a speech bubble.
//
// Pressing Talk near a passer-by plays the scene: letterbox bars, and the camera cuts over the listener's shoulder to whoever speaks
// (a straight cut on each line, then a slow push in), with the words in a subtitle panel under the picture. The passer-by is played
// by their cast model for the scene (js/people.js setActor: a Rocketbox person, with a jaw and lids that move), the procedural figure
// standing down (pedestrian-system.js: p.held); heads turn to the speaker and the listener nods (people.js setStreetConversation).
// Some scenes end with something handed over: the giver takes it from a pocket and holds it out, the other reaches and takes it, and
// it goes into their pocket (both arms solved to the points: people.js reachArm). A hold-up always ends with the wallet.
// After the scene the cast model stays on the passer-by as they walk (or run) off, until they're well away, so they don't change
// in front of you.
//
//  - gameplay.js calls start(ped, opts) from Talk, update(dt) each frame, and applyCamera(dt) after the follow camera (main.js).
//  - Enter, Space or a click: next line. Esc: skip to the end (what was to be handed over still is).

const KEY = 'cut_Local'; // (setActor's key: the conversation knows them as 'Local')
const GAP = 1.2; // m: you and them, near enough to hand something over at arm's length
const GIVE_T = 2.5; // s: the hand-over beat
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const CSS = `
.st-cut { position: fixed; left: 50%; bottom: max(10px, calc(11vh - 64px)); transform: translateX(-50%); width: min(660px, 92vw); z-index: 61;
  padding: 10px 16px 8px; border-radius: 12px; background: rgba(0,0,0,.42); color: #fff; font: 500 16px/1.45 Inter, system-ui, sans-serif;
  cursor: pointer; text-shadow: 0 2px 6px rgba(0,0,0,.7); }
.st-cut[hidden] { display: none; }
.st-cut b { display: block; color: #ff4fa3; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; margin-bottom: 2px; }
.st-cut em { color: rgba(255,255,255,.78); }
.st-skip { position: fixed; right: 18px; top: calc(11vh + 12px); z-index: 61; padding: 6px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.35);
  background: rgba(0,0,0,.35); color: #fff; font: 600 13px Inter, system-ui, sans-serif; cursor: pointer; }
.st-skip[hidden] { display: none; }
body.street-talk .gp-say, body.cinematic #dog-fetch-hud { display: none !important; }
`;

// What a passer-by might hand you after a chat (about one in three do): shown, not said (their recorded voice has no line for it)
const GIFTS = [
  { item: 'flyer', text: 'Hands you a flyer for a gig at the Corner Hotel.' },
  { item: 'note', text: 'Presses a fiver into your hand. "For the tram."', cash: 5 },
  { item: 'card', text: 'Hands you a coffee card with one stamp left.' }
];
const MUG_PLEAS = ['Alright, alright! Take it, just don\'t shoot!', 'Okay! Okay! It\'s yours, here!', 'Please, mate, I\'ve got kids. Here, take it!'];

// The things that change hands, built small and simple (they're only ever seen in a hand, close up)
function makeProp(kind) {
  const g = new THREE.Group();
  const box = (w, h, d, color, y = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardNodeMaterial({ color, roughness: 0.7 })); m.position.y = y; g.add(m); return m; };
  if (kind === 'wallet') { box(0.12, 0.095, 0.026, 0x7a4a26); box(0.123, 0.014, 0.028, 0x4a2c16, 0.024); }
  else if (kind === 'flyer') { box(0.13, 0.19, 0.003, 0xf2ece0); box(0.11, 0.07, 0.004, 0xd63a6a, 0.04); }
  else if (kind === 'note') { box(0.13, 0.065, 0.002, 0xc95fa0); box(0.04, 0.04, 0.003, 0xe9b8d8); }
  else { box(0.085, 0.054, 0.003, 0x2d6b4f); box(0.06, 0.012, 0.004, 0xe8e2d0, 0.012); }
  g.visible = false;
  return g;
}

export function createStreetTalk({ scene, cm, cameraSystem, cast, trafficSystem, voices, missionSystem }) {
  if (typeof document !== 'undefined') {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.append(st);
  }
  const elCut = document.createElement('div');
  elCut.className = 'st-cut';
  elCut.hidden = true;
  const elSkip = document.createElement('button');
  elSkip.className = 'st-skip';
  elSkip.textContent = 'Skip ›';
  elSkip.hidden = true;
  document.body.append(elCut, elSkip);

  const props = {};
  for (const k of ['wallet', 'flyer', 'note', 'card']) { props[k] = makeProp(k); scene.add(props[k]); }

  let s = null; // the scene playing
  let linger = null; // { p, id, t, lx, lz, speed, heading }: the cast model still on the passer-by after the scene

  const person = () => cm.entities.person;
  const ground = (x, z) => cm.getGroundHeight(x, z, 'person');

  function release() {
    if (!linger) return;
    linger.p.held = false;
    cast.setActor(KEY, null, null);
    linger = null;
  }

  /**
   * Plays the scene with passer-by p. opts: { mug: bool, cash, onPaid(cash) }. Returns false (and starts nothing) when their model
   * isn't in yet (it's asked for here: the caller falls back to a speech bubble this once)
   */
  function start(p, opts = {}) {
    if (s || !cast?.isLoaded || !p?.castId) return false;
    if (!cast.isLoaded(p.castId)) { cast.preload([p.castId]); return false; }
    release();
    const me = person();
    const py = ground(p.x, p.z);
    // you stand GAP in front of them, facing them (from where you were)
    let ux = me.position.x - p.x, uz = me.position.z - p.z;
    const d = Math.hypot(ux, uz) || 1;
    ux /= d; uz /= d;
    me.position.set(p.x + ux * GAP, ground(p.x + ux * GAP, p.z + uz * GAP), p.z + uz * GAP);
    me.heading = Math.atan2(-ux, -uz);
    me.speed = 0;
    trafficSystem.talkToPed(p, me.position.x, me.position.z, 60);
    p.held = true;
    const female = !!p.female, voiceWho = female ? 'LocalF' : 'LocalM';
    const beats = [];
    if (opts.mug) {
      beats.push({ who: 'You', text: 'Wallet. Now.', ped: 'listen', hands: 'up', aim: true });
      // (recorded lines in a voice matching their sex: js/voice-manager.js localLine; some mouth off first (opts.defy))
      const defy = opts.defy ? voices?.localLine(p, 'defy') : null;
      if (defy) beats.push({ who: 'Local', text: defy.text, play: defy.play, dur: Math.max(2.2, defy.duration + 0.5), ped: 'talk_nervous', hands: 'up', aim: true });
      const plea = voices?.localLine(p, 'plead');
      beats.push({ who: 'Local', text: plea ? plea.text : MUG_PLEAS[Math.floor(Math.random() * MUG_PLEAS.length)], play: plea?.play, dur: plea && Math.max(2.2, plea.duration + 0.5), voice: plea ? null : voiceWho, ped: 'talk_nervous', hands: 'up', aim: true });
      beats.push({ give: { from: 'Local', item: 'wallet', cash: opts.cash }, ped: 'nervous_idle', aim: true });
    } else {
      beats.push({ who: 'You', text: opts.greeting || 'G\'day.', ped: 'listen' });
      const voiced = voices?.talkLine(p);
      beats.push({ who: 'Local', text: voiced ? voiced.text : opts.line || 'Not now, mate.', ped: 'talk', play: voiced?.play, dur: voiced && Math.max(2.4, voiced.duration + 0.5), voice: voiced ? null : voiceWho });
      if (opts.gift !== false && Math.random() < 0.34) {
        const g = GIFTS[Math.floor(Math.random() * GIFTS.length)];
        beats.push({ give: { from: 'Local', item: g.item, cash: g.cash || 0 }, note: g.text, ped: 'idle' });
      }
    }
    s = { p, py, beats, k: -1, t: 0, ux, uz, opts, paid: false, eye: null, look: null, cutTo: -1 };
    voices?.stopStory?.();
    document.body.classList.add('cinematic', 'street-talk');
    elSkip.hidden = false;
    next();
    return true;
  }

  function say(b) {
    elCut.innerHTML = '';
    if (b.give) {
      if (!b.note) { elCut.hidden = true; return; }
      const em = document.createElement('em');
      em.textContent = b.note;
      elCut.append(em);
      elCut.hidden = false;
      return;
    }
    const n = document.createElement('b');
    n.textContent = b.who === 'You' ? 'You' : s.p.female ? 'Local woman' : 'Local';
    const t = document.createElement('span');
    t.textContent = b.text;
    elCut.append(n, t);
    elCut.hidden = false;
  }

  function next() {
    if (!s) return;
    s.k++;
    s.t = 0;
    if (s.k >= s.beats.length) { end(); return; }
    const b = s.beats[s.k];
    say(b);
    if (b.give) { b.len = GIVE_T + (b.note ? 0.9 : 0.2); return; }
    let said = null;
    if (b.play) { b.play(); said = { duration: b.dur }; }
    else said = voices?.sayText?.(b.text, { subtitle: false, who: b.who === 'You' ? 'You' : b.voice });
    const dur = b.dur || said?.duration || 0.8 + b.text.length / 14;
    b.len = Math.max(1.6, dur + 0.55);
  }

  function pay() {
    if (!s || s.paid) return;
    s.paid = true;
    const g = s.beats.find((b) => b.give)?.give;
    if (g?.cash) { missionSystem?.addMoney?.(g.cash); s.opts.onPaid?.(g.cash); }
  }

  function end() {
    if (!s) return;
    pay();
    const p = s.p;
    for (const k in props) props[k].visible = false;
    if (s.fov0 !== undefined) { cameraSystem.camera.fov = s.fov0; cameraSystem.camera.updateProjectionMatrix(); }
    cast.setStreetConversation(null);
    cast.setPlayerAction(null);
    cast.setPlayerReach(null);
    if (s.giftPinch) {
      // Remove the old reach before the next cast tick; otherwise it can reapply the pinch after a skip.
      cast.setActor(KEY, p.castId, { x: p.x, y: s.py, z: p.z, heading: Math.atan2(person().position.x - p.x, person().position.z - p.z), ease: 6 }, 'idle');
      cast.setHand(KEY, 'right', null);
    }
    cast.setSpeaking('player', false);
    cast.setSpeaking(KEY, false);
    elCut.hidden = true;
    elSkip.hidden = true;
    document.body.classList.remove('cinematic', 'street-talk');
    // they go about their business (a hold-up: they run), still played by their cast model
    trafficSystem.talkToPed(p, person().position.x, person().position.z, 0.3);
    if (s.opts.mug) { trafficSystem.scarePeds?.(p.x, p.z, 6, 10); voices?.localLine?.(p, 'flee')?.play(); }
    linger = { p, id: p.castId, t: 0, lx: p.x, lz: p.z, speed: 0, heading: Math.atan2(person().position.x - p.x, person().position.z - p.z) };
    s.opts.onEnd?.();
    s = null;
  }

  // The hand-over beat at time t (s): where each hand reaches and who holds the thing. giver/receiver: 'Local' or 'You'
  const _h = new THREE.Vector3(), _q = new THREE.Quaternion();
  function handOver(b, t, P, Y, out) {
    const g = b.give, fromLocal = g.from === 'Local';
    const G = fromLocal ? P : Y, R = fromLocal ? Y : P;
    const dd = Math.hypot(R.x - G.x, R.z - G.z) || 1, fx = (R.x - G.x) / dd, fz = (R.z - G.z) / dd; // giver -> receiver
    const gy = G.y, ry = R.y;
    // the giver's right hand: from their pocket (by the right hip) out to just their side of halfway, chest-low
    const gRight = { x: -fz, z: fx }; // (the giver's right, facing the receiver: -(left))
    const pocket = { x: G.x + gRight.x * 0.2 + fx * 0.06, y: gy + 0.95, z: G.z + gRight.z * 0.2 + fz * 0.06 };
    const meet = { x: (G.x + R.x) / 2 - fx * 0.05 + gRight.x * 0.04, y: (gy + ry) / 2 + 1.08, z: (G.z + R.z) / 2 - fz * 0.05 + gRight.z * 0.04 };
    const recvLeft = !fromLocal ? false : out.recvLeft; // (the player with a gun in the right hand takes it with the left)
    const rSide = recvLeft ? -1 : 1; // the receiver's hand side, as seen from them (their right is +)
    const rRight = { x: fz, z: -fx }; // the receiver's right (facing the giver)
    const rPocket = { x: R.x + rRight.x * 0.2 * rSide - fx * 0.05, y: ry + 0.98, z: R.z + rRight.z * 0.2 * rSide - fz * 0.05 };
    const meetR = { x: meet.x + fx * 0.07, y: meet.y + 0.01, z: meet.z + fz * 0.07 };
    let gw, gp, rw, rp, holder;
    if (t < 0.5) { gw = smooth(t / 0.4); gp = pocket; holder = t > 0.32 ? 'giver' : null; } // into the pocket
    else { const k = smooth((t - 0.5) / 0.6); gp = { x: lerp(pocket.x, meet.x, k), y: lerp(pocket.y, meet.y, k), z: lerp(pocket.z, meet.z, k) }; gw = t < 1.55 ? 1 : 1 - smooth((t - 1.55) / 0.5); holder = 'giver'; }
    if (t < 0.85) { rw = 0; rp = meetR; }
    else if (t < 1.4) { rw = smooth((t - 0.85) / 0.45); rp = meetR; } // the other reaches for it
    else { const k = smooth((t - 1.4) / 0.55); rw = t < 2.1 ? 1 : 1 - smooth((t - 2.1) / 0.4); rp = { x: lerp(meetR.x, rPocket.x, k), y: lerp(meetR.y, rPocket.y, k), z: lerp(meetR.z, rPocket.z, k) }; }
    if (t >= 1.4) holder = t < 1.95 ? 'receiver' : null; // taken, and away into a pocket
    if (t >= 1.55 && gp) gp = { x: lerp(meet.x, pocket.x, smooth((t - 1.55) / 0.5)), y: lerp(meet.y, gy + 1.0, smooth((t - 1.55) / 0.5)), z: lerp(meet.z, pocket.z, smooth((t - 1.55) / 0.5)) };
    out.giverKey = fromLocal ? KEY : 'player';
    out.recvKey = fromLocal ? 'player' : KEY;
    out.giver = gw > 0.01 ? { ...gp, w: gw, left: false } : null;
    out.recv = rw > 0.01 ? { ...rp, w: rw, left: recvLeft } : null;
    out.holder = holder;
    out.meet = meet;
    // Paper gifts are passed edge-to-edge, between thumb and fingers rather than on a wrist.
    // Keep the existing wallet/aimed scene and timing unchanged.
    out.gift = !b.aim && ['flyer', 'note', 'card'].includes(g.item);
    if (out.gift) {
      const axis = out.axis.set(fx, 0, fz), up = out.up.set(0, 1, 0);
      out.normal.crossVectors(axis, up);
      const half = out.half = g.item === 'card' ? 0.035 : 0.055;
      const grip = (r, offset, dir) => {
        if (!r) return;
        r.x += fx * offset; r.z += fz * offset;
        r.gift = true; r.hand = r.grip = 'pinch';
        r.f = axis.clone().multiplyScalar(dir).addScaledVector(up, 0.12).normalize();
        r.p = out.normal.clone().multiplyScalar(-dir);
        r.along = up;
      };
      grip(out.giver, -half, 1);
      grip(out.recv, half - 0.07, -1);
    }
    if (t >= 1.4 && !s.paid) pay();
  }

  const _give = { recvLeft: false, axis: new THREE.Vector3(), up: new THREE.Vector3(), normal: new THREE.Vector3() };
  const _giftBasis = new THREE.Matrix4(), _giftH = new THREE.Vector3(), _giftR = new THREE.Vector3(), _gp = {}, _rp = {};
  function giftCenter(who, out, side, grip) {
    const a = cast.actor(who);
    const pin = a?.group.visible && pinchOf(a, 'R', grip);
    if (!pin) return false;
    out.copy(pin.at).addScaledVector(_give.axis, side * _give.half);
    return true;
  }
  function update(dt) {
    // the passer-by after the scene: still their cast model while they're near, walking as they walk
    if (linger) {
      const L = linger, p = L.p;
      L.t += dt;
      const me = person().position;
      if (!p.placed || p.dead || L.t > 40 || Math.hypot(p.x - me.x, p.z - me.z) > 34) release();
      else {
        const vx = (p.x - L.lx) / Math.max(dt, 1e-3), vz = (p.z - L.lz) / Math.max(dt, 1e-3), v = Math.hypot(vx, vz);
        L.speed += (Math.min(v, 7) - L.speed) * Math.min(1, dt * 6);
        if (v > 0.2) L.heading = Math.atan2(vx, vz);
        L.lx = p.x; L.lz = p.z;
        cast.setActor(KEY, L.id, { x: p.x, y: ground(p.x, p.z), z: p.z, heading: L.heading, speed: L.speed, ease: 7 }, 'idle');
      }
    }
    if (!s) return;
    const p = s.p, me = person();
    if (!p.placed || p.dead || cm.activeMode !== 'person') { end(); return; }
    s.t += dt;
    const b = s.beats[s.k];
    if (s.t >= b.len) { next(); if (!s) return; }
    const bb = s.beats[s.k];
    cm.resetInput?.();
    me.speed = 0;
    p.held = true;
    const P = { x: p.x, y: s.py, z: p.z }, Y = { x: me.position.x, y: me.position.y, z: me.position.z };
    const toYou = Math.atan2(Y.x - P.x, Y.z - P.z);
    me.heading = Math.atan2(P.x - Y.x, P.z - Y.z);
    // their hands: thrown up in a hold-up (with a tremble), else at their sides (or in the hand-over)
    let reach = [];
    const fx = Math.sin(toYou), fz = Math.cos(toYou), lx = fz, lz = -fx; // their forward and left
    if (bb.hands === 'up') {
      const tr = Math.sin(s.t * 13) * 0.012;
      reach = [-1, 1].map((sd) => ({ x: P.x + fx * 0.12 + lx * sd * 0.3, y: P.y + 1.78 + tr, z: P.z + fz * 0.12 + lz * sd * 0.3, w: smooth(s.t / 0.35), left: sd > 0 }));
    }
    let playerReach = null;
    for (const k in props) props[k].visible = false;
    if (bb.give) {
      _give.recvLeft = !!bb.aim; // (gun in the right hand: the left takes it)
      handOver(bb, Math.min(s.t, GIVE_T), P, Y, _give);
      if (_give.gift) {
        s.giftPinch = true;
        if (!_give.giver) cast.setHand(KEY, 'right', null);
      }
      if (_give.giver) (_give.giverKey === KEY ? reach : (playerReach ||= [])).push(_give.giver);
      if (_give.recv) (_give.recvKey === KEY ? reach : (playerReach ||= [])).push(_give.recv);
      // their other hand stays up a while in a hold-up (they hand it over with one hand, the other still raised)
      if (bb.aim && s.t < 1.9) reach.push({ x: P.x + fx * 0.12 + lx * 0.3, y: P.y + 1.74, z: P.z + fz * 0.12 + lz * 0.3, w: 1 - smooth((s.t - 1.4) / 0.5), left: true });
      if (_give.holder) {
        const who = _give.holder === 'giver' ? _give.giverKey : _give.recvKey;
        const left = _give.holder === 'giver' ? false : _give.recvKey === 'player' && _give.recvLeft;
        const prop = props[bb.give.item];
        if (_give.gift && giftCenter(who, _h, _give.holder === 'giver' ? 1 : -1, _gp)) {
          // The two pinches meet at opposite edges. Blend only through the exchange
          // so the paper cannot pop abruptly between hands.
          if (s.t >= 1.36 && s.t < 1.46 && giftCenter(_give.giverKey, _giftH, 1, _gp) && giftCenter(_give.recvKey, _giftR, -1, _rp)) {
            _h.copy(_giftH).lerp(_giftR, smooth((s.t - 1.36) / 0.10));
          }
          prop.position.copy(_h);
          prop.quaternion.setFromRotationMatrix(_giftBasis.makeBasis(_give.axis, _give.up, _give.normal));
          prop.visible = true;
        } else if (cast.handPos(who, left, _h, _q)) {
          prop.position.copy(_h);
          prop.quaternion.copy(_q);
          prop.visible = true;
        }
      }
    }
    cast.setActor(KEY, p.castId, { x: P.x, y: P.y, z: P.z, heading: toYou, ease: 6, reach }, bb.ped || 'idle');
    cast.setPlayerReach(playerReach);
    cast.setPlayerAction(bb.aim ? null : bb.who === 'You' ? 'talk' : bb.give ? null : 'listen');
    cast.setSpeaking('player', bb.who === 'You');
    cast.setSpeaking(KEY, bb.who === 'Local');
    const speaker = bb.who || (bb.give ? bb.give.from : 'Local');
    cast.setStreetConversation({ k: s.k, speaker, addressee: speaker === 'You' ? 'Local' : 'You', mood: bb.ped === 'talk_nervous' ? 'talk_nervous' : 'talk',
      question: /\?\s*$/.test(bb.text || ''), lineT: s.t, left: Math.max(0, (bb.len || 2) - 0.55 - s.t) });
  }

  // The camera: over the listener's shoulder at the speaker (cut on each line, then a slow push in); the hand-over from the side,
  // at hand height, both people in the shot
  const _eye = new THREE.Vector3(), _look = new THREE.Vector3();
  // Which side the shot is taken from: once per cut, a ray from what's looked at out to each candidate eye; the side with nothing in the
  // way (a lamp post, a shop front) wins, else the one whose blocker is furthest off. sideOf(look, eyeFor(side)) -> +1 or -1
  const ray = new THREE.Raycaster();
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function clearance(look, eye) {
    _b.subVectors(eye, look);
    const len = _b.length();
    ray.set(look, _b.normalize());
    ray.far = len + 0.3;
    ray.near = 0.45; // (not the people themselves)
    ray.camera = cameraSystem.camera; // (sprites need it)
    let hits = [];
    try { hits = ray.intersectObjects(scene.children, true); } catch { return Infinity; } // (a check, never a reason to break the scene)
    const hit = hits.find((h) => h.object.visible && !h.object.isSprite && !h.object.isPoints && !String(h.object.name).startsWith('Person:') && !h.object.parent?.name?.startsWith('Person:'));
    return hit ? hit.distance : Infinity;
  }
  function pickSide(look, eyeFor) {
    let best = 1, bd = -1;
    for (const sd of [1, -1]) { const d = clearance(look, eyeFor(sd)); if (d > bd + 0.05) { bd = d; best = sd; } }
    return best;
  }
  function applyCamera(dt) {
    if (!s) return false;
    const p = s.p, me = person().position, b = s.beats[s.k];
    const P = { x: p.x, y: s.py, z: p.z };
    const youSpeak = b.who === 'You';
    const newCut = s.cutTo !== s.k;
    if (b.give) {
      const mx = (P.x + me.x) / 2, mz = (P.z + me.z) / 2, my = (P.y + me.y) / 2;
      const dx = me.x - P.x, dz = me.z - P.z, d = Math.hypot(dx, dz) || 1, sx = -dz / d, sz = dx / d;
      _look.set(mx, my + 1.22, mz);
      const eyeFor = (sd) => _a.set(mx + sx * sd * 3.3 + (dx / d) * 0.35, my + 1.45, mz + sz * sd * 3.3 + (dz / d) * 0.35);
      if (newCut) s.side = pickSide(_look, eyeFor);
      _eye.copy(eyeFor(s.side));
    } else {
      const from = youSpeak ? P : me, to = youSpeak ? me : P;
      const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
      const fx = dx / d, fz = dz / d, rx = -fz, rz = fx;
      // over the listener's shoulder (well out to the side, so their head frames the shot's edge, not the middle)
      const eyeFor = (sd) => _a.set(from.x - fx * 0.6 + rx * sd * 0.62, from.y + 1.66, from.z - fz * 0.6 + rz * sd * 0.62);
      _look.set(to.x, to.y + 1.5, to.z);
      if (newCut) s.side = pickSide(_look, eyeFor);
      _eye.copy(eyeFor(s.side));
      _look.set(to.x - rx * s.side * 0.16, to.y + 1.5, to.z - rz * s.side * 0.16);
    }
    const cam = cameraSystem.camera;
    // a longer lens than the follow camera's: faces fill the frame, the street behind softens into a backdrop
    if (s.fov0 === undefined) s.fov0 = cam.fov;
    const lens = 30;
    if (cam.fov !== lens) { cam.fov = lens; cam.updateProjectionMatrix(); }
    if (newCut) {
      s.cutTo = s.k;
      s.eye = _eye.clone().add(new THREE.Vector3().subVectors(_eye, _look).setY(0).normalize().multiplyScalar(0.35));
      s.look = _look.clone();
    }
    s.eye.lerp(_eye, Math.min(1, dt * 0.6));
    s.look.lerp(_look, Math.min(1, dt * 3));
    cameraSystem.currentPos.copy(s.eye);
    cameraSystem.currentLookAt.copy(s.look);
    cam.position.copy(s.eye);
    cam.lookAt(s.look);
    cam.updateMatrixWorld();
    return true;
  }

  elCut.addEventListener('click', () => next());
  elSkip.addEventListener('click', (e) => { e.stopPropagation(); end(); });
  window.addEventListener('keydown', (e) => {
    if (!s) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); next(); }
    else if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
  }, true);

  return {
    start, update, applyCamera,
    get active() { return !!s; },
    /** A hold-up is playing: the gun stays up on them */
    get aiming() { return !!s && !!s.beats[s.k]?.aim; },
    /** Debug/tests: jump to beat k, t seconds in (software rendering is too slow to watch a scene play out) */
    seek(k, t) { if (!s) return; while (s && s.k < k) next(); if (s) s.t = t; },
    /** Debug/tests: the scene's state */
    get state() { return s ? { k: s.k, t: s.t, beat: s.beats[s.k], n: s.beats.length } : null; }
  };
}
