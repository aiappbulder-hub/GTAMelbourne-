// js/story/rat4.js: "The Casino", part 4 of the main story (docs/story/SCRIPT_2026.md). The old B5 heist built from B5's own
// steps (the casino, the table, the cage, the alarm, the police), with Davo, Little G and Brayden in place of Ruby.
import * as THREE from 'three/webgpu';
import { CASINO, CASINO_PLACES } from '../casino.js';
import { by } from './rat-kit.js';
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
// ---- the films inside (the room hangs high up: js/casino.js) -----------------------------------------------------------------
const game = () => window.__city;
const spotOf = (id) => CASINO_PLACES[id];
const local = (origin, id) => [spotOf(id).x - spotOf(origin).x, spotOf(id).z - spotOf(origin).z];
// the player's body really moves: the cage's heavy door gives way to whoever stands by it, and the room looks after whoever is in it
const stand = (x, z, heading = 0) => game().controllerManager.placePerson(x, CASINO.y, z, heading);
// (while a film runs the room's camera net, which pulls the camera in towards the player's head, stands down)
const filming = (on) => globalThis.document?.body.classList.toggle('film-free', on);
const indoors = () => { const c = game().casino; if (c?.enter && !c.inside) c.enter(); };
const outdoors = () => { const c = game().casino; if (c?.leave && c.inside) c.leave(); };
const ease = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };

// Callum orders at the bar; Davo and Little G stroll in behind him and slip through the cage door; cut to Brayden outside
// losing it over his list; and back to the bar, where the player has it again
function barFilm() {
  game().cast?.preload?.(['Business_Male_02']);
  const was = game().controllerManager.entities?.person;
  const back = was && { x: was.position.x, z: was.position.z, heading: was.heading };
  const fuss = (t, api) => {
    const b = api.person('Brayden'); if (!b) return null;
    const k = Math.sin(Math.min(1, t / 1.3) * Math.PI), y = 1.16 + k * 0.45;
    return [false, true].map(left => {
      const d = left ? 1 : -1;
      return { x: b.x + Math.cos(b.h) * d * (0.26 + k * 0.14) + Math.sin(b.h) * 0.22,
        y: b.y + y, z: b.z - Math.sin(b.h) * d * (0.26 + k * 0.14) + Math.cos(b.h) * 0.22, w: Math.max(0, Math.min(1, (3.9 - t) / 0.6)), left, hand: 'open' }; // (the hands drop before his last line)
    });
  };
  // A comic reaction for the film only. These two venue attendants are cast extras, not the game's security or patrol NPCs.
  const react = {
    at: { place: 'CZ_MEET' }, turn: -166,
    seconds: 6.2, // (his two lines, and a short pause either side)
    cam: { group: true, from: [0.35, 1.95, 3.65], look: [0.12, 1.16, 0], to: [0.45, 1.92, 3.5], fov: 50,
      alternates: [[0.2, 3.6, 3.5], [0.2, 3.9, 3.5], [2.8, 3.35, 2.8], [-2.8, 3.35, 2.8], [2.9, 2.15, -2.3], [-2.9, 2.15, -2.3]] },
    enter: () => { barman(false); outdoors(); giveProp('cut_Little G', null); giveProp('cut_Davo', null); giveProp('player', null); },
    people: [
      { who: 'Brayden', at: [0.15, 0.05], face: 'cam', reach: fuss, do: [[0.8, { bow: 0.1 }], [1.7, { bow: 0 }]] },
      { who: 'Venue attendant A', id: 'Business_Male_02', at: [-1.8, -0.65], face: 'Brayden', path: [[-0.7, -0.12]], speed: 2.1, wait: 0.22, do: [[1.25, { anim: 'listen' }]] },
      { who: 'Venue attendant B', id: 'Business_Male_02', at: [1.9, -0.72], face: 'Brayden', path: [[0.98, -0.2]], speed: 2.0, wait: 0.35, do: [[1.3, { anim: 'look', bow: 0.15 }]] }
    ],
    props: [{ key: 'list', kind: 'list', at: [0.25, 0.02, 0.45] }],
    lines: [['Brayden', `It's a list, mate! I'm allowed a list!`, 0.7], ['Brayden', `This is why I don't go out.`, 4]]
  };
  // the room's own barman (a plain figure, made to be seen from across the floor) is away while the film's one serves
  const barman = (here) => {
    const f = game().casino?.life?.people.find((q) => q.role === 'barman');
    if (!f) return;
    f.gone = here;
  };
  // his drink comes across the counter to him, and his hand goes to meet it
  const slid = (t) => -2.12 + 0.56 * ease((t - 0.5) / 1.1);
  const order = (t, api) => {
    const o = api.prop('drink');
    if (!o) return;
    o.position.copy(api.world(-1.04, 1.175, slid(t)));
    o.userData.level?.(0.65);
  };
  const takes = (t, api) => { const p = api.world(-1.04, 1.19, slid(t) + 0.05); return { x: p.x, y: p.y, z: p.z, w: ease((t - 1.1) / 0.6), left: false }; };
  const serves = (t, api) => { const p = api.world(-1.04, 1.2, slid(t) - 0.06); return { x: p.x, y: p.y, z: p.z, w: 1 - ease((t - 1.5) / 0.6), left: false }; };
  const full = (t, api) => giveProp('player', 'tumbler')?.userData.level?.(0.65);
  const drink = (t, api) => by(api, 'You', 0.16, 1.17 + 0.05 * Math.max(0, Math.sin(t * 1.4)), 0.3);
  const you = { who: 'You', at: [-0.9, -1.05], face: -150, hold: 'tumbler', reach: drink };
  const [dx, dz] = local('CZ_BAR', 'CZ_CAGEDOOR');
  const flat = (who) => ({ who, hold: 'duffelFlat', reach: carryBag(who) });
  return {
    at: { place: 'CZ_BAR' }, turn: 0,
    end: () => { filming(false); barman(false); indoors(); if (back) stand(back.x, back.z, back.heading); },
    shots: [
      // along the counter: the back bar, the barman pouring, Callum ordering
      { seconds: 2.8, cam: { from: [-2.6, 1.72, -2.28], look: [-0.7, 1.26, -2.18], to: [-2.45, 1.68, -2.25], fov: 50, free: true },
        enter: () => { indoors(); filming(true); barman(true); }, update: order,
        props: [{ key: 'drink', kind: 'tumbler', at: [-1.04, 1.175, -2.12] }],
        people: [{ who: 'You', at: [-0.9, -1.15], face: -168, reach: takes }, { who: 'Barman', id: 'Business_Male_02', at: [-0.95, -2.75], face: 'You', bow: 0.08, reach: serves }] },
      { seconds: 5.6, cam: { from: [-1.85, 1.68, -2.32], look: [-0.85, 1.2, 0.6], to: [-1.75, 1.66, -2.2], fov: 50, free: true },
        update: full,
        people: [you,
          { ...flat('Davo'), at: [-1.5, 1.4], path: [[4.6, 1.5]], speed: 1.15 },
          { ...flat('Little G'), at: [-2.9, 1.8], path: [[3.4, 1.85]], speed: 1.15 }] },
      // from inside the cage: they come through the door towards the lens
      { seconds: 3.2, cam: { from: [dx - 4.3, 1.68, dz - 0.95], look: [dx - 0.9, 1.15, dz + 0.15], to: [dx - 4.45, 1.66, dz - 1.0], fov: 50, free: true },
        enter: () => stand(spotOf('CZ_CAGEDOOR').x, spotOf('CZ_CAGEDOOR').z, -Math.PI / 2),
        people: [{ ...flat('Davo'), at: [dx + 0.1, dz + 0.1], path: [[dx - 2.7, dz + 0.15]], speed: 0.95 },
          { ...flat('Little G'), at: [dx + 1.3, dz - 0.15], path: [[dx - 1.5, dz - 0.15]], speed: 0.95 }] },
      react
    ]
  };
}

// the vault: Callum comes in on the other two, box forty-one is open and emptying, the duffels fill, and out they go,
// all but Little G, who drifts off towards the staff fridge. No talk.
const DRAWER = [0.17, 1.22, 1.0]; // box forty-one's drawer, pulled out of the back wall (from CZ_CAGE)
const STACKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [DRAWER[0] - 0.165 + (i % 3) * 0.165, DRAWER[1] + 0.022 + (i < 4 ? 0 : 0.024), DRAWER[2] - 0.11 + (i < 4 ? [0, 1, 0, 1][i] : (i % 2)) * 0.1 + (i % 3 === 1 ? 0.03 : 0)]);
const BAGGED = [[-0.1, 1.19, 0.38], [0.08, 1.19, 0.45], [-0.02, 1.2, 0.47], [0.12, 1.2, 0.36], [-0.14, 1.2, 0.46], [0.02, 1.215, 0.4]];
function vaultFilm() {
  let hidden = null;
  const staff = (gone) => { // (nobody counts notes a metre from it: the nearest cashier is away)
    const people = game().casino?.life?.people;
    if (gone && !hidden && people) { hidden = people.filter((f) => f.role === 'cashier' && f.x > -969); for (const f of hidden) f.gone = true; }
    else if (!gone && hidden) { for (const f of hidden) f.gone = false; hidden = null; }
  };
  const box = [{ key: 'box', kind: 'strongbox', at: DRAWER }, ...STACKS.map((at, i) => ({ key: `s${i}`, kind: 'notes', at }))];
  const table = [{ key: 'stageTable', kind: 'table', at: [0, 0, 0.42] }];
  const bag = [{ key: 'loadBag', kind: 'duffelOpen', at: [0, 1.025, 0.42] }, ...BAGGED.map((at, i) => ({ key: `in${i}`, kind: 'notes', at }))];
  const show = (api, taken, filled) => {
    STACKS.forEach((_, i) => { const o = api.prop(`s${i}`); if (o) o.visible = i < STACKS.length - taken; });
    BAGGED.forEach((_, i) => { const o = api.prop(`in${i}`); if (o) o.visible = i < filled; });
  };
  // from the drawer to the bag and back, a bundle in the fingers on the way over
  const PERIOD = 1.0, GRAB = 0.35, DROP = 0.75;
  const haul = (who, delay, side) => (t, api) => {
    const a = api.person(who); if (!a) return null;
    const u = Math.max(0, t - delay) % PERIOD, drawer = api.world(DRAWER[0] + side * 0.14, DRAWER[1] + 0.13, DRAWER[2] - 0.08), over = api.world(side * 0.17, 1.3, 0.66);
    const k = u < GRAB ? 1 - ease(u / 0.28) : ease((u - GRAB) / (DROP - GRAB));
    const p = drawer.lerp(over, k);
    return { x: p.x, y: p.y + Math.sin(k * Math.PI) * 0.08, z: p.z, w: 1, left: false, hand: 'pinch', grip: 'pinch' };
  };
  const haulers = [['Davo', 0, -1], ['Little G', 0.5, 1]];
  const carried = (t, api) => {
    let taken = 0, filled = 0;
    for (const [who, delay] of haulers) {
      const a = api.cast.actor(api.key(who)), o = api.prop(`c_${who}`), u = (t - delay) % PERIOD;
      taken += Math.max(0, Math.floor((t - delay - GRAB) / PERIOD) + 1);
      filled += Math.max(0, Math.floor((t - delay - DROP) / PERIOD) + 1);
      const pin = a && pinchOf(a, 'R', {});
      if (o && pin) { o.visible = t > delay && u >= GRAB && u < DROP; o.position.copy(pin.at); o.rotation.set(0, api.person(who)?.h || 0, 0); }
    }
    show(api, Math.min(taken, STACKS.length), Math.min(filled, BAGGED.length));
  };
  // Paper props move with the cast's fingers into the duffel.
  const loadBeat = (who, side, delay) => (t, api) => {
    const a = api.person(who); if (!a) return null;
    const u = t-delay, inK = ease((u-.25)/.65), outK = ease((u-1.16)/.55);
    const x = side*(.32-.21*inK+.21*outK), y = 1.37 + .10*inK - .16*ease((u-.95)/.28) + .16*outK;
    const p = api.world(x, y, .42 + .04*side);
    const f = new THREE.Vector3(Math.sin(a.h), -.20, Math.cos(a.h)).normalize(), palm = new THREE.Vector3(0,-1,0);
    return { x:p.x,y:p.y,z:p.z,w:1-ease((u-1.3)/.55),left:false,f,p:palm,grip:'pinch',hand:'pinch' };
  };
  const fillBeat = (t, api) => {
    show(api, 2, 0);
    for (const [who, side, delay, key] of [['You',-1,0,'cashA'],['Davo',1,.85,'cashB']]) {
      const o = api.prop(key), deposited = api.prop(key+'In'), a = api.cast.actor(api.key(who));
      const pin = a && pinchOf(a,'R',{});
      if (o && pin) { o.visible = t < delay+1.16; o.position.copy(pin.at); o.position.y -= .022; o.rotation.set(0, api.person(who)?.h || 0, 0); }
      if (deposited) deposited.visible = t >= delay+1.16;
    }
  };
  const [dx, dz] = local('CZ_CAGE', 'CZ_CAGEDOOR');
  const full = (who) => ({ hold: 'duffel', reach: carryBag(who) });
  const handle = (x) => (t, api) => { const p = api.world(x, 1.43, 0.42); return { x: p.x, y: p.y, z: p.z, w: Math.min(1, t * 2), left: false }; };
  const end = () => { // back in the room's own hands: Callum in the cage, facing the way to the fridge
    filming(false); staff(false); indoors(); stand(spotOf('CZ_CAGE').x, spotOf('CZ_CAGE').z, -Math.PI / 2);
  };
  return {
    at: { place: 'CZ_CAGE' }, turn: 0, end,
    shots: [
      { seconds: 3.2, cam: { from: [-1.4, 1.95, -1.42], look: [1.0, 1.08, 0.45], to: [-1.15, 1.9, -1.35], fov: 55, free: true },
        enter: () => { indoors(); filming(true); stand(spotOf('CZ_CAGE').x + dx, spotOf('CZ_CAGE').z + dz, -Math.PI / 2); },
        props: [...box, ...table, ...bag, { key: 'c_Davo', kind: 'notes', at: [0, -5, 0] }, { key: 'c_Little G', kind: 'notes', at: [0, -5, 0] }],
        update: (t, api) => { staff(true); show(api, 0, 0); },
        people: [{ who: 'You', at: [2.9, -0.25], path: [[1.5, 0.1]], speed: 0.8, face: [0.17, 1.0], hold: 'duffelFlat', reach: carryBag('You') },
          { who: 'Davo', at: [-0.5, 0.92], face: [DRAWER[0], DRAWER[2]], bow: 0.15 },
          { who: 'Little G', at: [0.82, 0.92], face: [DRAWER[0], DRAWER[2]], bow: 0.15 }] },
      { seconds: 3.4, cam: { from: [0, 2.22, -1.34], look: [0, 1.24, .36], to: [.08, 2.12, -1.26], fov: 55, free: true },
        props: [...box, ...table, { key: 'loadBag', kind: 'duffelOpen', at: [0, 1.025, 0.42] },
          {key:'cashA',kind:'notes',at:[-.23,1.21,.39]}, {key:'cashB',kind:'notes',at:[.23,1.21,.45]},
          {key:'cashAIn',kind:'notes',at:[-.08,1.20,.39]}, {key:'cashBIn',kind:'notes',at:[.08,1.20,.45]}],
        people: [{who:'You',at:[-.65,.10],face:[0,.42],bow:.18,reach:loadBeat('You',-1,0)},
          {who:'Davo',at:[.65,.10],face:[0,.42],bow:.18,reach:loadBeat('Davo',1,.85)}],
        update: fillBeat },
      { seconds: 4.2, cam: { from: [0.1, 2.2, -0.65], look: [0.17, 1.2, 0.85], to: [0.14, 2.08, -0.45], fov: 48, free: true },
        props: [...box, ...table, ...bag, { key: 'c_Davo', kind: 'notes', at: [0, -5, 0] }, { key: 'c_Little G', kind: 'notes', at: [0, -5, 0] }],
        update: carried,
        people: [{ who: 'Davo', at: [-0.52, 0.86], face: [DRAWER[0], 0.8], bow: 0.2, hold: null, reach: haul('Davo', 0, -1) },
          { who: 'Little G', at: [0.85, 0.86], face: [DRAWER[0], 0.8], bow: 0.2, reach: haul('Little G', 0.5, 1) }] },
      { seconds: 4.4, cam: { from: [2.55, 1.82, -1.4], look: [0.0, 1.05, 0.35], to: [2.75, 1.78, -1.4], fov: 55, free: true },
        props: [...box, ...table, { key: 'bagA', kind: 'duffel', at: [-0.2, 1.43, 0.42] }, { key: 'bagB', kind: 'duffel', at: [0.22, 1.43, 0.46] }],
        update: (t, api) => { show(api, STACKS.length, 0); for (const k of ['bagA', 'bagB']) { const o = api.prop(k); if (o) o.visible = t < 1.2; } },
        people: [
          { who: 'You', at: [-0.62, 0.15], face: [0, 0.42], reach: handle(-0.2), do: [[1.2, { ...full('You'), face: 90, path: [[0.0, -0.35], [1.5, -0.45]], speed: 0.7 }]] },
          { who: 'Davo', at: [0.2, 0.95], face: [0.2, 0], reach: handle(0.22), do: [[1.2, { ...full('Davo'), face: 90, path: [[0.75, 0.75], [1.4, 0.35]], speed: 0.55 }]] },
          { who: 'Little G', at: [-1.35, 0.45], face: -90, wait: 1.4, path: [[-3.6, 0.5]], speed: 0.85 }] }
    ]
  };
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
    const [enter, sit, , alarm, out, , evade] = all.find((m) => m.id === 'B5').steps;
    return {
      id: 'R4', tidy: heat.tidy, boxes: heat.boxes, cars: heat.cars, act: '2016', name: 'The Casino', giver: 'Davo', crew: 'Callum', start: { place: 'CLAR_WHITE' }, reward: 25000, chain: true,
      call: ['Davo', 'Casino on the river.'],
      begin: { card: ['THE CASINO', 'Southbank'], quick: true, car: { id: 'territorial', place: 'LG_CAR', heading: 0 } },
      steps: [
        { text: 'Get in (F) and drive Davo to the casino.', at: { place: 'R4_PARK' }, r: 14, car: true, passenger: 'Davo',
          lines: [[2, 'You', 'Who owns this place?'], [5, 'Davo', "Some company. It's always some company."]] },
        { text: 'Meet Little G and Brayden on the promenade.', at: { place: 'CZ_MEET' }, r: 6, foot: true },
        { text: 'The promenade.', shots: MEET },
        { ...enter, retry: { at: 'CZ_MEET' }, lines: [] },
        { ...sit, text: 'Order a drink at the bar and look like money while the cameras swing.', at: { place: 'CZ_BAR' }, r: 1.6, wait: 2, lines: [] },
        { text: 'At the bar.', shots: barFilm },
        { text: 'The others are in. Through the door at the east end of the cage.', at: { place: 'CZ_CAGEDOOR' }, r: 1.1, foot: true, inside: true, room: 'casino', lines: [] },
        { text: 'Box forty-one.', shots: vaultFilm },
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
