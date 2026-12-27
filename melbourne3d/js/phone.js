// The player's phone: a handset that slides up in a free corner, rings and buzzes, with Answer and Decline (Comma and
// Full stop on a keyboard). Story calls (js/missions.js), Tess (js/messages.js) and Little G's stories (js/little-g-calls.js)
// go through it. On foot the player holds it to the ear (js/people.js setPlayerPhone); in a car it's on speaker.

const CSS = `
.ph { position: fixed; z-index: 45; width: 264px; box-sizing: border-box; padding: 8px 10px 10px; border-radius: 18px; background: #0b0d12; border: 2px solid #3a404c;
  color: #fff; font: 500 13px/1.35 Inter, system-ui, sans-serif; box-shadow: 0 10px 34px rgba(0,0,0,.55); transform: translateY(16px); opacity: 0; visibility: hidden;
  transition: transform .25s, opacity .25s, visibility .25s; }
.ph.on { transform: none; opacity: 1; visibility: visible; }
.ph-top { width: 44px; height: 4px; margin: 0 auto 5px; border-radius: 2px; background: #3a404c; }
.ph-row { display: flex; align-items: center; gap: 8px; }
.ph-who { flex: 1; min-width: 0; }
.ph-who b { display: block; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ph-who i { display: block; font-style: normal; font-size: 11px; color: #8ee07a; }
.ph button { position: relative; flex: none; width: 50px; height: 50px; border: 0; border-radius: 50%; color: #fff; font: 700 9px/1.1 Inter, system-ui, sans-serif; text-transform: uppercase; cursor: pointer; padding: 0; touch-action: manipulation; }
.ph button span { display: block; font-size: 20px; line-height: 22px; }
.ph button kbd { position: absolute; right: -4px; bottom: -3px; min-width: 14px; padding: 0 3px; border: 1px solid #8a92a0; border-radius: 4px; background: #0b0d12; font: 700 10px/13px ui-monospace, monospace; text-transform: none; }
.ph .ph-yes { background: #1f9d47; }
.ph .ph-no { background: #d0363c; }
.ph.ringing .ph-yes { animation: ph-buzz .4s ease-in-out infinite alternate; }
/* in a call: a slim bar (caller, timer, End); the words are in the game's subtitles */
.ph.call { width: 208px; padding: 4px 6px 4px 12px; border-radius: 27px; }
.ph.call .ph-yes, .ph.call .ph-top, .ph.call .ph-no span { display: none; }
.ph.call .ph-no { width: 56px; height: 44px; border-radius: 22px; font-size: 12px; }
@keyframes ph-buzz { from { transform: rotate(-9deg); } to { transform: rotate(9deg); } }
@media (pointer: coarse) { .ph button kbd { display: none; } }
@media (prefers-reduced-motion: reduce) { .ph, .ph.ringing .ph-yes { transition: none; animation: none; } }
`;

export const ANSWER_KEY = 'Comma', DECLINE_KEY = 'Period';

export function createPhone({ audio = () => null, controllerManager = null, cast = null, voices = null } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const el = document.createElement('div');
  el.className = 'ph';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Phone');
  el.innerHTML = `<div class="ph-top"></div><div class="ph-row"><div class="ph-who"><b></b><i></i></div>
    <button type="button" class="ph-no" aria-label="Decline"><span>\u2715</span><em></em><kbd>.</kbd></button>
    <button type="button" class="ph-yes" aria-label="Answer"><span>\u260E</span>Answer<kbd>,</kbd></button></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  let state = 'idle', call = null, t = 0, ringIn = 0, pending = null;
  // nobody rings a kangaroo (js/kangaroo-player.js): the call waits, and rings once the player has changed back
  const held = () => !!controllerManager?.beast;

  // Where it goes: ringing, the lowest free spot; in a call, the highest (kept for the whole call). Clear of buttons,
  // sticks, the radar, the other HUD panels and subtitles showing, and of the middle of the view, where the player stands
  function place() {
    const W = innerWidth, H = innerHeight, talking = state === 'call', w = el.offsetWidth || 264, h = el.offsetHeight || 90;
    const taken = [{ left: W / 2 - Math.min(70, W * 0.16), right: W / 2 + Math.min(70, W * 0.16), top: H * 0.36, bottom: H * 0.9 }];
    for (const e of document.body.querySelectorAll('*')) {
      if (el.contains(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.width * r.height > W * H * 0.4) continue;
      const s = getComputedStyle(e);
      if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) continue;
      const words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (words || e.tagName === 'BUTTON' || e.tagName === 'CANVAS' || s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.borderStyle === 'solid') taken.push(r);
    }
    let best = null;
    for (const x of [W - w - 8, 8, (W - w) / 2]) {
      for (let y = H - h - 8; y >= 8; y -= 4) {
        const cover = taken.reduce((n, r) => n + Math.max(0, Math.min(x + w + 4, r.right) - Math.max(x - 4, r.left)) * Math.max(0, Math.min(y + h + 4, r.bottom) - Math.max(y - 4, r.top)), 0);
        const score = cover * 10000 + (talking ? y : H - h - y); // (free first)
        if (!best || score < best.score) best = { x, y, score };
      }
    }
    el.style.left = `${Math.round(best.x)}px`;
    el.style.top = `${Math.round(best.y)}px`;
  }

  // two short warbles, through the city's master gain (so the sound button mutes it), and a buzz
  const buzz = (p) => { if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(p); };
  function ringOnce() {
    buzz([220, 120, 220]);
    const a = audio(), c = a?.context;
    if (!a?.enabled || !c || c.state !== 'running' || !a.master) return;
    for (const at of [0, 0.34]) {
      const g = c.createGain(), t0 = c.currentTime + at;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.09, t0 + 0.02);
      g.gain.setValueAtTime(0.09, t0 + 0.22);
      g.gain.linearRampToValueAtTime(0, t0 + 0.26);
      g.connect(a.master);
      for (const f of [1318, 1661]) {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.connect(g);
        o.start(t0);
        o.stop(t0 + 0.28);
      }
    }
  }

  function status(s) { if ($('i').textContent !== s) $('i').textContent = s; }
  function close() {
    state = 'idle';
    call = null;
    el.classList.remove('on', 'ringing', 'call');
    buzz(0);
    cast?.setPlayerPhone?.(false);
  }
  /** { from, onAnswer, onDecline, onMiss, onHangUp, ringFor }: false if the phone is already in use */
  function ring(c) {
    if (state !== 'idle' || pending) return false;
    if (held()) { pending = c; return true; }
    call = c; state = 'ringing'; t = 0; ringIn = 0;
    $('b').textContent = c.from;
    status('Incoming call');
    $('.ph-no em').textContent = 'Decline';
    $('.ph-no').hidden = !!c.noDecline;
    el.classList.add('ringing');
    place();
    el.classList.add('on');
    return true;
  }
  function answer() {
    if (state !== 'ringing') return false;
    state = 'call'; t = 0;
    $('.ph-no').hidden = false;
    el.classList.replace('ringing', 'call');
    $('.ph-no em').textContent = 'End';
    buzz(0);
    call.onAnswer?.(); // (its subtitle first, so the bar is put clear of it)
    if (state === 'call') { status('0:00'); place(); }
    return true;
  }
  /** Decline while ringing, hang up while talking */
  function decline() {
    const c = call, was = state;
    if (was === 'idle' || was === 'ringing' && call.noDecline) return false;
    close();
    if (was === 'ringing') c.onDecline?.();
    else { voices?.stopStory?.(); c.onHangUp?.(); }
    return true;
  }
  $('.ph-yes').addEventListener('click', () => answer());
  $('.ph-no').addEventListener('click', () => decline());
  addEventListener('keydown', (e) => {
    if (state === 'idle' || e.repeat || /INPUT|TEXTAREA/.test(e.target?.tagName || '')) return;
    if (e.code === ANSWER_KEY) answer(); else if (e.code === DECLINE_KEY) decline();
  });
  return {
    el, ring, answer, decline, chime: ringOnce,
    /** The call (or the ringing) is over from the other end, without any of the callbacks */
    end() { pending = null; if (state !== 'idle') close(); },
    /** A cut scene takes over: the same, and the voice stops too */
    cancel() { pending = null; if (state === 'idle') return; if (state === 'call') voices?.stopStory?.(); close(); },
    update(dt) {
      if (held()) { if (state === 'ringing') { pending = call; close(); } else if (state === 'call') decline(); }
      else if (pending && state === 'idle') { const c = pending; pending = null; ring(c); }
      if (state === 'idle') return;
      if (document.body.classList.contains('cinematic') || document.body.classList.contains('cutscene')) { this.cancel(); return; }
      t += dt;
      const mode = controllerManager?.activeMode;
      cast?.setPlayerPhone?.(state === 'call' && mode === 'person');
      if (state === 'ringing') {
        ringIn -= dt;
        if (ringIn <= 0) { ringIn = 2.2; ringOnce(); }
        if (call.autoAnswer && t > call.autoAnswer) return answer(); // (nobody is left waiting on it)
        if (t > (call.ringFor ?? 14)) { const c = call; close(); c.onMiss?.(); }
      } else status(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}${mode === 'person' ? '' : ' \u00B7 on speaker'}`);
    },
    get state() { return state; },
    get busy() { return state !== 'idle' || !!pending; },
    /** A call that free roam's tidying must leave ringing (the kangaroo's, js/missions.js) */
    get keep() { return !!call?.keep; },
    get from() { return call?.from || null; }
  };
}
