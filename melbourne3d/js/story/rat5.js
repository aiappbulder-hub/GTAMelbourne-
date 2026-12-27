// js/story/rat5.js: "The Yacht", part 5 of the main story (docs/story/SCRIPT_2026.md): Davo rings; four quick shots with no
// controls (Vince and his screens, Tess's bar, Brayden's walk home, the front door from across the road); the drive to Docklands;
// Marsh on the gangway. Also exports DOOR_SCENE, the front door, which part 7 shows again with its words.
import * as THREE from 'three/webgpu';
import { findDoorstep, handToMouth, FRONT_YARD } from './stage.js';
import { pour } from './props.js';

export const PLACES = {
  R5_START: { x: -1143, z: 722, label: 'Clarendon Street' }
};
export const ROUTES = {};

const NAN = { x: 560, z: -1470 }; // a street of terraces in Carlton
const nan = () => findDoorstep(NAN.x, NAN.z, { left: -5.6, right: 3, out: 6.4 });
const v = new THREE.Vector3();
const city = () => window.__city;

// ---- the call -------------------------------------------------------------------------------------------------------
const toEar = (t, api) => {
  const head = api.cast.mouthAt('player', v), q = api.person('You');
  if (!head) return null;
  return { x: head.x - Math.cos(q.h) * 0.1, y: head.y + 0.01, z: head.z + Math.sin(q.h) * 0.1, w: 1, left: false };
};
const CALL = () => {
  const q = city().controllerManager.getActiveEntity().position, at = { x: q.x, z: q.z };
  return {
    at,
    shots: [
      { seconds: 4, phone: true, cam: { from: [1.1, 1.65, 2.6], look: [0, 1.4, 0.4], to: [0.9, 1.6, 2.2], lookTo: [0, 1.45, 1.2] },
        people: [{ who: 'You', at: [0, 0], path: [[0, 1.6], [0, 0.2], [0, 1.6]], speed: 0.8, hold: 'phone', reach: toEar }],
        lines: [['Davo', "Vince knows, mate. It was his casino. I've got you a boat, friend of a friend, leaves tonight. Turn your phone off so they can't track you."]] },
      { seconds: 2.5, cam: { from: [-0.55, 1.7, 2.3], look: [0, 1.15, 1.2] },
        people: [{ who: 'You', face: 0, hold: 'phone', bow: 0.55, reach: (t, api) => { const p = api.person('You'); return { x: p.x + Math.sin(p.h) * 0.32, y: p.y + 1.18, z: p.z + Math.cos(p.h) * 0.32, w: 1, left: false }; } }] }
    ]
  };
};

// ---- the four shots -------------------------------------------------------------------------------------------------
const VINCE_AT = { x: -993, z: 584, y: 1600 }; // a quiet corner of the casino floor
const BAR_AT = { x: -203.6, z: 136.4, y: 1500 }; // across the Quiet Room's counter: +z is the customers' side
const room = (which) => { const c = city(); for (const n of ['casino', 'interiors']) { if (n === which) c[n]?.enter(); else c[n]?.leave(); } };

const at = (api, x, y, z, w = 1, left = false) => { const p = api.world(x, y, z); return { x: p.x, y: p.y, z: p.z, w, left }; };

function vince() {
  let step = null;
  const desk = [{ key: 'desk', kind: 'screens', at: [0, 0, 0] }, { key: 'glass', kind: 'glass', at: [0.42, 0.91, 0.17] }];
  return [
    { at: VINCE_AT, turn: 180, seconds: 3.4, cam: { from: [1.95, 1.75, 0.55], look: [0, 1.22, 0.3], to: [1.7, 1.68, 0.45] }, props: desk,
      enter: (api) => { room('casino'); step = null; },
      people: [{ who: 'Vince', at: [0.28, 0.66], face: 180, hold: 'bottle', glow: 0x4a6a8c, reach: (t, api) => at(api, 0.45, 1.13, 0.3, Math.min(1, t * 2)) }],
      update: (t, api, dt) => { if (t > 0.5) (step ||= pour('cut_Vince', 'bottle', api.prop('glass'), 2.6))(dt); } },
    { at: VINCE_AT, turn: 180, seconds: 3.6, cam: { from: [1.35, 1.66, 0.3], look: [-0.1, 1.42, 0.2], to: [1.1, 1.62, 0.24], fov: 46 }, props: desk,
      enter: (api) => api.prop('glass').userData.level(0.85),
      people: [{ who: 'Vince', glow: 0x5a7ea8, path: [[0.05, 0.55]], speed: 0.6, face: 180, bow: 0.25,
        reach: (t, api) => at(api, -0.02, 1.32, -0.06 + 0.05 * Math.max(0, Math.sin(t * 7)), Math.min(1, t)) }],
      lines: [['Vince', "The one who doesn't rat."]] }
  ];
}

function pub() {
  const bar = [{ key: 'tap', kind: 'tap', at: [-0.15, 1.1, -0.45] }, { key: 'glass', kind: 'glass', at: [-0.15, 1.17, -0.3] }, { key: 'beer', kind: 'stream', at: [-0.15, -4, -0.3] },
    { key: 'cash', kind: 'notes', at: [-0.6, -4, 0.5] }];
  const tess = (reach, extra = {}) => ({ who: 'Tess', at: [-0.1, -1.05], face: 0, reach, ...extra });
  const wipe = (t, api) => at(api, 0.3 + Math.sin(t * 5) * 0.25, 1.13, -0.42 + Math.cos(t * 5) * 0.08);
  const brayden = { who: 'Brayden', at: [-0.55, 1.28], face: 180, anim: 'sit', hips: 0.85, hold: 'notes',
    reach: (t, api) => { const k = t % 2.6; return at(api, -0.5, k < 0.5 ? 1.15 + k * 0.9 : k < 0.65 ? 1.6 - (k - 0.5) * 3.2 : 1.13, 0.55); } };
  const marsh = { who: 'Marsh', at: [0.95, 1.28], face: 180, anim: 'sit', hips: 0.85, hold: 'paper',
    reach: (t, api) => [at(api, 0.82, 1.38, 0.72), at(api, 1.1, 1.38, 0.72, 1, true)] };
  const slap = (t, api) => { if (t % 2.6 > 0.66) api.prop('cash')?.position.copy(api.world(-0.6, 1.12, 0.42)); };
  return [
    { at: BAR_AT, turn: -90, seconds: 5, cam: { from: [-2.55, 1.85, 0.85], look: [0.05, 1.18, 0.1], to: [-2.2, 1.75, 0.95] }, props: bar,
      enter: () => room('interiors'), to: { Brayden: 'Tess' },
      update: (t, api) => { slap(t, api); api.prop('glass').userData.level(Math.min(0.9, t / 3.5)); api.prop('beer').position.copy(api.world(-0.15, t < 3.5 ? 1.29 : -4, -0.3)); }, // (the beer running from the tap)
      people: [tess((t, api) => at(api, -0.15, 1.3, -0.3)), brayden, marsh],
      lines: [['Brayden', "I'm not saying we're rich. I'm just saying after tonight nobody's ever going to see us again."]] },
    { at: BAR_AT, turn: -90, seconds: 3, cam: { from: [1.0, 1.8, 2.3], look: [-0.25, 1.3, -0.4], to: [0.8, 1.75, 2.1] }, props: bar,
      enter: (api) => api.prop('glass').userData.level(0.9),
      update: slap,
      people: [tess(wipe, { hold: 'cloth' }), brayden, marsh], lines: [['Tess', 'Drink your beer, Brayden.']] },
    { at: BAR_AT, turn: -90, seconds: 3.4, cam: { from: [-0.8, 1.7, -1.6], look: [0.4, 1.25, 0.9], to: [-0.65, 1.66, -1.4] }, props: bar,
      update: (t, api) => { slap(t, api); },
      people: [tess(wipe, { at: [0.05, -0.95], hold: 'cloth' }), brayden,
        { ...marsh, do: [[0.8, { hold: null, reach: (t, api) => at(api, 0.95, 1.14, 0.55) }]] }],
      lines: [['Marsh', 'Huh.', 1]] }
  ];
}

// Brayden weaves home; the dark car creeps along the gutter behind him; he waves at it
function walkHome() {
  const d = () => nan();
  const car = (x) => (t, api) => { const o = api.prop('car'); if (o) { o.position.copy(api.world(x + t * 0.75, 0.02, 4.9)); o.rotation.y = (d().turn + 90) * Math.PI / 180; } };
  const at0 = () => ({ x: d().x, z: d().z });
  const weave = [[-4, 1.7], [-3, 2.5], [-2, 1.5], [-1, 2.4], [0, 1.8], [1.2, 2.3]];
  return [
    { get at() { return at0(); }, get turn() { return d().turn; }, time: 'midnight', seconds: 4.5, cam: { from: [1.0, 1.55, 2.4], look: [-3.6, 1.0, 2.9], lookTo: [-2.4, 1.0, 2.7] },
      props: [{ key: 'car', kind: 'darkcar', at: [-11, 0, 4.9] }], update: car(-10), enter: () => room(null),
      people: [{ who: 'Brayden', at: [-5, 1.9], path: weave, speed: 0.75, glow: 0x70707a }] },
    { get at() { return at0(); }, get turn() { return d().turn; }, time: 'midnight', seconds: 4, cam: { from: [-3.0, 1.75, 6.3], look: [-1.8, 0.9, 2.4], to: [-2.6, 1.7, 6] },
      props: [{ key: 'car', kind: 'darkcar', at: [-6.5, 0, 4.9] }], update: car(-6.6),
      people: [{ who: 'Brayden', glow: 0x70707a, at: [-1.6, 1.8], path: [[-0.6, 2.2]], speed: 0.8, do: [[1.6, { face: -90, anim: 'wave' }]] }] }
  ];
}

/** The front door from across the road: G opens it, vaping; the notebook comes up; his face drops. (Part 7 adds the words.) */
export function DOOR_SCENE() {
  const d = nan();
  const open = (t, api) => api.prop('door').userData.open(Math.min(1, Math.max(0, (t - 0.8) / 0.9)));
  return {
    at: { x: d.x, z: d.z }, turn: d.turn, time: 'midnight', seconds: 6.5,
    cam: { from: [2.2, 1.8, 7.6], look: [0, 1.25, 0.4], to: [1.5, 1.7, 5.6], fov: 34 },
    props: [{ key: 'door', kind: 'door', at: [0, 0, 0] }, { key: 'porch', kind: 'porch', at: [0, 0, 0] }, ...FRONT_YARD],
    update: (t, api) => { open(t, api); if (t > 4.2) api.cast.setExpression(api.key('Little G'), 'surprised'); },
    people: [
      { who: 'Little G', at: [-0.12, 0.3], face: 'Marsh', glow: 0xa88a6c, hold: 'vape', reach: handToMouth('Little G', 2.2), do: [[4.2, { reach: null, bow: 0.3 }]] },
      { who: 'Marsh', at: [1.9, 1.5], path: [[0.45, 1.3]], speed: 1.1, face: 'Little G', glow: 0x8a7058,
        do: [[2.4, { hold: 'notebook', reach: (t, api) => { const m = api.person('Marsh'); return { x: m.x + Math.sin(m.h) * 0.36, y: m.y + 1.45, z: m.z + Math.cos(m.h) * 0.36, w: 1, left: false }; } }]] }
    ]
  };
}

const FOUR = () => {
  const was = { ...city().controllerManager.getActiveEntity().position };
  return {
  time: 'midnight', at: VINCE_AT,
  shots: [...vince(), ...pub(), ...walkHome(), (() => { const s = DOOR_SCENE(); return { ...s, at: s.at, turn: s.turn, enter: () => room(null) }; })()],
  end: () => { room(null); city().teleportTo(was.x, was.z, 0); } // (back to the street they were on when Davo rang)
  };
};
// ---- the gangway ----------------------------------------------------------------------------------------------------
const FOOT = { x: -1809.6, z: -551 };
const MAN = { x: -1819.3, z: -553.2 }; // on the rear deck
const rel = (p) => [p.x - FOOT.x, p.z - FOOT.z];
const inJacket = (t, api) => { const m = api.person('man'); return { x: m.x + Math.sin(m.h) * 0.16, y: m.y + 1.3, z: m.z + Math.cos(m.h) * 0.16, w: Math.min(1, t), left: false }; };
const man = { who: 'Vince man', as: 'man', id: 'Male_Adult_05', at: rel(MAN), face: 90, yAt: () => 0.8, reach: inJacket };
const hands = (up) => [false, true].map((left) => (t, api) => {
  const q = api.person('You'), s = left ? 1 : -1;
  const x = up ? 0.34 * s : 0.06 * s, z = up ? 0.05 : -0.2;
  return { x: q.x + Math.cos(q.h) * x + Math.sin(q.h) * z, y: q.y + (up ? 1.75 : 0.98), z: q.z - Math.sin(q.h) * x + Math.cos(q.h) * z, w: Math.min(1, t * 2), left };
}).reduce((a, b) => (t, api) => [a(t, api), b(t, api)]);
const cuffed = (t, api) => { // the cuffs ride on your wrists
  const o = api.prop('cuffs'), a = api.hand('You'), b = api.hand('You', true), q = api.person('You');
  o.position.copy(a).add(b).multiplyScalar(0.5); o.rotation.y = q.h;
};
// Marsh walks up from the city side and stands north of you, along the quay: the cameras are on the city side, looking back at
// the boat and the water (the quay's edge is at x -2.4 from the gangway's foot)
const COPS = [['cop1', 'ara:mick', [9, -5], [-1.4, -3.7]], ['cop2', 'Police_Male_01', [10, -3], [0.2, -3.2]]] // (not Marsh's face);
const coppers = (first) => COPS.map(([as, id, from, to]) => ({ who: 'copper', as, id, uniform: id === 'ara:mick', at: first ? from : undefined, path: first ? [to] : undefined, speed: 3.2, face: 'You' }));
const CAR = [{ key: 'car', kind: 'policecar', at: [4.6, 0, -8.5], turn: -35 }];
const CUFFED = [...CAR, { key: 'cuffs', kind: 'cuffs', at: [0, -4, 0] }];
const me = { who: 'You', at: [0, 0] };
const you = { ...me, face: 'Marsh', reach: hands(false) };
const marsh = { who: 'Marsh', face: 'You' };
const CLOSE = { from: [0.58, 1.68, 0.9], look: [0.15, 1.5, -1.7], to: [0.54, 1.67, 0.75], fov: 40 }; // Marsh, past your shoulder
const TWO = { from: [4.3, 1.75, -0.5], look: [-1, 1.25, -1], to: [3.8, 1.7, -0.6] };
const EVIDENCE = `<div style="transform:rotate(-4deg);padding:26px 30px 18px;background:linear-gradient(135deg,rgba(255,255,255,.16),rgba(255,255,255,.05));border:2px solid rgba(255,255,255,.45);border-radius:8px;font-family:Inter,system-ui,sans-serif;text-align:center;color:#fff">
<div style="background:#d7332f;font:800 12px Inter,sans-serif;letter-spacing:.3em;padding:4px 0;margin-bottom:14px">EVIDENCE</div>
<div style="width:min(190px,40vh);margin:0 auto;background:#05070c;border:6px solid #1b1e26;border-radius:22px;padding:22px 10px 26px">
<div style="font-size:12px;opacity:.6">23:58</div><div style="margin-top:14px;background:#1d2a44;border-radius:10px;padding:10px 6px;box-shadow:0 0 26px #4f8cff">
<div style="font-size:13px;color:#ff7a7a;font-weight:800">11 missed calls</div><div style="font-size:19px;font-weight:900;margin-top:4px">LITTLE G</div></div></div></div>`;

const ARREST = {
  at: FOOT,
  shots: [
    { seconds: 2.5, cam: { from: [-5.6, 2.4, -0.4], look: [-9.6, 2.0, -2.2], to: [-6.4, 2.3, -0.8] }, people: [man, { ...me, face: -90 }] },
    { seconds: 4.2, cam: { from: [6.4, 2.3, 3.6], look: [-1.5, 1.3, -1.8], to: [5.6, 2.2, 3.2] }, props: CAR,
      people: [{ ...me, face: 'Marsh', reach: hands(true) }, { ...marsh, at: [8, -4], path: [[0.1, -1.7]], speed: 2.4 }, ...coppers(true)] },
    { seconds: 4, cam: CLOSE, props: CAR, people: [{ ...me, face: 'Marsh', reach: hands(true) }, marsh, ...coppers()],
      lines: [['Marsh', "Callum Reid! Hands where I can see them. Not the water. I've got new shoes."]] },
    { seconds: 4, cam: TWO, props: CUFFED, update: cuffed, people: [you, { ...marsh, path: [[0.15, -1.3], [0.1, -1.6]], speed: 0.45 }, ...coppers()],
      lines: [['Marsh', 'Who was with you?'], ['You', 'Nobody.']] },
    { seconds: 4, cam: CLOSE, props: CUFFED, update: cuffed, people: [you, marsh, ...coppers()],
      lines: [['Marsh', "It's not you I want. Give me Vince, and you're home by breakfast."], ['You', 'Never heard of him.']] },
    { seconds: 6, cam: { from: [2.1, 1.5, 0.3], look: [0, 1.2, -1.3], to: [2.4, 1.35, 0.5], lookTo: [0.05, 0.95, -1.5] }, props: CUFFED, update: cuffed,
      people: [you, { ...marsh, do: [[4.4, { bow: 0.75 }]] }, ...coppers()],
      lines: [['Marsh', "Your mate at the pub's got a big mouth. But he didn't know the berth. Somebody else did."]] },
    { seconds: 3, card: ['TEN YEARS', ''] },
    { seconds: 4, card: ['', ''], html: EVIDENCE }
  ]
};

export const JOBS = [{
  id: 'R5', act: '2016', name: 'The Yacht', giver: 'Davo', crew: 'Callum', start: { place: 'R5_START' }, reward: 1000, chain: true,
  call: ['Davo', 'Vince knows, mate.'],
  begin: { card: ['THE YACHT', 'That night'], quick: true, car: { id: 'comodo', place: 'LG_CAR', heading: 0 } },
  steps: [
    { text: 'Davo is ringing.', shots: CALL },
    { text: 'Meanwhile.', shots: FOUR, retry: { at: 'R5_START' } },
    { text: 'Get to Docklands before the boat sails (F to get in).', at: { place: 'YT_DOCK_START' }, r: 12, car: true, time: 200, retry: { at: 'R5_START', car: 'comodo' } },
    { text: 'Walk along the dock to the yacht.', at: { place: 'YT_GANGWAY_FOOT' }, r: 2.2, foot: true,
      actors: [{ key: 'm_wait', model: 'Male_Adult_05', at: MAN, face: 'player' }] }, // (a man waiting aboard)
    { text: 'The gangway.', shots: ARREST }
  ]
}];
