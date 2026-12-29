// js/story/rat1.js: "First Job", part 1 of the main story (docs/story/SCRIPT_2026.md): Davo walks you to Vince's table on
// Lygon Street, the drive to Gertrude Street, the man with the envelope, and back to the table. Filmed with js/story/shots.js.
import { makeProp, pour, giveProp } from './props.js';
import { terrainHeight } from '../terrain.js';
import { PASS_AT } from '../acts.js';

// Vince's restaurant (part 8 uses it too): a spot on the wall on the east side of Lygon St by Argyle Square. TURN: degrees,
// out from the wall to the road. In a scene, x runs along the footpath, z out from the wall (the kerb is about 4.8 m out).
export const R1_TURN = -117;
export const local = (o, turn) => (x, z) => {
  const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
  return { x: o.x + x * c + z * s, z: o.z - x * s + z * c };
};
export const R1_VINCE = { x: 493.7, z: -1351.85, label: "Vince's restaurant, Lygon St" };
const W = local(R1_VINCE, R1_TURN);
export const R1_VINCE_CAR = { ...W(4.6, 6.1), label: "Vince's black car at the kerb" };
const STREET = 2.67; // (rad: Lygon St, heading north)

// Gertrude St from the Nicholson St corner: s metres east along it, `off` metres to the north of its middle
const G = (s, off) => ({ x: Math.round((965 + 0.89 * s + 0.457 * off) * 10) / 10, z: Math.round((-853 + 0.457 * s - 0.89 * off) * 10) / 10 });
const MAN = G(44, 7.6);

export const PLACES = {
  R1_VINCE, R1_VINCE_CAR,
  R1_MEET: { ...W(-6.5, 2.6), label: 'Argyle Square, Lygon St' },
  R1_CAR: { ...W(-7, 6.2), label: "Davo's car, outside Vince's" },
  R1_GERT: { ...G(26, 7.6), label: 'Gertrude St, Fitzroy' },
  R1_GERT_CAR: { ...G(30, 3), label: 'Gertrude St, Fitzroy' }
};
export const ROUTES = { R1_RUN: [44, 56, 68, 82, 96].map((s) => { const p = G(s, 7.6); return [p.x, p.z]; }) };

/** Things standing outside a place while a job is on: `items` as a shot's props ({ kind, at: [x, y, z], turn, text }) */
export function dressing(origin, turn, items) {
  const at = local(origin, turn);
  let made = null;
  return {
    show() {
      if (made) return made;
      made = []; // (filled one by one: a prop that can't be built is missed once, never rebuilt every frame)
      for (const it of items) {
        const o = makeProp(it.kind), p = at(it.at[0], it.at[2]);
        if (it.text) o.userData.paint?.(it.text);
        o.position.set(p.x, terrainHeight(p.x, p.z) + it.at[1], p.z);
        o.rotation.y = ((turn + (it.turn || 0)) * Math.PI) / 180;
        window.__city.scene.add(o);
        made.push(o);
      }
      return made;
    },
    remove() { for (const o of made || []) o.removeFromParent(); made = null; }
  };
}

// Nonna's, Vince's restaurant: its front, three tables on the footpath and his black car (part 8 calls nonnas.show() too)
export const nonnas = dressing({ x: R1_VINCE.x, z: R1_VINCE.z }, R1_TURN, [
  { kind: 'awning', at: [0.2, 3.05, 0.05] },
  { kind: 'sign', at: [0.2, 2.5, 1.3], text: "NONNA'S TRATTORIA" },
  { kind: 'window', at: [-0.1, 1.55, 0.08] },
  { kind: 'window', at: [2.35, 1.55, 0.08] },
  { kind: 'door', at: [-2.5, 0, 0.35] },
  { kind: 'cafetable', at: [0, 0, 1.15] }, { kind: 'chair', at: [0, 0, 0.38] },
  { kind: 'cafetable', at: [3.1, 0, 0.9] }, { kind: 'chair', at: [2.4, 0, 0.9], turn: 90 }, { kind: 'chair', at: [3.8, 0, 0.9], turn: -90 },
  { kind: 'cafetable', at: [-4.7, 0, 0.75] }, { kind: 'chair', at: [-5.4, 0, 0.75], turn: 90 },
  { kind: 'glass', at: [3.0, 0.815, 0.95] }, { kind: 'bottle', at: [-4.6, 0.89, 0.75] },
  { kind: 'darkcar', at: [4.6, 0, 6.1], turn: 90 }
]);

// ---- the table ---------------------------------------------------------------------------------------------------------
const AT = { x: R1_VINCE.x, z: R1_VINCE.z };
const TABLE = [
  { key: 'plate', kind: 'plate', at: [-0.04, 0.762, 0.93] },
  { key: 'bread', kind: 'bread', at: [0.02, 0.79, 1.16], turn: 30 },
  { key: 'bottle', kind: 'bottle', at: [0.28, 0.89, 1.06] },
  { key: 'wine', kind: 'wine', at: [-0.26, 0.836, 0.93] } // (by Vince's right hand: he picks it up)
];
// Snake, having a smoke by the door
const snake = () => ({ who: 'Snake', at: [-2.5, 0.75], face: 12, hold: 'cigarette', reach: (t, api) => {
  const m = api.cast.mouthAt(api.key('Snake'), api.world(0, 0, 0)), k = (t % 3.5) / 3.5;
  return m && k < 0.45 ? { x: m.x, y: m.y - 0.05, z: m.z, w: Math.min(1, Math.sin((k / 0.45) * Math.PI) * 1.4), left: false } : null;
} });
const set = (...without) => TABLE.filter((p) => !without.includes(p.key));
const vince = (more) => ({ who: 'Vince', at: [0, 0.45], face: 0, hips: 0.5, anim: 'sit', ...more });
const P = (api, x, y, z, left = false, w = 1) => { const v = api.world(x, y, z); return { x: v.x, y: v.y, z: v.z, w, left }; };
const ramp = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
/** Vince pours into the glass `key` from `start` s: the step's `update`, and `reach` for his arm */
function wine(key, start) {
  let step = null;
  return {
    update: (t, api, dt) => { if (t >= start) (step ||= pour('cut_Vince', 'bottle', api.prop(key), 2.2, { to: 0.7 }))(dt); },
    reset: () => { step = null; },
    reach: () => step?.reach || null
  };
}
/** Davo fiddling with his collar with both hands as he goes */
const collar = (t, api) => {
  const d = api.person('Davo');
  if (!d) return null;
  const fx = Math.sin(d.h), fz = Math.cos(d.h), tug = Math.sin(t * 7) * 0.025, w = ramp(t, 0.3, 0.8) * (1 - ramp(t, 1.6, 2.1));
  if (w <= 0) return null;
  return [1, -1].map((s) => ({ x: d.x + fx * 0.17 + fz * 0.085 * s, y: d.y + 1.47 + tug * s, z: d.z + fz * 0.17 - fx * 0.085 * s, w, left: s > 0 }));
};

/** Vince takes his glass off the table (GRAB s into the shot), sips, and puts it back (BACK); the left hand stays on the cloth */
const GRAB = 0.8, BACK = 4.2;
const toGlass = (t, api) => {
  const w = t < BACK ? Math.max(ramp(t, 0.15, GRAB - 0.15) * (1 - ramp(t, GRAB + 0.3, GRAB + 0.9)), ramp(t, 3.2, BACK - 0.1)) : 1 - ramp(t, BACK, BACK + 0.7);
  const rest = P(api, 0.27, 0.85, 0.8, true), q = api.person('Vince');
  if (w <= 0 || !q) return [rest];
  const at = api.world(-0.26, 0.796, 0.93), f = { x: Math.sin(q.h), y: 0, z: Math.cos(q.h) };
  return [rest, { x: at.x, y: at.y, z: at.z, w, left: false, grip: 'pinch', f, p: { x: Math.cos(q.h), y: 0, z: -Math.sin(q.h) }, along: { x: 0, y: 1, z: 0 } }];
};
const sip = (t, api) => {
  const held = t >= GRAB && t < BACK;
  api.prop('wine').visible = !held;
  if (held) giveProp('cut_Vince', 'wine', 'right')?.userData.level(0.7);
};

function meet() {
  const lunch = wine('wine', 0.2);
  // (the loaf held up over the plate, pulled well apart, and the halves dropped to the sides)
  const tear = (t, api) => { const up = ramp(t, 0.1, 0.7), k = ramp(t, 0.8, 1.5), down = ramp(t, 2.1, 2.8); return [false, true].map((l) => P(api, (l ? 1 : -1) * (0.06 + k * 0.25), 0.84 + 0.07 * up - 0.03 * down, 0.95, l)); };
  // beside the table, turned half to the camera (their backs were all you saw)
  const you = { who: 'You', at: [1.1, 1.05], face: -62 }, davo = { who: 'Davo', at: [-1.15, 0.8], face: 58, reach: null };
  return {
    at: AT, turn: R1_TURN,
    shots: [
      // Davo walks you up the footpath, fussing with his collar
      { seconds: 5, cam: { from: [-1.4, 1.6, 3.9], look: [-4.6, 1.2, 2.2], to: [1.3, 1.6, 4.0], lookTo: [-1.3, 1.15, 1.9] }, props: set(),
        people: [{ who: 'You', at: [-6, 2.7], path: [[-1.5, 2.45]], speed: 1.05, face: 75 },
          { who: 'Davo', at: [-5.6, 1.7], path: [[-1.3, 1.55]], speed: 1.05, face: 75, reach: collar },
          vince({ bow: 0.4, hold: [['bread', 'left'], ['bread', 'right']], reach: tear }), snake()],
        lines: [['Davo', "Whatever he says, just nod. And don't touch the bread till he does."]] },
      // Vince, head down, tears his bread
      { seconds: 3.5, cam: { from: [0.45, 1.32, 1.95], look: [-0.02, 1.05, 0.65], to: [0.35, 1.3, 1.8] }, props: set('bread'),
        people: [you, davo, vince({ bow: 0.45, hold: [['bread', 'left'], ['bread', 'right']], reach: tear })],
        lines: [['Vince', "So this is the one who doesn't talk."]] },
      // and pours himself a red while you answer
      { seconds: 4, cam: { from: [-0.6, 1.6, 3.15], look: [0.15, 1.22, 0.8], to: [-0.5, 1.56, 2.95] }, props: set('bottle'),
        enter: lunch.reset, update: lunch.update,
        people: [{ who: 'You' }, { who: 'Davo' }, vince({ bow: 0.35, hold: 'bottle', reach: lunch.reach, act: { name: 'pour', at: 0.2, arms: '' } })],
        lines: [['You', "I talk. I just don't rat."]] },
      // now he looks up
      { seconds: 7.5, cam: { from: [-0.5, 1.22, 2.1], look: [0, 1.12, 0.45], to: [-0.4, 1.2, 1.75] }, props: set(),
        enter: (api) => api.prop('wine').userData.level(0.7), update: sip,
        people: [{ who: 'You' }, { who: 'Davo', face: 'Vince' }, vince({ face: 10, act: { name: 'drink', at: GRAB, speed: 1.2 }, reach: toGlass, do: [[GRAB, { hold: ['wine', 'right'] }], [BACK, { hold: null }]] })],
        lines: [['Vince', "Good. A man in Fitzroy has an envelope of mine. He's had it since Tuesday. It's Thursday.", 3.4]] }
    ]
  };
}

/** The man with the envelope, counting it on the footpath; he sees you and is off (the chase follows) */
function mark() {
  return {
    at: { x: MAN.x, z: MAN.z }, turn: 153, // (x: west along the footpath, z: out to the road)
    shots: [
      { seconds: 2.6, cam: { from: [2.6, 1.6, 2.2], look: [0, 1.25, 0], to: [2.0, 1.55, 1.8] },
        people: [{ who: 'Man', as: 'mark', id: 'Male_Adult_12', at: [0, 0], face: 20, hold: ['envelope', 'right'], bow: 0.4,
          reach: (t, api) => [P(api, 0.06, 1.1 + Math.sin(t * 1.3) * 0.012, 0.32, false), P(api, -0.08, 1.1, 0.32, true)],
          do: [[1.5, { bow: 0, face: 90, reach: null }]] }] },
      { seconds: 1.6, cam: { from: [2.4, 1.7, 1.6], look: [-1.5, 1.1, 0] },
        people: [{ who: 'Man', as: 'mark', id: 'Male_Adult_12', path: [[-9, 0]], speed: 4.5, hold: ['envelope', 'right'], bow: 0 }] }
    ]
  };
}

/** Caught: he holds it out, you take it (where you have got him) */
function handover() {
  const p = window.__city.controllerManager.entities.person.position;
  // (GO + PASS_AT = 2.1 s, when the envelope changes hands; the receiver's arm then stays out with it)
  const GO = 2.1 - PASS_AT, meetAt = (t, api, y) => { const w = ramp(t, 1.5, 2.05) * (1 - ramp(t, 2.25, 2.8)); return w > 0 ? P(api, 0, 1.16, y, false, w) : null; };
  const mark = { who: 'Man', as: 'mark', id: 'Male_Adult_12', face: 'You' };
  return {
    at: { x: p.x, z: p.z }, turn: 153,
    shots: [{ seconds: 4.4, cam: { from: [0.35, 1.55, 2.4], look: [0, 1.15, 0], to: [0.15, 1.5, 2.05] },
      people: [{ ...mark, at: [-0.55, 0], hold: ['envelope', 'right'], act: { name: 'give', at: GO }, reach: (t, api) => meetAt(t, api, -0.02), do: [[2.1, { hold: null }]] },
        { who: 'You', at: [0.55, 0], face: 'mark', act: { name: 'take', at: GO }, reach: (t, api) => { const w = ramp(t, 2.3, 2.9); return [meetAt(t, api, 0.02), w > 0 ? P(api, 0.27, 1.03, -0.16, false, w) : null].filter(Boolean); }, do: [[2.1, { hold: ['envelope', 'right'] }]] }] }]
  };
}

/** Back at the table: the envelope goes under his plate, and he pours you one */
function payday() {
  const yours = wine('yours', 0.4);
  const env = { key: 'env', kind: 'envelope', at: [-0.06, 0.778, 1.2], turn: 10 };
  const glass = { key: 'yours', kind: 'wine', at: [-0.3, 0.836, 1.32] };
  // the envelope: in your hand, onto the cloth, then slid under the plate by Vince
  const carry = (t, api) => {
    const e = api.prop('env');
    const hand = api.hand('You'), table = api.world(-0.06, 0.778, 1.25), under = api.world(-0.04, 0.766, 0.95);
    if (t < 1.1) e.position.copy(hand);
    else if (t < 3) e.position.copy(table);
    else e.position.copy(table).lerp(under, ramp(t, 3, 4));
  };
  return {
    at: AT, turn: R1_TURN,
    shots: [
      { seconds: 5, cam: { from: [1.95, 1.75, 2.5], look: [-0.15, 0.95, 1.0], to: [1.6, 1.65, 2.2] }, props: [...set(), env], update: carry,
        people: [{ who: 'You', at: [0.15, 2.0], face: 'Vince', act: { name: 'give', at: 0, arms: '' }, reach: (t, api) => (t < 1.8 ? [P(api, -0.06, 0.86, 1.3, false, ramp(t, 0.4, 1.1) * (1 - ramp(t, 1.4, 1.8)))] : null) },
          { who: 'Davo', at: [-1.0, 1.55], face: 'Vince', reach: collar },
          snake(), vince({ bow: 0.3, reach: (t, api) => (t > 2.4 ? [P(api, -0.06, 0.82, 1.2 - 0.3 * ramp(t, 3, 4), false, ramp(t, 2.4, 3) * (1 - ramp(t, 4.3, 4.9)))] : null) })],
        lines: [['Vince', 'You brought it all back. Most people count it first.', 1.2]] },
      { seconds: 4.6, cam: { from: [1.3, 1.45, 2.7], look: [-0.15, 1.1, 1.1], to: [1.1, 1.4, 2.4] }, props: [...set('bottle'), glass],
        enter: yours.reset, update: yours.update,
        people: [{ who: 'You', face: 'Vince' }, { who: 'Davo', face: 'You', reach: null }, vince({ bow: 0.25, face: 'You', hold: 'bottle', reach: yours.reach })],
        lines: [['You', 'I counted it. I just brought it back.']] }
    ]
  };
}

export const JOBS = [{
  id: 'R1', act: '2016', name: 'First Job', giver: 'Davo', crew: 'Lygon Street', start: { place: 'R1_MEET' }, reward: 1000,
  opener: true, // (the game opens with it: js/missions.js)
  begin: { card: ['MELBOURNE, 2016', 'Lygon Street'], car: { id: 'comodo', place: 'R1_CAR', heading: STREET } },
  tidy: () => nonnas.remove(),
  steps: [
    { text: "Davo's taking you to Vince.", shots: meet, tick: () => nonnas.show() },
    { text: 'Get in the car (F) and drive Davo to Gertrude St, Fitzroy.', at: { place: 'R1_GERT_CAR' }, r: 14, car: true, passenger: 'Davo', ride2: 'comodo',
      lines: [[2, 'Davo', "I've done jobs for Vince six years. He's never once asked how my mum is. She's crook, too."],
        [14, 'Davo', "He owns half this street. The other half just thinks it doesn't owe him."]] },
    { text: "That's him with the envelope.", shots: mark },
    { text: "He's running with Vince's envelope. Catch him, on foot or in the car.", retry: { at: 'R1_GERT', car: 'comodo' },
      lead: { id: 'R1_RUN', person: 'Male_Adult_12', speed: 3.6, far: 75, end: 9, catch: 3.2, lostText: 'He got away with the envelope.' } },
    { text: 'He hands it over.', shots: handover },
    { text: "You've got the envelope. Drive back to Vince on Lygon St.", at: { place: 'R1_CAR' }, r: 12, car: true, passenger: 'Davo', ride2: 'comodo', tick: () => nonnas.show() },
    { text: 'Give Vince his envelope.', shots: payday, tick: () => nonnas.show() }
  ]
}];
