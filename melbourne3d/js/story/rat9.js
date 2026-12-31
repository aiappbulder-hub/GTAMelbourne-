// js/story/rat9.js: "The End", part 9 of the main story (docs/story/SCRIPT_2026.md). The Eureka penthouse at night
// (js/penthouse.js): Tess shakes drinks and pours, Nan pours tea, Brayden goes through the cupboards looking for a dishwasher,
// Snake eats an olive by the lift; Marsh rings; the balcony, the pull back over the city and the last card.
import * as THREE from 'three/webgpu';
import { handToMouth } from './stage.js';
import { pour, makeProp } from './props.js';
import { cuts, kit, at, by, box, onEar } from './rat-kit.js';

export const ROUTES = {};
export const PLACES = { R9_START: { x: -381.2, z: 571, label: 'Eureka Tower' } };

const O = { x: -386, z: 596 };
const P = () => window.__city.penthouse;
const K = kit();
const L = (x, z) => [x - O.x, z - O.z]; // world → the shot's metres
const rad = Math.PI / 180;

/** Every frame indoors: the lift's been taken, faces lit, and the room's camera code told to leave the shot alone */
function inside(t, api) {
  if (!P().inside) P().enter();
  P().film(true);
  K.frame(3.4, 0.7);
  // the glasses, pot and shelves that stay put
  K.once('cupboards', () => {
    const g = makeProp('cloth'); g.clear();
    g.position.copy(api.world(...[L(-380, 604.9)[0], 0, L(-380, 604.9)[1]]));
    box(g, 2.0, 0.85, 0.5, 0x2a1e16, 0, 0.43, 0.25);
    g.userData.doors = [-0.66, 0, 0.66].map((x) => { const d = g.clone(false); d.clear(); d.position.set(x - 0.3, 0.43, -0.02); box(d, 0.6, 0.72, 0.03, 0xb08a5a, 0.3, 0, 0); box(d, 0.04, 0.14, 0.03, 0xd8d2c4, 0.52, 0, -0.03); g.add(d); return d; });
    return g;
  });
}
const doors = (t) => K.get('cupboards')?.userData.doors.forEach((d, i) => { d.rotation.y = Math.max(0, Math.min(1.4, (t * 1.3 - i) * 2)); });

const TESS = { at: L(-390, 601.95), face: 180 };
const YOU = { at: L(-389.2, 600.35), face: 0 };
const DAVO = { at: L(-391.3, 600.2), face: 'You', hold: 'glass' };
const NAN = { at: L(-388.1, 600.5), face: -20, bow: 0.12, reach: (t, api) => knitHands(t, api) };
const LG = { at: L(-387.6, 599.0), face: 'You', hold: 'vape', reach: handToMouth('Little G', 3.4) };
const BRAY = { at: L(-379.4, 604.3), face: 0, bow: 0.6 };
const SNAKE = { at: L(-375.6, 601.2), face: 'You' };
const PROPS = [{ key: 'bar', kind: 'bar', at: [L(-390, 601.3)[0], 0, L(-390, 601.3)[1]] }, { key: 'whisky', kind: 'glass', at: [L(-389.55, 601.35)[0], 1.15, L(-389.55, 601.35)[1]] }];
const bar = (x, y, z) => [x - O.x, y, z - O.z];
const cam = (from, look, o = {}) => ({ from: bar(...from), look: bar(...look), ...o });
const WIDE = cam([-387.0, 1.9, 597.6], [-389.6, 1.15, 601.2], { to: bar(-387.4, 1.85, 598.0), fov: 62 });
const ON_TESS = cam([-389.7, 1.65, 599.9], [-389.95, 1.45, 601.95], { fov: 44 });
const ON_YOU = cam([-390.6, 1.7, 602.0], [-389.1, 1.5, 600.3], { fov: 46 });
const ON_ROOM = cam([-389.8, 1.75, 601.0], [-387.3, 1.3, 599.6], { fov: 56 });
const ON_BRAY = cam([-380.3, 1.5, 602.3], [-379.7, 1.15, 604.5], { fov: 46 });
const ON_G = cam([-386.3, 1.65, 599.9], [-387.6, 1.5, 599.0], { fov: 44 });
const ON_SNAKE = cam([-377.4, 1.65, 600.2], [-375.6, 1.45, 601.2], { fov: 44 });
const ON_NAN = cam([-389.0, 1.65, 598.6], [-388.1, 1.3, 600.5], { fov: 46 });

const shake = (t, api) => by(api, 'Tess', 0.12, 1.3 + Math.sin(t * 11) * 0.09, 0.36);
// you pick the phone up off the bar; after that it's at your ear
const ear = onEar('You');
let pouring = null;
// Nan knits: a needle in each fist, the scarf hanging between them, a stitch about every second
const knitHands = (t, api) => { const k = Math.sin(t * 5.5); return [by(api, 'Nan', 0.09, 1.08 + k * 0.012, 0.31 + k * 0.012), by(api, 'Nan', -0.09, 1.08 - k * 0.012, 0.31 - k * 0.008, 1, true)]; };
const kl = new THREE.Vector3(), kr = new THREE.Vector3();
let tea = false; // (once she has poured, the knitting is put down)
function knit(t, api, on = !tea) {
  const q = api.person('Nan'), o = K.thing('knitting', 'knitting');
  o.visible = !!q && on;
  if (!q || !on) return;
  const c = window.__city.cast, id = api.key('Nan');
  c.setHand(id, 'left', 'fist'); c.setHand(id, 'right', 'fist');
  c.handPos(id, true, kl); c.handPos(id, false, kr);
  o.position.copy(kl).add(kr).multiplyScalar(0.5); o.position.x += Math.sin(q.h) * 0.05; o.position.z += Math.cos(q.h) * 0.05; o.position.y += 0.02;
  o.rotation.set(0, q.h + Math.PI, Math.sin(t * 5.5) * 0.06);
}
const tick = (extra, shaking = true) => (t, api, dt) => {
  inside(t, api);
  doors(0);
  if (shaking && api.person('Tess')) K.hold('Tess', K.thing('shaker', 'shaker'), 'right', 'cup');
  knit(t, api);
  if (api.person('Snake')) K.hold('Snake', K.thing('olive', 'olive'), 'right', 'pinch');
  extra?.(t, api, dt);
};
const onPhone = () => window.__city.cast.setHand('player', 'right', 'phone'); // (the phone itself is at the ear with the reach)
const phoneShot = (camera, who, text, extra = {}) => ({ seconds: 2, phone: true, cam: camera, props: PROPS, update: tick(onPhone), lines: [[who, text]], ...extra });
const WINDOW = L(-392.9, 597.4);
const AT_WINDOW = cam([-390.4, 1.7, 598.9], [-393.1, 1.5, 597.2], { fov: 48 });
const FROM_OUT = cam([-393.6, 1.65, 595.4], [-392.6, 1.55, 597.6], { fov: 44 });

// a smoke alarm's three chirps
function beeps() {
  try {
    const A = window.__city?.audio?.ctx || (beeps.ctx ||= new (window.AudioContext || window.webkitAudioContext)());
    for (let i = 0; i < 3; i++) {
      const o = A.createOscillator(), g = A.createGain(), t = A.currentTime + 0.1 + i * 0.3;
      o.type = 'square'; o.frequency.value = 3100;
      g.gain.setValueAtTime(0.12, t); g.gain.setValueAtTime(0, t + 0.15);
      o.connect(g).connect(A.destination); o.start(t); o.stop(t + 0.16);
    }
  } catch { /* no sound */ }
}

const party = () => ({
  at: { x: O.x, y: P().Y, z: O.z },
  end: () => { K.end(); P().film(false); P().leave(); },
  shots: cuts({ You: YOU, Tess: { ...TESS, reach: shake }, Davo: DAVO, Nan: NAN, 'Little G': LG, Brayden: BRAY, Snake: { ...SNAKE, reach: handToMouth('Snake', 3) } }, [
    { card: ['THAT NIGHT', 'Eureka, level 88'], enter: () => { tea = false; }, seconds: 2.4, cam: WIDE, props: PROPS, update: tick() },
    { seconds: 3.5, cam: WIDE, props: PROPS, update: tick(), lines: [] },
    // the phone rings on the bar; you pick it up and walk to the window
    { seconds: 3.4, cam: ON_YOU, props: PROPS, html: '<div style="position:absolute;top:16%;font:800 15px Inter,sans-serif;color:#fff;background:rgba(10,12,16,.8);padding:8px 18px;border-radius:999px">MARSH is calling\u2026</div>', set: { You: { face: 0, reach: (t, api) => by(api, 'You', 0.15, 1.18, 0.45, Math.min(1, t)) } }, update: tick() },
    phoneShot(cam([-391.0, 1.7, 599.4], [-389.6, 1.5, 599.8], { fov: 50 }), 'Marsh', "Vince Lombardo's car blew up and nobody saw a thing. Funny street.", { seconds: 4, set: { You: { path: [WINDOW], speed: 0.85, face: -100, reach: ear } } }),
    phoneShot(AT_WINDOW, 'You', 'Am I still wanted?', { set: { You: { at: WINDOW, face: -100 } } }),
    phoneShot(FROM_OUT, 'Marsh', 'I was never after you, mate. I was after Vince. Ten years, and you never gave him up.'),
    phoneShot(AT_WINDOW, 'You', "I don't rat.", { set: { You: { face: 90 } } }),
    phoneShot(FROM_OUT, 'Marsh', "No. You don't. You did your ten for the casino. You were out on Friday anyway. You broke out four days early, you goose.", { set: { You: { face: -100 } } }),
    phoneShot(AT_WINDOW, 'You', 'So what happens now?', { set: { You: { face: 90 } } }),
    phoneShot(FROM_OUT, 'Marsh', "I've written it up as good behaviour. Don't leave town.", { set: { You: { face: -100 } } }),
    // Tess comes round the bar; Little G catches on
    { seconds: 3.6, cam: ON_ROOM, props: PROPS, set: { You: { at: L(-389.0, 599.6), face: 'Little G', reach: null }, Tess: { at: L(-389.8, 599.7), face: 'Little G', reach: (t, api) => by(api, 'Tess', -0.42, 1.0, -0.02, 1, true) }, 'Little G': { reach: null, hold: null, path: [L(-388.0, 599.2)], speed: 0.6 } }, update: tick((t, api) => api.cast.setExpression(api.key('Little G'), 'surprised')), lines: [['Little G', 'Hang on. Are you two...? Since fucking WHEN?', 0.4]] },
    { seconds: 2.6, cam: cam([-388.4, 1.7, 598.3], [-389.6, 1.5, 599.7], { fov: 42 }), props: PROPS, set: { Davo: null }, update: tick(), lines: [['Tess', "Since ten o'clock.", 0.4]] },
    // back behind it, pouring
    { seconds: 4.6, cam: ON_TESS, props: PROPS, enter: () => { pouring = null; }, set: { Davo: DAVO, Tess: { at: TESS.at, face: 180, hold: 'bottle', reach: () => pouring?.reach, bow: 0.14 }, You: { at: L(-392.2, 599.4), face: 0 }, 'Little G': { ...LG } },
      update: tick((t, api, dt) => { if (t > 0.4) (pouring ||= pour('cut_Tess', 'bottle', api.prop('whisky'), 2.6))(dt); }, false), lines: [['Tess', "Whisky, or are we doing Nan's tea?", 0.8]] },
    { seconds: 3, cam: ON_NAN, props: PROPS, set: { Tess: { hold: null, reach: shake }, You: { at: YOU.at }, Nan: { face: 'cam', hold: 'cup', reach: (t, api) => by(api, 'Nan', 0.1, 1.2 + Math.min(0.12, t * 0.1), 0.34) } }, update: tick((t, api) => { tea = true; knit(t, api); K.hold('Nan', K.thing('pot', 'teapot'), 'left', 'fist', { lean: 0.9 }); }), lines: [['Nan', 'Tea.', 0.9]] },
    // one puff too many: the smoke alarm, for a second
    { seconds: 1.6, cam: ON_G, props: PROPS, enter: () => beeps(), html: '<style>@keyframes al{50%{opacity:0}}</style><div style="position:absolute;inset:0;background:rgba(255,30,20,.22);animation:al .4s steps(1,end) 4"></div>', update: tick() },
    { seconds: 4.4, cam: ON_BRAY, props: PROPS, set: { Brayden: { path: [L(-380.7, 604.3), L(-379.4, 604.3)], speed: 0.55, face: 0, bow: 0.5, reach: (t, api) => by(api, 'Brayden', 0.1, 0.6, 0.45), do: [[2.6, { face: 'cam', bow: 0, reach: null }]] } }, update: tick((t) => doors(t)), lines: [['Brayden', 'Has this place got a dishwasher?', 3]] },
    { seconds: 4, cam: ON_G, props: PROPS, set: { 'Little G': { at: L(-387.6, 599.0), face: 'cam', hold: null, reach: (t, api) => [{ ...by(api, 'Little G', 0.4, 1.5 + Math.sin(t * 5) * 0.12, 0.2), hand: 'open' }, { ...by(api, 'Little G', -0.4, 1.5 - Math.sin(t * 5) * 0.12, 0.2, 1, true), hand: 'open' }] } }, update: tick((t) => doors(9)), lines: [['Little G', "IT'S YOU, BRAYDEN! YOU'RE THE FUCKING DISHWASHER!"]] },
    // and his face
    { seconds: 2.2, cam: ON_BRAY, props: PROPS, set: { Brayden: { at: L(-379.6, 604.2), face: 'cam', bow: 0, reach: null } }, update: tick((t, api) => { doors(9); api.cast.setExpression(api.key('Brayden'), 'surprised'); }) }
  ])
});

// ---- the balcony ------------------------------------------------------------------------------------------------------
// At the north glass, over the river and the city. Tess is on his left; his left arm goes round behind her to her waist.
const PAIR = { You: { at: L(-399.15, 586.88), face: 180, anim: 'idle', bow: -0.3, reach: (t, api) => waist(api) }, Tess: { at: L(-399.55, 586.73), face: 180, anim: 'idle', bow: -0.26, lean: -0.05 } };
const POLE = { x: 0, y: -0.25, z: 1 }; // (the elbow back, clear of her)
function waist(api) {
  const q = api.person('Tess');
  if (!q) return null;
  const rx = -Math.cos(q.h), rz = Math.sin(q.h), fx = Math.sin(q.h), fz = Math.cos(q.h); // her right, her front
  return { x: q.x - rx * 0.19 - fx * 0.11, y: q.y + 1.05, z: q.z - rz * 0.19 - fz * 0.11, w: 1, left: true, pole: POLE, hand: 'relaxed', f: { x: fx, y: -0.25, z: fz }, p: { x: rx, y: 0, z: rz } };
}
// New Year's Eve over the city behind them (js/story/nye-fireworks.js): made when the scene starts, gone when it ends
let show = null, showModule = null, showRun = 0;
const lit = new THREE.Color(), CARD_CSS = `body.nye .gm-black.on { background: linear-gradient(rgba(0,0,0,.72), rgba(0,0,0,.45) 24%, rgba(0,0,0,0) 40%); justify-content: flex-start; padding: 14vh 16px 0; transition-duration: 1.4s; }
body.nye .gm-black.on :is(b, small) { text-shadow: 0 2px 14px #000, 0 0 4px #000; }`;
function startShow() {
  const run = ++showRun;
  show?.dispose(); show = null; // (never two)
  if (!document.getElementById('nye-css')) { const el = document.createElement('style'); el.id = 'nye-css'; el.textContent = CARD_CSS; document.head.append(el); }
  (showModule ||= import('./nye-fireworks.js')).then(async ({ createNyeFireworks }) => {
    const { QUALITY, POTATO } = await import('../quality.js');
    if (run !== showRun) return;
    const c = window.__city;
    show = createNyeFireworks({
      scene: c.scene, camera: c.cameraSystem.camera, renderer: c.renderer, colliders: c.controllerManager.colliders, audio: c.audio,
      origin: { x: -403, y: P().Y + 4, z: 595 }, density: POTATO ? 0.45 : QUALITY === 'low' ? 0.7 : 0.76,
      calm: !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    });
    c.nye = show; // (for scripted checks)
  }).catch((e) => console.warn('[fireworks]', e));
}
function endShow() {
  showRun++;
  show?.dispose(); show = null;
  if (window.__city) delete window.__city.nye;
  P().flash(0, 0, 0);
  // (the card fades out first: taken away now, it would flash black)
  setTimeout(() => { if (!show) document.body.classList.remove('nye'); }, 1500);
}
function outside(t, api, dt) {
  P().inside || P().enter();
  P().film(true);
  K.frame(2.5, 0.2);
  if (!show) return;
  show.update(Math.min(dt, 0.1));
  const k = show.level, L = window.__city.lightingSystem;
  lit.copy(show.light);
  // the sky's own fill light takes the colour (there all along, so nothing is rebuilt), and the terrace with it
  if (L?.hemiLight) { L.hemiLight.color.lerp(lit, k * 0.6); L.hemiLight.intensity += k * 0.9; }
  P().flash(lit.r * k * 0.22, lit.g * k * 0.22, lit.b * k * 0.22);
}
const balcony = () => ({
  at: { x: O.x, y: P().Y, z: O.z },
  end: () => { endShow(); K.end(); P().film(false); P().leave(); },
  shots: cuts(PAIR, [
    { seconds: 5, enter: () => { document.body.classList.add('nye'); startShow(); }, cam: cam([-398.6, 1.75, 589.2], [-399.5, 1.45, 586.6], { to: bar(-398.3, 1.9, 589.1), fov: 50 }), update: outside },
    // back, and up, over the city
    { seconds: 12, cam: cam([-398.3, 1.9, 589.1], [-399.5, 1.45, 586.6], { to: bar(-403.4, 4.2, 595), lookTo: bar(-432, -24, 250), fov: 58 }), update: outside },
    { seconds: 13, card: ['MELBOURNE', 'You run Melbourne now. The pan is still soaking.'], cam: cam([-403.4, 4.2, 595], [-432, -24, 250], { to: bar(-403.8, 4.5, 595.8), fov: 58 }), update: outside }
  ])
});

export const JOBS = [{
  id: 'R9', act: '2026', name: 'The End', giver: 'Tess', crew: 'Callum', start: { place: 'R9_START' }, reward: 20000, chain: true, weather: 'midnight',
  call: ['Tess', 'Come up.'],
  begin: { card: ['THE END', 'Southbank, that night'], quick: true },
  steps: [
    { text: 'The penthouse.', shots: party },
    { text: 'The balcony.', shots: balcony }
  ]
}];
