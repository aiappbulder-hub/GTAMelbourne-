import * as THREE from 'three/webgpu';
import { SHOP_TUNING as T } from './shops-data.js';
import { makeRoom, SPOTS } from './holdup-room.js';
import { HOLDUP_LINES, BAG_LINES, pickLine } from './holdup-lines.js';

// Holding up a store (js/shops.js calls start). The one shop interior (js/holdup-room.js) is hung high over the store's own
// map position. In it: a cut scene of about 12 s (skippable), then the till: hold the gun on the shopkeeper to fill the bag,
// shout when they stall or pull a bat, or grab what's there and go. Back out on the footpath the money is in the wallet, the
// police are called (js/wanted.js sends them from a distance), and the takings are lost if you're busted or shot before the
// heat is off.
const Y = 1600; // the room's floor
const KEY = 'cut_Clerk';
const TALLY = 'gta-melbourne3d-robbed';
const FADE = 0.3;
const FEMALE = /^(Female|Business_Female)/;

const CSS = `
.hu { position: fixed; inset: 0; z-index: 61; pointer-events: none; font: 600 14px/1.35 Inter, system-ui, sans-serif; color: #fff; }
.hu[hidden], .hu [hidden] { display: none !important; }
.hu-bars::before, .hu-bars::after { content: ''; position: absolute; left: 0; right: 0; height: 9vh; background: #000; }
.hu-bars::before { top: 0; } .hu-bars::after { bottom: 0; }
.hu-say { z-index: 2; position: absolute; left: 50%; transform: translateX(-50%); bottom: max(6px, 2vh); width: min(660px, 92vw); padding: 7px 14px; border-radius: 12px; background: rgba(0,0,0,.6); text-align: center; font-size: 16px; }
.hu-say b { display: block; color: #ff4fa3; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
.hu-till .hu-say { bottom: auto; top: 66px; }
.hu-skip { z-index: 2; position: absolute; right: 16px; top: calc(9vh + 10px); pointer-events: auto; padding: 8px 14px; border-radius: 999px; border: 1px solid rgba(255,255,255,.5); background: rgba(0,0,0,.45); color: #fff; font: 700 13px Inter, sans-serif; cursor: pointer; }
.hu-hud { z-index: 2; position: absolute; left: 50%; transform: translateX(-50%); bottom: 10px; width: min(560px, 96vw); text-align: center; }
.hu-money { font: 900 26px/1 Inter, sans-serif; color: #8ee07a; text-shadow: 0 2px 6px #000; }
.hu-bar { height: 14px; margin: 6px 0 8px; border-radius: 7px; background: rgba(10,12,16,.8); border: 1px solid rgba(255,255,255,.35); overflow: hidden; }
.hu-bar i { display: block; height: 100%; width: 0; background: linear-gradient(#a6f08f, #3f9c34); }
.hu-warn { min-height: 20px; font-weight: 800; color: #ffd23f; text-shadow: 0 1px 4px #000; }
.hu-btns { display: flex; gap: 8px; justify-content: center; }
.hu-btns button { pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none; flex: 1; min-height: 52px; padding: 6px 8px; border-radius: 12px; border: 2px solid rgba(255,255,255,.4); background: rgba(10,12,16,.82); color: #fff; font: 800 13px/1.25 Inter, sans-serif; cursor: pointer; }
.hu-btns button small { display: block; font-weight: 600; font-size: 11px; color: #ffd23f; }
.hu-btns button.on { background: rgba(220,50,40,.85); border-color: #fff; }
.hu-btns button.now { border-color: #ffd23f; box-shadow: 0 0 14px #ffd23f; }
.hu-fade { position: fixed; inset: 0; z-index: 60; background: #000; opacity: 0; pointer-events: none; }
body.holdup .gm-sub, body.holdup .gm-big, body.holdup .gm-objective, body.holdup .gm-wanted, body.holdup .gm-area, body.holdup .gm-money, body.holdup .gm-call, body.holdup .gm-skip, body.holdup .st-skip, body.holdup .intro-skip, body.holdup .mu-toast, body.holdup #hud-cluster, body.holdup #minimap-card, body.holdup .gp-weapon, body.holdup .gp-hp, body.holdup .gp-shield, body.holdup .gp-mouse, body.holdup .gp-prompt, body.holdup .in-prompt, body.holdup .hud { visibility: hidden !important; }
`;

export function createHoldup({ scene, cm, cameraSystem, cast, lightingSystem = null, voices = null, ref, stores, groundAt }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const el = document.createElement('div'); el.className = 'hu'; el.hidden = true;
  el.innerHTML = `<div class="hu-say" hidden></div><button type="button" class="hu-skip">Skip ›</button>
<div class="hu-hud" hidden><div class="hu-money"></div><div class="hu-bar"><i></i></div><div class="hu-warn"></div><div class="hu-btns">
<button type="button" data-b="hold">HOLD GUN ON THEM<small>Space / right mouse / LT</small></button>
<button type="button" data-b="shout">"HURRY UP!"<small>E / X</small></button>
<button type="button" data-b="grab">GRAB &amp; GO<small>F / B</small></button></div></div>`;
  const elFade = document.createElement('div'); elFade.className = 'hu-fade';
  document.body.append(el, elFade);
  const $ = (q) => el.querySelector(q);
  const elSay = $('.hu-say'), elSkip = $('.hu-skip'), elHud = $('.hu-hud'), elMoney = $('.hu-money'), elFill = $('.hu-bar i'), elWarn = $('.hu-warn');
  const btn = Object.fromEntries([...el.querySelectorAll('[data-b]')].map((b) => [b.dataset.b, b]));
  const dollars = (n) => `$${n.toLocaleString('en-AU')}`;
  const msg = (t, s = 4) => ref.missionSystem?.sub?.(t, s);

  let room = null, bagProp = null, batProp = null;
  function build() {
    if (room) return;
    room = makeRoom(); room.group.visible = false; scene.add(room.group);
    const mesh = (geo, color, parent) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.8 })); parent.add(m); return m; };
    bagProp = new THREE.Group(); mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 10), 0xb08d5c, bagProp).position.y = 0.11;
    batProp = new THREE.Group();
    mesh(new THREE.CylinderGeometry(0.045, 0.028, 0.62, 10), 0xd9b382, batProp).position.y = 0.3;
    mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 8), 0x2a2a2a, batProp).position.y = -0.08;
    bagProp.visible = batProp.visible = false;
    scene.add(bagProp, batProp);
  }

  let s = null; // the hold-up under way
  let hot = null; // { cash, t }: takings still warm
  let clock = 0;
  const saved = {};
  const world = (p, y = 0) => ({ x: s.shop.x + p.x, y: Y + y, z: s.shop.z + p.z });
  (cm.extraGround ||= []).push((x, z) => (s?.inside && Math.abs(x - s.shop.x) < 6 && Math.abs(z - s.shop.z) < 6 ? Y : null));

  // the tally of shops robbed
  const tally = new Set();
  try { for (const id of JSON.parse(localStorage.getItem(TALLY) || '[]')) tally.add(id); } catch { /* storage unavailable */ }

  function light(on) {
    const L = lightingSystem;
    if (!L) return;
    if (on) {
      Object.assign(saved, { on: true, sun: L.sunLight.intensity, hemi: L.hemiLight.intensity, sky: L.hemiLight.color.getHex(), ground: L.hemiLight.groundColor.getHex(), env: scene.environmentIntensity, rain: !!L.rain?.visible });
      L.sunLight.intensity = 0; L.hemiLight.color.setHex(0xfff2dd); L.hemiLight.groundColor.setHex(0x8a8478); L.hemiLight.intensity = 2.5;
      scene.environmentIntensity = 0.5; if (L.rain) L.rain.visible = false;
    } else if (saved.on) {
      saved.on = false;
      L.sunLight.intensity = saved.sun; L.hemiLight.intensity = saved.hemi; L.hemiLight.color.setHex(saved.sky); L.hemiLight.groundColor.setHex(saved.ground);
      scene.environmentIntensity = saved.env; if (L.rain) L.rain.visible = saved.rain;
    }
  }

  function start(shop) {
    if (s || !ref.missionSystem || ref.missionSystem.busy || ref.gameplay?.state?.dying) return false;
    if (shop.cool > 0) { msg('Cleaned out. Give them a few minutes to restock the till.', 3); return false; }
    if ((ref.wanted?.stars ?? 0) > 0) { msg('Lose the cops first. Nobody does a job with a tail.', 3); return false; }
    build();
    cast?.preload([shop.model]);
    const style = HOLDUP_LINES[shop.style] || HOLDUP_LINES.milkbar;
    const lv = shop.risk - 1, [lo, hi] = T.robCash[lv];
    const L = { greet: pickLine(style.greet), you: pickLine(style.you), react: pickLine(style.react), push: pickLine(style.push), give: pickLine(style.give) };
    s = {
      shop, L, phase: 'in', t: 0, inside: false, k: -1,
      female: FEMALE.test(shop.model), full: Math.round((lo + Math.random() * (hi - lo)) / 10) * 10, secs: T.robSeconds[lv],
      frac: 0, alarm: false, stall: 0, plead: 0, bat: 0, idle: 0, tillT: 0, held: {}, events: plan(shop.risk), fov0: cameraSystem.camera.fov, shot: 'wide', pad: {}
    };
    s.beats = [
      { dur: 2.6, shot: 'wide', who: 'Clerk', text: L.greet },
      { dur: 2.3, shot: 'side', who: 'You', text: L.you, draw: true },
      { dur: 2.5, shot: 'overYou', who: 'Clerk', text: L.react, hands: true },
      { dur: 2.3, shot: 'overClerk', who: 'You', text: L.push, hands: true },
      { dur: 2.5, shot: 'overYou', who: 'Clerk', text: L.give, hands: true }
    ];
    try { document.exitPointerLock?.(); } catch { /* none held */ }
    cm.resetInput();
    document.body.classList.add('cinematic', 'holdup');
    el.hidden = false; el.className = 'hu hu-bars'; elSay.hidden = true; elHud.hidden = true; elSkip.hidden = false;
    return true;
  }
  // what the shopkeeper tries, and how far through the bag: riskier shops try more
  function plan(risk) {
    const ev = [{ at: 0.2 + Math.random() * 0.2, kind: Math.random() < 0.55 ? 'stall' : 'plead' }];
    const r = Math.random();
    if (r < 0.2 + risk * 0.2) ev.push({ at: 0.55 + Math.random() * 0.25, kind: Math.random() < 0.5 ? 'alarm' : 'bat' });
    else if (r < 0.85) ev.push({ at: 0.6 + Math.random() * 0.2, kind: 'stall' });
    return ev;
  }

  function enterRoom() {
    const g = room.group;
    s.inside = true;
    g.position.set(s.shop.x, Y, s.shop.z); g.visible = true;
    room.dress(s.shop);
    document.body.classList.add('in-room');
    const d = world(SPOTS.door);
    cm.placePerson(d.x, Y, d.z, Math.PI);
    cameraSystem.resetForTeleport?.();
    light(true);
    bagProp.position.copy(world(SPOTS.bag, SPOTS.bag.y)); bagProp.scale.set(1, 0.6, 1); bagProp.visible = true;
  }

  function say(who, text) {
    if (!s) return;
    s.line = { who, text, t: 0, dur: Math.max(1.6, 0.7 + text.length / 15), k: ++s.k };
    elSay.innerHTML = '';
    const b = document.createElement('b'); b.textContent = who === 'You' ? 'You' : 'Shopkeeper';
    elSay.append(b, document.createTextNode(text));
    elSay.hidden = false;
    voices?.sayText?.(text, { subtitle: false, who: who === 'You' ? 'You' : s.female ? 'LocalF' : 'LocalM' });
  }

  function beat(i) {
    s.bi = i; s.t = 0;
    const b = s.beats[i];
    if (!b) return till();
    s.shot = b.shot;
    say(b.who, b.text);
  }
  function till() {
    s.phase = 'till'; s.shot = 'till'; s.t = 0;
    // (skipped: straight to the places)
    const p = world(SPOTS.player);
    cm.entities.person.position.set(p.x, Y, p.z); cm.entities.person.heading = Math.PI;
    cast?.setPlayerPose(null);
    voices?.stopStory?.();
    s.line = null; elSay.hidden = true; elSkip.hidden = true; elHud.hidden = false;
    el.className = 'hu hu-till';
  }

  const loot = () => Math.round((s.full * s.frac) / 10) * 10;
  function shout() {
    if (!s || s.phase !== 'till' || (s.shoutT ?? -9) > clock - 1.4) return;
    s.shoutT = clock;
    say('You', pickLine(BAG_LINES.shout));
    if (s.bat > 0) { s.bat = 0; s.reply = { at: clock + 0.9, text: pickLine(BAG_LINES.dropBat) }; }
    else if (s.stall > 0) { s.stall = 0; s.reply = { at: clock + 0.9, text: pickLine(BAG_LINES.obey) }; }
  }
  function leave(line) {
    if (!s || s.phase === 'out' || s.phase === 'gone') return;
    s.phase = 'out'; s.t = 0; s.bat = 0; s.stall = 0; s.reply = null;
    s.take = loot();
    elHud.hidden = true;
    say('You', line || pickLine(BAG_LINES.leave));
  }

  // out on the footpath: pay, call the cops
  function finish() {
    const q = s, shop = q.shop, take = q.take || 0, lv = shop.risk - 1;
    teardown();
    cm.placePerson(shop.x, groundAt(shop.x, shop.z, 'person'), shop.z, shop.h);
    cameraSystem.resetForTeleport?.();
    if (take > 0) {
      ref.missionSystem.addMoney(take);
      shop.cool = T.robCooldown[lv];
      tally.add(shop.id);
      try { localStorage.setItem(TALLY, JSON.stringify([...tally])); } catch { /* storage unavailable */ }
      hot = { cash: (hot?.cash || 0) + take, t: 0 };
    } else shop.cool = 60;
    const stars = take > 0 ? Math.min(5, T.robStars[lv] + (q.alarm ? 1 : 0)) : 1;
    ref.wanted?.alarm?.(stars);
    const n = stores.filter((x) => tally.has(x.id)).length;
    msg(take > 0 ? `${dollars(take)} from ${shop.name}. Get away to keep it. Shops robbed: ${n} of ${stores.length}.` : 'You left with nothing, and they rang the cops anyway.', 6);
    q.done = true;
  }
  function teardown() {
    const inside = s?.inside;
    cast?.setActor(KEY, null, null);
    cast?.setPlayerPose(null); cast?.setPlayerAction(null); cast?.setStreetConversation(null);
    cast?.setSpeaking('player', false); cast?.setExpression?.('player', null);
    if (s) { cameraSystem.camera.fov = s.fov0; cameraSystem.camera.updateProjectionMatrix(); }
    if (room) { room.group.visible = false; bagProp.visible = batProp.visible = false; }
    voices?.stopStory?.();
    light(false);
    s = null;
    el.hidden = true;
    document.body.classList.remove('cinematic', 'holdup');
    if (inside) document.body.classList.remove('in-room');
  }

  /** Busted or shot before the heat was off: the takings are gone */
  function caught(why) {
    if (!hot) return;
    const cash = Math.min(hot.cash, ref.missionSystem.money ?? hot.cash);
    hot = null;
    if (cash > 0) { ref.missionSystem.addMoney(-cash); msg(why === 'busted' ? `The cops took back the ${dollars(cash)} from the hold-up.` : `The ${dollars(cash)} from the hold-up is gone.`, 5); }
  }

  // ---- input ---------------------------------------------------------------------------------------------------------
  const HOLD_KEYS = ['Space', 'KeyQ'];
  window.addEventListener('keydown', (e) => {
    if (!s) return;
    if (e.ctrlKey || e.metaKey || /^F\d/.test(e.code)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (s.phase === 'scene') { if (['Escape', 'Enter', 'NumpadEnter', 'Space'].includes(e.code)) till(); }
    else if (s.phase === 'till') {
      if (HOLD_KEYS.includes(e.code)) s.held[e.code] = true;
      else if (e.code === 'KeyE') shout();
      else if (e.code === 'KeyF' || e.code === 'Escape') leave();
    }
  }, true);
  window.addEventListener('keyup', (e) => { if (s) delete s.held[e.code]; }, true);
  window.addEventListener('mousedown', (e) => { if (s && e.button === 2) s.held.mouse = true; }, true);
  window.addEventListener('mouseup', (e) => { if (s && e.button === 2) delete s.held.mouse; }, true);
  window.addEventListener('contextmenu', (e) => { if (s) e.preventDefault(); }, true);
  window.addEventListener('blur', () => { if (s) s.held = {}; });
  elSkip.addEventListener('click', (e) => { e.stopPropagation(); if (s?.phase === 'scene') till(); });
  btn.hold.addEventListener('pointerdown', (e) => { e.preventDefault(); try { btn.hold.setPointerCapture(e.pointerId); } catch { /* no such pointer */ } if (s) s.held.btn = true; });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.hold.addEventListener(ev, () => { if (s) delete s.held.btn; });
  btn.shout.addEventListener('click', (e) => { e.stopPropagation(); shout(); });
  btn.grab.addEventListener('click', (e) => { e.stopPropagation(); if (s?.phase === 'till') leave(); });

  function pads() {
    const g = navigator.getGamepads?.().find((q) => q);
    const down = (i) => !!g?.buttons?.[i]?.pressed || (g?.buttons?.[i]?.value ?? 0) > 0.5;
    const now = { a: down(0), b: down(1), x: down(2), lt: down(6) };
    const edge = (k) => now[k] && s.pad[k] === false;
    if (s.phase === 'scene' && (edge('a') || edge('b'))) till();
    else if (s.phase === 'till') { if (edge('x')) shout(); if (edge('b')) leave(); }
    s.padHold = now.lt || (now.a && s.phase === 'till');
    s.pad = now;
  }

  // ---- per frame -----------------------------------------------------------------------------------------------------
  const reachAt = (P, side, y, fwd, w) => ({ x: P.x + side * 0.31, y: P.y + y, z: P.z + fwd, w, left: side > 0 });
  const _h = new THREE.Vector3(), _q = new THREE.Quaternion();

  function stepTill(dt, holding) {
    s.tillT += dt;
    if (s.reply && clock >= s.reply.at) { say('Clerk', s.reply.text); s.reply = null; }
    if (holding) s.idle = 0; else s.idle += dt;
    // gun off them too long: the alarm, then the bat
    if (s.idle > 5 && !s.alarm) alarm();
    if (s.idle > 9 && !s.bat && !s.batted) bat();
    const ev = s.events[0];
    if (ev && s.frac >= ev.at) {
      s.events.shift();
      if (ev.kind === 'stall') { s.stall = 1; say('Clerk', pickLine(BAG_LINES.stall)); }
      else if (ev.kind === 'plead') { s.plead = 2.5; say('Clerk', pickLine(BAG_LINES.plead)); }
      else if (ev.kind === 'alarm') alarm();
      else bat();
    }
    s.plead = Math.max(0, s.plead - dt);
    if (s.bat > 0) {
      s.bat -= dt;
      if (s.bat <= 0) { // swung
        const hp = ref.gameplay?.health ?? 100;
        ref.gameplay?.hurtPlayer?.(Math.min(18, Math.max(0, hp - 5)));
        leave('Ow! Alright, alright, I\'m going!');
        return;
      }
    } else if (holding && !s.stall) s.frac = Math.min(1, s.frac + (dt / s.secs) * (s.plead > 0 ? 0.45 : 1));
    if (s.frac >= 1) { s.full1 = true; leave(pickLine(BAG_LINES.full)); }
    else if (s.tillT > 45) leave('Sirens. Time to go.');
  }
  function alarm() { s.alarm = true; say('Clerk', pickLine(BAG_LINES.alarm)); }
  function bat() { s.batted = true; s.bat = 3.2; s.stall = 0; say('Clerk', pickLine(BAG_LINES.bat)); }

  function update(dt) {
    clock += dt;
    if (hot) {
      if (ref.gameplay?.state?.dying) caught('wasted');
      else if (!s && (ref.wanted?.stars ?? 0) === 0) { hot.t += dt; if (hot.t > 4) { msg(`Clean getaway. The ${dollars(hot.cash)} is yours.`, 4); hot = null; } } else hot.t = 0;
    }
    if (!s) { elFade.style.opacity = '0'; return; }
    s.t += dt;
    cm.resetInput();
    if (s.line) { s.line.t += dt; if (s.line.t > s.line.dur && s.phase === 'till') { elSay.hidden = true; s.line = null; } }
    const me = cm.entities.person;
    if (s.phase === 'in') {
      elFade.style.opacity = String(Math.min(1, s.t / FADE));
      if (s.t >= FADE && (!cast || cast.isLoaded(s.shop.model) || s.t > 8)) { enterRoom(); s.phase = 'scene'; beat(0); }
      else return;
    }
    pads();
    if (!s || s.done) return;
    elFade.style.opacity = String(s.phase === 'scene' && s.bi === 0 ? Math.max(0, 1 - s.t / FADE) : s.phase === 'out' ? Math.min(1, Math.max(0, (s.t - 1.4) / FADE)) : 0);
    const P = world(SPOTS.clerk), stand = world(SPOTS.player), door = world(SPOTS.door);
    const b = s.phase === 'scene' ? s.beats[s.bi] : null;
    const holding = s.phase === 'till' && (Object.keys(s.held).length > 0 || !!s.padHold);
    let at = stand, heading = Math.PI, gun = false;
    if (s.phase === 'scene') {
      if (s.bi === 0) {
        const k = Math.min(1, s.t / 2.2), x = door.x + (stand.x - door.x) * k, z = door.z + (stand.z - door.z) * k;
        at = { x, y: Y, z };
        heading = k < 1 ? Math.atan2(stand.x - door.x, stand.z - door.z) : Math.PI;
        cast?.setPlayerPose(k < 1 ? { x, y: Y, z, heading, speed: Math.hypot(stand.x - door.x, stand.z - door.z) / 2.2 } : null);
      } else cast?.setPlayerPose(null);
      gun = s.bi >= 2 || (s.bi === 1 && s.t > 0.35);
      if (s.t >= b.dur) beat(s.bi + 1);
    } else if (s.phase === 'till') { gun = true; stepTill(dt, holding); }
    else if (s.phase === 'out') { gun = true; if (s.t >= 1.4 + FADE) { finish(); return; } }
    if (!s) return;
    me.position.set(at.x, Y, at.z); me.heading = heading; me.speed = 0;

    // the player: the gun up on them (lowered a little when not held on them in the till)
    const up = gun && (s.phase !== 'till' || holding);
    cast?.setPlayerWeapon({ id: 'pistol', armed: gun, aiming: up, yaw: heading, pitch: up ? -0.02 : 0 });
    cast?.hidePlayer?.(false);
    cast?.setExpression?.('player', gun ? 'angry' : null);

    // the shopkeeper
    const bb = s.phase === 'scene' ? s.beats[s.bi] : null;
    const scared = s.phase !== 'scene' || !!bb?.hands;
    const batting = s.bat > 0;
    let reach = [];
    const tremble = Math.sin(clock * 13) * 0.012;
    if (scared && !batting) {
      const w = s.phase === 'scene' && s.bi === 2 ? Math.min(1, s.t / 0.35) : 1;
      reach = [-1, 1].map((sd) => reachAt(P, sd, 1.76 + tremble, 0.14, w));
      if (s.phase === 'till' && !s.stall && holding) { // one hand in the till, then into the bag
        const k = (Math.sin(clock * 3.4) + 1) / 2, till = world(SPOTS.till, SPOTS.till.y + 0.08), bag = world(SPOTS.bag, SPOTS.bag.y + 0.3);
        reach[0] = { x: till.x + (bag.x - till.x) * k, y: till.y + (bag.y - till.y) * k + Math.sin(k * Math.PI) * 0.12, z: till.z + (bag.z - till.z) * k, w: 1, left: false };
      }
    } else if (batting) reach = [reachAt(P, -1, 1.7 + Math.sin(clock * 9) * 0.05, 0.25, 1)];
    cast?.setActor(KEY, s.shop.model, { x: P.x, y: Y, z: P.z, heading: 0, ease: 6, reach }, batting ? 'angry_idle' : scared ? 'nervous_idle' : 'idle');
    cast?.setExpression?.(KEY, batting ? 'angry' : scared ? (s.phase === 'scene' && s.bi === 2 ? 'surprised' : 'worried') : null);
    if (scared && !batting) { cast?.setHand?.(KEY, 'left', 'open'); if (!s.stall && !holding) cast?.setHand?.(KEY, 'right', 'open'); else cast?.setHand?.(KEY, 'right', 'relaxed'); }
    else { cast?.setHand?.(KEY, 'left', null); cast?.setHand?.(KEY, 'right', batting ? 'fist' : null); }
    batProp.visible = false;
    if (batting && cast?.handPos(KEY, false, _h, _q)) { batProp.position.copy(_h); batProp.rotation.set(-0.35 + Math.sin(clock * 9) * 0.15, 0, -0.3); batProp.visible = true; }
    bagProp.scale.set(1 + s.frac * 0.5, 0.6 + s.frac * 0.8, 1 + s.frac * 0.5);

    // who is talking: lips and heads
    const L = s.line, talking = L && L.t < L.dur - 0.3;
    cast?.setSpeaking('player', talking && L.who === 'You');
    cast?.setSpeaking(KEY, talking && L.who === 'Clerk');
    if (L) cast?.setStreetConversation({ k: L.k, speaker: L.who, addressee: L.who === 'You' ? 'Clerk' : 'You', mood: L.who === 'You' ? 'talk_angry' : 'talk_nervous', question: /\?\s*$/.test(L.text), lineT: L.t, left: Math.max(0, L.dur - 0.3 - L.t) });

    // the till's HUD
    if (s.phase === 'till') {
      elMoney.textContent = `In the bag: ${dollars(loot())}`;
      elFill.style.width = `${Math.round(s.frac * 100)}%`;
      elWarn.textContent = batting ? `THEY'VE GOT A BAT! Shout at them! ${Math.ceil(s.bat)}` : s.stall ? 'They\'re stalling. Shout at them!' : s.alarm ? 'Silent alarm tripped: the cops are on their way' : holding ? 'Keep it on them...' : 'Hold the gun on them to fill the bag';
      btn.hold.classList.toggle('on', holding);
      btn.shout.classList.toggle('now', batting || !!s.stall);
    }
  }

  // ---- the camera ----------------------------------------------------------------------------------------------------
  // [eye], [look at], in the room's frame; the walls are all well clear of these
  const SHOTS = {
    wide: [[-1.85, 2.35, 3.05], [0.6, 1.0, -0.8]],
    side: [[2.9, 1.65, -0.35], [-0.35, 1.3, -1.05]],
    overYou: [[0.6, 1.82, 1.35], [-0.3, 1.45, -2.15]],
    overClerk: [[-1.25, 1.85, -2.9], [-0.05, 1.4, 0.05]],
    till: [[1.25, 2.1, 1.85], [-0.45, 1.15, -1.6]],
    out: [[2.9, 1.65, -0.35], [-0.35, 1.3, -1.05]]
  };
  const _eye = new THREE.Vector3(), _look = new THREE.Vector3();
  function applyCamera(dt) {
    if (!s || !s.inside) return false;
    const [e, l] = SHOTS[s.phase === 'out' ? 'out' : s.shot];
    const o = s.shop;
    _eye.set(o.x + e[0], Y + e[1], o.z + e[2]); _look.set(o.x + l[0], Y + l[1], o.z + l[2]);
    if (s.cam !== s.shot) { s.cam = s.shot; s.eye = _eye.clone().add(new THREE.Vector3().subVectors(_eye, _look).multiplyScalar(0.08)); }
    s.eye.lerp(_eye, Math.min(1, dt * 0.9));
    const cam = cameraSystem.camera;
    const fov = innerWidth < innerHeight ? 68 : 46;
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cameraSystem.currentPos.copy(s.eye); cameraSystem.currentLookAt.copy(_look);
    cam.position.copy(s.eye); cam.lookAt(_look); cam.updateMatrixWorld();
    return true;
  }

  return {
    start, update, applyCamera, caught, shout,
    leave: () => { if (s?.phase === 'till') leave(); },
    skip: () => { if (s?.phase === 'scene') till(); },
    get active() { return !!s; },
    get inside() { return !!s?.inside; },
    get exitSpot() { return s ? { x: s.shop.x, y: groundAt(s.shop.x, s.shop.z, 'person'), z: s.shop.z, heading: s.shop.h } : null; },
    get tally() { return [...tally]; },
    get hot() { return hot?.cash || 0; },
    /** For scripted checks */
    get state() { return s ? { phase: s.phase, beat: s.bi, t: s.t, frac: s.frac, full: s.full, loot: loot(), stall: !!s.stall, bat: s.bat > 0, alarm: s.alarm, shot: s.shot, shop: s.shop.id } : null; },
    /** For scripted checks: hold the gun on them without a key; set what they try next */
    set forceHold(v) { if (s) { if (v) s.held.test = true; else delete s.held.test; } },
    set events(v) { if (s) s.events = v; }
  };
}
