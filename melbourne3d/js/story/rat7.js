// js/story/rat7.js: "Nan's Place", part 7 of the main story (docs/story/SCRIPT_2026.md). Plain data in the step format of
// js/missions.js: the getaway (you drive), then filmed scenes (js/story/shots.js): Nan's kitchen table, the front door with its
// words (part 5's DOOR_SCENE), Davo, and the loose board.
import { DOOR_SCENE } from './rat5.js';
import { findDoorstep, handToMouth } from './stage.js';
import { cuts, kit, box, by, lamp, onEar } from './rat-kit.js';
import { buildKitchen, buildBoard, BOARD } from './nans-kitchen.js';
import * as THREE from 'three/webgpu';

export const PLACES = {
  R7_PR_CAR: { x: -50, z: -4265.5, label: 'Pentridge: the getaway car', heading: -Math.PI / 2 } /* (round the corner, facing Poplar Road: where js/story/breakout.js leaves it) */,
  R7_NAN: { x: 560, z: -1470, label: "Nan's place, Carlton" }
};
export const ROUTES = {};

const KITCHEN = { x: 560, y: 1400, z: -1470 }; // hung over Nan's street, like the other rooms
const K = kit();
let board = null;
const at = (api, x, y, z, w = 1, left = false) => { const p = api.world(x, y, z); return { x: p.x, y: p.y, z: p.z, w, left }; };

/** The room, the light and whatever's in their hands: every frame of a kitchen shot */
function room(t, api, lid = 0) {
  K.frame(2.2, 0.15);
  K.once('room', () => { const g = buildKitchen(); g.position.copy(api.world(0, 0, 0)); return g; });
  const b = K.once('lid', () => { board = buildBoard(); board.lid.position.copy(api.world(BOARD.x, 0.01, BOARD.z - 0.35)); return board.lid; });
  b.rotation.x = -lid * 1.25;
  K.once('cash', () => { board.cash.position.copy(api.world(BOARD.x, 0, BOARD.z)); return board.cash; });
  serve(api);
}
// the flip in Nan's right fist, kept level so the lasagne stays on it
const fist = new THREE.Vector3();
function serve(api) {
  const q = api.person('Nan'), o = K.thing('flip', 'flip'), c = window.__city.cast;
  o.visible = !!q;
  if (!q) return;
  K.hold('Nan', null, 'right', 'fist');
  c.handPos(api.key('Nan'), false, fist);
  o.position.copy(fist); o.rotation.set(0, q.h, 0);
}
// Nan dishes up the whole scene: tray, plate, tray, plate
const ladling = (t, api) => {
  const k = (Math.sin(t * 2.2) + 1) / 2;
  return at(api, -0.56 + 0.14 * k, 1.02 + Math.sin(Math.PI * k) * 0.14, -0.04 + 0.28 * k);
};
const slap = (t, api) => (t > 0.6 && t < 1.5 ? at(api, 0.0, 0.92 + Math.max(0, 1.0 - t) * 0.5, -0.2) : ladling(t, api));
const grab = (t, api) => (t < 0.9 ? at(api, 0.14, 0.9, -0.14, Math.min(1, t * 2)) : at(api, 0.55, 0.85, -0.55, Math.max(0, 1 - (t - 0.9) * 2)));
const forkUp = (t, api) => { const k = Math.max(0, Math.sin(t * 2.4)); const m = api.cast.mouthAt('player', new THREE.Vector3()); if (!m) return null; const a = at(api, -0.42, 0.86, 0.34); return { x: a.x + (m.x - a.x) * k, y: a.y + (m.y - 0.06 - a.y) * k, z: a.z + (m.z - a.z) * k, w: 1, left: false }; };
const eat = (api) => { if (api.person('You')) K.hold('You', K.thing('fork', 'fork'), 'right', 'pinch'); };

// Little G, guilty: a pull on the vape, or holding his own wrist
const puff = handToMouth('Little G', 2.4);
const fidget = null; // (hands by his sides or talking: a held wrist read as arms behind his back)
// The hug: the right arm over his left shoulder, the hand flat on his upper back, the left arm under his right arm and round
// his ribs (he does the same, so the arms cross without meeting), heads past each other, two pats, and let go
const HUG_AT = 2.9, HUG_END = 5.8;
const hugArms = (me, him, pats) => (t, api) => {
  const w = Math.max(0, Math.min(1, (t - HUG_AT) / 0.6, (HUG_END - t) / 0.45));
  if (!w) return null;
  const A = api.person(me), B = api.person(him);
  const way = (q) => [{ x: Math.sin(q.h), y: 0, z: Math.cos(q.h) }, { x: -Math.cos(q.h), y: 0, z: Math.sin(q.h) }]; // ahead, their right
  const [, ar] = way(A), [bf, br] = way(B);
  const arm = (right, up, back, f, pole, left) => {
    const n = Math.hypot(f.x, f.y, f.z), F = { x: f.x / n, y: f.y / n, z: f.z / n };
    return { x: B.x + br.x * right - bf.x * back - F.x * 0.07, y: B.y + up - F.y * 0.07, z: B.z + br.z * right - bf.z * back - F.z * 0.07, w, left, f: F, p: bf, pole, hand: 'flat' };
  };
  const pat = pats && t > 4.1 && t < 4.9 ? Math.max(0, Math.sin((t - 4.1) * Math.PI * 5)) * 0.045 : 0;
  return [
    arm(-0.02, 1.34, 0.145 + pat, { x: br.x * 0.4, y: -0.9, z: br.z * 0.4 }, { x: ar.x, y: 0.7, z: ar.z }, false),
    arm(0.04, 1.14, 0.15, { x: -br.x, y: 0.1, z: -br.z }, { x: -ar.x, y: -0.5, z: -ar.z }, true)
  ];
};

const SEATED = 0.53; // where the hips go: on the seat, 0.46 high (without it the clip sits them behind the chair's back)
const YOU = { at: [-0.42, 0.7], face: 180, anim: 'sit', hips: SEATED };
const NAN = { at: [-1.18, 0.05], face: 90, reach: ladling };
const BRAY = { at: [0.62, -0.7], face: 0, anim: 'sit', hips: SEATED };
const G = { at: [1.35, 0.9], face: 'You', hold: 'vape', reach: puff, path: [[1.35, -0.1], [1.35, 0.9]], speed: 0.6, loop: [[1.35, -0.1], [1.35, 0.9]] };
const PACE = { path: [[1.35, -0.1]], loop: [[1.35, 0.9], [1.35, -0.1]], speed: 0.6 };

const WIDE = { from: [1.75, 1.75, 2.05], look: [-0.45, 0.95, -0.15], to: [1.45, 1.65, 1.8], fov: 60 };
const ON_NAN = { from: [0.55, 1.55, 0.85], look: [-1.15, 1.5, 0.0], fov: 52 };
const ON_BRAY = { from: [0.95, 1.7, 1.3], look: [-0.3, 1.05, -0.35], fov: 54 };
const ON_YOU = { from: [0.55, 1.45, -0.55], look: [-0.42, 1.12, 0.7], to: [0.42, 1.4, -0.4], fov: 44 };
const ON_G = { from: [-0.3, 1.55, -0.15], look: [1.35, 1.4, 0.45], fov: 46 };

const TABLE = {
  at: KITCHEN,
  end: () => K.end(),
  shots: cuts({ You: YOU, Nan: NAN, Brayden: BRAY, 'Little G': G }, [
    { card: ['CARLTON', "Nan's place"], seconds: 2, cam: WIDE, update: (t, api) => { room(t, api); eat(api); } },
    { seconds: 3.5, cam: ON_NAN, set: { 'Little G': PACE }, update: (t, api) => { room(t, api); eat(api); }, lines: [['Nan', "Sit. You're thin. Didn't they feed you?"]] },
    { seconds: 2.8, cam: ON_BRAY, set: { Brayden: { reach: grab }, Nan: { reach: slap, face: 'Brayden' } }, update: (t, api) => { room(t, api); eat(api); }, lines: [['Nan', 'Shoes.', 0.9]] },
    { seconds: 3.6, cam: ON_YOU, set: { Brayden: { reach: null }, Nan: { reach: ladling, face: 90 }, You: { reach: forkUp } }, update: (t, api) => { room(t, api); eat(api); }, lines: [['You', 'Davo sold me out, G. Had to be.', 0.8]] },
    // Little G stops dead; the fork stops half way
    { seconds: 4.2, cam: ON_G, set: { 'Little G': { at: [1.35, 0.4], path: [], loop: null, bow: 0.2, hold: null, reach: fidget }, You: { reach: null, face: 'Little G' } }, update: (t, api) => { room(t, api); eat(api); }, lines: [['Little G', "...It wasn't Davo, bro.", 1.2]] }
  ])
};

// the front door again, now with the sound
function doorFlash() {
  const s = DOOR_SCENE();
  const sepia = '<div style="position:absolute;inset:0;backdrop-filter:sepia(.55) contrast(1.05);-webkit-backdrop-filter:sepia(.55) contrast(1.05)"></div>';
  const open = (t, api, k = 1) => { K.frame(2.4, 0.5); api.prop('door')?.userData.open(k); };
  const gx = (t, api) => api.cast.setExpression(api.key('Little G'), 'worried');
  const MARSH = { id: 'ara:sgt', at: [0.55, 1.35], face: 'Little G', hold: 'notebook', reach: (t, api) => { const m = api.person('Marsh'); return { x: m.x + Math.sin(m.h) * 0.34, y: m.y + 1.12, z: m.z + Math.cos(m.h) * 0.34, w: 1, left: false }; } };
  const LG = { at: [-0.1, 0.3], face: 'Marsh', hold: 'vape', reach: handToMouth('Little G', 2.6) };
  const both = { from: [1.7, 1.65, 3.3], look: [0.2, 1.3, 0.6], to: [1.45, 1.62, 2.9], fov: 42 };
  const side = { from: [1.85, 1.6, 0.6], look: [0.05, 1.38, 0.3], fov: 40 };
  const onMarsh = { from: [-0.9, 1.65, -0.0], look: [0.6, 1.45, 1.35], fov: 46 };
  const onG = { from: [-1.35, 1.62, 1.75], look: [-0.02, 1.42, 0.35], fov: 40 };
  const line = (cam, who, text, extra = {}) => ({ seconds: 2, cam, html: sepia, props: s.props, update: (t, api) => { open(t, api); gx(t, api); }, lines: [[who, text]], ...extra });
  const phone = (n) => `${sepia}<div style="position:absolute;left:50%;top:14%;transform:translateX(-50%);font:800 15px Inter,sans-serif;color:#fff;background:rgba(10,12,16,.8);padding:8px 16px;border-radius:999px">CALLING CALLUM\u2026 ${n}</div>`;
  const ear = onEar('Little G', 'left');
  const watch = (t, api) => (t > 0.8 ? by(api, 'Marsh', -0.04, 1.28, 0.3, Math.min(1, (t - 0.8) * 2), true) : null); // (his left wrist up)
  return {
    at: s.at, turn: s.turn,
    end: () => K.end(),
    shots: cuts({ 'Little G': LG, Marsh: MARSH }, [
      { card: ['TEN YEARS EARLIER', 'The front door'], seconds: 2, cam: both, props: s.props, update: (t, api) => open(t, api, 0) },
      // Marsh's knock, before anybody opens up
      { seconds: 2.9, cam: side, html: sepia, props: s.props, set: { 'Little G': null, Marsh: { at: [0.05, 0.56], face: [0.05, -2], anim: 'm_knock', hold: null, reach: null } }, update: (t, api) => open(t, api, 0) },
      { seconds: 4, cam: both, html: sepia, props: s.props, set: { 'Little G': LG, Marsh: { face: 'Little G', anim: null, hold: 'notebook', reach: MARSH.reach, at: [0.3, 0.95], path: [[0.55, 1.35]], speed: 0.6 } }, update: (t, api) => open(t, api, Math.min(1, t / 0.8)), lines: [['Marsh', 'Your housemate waved at me the whole way home. Mind if I run your name?', 0.6]] },
      line(onG, 'Little G', 'Yeah, I do fucking mind.'),
      line(onMarsh, 'Marsh', "Hosier Lane. Possession. One bong, shaped like a dolphin. That's still open, you know.", { set: { Marsh: { path: [[0.5, 1.15]], speed: 0.3 } } }),
      line(onG, 'Little G', 'It was a gift!', { set: { 'Little G': { reach: null } } }),
      line(onMarsh, 'Marsh', "Your mate Callum robbed Vince Lombardo. Vince will have a hit out on him by now. He's leaving tonight. Tell me where he is, or you're going down for the bong."),
      // it comes to him while he says it: the boat is the trap
      line(onG, 'Little G', "I'm not telling you sh... Hang on. Nonna's Share. That's Vince's fucking boat.", { set: { 'Little G': { face: 'cam', bow: 0.1 } } }),
      line(onMarsh, 'Marsh', 'What boat?', { seconds: 1.6, set: { 'Little G': { bow: 0, face: 'Marsh' }, Marsh: { bow: 0.12 } } }),
      // he rings to stop you getting on it, again and again, while Marsh waits and looks at his watch
      { seconds: 3.4, cam: both, html: phone(1), props: s.props, update: (t, api) => { open(t, api); gx(t, api); }, set: { Marsh: { at: [1.25, 1.45], bow: 0, hold: null, reach: watch }, 'Little G': { hold: 'phone', reach: ear, path: [[-0.75, 0.75], [-0.1, 0.45]], speed: 0.8, face: 60 } } },
      { seconds: 1.6, cam: onG, html: phone(4), props: s.props, set: { 'Little G': { at: [-0.2, 0.5], path: [], face: 30 } }, update: (t, api) => { open(t, api); gx(t, api); } },
      { seconds: 1.6, cam: both, html: phone(7), props: s.props, set: { 'Little G': { at: [-0.6, 0.8], face: -40 } }, update: (t, api) => { open(t, api); gx(t, api); } },
      { seconds: 2.4, cam: onG, html: phone(11), props: s.props, set: { 'Little G': { at: [-0.1, 0.35], face: 'cam', bow: 0.15, do: [[1.5, { reach: null, bow: 0.4 }]] } }, update: (t, api) => { open(t, api); gx(t, api); } },
      // no way left to warn you but the copper in front of him
      line(onG, 'Little G', "...Berth nine. It's berth nine. Oh, fuck. Oh, fuck me.", { set: { 'Little G': { face: 'Marsh', bow: 0.2, hold: null, reach: null, do: null } } }),
      { seconds: 2.6, cam: both, html: sepia, props: s.props, set: { Marsh: { path: [[4.8, 2.3]], speed: 2.2, face: undefined, reach: null }, 'Little G': { bow: 0.5 } }, update: (t, api) => { open(t, api); gx(t, api); } }
    ])
  };
}

// ---- back at the table ------------------------------------------------------------------------------------------------
const DOOR = [2.6, -1.05];
const DAVO = { at: DOOR, face: 'You', bow: 0.12 };
const capUp = (api) => { if (api.person('Davo')) K.hold('Davo', K.thing('cap', 'cap'), 'right', 'fist'); };
const ON_DAVO = { from: [-0.1, 1.6, 0.35], look: [1.95, 1.3, -0.95], fov: 46 };
const HUG = { from: [-0.6, 1.6, -0.7], look: [1.0, 1.25, 0.95], fov: 50 };
const FLOOR = { from: [0.2, 1.7, 0.1], look: [BOARD.x, 0.25, BOARD.z], to: [0.55, 1.45, 0.4], fov: 52 };
let lifted = 0;
const bend = (t, api) => at(api, BOARD.x - 0.05, 0.12 + lifted * 0.62, BOARD.z - 0.34 + 0.6);
const rooms = (lift) => (t, api) => { lifted = lift(t); room(t, api, lifted); eat(api); capUp(api); };
const shut = rooms(() => 0), open = rooms(() => 1);
const CUP = [-0.62, 0.3];
const overCup = (t, api) => at(api, CUP[0] - 0.13, 1.08, CUP[1] - 0.04, Math.min(1, t * 2));
const teaTime = (t, api) => {
  shut(t, api);
  api.cast.setHand(api.key('Nan'), 'right', null);
  const k = K.get('flip'); if (k) k.visible = false;
  const pot = K.thing('pot', 'teapot'), s = K.once('tea', () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 5), lamp(0x8a4a1c)); return m; });
  K.hold('Nan', pot, 'right', 'fist', { lean: 1.1 });
  const from = pot.position, to = api.world(CUP[0], 0.84, CUP[1]);
  s.visible = t > 0.7 && from.distanceTo(to) < 0.6;
  s.position.copy(from).add(to).multiplyScalar(0.5); s.scale.y = from.distanceTo(to);
  s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
};

const BACK = {
  at: KITCHEN,
  end: () => K.end(),
  shots: cuts({ You: YOU, Nan: NAN, Brayden: BRAY, 'Little G': { at: [1.35, 0.6], face: 'You', reach: fidget } }, [
    { seconds: 2.5, cam: ON_YOU, set: { Nan: { reach: overCup, act: { name: 'pour', arms: '' } } }, update: teaTime, lines: [['You', 'Ten years. Over a bong.']] },
    { seconds: 3, cam: ON_G, set: { 'Little G': { bow: 0.15, path: [[1.35, 0.3]], speed: 0.4, hold: 'vape', reach: puff } }, update: (t, api) => { shut(t, api); const s = K.get('tea'); if (s) s.visible = false; const p = K.get('pot'); if (p) p.visible = false; }, lines: [['Little G', 'I know. I counted. I counted every fucking day of it.']] },
    { seconds: 3, cam: ON_G, set: { 'Little G': { bow: 0.05, hold: null, reach: fidget } }, update: shut, lines: [['Little G', "It wasn't the bong, bro. It was Vince's boat. I couldn't get you on the phone.", 0.4]] },
    // (he stands beside her, north of the table: he used to be set down in the middle of it) Nan has the vape off him without looking up; he has another one out
    { seconds: 3.6, cam: { from: [0.4, 1.65, 0.35], look: [-1.1, 1.3, -0.35], fov: 50 }, update: shut, set: {
      'Little G': { at: [-1.2, -0.72], face: 'Nan', bow: 0, path: [], loop: null, hold: 'vape', reach: puff, do: [[1.3, { hold: null, reach: null }], [2.5, { hold: 'vape', reach: puff }]] },
      Nan: { bow: 0.45, reach: (t, api) => [ladling(t, api), t > 0.5 && t < 2.2 ? at(api, -1.15, 1.3, -0.36, Math.min(1, (t - 0.5) * 2), true) : null].filter(Boolean), do: [[1.3, { hold: ['vape', 'left'] }]] } } },
    { seconds: 2.6, cam: ON_DAVO, set: { Davo: { ...DAVO, path: [[1.9, -0.95]], speed: 0.8 }, Brayden: {}, 'Little G': { bow: 0, face: 'Davo', at: [1.45, 0.75] }, Nan: { face: 'Davo', reach: ladling, bow: 0 } }, update: shut },
    { seconds: 6, cam: ON_DAVO, update: shut, lines: [['Davo', "It was Vince's boat. I didn't know, I swear on my mum. On the recliner. He had three blokes in the cabin and a bag of cement."]] },
    { seconds: 2.5, cam: ON_YOU, set: { You: { face: 150 }, Nan: { face: 90 } }, update: shut, lines: [['You', "So if I'd got on..."]] },
    { seconds: 3, cam: ON_DAVO, set: { Davo: { path: [[1.7, -0.75]], speed: 0.4 } }, update: shut, lines: [['Davo', "You'd still be out there, mate. Bottom of the bay."]] },
    { seconds: 3.4, cam: ON_YOU, set: { You: { face: 145 } }, update: shut, lines: [['You', 'You dobbed me in and you saved my life.', 0.6]] },
    { seconds: 2.6, cam: ON_G, set: { 'Little G': { at: [1.35, 0.6], face: 'You', bow: 0.2 } }, update: shut, lines: [['Little G', '...So are we good, or...?']] },
    // up out of the chair, and the hug (HUG_AT)
    { seconds: 6.6, cam: HUG, set: { You: { at: [-0.42, 0.42], anim: 'm_sitting_exit', hips: undefined, face: 180, reach: hugArms('You', 'Little G', true), tilt: null, do: [[1.3, { anim: null, face: 'Little G', path: [[-0.05, 0.52], [0, 1.1], [0.75, 1.08]], speed: 1.3 }], [2.7, { path: [[1.09, 0.91]], speed: 0.6 }], [3.2, { tilt: { roll: 0.3, yaw: -0.45 } }], [5.5, { tilt: null, path: [[0.82, 0.9]], speed: 0.4, back: true }]] }, 'Little G': { bow: 0, hold: null, path: [], loop: null, at: [1.45, 0.74], face: 'You', reach: hugArms('Little G', 'You', false), do: [[3.2, { tilt: { roll: 0.3, yaw: -0.45 } }], [5.5, { tilt: null }]] } }, update: (t, api) => { shut(t, api); K.get('fork') && (K.get('fork').visible = false); }, lines: [['You', 'Come here, you idiot.']] },
    { seconds: 4.5, cam: FLOOR, set: { You: { at: [0.95, 1.1], path: [], anim: null, back: false, reach: null, tilt: null, do: null, face: [BOARD.x, BOARD.z] }, 'Little G': { at: [1.9, 0.85], face: 0, bow: 0.45, reach: bend, tilt: null }, Brayden: { at: [0.62, -0.78] }, Davo: { at: [2.2, -0.3], face: [BOARD.x, BOARD.z] } }, update: rooms((t) => Math.min(1, Math.max(0, (t - 0.8) / 1.8))) },
    { seconds: 5, cam: FLOOR, update: open, lines: [['Little G', "It's all there. Every dollar. Brayden's been sleeping on top of it for ten years, he's got no idea."]] },
    { seconds: 2.6, cam: ON_BRAY, set: { Brayden: { face: 25 }, 'Little G': { at: [2.1, 0.7], face: 'You', bow: 0, reach: fidget } }, update: open, lines: [['Brayden', "...I've got no what?"]] },
    { seconds: 3, cam: { from: [0.1, 1.6, 0.0], look: [1.2, 1.35, 1.1], fov: 44 }, set: { You: { at: [1.05, 1.0], face: 'Davo' }, 'Little G': { bow: 0, face: 'You', hold: 'vape', reach: puff } }, update: open, lines: [['You', 'Davo. Get me a meeting with Vince.']] }
  ])
};

// outside: where the car pulls up
const door = () => findDoorstep(PLACES.R7_NAN.x, PLACES.R7_NAN.z);
const DOORSTEP = { get x() { const d = door(); return d.x + Math.sin((d.turn * Math.PI) / 180) * 2; }, get z() { const d = door(); return d.z + Math.cos((d.turn * Math.PI) / 180) * 2; } };

export const JOBS = [{
  id: 'R7', act: '2026', name: "Nan's Place", giver: 'Little G', crew: 'Callum', start: { place: 'R7_PR_CAR' }, reward: 1500, chain: true, weather: 'midday',
  call: ['Little G', "Nan's. Carlton."],
  begin: { card: ["NAN'S PLACE", 'On the run'], quick: true, car: { id: 'comodo', place: 'R7_PR_CAR', heading: -Math.PI / 2 } },
  steps: [
    { text: 'Take the wheel (F to get in).', at: { place: 'R7_PR_CAR' }, r: 8, car: true },
    { text: 'Lose Marsh and the police.', evade: { lose: 200, hold: 7, speed: 27, file: 'police', color: 0x70767e, from: { x: -25.5, z: -4284, heading: 0 } }, retry: { at: 'R7_PR_CAR', car: 'comodo', heading: -Math.PI / 2 }, passenger: 'Little G',
      lines: [[2, 'Marsh', "Reid's out. All cars. And somebody tell me why his getaway driver just indicated."]] },
    { text: "Drive to Nan's place in Carlton.", at: { place: 'R7_NAN' }, r: 30, car: true, passenger: 'Little G',
      lines: [[3, 'You', 'Davo got me that boat. Davo told me to turn my phone off.'], [10, 'Little G', "...Yeah. Look, bro, let's just get to Nan's."]] },
    { text: "Get out and go to Nan's door.", at: DOORSTEP, r: 6, foot: true },
    { text: "Nan's kitchen.", shots: TABLE, retry: { at: 'R7_NAN' } },
    { text: 'Ten years earlier.', shots: doorFlash },
    { text: "Nan's kitchen.", shots: BACK }
  ]
}];
