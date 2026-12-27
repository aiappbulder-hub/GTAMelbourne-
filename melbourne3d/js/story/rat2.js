// js/story/rat2.js: "Bikie Trouble", part 2 of the main story (docs/story/SCRIPT_2026.md): Davo's call, four bikies outside
// Vince's pub on Smith Street, one rides off, then Tess at the door, and the drive away. Filmed with js/story/shots.js.
import { terrainHeight } from '../terrain.js';
import { makeProp, pour } from './props.js';
import { R1_VINCE, R1_TURN, local, nonnas } from './rat1.js';

// Vince's pub: the east side of Smith St, on the corner of Derby St. In a scene x runs along the footpath (the corner is at
// +6.5), z out from the wall to the road.
const PUB = { x: 1696.5, z: -450.8 };
const TURN = -117;
const W = local(PUB, TURN);
const BIKES = [[-2.6, 4.9], [-0.6, 5.0], [1.4, 4.9], [3.4, 5.0]];
const MODELS = ['Male_Adult_04', 'Male_Adult_05', 'Male_Adult_17', 'Male_Adult_12'];

export const PLACES = {
  R2_PUB: { ...PUB, label: "Vince's pub, Smith St" },
  R2_CAR: { ...W(-11, 6.8), label: "Vince's pub, Smith St" }
};
// the one that gets away: off the kerb and north up Smith St
export const ROUTES = { R2_BIKE: [W(3.4, 5), W(0, 7.4), W(-18, 8.6), [1700, -486], [1718, -522], [1741, -567], [1764, -612]].map((p) => (Array.isArray(p) ? p : [p.x, p.z])) };

// ---- what stands outside the pub while the job is on (not part of any one shot) -------------------------------------------
let scenery = null; // { sign, door, bikes: [] }
function dress(bikes) {
  const scene = window.__city.scene;
  const put = (kind, x, y, z, turn = 0) => {
    const o = makeProp(kind), p = W(x, z);
    o.position.set(p.x, terrainHeight(p.x, p.z) + y, p.z);
    o.rotation.y = ((TURN + turn) * Math.PI) / 180;
    scene.add(o);
    return o;
  };
  if (!scenery) scenery = { sign: put('sign', 0, 3.15, 0.45), door: put('door', 0, 0, 0.4), bikes: BIKES.map(([x, z]) => put('chopper', x, 0, z, 75)) };
  scenery.bikes.forEach((b, i) => { b.visible = i < bikes; });
}
function tidy() {
  nonnas.remove();
  if (scenery) for (const o of [scenery.sign, scenery.door, ...scenery.bikes]) o.removeFromParent();
  scenery = null;
  window.__city?.cast?.setRider('r2_rider', null, null);
}

const P = (api, x, y, z, left = false, w = 1) => { const v = api.world(x, y, z); return { x: v.x, y: v.y, z: v.z, w, left }; };
const ramp = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
// an arm reaching for a point in front of the person themselves (f forward, y up, s to their left)
const own = (who, f, y, s, w = 1) => (t, api) => {
  const q = api.person(who);
  if (!q) return null;
  const fx = Math.sin(q.h), fz = Math.cos(q.h);
  return { x: q.x + fx * f + fz * s, y: q.y + y, z: q.z + fz * f - fx * s, w, left: s > 0 };
};

/** Davo rings: you're walking off down Lygon St with the phone to your ear */
function call() {
  return {
    at: { x: R1_VINCE.x, z: R1_VINCE.z }, turn: R1_TURN,
    shots: [
      { seconds: 6, cam: { from: [3.4, 1.6, 4.2], look: [0.5, 1.35, 2.4], to: [4.6, 1.55, 3.6], lookTo: [2.4, 1.4, 2.4] },
        people: [{ who: 'You', at: [-1.5, 2.6], path: [[2.8, 2.5]], speed: 0.8, hold: 'phone', anim: 'phone', reach: own('You', 0.07, 1.6, -0.11) }],
        lines: [['Davo', "It's Davo. Some bikies are leaning on Vince's pub on Smith Street. Bring your bad mood.", 0.8]] }
    ]
  };
}

/** The bikies round their bikes; Davo at the corner, peering round it */
function peek() {
  const gang = [
    { who: 'Bikie1', as: 'b1', id: MODELS[0], at: [-2.4, 3.6], face: 'b2', hold: 'cigarette' },
    { who: 'Bikie2', as: 'b2', id: MODELS[1], at: [-1.4, 3.1], face: 'b1', hold: 'glass' },
    { who: 'Bikie3', as: 'b3', id: MODELS[2], at: [1.3, 2.4], path: [[-0.2, 1.2]], speed: 0.6, face: 180 },
    { who: 'Bikie4', as: 'b4', id: MODELS[3], at: [3.2, 4.3], face: 'b1', bow: 0.4, reach: (t, api) => P(api, 3.4 + Math.sin(t * 5) * 0.1, 0.95, 4.95) }
  ];
  const smoke = (t, api) => { // b1's cigarette up to his mouth and down
    const m = api.cast.mouthAt(api.key('b1'), api.world(0, 0, 0)), k = (t % 3) / 3;
    return m && k < 0.5 ? { x: m.x, y: m.y - 0.05, z: m.z, w: Math.sin(k * 2 * Math.PI), left: false } : null;
  };
  gang[0].reach = smoke;
  const lean = { who: 'Davo', bow: 0.15, reach: own('Davo', 0.35, 1.25, -0.2) };
  return {
    at: PUB, turn: TURN,
    shots: [
      // from behind Davo at the corner: he edges out for a look
      { seconds: 5, cam: { from: [9.4, 1.8, -1.9], look: [3.6, 1.1, 2.6], to: [8.9, 1.75, -1.5] },
        people: [{ ...lean, at: [7.1, -0.85], path: [[6.8, -0.05]], speed: 0.35, face: [-1, 3.6], do: [[1.1, { lean: 0.5 }], [3.8, { lean: 0.2 }]] }, { who: 'You', at: [8.4, -0.8], face: 'Davo' }, ...gang],
        lines: [['Davo', "Four of them. They've parked across the disabled spot, the animals."]] },
      // the pair of you, and you stepping out
      { seconds: 3, cam: { from: [4.6, 1.6, 3.4], look: [7.4, 1.25, 0], to: [4.9, 1.55, 3.0] },
        people: [{ ...lean, face: 'You' }, { who: 'You', path: [[6.3, 3.3]], speed: 1.2, wait: 0.9, face: [-1, 3.6] }, ...gang],
        lines: [['You', "Then they've got to go."]] }
    ]
  };
}

/** The fourth makes for his bike */
function runner() {
  return {
    at: PUB, turn: TURN,
    shots: [{ seconds: 2.4, cam: { from: [6.4, 1.7, 7.6], look: [2.8, 0.9, 4.2], to: [6.0, 1.6, 7.2] },
      people: [{ who: 'Bikie4', as: 'b4', id: MODELS[3], at: [0.4, 2.4], path: [[2.9, 4.3], [3.4, 4.6]], speed: 3.2 }] }]
  };
}

/** After: Tess and the stool, the broom, a beer */
function tess() {
  let beer = null;
  const hold = { who: 'You', at: [1.0, 1.15], face: 'Tess', reach: (t, api) => P(api, 0.52, 1.15, 0.55, true) }; // (holding the door)
  const door = { enter: (api) => api.prop('door')?.userData.open(0.75) };
  const base = [{ key: 'door', kind: 'door', at: [0, 0, 0.4] }, { key: 'glass', kind: 'glassbits', at: [-0.55, 0.01, 1.7] }];
  const table = { key: 'table', kind: 'table', at: [0.1, 0, 2.0] };
  // the stool: on its side, then held up while she bends the leg straight; it springs back
  const stool = (t, api) => {
    const s = api.prop('stool'), up = ramp(t, 0.5, 1.5);
    s.position.copy(api.world(-0.55, 0.17 * (1 - up) + 0.32 * up, 1.15));
    s.rotation.set(0, 0, (Math.PI / 2) * (1 - up));
    s.userData.legs[0].rotation.z = 0.9 - (t > 2 && t < 3.6 ? 0.75 * ramp(t, 2, 2.8) : 0);
  };
  const tug = (t, api) => {
    if (t < 0.4) return null;
    const up = ramp(t, 0.5, 1.5), y = 0.28 + up * 0.8;
    return [P(api, -0.66, y, 1.15, false), P(api, -0.36 + (t > 2 ? 0.07 * Math.sin((t - 2) * 6) : 0), y - 0.3 * up, 1.2, true)];
  };
  const leaning = { key: 'stool', kind: 'stool', at: [-0.55, 0, 1.15] };
  return {
    at: PUB, turn: TURN,
    end: () => window.__city?.cast?.setHand('cut_Tess', 'right', null),
    shots: [
      { seconds: 4.5, cam: { from: [-2.5, 1.5, 2.9], look: [-0.45, 1.0, 0.95], to: [-2.2, 1.45, 2.6] }, props: [...base, leaning], ...door, update: stool,
        people: [{ who: 'Tess', at: [-0.55, 0.65], face: [-0.55, 3], bow: 0.35, reach: tug }, hold],
        lines: [['Tess', "You've bent my bar stool. The bikies I don't mind.", 1.0]] },
      { seconds: 4, cam: { from: [-1.7, 1.75, 4.1], look: [-0.15, 0.75, 1.35], to: [-1.55, 1.7, 3.85] }, props: [...base, leaning], ...door,
        update: (t, api) => {
          const s = api.prop('stool'); s.rotation.set(0, 0, 0.12); s.userData.legs[0].rotation.z = 0.7;
          const g = api.prop('glass'); g.position.copy(api.world(-0.55 + 0.3 * ramp(t, 0.5, 3.5), 0.01, 1.7 + Math.sin(t * 4) * 0.05));
        },
        people: [{ who: 'Tess', at: [-1.25, 1.55], path: [[-0.85, 1.65]], speed: 0.14, face: [0.2, 1.8], bow: 0.3, hold: 'broom',
          reach: (t, api) => [own('Tess', 0.36 + 0.1 * Math.sin(t * 4), 1.05, -0.1)(t, api), own('Tess', 0.34 + 0.1 * Math.sin(t * 4), 0.82, 0.04)(t, api)] }, hold],
        lines: [['You', "Put it on Vince's tab."]] },
      { seconds: 5, cam: { from: [0.6, 1.55, 2.9], look: [-0.7, 1.35, 1.2], to: [0.35, 1.52, 2.6] }, props: [...base, leaning, table], ...door,
        update: (t, api) => api.prop('stool').rotation.set(0, 0, 0.12),
        people: [{ who: 'Tess', at: [-0.85, 1.6], face: 'You', hold: ['broom', 'left'], reach: own('Tess', 0.22, 1.1, 0.22) }, hold],
        lines: [['Tess', "He's my uncle. Everything's on Vince's tab. That's the problem with it."]] },
      { seconds: 7.8, cam: { from: [1.9, 1.6, 3.6], look: [-0.05, 1.1, 1.7], to: [1.5, 1.55, 3.2] },
        props: [...base, table, { key: 'beer', kind: 'glass', at: [0.1, 1.085, 2.0] }],
        enter: (api) => { api.prop('door')?.userData.open(0.75); api.prop('beer').userData.level(0); beer = null; },
        update: (t, api, dt) => {
          if (t > 1.6) (beer ||= pour('cut_Tess', 'bottle', api.prop('beer'), 2.6))(dt);
          // (and pushed across the bar to you as her hand comes out)
          api.prop('beer').position.copy(api.world(0.1 + 0.26 * ramp(t, 5.6, 6.3), 1.085, 2.0 + 0.06 * ramp(t, 5.6, 6.3)));
        },
        people: [{ who: 'Tess', at: [-0.42, 2.0], face: 'You', hold: 'bottle', act: (t) => (t < 4.85 ? { name: 'pour', t: t - 1.5, arms: '' } : { name: 'give', t: t - 4.85 }),
          reach: (t, api) => { if (t < 4.85) return beer?.reach || null; const w = ramp(t, 5.4, 5.8) * (1 - ramp(t, 6.4, 7)), p = api.prop('beer').position; return w > 0 ? { x: p.x - 0.04, y: p.y + 0.03, z: p.z, w, left: false } : null; },
          do: [[4.8, { hold: null }]] }, { who: 'You', path: [[0.75, 2.15]], speed: 0.9, face: 'Tess', reach: null, act: { name: 'take', at: 4.85 } }],
        lines: [['You', 'What time do you knock off?'], ['Tess', 'When you can afford the stool.']] }
    ]
  };
}

/** Three of them come at you outside the pub */
function bikies(gameplay) {
  return BIKES.slice(0, 3).map(([x], i) => {
    const p = W(x, 3.3);
    return gameplay.combat.spawn({ x: p.x, z: p.z, weapon: 'pistol', model: MODELS[i], hp: 55, heading: Math.atan2(W(-11, 6.8).x - p.x, W(-11, 6.8).z - p.z) });
  });
}

/** The man on the bike that's riding off */
function ride(dt, { cast, leader }) {
  dress(3);
  const bike = leader.mesh;
  if (bike?.visible) cast?.setRider('r2_rider', MODELS[3], { parent: bike, seat: { y: 0.74, z: -0.34 }, grips: bike.userData.grips, dt });
  if (bike) bike.rotation.z = leader.arrived ? 1.2 : 0; // (caught: down he goes)
}

export const JOBS = [{
  id: 'R2', act: '2016', name: 'Bikie Trouble', giver: 'Davo', crew: 'Lygon Street', start: { place: 'R1_MEET' }, reward: 1500,
  chain: true, tidy,
  steps: [
    { text: 'Your phone: Davo.', shots: call, tick: () => nonnas.show() },
    { text: "Get to Vince's pub on Smith St, Collingwood.", at: { place: 'R2_CAR' }, r: 14, car: true, tick: () => dress(4) },
    { text: 'Davo is at the corner.', shots: peek, tick: () => dress(4) },
    { text: 'Sort out the bikies.', targets: 3, spawn: bikies, give: 'pistol', retry: { at: 'R2_CAR', car: 'comodo' }, tick: () => dress(4) },
    { text: 'One of them is off.', shots: runner, tick: () => dress(3) },
    { text: 'Chase him down (get in your car).', retry: { at: 'R2_CAR', car: 'comodo' }, tick: ride,
      lead: { id: 'R2_BIKE', file: 'chopper', speed: 13, far: 130, end: 16, catch: 6, people: 0, lostText: 'He got away.' } },
    { text: "Got him. Head back to Vince's pub.", at: { place: 'R2_CAR' }, r: 14, car: true, tick: (dt, o) => { o.cast?.setRider('r2_rider', null, null); dress(0); } },
    { text: 'The bartender would like a word.', shots: tess, tick: () => dress(0) },
    { text: 'Drive off.', car: true, away: 160, heard: true, passenger: 'Davo', ride2: 'comodo', tick: () => dress(0),
      lines: [[2.5, 'Davo', 'Everyone in that pub just asked me your name.'], [7, 'You', "What'd you tell them?"],
        [10, 'Davo', "Told them. Should I not have? ...I shouldn't have, should I."]] }
  ]
}];
