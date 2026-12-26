// js/story/rat3.js: "The Tip", part 3 of the main story (docs/story/SCRIPT_2026.md). It is the old side job S1 (Little G, the
// West Gate, Brayden and the air fryer) built from S1's own data, so its lines and recordings are the same ones: always the air
// fryer, nothing to choose, played out on Brayden's doorstep with the fryer on the go, and the script's new last lines.
import { findDoorstep, handToMouth, FRONT_YARD } from './stage.js';

export const PLACES = {};
export const ROUTES = {};

const CORNER = { x: 965, z: -853 }; // Gertrude St x Nicholson St
const door = () => findDoorstep(CORNER.x, CORNER.z);
const DOOR_AT = { get x() { return door().x + Math.sin(door().turn * Math.PI / 180) * 2.6; }, get z() { return door().z + Math.cos(door().turn * Math.PI / 180) * 2.6; }, label: "Brayden's door" };

// the doorstep, in three angles: Brayden grazing on nuggets out of the fryer on a table by his door; G gets the fryer
function doorstep(talk, fryer, last) {
  return () => {
    const d = door();
    const table = { key: 'table', kind: 'table', at: [0.75, 0, 0.75] };
    const onTable = { key: 'fryer', kind: 'airfryer', at: [0.75, 1.02, 0.75] };
    const set = [{ key: 'door', kind: 'door', at: [0, 0, 0] }, table, onTable, ...FRONT_YARD];
    const graze = handToMouth('Brayden', 2.6, [0.75, 1.42, 0.75]);
    const puff = handToMouth('Little G', 4.2);
    const brayden = { who: 'Brayden', at: [0.12, 0.6], face: 'You', hold: 'nugget', reach: graze };
    const me = { who: 'You', at: [0.55, 2.15], face: 'Brayden' };
    const carried = (t, api) => { // the fryer, held out in front of him
      const g = api.person('Little G'), o = api.prop('fryer');
      if (g && o) { o.position.set(g.x + Math.sin(g.h) * 0.3, g.y + 0.82, g.z + Math.cos(g.h) * 0.3); o.rotation.y = g.h + Math.PI; }
    };
    const hug = (t, api) => [false, true].map((left) => { const g = api.person('Little G'), s = left ? 1 : -1; return { x: g.x + Math.sin(g.h) * 0.3 + Math.cos(g.h) * 0.16 * s, y: g.y + 0.98, z: g.z + Math.cos(g.h) * 0.3 - Math.sin(g.h) * 0.16 * s, w: 1, left }; });
    return {
      at: { x: d.x, z: d.z }, turn: d.turn,
      shots: [
        { seconds: 4, cam: { from: [2.6, 1.65, 3.8], look: [-0.45, 1.1, 0.8], to: [2.3, 1.6, 3.5], close: true }, props: set,
          enter: (api) => api.prop('door').userData.open(0),
          update: (t, api) => api.prop('door').userData.open(Math.min(1, t / 0.8)),
          people: [brayden, { who: 'Little G', at: [-0.95, 1.7], face: 'Brayden', hold: 'vape', reach: puff }, me], lines: talk },
        { seconds: 5, cam: { from: [-0.9, 1.65, 2.9], look: [0.45, 1.15, 0.6], to: [-0.6, 1.6, 2.5], close: true }, props: set,
          enter: (api) => api.prop('door').userData.open(1),
          people: [brayden, { who: 'Little G', at: [-0.95, 1.7], face: 'Brayden', hold: 'vape', reach: puff, do: [[3.2, { path: [[0.2, 1.3], [0.55, 1.2]], face: 45, hold: null, reach: null }]] }, me], lines: fryer },
        { seconds: 6, cam: { from: [0.7, 1.6, 3.9], look: [-0.15, 1.15, 0.9], to: [0.5, 1.55, 3.4], close: true }, props: set,
          enter: (api) => api.prop('door').userData.open(1),
          update: carried,
          people: [brayden, { who: 'Little G', at: [-0.65, 1.3], face: 55, reach: hug }, { ...me, at: [1.45, 1.7] }], lines: last }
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
        { text: 'Brayden.', shots: doorstep(talk.talk.lines, [['Brayden', ask.choice.text], ['You', opt.label], ['Brayden', opt.reply]], last) }]
    };
  }
}];
