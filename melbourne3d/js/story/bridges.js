// js/story/bridges.js: the links between the parts of the new story (?rat). Two sorts:
//
// A CALL (`call`): the part is passed and the player keeps playing where they are ("Take a drive"). After 35 to 50 s of
// driving (60 s on foot), or at once with Skip / Enter, the phone rings; it answers itself after 10 s. The call over, the
// player drives to the place themselves (`steps`: the next part's steps, the first one being that trip) and arriving
// carries the part on. No black card, no teleport.
//   call: { from: 'Davo', lines: [[who, text], ...] | part: the next part's own step whose film holds the call,
//           rider: true (the passenger takes it on his own phone and tells you) }
//   steps(next part's steps) -> the steps as played after the call
//
// A SCREEN LINK: a few seconds, then control.
//   out: [back, up] metres the camera pulls off the last moment (null: it ends on black already),
//   card: ['WHEN', 'where'] | null, caption: small words over the wide shot, quiet: no title over what follows,
//   est: { on: 'player' | [x, z], turn: deg, from: [x, y, z], to: [x, y, z], look: [x, y, z] }, ring: the phone, over its end
import * as THREE from 'three/webgpu';
import { giveProp } from './props.js';

const RUSSELL = { x: 228, z: -694, label: 'Russell St x La Trobe St' };

export const BRIDGES = {
  R1: { // (the drive to Smith Street is part 2's own; its call was that part's first film)
    call: { from: 'Davo', part: 0 }, steps: (s) => s.slice(1)
  },
  R2: {
    call: { from: 'Little G', lines: [['Little G', "Bro, meet me on Clarendon Street. It's about Brayden."]] },
    steps: (s) => [{ text: 'Meet Little G on Clarendon Street.', at: { place: 'CLAR_WHITE' }, r: 16, car: true }, ...s]
  },
  R3: {
    call: { from: 'Davo', lines: [['Davo', "It's tonight, mate. The casino. Come and get me, and wear something nice."]] },
    steps: (s) => [{ text: 'Pick up Davo on Russell Street.', at: { x: RUSSELL.x, z: RUSSELL.z }, r: 16, car: true,
      actors: [{ key: 'davo_wait', who: 'Davo', waits: true, anim: 'wave', at: { x: RUSSELL.x + 9, z: RUSSELL.z + 9 }, face: 'player' }] }, ...s]
  },
  R4: { // (the drive to the dock is part 5's own, so it comes first; then "Meanwhile", then the walk to the boat)
    sky: 'midnight', call: { from: 'Davo', part: 0 }, steps: (s) => [s[2], s[1], ...s.slice(3)]
  },
  // (the arrest ends on its own TEN YEARS LATER card and the phone in the evidence bag: no second card, straight to the walls)
  R5: { out: null, card: null, caption: ['2026', 'Pentridge Prison · D Division'], ring: true,
    est: { on: [-70, -4306], from: [10, 17, 78], to: [2, 14, 66], look: [-8, 3, 30] } },
  R6: { out: [0, 0], card: null, est: null, quiet: true }, // (already in the getaway car: straight on)
  R7: { call: { from: 'Davo', rider: true, lines: [['Davo', "Vince said yes. Lygon Street, his table. I don't like it, mate."]] }, steps: (s) => s },
  R8: { out: [0.5, 3], card: null, est: null } // (the party opens on its own THAT NIGHT card)
};

const OUT = 1.5, FADE = 0.7, CARD = 1.0, EST = 1.8;
const CSS = `
.br { position: fixed; inset: 0; z-index: 80; pointer-events: none; color: #fff; font-family: Inter, system-ui, sans-serif; }
.br u, .br s { position: absolute; left: 0; right: 0; height: 11vh; background: #000; text-decoration: none; transition: transform .7s ease; }
.br u { top: 0; transform: translateY(-101%); } .br s { bottom: 0; transform: translateY(101%); }
.br.bars u, .br.bars s { transform: none; }
.br .br-black { position: absolute; inset: 0; background: #000; opacity: 0; }
.br .br-card { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 20px; }
.br .br-card b, .br-title b { font: 700 clamp(16px, 3vw, 26px)/1.2 Inter, system-ui, sans-serif; letter-spacing: .2em; text-transform: uppercase; }
.br .br-card small, .br-title small { display: block; margin-top: 8px; font: 500 12px/1.3 Inter, system-ui, sans-serif; letter-spacing: .24em; text-transform: uppercase; opacity: .75; }
.br .br-card.low { justify-content: flex-end; align-items: flex-start; padding: 0 5vw 14vh; text-shadow: 0 2px 8px #000; }
.br-title { position: fixed; left: 4vw; bottom: 22vh; z-index: 31; color: #fff; text-shadow: 0 2px 8px #000; pointer-events: none; opacity: 0; transition: opacity .6s; }
.br-money { position: fixed; right: 18px; top: 64px; z-index: 31; font: 700 16px/1 Inter, system-ui, sans-serif; color: #8ee07a; text-shadow: 0 1px 4px #000; pointer-events: none; }
.br-skip { position: fixed; left: 18px; top: 214px; z-index: 81; padding: 8px 14px; border: 1px solid rgba(255,255,255,.5); border-radius: 999px; background: rgba(0,0,0,.45); color: #fff; font: 600 13px Inter, system-ui, sans-serif; cursor: pointer; }
.br-skip.film { left: auto; right: 18px; top: auto; bottom: calc(11vh + 12px); }
body.br-call :is(.gm-big, .br-money, .br-title, .gp-prompt, .gm-event, .mu-toast, #potato-hint) { visibility: hidden !important; }
/* (small screens: the story's Skip mission button goes down the left, clear of the job's box, the money and the arrow) */
body.br-story .gm-skipjob { top: 176px; } /* (clear of the money) */
@media (max-width: 1000px) { body.br-story .gm-skipjob { right: auto; left: 18px; top: 214px; } }
.br-skip[hidden], .br[hidden] { display: none; }
body.bridging :is(#hud-cluster, #minimap-card, .gp-speedo, .gp-prompt, .gp-weapon, .gp-hp, .gp-shield, .gp-name, .gm-money, .gm-timer, .gm-objective, .gm-pointer, #touch-controls, .mu-touch, header, .toolbar) { opacity: 0 !important; transition: opacity .6s; }
body.bridging :is(.gm-big, .gm-cut, .gm-sub, .shot-line, .gm-skip, .gm-skipjob, .mu-toast, #potato-hint) { display: none !important; }`;

const smooth = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };

export function createBridge({ cameraSystem, controllerManager, phone, voices, sub, onCalling = () => {} }) {
  let run = null, wait = null, root = null, ui = null, shown = 0, coin = 0;
  const last = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 50 };
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
  const sound = (v) => { const a = window.__city?.audio; if (a) a.duck = v; };
  const log = []; // what has been played (for scripted checks)

  function build() {
    if (root) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    document.body.classList.add('br-story');
    const el = (cls, tag = 'div') => { const e = document.createElement(tag); e.className = cls; document.body.append(e); return e; };
    root = el('br');
    root.hidden = true;
    root.innerHTML = '<div class="br-black"></div><u></u><s></s><div class="br-card"><b></b><small></small></div>';
    ui = { black: root.querySelector('.br-black'), card: root.querySelector('.br-card'), b: root.querySelector('b'), small: root.querySelector('small'),
      title: el('br-title'), money: el('br-money'), skip: el('br-skip', 'button') };
    ui.skip.type = 'button'; ui.skip.textContent = 'Skip'; ui.skip.hidden = true;
    ui.skip.addEventListener('click', (e) => { e.stopPropagation(); ui.skip.blur(); skip(); });
    window.addEventListener('keydown', (e) => {
      const film = run && ['Escape', 'Enter', 'NumpadEnter'].includes(e.code);
      if (!film && !(wait && (e.code === 'Enter' || e.code === 'NumpadEnter'))) return; // (in free play, Esc is still the menu)
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) skip();
    }, true);
  }
  function words(card, low = false) {
    ui.b.textContent = card?.[0] || '';
    ui.small.textContent = card?.[1] || '';
    ui.card.classList.toggle('low', low);
  }

  // ---- the call ------------------------------------------------------------------------------------------------------
  /** A part is passed and the player plays on. `alive()`: nothing else has been started; `ringing()` as the phone goes
   *  (the sky turns); `done()`: heard, on to the trip */
  function call(data, { from, lines, rider, alive, ringing, done, money }) {
    build();
    wait = { from, lines, rider, alive, ringing, done, phase: 'drive', drive: 0, foot: 0, total: 0, ringAt: 35 + Math.random() * 15, k: -1, t: 0, pos: null, data };
    toast(money);
    ui.skip.hidden = false; ui.skip.classList.remove('film');
    log.push({ call: from });
  }
  function toast(money) { build(); ui.money.textContent = money || ''; coin = money ? 4 : 0; beside(); }
  function beside() { // (the "+$" sits just left of the money, never over anything said)
    const r = document.querySelector('.gm-money')?.getBoundingClientRect();
    if (!r?.width) return;
    ui.money.style.top = `${Math.round(r.top + r.height / 2 - 8)}px`;
    ui.money.style.right = `${Math.round(innerWidth - r.left + 10)}px`;
  }
  function hush(on) { document.body.classList.toggle('br-call', on); onCalling(on); }
  function ringNow() {
    const w = wait;
    w.phase = 'ring';
    w.ringing?.();
    hush(true);
    if (w.rider) { talk(); return; }
    const ok = phone.ring({ from: w.from, noDecline: true, autoAnswer: 10, ringFor: 60, onAnswer: () => { if (wait === w) talk(); }, onHangUp: () => { if (wait === w) heard(); } });
    if (!ok) { w.phase = 'drive'; hush(false); } // (someone else is on the line: next frame)
  }
  function talk() {
    wait.phase = 'talk'; wait.k = -1; wait.t = 0; wait.line = { busy: false, gap: 0 };
    if (wait.rider) giveProp('passenger', 'phone');
  }
  function heard() {
    const w = wait;
    drop();
    w.done();
  }
  function drop() {
    if (!wait) return;
    if (wait.rider) giveProp('passenger', null);
    if (wait.phase !== 'drive') { phone.end(); voices?.stopStory?.(); }
    wait = null;
    hush(false);
    if (ui) ui.skip.hidden = true;
  }
  function waiting(dt) {
    const w = wait;
    if (!w.alive()) return drop();
    const p = controllerManager.getActiveEntity().position, moved = w.pos ? Math.hypot(p.x - w.pos.x, p.z - w.pos.z) : 0;
    w.pos = { x: p.x, z: p.z };
    if (w.phase === 'drive') {
      w.total += dt;
      if (controllerManager.activeMode !== 'car') w.foot += dt;
      else if (moved > dt * 2) w.drive += dt;
      if (w.drive >= w.ringAt || w.foot >= 60 || w.total >= 90) ringNow();
    } else if (w.phase === 'talk') {
      const l = w.line;
      w.t += dt;
      if (l.busy && w.t > l.max) l.busy = false;
      if (l.busy) return;
      l.gap += dt;
      if (w.k >= 0 && l.gap < 0.4) return;
      if (w.k + 1 >= w.lines.length) { if (l.gap > 0.8) { phone.end(); heard(); } return; }
      const [who, text] = w.lines[++w.k], line = w.line = { busy: true, gap: 0, max: 0 };
      const said = voices?.sayText(text, { subtitle: false, who, phone: !w.rider && who !== 'You', tag: 'phone', onEnd: () => { line.busy = false; } });
      const secs = said ? said.duration * (said.speech ? 1.3 : 1) : 0.8 + text.length / 14;
      w.t = 0; line.max = secs * 1.5 + 1.5;
      if (!said) { line.busy = false; line.gap = -secs; }
      sub(`${who}: ${text}`, secs + 0.6);
    }
  }

  // ---- the screen link -----------------------------------------------------------------------------------------------
  function show(phase) {
    build();
    run.phase = phase; run.t = 0;
    root.hidden = false;
    ui.skip.hidden = false; ui.skip.classList.add('film');
    document.body.classList.add('bridging');
  }
  /** The end of a part. `alive()`: false once the player has gone elsewhere; `black()` is called once the screen is black
   *  (it passes this part and starts the next, which calls `into`) */
  function out(data, { alive, black, money }) {
    run = { data, alive, black };
    show(data.out ? 'out' : 'fade');
    words(null);
    toast(money);
    ui.black.style.opacity = data.out ? '0' : '1';
    run.from = last.pos.clone(); run.fromQuat = last.quat.clone(); run.fov = last.fov;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(run.fromQuat);
    run.look = run.from.clone().addScaledVector(dir, 8);
    const [back, up] = data.out || [0, 0];
    run.to = run.from.clone().addScaledVector(_p.set(dir.x, 0, dir.z).normalize(), -back);
    run.to.y += up;
    requestAnimationFrame(() => root.classList.add('bars'));
    log.push({ link: 'out' });
  }
  /** The next part is set up under black. `ready()`: its car is there; `open()` hands over to it */
  function into(data, { alive, ready, open }) {
    const skipped = run?.skipped;
    run = { data, alive, ready, open, skipped };
    show('card');
    root.classList.add('bars');
    ui.black.style.opacity = '1';
    words(skipped ? null : data.card);
    ui.money.textContent = '';
    sound(0);
  }
  function release() {
    const { open } = run;
    end();
    open();
  }
  function end() {
    run = null;
    sound(1);
    if (!root) return;
    root.hidden = true;
    ui.skip.hidden = true;
    root.classList.remove('bars');
    words(null);
    document.body.classList.remove('bridging', 'cinematic');
  }
  function skip() {
    if (wait) { // (ring at once; while they talk, that's the call heard)
      if (wait.phase === 'drive') ringNow();
      else if (wait.phase === 'ring') phone.answer();
      else { phone.end(); heard(); }
      return;
    }
    if (!run || run.skipped) return;
    run.skipped = true;
    ui.black.style.opacity = '1';
    words(null);
    if (run.black) { const go = run.black; run.black = null; go(); }
  }
  // the wide shot's frame: on the player (in the car or on foot), or a fixed spot
  function frame(e) {
    if (e.on === 'player') {
      const o = controllerManager.getActiveEntity();
      return { x: o.position.x, z: o.position.z, turn: o.heading || 0 };
    }
    return { x: e.on[0], z: e.on[1], turn: ((e.turn || 0) * Math.PI) / 180 };
  }
  function place(f, [x, y, z], v) {
    const c = Math.cos(f.turn), s = Math.sin(f.turn);
    return v.set(f.x + x * c + z * s, controllerManager.getGroundHeight(f.x, f.z, 'person') + y, f.z - x * s + z * c);
  }
  /** A part's name, small, as the player gets there */
  function title(name, small) {
    build();
    ui.title.innerHTML = '';
    const b = document.createElement('b'), s = document.createElement('small');
    b.textContent = name; s.textContent = small;
    ui.title.append(b, s);
    ui.title.style.opacity = '1';
    shown = 3.5;
  }
  /** The Skip buttons step down out of the way of the distance arrow when it is pinned over them */
  let looked = 0;
  function dodge(dt) {
    if ((looked -= dt) > 0 || !root) return;
    looked = 0.2;
    const a = document.querySelector('.gm-pointer.on')?.getBoundingClientRect();
    for (const b of [ui.skip, document.querySelector('.gm-skipjob')]) {
      if (!b) continue;
      const r = b.getBoundingClientRect(), was = parseFloat(b.style.marginTop) || 0, top = r.top - was;
      const over = a && r.width && a.left < r.right && a.right > r.left && a.top < top + r.height && a.bottom > top;
      b.style.marginTop = over ? `${Math.round(a.bottom - top + 6)}px` : '';
    }
  }
  function update(dt) {
    dodge(dt);
    if (shown > 0 && (shown -= dt) <= 0) ui.title.style.opacity = '0';
    if (coin > 0 && (coin -= dt) <= 0) ui.money.textContent = '';
    if (wait) waiting(dt);
    if (!run) return;
    if (!run.alive()) return end();
    document.body.classList.add('cinematic');
    run.t += Math.min(dt, 0.1);
    const d = run.data, t = run.t;
    if (run.phase === 'out') {
      sound(1 - 0.6 * smooth(t / OUT));
      if (t >= OUT) { run.phase = 'fade'; run.t = 0; }
    } else if (run.phase === 'fade') {
      ui.black.style.opacity = String(smooth(t / FADE));
      sound(0.4 * (1 - smooth(t / FADE)));
      if (t >= FADE && run.black) { const go = run.black; run.black = null; go(); }
    } else if (run.phase === 'card') {
      sound(smooth((t - CARD * 0.5) / (CARD * 0.5))); // (the next place is heard before it is seen)
      const there = run.ready() || t > 12;
      if (there && (run.skipped || (!d.est && !d.card))) return release();
      if (there && t >= (d.card ? CARD : 0.3)) {
        if (!d.est) return release();
        run.phase = 'est'; run.t = 0;
        words(d.caption, true);
        run.f = frame(d.est);
      }
    } else if (run.phase === 'est') {
      sound(1);
      ui.black.style.opacity = String(1 - smooth(t / 0.5));
      if (d.ring && !run.rang && t > EST - 0.9) { run.rang = true; phone.chime?.(); }
      if (run.skipped || t >= EST) release();
    }
  }
  /** After every other camera has had its say (cam is the game camera or the scene's). True: the link moved it */
  function camera() {
    const cam = cameraSystem.camera;
    if (!run) { last.pos.copy(cam.position); last.quat.copy(cam.quaternion); last.fov = cam.fov; return false; }
    controllerManager.resetInput();
    if (run.phase === 'out' || run.phase === 'fade') {
      if (!run.from) return false;
      const k = smooth((run.phase === 'out' ? run.t : OUT + run.t) / (OUT + FADE));
      cam.position.lerpVectors(run.from, run.to, k);
      _q.setFromRotationMatrix(_m.lookAt(cam.position, run.look, UP));
      cam.quaternion.copy(run.fromQuat).slerp(_q, smooth(k * 2));
      setFov(cam, run.fov);
    } else if (run.f) {
      const e = run.data.est, k = smooth(run.t / EST);
      place(run.f, e.from, _p).lerp(place(run.f, e.to, new THREE.Vector3()), k);
      _q.setFromRotationMatrix(_m.lookAt(_p, place(run.f, e.look, new THREE.Vector3()), UP));
      cam.position.copy(_p); cam.quaternion.copy(_q);
      setFov(cam, 50);
    }
    cam.updateMatrixWorld();
    return true;
  }
  function setFov(cam, fov) { if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); } }

  const api = { call, out, into, update, camera, skip, title, toast, drop, log,
    cancel() { drop(); if (run) end(); },
    get active() { return !!run; }, get phase() { return run?.phase || null; },
    get waiting() { return !!wait; }, get wait() { return wait ? { phase: wait.phase, drive: wait.drive, foot: wait.foot, total: wait.total, ringAt: wait.ringAt, from: wait.from, rider: !!wait.rider } : null; } };
  if (window.__city) window.__city.bridge = api; // (for scripted checks)
  return api;
}
