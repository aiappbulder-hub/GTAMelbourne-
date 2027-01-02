// js/story/rat3.js: "The Tip", part 3 of the main story (docs/story/SCRIPT_2026.md). It is the old side job S1 (Little G, the
// West Gate, Brayden and the air fryer) built from S1's own data, so its lines and recordings are the same ones: always the air
// fryer, nothing to choose, played out in Brayden's share-house lounge with the fryer on the go, and the script's new last lines.
import { findDoorstep, handToMouth } from './stage.js';
import { kit } from './rat-kit.js';
import { buildLounge, LOUNGE } from './braydens-lounge.js';

export const PLACES = {};
export const ROUTES = {};

const CORNER = { x: 965, z: -853 }; // Gertrude St x Nicholson St
const door = () => findDoorstep(CORNER.x, CORNER.z);
const DOOR_AT = { get x() { return door().x + Math.sin(door().turn * Math.PI / 180) * 2.6; }, get z() { return door().z + Math.cos(door().turn * Math.PI / 180) * 2.6; }, label: "Brayden's door" };

// Brayden's lounge, hung high over his front door like the other rooms (js/story/braydens-lounge.js). He grazes on the couch out
// of the fryer on the coffee table; G stands over him with the vape, comes to the table, and ends up with the fryer in his arms.
const K = kit();
const HIGH = 1400;
const SEATED = LOUNGE.seat + 0.08; // where the hips go, on the couch cushion
const room = (t, api) => {
  K.frame(2.2, 0.15);
  K.once('room', () => { const g = buildLounge(); g.position.copy(api.world(0, 0, 0)); return g; });
};

function lounge(talk, fryer, last) {
  return () => {
    const d = door(), [fx, fy, fz] = LOUNGE.fryer;
    const set = [{ key: 'fryer', kind: 'airfryer', at: LOUNGE.fryer }];
    const graze = handToMouth('Brayden', 2.6, [fx, fy + 0.4, fz]);
    const puff = handToMouth('Little G', 4.2);
    const brayden = { who: 'Brayden', at: [-0.08, -1.76], face: 0, anim: 'sit', hips: SEATED, hold: 'nugget', reach: graze };
    const me = { who: 'You', at: [1.35, -0.45], face: -75 };
    const G = { who: 'Little G', at: [-1.15, -0.85], face: 70, hold: 'vape', reach: puff };
    const carried = (t, api) => { // the fryer, held out in front of him
      room(t, api);
      const g = api.person('Little G'), o = api.prop('fryer');
      if (g && o) { o.position.set(g.x + Math.sin(g.h) * 0.3, g.y + 0.82, g.z + Math.cos(g.h) * 0.3); o.rotation.y = g.h; }
    };
    const hug = (t, api) => [false, true].map((left) => { const g = api.person('Little G'), s = left ? 1 : -1; return { x: g.x + Math.sin(g.h) * 0.3 + Math.cos(g.h) * 0.16 * s, y: g.y + 0.98, z: g.z + Math.cos(g.h) * 0.3 - Math.sin(g.h) * 0.16 * s, w: 1, left }; });
    return {
      at: { x: d.x, y: HIGH, z: d.z }, turn: 0,
      end: () => K.end(),
      shots: [
        { seconds: 4, cam: { from: [1.0, 1.55, 1.65], look: [0.0, 0.93, -1.2], to: [0.82, 1.52, 1.45], fov: 48 }, props: set,
          update: room, people: [brayden, G, me], lines: talk },
        { seconds: 5, cam: { from: [0.75, 1.52, 1.5], look: [-0.05, 0.95, -1.15], to: [0.58, 1.5, 1.3], fov: 48 }, props: set,
          update: room, people: [brayden, { ...G, do: [[3.2, { path: [[-0.88, -0.45]], speed: 0.8, face: 45, hold: null, reach: null }]] }, me], lines: fryer },
        { seconds: 6, cam: { from: [0.35, 1.55, 2.1], look: [0.05, 1.02, -0.8], to: [0.25, 1.52, 1.8], fov: 46 }, props: set,
          update: carried, people: [brayden, { who: 'Little G', at: [-0.75, -0.3], face: 30, reach: hug }, me], lines: last }
      ]
    };
  };
}

export const JOBS = [{
  id: 'R3',
  build(all) {
    const s1 = all.find((m) => m.id === 'S1'), [get, drive, knock, talk, ask] = s1.steps;
    const opt = ask.choice.options.find((o) => o.set.little_g === 'fryer');
    const last = [['Little G', s1.outro[1]],
      ['Brayden', "Hey, you blokes want to know something? Casino on the river. The cage door doesn't lock. I did a week there on dishes."],
      ['Little G', 'You did a week. On dishes. YOU.'],
      ['Brayden', 'Yeah, they let me go.']];
    return {
      id: 'R3', act: '2016', name: 'The Tip', giver: s1.giver, crew: s1.crew, start: s1.start, reward: s1.reward, chain: true,
      call: s1.call, scene: s1.scene, film: s1.film, cut: s1.cut,
      steps: [get, drive, { ...knock, at: DOOR_AT, actors: knock.actors },
        { text: 'Brayden.', shots: lounge(talk.talk.lines, [['Brayden', ask.choice.text], ['You', opt.label], ['Brayden', opt.reply]], last) }]
    };
  }
}];
