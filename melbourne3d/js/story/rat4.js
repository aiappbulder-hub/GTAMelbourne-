// js/story/rat4.js: "The Casino", part 4 of the main story (docs/story/SCRIPT_2026.md). The old B5 heist built from B5's own
// steps (the casino, the table, the cage, the alarm, the police), with Davo, Little G and Brayden in place of Ruby.
import * as THREE from 'three/webgpu';
import { handToMouth, clearSpot } from './stage.js';
import { makeProp } from './props.js';

export const PLACES = {
  R4_PARK: { x: -806, z: 478, label: 'Southbank, by the casino' },
  R4_GETAWAY: { x: -862, z: 500, label: 'Southbank promenade, by the casino' }, // (open ground: a retry's car)
  R4_CLEAR: { x: -1150, z: 700, label: 'Clarendon Street, South Melbourne' }
};
export const ROUTES = {};

const v = new THREE.Vector3();
// the four on the promenade: G vaping, Davo pacing, Brayden counting on his fingers until the list gets away from him
const MEET = {
  at: { place: 'CZ_MEET' }, turn: -166,
  shots: [
    { seconds: 3.5, cam: { from: [-2.4, 1.7, 3.8], look: [0, 1.15, 0], to: [-1.4, 1.65, 3.6] },
      people: meet(), lines: [] },
    { seconds: 6.5, cam: { from: [1.0, 1.65, 3.0], look: [0.3, 1.1, -0.2], to: [0.7, 1.5, 2.7], lookTo: [0.2, 0.95, -0.2] },
      props: [{ key: 'list', kind: 'list', at: [0.05, -5, 0.5] }],
      people: meet(true), lines: [['Brayden', `I've got a list of what could go wrong. It's just the word "me".`]],
      update: (t, api) => { // it slips out of his fingers and see-saws down
        const o = api.prop('list'), b = api.person('Brayden');
        if (!o || !b || t < 3) return;
        const k = Math.min(1, (t - 3) / 1.4), y = 1.15 * (1 - k * k);
        o.position.set(b.x + Math.sin(b.h) * 0.35 + Math.sin(k * 9) * 0.12, b.y + 0.02 + y, b.z + Math.cos(b.h) * 0.35);
        o.rotation.set(-Math.PI / 2 * k, b.h, Math.sin(k * 9) * 0.7 * (1 - k));
      } }
  ]
};
function meet(drop = false) {
  const count = (t, api) => { // fingers, one after another, out in front of his chest
    const b = api.person('Brayden');
    const beat = Math.abs(Math.sin(t * 4));
    return { x: b.x + Math.sin(b.h) * 0.3 - Math.cos(b.h) * 0.08, y: b.y + 1.22 + beat * 0.07, z: b.z + Math.cos(b.h) * 0.3 + Math.sin(b.h) * 0.08, w: 1, left: true };
  };
  return [
    { who: 'Little G', at: [-0.85, -0.1], face: 40, hold: 'vape', reach: handToMouth('Little G', 2.8) },
    { who: 'Brayden', at: [0.15, -0.35], face: 0, reach: drop ? undefined : count, hold: drop ? 'list' : ['list', 'right'],
      do: drop ? [[3, { hold: null, bow: 0.5 }]] : [] },
    { who: 'Davo', at: [1, -0.7], path: [[2.4, -0.7], [0.9, -0.7], [2.4, -0.7]], speed: 1.25 },
    { who: 'You', at: [-0.15, 1.35], face: 'Brayden' }
  ];
}

// the staff kitchen: G has the fridge open and comes out of it hugging THE ham
const atFridge = { place: 'CZ_FRIDGE' };
const HAM = [{ key: 'ham', kind: 'ham', at: [0, -4, 0] }];
const withHam = (t, api) => {
  const g = api.person('Little G'), o = api.prop('ham');
  if (!g || !o) return;
  o.position.set(g.x + Math.sin(g.h) * 0.3, g.y + 1.1, g.z + Math.cos(g.h) * 0.3);
  o.rotation.y = g.h;
};
const armsFull = (t, api) => [false, true].map((left) => { const g = api.person('Little G'), s = left ? 1 : -1; return { x: g.x + Math.sin(g.h) * 0.3 + Math.cos(g.h) * 0.15 * s, y: g.y + 1.08, z: g.z + Math.cos(g.h) * 0.3 - Math.sin(g.h) * 0.15 * s, w: 1, left }; });
const inFridge = (t, api) => ({ x: api.world(-1.25, 1.25, -0.3).x, y: api.world(-1.25, 1.25, -0.3).y, z: api.world(-1.25, 1.25, -0.3).z, w: Math.min(1, t), left: false });
const HAM_SCENE = {
  at: atFridge,
  shots: [
    { seconds: 2.2, cam: { from: [1.7, 1.7, 1.6], look: [-0.9, 1.2, -0.2], to: [1.3, 1.65, 1.5] },
      enter: () => window.__city.controllerManager.placePerson(-989.4, 1600, 594.2, 0), // (the fridge opens for whoever is at it)
      people: [{ who: 'Little G', at: [-0.55, -0.15], face: -100, reach: inFridge }, { who: 'You', at: [1.1, 0.2], face: 'Little G' }] },
    { seconds: 4.5, cam: { from: [1.9, 1.72, 1.2], look: [-0.4, 1.2, -0.05], to: [1.7, 1.68, 1.15], fov: 46 }, props: HAM, update: withHam,
      people: [{ who: 'Little G', face: 'You', reach: armsFull }, { who: 'You', face: 'Little G' }],
      lines: [['Little G', "Bro, there's a fucking ham in the staff fridge. Do we want a ham?"]] }
  ]
};

// at the clear: Davo flings the money about, then has to pick every bit of it up again
function notes() {
  const flock = [];
  let t0 = 0;
  const fly = (t, api) => {
    const d = api.person('Davo');
    if (!d) return;
    const g = d.y;
    for (const n of flock) {
      const u = t0 + t - n.at;
      n.o.visible = u > 0 && !n.gone;
      if (u <= 0) continue;
      const up = Math.min(u, 0.7), fall = Math.max(0, u - 0.7);
      const y = Math.max(0.02, 1.5 + n.vy * up - 1.4 * up * up - fall * 0.75);
      const out = Math.min(u, 1.9);
      n.o.position.set(d.x0 + n.vx * out + (y > 0.02 ? Math.sin(u * 5 + n.at * 40) * 0.08 : 0), g + y, d.z0 + n.vz * out);
      n.o.rotation.set(y > 0.02 ? u * 5 + n.vx : -Math.PI / 2, 0, y > 0.02 ? u * 3 : n.vx * 5);
    }
  };
  const make = (api) => {
    const d = api.person('Davo'); d.x0 = d.x; d.z0 = d.z;
    if (flock.length) return;
    for (let i = 0; i < 40; i++) {
      const o = makeProp('note'), a = (i * 2.4) % (Math.PI * 2), r = 0.25 + ((i * 7) % 10) * 0.05;
      window.__city.scene.add(o);
      flock.push({ o, vx: Math.cos(a) * r, vz: Math.sin(a) * r, vy: 1.6 + (i % 5) * 0.3, at: 0.3 + (i % 9) * 0.05 });
    }
  };
  const clear = () => { for (const n of flock) n.o.removeFromParent(); flock.length = 0; t0 = 0; };
  const throwUp = (left) => (t, api) => {
    const d = api.person('Davo'), k = Math.min(1, t / 0.45), s = left ? 1 : -1;
    if (t > 1.6) return null;
    return { x: d.x + Math.cos(d.h) * 0.3 * s + Math.sin(d.h) * 0.2, y: d.y + 0.9 + k * 1.15, z: d.z - Math.sin(d.h) * 0.3 * s + Math.cos(d.h) * 0.2, w: k, left };
  };
  const grab = (t, api) => { const d = api.person('Davo'), k = Math.abs(Math.sin(t * 3)); return { x: d.x + Math.sin(d.h) * 0.45, y: d.y + 0.35 + 0.4 * (1 - k), z: d.z + Math.cos(d.h) * 0.45, w: 1, left: false }; };
  // beside the car he has just got out of, the camera on the far side of him from it
  const car = window.__city.controllerManager.entities.car.position, spot = clearSpot(car.x, car.z, 3.2);
  return {
    at: spot, turn: Math.atan2(spot.x - car.x, spot.z - car.z) * 180 / Math.PI, end: clear,
    shots: [
      { seconds: 4.5, cam: { from: [-0.9, 1.5, 4.0], look: [0.2, 1.35, 0], to: [-0.8, 1.4, 3.5] }, enter: make, update: fly,
        people: [{ who: 'Davo', at: [0, 0], face: 0, reach: [throwUp(false), throwUp(true)].reduce((a, b) => (t, api) => [a(t, api), b(t, api)].filter(Boolean)) },
          { who: 'You', at: [1.35, 0.3], face: 'Davo' }],
        lines: [['Davo', "Two hundred grand each. I'm going to buy Mum a recliner."]] },
      { seconds: 4, cam: { from: [-1.8, 2.1, 2.6], look: [0.1, 0.5, 0], to: [-1.4, 1.9, 2.2] },
        enter: () => { t0 = 6; }, update: fly,
        people: [{ who: 'Davo', bow: 0.9, hold: 'notes', path: [[0.6, 0.5], [-0.3, 0.7], [-0.6, -0.2]], speed: 0.45, reach: grab },
          { who: 'You', face: 'Davo' }] }
    ]
  };
}

export const JOBS = [{
  id: 'R4',
  build(all) {
    const [enter, sit, cage, alarm, out, car, evade] = all.find((m) => m.id === 'B5').steps;
    return {
      id: 'R4', act: '2016', name: 'The Casino', giver: 'Davo', crew: 'Callum', start: { place: 'CLAR_WHITE' }, reward: 25000, chain: true,
      call: ['Davo', 'Casino on the river.'],
      begin: { card: ['THE CASINO', 'Southbank'], quick: true, car: { id: 'territorial', place: 'LG_CAR', heading: 0 } },
      steps: [
        { text: 'Get in (F) and drive Davo to the casino.', at: { place: 'R4_PARK' }, r: 14, car: true, passenger: 'Davo',
          lines: [[2, 'You', 'Who owns this place?'], [5, 'Davo', "Some company. It's always some company."]] },
        { text: 'Meet Little G and Brayden on the promenade.', at: { place: 'CZ_MEET' }, r: 6, foot: true },
        { text: 'The promenade.', shots: MEET },
        { ...enter, retry: { at: 'CZ_MEET' }, lines: [] },
        { ...sit, text: 'Order a drink at the bar and look like money while the cameras swing.', at: { place: 'CZ_BAR' }, r: 1.6, lines: [] },
        { text: "The cashier's cage: that door at its east end never shuts.", at: { place: 'CZ_CAGEDOOR' }, r: 1.1, foot: true, inside: true, room: 'casino', lines: [] },
        { ...cage, text: 'Open box forty-one. Stay in the marker.', lines: [] },
        { text: 'Little G has wandered off: through to the staff fridge.', at: { place: 'CZ_FRIDGE' }, r: 1.4, foot: true, inside: true, room: 'casino', lines: [] },
        { text: 'The ham.', shots: HAM_SCENE },
        { ...alarm, lines: [[0.4, 'Davo', "That's the alarm. Is that the alarm? Callum, that's the alarm!"]] },
        { ...out, lines: [] },
        { ...car, text: 'A police car is coming down Southbank. Get a car, any car (F by one).', lines: [] },
        { ...evade, retry: { at: 'R4_GETAWAY', car: 'territorial', heading: -Math.PI / 2 }, lines: [[1.5, 'Little G', 'Left, bro! Left! Your other fucking left!']] },
        { text: 'Pull up on Clarendon Street.', at: { place: 'R4_CLEAR' }, r: 14, car: true },
        { text: 'Two hundred grand each.', shots: notes },
        { text: 'Get back in and take Davo home.', at: { place: 'CLAR_WHITE' }, r: 14, car: true, passenger: 'Davo',
          lines: [[1, 'You', 'Nobody spends it. Nobody says a word.'], [4, 'Brayden', 'Yep. Not a word. Who would I even tell?']] }
      ]
    };
  }
}];
