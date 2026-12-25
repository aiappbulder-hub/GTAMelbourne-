// Young & Jackson from the inside: walk in through the open corner doors (Swanston and Flinders Streets), in place, with no fade and
// no loading. The walls are js/young-jackson.js's, the plan js/pub-layout.js's, the room itself js/pub-interior.js's.
//  - The floor is an extra ground surface for people, always there; the room and its drinkers are built a piece a frame when you come
//    within NEAR metres and thrown away past FAR.
//  - Camera: pulled in along the line to the player so it never goes through a wall, the ceiling or the back bar.
//  - At the bar, F (or a tap on the prompt) buys a pot: $7, a line from the bartender, a little health, and after three a slight sway.
//  - Sound: a murmur of talk made here from noise and a few hummed voices, and the odd glass, through the city's own mix. It is
//    heard from the footpath by the doors.
import * as THREE from 'three/webgpu';
import { createPlacedPeople } from './placed-people.js';
import { settings } from './settings.js';
import { F, WING, H } from './pub-layout.js';

const NEAR = 40, FAR = 65, PRICE = 7;
const LINES = ['Pot of Bunyip. Coldest one on Swanston Street, that.', "There you go. Mind the step on your way out, everyone forgets it.", 'Seven dollars, ta. Tram drivers get theirs for six.', "Cheers. She's a listener, that one on the wall. Tell her anything.", "Get that into you. Kitchen's open till nine.", 'Here you are, love. Bays are four goals up, so keep your voice down.'];
const KIDS = ['One lemonade, extra ice. Cheers!', 'Raspberry lemonade, coming up. Best table is by the fire.'];
const FULL = "That's your limit, champion. Have a water, it's free.", BROKE = "Seven dollars, mate. The view of the bar is free.";

export function createPub({ scene, yj, controllerManager: cm, audioSystem }) {
  if (!yj?.layout) return null;
  const { plan, layout: L } = yj, Y = plan.Y, ref = {};
  const cx = (plan.x0 + plan.x1) / 2, cz = (plan.z0 + plan.z1) / 2;
  const person = () => cm.entities.person;
  const floorAt = (x, z) => { const f = L.floor(x, z); return f === null ? null : Y + f; };
  (cm.extraGround ||= []).push((x, z, mode, y) => (mode !== 'person' || (y !== undefined && y > Y + H) ? null : floorAt(x, z)));
  const isIn = (p) => p.y < Y + H && p.y > Y - 1 && L.inside(p.x, p.z);

  // ---- the people -----------------------------------------------------------------------------------------------------------------
  const { bar, ZB, IX } = L, busy = ZB + 0.92;
  const sitAt = (b, e, d) => (b.along === 'x' ? { x: b.x + e * 0.98, z: b.z - d, heading: e > 0 ? -Math.PI / 2 : Math.PI / 2, sit: 0.48 } : { x: b.x - d, z: b.z + e * 0.98, heading: e > 0 ? Math.PI : 0, sit: 0.48 });
  const round = (t, a, d, pose) => ({ x: t[0] + Math.cos(a) * d, z: t[1] + Math.sin(a) * d, face: t, pose });
  const PEOPLE = [
    { x: bar.x1 - 2.2, z: busy, walk: [[bar.x1 - 2.2, busy], [bar.x1 - 5.2, busy], [bar.x1 - 7.6, busy]], speed: 0.8, waitFace: 0, female: true }, { x: bar.x0 + 2, z: busy, walk: [[bar.x0 + 1.6, busy], [bar.x0 + 4.4, busy]], speed: 0.7, waitFace: 0 },
    { x: L.stools[1][0] + 0.45, z: bar.edge + 0.5, heading: Math.PI, pose: null }, { x: L.stools[4][0] + 0.38, z: bar.edge + 0.55, heading: 2.3, pose: 'talk' }, { x: L.stools[5][0] + 0.42, z: bar.edge + 0.6, heading: -2.2, pose: 'talk' },
    round(L.high[0], 0.4, 0.66, 'talk'), round(L.high[0], 2.7, 0.66, 'talk'), round(L.high[1], 2.2, 0.68, 'phone'), round(L.high[2], 0.2, 0.7, null),
    sitAt(L.booths[0], -1, 0.55), sitAt(L.booths[0], 1, 0.6), sitAt(L.booths[2], 1, 0.7), sitAt(L.booths[3], -1, 0.6), sitAt(L.booths[3], 1, 0.5), sitAt(L.booths[5], -1, 0.6), sitAt(L.booths[5], 1, 0.6)
  ];
  let people = null, room = null, making = null, wait = 0, clock = 0, inside = false, flagged = false;

  function drop() { if (room) { room.dispose(); room = null; yj.showBar(true); } making = null; if (people) people.group.visible = false; }
  async function make() {
    making = 'loading';
    const m = await import('./pub-interior.js').catch((e) => { console.warn('[pub]', e); return null; });
    if (making !== 'loading') return;
    making = m ? m.buildInterior(plan, L) : 'failed';
  }

  // ---- the talk of the room ---------------------------------------------------------------------------------------------------------
  let snd = null, clink = 4;
  function murmur(ctx) { // seven seconds of a dozen people talking at once, too blurred to follow: hummed syllables through mouth-shaped filters
    const sr = 16000, n = sr * 7, buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0); let seed = 5; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let v = 0; v < 12; v++) {
      const pitch = v % 2 ? 175 + r() * 50 : 95 + r() * 35, vol = 0.35 + r() * 0.65; let t = Math.floor(r() * sr), ph = 0;
      while (t < n) {
        const words = 3 + Math.floor(r() * 9);
        for (let w = 0; w < words && t < n; w++) {
          const len = Math.floor(sr * (0.09 + r() * 0.13)), f1 = 300 + r() * 450, f2 = 900 + r() * 1100, p = pitch * (0.92 + r() * 0.2); let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
          const k1 = 2 * Math.exp(-250 / sr) * Math.cos((6.2832 * f1) / sr), k2 = 2 * Math.exp(-350 / sr) * Math.cos((6.2832 * f2) / sr), d1 = Math.exp(-500 / sr), d2 = Math.exp(-700 / sr);
          for (let i = 0; i < len; i++) { ph += p / sr; if (ph > 1) ph -= 1; const src = (ph < 0.1 ? 1 : -0.11) + (r() - 0.5) * 0.18, e = Math.sin((Math.PI * i) / len) ** 0.7; const a = src + k1 * a1 - d1 * a2; a2 = a1; a1 = a; const b = src + k2 * b1 - d2 * b2; b2 = b1; b1 = b; out[(t + i) % n] += (a * 0.03 + b * 0.022) * e * vol; }
          t += len + Math.floor(sr * r() * 0.05);
        }
        t += Math.floor(sr * (0.25 + r() * 1.5));
      }
    }
    let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(out[i])); for (let i = 0; i < n; i++) out[i] *= 0.8 / (m || 1);
    return buf;
  }
  function chink(ctx, vol) { const t = ctx.currentTime; for (const [f, v] of [[2650, 1], [4130, 0.5], [5870, 0.3]]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f * (0.94 + Math.random() * 0.12); g.gain.setValueAtTime(vol * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(g).connect(audioSystem.mix); o.start(t); o.stop(t + 0.3); o.onended = () => { o.disconnect(); g.disconnect(); }; } }
  function sound(dt, p) {
    const ctx = audioSystem?.context; if (!ctx || ctx.state !== 'running' || !audioSystem.mix) return;
    const on = audioSystem.enabled && settings.get('street') && room; const out = Math.max(0, -L.st(p.x, p.z)[0]), d = Math.hypot(p.x - L.door.x, p.z - L.door.z);
    const vol = !on ? 0 : inside ? 0.16 : out < 14 && d < 14 ? 0.07 * (1 - d / 14) : 0;
    if (!snd && vol > 0) { const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = murmur(ctx); src.loop = true; low.type = 'lowpass'; g.gain.value = 0; src.connect(low).connect(g).connect(audioSystem.mix); src.start(); snd = { ctx, src, low, g }; }
    if (!snd) return;
    snd.g.gain.setTargetAtTime(vol, ctx.currentTime, 0.4); snd.low.frequency.setTargetAtTime(inside ? 2400 : 750, ctx.currentTime, 0.3);
    if (!room) { const s = snd; snd = null; s.src.stop(ctx.currentTime + 1.5); s.src.onended = () => { s.src.disconnect(); s.low.disconnect(); s.g.disconnect(); }; }
    if (inside && on && (clink -= dt) <= 0) { clink = 3 + Math.random() * 8; chink(ctx, 0.006 + Math.random() * 0.01); }
  }

  // ---- a drink -----------------------------------------------------------------------------------------------------------------------
  const elPrompt = document.createElement('button'); elPrompt.type = 'button'; elPrompt.className = 'in-prompt'; elPrompt.dataset.pub = '1'; elPrompt.hidden = true; document.body.append(elPrompt);
  let drinks = 0, since = 999, sway = 0, potT = 0, label = '', cool = 0, said = Math.floor(Math.random() * LINES.length);
  const cls = document.body.classList;
  const atBar = () => { const p = person().position; return inside && !!room && cm.activeMode === 'person' && cool <= 0 && !ref.missionSystem?.busy && !cls.contains('cinematic') && !cls.contains('cutscene') && p.z < bar.edge + 1.15 && p.x > bar.x0 - 0.3 && p.x < bar.x1 + 0.3; };
  function order() {
    if (!atBar()) return false;
    const ms = ref.missionSystem, kids = settings.get('kidsMode'), say = (t) => ms?.sub?.(`Bartender: ${t}`, 4.5), p = person().position;
    cool = 4;
    const q = people?.list.slice(0, 2).sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0]; if (q) { q.wait = 5; q.heading = Math.atan2(p.x - q.x, p.z - q.z); q.facing = q.heading; q.pose = 'talk'; setTimeout(() => { q.pose = null; q.facing = null; }, 4500); }
    if ((ms?.money ?? 0) < PRICE) { say(BROKE); return false; }
    if (drinks >= 6 && since < 120 && !kids) { say(FULL); return false; }
    ms?.addMoney?.(-PRICE); drinks = since > 180 ? 1 : drinks + 1; since = 0; potT = 9; said++;
    say(kids ? KIDS[said % KIDS.length] : LINES[said % LINES.length]);
    room.pot.visible = true; room.pot.position.set(Math.min(bar.x1 - 0.2, Math.max(bar.x0 + 0.2, p.x + 0.12)), F + bar.top, bar.edge - 0.02);
    if (ref.gameplay && ref.gameplay.health < 100) ref.gameplay.health = Math.min(100, ref.gameplay.health + 10);
    if (!kids && drinks >= 3) sway = Math.min(1, (drinks - 2) / 3);
    const ctx = audioSystem?.context; if (ctx?.state === 'running' && audioSystem.enabled && audioSystem.mix) chink(ctx, 0.03);
    return true;
  }
  window.addEventListener('keydown', (e) => { if (e.code !== 'KeyF' || e.repeat || /INPUT|SELECT|TEXTAREA/.test(e.target?.tagName || '') || !atBar()) return; e.stopImmediatePropagation(); order(); }, true);
  elPrompt.addEventListener('click', (e) => { e.stopPropagation(); order(); });

  // ---- each frame ---------------------------------------------------------------------------------------------------------------------
  function update(dt, cam) {
    clock += dt; since += dt; cool = Math.max(0, cool - dt); sway = Math.max(0, sway - dt / 60);
    const p = person().position, dx = Math.max(0, Math.abs(p.x - cx) - 12.5, 0), dz = Math.max(0, Math.abs(p.z - cz) - 9), d = Math.min(Math.hypot(dx, dz), cam ? Math.hypot(Math.max(0, Math.abs(cam.x - cx) - 12.5), Math.max(0, Math.abs(cam.z - cz) - 9)) : 1e9);
    const was = inside; inside = cm.activeMode === 'person' && isIn(p);
    if (inside !== was) yj.indoor(inside);
    // (indoors: no getting into cars through the wall, no passers-by; but a wanted player is not safe in here)
    const flag = inside && !(ref.wanted?.stars > 0); if (flag !== flagged) { flagged = flag; cls.toggle('in-room', flag); }
    if (inside !== was) cls.toggle('in-pub', inside); // (the one room a gun may be drawn and fired in: js/gameplay.js freeOnFoot)
    if (!room) {
      if (!making && d < NEAR) make();
      else if (making?.next) { if (d > FAR) drop(); else { const s = making.next(); if (s.done) { making = null; room = s.value; scene.add(room.group); yj.showBar(false); if (!people) people = createPlacedPeople(scene, PEOPLE, (x, z) => floorAt(x, z) ?? plan.path(x, z), { range: 60, seed: 12, name: 'PubPeople' }); } } }
    } else if (d > FAR) { if ((wait += dt) > 1.5) drop(); } else wait = 0;
    if (room && cam) { people.update(dt, cam); if (inside || d < 12) room.telly.update(dt); }
    if (potT > 0 && room) { potT -= dt; room.pot.scale.y = potT > 5 ? 1 : Math.max(0.12, potT / 5); if (potT <= 0) room.pot.visible = false; }
    sound(dt, p);
    const want = atBar() ? (settings.get('kidsMode') ? `Lemonade ($${PRICE})` : `Order a pot ($${PRICE})`) : '';
    if (want !== label) { label = want; elPrompt.hidden = !want; elPrompt.replaceChildren(); if (want) { const kb = document.createElement('kbd'); kb.textContent = 'F'; elPrompt.append(kb, document.createTextNode(want)); } }
  }

  // the camera: where it may be is the plan's to say; in at once, out gently
  let hold = 1;
  function postCamera(camera, look) {
    const p = person().position, near = inside || (cm.activeMode === 'person' && Math.abs(p.y - Y) < 3 && Math.hypot(p.x - L.door.x, p.z - L.door.z) < 5);
    if (!near) { hold = 1; return; }
    const c = camera.position, hx = p.x, hy = p.y + 1.55, hz = p.z, low = inside && c.y > p.y + 2.15; if (low) c.y = p.y + 2.15; // (under the lamps)
    const ok = (k) => L.open(hx + (c.x - hx) * k, hy + (c.y - hy) * k - Y, hz + (c.z - hz) * k);
    let t = 1;
    if (Math.hypot(c.x - hx, c.y - hy, c.z - hz) > 0.4) { let seen = false; for (let i = 1; i <= 32; i++) { const o = ok(i / 32); if (o) seen = true; else if (seen || i > 5) { t = Math.max(0.09, (i - 1) / 32); break; } } }
    hold = t < hold ? t : Math.min(t, hold + 0.035);
    if (hold < 0.999) c.set(hx + (c.x - hx) * hold, hy + (c.y - hy) * hold, hz + (c.z - hz) * hold);
    if ((low || hold < 0.999) && look) camera.lookAt(look);
    if (inside && sway > 0.01) camera.rotateZ(Math.sin(clock * 0.9) * 0.035 * sway);
    if (low || hold < 0.999 || sway > 0.01) camera.updateMatrixWorld();
  }

  return { update, postCamera, order, attach(o) { Object.assign(ref, o); }, layout: L, plan, people: () => people, get inside() { return inside; }, get ready() { return !!room; }, get prompt() { return label; }, get drinks() { return drinks; }, get stats() { return room?.stats; }, get level() { return snd ? snd.g.gain.value : 0; }, WING };
}
