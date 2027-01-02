// js/story/rat4.js: "The Casino", part 4 of the main story (docs/story/SCRIPT_2026.md). The old B5 heist built from B5's own
// steps (the casino, the table, the cage, the alarm, the police), with Davo, Little G and Brayden in place of Ruby.
import * as THREE from 'three/webgpu';
import { handToMouth, clearSpot } from './stage.js';
import { makeProp, giveProp } from './props.js';
import { pinchOf } from '../hand-poses.js';
import * as heat from './heat.js';

export const PLACES = {
  R4_PARK: { x: -806, z: 478, label: 'Southbank, by the casino' },
  R4_GETAWAY: { x: heat.GETAWAY.x, z: heat.GETAWAY.z, label: 'Southbank promenade, west of the casino' }, // (the getaway car, js/story/heat.js)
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
// A comic reaction for the film only. These two venue attendants are cast
// extras, not the game's security or patrol NPCs, and the room insert is a camera cut.
function meetFilm() {
  const room = window.__city?.casino?.look?.group?.parent;
  let oldVisible;
  const fuss = (t, api) => {
    const b = api.person('Brayden'); if (!b) return null;
    const k = Math.sin(Math.min(1, t / 1.3) * Math.PI), y = 1.16 + k * 0.45;
    return [false, true].map(left => {
      const d = left ? 1 : -1;
      return { x: b.x + Math.cos(b.h) * d * (0.26 + k * 0.14) + Math.sin(b.h) * 0.22,
        y: b.y + y, z: b.z - Math.sin(b.h) * d * (0.26 + k * 0.14) + Math.cos(b.h) * 0.22, w: Math.max(0, Math.min(1, (3.9 - t) / 0.6)), left, hand: 'open' }; // (the hands drop before his last line)
    });
  };
  const react = {
    seconds: 6.2, // (his two lines, and a short pause either side)
    cam: { group: true, from: [0.35, 1.95, 3.65], look: [0.12, 1.16, 0], to: [0.45, 1.92, 3.5], fov: 50,
      alternates: [[0.2, 3.6, 3.5], [0.2, 3.9, 3.5], [2.8, 3.35, 2.8], [-2.8, 3.35, 2.8], [2.9, 2.15, -2.3], [-2.9, 2.15, -2.3]] },
    enter: () => { giveProp('cut_Little G', null); giveProp('cut_Davo', null); giveProp('player', null); },
    people: [
      { who: 'Brayden', at: [0.15, 0.05], face: 'cam', reach: fuss, do: [[0.8, { bow: 0.1 }], [1.7, { bow: 0 }]] },
      { who: 'Venue attendant A', id: 'Business_Male_02', at: [-1.8, -0.65], face: 'Brayden', path: [[-0.7, -0.12]], speed: 2.1, wait: 0.22, do: [[1.25, { anim: 'listen' }]] },
      { who: 'Venue attendant B', id: 'Business_Male_02', at: [1.9, -0.72], face: 'Brayden', path: [[0.98, -0.2]], speed: 2.0, wait: 0.35, do: [[1.3, { anim: 'look', bow: 0.15 }]] }
    ],
    props: [{ key: 'list', kind: 'list', at: [0.25, 0.02, 0.45] }],
    lines: [['Brayden', `It's a list, mate! I'm allowed a list!`, 0.7], ['Brayden', `This is why I don't go out.`, 4]]
  };
  // A camera-only movie insert, filmed on an abstract tabletop within the
  // existing set. Paper props move with the cast's fingers into the duffel.
  const ease = k => { k = Math.max(0, Math.min(1,k)); return k*k*(3-2*k); };
  const loadBeat = (who, side, delay) => (t, api) => {
    const a = api.person(who); if (!a) return null;
    const u = t-delay, inK = ease((u-.25)/.65), outK = ease((u-1.16)/.55);
    const x = side*(.32-.21*inK+.21*outK), y = 1.37 + .10*inK - .16*ease((u-.95)/.28) + .16*outK;
    const p = api.world(x, y, .42 + .04*side);
    const f = new THREE.Vector3(Math.sin(a.h), -.20, Math.cos(a.h)).normalize(), palm = new THREE.Vector3(0,-1,0);
    return { x:p.x,y:p.y,z:p.z,w:1-ease((u-1.3)/.55),left:false,f,p:palm,grip:'pinch',hand:'pinch' };
  };
  const fillBeat = (t, api) => {
    for (const [who, side, delay, key] of [['You',-1,0,'cashA'],['Davo',1,.85,'cashB']]) {
      const o = api.prop(key), deposited = api.prop(key+'In'), a = api.cast.actor(api.key(who));
      const pin = a && pinchOf(a,'R',{});
      if (o && pin) { o.visible = t < delay+1.16; o.position.copy(pin.at); o.position.y -= .022; o.rotation.set(0, api.person(who)?.h || 0, 0); }
      if (deposited) deposited.visible = t >= delay+1.16;
    }
  };
  const insert = {
    seconds: 3.25, at: { place: 'CZ_CAGE' }, turn: 0,
    cam: { from: [0, 2.22, -1.34], look: [0, 1.24, .36], to: [.08, 2.12, -1.26], fov: 55, free: true },
    enter: () => { if (room) { if (oldVisible === undefined) oldVisible = room.visible; room.visible = true; } },
    props: [{key:'stageTable',kind:'table',at:[0,0,.42]}, {key:'loadBag',kind:'duffelOpen',at:[0,1.025,.42]},
      {key:'cashA',kind:'notes',at:[-.23,1.21,.39]}, {key:'cashB',kind:'notes',at:[.23,1.21,.45]},
      {key:'cashAIn',kind:'notes',at:[-.08,1.20,.39]}, {key:'cashBIn',kind:'notes',at:[.08,1.20,.45]}],
    people: [{who:'You',at:[-.65,.10],face:[0,.42],bow:.18,reach:loadBeat('You',-1,0)},
      {who:'Davo',at:[.65,.10],face:[0,.42],bow:.18,reach:loadBeat('Davo',1,.85)}],
    update: fillBeat, lines: []
  };
  // If the lazy arcade scenery isn't in memory yet, omit the insert rather than load
  // another room or move the player. The original gameplay sequence is unchanged.
  return { ...MEET, shots: [...MEET.shots, react, ...(room ? [insert] : [])], end: () => {
    if (room && oldVisible !== undefined) room.visible = oldVisible;
  } };
}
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
// The full bag hangs beside the character, with a steady shoulder and lowered hand.
const carryBag = (who) => (t, api) => {
  const a = api.person(who); if (!a) return null;
  const sx = -Math.cos(a.h), sz = Math.sin(a.h);
  return { x: a.x + sx * 0.34 + Math.sin(a.h) * 0.06, y: a.y + 0.91, z: a.z + sz * 0.34 + Math.cos(a.h) * 0.06,
    w: 1, left: false };
};
const HAM_SCENE = {
  at: atFridge,
  shots: [
    { seconds: 2.2, cam: { from: [1.7, 1.7, 2.5], look: [-0.25, 0.95, -0.2], to: [1.3, 1.65, 2.35], fov: 52 },
      enter: () => window.__city.controllerManager.placePerson(-989.4, 1600, 594.2, 0), // (the fridge opens for whoever is at it)
      people: [{ who: 'Little G', at: [-0.55, -0.15], face: -100, reach: inFridge }, { who: 'You', at: [1.1, 0.2], face: 'Little G', hold: 'duffel', reach: carryBag('You') }] },
    { seconds: 4.5, cam: { from: [1.9, 1.72, 2.4], look: [-0.25, 0.98, -0.05], to: [1.7, 1.68, 2.25], fov: 48 }, props: HAM, update: withHam,
      people: [{ who: 'Little G', face: 'You', reach: armsFull }, { who: 'You', face: 'Little G', hold: 'duffel', reach: carryBag('You'), do: [[2.3, { bow: 0.28 }]] }],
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
  const floorBag = [{ key: 'fullBag', kind: 'duffel', at: [0.47, 0.405, -0.45], turn: 18 }];
  const crew = [{ who: 'Little G', at: [-1.25, -0.18], face: 'Davo', hold: 'duffel', reach: carryBag('Little G') },
    { who: 'Brayden', at: [2.35, -0.35], face: 'Davo', hold: 'duffel', reach: carryBag('Brayden') }];
  // beside the car he has just got out of, the camera on the far side of him from it
  const car = window.__city.controllerManager.entities.car.position, spot = clearSpot(car.x, car.z, 3.2);
  return {
    at: spot, turn: Math.atan2(spot.x - car.x, spot.z - car.z) * 180 / Math.PI, end: clear,
    shots: [
      { seconds: 4.5, cam: { from: [-0.2, 1.55, 4.6], look: [0.45, 0.95, 0], to: [-0.1, 1.45, 4.35], fov: 52 }, props: floorBag, enter: make, update: fly,
        people: [{ who: 'Davo', at: [0, 0], face: 0, reach: [throwUp(false), throwUp(true)].reduce((a, b) => (t, api) => [a(t, api), b(t, api)].filter(Boolean)) },
          { who: 'You', at: [1.45, 0.2], face: 'Davo', hold: 'duffel', reach: carryBag('You') }, ...crew],
        lines: [['Davo', "Two hundred grand each. I'm going to buy Mum a recliner."]] },
      { seconds: 4, cam: { from: [-1.8, 2.1, 2.6], look: [0.1, 0.5, 0], to: [-1.4, 1.9, 2.2] },
        props: floorBag, enter: () => { t0 = 6; }, update: fly,
        people: [{ who: 'Davo', bow: 0.9, hold: 'notes', path: [[0.6, 0.5], [-0.3, 0.7], [-0.6, -0.2]], speed: 0.45, reach: grab },
          { who: 'You', face: 'Davo', hold: 'duffel', reach: carryBag('You') }, ...crew] }
    ]
  };
}

export const JOBS = [{
  id: 'R4',
  build(all) {
    const [enter, sit, cage, alarm, out, , evade] = all.find((m) => m.id === 'B5').steps;
    return {
      id: 'R4', tidy: heat.tidy, boxes: heat.boxes, cars: heat.cars, act: '2016', name: 'The Casino', giver: 'Davo', crew: 'Callum', start: { place: 'CLAR_WHITE' }, reward: 25000, chain: true,
      call: ['Davo', 'Casino on the river.'],
      begin: { card: ['THE CASINO', 'Southbank'], quick: true, car: { id: 'territorial', place: 'LG_CAR', heading: 0 } },
      steps: [
        { text: 'Get in (F) and drive Davo to the casino.', at: { place: 'R4_PARK' }, r: 14, car: true, passenger: 'Davo',
          lines: [[2, 'You', 'Who owns this place?'], [5, 'Davo', "Some company. It's always some company."]] },
        { text: 'Meet Little G and Brayden on the promenade.', at: { place: 'CZ_MEET' }, r: 6, foot: true },
        { text: 'The promenade.', shots: meetFilm },
        { ...enter, retry: { at: 'CZ_MEET' }, lines: [] },
        { ...sit, text: 'Order a drink at the bar and look like money while the cameras swing.', at: { place: 'CZ_BAR' }, r: 1.6, lines: [] },
        { text: "The cashier's cage: that door at its east end never shuts.", at: { place: 'CZ_CAGEDOOR' }, r: 1.1, foot: true, inside: true, room: 'casino', lines: [] },
        { ...cage, text: 'Open box forty-one. Stay in the marker.', lines: [] },
        { text: 'Little G has wandered off: through to the staff fridge.', carryCash: true, at: { place: 'CZ_FRIDGE' }, r: 1.4, foot: true, inside: true, room: 'casino', lines: [] },
        { text: 'The ham.', shots: HAM_SCENE },
        { ...alarm, carryCash: true, lines: [[0.4, 'Davo', "That's the alarm. Is that the alarm? Callum, that's the alarm!"]] },
        { ...out, carryCash: true, lines: [] },
        { text: 'Outside.', shots: heat.FILM },
        { text: 'Get to the car.', at: { place: 'R4_GETAWAY' }, r: 5, car: true, onFoot: true, noDrive: true, carryCash: true, give: 'm4', retry: { at: 'CZ_DOOR' }, onStart: heat.fightStart, during: heat.fightTick },
        { ...evade, text: 'The police are on you. Lose them: get 200 m clear and stay clear.', time: 210, evade: { ...evade.evade, lose: 200, dist: heat.chaseDist, from: { ...heat.toWorld(24, 9), heading: heat.GETAWAY.heading } }, noDrive: true, onStart: heat.chaseStart, during: heat.chaseTick, retry: { at: 'R4_GETAWAY', car: 'territorial', heading: heat.GETAWAY.heading }, lines: [[1.5, 'Little G', 'Left, bro! Left! Your other fucking left!']] },
        { text: 'Pull up on Clarendon Street.', at: { place: 'R4_CLEAR' }, r: 14, car: true, onStart: heat.chaseOver },
        { text: 'Two hundred grand each.', shots: notes, onStart: heat.tidy },
        { text: 'Get back in and take Davo home.', at: { place: 'CLAR_WHITE' }, r: 14, car: true, passenger: 'Davo',
          lines: [[1, 'You', 'Nobody spends it. Nobody says a word.'], [4, 'Brayden', 'Yep. Not a word. Who would I even tell?']] }
      ]
    };
  }
}];
