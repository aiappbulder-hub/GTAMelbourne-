// js/finale.js: Act III, the end of the main story (jobs C1..C3, after B5), its places, the choice panel's notes, the clue
// thread shown under the Jobs list, and the end card. The jobs are plain data in the step format of js/missions.js. Extras used
// here (handled in missions.js): `retry: { at, car }` (a job failed later on picks up again from this step), `jump: { at, card }`
// (a black card, then the player is set down somewhere else), `heard` (a step with no marker waits for its lines to finish),
// `weather` on a job (the sky for as long as it lasts) and `ending` (the end card when it is passed).

export const FINALE_PLACES = {
  C_TRAM: { x: -228, z: -233, label: 'Bourke St Mall tram stop' },
  C_DOCK: { x: -1796, z: 19, label: 'Harbour Esplanade at Collins St, by the water' },
  C_DOCK_CAR: { x: -1786, z: 45, label: 'Harbour Esplanade' },
  C_LG: { x: 240, z: 237, label: 'Flinders St, by Federation Square' }, // (along the footpath from the corner: a signal's pole stands there)
  C_DROP: { x: -938, z: -221, label: 'King St at Bourke St' },
  C_SHRINE_WALK: { x: -8, z: 1660, label: 'The Shrine forecourt' },
  C_SHRINE_STEPS: { x: -9.8, z: 1692, label: 'The Shrine steps' },
  C_SHRINE_DAVO: { x: -8, z: 1692, label: 'The Shrine steps' },
  C_SHRINE_CAR: { x: 17, z: 1672, label: 'Beside the forecourt' }
};

export const FINALE_CHOICE_INFO = {
  diary: {
    who: 'Marsh', ask: 'Marsh wants the diary. What does she get?',
    notes: { given: 'Free. Marsh has the only one.', kept: 'Free. It stays in your coat.', copy: 'Free. She gets a photocopy. You keep the real one.' }
  },
  davo_end: {
    who: 'Davo', ask: 'Davo is waiting. What happens to him?',
    notes: { forgive: 'He comes home with you.', boat: 'He leaves the way you did.', marsh: 'He answers for it.' }
  }
};

// whether Tess has met the player (her first side job), for the one line in which she says who she is
const metTess = () => {
  try {
    const s = JSON.parse(localStorage.getItem('gta-melbourne3d-save-v2') || 'null');
    return !!(s?.done?.includes('G1') || s?.flags?.tess_opener);
  } catch { return false; }
};
const LOST = [
  ['Tess', "Found this in tram lost property. Sealed since 2004. It's got your name on it."],
  ['You', 'Twenty-two years on the 96?'],
  ['Tess', "Lost property doesn't chuck anything. There's an umbrella in there older than me."],
  ['You', 'A page out of the book. And a photo. Grey Comodo, plate and all.'],
  ['Tess', "That's a lot of face you're making for one photo."]
];

const LG = { place: 'C_LG', kerb: true };
const DOCK = { place: 'C_DOCK', kerb: true };
const DROP = { place: 'C_DROP', kerb: true };
const BAR = { place: 'QR_BAR' };
const lg = (anim = 'idle') => [{ key: 'c_lg', who: 'Little G', near: 'player', anim }];
const marsh = (anim = 'idle') => [{ key: 'c_marsh', who: 'Marsh', near: 'player', anim }];
const davoOnSteps = (anim = 'idle') => [{ key: 'c_davo', who: 'Davo', at: { place: 'C_SHRINE_DAVO' }, face: 'player', anim }];
// the last stand and the ending, one of each for what was chosen
const END = (v, step) => ({ when: { davo_end: v }, ...step });
const stand = (v, text, lines) => END(v, { text, targets: 4, weapons: ['pistol', 'pistol', 'uzi', 'pistol'], give: 'pistol',
  tail: { place: 'C_SHRINE_CAR', heading: -Math.PI / 2 }, lines, actors: davoOnSteps('look') });
const home = (v, card) => END(v, { text: 'Go into the Quiet Room: the door on Elizabeth St.', at: { place: 'QR_DOOR' }, r: 3, foot: true, enter: true,
  jump: { at: 'QR_DOOR', card } });

export const FINALE_JOBS = [
  {
    id: 'C1', act: 'Act III', name: 'Lost Property', giver: 'Tess', crew: 'Route 96', start: { place: 'C_TRAM', kerb: true }, reward: 9000,
    call: ['Tess', "It's Tess, off the 96. There's something here with your name on it. Bourke Street Mall, the tram stop."],
    get cut() {
      return [metTess() ? ['Tess', "Don't get excited, this isn't a date. It's admin.", 'talk_cool']
        : ['Tess', "You're Callum Reid? I'm Tess, I drive the 96. Don't make it weird."], ...LOST];
    },
    outro: ['Little G', "It's my car, bro."],
    steps: [
      { text: 'Little G is ringing. Get a car and drive to him: Flinders St at Russell St.', at: { place: 'FLINDERS_RUSSELL' }, r: 18, car: true,
        lines: [[1, 'Little G', "Bro. You know how Brayden bought a car at a police auction? Grey Comodo."],
          [9, 'You', 'What grey Comodo?'],
          [13, 'Little G', "There's a diary in the glovebox. It's not Brayden's. Brayden can't spell Wednesday."],
          [24, 'You', "Don't touch anything."],
          [28, 'Little G', "I've touched heaps of it, bro. Get here."]] },
      { text: 'Get out. Little G is waiting on the footpath.', at: LG, r: 4, foot: true, actors: lg() },
      { text: 'The diary.', talk: { who: 'Little G', at: LG, lines: [
        ['Little G', 'Look. Dates. Money. Dates. Money. Bloke had beautiful handwriting.'],
        ['You', 'Every payment goes to the same initial.'],
        ['Little G', 'D. Just D. First one is March, 2004.'],
        ['You', "Who's that behind you?"],
        ['Little G', "Two big blokes who reckon that's their diary. It's not their car any more, fellas!"]] } },
      { text: 'Get in a car (F by one). Quick.', car: true, retry: { at: 'FLINDERS_RUSSELL', car: 'comodo' } },
      { text: "They want the diary back. Lose them: 220 m clear and stay clear.", evade: { lose: 220, hold: 8, speed: 28, file: 'police', color: 0x70767e },
        lines: [[1, 'Little G', "They're on us, bro! That's a cop car with no cop in it!"],
          [10, 'Little G', "Left! Or right! I don't know, you're the criminal!"],
          [24, 'Little G', "I've got the diary down my pants. Nobody's going in there."],
          [45, 'Little G', "Still behind us! Who puts this much effort into reading?"]] },
      { text: 'You lost them. Catch your breath.', car: true, heard: true,
        lines: [[1, 'You', 'D. I know a developer called D. I know a Doherty. I know a Dazza.'],
          [5, 'Little G', 'Bro. You know a Davo.'],
          [8, 'You', 'Get out of the car, G.']] }
    ]
  },
  {
    id: 'C2', act: 'Act III', name: 'Kestrel', giver: 'Marsh', crew: 'Taskforce Kestrel', start: { place: 'C_DOCK' }, reward: 12000,
    call: ['Marsh', "Detective Inspector Marsh. You've got something of mine. Bring it to the water, bottom of Collins Street."],
    begin: { card: ['KESTREL', 'Harbour Esplanade'], quick: true, car: { id: 'comodo', place: 'C_DOCK_CAR', heading: Math.PI } },
    cut: [['Marsh', "You came. I had money on you not coming."], ['You', 'How much?'], ['Marsh', 'Lemonade money.']],
    outro: ['You', "He asked to tell me himself. That's either very brave or he's had a drink."],
    steps: [
      { text: 'Marsh has an offer.', talk: { who: 'Marsh', at: DOCK, lines: [
        ['Marsh', "That diary's my handler's notes. He retired to Noosa and left them in a car. Men."],
        ['You', "Then you know who D is."],
        ['Marsh', "I do. You won't get the name out of me."],
        ['Marsh', "He asked me for one thing in twenty-two years. That you weren't hurt. I thought that was sweet."]] } },
      { text: 'Marsh holds out her hand.', choice: { who: 'Marsh', text: "Here's the deal. The diary, and Kestrel forgets your name.",
        options: [
          { label: "Take it. I've read it.", set: { diary: 'given' }, reply: "Sensible. I didn't have you down for sensible." },
          { label: "No. It's staying with me.", set: { diary: 'kept' }, reply: "Twenty-two years and you still won't put a book down. Fine." },
          { label: 'You can have a copy.', set: { diary: 'copy' }, reply: "A photocopy. Is this the Officeworks one? You've even done it double sided." }
        ] } },
      { text: "Vellacott wants everyone in that diary gone. Take out his gunmen.", targets: 4, weapons: ['pistol', 'pistol', 'uzi', 'pistol'], give: 'pistol',
        tail: { place: 'C_DOCK_CAR', heading: 0 }, retry: { at: 'C_DOCK' }, actors: marsh('look'),
        lines: [[0.3, 'Marsh', "Black cars. That's Golden Reef. Get down!"], [7, 'Marsh', "I've got a pension in eighteen months. Shoot better."]] },
      { text: 'More on the way. Get Marsh into a car (F by one).', car: true, actors: marsh(), retry: { at: 'C_DOCK', car: 'comodo' } },
      { text: 'Lose them: 220 m clear and stay clear.', evade: { lose: 220, hold: 8, speed: 28, file: 'police', color: 0x17181c },
        lines: [[1, 'Marsh', "Drive. I'm not on duty, so I didn't see any of this."],
          [14, 'Marsh', "Vellacott's in that diary on page one. He pays on time, I'll give him that."],
          [40, 'Marsh', 'Are you indicating? While being chased?']] },
      { text: 'Get Marsh to safety: King St at Bourke St.', at: { place: 'C_DROP' }, r: 18, car: true,
        lines: [[3, 'Marsh', "Drop me at King Street. I've got a tram card and a lot of paperwork."]] },
      { text: 'Pull over and get out.', at: DROP, r: 6, foot: true, actors: marsh() },
      { text: 'Marsh.', talk: { who: 'Marsh', at: DROP, lines: [
        ['Marsh', "He rang while you were doing that handbrake turn."],
        ['You', 'And?'],
        ['Marsh', 'Dawn. The Shrine. He asked to tell you himself.']] } }
    ]
  },
  {
    id: 'C3', act: 'Act III', name: 'The Ferryman', giver: 'Davo', crew: 'The Crossing', start: { place: 'C_SHRINE_WALK' }, giverAt: { place: 'C_SHRINE_DAVO' }, reward: 20000,
    call: ['Davo', "It's me. The Shrine. I'll be on the steps. Come by yourself, mate. You'll want to."],
    begin: { card: ['FIRST LIGHT', 'Shrine of Remembrance'] }, weather: 'first-light', ending: true,
    steps: [
      { text: 'Walk up the forecourt to the steps.', at: { place: 'C_SHRINE_STEPS' }, r: 3.5, foot: true, actors: davoOnSteps() },
      { text: 'Davo.', talk: { who: 'Davo', at: { place: 'C_SHRINE_DAVO' }, frame: true, lines: [
        ['Davo', "Twenty-two years I've practised this. It was shorter sober.", 'talk_nervous'],
        ['You', 'You were carrying the book.', 'listen'],
        ['Davo', 'A page here, a page there. I owed a bloke. Then I owed a worse bloke. Then I owed Marsh.', 'talk_nervous'],
        ['You', 'The floorboard.', 'listen'],
        ['Davo', "I told them which night, too. I told them so they'd come when you were out. You were early. You're never early.", 'talk_nervous'],
        ['You', 'You met my boat.', 'listen'],
        ['Davo', "Somebody had to. I thought, if you got off it and hit me, at least that'd be done.", 'talk_nervous'],
        ['You', "I had a list of names. All those years. You weren't on it.", 'listen'],
        ['Davo', 'I know. That was the worst part.', 'talk_nervous']] } },
      { text: 'Davo is waiting.', retry: { at: 'C_SHRINE_STEPS' }, actors: davoOnSteps(), choice: { who: 'Davo', text: "Go on, then. Whatever it is, I've earned it.",
        options: [
          { label: 'Get in the car, Davo.', set: { davo_end: 'forgive' }, reply: "...Yeah? All right. Don't say it twice, I'll go to pieces." },
          { label: "There's a boat at noon. Be on it.", set: { davo_end: 'boat' }, reply: "The way you went. Yeah. That's fair. That's more than fair." },
          { label: 'Marsh is at the gate. Tell her the rest.', set: { davo_end: 'marsh' }, reply: "All of it? She'll need a bigger notebook." }
        ] } },
      stand('forgive', "Vellacott's men. Clear a way to the car, with Davo.", [[0.3, 'Davo', 'Get behind me. I owe you one. Heaps, actually.'], [8, 'Davo', "I'm getting in the car. You said. No take-backs."]]),
      stand('boat', "Vellacott's men. Cover Davo to the pier.", [[0.3, 'Davo', "Get behind me. I've got a boat to catch, they can't shoot me."], [8, 'Davo', 'Noon, you said. I can still make noon.']]),
      stand('marsh', "Vellacott's men. Hold them off until Marsh's cars get here.", [[0.3, 'Davo', "Get behind me. I've got to live long enough to confess."], [8, 'Davo', "That's her sirens. First time I've been pleased."]]),
      home('forgive', ['THAT NIGHT', 'The Quiet Room']),
      home('boat', ['NOON CAME AND WENT', 'The Quiet Room']),
      home('marsh', ['SIX WEEKS LATER', 'The Quiet Room']),
      { text: 'Walk up to the bar.', at: BAR, r: 1.7, foot: true, inside: true },
      END('forgive', { text: 'Davo is behind the bar.', inside: true, talk: { who: 'Davo', at: BAR, lines: [
        ['Davo', 'Two lemonades. Eight dollars.'],
        ['You', "I've got four."],
        ['Davo', "You're four dollars short, mate."]] } }),
      END('boat', { text: 'His stool is empty.', inside: true, talk: { who: 'Ruby', at: BAR, lines: [
        ['Ruby', "He got on. Didn't look back. Then he did, the whole way out."],
        ['Ruby', "That's his lemonade on his stool. Nobody touches it."],
        ['You', "It'll go flat."],
        ['Ruby', "Then I'll pour another one."]] } }),
      END('marsh', { text: 'There is a letter for you.', inside: true, talk: { who: 'Ruby', at: BAR, lines: [
        ['Ruby', 'Came from the remand centre. He spelt your name right.'],
        ['You', '"Told Marsh the lot. It took three days and she ran out of pens."'],
        ['You', '"The lemonade in here is shocking. Keep my stool. Davo."']] } })
    ]
  }
];

// The thread under the Jobs list: "Who sold you out?", a sentence for each job passed; the answer after C3
export const CLUES = [
  ['M2', 'The pages went missing between a pub in Collingwood and a lock-up in Carlton.'],
  ['A6', 'They knew which night. They knew which floorboard.'],
  ['B3', 'The man in the grey Comodo paid for the printing.'],
  ['C1', 'One initial: D.']
];
/** The lines to show, given a test of whether a job (by id) has been passed */
export function clueLines(passed) {
  const got = CLUES.filter(([id]) => passed(id)).map(([, t]) => t);
  if (passed('C3')) got.push('It was Davo.');
  return got;
}

const ENDINGS = {
  forgive: 'Davo came home. He still charges you for lemonade.',
  boat: 'Davo left on the noon boat. His stool is still his.',
  marsh: 'Davo told Marsh the rest. He writes on Sundays.'
};
const CSS = `
.gm-end { position: fixed; inset: 0; z-index: 80; display: flex; overflow-y: auto; padding: max(12px, env(safe-area-inset-top)) 16px max(12px, env(safe-area-inset-bottom));
  background: rgba(6, 8, 12, .93); color: #fff; font: 500 16px/1.4 Inter, system-ui, sans-serif; text-align: center; }
.gm-end > div { margin: auto; max-width: 520px; }
.gm-end b { display: block; font: 900 clamp(28px, 7vw, 56px)/1.05 Inter, system-ui, sans-serif; letter-spacing: .08em; color: #ffcf6e; }
.gm-end h2 { margin: 8px 0 14px; font: 700 14px/1.2 Inter, system-ui, sans-serif; letter-spacing: .3em; text-transform: uppercase; }
.gm-end p { margin: 8px 0; }
.gm-end small { display: block; color: #aab3c2; font-size: 13px; }
.gm-end nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 18px; }
.gm-end button { min-height: 46px; padding: 10px 20px; border: 1px solid rgba(255,255,255,.4); border-radius: 999px; background: rgba(255,255,255,.08); color: #fff;
  font: 700 15px/1.2 Inter, system-ui, sans-serif; cursor: pointer; touch-action: manipulation; }
.gm-end button:first-child { background: #ff3d9a; border-color: #ff3d9a; }
@media (max-height: 420px) { .gm-end h2 { margin-bottom: 6px; } .gm-end p { margin: 4px 0; } .gm-end nav { margin-top: 10px; } }
`;
/** The title card after the last job. `replay` goes back to the choice */
export function showEndCard({ end, done, total, replay }) {
  document.querySelector('.gm-end')?.remove();
  if (!document.getElementById('gm-end-css')) {
    const st = document.createElement('style'); st.id = 'gm-end-css'; st.textContent = CSS; document.head.append(st);
  }
  const card = document.createElement('div'), box = document.createElement('div');
  card.className = 'gm-end';
  const add = (tag, text, to = box) => { const e = document.createElement(tag); e.textContent = text; to.append(e); return e; };
  add('b', 'THE FERRYMAN');
  add('h2', 'Thanks for playing');
  add('p', ENDINGS[end] || 'The crossing is over.');
  add('small', `${done} of ${total} jobs done. The city's still yours.`);
  const nav = add('nav', '');
  add('button', 'Keep playing', nav).addEventListener('click', () => card.remove());
  add('button', 'Play the ending again', nav).addEventListener('click', () => { card.remove(); replay(); });
  card.append(box);
  document.body.append(card);
}
