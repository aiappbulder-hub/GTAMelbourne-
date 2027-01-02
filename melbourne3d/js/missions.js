import { controlGraceLeft } from './story/combat-handoff.js';
import * as THREE from 'three/webgpu';
import { getLocationLabel, ROADS, ALL_AVENUES, ALL_STREETS } from './city-config.js';
import { circuitPoint } from './race-track.js';
import { blockAt } from './city-config.js';
import { createStaging } from './staging.js';
import { STORY_CAST, NEW_CAST } from './people.js';
import { PLACES } from './story/places.js';
import { createPursuer } from './pursuit.js';
import { createLeader } from './story/leader.js';
import { ROUTES } from './story/routes.js';
import { terrainHeight } from './terrain.js';
import { describeChoice, CHOICE_INFO } from './story/choices.js';
import { HOUSEMATE_JOBS, SIDE_PLACES, SIDE_ROUTES, SIDE_CHOICE_INFO, chatterPicker } from './side-stories.js';
import { barredJob, kidsMode } from './kids-mode.js';
import { GIRLFRIEND_JOBS, TESS_MESSAGES } from './girlfriend.js';
import { ROO_CHOICE_INFO, ROO_PLACES, ROO_ROUTES, ZOO_JOBS } from './zoo-escape.js';
import { createRampage } from './kangaroo-rampage.js';
import { createGps } from './gps.js';
import { createMessages } from './messages.js';
import { createPhone } from './phone.js';
import { BRIDGES, createBridge } from './story/bridges.js';
import { createLittleGCalls, driveBar } from './little-g-calls.js';
import { settings } from './settings.js';
import { FINALE_JOBS, FINALE_PLACES, FINALE_CHOICE_INFO, clueLines, showEndCard } from './finale.js';
import { RAT, RAT_CAST, RAT_JOBS, RAT_PLACES, RAT_ROUTES } from './story/rat.js';
import { playCredits } from './story/credits.js';
import { createShots } from './story/shots.js';
import { kerbPlace, vehiclesNear } from './story/clear-set.js';
import { createAlly } from './story/ally.js';
import { ARBORY_PLACES } from './arbory-afloat.js';
import { RAVE_PLACES } from './citylink-rave.js';
import { CASINO_PLACES } from './casino.js';

// the places Act II's side jobs add: Arbory Afloat's deck (js/arbory-afloat.js), and Captain Dazza's spot on the Southbank
// Promenade, on the river's south bank under Eureka
Object.assign(CHOICE_INFO, SIDE_CHOICE_INFO, ROO_CHOICE_INFO, FINALE_CHOICE_INFO);
Object.assign(PLACES, FINALE_PLACES, SIDE_PLACES, ROO_PLACES, ARBORY_PLACES, RAVE_PLACES, CASINO_PLACES, { ARB_DAZZA: { x: -262, z: 450, label: 'Southbank Promenade, under Eureka', territory: 'SOUTHBANK' } });

// the new main story (js/story/rat.js), with ?rat for now
if (RAT) { Object.assign(PLACES, RAT_PLACES); Object.assign(ROUTES, RAT_ROUTES); Object.assign(STORY_CAST, RAT_CAST); }
if (RAT || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('newcast'))) Object.assign(STORY_CAST, NEW_CAST);

// GTA Melbourne's story: "The Ferryman". Tonight, Callum Reid (the player) comes back to Melbourne by boat, twenty-two years
// after he left the same way with Vince Lombardo's black book (who paid whom: police, a developer, a minister's office).
// Job 1 is tonight (Low Tide). The rest are 2004, as he remembers it: the Lygon Street Crew against the Broadmeadows
// firm, Taskforce Kestrel closing in, the book's pages being sold, and the night he takes it and goes. One thread runs
// through every job. The design is in docs/story/ (SYNOPSIS.md, EMPIRE_DESIGN.md).
//
// Places: { grid: ['Flinders St', 'Spencer St'] } a Hoddle Grid corner, { cross: ['STREET A', 'STREET B'] } where two
// streets meet (OSM names), { road: 'STREET' } the middle of a street, { circuit: u } the point a fraction u of the
// way round the Albert Park Grand Prix circuit from its start line (js/race-track.js), off: metres in towards the lake.
// Steps can also ask for: targets: n (take out n armed hostiles who spawn round the player and shoot back; weapons: [...] their guns; red beams over them),
// ambush: { n, weapons } (n armed men at the marker who open up as you come within 110 m), steal: 'pickup'
// (be driving a car of that kind taken from the traffic, or 'any'), talkTo: n (talk to n people), rob: n (hold up n
// people: aim and T).
// A job's steps: { text, at: place, r: metres, car: true (must be driving), time: seconds,
// wait: seconds standing in the marker, away: metres to get clear of the last marker }
// Act I's steps can also ask for:
//   when: { flag: value }   the step is only played if the story's flags say so (a branch after a choice)
//   choice: { who, text, options: [{ label, cost, set: { flag: value }, reply }] }   cost: dollars it takes
//   talk: { who, at, with: [who], lines: [[who, line], ...] }   a conversation part-way through a job, staged like the
//     opening cut scene (a job's own `with` puts more of the cast beside its giver in the opening one)
//   lead: { id: route, speed, file | person, far, near, end, catch, people (seen in the car: 2; 0 once out) }   someone to follow or chase along a route
//     (js/story/leader.js): further than `far` for a few seconds and they're lost, closer than `near` and they've seen
//     you; done once they've stopped at the end with you within `end` metres (or at any time within `catch`).
//     hold: true keeps them where they are (parked before the chase, or stopped after it)
//   watch: [...] with seenText (what the fail says), evade: { file, color } (what's chasing)

const MISSIONS = [
  {
    id: 'M1', act: 'Tonight', name: 'Low Tide', call: ['Davo', "It's Davo. I'm on Harbour Esplanade, at the bottom of Collins Street. Walk down to me. Don't wave."], giver: 'Davo', crew: 'The Crossing', start: { place: 'DOCK_COLLINS' }, reward: 2000,
    begin: { card: ['TWENTY-TWO YEARS LATER', 'Docklands · tonight'], car: { id: 'comodo', place: 'M1_CAR', heading: Math.PI } },
    // (kept short: the intro has just set the story up)
    cut: [['Davo', 'You got old.'],
      ['You', 'You got sober.'],
      ['You', 'Where\'s the car?'],
      ['Davo', "Up the end, by Bourke Street. Don't walk the esplanade. There's a grey Comodo parked there since Tuesday, two up. Coppers or real estate. Can't tell anymore."],
      ['You', 'Both.'],
      ['Davo', 'Go round by the water, and mind the woman walking the park.']],
    outro: ['You', 'Every empire starts with a lease nobody else wants.'],
    after: { card: ['2004', 'How it started'], line: ['You', 'It started in 2004, with a phone call from Vince Lombardo.'] },
    steps: [
      { text: "Get to Davo's car and get in (F) without being seen. Go round by the water: the esplanade is watched.",
        at: { place: 'M1_CAR' }, r: 7, car: true,
        tail: { place: 'M1_SEDAN', heading: Math.PI },
        watch: [
          { key: 'kestrel_a', model: 'ara:sgt', at: { place: 'M1_WATCH_A' }, heading: -Math.PI / 2, fov: 70, range: 50, sweep: 40, period: 7 },
          { key: 'kestrel_b', model: 'ara:cons', patrol: [{ place: 'M1_PATROL_S' }, { place: 'M1_PATROL_N' }], speed: 1.3, fov: 80, range: 20 }
        ],
        actors: [{ key: 'm_davo', who: 'Davo', at: { place: 'M1_CAR' }, off: [3.6, 0.8], face: 'player', anim: 'text' }] },
      { text: 'They\'re pulling out. Lose the tail: get 200 m clear of the grey Comodo and stay clear.', evade: { lose: 200, hold: 8, speed: 29 }, time: 150,
        lines: [[1, 'Davo', "Don't look now. They're on us."], [9, 'Davo', 'Take the city. Plenty of lights, plenty of trams.'],
          [24, 'Davo', 'Still there. Lose them, mate.'], [60, 'Davo', "They'll run out of petrol before patience. You won't."]],
        say: 'Davo: "Gone. Nice driving, for an old bloke."' },
      { text: 'Take Davo to the Quiet Room: Flinders Lane at Elizabeth St.', at: { place: 'HQ' }, r: 16, car: true,
        lines: [[2, 'Davo', "Your bar. Well, it's a bar. Gus wants out. You'll see."], [20, 'Davo', 'Thirty years his dad ran it. Smells like it, too.']] },
      { text: 'Get out and walk to the door of the Quiet Room.', at: { place: 'HQ', kerb: true }, r: 3, foot: true,
        actors: [{ key: 'm_davo', who: 'Davo', near: 'player', anim: 'idle' }] },
      { text: 'Davo has a question.', choice: { who: 'Davo', text: 'That car. Want me to find out whose it was?',
        options: [
          { label: 'Yes. Quietly.', set: { davo_tails_kestrel: true }, reply: "I know a bloke who used to be a copper. Leave it with me." },
          { label: 'No. Let them watch.', set: { davo_tails_kestrel: false }, reply: "Your call. I'll put the kettle on." }
        ] },
        actors: [{ key: 'm_davo', who: 'Davo', near: 'player', anim: 'talk_cool' }] }
    ]
  },
  // ---------------------------------------------------------------------------------------------------------------
  // 2004, as the Ferryman remembers it. One thread runs through every job: Vince Lombardo's black book (who paid whom:
  // police, a developer, a minister's office), who is selling its pages, and the man who takes it and leaves by boat.
  // ---------------------------------------------------------------------------------------------------------------
  {
    id: 'M2', act: '2004', name: 'Laneway Hustle', call: ['Vince', "It's Vince. Flinders Lane, corner of Elizabeth Street. Come now, and come alone."], giver: 'Vince', crew: 'Lygon Street Crew', start: { cross: ['FLINDERS LANE', 'ELIZABETH STREET'] }, reward: 1000,
    cut: [['Vince', "There you are. Six years this war's been going, and the Broadmeadows firm reckon they own the town now."],
      ['You', 'So what do you need?'],
      ['Vince', "Somebody's been selling pages out of my book. Names, payments, who's on whose payroll. Davo is carrying what's left."],
      ['Vince', "Get him to the lock-up in Carlton before the firm gets to him. He's at the pub in Collingwood. Don't hang about."]],
    steps: [
      { text: 'Get in your car (the CAR button, or switch with the mode buttons).', car: true },
      { text: 'Pick up Davo outside the pub on Wellington St, Collingwood.', at: { cross: ['WELLINGTON STREET', 'GIPPS STREET'] }, r: 14, car: true,
        say: 'Davo: "Carlton, mate. The Broady boys are cutting in on our patch. Step on it."' },
      { text: 'Get Davo to the lock-up in Carlton before the Broadmeadows firm gets there first.', at: { cross: ['RATHDOWNE STREET', 'QUEENSBERRY STREET'] }, r: 16, car: true, time: 150 }
    ]
  },
  {
    id: 'M3', act: '2004', name: 'Word on the Street', call: ['Vince', "Vince. I'm at the lock-up, Rathdowne and Queensberry. We need to talk about my book."], giver: 'Vince', crew: 'Lygon Street Crew', start: { cross: ['RATHDOWNE STREET', 'QUEENSBERRY STREET'] }, reward: 2000,
    cut: [['Vince', 'The pages are still going missing. Somebody is talking to the firm, or to Kestrel. I want a name.'],
      ['You', 'Where do I start?'],
      ['Vince', 'Fitzroy. Ask around. Locals talk if you ask nicely.']],
    steps: [
      { text: 'Get to Gertrude St, Fitzroy.', at: { cross: ['GERTRUDE STREET', 'NICHOLSON STREET'] }, r: 30 },
      { text: 'Ask around: talk to three locals (T next to someone).', talkTo: 3,
        say: 'A local: "The bloke you want drinks at the pub on Smith Street. Didn\'t hear it from me."' },
      { text: 'Check out the pub on Smith St.', at: { cross: ['SMITH STREET', 'GERTRUDE STREET'] }, r: 16, time: 90 }
    ]
  },
  {
    id: 'M4', act: '2004', name: 'The Informant', call: ['Kaz', "You're the one asking about Vince's pages. Smith Street, corner of Gertrude. I'm buying."], giver: 'Kaz', crew: 'Broadmeadows', start: { cross: ['SMITH STREET', 'GERTRUDE STREET'] }, reward: 4000,
    cut: [['Kaz', "You're the one asking questions about Vince's pages. Sit down. It isn't me you want."],
      ['Kaz', 'Vince has a man in Carlton who records everything on tape and sings to Taskforce Kestrel. Who paid whom. Get the tapes before Kestrel does.'],
      ['You', 'Why would I do that for you?'],
      ['Kaz', "Because Vince never paid you what you're worth. I will."],
      ['You', 'I go where the money is.']],
    steps: [
      { text: 'Get the first tape from the phone box on Nicholson St, by the Exhibition Building.', at: { cross: ['NICHOLSON STREET', 'CARLTON STREET'] }, r: 12, time: 150, keepTime: true },
      { text: 'Get the other tape from the informant\'s flat on Clarendon St, East Melbourne.', at: { cross: ['CLARENDON STREET', 'GIPPS STREET'] }, r: 12, keepTime: true },
      { text: 'Burn the tapes at the lock-up in Collingwood. Kestrel is onto you.', at: { cross: ['WELLINGTON STREET', 'GIPPS STREET'] }, r: 14, time: 90 }
    ]
  },
  {
    id: 'M5', act: '2004', name: 'Westside Bikies', call: ['Kaz', "It's Kaz. Collins Street at Spencer, by the station. I know who has the pages."], giver: 'Kaz', crew: 'Broadmeadows', start: { grid: ['Collins St', 'Spencer St'] }, reward: 3000,
    cut: [['Kaz', "The tapes say who sold Vince's pages. The Westside Nomads bought them."],
      ['You', 'And?'],
      ['Kaz', "They've hidden the pages and their takings on a boat in Docklands. Get there before they move it."]],
    steps: [
      { text: 'Get to the Nomads\' boat off Harbour Esplanade, Docklands.', at: { cross: ['HARBOUR ESPLANADE', 'BOURKE STREET'] }, r: 16, time: 110 },
      { text: 'The Nomads see you coming: a pack of bikies on choppers. Take them out.', targets: 4, bikies: true, weapons: ['pistol', 'uzi', 'pistol', 'uzi'] },
      { text: 'Grab the bag, the pages and the cash. Stay in the marker on foot while you take it.', at: { cross: ['HARBOUR ESPLANADE', 'BOURKE STREET'] }, r: 8, wait: 4, foot: true },
      { text: 'Get the bag to Kaz\'s mechanic on Clarendon St, Southbank.', at: { cross: ['WHITEMAN STREET', 'CLARENDON STREET'] }, r: 16, car: true, time: 120 }
    ]
  },
  {
    id: 'M6', act: '2004', name: 'Tobacco Wars', call: ['Kaz', "They burnt my shop. Clarendon Street at Whiteman, in Southbank. Now."], giver: 'Kaz', crew: 'Broadmeadows', start: { place: 'CLAR_WHITE' }, reward: 5000,
    cut: [['Kaz', 'The Nomads know it was us. They burnt our shop last night.', 'talk_angry'],
      ['You', "That's not my fight."],
      ['Kaz', "It is now. Their stock is in a warehouse on the South Wharf, and so is the rest of Vince's book."],
      ['Kaz', 'Set the charge, grab the pages, then get well clear. Make it loud.']],
    steps: [
      { text: 'Get to the Nomads\' warehouse on the South Wharf, by the Polly Woodside.', at: { place: 'POLLY_WOODSIDE' }, r: 16, time: 90 },
      { text: 'The Nomads\' guards open up. Take them out.', targets: 3, weapons: ['uzi', 'shotgun', 'pistol'] },
      { text: 'Set the charge and grab the pages: stay in the marker on foot.', at: { place: 'POLLY_WOODSIDE' }, r: 7, wait: 5, foot: true },
      { text: 'It\'s going to blow! Get 250 m clear.', away: 250, time: 25 }
    ]
  },
  {
    // a sit-down over coffee in St Kilda (js/stkilda.js plays the scene at the café's front table)
    id: 'M7', act: '2004', name: 'Short Black', call: ['Kaz', "Coffee. Acland Street, St Kilda, the Short Black. There's a man you should meet."], giver: 'Kaz', crew: 'Broadmeadows', scene: 'cafe', start: { cafe: true }, reward: 5500,
    // straight on from Tobacco Wars: a short black card, then the player is at the café table (no trek to a marker)
    chain: true, begin: { card: ['ST KILDA', 'Acland Street · the Short Black'], quick: true },
    cut: [['Kaz', "Sit down. You're making the locals nervous."],
      ['Mick', 'Best flat white south of the river, and you lot want to talk shop.'],
      ['Kaz', 'This is Mick. Mick moves things. Watches, phones, whatever falls off a truck. Today he is moving paper.'],
      ['Mick', "There's an envelope in a locker at the end of St Kilda Pier. The last pages of Vince's book, and a photograph."],
      ['You', 'Of what?'],
      ['Mick', 'A developer shaking hands with a Kestrel detective. Whoever holds that photograph owns this town.'],
      ['Kaz', "Bring it back here. And don't stop to look at the penguins."]],
    outro: ['Mick', "Good man. The coffee's on me."],
    steps: [
      { text: 'Get out to the end of St Kilda Pier, by the kiosk.', at: { pier: true }, r: 8 },
      { text: 'Find the locker and grab the envelope. Stay in the marker on foot.', at: { pier: true }, r: 5, wait: 3, foot: true },
      { text: 'Get the envelope back to the café on Acland Street before the Nomads catch on.', at: { cafe: true }, r: 7, time: 150 }
    ]
  },
  {
    id: 'M8', act: '2004', name: 'Harbour Run', call: ['Kaz', "It's all coming down. Flinders Street at Queen. Hurry."], giver: 'Kaz', crew: 'Broadmeadows', start: { grid: ['Flinders St', 'Queen St'] }, reward: 10000,
    chain: true, begin: { card: ['FLINDERS STREET', 'Kestrel raided the Brighton house'], quick: true }, // (straight on from the café, five kilometres away)
    cut: [['Kaz', 'Kestrel raided the Brighton house. They know the book is gone, and so do both crews.', 'talk_nervous'],
      ['Kaz', "There's a boat waiting off Harbour Esplanade. Be on it in two and a half minutes, or don't bother.", 'talk_angry']],
    steps: [
      { text: 'Get to the boat off Harbour Esplanade, Docklands!', at: { cross: ['HARBOUR ESPLANADE', 'COLLINS STREET'] }, r: 14, time: 150, ambush: { n: 3, weapons: ['uzi', 'pistol', 'm4'] } }
    ],
    // back in the present, and the choice Davo asked about at the Quiet Room door has its answer
    after: { card: ['2026', 'Twenty-two years later'],
      lineIf: { flag: 'davo_tails_kestrel',
        yes: ['You', "Davo's friend rang while I was remembering. The grey Comodo was Kestrel's. It always is."],
        no: ['You', 'I let Kestrel watch. After twenty-two years, they could wait one more night.'] } }
  },
  // ---------------------------------------------------------------------------------------------------------------
  // Act I, "Low Tide" (2026), after the memory: the Quiet Room, Sunday lunch, the market, the doors and the raid
  // (docs/story/EMPIRE_DESIGN.md section 5, restaged without interiors, boats or trucks: see MILESTONES.md).
  // call: the phone call that sends you to the job ([who, line]), rung through a few seconds after the last job (or
// after the game loads), with where to go.
// ride: someone in the car with you, talking, while you drive to the job's marker ([seconds at the wheel, who, line]).
  // ---------------------------------------------------------------------------------------------------------------
  {
    id: 'A2', act: 'Act I', name: 'The Quiet Room', call: ['Davo', "Gus is at the bar now. Flinders Lane at Elizabeth Street. If you want the place, today's the day."], giver: 'Gus', crew: 'The Crossing', start: { place: 'HQ' }, reward: 3000,
    chain: true, begin: { card: ['THE QUIET ROOM', 'Flinders Lane · Elizabeth Street'], quick: true }, // (straight on from the 2026 card)
    ride: [[3, 'Davo', "Gus Pappas. His old man poured beers in that bar for thirty years. Gus has poured them for the bank."],
      [14, 'Davo', "He'll sell. He just wants to be asked properly. Or not. Up to you."],
      [28, 'Davo', "And Ruby Achterberg has been ringing. Does the numbers for the Golden Reef crowd at Southbank. Says you gave her a way to reach you, years back."]],
    cut: [['Gus', "Thirty years. My father's bar. And you want it for what? A front?"],
      ['You', 'A bar. With a quiet room out the back.'],
      ['Gus', 'The bank wants it Friday.'],
      ['You', 'Then we both know what day it is.']],
    outro: ['Ruby', "You don't have enough money to be this calm."],
    steps: [
      // (the bar is inside: the door is on Elizabeth St, js/interiors.js; `enter` is done once you are in, `inside` steps are played in the room)
      { text: 'Go into the Quiet Room: the door on Elizabeth St, just south of the lane. Gus is waiting at the bar.', at: { place: 'QR_DOOR' }, r: 3, foot: true, enter: true },
      { text: 'Gus is behind the bar. Walk up to it.', at: { place: 'QR_BAR' }, r: 1.7, foot: true, inside: true,
        lines: [[0.8, 'Gus', 'Mind the third stool. It has rocked since 1987.']],
        actors: [{ key: 'a_gus', who: 'Gus', at: { place: 'QR_GUS' }, face: 'player', anim: 'idle' }] },
      { text: 'Gus is waiting on an offer.', inside: true, choice: { who: 'Gus', text: "So. What's your offer?",
        options: [
          { label: 'A fair price, and your name stays on the window.', cost: 12000, set: { quiet_room: 'fair' }, reply: "My father would have shaken your hand. Don't make me regret it." },
          { label: 'The bank wants it Friday. I want it today.', cost: 4000, set: { quiet_room: 'lean' }, reply: 'You people. Always the same. Take it.' },
          { label: "Stay on. Run the bar. I'll run the rest.", cost: 8000, set: { quiet_room: 'partner' }, reply: 'Then I hear things, and you hear them second. Deal.' }
        ] },
        actors: [{ key: 'a_gus', who: 'Gus', at: { place: 'QR_GUS' }, face: 'player', anim: 'talk_assured' }] },
      { text: 'Your phone: Ruby Achterberg wants out of the Golden Reef suite at Southbank, now. Get in a car (F by any car, or the CAR button).', car: true,
        lines: [[0.4, 'Ruby', "It's Ruby. You said to call if I ever wanted out. I want out. Under Eureka, the City Road side. Be quick."]] },
      { text: "Get to City Rd at Southbank Blvd, under Eureka, before Golden Reef's driver does.", at: { place: 'SB_CITY' }, r: 16, car: true, time: 130, wait: 2,
        lines: [[6, 'Davo', "Ruby Achterberg kept Vellacott's books six years. If she's walking out, she's walking out with all of it in her head."],
          [22, 'Davo', "Over the river. Queens Bridge, then left. She'll be the one not looking at her phone."]],
        actors: [{ key: 'a_ruby', who: 'Ruby', at: { place: 'SB_CITY', kerb: true }, face: 'player', anim: 'look' }],
        say: 'Ruby: "Drive. Don\'t look at the black four-wheel drive."' },
      { text: "Golden Reef's driver is behind you. Lose the black Territorial: get 200 m clear and stay clear.", evade: { lose: 200, hold: 8, speed: 27, file: 'territorial', color: 0x0c0c0e }, time: 160,
        lines: [[2, 'Ruby', "That's Vellacott's chauffeur. He's paid to follow, not to think. Use that."],
          [18, 'Davo', 'Back over the river. He hates trams.'],
          [45, 'Ruby', 'Still there. I did say be quick.']],
        say: 'Ruby: "Gone. Vellacott will be livid. Good."' },
      { text: 'Take Ruby to the Quiet Room: Flinders Lane at Elizabeth St.', at: { place: 'HQ' }, r: 16, car: true,
        lines: [[2, 'Ruby', "Six years of his books. I know where every dollar sleeps, and who tucks it in."],
          [14, 'Davo', 'She talks like that all the time?'],
          [19, 'Ruby', 'Only when I am being paid. Am I being paid?'],
          [30, 'Ruby', 'Before anyone says anything useful in that bar, I sweep it. Kestrel had a week with the place empty.']] },
      { text: 'Get out and go into the Quiet Room with Ruby: the door on Elizabeth St.', at: { place: 'QR_DOOR' }, r: 3, foot: true, enter: true,
        actors: [{ key: 'a_ruby', who: 'Ruby', near: 'player', anim: 'look' }] },
      { text: 'Ruby wants the place swept. Start under the bar.', at: { place: 'QR_UNDER' }, r: 1.6, wait: 3, foot: true, inside: true,
        actors: [{ key: 'a_ruby', who: 'Ruby', at: { place: 'QR_BAR' }, off: [-3, -1.2], face: 'player', anim: 'look' }],
        say: 'Ruby: "Nothing. Next the booth lamp."' },
      { text: 'Check the lamp over the booth.', at: { place: 'QR_LAMP' }, r: 1.6, wait: 3, foot: true, inside: true,
        actors: [{ key: 'a_ruby', who: 'Ruby', at: { place: 'QR_BAR' }, off: [-3, -1.2], face: 'player', anim: 'look' }],
        say: 'Ruby: "Clean. Try the office phone."' },
      { text: 'Check the phone by the office door.', at: { place: 'QR_PHONE' }, r: 1.6, wait: 3, foot: true, inside: true,
        actors: [{ key: 'a_ruby', who: 'Ruby', at: { place: 'QR_BAR' }, off: [-3, -1.2], face: 'player', anim: 'look' }],
        say: 'Ruby: "There. Inside the earpiece. That is a Kestrel bug, and it is still warm."' },
      { text: 'Ruby is holding the bug.', inside: true, choice: { who: 'Ruby', text: 'What do we do with it?',
        options: [
          { label: 'Crush it.', set: { bug: 'destroyed' }, reply: "Clean. They'll know we found it." },
          { label: "Leave it. We'll tell it bedtime stories.", set: { bug: 'kept' }, reply: 'Then we mind what we say in here, and choose what they hear.' }
        ] },
        actors: [{ key: 'a_ruby', who: 'Ruby', at: { place: 'QR_BAR' }, off: [-3, -1.2], face: 'player', anim: 'talk_cool' }] }
    ]
  },
  {
    id: 'A3', act: 'Act I', name: 'Sunday Lunch', call: ['Vince', "Callum. Sunday lunch. Argyle Square, off Lygon Street. Come hungry, and come alone."], giver: 'Vince', crew: 'Lygon Street Crew', start: { place: 'ARGYLE_SQ' }, reward: 4000, with: ['Nico'],
    ride: [[3, 'Davo', 'Sunday lunch on the piazza. He still does it. Long table, bocce, the oxygen bottle under his chair like a dog.'],
      [16, 'Davo', "Nico will be there. The nephew. He was twelve when you left and he's been angry about it ever since."],
      [30, 'Davo', "Don't let Vince pour for you. He does it to see if your hand shakes."]],
    cut: [['Vince', 'Twenty-two years, and you walk in at the primo. You always had manners.'],
      ['Nico', "Manners. He left with your book, Zio. I remember.", 'talk_angry'],
      ['Vince', 'You were twelve. You remember gelato.', 'talk_cool'],
      ['Vince', "I'm dying, Callum. Slowly, which is the expensive way. When I go, Carlton goes to someone."],
      ['Vince', "I'd rather it went to someone who sits still.", 'talk_cool'],
      ['You', "I didn't come back for Carlton."],
      ['Vince', "Nobody comes back for Carlton. They come back, and it's still here.", 'talk_cool']],
    outro: ['You', 'In Carlton, a promise to a dying man outranks a contract.'],
    steps: [
      { text: 'Shots from Lygon St! A white hatch is pulling away. Get in a car (F by any car, or the CAR button).', car: true,
        lead: { id: 'LUNCH_CHASE', hold: true, file: 'barrina', color: 0xe8e8e8, people: 1 },
        lines: [[0.3, 'Nico', 'Down! Get Zio down!'], [2.6, 'Vince', "Don't stand there. Go and ask him who sent him."]] },
      { text: "Chase the white hatch. Don't let it get away.", lead: { id: 'LUNCH_CHASE', speed: 16, file: 'barrina', color: 0xe8e8e8, far: 190, end: 18, people: 1, lostText: 'The hatch got away.' },
        lines: [[3, 'Davo', "White Barrina. One bloke. He's not a shooter, he's a driver who was handed a gun."],
          [14, 'Davo', "He's running for the university. Nowhere to go up there on a Sunday."]],
        say: 'Davo: "He\'s stalled it. Go easy. He\'s more scared than you are."' },
      { text: 'He has stalled it on Grattan St. Get out and walk up to him.', at: { place: 'CARDIGAN_DRIVER' }, r: 4, foot: true,
        lead: { id: 'LUNCH_CHASE', hold: true, people: 0 },
        actors: [{ key: 'a_shooter', who: 'Shooter', at: { place: 'CARDIGAN_DRIVER' }, off: [2.2, 1.6], face: 'player', anim: 'nervous_idle' }] },
      { text: 'The driver has his hands up.', choice: { who: 'Shooter', text: "Don't. Please. I just drive. I just drive!",
        options: [
          { label: 'Who sent you?', set: { lunch_shooter: 'talked' }, reply: 'A yard hand at the market. Paid cash. Said it was a message, not a hit.' },
          { label: 'Leave him for Sal.', set: { lunch_shooter: 'sal' }, reply: 'Thank you. Thank you. I never saw you.' }
        ] },
        lead: { id: 'LUNCH_CHASE', hold: true, people: 0 },
        actors: [{ key: 'a_shooter', who: 'Shooter', at: { place: 'CARDIGAN_DRIVER' }, off: [2.2, 1.6], face: 'player', anim: 'talk_nervous' }] },
      { text: 'Go back to Vince at Argyle Square.', at: { place: 'ARGYLE_SQ' }, r: 9,
        lines: [[3, 'Davo', "A message. At Sunday lunch. Somebody wants the old man to know he can be reached at his own table."],
          [16, 'Davo', "Whatever he asks you now, he's been waiting twenty-two years to ask it."]] },
      { text: 'Vince has sent the others away.', choice: { who: 'Vince', text: 'So. Nico takes the chair when I am gone, or you keep the books for Carlton and he never knows. Which?',
        options: [
          { label: "Nico takes the chair. I'll stand behind it.", set: { carlton: 'nico' }, reply: "Good. He will try you. When he does, do it kindly. For his mother." },
          { label: "I'll keep the books. Quietly.", set: { carlton: 'books' }, reply: "Then you are my partner, and he is your problem. Do it kindly. For his mother." }
        ] },
        actors: [{ key: 'a_vince', who: 'Vince', at: { place: 'ARGYLE_SQ', kerb: true }, face: 'player', anim: 'talk_assured' }] }
    ]
  },
  {
    id: 'A4', act: 'Act I', name: 'Market Day', call: ['Davo', "Queen Vic Market, the Victoria Street end, corner of Queen. Early. Bring your phone, not your gun."], giver: 'Davo', crew: 'The Crossing', start: { place: 'VIC_QUEEN' }, reward: 4500,
    ride: [[3, 'Ruby', 'The market. Five in the morning, forklifts everywhere, and three utes that never have plates on.'],
      [16, 'Ruby', "I ran the numbers on what comes off them. It isn't fruit. Fruit doesn't pay for a rail yard."],
      [30, 'Ruby', 'Photograph them, then follow one. And stay back. People who load at dawn check their mirrors.']],
    cut: [['You', 'Fruit and veg goes in at dawn. So does everything else.'],
      ['Davo', 'Word is the bloke at lunch was paid out of this market. Three utes load here every morning. No plates, and nobody asks.'],
      ['You', 'Whose?'],
      ['Davo', "That's what the phone is for. Get a picture of each, then see where the last one goes."],
      ['Davo', 'And Callum. Hang back. They know what a tail looks like.']],
    outro: ['You', 'She was always going to be at that gate. The only question was which side of it I would be standing on.'],
    steps: [
      { text: 'Photograph the first ute: Queen St at Franklin St. On foot, stay in the marker and hold still.', at: { place: 'QUEEN_FRANKLIN', kerb: true }, r: 4, wait: 3, foot: true },
      { text: 'Photograph the second: Elizabeth St at Therry St.', at: { place: 'ELIZ_THERRY', kerb: true }, r: 4, wait: 3, foot: true },
      { text: 'Photograph the third, by the sheds: Queen St at Therry St.', at: { place: 'QUEEN_THERRY', kerb: true }, r: 4, wait: 3, foot: true,
        say: 'Davo: "That\'s three. The grey one is pulling out onto Victoria Street. Go."' },
      { text: 'The grey ute is leaving from Victoria St. Get in a car.', car: true, lead: { id: 'MARKET_UTE', hold: true, file: 'strainger', color: 0x8d8f8a } },
      { text: "Tail the grey ute to wherever it's going. Stay back: no closer than 25 m, no further than 200 m.",
        lead: { id: 'MARKET_UTE', speed: 20, file: 'strainger', color: 0x8d8f8a, far: 200, farHold: 7, near: 25, end: 50,
          lostText: 'You lost the ute.', seenText: 'The driver saw you in his mirror. The yard will be empty by tonight.' },
        lines: [[4, 'Davo', 'West on Victoria Street. Not the freeway, then. Somewhere close.'],
          [18, 'Davo', "North Melbourne. Twenty-two years ago this was all Kaz's uncle's. Ray, out in Broadmeadows. Tobacco, mostly."],
          [38, 'Davo', "Easy. Let a car get between you if you can."],
          [85, 'Davo', "Dudley Street. The rail yards. Well, I'll be. She never left."]],
        say: 'Davo: "That\'s Kaz at the gate. She knew we were coming, mate."' },
      { text: 'The yards on Dudley St. Get out and walk to the gate.', at: { place: 'DUDLEY_WURU', kerb: true }, r: 4, foot: true,
        lead: { id: 'MARKET_UTE', hold: true },
        actors: [{ key: 'a_kaz', who: 'Kaz', at: { place: 'DUDLEY_WURU', kerb: true }, off: [1.8, 1.2], face: 'player', anim: 'angry_idle' }] },
      { text: 'Kaz.', lead: { id: 'MARKET_UTE', hold: true },
        talk: { who: 'Kaz', at: { place: 'DUDLEY_WURU', kerb: true }, lines: [
          ['Kaz', 'Twenty-two years, and you still follow utes.'],
          ['You', 'You still load them at the market.'],
          ['Kaz', "Uncle Ray's tobacco. Pays for the yard, pays for the boys. Pays for nothing I want."],
          ['Kaz', 'What do you want?'],
          ['You', 'Ten percent of what goes through this gate, and nothing that goes through it in my name.']] } },
      { text: 'Kaz is waiting.', lead: { id: 'MARKET_UTE', hold: true },
        choice: { who: 'Kaz', text: 'Ten percent. Or what?',
          options: [
            { label: 'Or nothing. You get a door into the Grid. I get my ten.', set: { kaz: 'partner' }, reply: "Partners, then. Don't make me say it twice." },
            { label: 'Or these photographs go for a walk.', set: { kaz: 'threat' }, reply: "There he is. Fine. You'll get your ten, and you'll count it yourself." },
            { label: 'Or Kestrel gets a present.', set: { kaz: 'inform' }, reply: 'Then we are done talking. Mind your back, Ferryman.' }
          ] },
        actors: [{ key: 'a_kaz', who: 'Kaz', at: { place: 'DUDLEY_WURU', kerb: true }, face: 'player', anim: 'talk_cool' }] }
    ]
  },
  {
    id: 'A5', act: 'Act I', name: 'Doors', call: ['Ruby', "King Street, tonight. Meet me at the Flinders Lane corner. Wear something a bouncer would respect."], giver: 'Ruby', crew: 'The Crossing', start: { place: 'KING_FL' }, reward: 5000,
    ride: [[3, 'Ruby', 'King Street. Eleven clubs, and one firm on every door: Kingsgate. Terry Maguire.'],
      [15, 'Ruby', 'A door is the only business in this town that is all cash and no stock. Whoever holds the rope holds the street.'],
      [29, 'Davo', "Terry's all right. Terry's just never been told no by anyone he couldn't have thrown out."]],
    cut: [['Ruby', 'Friday, eleven at night. The doors are counting, and so am I.'],
      ['Ruby', 'You want a slice of the Grid, it starts at the rope. The big fella at Bourke Street runs the rest of them.'],
      ['You', 'And the takings?'],
      ['Ruby', "Bianca Rowe walks the night's envelopes up to Terry. She is quick. Be quicker."]],
    outro: ['You', 'By dawn the street sweeper was the only one working King Street for free.'],
    steps: [
      { text: 'Walk up King St to the head bouncer at Bourke St.', at: { place: 'KING_BOURKE', kerb: true }, r: 4, foot: true,
        actors: [{ key: 'a_bouncer', who: 'Bouncer', at: { place: 'KING_BOURKE', kerb: true }, off: [1.6, 1.2], face: 'player', anim: 'idle' }] },
      { text: 'The head bouncer.', choice: { who: 'Bouncer', text: "Private night, mate. Unless you're here about the door.",
        options: [
          { label: "Here's two grand. Tell the others.", cost: 2000, set: { doors_first: 'bribe' }, reply: 'Then I never saw who came through.' },
          { label: 'You work for me now. Ask around about who I am.', set: { doors_first: 'lean' }, reply: 'Yeah. Yeah, I heard you were back.' }
        ] },
        actors: [{ key: 'a_bouncer', who: 'Bouncer', at: { place: 'KING_BOURKE', kerb: true }, off: [1.6, 1.2], face: 'player', anim: 'talk' }] },
      { text: "Bianca Rowe has bolted with the night's envelopes. Run her down (Shift to sprint).",
        lead: { id: 'DOORS_RUN', person: STORY_CAST.Bianca, speed: 5.9, far: 110, farHold: 4, end: 3.5, catch: 2.5, lostText: 'Bianca got away with the envelopes.' },
        lines: [[0.3, 'Bouncer', "Oi! That's Bianca! She's got the bag!"]] },
      { text: 'A Merc pulls up. Terry Maguire.', lead: { id: 'DOORS_RUN', hold: true },
        talk: { who: 'Terry', at: 'lead', lines: [
          ['Terry', "That's my girl you've run to ground, and my envelopes. Terry Maguire. You'll be the ghost everyone's on about."],
          ['You', 'I am the man who just spoke to your doors.'],
          ['Terry', "Doors talk to whoever's standing closest. I've four lads in that car who stand very close."],
          ['You', "Then let's keep this between people who can count."]] } },
      { text: 'Terry is listening.', lead: { id: 'DOORS_RUN', hold: true },
        choice: { who: 'Terry', text: 'Go on, then. Count.',
          options: [
            { label: 'Fifty-fifty. Your men, my peace.', set: { doors: 'split' }, reply: "Half of King Street for a quiet life. I've signed worse." },
            { label: 'All of it. You can keep the Merc.', set: { doors: 'take' }, reply: 'Wrong answer, son. Lads!' },
            { label: "Bianca keeps tonight's envelopes. And she answers my calls.", set: { doors: 'bianca' }, reply: "You're buying my runner? Take her. She was skimming anyway." }
          ] },
        actors: [{ key: 'a_terry', who: 'Terry', at: 'lead', off: [1.6, 1.0], face: 'player', anim: 'talk_assured' }] },
      { when: { doors: 'take' }, text: "Terry's men are coming out of every door. Get 250 m clear.", away: 250, time: 60 }
    ]
  },
  {
    id: 'A6', act: 'Act I', name: "The Ferryman's Toll", call: ['Ruby', "Come to the Quiet Room. Now. There are three cars in the lane with their lights off."], giver: 'Marsh', crew: 'Taskforce Kestrel', start: { place: 'HQ' }, reward: 8000, with: ['Ruby'],
    ride: [[3, 'Davo', "Ruby rang. Three cars sitting on Flinders Lane with their lights off. That's not a booze bus."],
      [15, 'Davo', "If it goes bad, I'll be on Flinders Street, the far side of Elizabeth, engine running. Don't come out the front."],
      [28, 'Davo', "And don't let them have the ledger. Everything we've done since you got back is in that book."]],
    begin: { card: ['CLOSING TIME', 'The Quiet Room'], car: { id: 'comodo', place: 'M13_CAR', heading: -Math.PI / 2 } },
    cut: [['Marsh', "Lemonade, thanks. I'm working. Detective Inspector Helen Marsh."],
      ['Marsh', "I read your file on the plane back from a conference. Twelve pages. Ten of them say 'unknown'."],
      ['You', 'Sounds like a short conference.'],
      ['Marsh', "The warrant's for the ledger. Not you. Not yet."],
      ['Ruby', "It's in your coat. Back door. Davo is on Flinders Street. Go."]],
    outro: ['You', 'Someone inside wanted me caught. Not killed. Caught. That narrows it.'],
    after: { card: ['ACT II', 'The Board'], line: ['You', "You don't take a city. You find out who you can trust with a piece of it."] },
    steps: [
      { text: "Get the ledger to Davo's car on Flinders St without being seen. Cross Elizabeth St behind the uniform on the corner and go down the far side.",
        at: { place: 'M13_CAR' }, r: 7, car: true, time: 110,
        seenText: 'The uniforms saw you leave. Marsh has the ledger.', shotText: 'Shots outside a raid. Marsh has the ledger, and you.',
        watch: [
          { key: 'uni_b', model: 'Police_Male_03', at: { place: 'M13_UNI_B' }, heading: 0, fov: 60, range: 30, sweep: 15, period: 7 },
          { key: 'uni_a', model: 'Police_Male_01', patrol: [{ place: 'M13_UNI_N' }, { place: 'M13_UNI_S' }], speed: 1.3, fov: 80, range: 20 }
        ],
        actors: [{ key: 'm_davo', who: 'Davo', at: { place: 'M13_CAR' }, off: [-3.4, 1.8], face: 'player', anim: 'text' }] },
      { text: "Kestrel is on you. Lose the unmarked car: get 200 m clear and stay clear.", evade: { lose: 200, hold: 8, speed: 30 }, time: 160,
        lines: [[1, 'Davo', "That's Marsh's lot. Go. Go!"], [12, 'Davo', 'They knew which night. How did they know which night?'],
          [40, 'Davo', "Don't go home. Don't go anywhere you've been."]],
        say: 'Davo: "Clear. Dump the car by the station. They\'ll have the plates by now."' },
      { text: 'Dump the car on Flinders St at Russell St, by Federation Square.', at: { place: 'FLINDERS_RUSSELL' }, r: 16, car: true,
        lines: [[3, 'Davo', "I'll walk it from here. You get in among the people at Fed Square and you stand very still."]] },
      { text: 'On foot: walk into the crowd at Federation Square and stand still while the heat goes by.', at: { place: 'FEDSQ_PLAZA' }, r: 10, wait: 10, foot: true },
      { when: { davo_tails_kestrel: true }, text: 'A man steps out of the crowd.',
        talk: { who: 'Sully', at: { place: 'FEDSQ_PLAZA' }, lines: [
          ['Sully', "Davo has been asking after a grey Comodo. I'm the bloke he asked. Sully. Fifteen years in the job, twenty-one out of it."],
          ['Sully', 'They knew which floorboard, Callum. Someone told them which floorboard.'],
          ['You', 'Someone inside.'],
          ['Sully', 'Someone who wants you in a cell, not in the river. I would start with who knew about tonight.']] } },
      { when: { davo_tails_kestrel: false }, text: 'A man steps out of the crowd.',
        talk: { who: 'Sully', at: { place: 'FEDSQ_PLAZA' }, lines: [
          ['Sully', "Don't turn round. The name is Sully. Fifteen years in the job, twenty-one out of it, and I still know a raid when I see one go wrong.", 'talk_cool'],
          ['Sully', 'They knew which floorboard, Callum. Someone told them which floorboard.'],
          ['You', 'Someone inside.'],
          ['Sully', 'Someone who wants you in a cell, not in the river. I would start with who knew about tonight.']] } },
      { text: 'Sully nods at your coat.', choice: { who: 'Sully', text: "That ledger can't stay on you. Who holds it?",
        options: [
          { label: 'Ruby. She wrote half of it.', set: { ledger: 'ruby' }, reply: 'The bookkeeper. Sensible. Hope she is as loyal as she is neat.' },
          { label: 'Davo. He has never read a book in his life.', set: { ledger: 'davo' }, reply: 'The old mate. They will look there first, and he will say nothing. Probably.' },
          { label: 'You. Nobody knows you are with me.', set: { ledger: 'sully' }, reply: 'Trusting a copper. You have been away a long time.' },
          { label: "Nobody. I'll stash it myself.", set: { ledger: 'self' }, reply: 'Then only one man can give it up. Mind he does not.' }
        ] },
        actors: [{ key: 'a_sully', who: 'Sully', at: { place: 'FEDSQ_PLAZA' }, face: 'player', anim: 'talk_cool' }] }
    ]
  },
  // ---------------------------------------------------------------------------------------------------------------
  // Act II's side jobs: favours round the city between the big moves. Real places: Arbory Afloat (the floating bar on
  // the Yarra below Flinders Street Station, js/arbory-afloat.js), St Kilda Pier and Luna Park, the MCG and Richmond.
  // ---------------------------------------------------------------------------------------------------------------
  {
    id: 'B1', act: 'Act II', name: 'Arbory Afloat', call: ['Jules', "Jules, from Arbory Afloat. The bar on the river, under the station. Davo says you fix things that float. Get down here."],
    giver: 'Jules', crew: 'Arbory Afloat', start: { place: 'ARBORY' }, giverAt: { place: 'ARBORY_JULES' }, reward: 3500,
    begin: { card: ['ARBORY AFLOAT', 'Flinders Walk · the Yarra'], quick: true },
    ride: [[3, 'Davo', "Jules runs the bar on the pontoon under Flinders Street. Best spritz in the city and the worst neighbours."],
      [16, 'Davo', "Golden Reef have wanted her mooring for two years. Vellacott thinks the river should have a casino on it."]],
    cut: [['Jules', "You're Davo's mate. He said you fix things that float."],
      ['You', 'I fix things that sink. Floating is extra.'],
      ['Jules', "Council inspector's due in five minutes. On paper this bar is a vessel, and a vessel needs its licensed skipper on board."],
      ['Jules', 'Our skipper is Captain Dazza. Last seen on the Southbank steps under Eureka, explaining tides to a seagull.'],
      ['You', "And if he isn't here?"],
      ['Jules', 'Then Golden Reef gets my mooring, and you get to tell Davo his tab is closed.']],
    outro: ['Jules', "Drinks are on the house. Your drinks. Not Dazza's. Never Dazza's."],
    steps: [
      { text: 'Fetch Captain Dazza from the Southbank Promenade, across the river under Eureka (over Princes Bridge, or a car round by Queens Bridge).',
        at: { place: 'ARB_DAZZA', kerb: true }, r: 5, time: 240,
        lines: [[4, 'Jules', "He'll be the one in the captain's hat. It's a costume hat. Don't tell him."]],
        actors: [{ key: 'b_dazza', who: 'Dazza', at: { place: 'ARB_DAZZA', kerb: true }, off: [1.4, 0.8], face: 'player', anim: 'laugh' }],
        say: 'Dazza: "Is it Tuesday? It feels like a Tuesday."' },
      { text: "Golden Reef's lads want Dazza kept ashore. Get in a car (F by any car, or the CAR button).", car: true, time: 90, keepTime: true,
        actors: [{ key: 'b_dazza', who: 'Dazza', near: 'player', anim: 'idle' }],
        lines: [[1, 'Dazza', 'Is that a black four-wheel drive or am I seeing in the dark again?']] },
      { text: 'A Golden Reef four-wheel drive is on you. Lose it: get 200 m clear and stay clear.', evade: { lose: 200, hold: 8, speed: 25, file: 'territorial', color: 0x0c0c0e }, time: 150,
        lines: [[2, 'Dazza', "Hard to port! That's left. I think that's left."], [16, 'Dazza', "I've been chased by worse. A pelican, once. Mordialloc."],
          [40, 'Dazza', 'If we die, tell Jules the gin was me. All of it.']],
        say: 'Dazza: "Gone. Shall we go and be a boat, then?"' },
      { text: 'Drop the car on Flinders St at Queen St, where the steps go down to the river.', at: { grid: ['Flinders St', 'Queen St'] }, r: 14, car: true, time: 120,
        lines: [[3, 'Dazza', 'The inspector. Is it the tall one? The tall one hates me. I sank his cousin. Small boat. Long story.']] },
      { text: 'Walk Dazza down Queen St to the river, east along Flinders Walk and down the gangway onto the deck before the inspector does.', at: { place: 'ARBORY' }, r: 3, foot: true, time: 150,
        actors: [{ key: 'b_dazza', who: 'Dazza', near: 'player', anim: 'idle' }] },
      { text: 'The inspector is on the deck.',
        talk: { who: 'Inspector', at: { place: 'ARBORY_DECK' }, with: ['Jules', 'Dazza'], lines: [
          ['Inspector', 'City of Melbourne, waterways compliance. I am told this is a vessel.'],
          ['Jules', 'It is. It goes up and down with the tide. That is what boats do.'],
          ['Inspector', 'And the master of this vessel?'],
          ['Dazza', 'Present. Sober. Ish.'],
          ['Inspector', "I'll need to see a skipper's ticket."]] },
        actors: [{ key: 'b_dazza', who: 'Dazza', at: { place: 'ARBORY_DECK' }, off: [-1.6, 0.6], face: 'player', anim: 'idle' }] },
      { text: 'The inspector wants a ticket.', choice: { who: 'Inspector', text: "Ticket. Today, please.",
        options: [
          { label: "Dazza's ticket is in his hat. Let him find it.", set: { arbory: 'ticket' }, reply: 'Laminated. Nineteen ninety-eight. Valid, technically. Fine. You float.' },
          { label: 'Here. A round on the house, and five hundred for your trouble.', cost: 500, set: { arbory: 'bribe' }, reply: "I didn't see that. I'll have a spritz. A small one." },
          { label: 'Ask Vellacott who sent you.', set: { arbory: 'reef' }, reply: 'Nobody sent me. Nobody. I am leaving now. You float.' }
        ] },
        actors: [{ key: 'b_dazza', who: 'Dazza', at: { place: 'ARBORY_DECK' }, off: [-1.6, 0.6], face: 'player', anim: 'laugh' },
          { key: 'b_insp', who: 'Inspector', at: { place: 'ARBORY_DECK' }, off: [1.6, 1.0], face: 'player', anim: 'talk' }] }
    ]
  },
  {
    // St Kilda: Luna Park's Mr Moon has gone walkabout (the replica face from the workshop), and Mick knows who's buying
    id: 'B2', act: 'Act II', name: 'Penguin Parade', call: ['Mick', "Mick. The Esplanade at Fitzroy Street, St Kilda. Luna Park has lost its face, and I know who's found it."],
    giver: 'Mick', crew: 'Broadmeadows', start: { place: 'ESPL_FITZROY' }, reward: 4000,
    ride: [[3, 'Davo', "Mick's still in St Kilda. Still moving watches. Still calls me 'young fella', and I'm fifty-eight."],
      [18, 'Davo', "Luna Park. Mr Moon's mouth over the gate. You walked through it in 1994 and threw up on the Scenic Railway."]],
    cut: [['Mick', "Luna Park keeps a spare Mr Moon in the workshop. Big fibreglass face, the mouth, the teeth. Somebody's lifted it."],
      ['You', 'Who steals a mouth?'],
      ['Mick', 'A collector from Toorak, out on the end of the pier tonight with a boat and a cheque. The van it went in is by Catani Gardens.'],
      ['Mick', "Get it back to me before he sails, and Luna Park owes us. Luna Park owing you is worth more than you'd think."],
      ['You', 'Free rides?'],
      ['Mick', 'Free silence. Their security sees everything on the foreshore.']],
    outro: ['Mick', "Mr Moon's home. Look at him smiling. That's our smile now."],
    steps: [
      { text: 'Check the van at Catani Gardens: on foot, stay in the marker.', at: { place: 'CATANI', kerb: true }, r: 5, wait: 3, foot: true,
        say: 'Mick: "Empty? Then he has it on the pier already. Run."' },
      { text: "The buyer's on the end of St Kilda Pier. Get there before his boat goes. Watch his minders.", at: { pier: true }, r: 8, time: 110,
        ambush: { n: 2, weapons: ['pistol', 'pistol'], near: 90 },
        lines: [[3, 'Mick', 'Two minders. Toorak minders. They bruise like peaches, but they carry.']] },
      { text: 'The collector.',
        talk: { who: 'Collector', at: { pier: true }, lines: [
          ['Collector', "This is a private transaction. I've paid for the moon."],
          ['You', "You've paid for a mouth. The moon is the bit in the sky."],
          ['Collector', 'Do you know what a Mr Moon fetches in Dubai?'],
          ['You', 'More than a swim in the bay in July. Less than your boat.']] } },
      { text: 'The collector is weighing it up.', choice: { who: 'Collector', text: 'Fine. What do you want?',
        options: [
          { label: 'The face, and you sail. Tonight.', set: { moon: 'returned' }, reply: 'Tasteless city. Take it.' },
          { label: 'The face, and your cheque, for the trouble.', set: { moon: 'cheque' }, reply: 'You are a common thief. Here. Made out to cash, naturally.' }
        ] },
        actors: [{ key: 'b_coll', who: 'Collector', at: { pier: true }, off: [1.4, 0.6], face: 'player', anim: 'talk' }] },
      { text: "Get Mr Moon back to Mick on the Esplanade at Fitzroy St before the pier's security shuts the gate.", at: { place: 'ESPL_FITZROY' }, r: 9, time: 150,
        lines: [[4, 'Mick', 'Big grin in the boot of your car. Mind the speed humps on Jacka Boulevard.']] }
    ]
  },
  {
    // the MCG on a big day: a tout is selling fakes stamped with the Quiet Room's name
    id: 'B3', act: 'Act II', name: 'Boundary Line', call: ['Davo', "Yarra Park, by the MCG. Big game today. Someone's selling fake tickets with our bar's name on the back."],
    giver: 'Davo', crew: 'The Crossing', start: { place: 'YARRA_PARK' }, reward: 4500,
    ride: [[3, 'Ruby', "A hundred thousand people at the G, and a tout called Shane Scalps selling seats that don't exist."],
      [17, 'Ruby', "Each fake has 'compliments of the Quiet Room' printed on the back. Someone wants Kestrel to come asking."]],
    cut: [['Davo', "That's Shane's stock. A boot full of seats in the Southern Stand that aren't there. And our name on every one."],
      ['You', 'Who printed them?'],
      ['Davo', "Shane won't say. Shane's frightened of whoever it is, and he's not frightened of me."],
      ['Davo', "The boot's on Punt Road at Swan Street. Grab the bag, then get it away from the ground before the first bounce."],
      ['You', 'And Shane?'],
      ['Davo', "Shane will come looking. Shane always comes looking. Shane's mates are bigger than Shane."]],
    outro: ['You', 'Nobody reads the back of a ticket. Unless somebody tells them to.'],
    steps: [
      { text: "Grab the bag of fakes from the car boot at Punt Rd and Swan St: on foot, stay in the marker.", at: { place: 'PUNT_SWAN', kerb: true }, r: 5, wait: 3, foot: true, time: 150,
        lines: [[4, 'Davo', 'Red Commodore. The boot is held shut with a footy scarf. Collingwood. Of course.']] },
      { text: 'Get in a car and get the fakes clear of the ground.', car: true, time: 60, keepTime: false },
      { text: "Shane's mates are coming down Brunton Avenue. Lose them: get 250 m clear of the MCG.", away: 250, time: 70,
        ambush: { n: 3, weapons: ['pistol', 'uzi', 'pistol'] } },
      { text: 'Shane rings.',
        talk: { who: 'Shane', at: { place: 'PUNT_SWAN', kerb: true }, lines: [
          ['Shane', "That's my stock, mate. Two grand of seats."],
          ['You', 'Two grand of seats that are in the river by tonight. Who printed them?'],
          ['Shane', 'A bloke in a grey Comodo paid for the printing. Said your name would be good for business.']] } },
      { text: 'Shane is waiting on an answer.', choice: { who: 'Shane', text: 'So are we square, or what?',
        options: [
          { label: "We're square. Ring me when the grey car comes back.", set: { scalps: 'informant' }, reply: "Yeah. Yeah, all right. You didn't hear it from me." },
          { label: 'Leave town till the finals are over.', set: { scalps: 'gone' }, reply: 'Geelong it is, then. Nobody looks for anyone in Geelong.' }
        ] } }
    ]
  },
  {
    // the CityLink rave under the viaduct at Punt Rd (js/citylink-rave.js): the DJ's USB of sets has walked
    id: 'B4', act: 'Act II', name: 'Bass Drop', call: ['Kez', "Kez. Promoter. Under the CityLink off Punt Road, by the river. Two hundred people, zero council approval, and my DJ has no music. Drive."],
    giver: 'Spud', crew: 'The Crossing', start: { place: 'RAVE' }, giverAt: { place: 'RAVE_DJ' }, reward: 4200,
    begin: { card: ['BASS DROP', 'Under the CityLink · Punt Rd'], quick: true },
    ride: [[3, 'Kez', "It's in a car park under a freeway. In Melbourne that's called a venue."],
      [14, 'Kez', "The cops think it's a Pilates class. The Pilates class thinks it's a rave. Everyone's happy."]],
    cut: [['Spud', 'Legend. Kez said you were coming. You have got to hear this. Actually you cannot, that is the problem.', 'talk_excited'],
      ['You', 'Where is the music?'],
      ['Spud', "On a USB. Four years of sets. Rhys, my so-called roadie, grabbed it and legged it up Batman Ave to sell it to a bloke from Hawthorn."],
      ['You', 'Why Hawthorn?'],
      ['Spud', 'Nobody in Hawthorn has ever danced. He thinks it is an investment.', 'talk_excited'],
      ['Spud', "Get it back before the generator runs out of diesel. Rhys is slow. He's wearing a puffer jacket in this heat.", 'talk_excited']],
    outro: ['Spud', 'The drop! Do you feel that in your chest? That is love, mate. Or the sub. Either way, free entry for life.'],
    steps: [
      { text: "Run Rhys down: he's on foot up Batman Ave by the river path, with the USB.", at: { place: 'RAVE_THIEF', kerb: true }, r: 6, time: 200,
        lines: [[3, 'Spud', "He'll be the one in the puffer jacket, sweating like a Mr Whippy in January."]],
        actors: [{ key: 'b4_rhys', who: 'Rhys', at: { place: 'RAVE_THIEF', kerb: true }, off: [1.2, 0.6], face: 'player', anim: 'idle' }] },
      { text: 'Rhys.',
        talk: { who: 'Rhys', at: { place: 'RAVE_THIEF', kerb: true }, lines: [
          ['Rhys', "Whoa. Whoa. I was going to bring it back. After. Tuesday. Probably."],
          ['You', 'Spud wants his sets.'],
          ['Rhys', "They're not even good. Track nine is eleven minutes of a dishwasher."],
          ['You', 'Hand it over, or you can explain the dishwasher to Kez.'],
          ['Rhys', "Take it. Take it! I'll be in Hawthorn, apologising to nobody."]] },
        actors: [{ key: 'b4_rhys', who: 'Rhys', at: { place: 'RAVE_THIEF', kerb: true }, off: [1.2, 0.6], face: 'player', anim: 'talk' }] },
      { text: "Take the USB back to Spud at the DJ booth, under the viaduct, before the generator dies.", at: { place: 'RAVE_DJ' }, r: 5, time: 180,
        lines: [[4, 'Spud', 'Dirty South, Kez says. I say clean, and loud.'], [20, 'Kez', 'The bass is already rattling the footy club. Hurry.']] }
    ]
  },
  {
    // Crown Casino (js/casino.js): Golden Reef wash Vellacott's money through the cashier's cage; Ruby knows which box
    id: 'B5', act: 'Act II', name: 'The House Always Wins', call: ['Ruby', "Ruby. Crown, the river doors on the promenade. Wear the good shoes. We are going to rob a casino."],
    giver: 'Ruby', crew: 'The Crossing', start: { place: 'CZ_MEET' }, reward: 25000, with: ['Davo'],
    begin: { card: ['THE HOUSE ALWAYS WINS', 'Crown Casino · Southbank'], quick: true },
    ride: [[3, 'Davo', "Ruby kept Vellacott's books for six years. She says she knows where he keeps the money he isn't supposed to have."],
      [16, 'Davo', 'Crown. Every camera in Melbourne, and she picks Crown.']],
    cut: [['Ruby', "Every Friday Golden Reef walk two hundred grand of Vellacott's money through that cashier's cage. It comes out clean on Monday.", 'talk_cool'],
      ['Ruby', "Tonight it sits in a box behind the cage. Box forty-one. I set the combination myself, back when I was respectable."],
      ['You', 'And the cameras?'],
      ['Ruby', "My cousin runs the night shift in surveillance. He will be looking at the pokies for exactly two minutes. He hates pokies.", 'talk_assured'],
      ['Davo', "I'll be on the street with the engine running. If the alarm goes, don't wait for me to say it's a bad idea."],
      ['Ruby', 'Go in. Sit at the baccarat table. Look like money.']],
    outro: ['Ruby', "Vellacott's clean money, in our dirty bar. Count it twice. He would."],
    steps: [
      { text: 'Go into Crown Casino: the gold doors on the promenade.', at: { place: 'CZ_DOOR' }, r: 3, foot: true, enter: true, room: 'casino' },
      { text: 'Take a seat at the baccarat table between the pillars and look like money while the cameras swing.', at: { place: 'CZ_BACC' }, r: 1.7, wait: 5, foot: true, inside: true, room: 'casino',
        lines: [[0.6, 'Ruby', "Earpiece on. Don't touch your ear, everyone who touches their ear is a cop."], [3.5, 'Ruby', 'Cameras are on the pokies. Now.']] },
      { text: "Slip round the east end of the cashier's cage and open box forty-one. Stay in the marker.", at: { place: 'CZ_CAGE' }, r: 1.5, wait: 8, foot: true, inside: true, room: 'casino', time: 75,
        lines: [[1.5, 'Ruby', "Four, one, one, nine. Vellacott's birthday. He thinks that's a secret."], [6, 'Ruby', 'Bag it. All of it. The fifties are heavier than you think.']] },
      { text: 'The alarm is going! Get to the front doors and out onto the promenade.', at: { place: 'CZ_EXIT' }, r: 2.2, foot: true, inside: true, room: 'casino', time: 45, alarm: true,
        lines: [[0.4, 'Ruby', "That's not my cousin. That's the box. Somebody put a sensor on box forty-one. Go!"]] },
      { text: 'Out through the doors: F at the doors.', at: { place: 'CZ_EXIT' }, r: 2.5, leave: true, inside: true, room: 'casino', time: 30, keepTime: true },
      { text: "Davo's out of the picture: a police car is coming down Southbank. Get a car, any car (F by one).", car: true, time: 60,
        lines: [[1, 'Davo', "They've blocked me in on Whiteman Street. Take anything with wheels."]] },
      { text: 'The police are on you. Lose them: get 250 m clear and stay clear.', evade: { lose: 250, hold: 8, speed: 30, file: 'police', color: 0xf4f6f8 }, time: 170,
        lines: [[2, 'Ruby', 'Over the river. They hate the bridges at this hour.'], [25, 'Davo', 'Lose them in the lanes, mate. The lanes are ours.']] },
      { text: 'Take the bag to the Quiet Room: Flinders Lane at Elizabeth St.', at: { place: 'HQ' }, r: 16, car: true,
        lines: [[3, 'Ruby', 'Two hundred and eleven thousand. He was having a good week.'], [16, 'Davo', 'Not any more.']] }
    ]
  },
  {
    // a side story, playable at any time from the Jobs list (open): peak hour on the West Gate with Little G, who is vaping, sick of the
    // traffic, and sicker of his old housemate. Its opening is filmed in the car (js/westgate-scene.js: a shot for each line of `cut`)
    id: 'S1', act: 'Side story', name: 'Little G', open: true, call: ['Little G', "Bro, it's Little G. Clarendon Street, corner of Whiteman. I'm driving. Bring snacks."],
    giver: 'Little G', crew: 'The West', start: { place: 'CLAR_WHITE' }, reward: 600, scene: 'westgate',
    film: { card: ['WEST GATE FREEWAY', 'Inbound \u00B7 peak hour'], after: ['AN HOUR AND TEN MINUTES LATER', 'Southbank \u00B7 four kilometres up the road'], car: { id: 'territorial', place: 'LG_CAR', heading: 0 } },
    cut: [['Little G', "Forty minutes, bro. Forty fucking minutes. And we've gone, what, two hundred metres? Fuck."],
      ['You', "It's the West Gate, G. It's not a road. It's a car park with a view."],
      ['Little G', 'One fucking truck sneezes in Altona and the whole fucking west is cooked. Every single day.'],
      ['You', "I can't see the traffic any more. I can't see my own knees."],
      ['Little G', "It's mango vape, bro. You should have smelt my old place. I ever tell you about my old housemate? Brayden?"],
      ['You', 'I feel like you\'re about to.'],
      ['Little G', 'Never washed a fucking dish in his life. He had a pan soaking since Easter. Since fucking Easter, bro. It had a heartbeat.'],
      ['Little G', 'He eats my leftovers, then puts the empty container back in the fridge. With the lid on. Like a fucking present.'],
      ['You', 'And the rent?'],
      ['Little G', "Friday, bro. Always Friday. Then one Friday he's gone. Poof. He owes me six hundred fucking bucks, and he took my air fryer."],
      ['Little G', "Oh, what? Now this thing's fucking done. Unreal. What a day."],
      ['Little G', 'See you later, mate.'],
      ['You', "G. You can't just lob it out the window."],
      ['Little G', "Look at it out there. It's a graveyard. Every dead vape in Melbourne ends up on that fucking concrete."],
      ['You', 'Where does this Brayden live now?'],
      ['Little G', 'Fitzroy. Why?'],
      ['You', "Because we're not getting there tonight on this road. But we're getting your air fryer."]],
    outro: ['Little G', "Chips tonight, bro. Real crispy ones. You're a good man."],
    steps: [
      { text: "Get in Little G's Territorial (F). You're driving.", at: { place: 'LG_CAR' }, r: 7, car: true,
        lines: [[1, 'Little G', "You drive. I'm emotionally exhausted."]] },
      { text: "Drive Little G to Brayden's place: Gertrude St at Nicholson St, Fitzroy.", at: { cross: ['GERTRUDE STREET', 'NICHOLSON STREET'] }, r: 18, car: true,
        lines: [[3, 'Little G', 'He used to label the milk. He never bought the milk, bro. He just fucking labelled it.'],
          [15, 'Little G', "Look at this traffic. Who are all these people? Don't they have homes?"],
          [30, 'Little G', 'Sixteen minutes, his showers took. I fucking timed them, bro. I was paying the gas bill.'],
          [48, 'Little G', "If he says Friday, I'm going to lose it. I'm fucking telling you now."]] },
      { text: "Get out and knock on Brayden's door.", at: { cross: ['GERTRUDE STREET', 'NICHOLSON STREET'], kerb: true }, r: 4, foot: true,
        actors: [{ key: 'm_lg', who: 'Little G', near: 'player', anim: 'idle' }] },
      { text: 'Brayden.', talk: { who: 'Brayden', with: ['Little G'], at: { cross: ['GERTRUDE STREET', 'NICHOLSON STREET'], kerb: true }, lines: [
        ['Brayden', 'G! Bro! I was literally about to call you.'],
        ['Little G', 'Six hundred bucks, Brayden. And my air fryer.'],
        ['Brayden', "Yeah, a hundred per cent. Friday, bro."],
        ['You', "It's Friday."]] } },
      { text: 'Brayden has gone very quiet.', choice: { who: 'Brayden', text: "Okay. Okay. I've got the cash or I've got the air fryer. I can't do both today.",
        options: [
          { label: 'The air fryer. Now.', set: { little_g: 'fryer' }, reply: "It's still warm. Take it. I'll never eat a nugget again." },
          { label: 'The cash. And wash that pan.', set: { little_g: 'cash' }, reply: "Fine. Six hundred. The pan's kind of a pet now, though." }
        ] },
        actors: [{ key: 'm_lg', who: 'Little G', near: 'player', anim: 'listen' }] }
    ]
  }
];
// the other side stories, after S1 (their own files): the rest of the housemate saga, and Tess
MISSIONS.push(...HOUSEMATE_JOBS, ...GIRLFRIEND_JOBS, ...ZOO_JOBS);
// Act III, the main story's end (js/finale.js): after B5, ahead of the side stories
MISSIONS.splice(MISSIONS.findIndex((m) => m.id === 'B5') + 1, 0, ...FINALE_JOBS);
if (RAT) MISSIONS.unshift(...RAT_JOBS.map((j) => (j.build ? j.build(MISSIONS) : j))); // (build: a part made from one of the old jobs' data)
const C1 = MISSIONS.findIndex((m) => m.id === 'C1'), ACT3 = FINALE_JOBS.length;
const TOTAL = RAT ? RAT_JOBS.length : MISSIONS.filter((m) => !m.retired).length; // (?rat: the nine parts, then free roam; the old jobs only from the Jobs list) // (the jobs on offer: the retired ones are last)


const SAVE_KEY = 'gta-melbourne3d-save-v2' + (RAT ? '-rat' : '');
const SAVE_KEY_V1 = 'gta-melbourne3d-save-v1';
const NEW_KEY = 'gta-melbourne3d-new-game'; // set for one reload by newGame()

const CSS = `
.gm-pointer { position: fixed; left: 0; top: 0; z-index: 31; pointer-events: auto; cursor: pointer; display: none; transform: translate(-50%, -50%);
  font: 800 13px/1 'JetBrains Mono', monospace; color: #fff; text-align: center; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
.gm-pointer.on { display: block; }
.gm-pointer i { display: block; width: 0; height: 0; margin: 0 auto 4px; border-left: 11px solid transparent; border-right: 11px solid transparent;
  border-top: 18px solid var(--pc, #ff3d9a); filter: drop-shadow(0 2px 4px rgba(0,0,0,.6)); }
.gm-pointer span { display: inline-block; padding: 3px 7px; border-radius: 8px; background: rgba(10,12,16,.72); }
.gm-objective { position: fixed; left: 50%; top: 84px; transform: translateX(-50%); max-width: min(720px, 92vw); z-index: 30;
  padding: 10px 16px; border-radius: 12px; background: rgba(10, 12, 16, 0.78); color: #fff; font: 600 15px/1.35 Inter, system-ui, sans-serif;
  text-align: center; box-shadow: 0 8px 30px rgba(0,0,0,.35); pointer-events: none; }
.gm-objective:empty { display: none; }
.gm-objective[data-job]::before { content: attr(data-job); display: block; margin-bottom: 2px; color: #ff4fa3; font: 800 11px/1.2 Inter, system-ui, sans-serif; letter-spacing: .1em; text-transform: uppercase; }
.gm-timer { position: fixed; right: 18px; top: 84px; z-index: 30; padding: 6px 12px; border-radius: 10px; background: rgba(10,12,16,.78);
  color: #ffd23f; font: 800 22px/1 'JetBrains Mono', monospace; pointer-events: none; }
.gm-timer[hidden], .gm-cut[hidden] { display: none; }
.gm-money { position: fixed; right: 18px; top: 124px; z-index: 30; color: #8ee07a; font: 800 22px/1 'JetBrains Mono', monospace;
  text-shadow: 0 2px 6px rgba(0,0,0,.7); pointer-events: none; }
.gm-big { position: fixed; left: 50%; top: 34%; transform: translate(-50%, -50%); z-index: 31; text-align: center; pointer-events: none;
  font: 900 clamp(30px, 6vw, 64px)/1 Inter, system-ui, sans-serif; letter-spacing: .04em; text-shadow: 0 4px 18px rgba(0,0,0,.7); transition: opacity .4s; }
.gm-big small { display: block; margin-top: 10px; font-size: .42em; color: #8ee07a; }
body.cutscene .gm-cut { bottom: max(10px, calc(11vh - 64px)); width: min(660px, 92vw); z-index: 61; background: rgba(0,0,0,.42); padding: 10px 16px 8px; }
body.cutscene .gm-pointer, body.cutscene .intro-skip, body.cutscene .gm-big { display: none !important; }
.gm-cut { position: fixed; left: 50%; bottom: 120px; transform: translateX(-50%); width: min(760px, 94vw); z-index: 32; padding: 14px 18px 12px;
  border-radius: 14px; background: rgba(8, 10, 14, 0.9); color: #fff; font: 500 16px/1.45 Inter, system-ui, sans-serif; cursor: pointer;
  box-shadow: 0 10px 40px rgba(0,0,0,.45); }
.gm-cut b { display: block; color: #ff4fa3; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; margin-bottom: 4px; }
.gm-cut i { display: block; margin-top: 8px; color: rgba(255,255,255,.55); font-size: 12px; font-style: normal; text-align: right; }
.gm-black { position: fixed; inset: 0; z-index: 70; background: #000; color: #fff; display: flex; flex-direction: column; align-items: center;
  justify-content: center; text-align: center; opacity: 0; pointer-events: none; transition: opacity .7s ease; }
.gm-black.on { opacity: 1; pointer-events: auto; }
.gm-black b { font: 900 clamp(28px, 6vw, 64px)/1 Inter, system-ui, sans-serif; letter-spacing: .08em; }
.gm-black small { margin-top: 14px; font: 600 13px/1 Inter, system-ui, sans-serif; letter-spacing: .3em; color: #ffcf6e; text-transform: uppercase; }
.gm-choice { position: fixed; left: 50%; bottom: 110px; transform: translateX(-50%); width: min(620px, 94vw); z-index: 33; padding: 14px 18px;
  border-radius: 14px; background: rgba(8, 10, 14, 0.92); color: #fff; font: 500 16px/1.45 Inter, system-ui, sans-serif; box-shadow: 0 10px 40px rgba(0,0,0,.45); }
.gm-choice[hidden] { display: none; }
.gm-choice b { display: block; color: #ff4fa3; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; margin-bottom: 4px; }
.gm-choice button { display: block; width: 100%; margin-top: 8px; padding: 10px 12px; border: 1px solid rgba(255,255,255,.25); border-radius: 10px;
  background: rgba(255,255,255,.06); color: #fff; font: 600 15px/1.3 Inter, system-ui, sans-serif; text-align: left; cursor: pointer; }
.gm-choice button:hover, .gm-choice button:focus-visible { background: rgba(255,79,163,.22); border-color: #ff4fa3; outline: none; }
.gm-choice button i { font-style: normal; color: #ffd23f; margin-right: 8px; }
.gm-choice { max-height: calc(100vh - 130px); max-height: calc(100dvh - 130px); overflow-y: auto; }
@media (min-width: 700px) and (orientation: landscape) { body.choosing .intro-skip { display: none !important; } body.choosing .gm-choice { left: auto; right: 3vw; bottom: auto; top: 50%; transform: translateY(-50%); width: min(460px, 46vw); max-height: 86vh; z-index: 62; } }
body.choosing .gm-choice { z-index: 62; }
.gm-choice .gm-ask { font-weight: 700; font-size: 17px; line-height: 1.35; }
.gm-choice .gm-said { margin-top: 4px; color: #b9c0cc; font-size: 14px; font-style: italic; }
.gm-choice button { display: flex; align-items: flex-start; gap: 10px; min-height: 56px; }
.gm-choice button i { flex: none; width: 26px; height: 26px; margin: 1px 0 0; border-radius: 50%; background: #ffd23f; color: #111; text-align: center; line-height: 26px; font-weight: 800; }
.gm-choice button span { display: block; min-width: 0; }
.gm-choice button strong { display: block; font-weight: 700; }
.gm-choice button small { display: block; margin-top: 3px; font: 500 13px/1.35 Inter, system-ui, sans-serif; color: #c9d0db; }
.gm-choice .gm-hint { margin-top: 10px; font-size: 12.5px; color: #ffcf6e; text-align: center; }
@media (max-height: 430px) {
  body .gm-choice, body.choosing .gm-choice { top: 6px; bottom: auto; transform: none; left: auto; right: 8px; width: min(430px, 54vw); max-height: calc(100vh - 12px); max-height: calc(100dvh - 12px); z-index: 121; padding: 8px 10px; }
  .gm-choice b { font-size: 11px; margin-bottom: 0; }
  .gm-choice .gm-ask { font-size: 13.5px; line-height: 1.25; }
  .gm-choice .gm-said, .gm-choice .gm-hint { display: none; }
  .gm-choice button { margin-top: 5px; padding: 5px 8px; min-height: 40px; gap: 8px; }
  .gm-choice button strong { font-size: 13px; line-height: 1.2; }
  .gm-choice button small { margin-top: 1px; font-size: 11px; line-height: 1.2; }
  .gm-choice button i { width: 22px; height: 22px; line-height: 22px; }
}
.gm-chosen { position: fixed; left: 50%; bottom: 120px; transform: translateX(-50%); width: min(560px, 92vw); z-index: 33; padding: 10px 14px; border-radius: 12px;
  background: rgba(8, 10, 14, 0.92); border: 1px solid rgba(142, 224, 122, .6); color: #fff; font: 500 13.5px/1.4 Inter, system-ui, sans-serif; pointer-events: none; }
.gm-chosen[hidden] { display: none; }
.gm-chosen b { display: block; color: #8ee07a; font-size: 14px; }
@media (max-width: 600px) { .gm-choice { bottom: 66px; padding: 10px 12px; max-height: calc(100dvh - 134px); } .gm-choice .gm-ask { font-size: 15px; } .gm-choice .gm-said { font-size: 12.5px; }
  .gm-choice button { padding: 8px 10px; margin-top: 6px; min-height: 48px; } .gm-choice button small { font-size: 12px; line-height: 1.3; } .gm-choice .gm-hint { margin-top: 8px; font-size: 12px; } }
.gm-call { position: fixed; left: 50%; top: 150px; transform: translate(-50%, -12px); width: min(560px, 92vw); z-index: 32; padding: 12px 16px 12px 58px;
  border-radius: 14px; background: rgba(8, 10, 14, 0.92); border: 1px solid rgba(142, 224, 122, .55); color: #fff; font: 500 15px/1.4 Inter, system-ui, sans-serif;
  box-shadow: 0 10px 40px rgba(0,0,0,.5); opacity: 0; pointer-events: none; transition: opacity .35s, transform .35s; }
.gm-call.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; cursor: pointer; }
.gm-call::before { content: '\\260E'; position: absolute; left: 16px; top: 12px; width: 30px; height: 30px; border-radius: 50%; background: #2fa84f; color: #fff;
  font: 400 18px/30px system-ui, sans-serif; text-align: center; animation: gm-ring .5s ease-in-out 6 alternate; }
@keyframes gm-ring { from { transform: rotate(-14deg); } to { transform: rotate(14deg); } }
.gm-call b { display: block; color: #8ee07a; font-size: 12px; letter-spacing: .1em; text-transform: uppercase; margin-bottom: 2px; }
.gm-call small { display: block; margin-top: 6px; color: #ffcf6e; font: 700 13px/1.3 Inter, system-ui, sans-serif; }
body.cutscene .gm-call, body.cinematic .gm-call { display: none; }
/* phones and short screens: a small banner at the top, the caller and the job only (tap it to close) */
@media (max-height: 520px), (max-width: 700px), (pointer: coarse) {
  .gm-call { top: max(6px, env(safe-area-inset-top)); width: min(340px, 64vw); max-height: 30vh; overflow: hidden; padding: 6px 10px 6px 40px;
    font-size: 12px; line-height: 1.3; border-radius: 10px; }
  .gm-call::before { left: 9px; top: 7px; width: 22px; height: 22px; font-size: 13px; line-height: 22px; }
  .gm-call b { font-size: 10px; margin-bottom: 0; }
  .gm-call span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .gm-call small { margin-top: 3px; font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) { .gm-call::before { animation: none; } }
.gm-skip { position: fixed; right: 18px; top: calc(11vh + 12px); z-index: 63; padding: 7px 14px; border: 1px solid rgba(255,255,255,.5); border-radius: 999px;
  background: rgba(0,0,0,.45); color: #fff; font: 700 13px/1 Inter, system-ui, sans-serif; letter-spacing: .06em; cursor: pointer; display: none; }
body.cutscene .gm-skip { display: block; }
.gm-skip:hover, .gm-skip:focus-visible { background: rgba(255,79,163,.35); border-color: #ff4fa3; outline: none; }
.gm-skipjob { position: fixed; right: 18px; top: 128px; z-index: 31; padding: 9px 14px; min-height: 40px; border: 1px solid rgba(255,255,255,.45); border-radius: 999px;
  background: rgba(10,12,16,.7); color: #fff; font: 700 13px/1.1 Inter, system-ui, sans-serif; letter-spacing: .04em; cursor: pointer; touch-action: manipulation; pointer-events: auto; }
.gm-skipjob[hidden], body.cinematic .gm-skipjob, body.cutscene .gm-skipjob { display: none; }
.gm-skipjob:hover, .gm-skipjob:focus-visible, .gm-skipjob.sure { background: rgba(255,79,163,.45); border-color: #ff4fa3; outline: none; }
.gm-sub { position: fixed; left: 50%; bottom: 200px; transform: translateX(-50%); z-index: 30; max-width: 80vw; color: #fff; text-align: center;
  font: 600 16px/1.4 Inter, system-ui, sans-serif; text-shadow: 0 2px 6px rgba(0,0,0,.85); pointer-events: none; }
`;

export function createMissionSystem({ scene, controllerManager, mapSystem, cameraSystem = null, voices = null, cast = null, stkilda = null, interiors = null, casino = null, westgate = null }) {
  // the room a step is played in: room: 'casino' is Crown Casino's floor (js/casino.js), otherwise the Quiet Room (js/interiors.js)
  const roomOf = (s) => (s && s.room === 'casino' ? casino : interiors);
  const doorOf = (s) => (s && s.room === 'casino' ? 'CZ_DOOR' : 'QR_DOOR');
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const el = (cls, parent = document.body) => {
    const e = document.createElement('div');
    e.className = cls;
    parent.append(e);
    return e;
  };
  const elObjective = el('gm-objective');
  const elTimer = el('gm-timer');
  elTimer.hidden = true;
  const elMoney = el('gm-money');
  const elBig = el('gm-big');
  const elSub = el('gm-sub');
  const elCut = el('gm-cut');
  const elBlack = el('gm-black');
  // Skip, as in the intro: ends the cut scene that's playing
  const elSkip = document.createElement('button');
  elSkip.type = 'button';
  elSkip.className = 'gm-skip';
  elSkip.textContent = 'Skip \u25B8\u25B8';
  elSkip.addEventListener('click', (e) => { e.stopPropagation(); advanceCut(true); shots?.skip(); });
  document.body.append(elSkip);
  // Skip mission (GTA-style): on the job's HUD, and after two fails. Two taps (the second confirms). See skipJob().
  const elSkipJob = document.createElement('button');
  elSkipJob.type = 'button';
  elSkipJob.className = 'gm-skipjob';
  elSkipJob.hidden = true;
  let skipSure = 0;
  elSkipJob.addEventListener('click', (e) => {
    e.stopPropagation();
    if (skipSure > 0) { skipSure = 0; api.skipMission(); return; }
    skipSure = 4;
    paintSkipJob();
  });
  document.body.append(elSkipJob);
  const fails = {}; // fails per job this session (two fails offer the skip)
  const resume = {}; // the step a job was failed at: it picks up from the last `retry` step at or before it
  let skyWas = null; // the weather mode before a job set its own sky
  const skipTarget = () => (mission ? (mission.i === save.progress ? mission.i : -1) : (fails[save.progress] >= 2 && MISSIONS[save.progress] ? save.progress : -1));
  const small = window.matchMedia('(max-width: 620px), (max-height: 500px)');
  // the job box: full size when a step is new, one small line once it has been read (phones only: css/phone.css .calm)
  let boxKey = '', boxT = 0;
  function calmBox(dt) {
    const key = `${mission?.i}|${mission?.si}|${elObjective.dataset.job || ''}`;
    if (key !== boxKey) { boxKey = key; boxT = 0; elObjective.classList.remove('calm'); } else if ((boxT += dt) > 6 && boxT - dt <= 6) elObjective.classList.add('calm');
  }
  function paintSkipJob() {
    const i = skipTarget(), ok = i >= 0 && !cut && !choiceOpen && !cardUp && !(mission && mission.blackout);
    if (elSkipJob.hidden === ok) elSkipJob.hidden = !ok;
    if (!ok) { skipSure = 0; return; }
    const full = fails[i] >= 2, pay = Math.round(MISSIONS[i].reward * (full ? 1 : 0.5));
    const txt = small.matches ? (skipSure > 0 ? 'Tap again' : 'Skip \u25B8\u25B8') : skipSure > 0 ? `Tap again to skip (+$${pay.toLocaleString('en-AU')})` : full ? 'Skip mission' : 'Skip mission (half pay)';
    if (elSkipJob.textContent !== txt) elSkipJob.textContent = txt;
    elSkipJob.classList.toggle('sure', skipSure > 0);
  }
  const elCall = el('gm-call');
  elCall.addEventListener('click', () => elCall.classList.remove('on'));
  const elChoice = el('gm-choice');
  elChoice.hidden = true;
  const elChosen = el('gm-chosen');
  elChosen.hidden = true;
  // A pointer to the marker that matters (the next job, or the objective): over it when it's on screen, pinned to
  // the screen's edge and turned towards it when it isn't
  const elPointer = el('gm-pointer');
  const elPointerArrow = document.createElement('i');
  const elPointerText = document.createElement('span');
  elPointer.append(elPointerArrow, elPointerText);
  const _pv = new THREE.Vector3();
  function point(target, colour) {
    const cam = cameraSystem?.camera;
    if (!target || !cam) { elPointer.classList.remove('on'); return; }
    const p = playerPos();
    const d = Math.hypot(target.x - p.x, target.z - p.z);
    _pv.set(target.x, (target.y || 0) + 3, target.z).applyMatrix4(cam.matrixWorldInverse);
    const behind = _pv.z > 0; // camera space looks down -z
    _pv.set(target.x, (target.y || 0) + 3, target.z).project(cam);
    let nx = _pv.x, ny = _pv.y;
    if (behind) { nx = -nx; ny = -Math.abs(ny) - 1; }
    const W = window.innerWidth, H = window.innerHeight, M = 46;
    let sx = ((nx + 1) / 2) * W, sy = ((1 - ny) / 2) * H, angle = 0;
    const inside = !behind && sx > M && sx < W - M && sy > M + 60 && sy < H - M;
    if (!inside) {
      // pin to the edge, along the line from the centre of the screen
      const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
      const k = Math.min((W / 2 - M) / Math.max(1e-3, Math.abs(dx)), (H / 2 - M - 30) / Math.max(1e-3, Math.abs(dy)));
      sx = cx + dx * k; sy = cy + dy * k;
      angle = Math.atan2(dy, dx) * 180 / Math.PI - 90; // the arrow (pointing down at rest) turned towards the marker
    }
    elPointer.style.setProperty('--pc', colour);
    elPointer.style.left = `${sx}px`;
    elPointer.style.top = `${sy}px`;
    elPointerArrow.style.transform = `rotate(${angle}deg)`;
    elPointerText.textContent = d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
    elPointer.classList.add('on');
  }
  elCut.hidden = true;
  // New game: a toolbar button that asks first
  const tbAnchor = document.getElementById('btn-quality');
  if (tbAnchor) {
    const btn = document.createElement('button');
    btn.className = 'tool-btn';
    btn.type = 'button';
    btn.id = 'btn-new-game';
    btn.title = 'Start the story again from the beginning';
    const lab = document.createElement('span');
    lab.className = 'gfx-label';
    lab.textContent = 'New game';
    btn.append(lab);
    btn.addEventListener('click', () => {
      if (window.confirm('Start a new game? Your cash, progress and story choices will be wiped.')) api.newGame();
    });
    tbAnchor.before(btn);
  }

  // Save: cash and how far through the story
  // Save v2: { version: 2, money, progress, flags } (story choices in flags). A v1 save (money, progress) is carried
  // over; anything unreadable starts a new game.
  // (`story` 2 is this chain of eight jobs; a save from the older ten-job order keeps its cash and choices but starts the
  // new story from the top, since its progress counted different jobs)
  const clean = (s) => ({
    version: 2,
    story: 2,
    act3: 1,
    money: Number.isFinite(s?.money) ? s.money : 500,
    progress: s?.story === 2 && Number.isInteger(s?.progress) ? Math.max(0, Math.min(MISSIONS.length, s.progress)) : 0,
    flags: s && typeof s.flags === 'object' && s.flags && !Array.isArray(s.flags) ? s.flags : {},
    stashes: Array.isArray(s?.stashes) ? s.stashes.filter((k) => typeof k === 'string') : [], // hidden cash stashes found (js/stashes.js)
    done: Array.isArray(s?.done) ? s.done.filter((k) => typeof k === 'string') : [] // side stories passed (their ids)
  });
  const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const stored = read(SAVE_KEY) || read(SAVE_KEY_V1);
  let save = clean(stored);
  // a save from before Act III that is past B5 (side stories played early move `progress` on): back to C1. The side jobs it had
  // counted as passed stay passed (they are three places further down the list now)
  if (stored && !stored.act3 && save.progress > C1) {
    MISSIONS.forEach((m, i) => { if (m.open && i - ACT3 < save.progress && !save.done.includes(m.id)) save.done.push(m.id); });
    save.progress = C1;
  }
  // The job the pink marker and the phone point at: the furthest one reached (save.progress), or an earlier one picked in the Jobs
  // list to play again (which must never wind the saved progress back)
  let focus = null;
  // One job leads to the next in free roam too: passing (or failing, or skipping) one puts the player on the trail, where the
  // phone rings and the marker shows as in story mode, until they decline the call
  let trail = false;
  const onStory = () => (RAT && cur() >= TOTAL ? false : storyMode || (trail && !kidsMode())); // (?rat: never on to an old job)
  /** After job `def`: the next of its own side story, else the story's next job, else a side story not yet played */
  function leadOn(def) {
    const open = (m, i) => m.open && !m.retired && !isDone(i) && (!m.needs || isDone(MISSIONS.findIndex((x) => x.id === m.needs)));
    let i = def.open ? MISSIONS.findIndex((m, k) => m.needs === def.id && open(m, k)) : -1;
    if (i < 0 && save.progress >= MISSIONS.length) i = MISSIONS.findIndex(open);
    focus = i >= 0 ? i : null;
    trail = !def.retired && cur() < MISSIONS.length;
    called = -1; callT = 0;
  }
  // Story mode (off by default: free roam): when on, the phone rings, the pink marker and the "next job" line show, jobs chain
  // and walking into the pink marker starts one. Off, jobs start only from the Jobs list. Saved in localStorage; ?story forces it on, ?freeroam off.
  const STORY_KEY = 'gta-melbourne3d-storymode';
  let storyMode = false;
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('story')) { storyMode = true; localStorage.setItem(STORY_KEY, '1'); }
    else if (q.has('freeroam')) { storyMode = false; localStorage.removeItem(STORY_KEY); }
    else storyMode = localStorage.getItem(STORY_KEY) === '1';
    if (kidsMode()) storyMode = false; // (for now only: the saved choice stays)
  } catch { /* storage unavailable */ }
  // side stories: passed (S1 also by its flag, for saves from before `done`), and locked until the one before (`needs`) is
  const isDone = (i) => { const m = MISSIONS[i]; return !!m && (save.done.includes(m.id) || save.progress > i || (m.id === 'S1' && !!save.flags.little_g)); };
  const isLocked = (i) => { const n = MISSIONS[i]?.needs; return !!n && !isDone(MISSIONS.findIndex((m) => m.id === n)); };
  const markDone = (def) => {
    if (!def.open) return;
    if (!save.done.includes(def.id)) save.done.push(def.id);
    skipPlayed();
  };
  // (nothing already played is offered as next, and nothing retired: Big Kev's old chase)
  const skipPlayed = () => { while (MISSIONS[save.progress]?.retired || (MISSIONS[save.progress]?.open && isDone(save.progress))) save.progress++; };
  while (MISSIONS[save.progress]?.retired) save.progress++;
  const cur = () => (focus !== null && !MISSIONS[focus]?.retired && (focus < save.progress || MISSIONS[focus]?.open) ? focus : save.progress);
  let persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* storage unavailable */ } };
  persist();
  const showMoney = () => { elMoney.textContent = `$${save.money.toLocaleString('en-AU')}`; };
  showMoney();

  // Markers: a glowing ring with a beam of light (pink: a job to start, yellow: the objective)
  function makeMarker(colorHex) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicNodeMaterial({ color: colorHex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 140, 24, 1, true), mat); // tall enough to see over the buildings
    beam.position.y = 70;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 48), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.4;
    g.add(beam, ring);
    g.visible = false;
    g.renderOrder = 10;
    scene.add(g);
    return g;
  }
  const startMarker = makeMarker(0xff3d9a);
  const goalMarker = makeMarker(0xffd23f);
  const targetMarkers = Array.from({ length: 4 }, () => makeMarker(0xff2a2a));

  // --- Act I machinery: watchers with view cones, the tail, story actors, choices -----------------------------------
  // (solid to the traffic and to the player's parked cars, and it goes round what is in its way)
  const parkedBoxes = () => gameplay?.sportsBoxes?.() || [];
  const onRoad = (x, z) => !traffic?.network?.isRoadClear || traffic.network.isRoadClear(x, z, 0.3);
  const pursuer = createPursuer({ scene, controllerManager, traffic: () => traffic, overtake: true, solidCars: true, roadOk: onRoad, extraCars: parkedBoxes });
  const leader = createLeader({ scene, controllerManager, cast, traffic: () => traffic, parked: parkedBoxes });
  // the routes a job's lead can take: the ones found along the streets (js/story/routes.js) and the short ones written here
  // The kangaroo loose in the city (js/kangaroo-rampage.js), for a step with `roo` (js/zoo-escape.js): made when first wanted
  let roo = null, rooHits = 0, rooAt = -99, rooFlat = 0;
  // over Big Kev's head in the chase, instead of a beam (which hid him): a small arrow, bobbing
  const rooArrow = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.6, 4).rotateX(Math.PI), new THREE.MeshBasicNodeMaterial({ color: 0xff2a2a }));
  rooArrow.visible = false;
  scene.add(rooArrow);
  const onScreen = (q) => { const c = cameraSystem?.camera; if (!c) return false; _pv.set(q.x, q.y + 2, q.z).project(c); return _pv.z < 1 && Math.abs(_pv.x) < 0.9 && Math.abs(_pv.y) < 0.9; };
  function rooStart(m, r) {
    if (!roo) {
      roo = createRampage({ scene, controllerManager, trafficSystem: traffic, getAudio: () => window.__city?.audio });
      roo.on('hitPed', () => { rooFlat++; });
      roo.on('hitCar', ({ car }) => gameplay?.carFire?.hurt('traffic', car, 95)); // (two landings and it smokes, a third and it burns)
      roo.on('hitPlayer', ({ damage }) => {
        gameplay?.hurtPlayer?.(damage, roo.position.x, roo.position.z);
        window.__city?.cameraSystem?.shake?.(0.5);
      });
    }
    if (m.rooId !== undefined && m.si <= m.rooId) rooFlat = 0;
    m.rooId = m.si; rooHits = 0; rooAt = -99;
    let pts = r.route === 'RUN' ? runRoute() : ROO_ROUTES[r.route];
    if (roo.active && r.route !== 'RUN') { // on from where he is, not set down again
      const q = roo.position, far = pts.findIndex(([x, z], i) => i && Math.hypot(x - q.x, z - q.z) < Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]));
      pts = [[q.x, q.z], ...pts.slice(Math.max(0, far))];
    }
    roo.start({ pts, speed: r.speed, chase: !!r.chase });
    if (!r.chase) gameplay?.equip?.('dart');
  }
  /** The first leg of the chase: along the streets from the zoo to the top of Elizabeth Street, 30 m ahead of the ute */
  function runRoute() {
    const from = resolve({ place: 'ZOO_CAR' }), gps = mapSystem?.gps || (mapSystem ? (mapSystem.gps = createGps()) : createGps());
    const pts = gps.route(from.x, from.z, ...ROO_ROUTES.ELIZABETH[0])?.pts.map((q) => [q.x, q.z]) || [[from.x, from.z], ROO_ROUTES.ELIZABETH[0]];
    let gone = 0;
    while (pts.length > 2 && (gone += Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1])) < 30) pts.shift();
    return pts;
  }
  const CHASE = { lose: 150, warn: 95, hold: 9, catch: 32 };
  /** Left behind: the chase (not the job) again from the start, back in the ute outside the zoo */
  function retryChase(m) {
    const first = m.def.steps.findIndex((q) => q.roo?.chase), at = resolve({ place: 'ZOO_CAR' });
    m.blackout = true;
    elBlack.innerHTML = '<b>HE GAVE YOU THE SLIP</b><small>Back to the start of the chase</small>';
    elBlack.classList.add('on');
    roo?.stop();
    Promise.resolve(gameplay?.boardCar?.('strainger', at.x, at.z, m.def.begin.car.heading)).then(() => later(1.6, () => {
      if (mission !== m) return;
      elBlack.classList.remove('on'); m.blackout = false;
      m.si = first - 1; nextStep();
    }));
  }
  /** The ranger walks round to the passenger door and gets in; on once the player is at the wheel */
  function stepRide(m, s, dt) {
    const car = controllerManager.entities.car, inIt = gameplay?.sportsId === s.ride.car;
    const utePos = inIt ? { x: car.position.x, z: car.position.z, h: car.heading } : (() => { const c = resolve({ place: m.def.begin.car.place }); return { x: c.x, z: c.z, h: m.def.begin.car.heading }; })();
    const by = (out) => ({ x: utePos.x + Math.cos(utePos.h) * out, z: utePos.z - Math.sin(utePos.h) * out }); // (+: the passenger's side)
    const door = by(1.45), seat = by(0.42);
    const w = (m.rider ||= { ...giverSpot(m.def), sit: 0 });
    if (!w.in) {
      let anim = 'idle', speed = 0, heading = utePos.h - Math.PI / 2;
      const left = Math.hypot(door.x - w.x, door.z - w.z);
      // (close enough, stood still against the ute, or too long about it: in she gets)
      if (left > 0.9 && !w.sit && (w.still || 0) < 1.5 && (w.walked || 0) < 12) {
        speed = staging.walker(w, door.x, door.z, 1.7, dt);
        if (w.dir && speed > 0.2) heading = Math.atan2(w.dir.x, w.dir.z);
        anim = 'walk';
        w.walked = (w.walked || 0) + dt;
        w.still = speed < 0.2 && w.walked > 1 ? (w.still || 0) + dt : 0;
      } else {
        w.from ||= left > 1.6 ? door : { x: w.x, z: w.z }; // (stuck far off: straight to the door first)
        w.sit += dt; anim = 'sit'; heading = utePos.h;
        const k = Math.min(1, Math.max(0, (w.sit - 0.3) / 0.7));
        w.x = w.from.x + (seat.x - w.from.x) * k; w.z = w.from.z + (seat.z - w.from.z) * k;
      }
      if (w.sit > 1.1) { w.in = true; gameplay?.setPassenger?.(STORY_CAST[s.ride.who], s.ride.car); }
      cast?.setActor('ranger', STORY_CAST[s.ride.who], w.in ? null : { x: w.x, y: controllerManager.getGroundHeight(door.x, door.z, 'person'), z: w.z, heading, speed, ease: 7 }, anim);
    }
    if (inIt && !w.in) car.speed = 0; // (waits for her)
    goalMarker.visible = false;
    const obj = w.in ? s.text : inIt ? 'Kirra is getting in.' : s.text;
    if (elObjective.textContent !== obj) elObjective.textContent = obj;
    if (w.in && inIt) { cast?.setActor('ranger', null, null); nextStep(); }
  }
  /** A shot has hit it. Only the tranquilliser's darts count, one every couple of seconds, while it is on its feet */
  let rooTold = -99;
  function rooHit(weapon = 'dart') {
    const r = mission?.def.steps[mission.si]?.roo;
    if (r && roo?.active && weapon !== 'dart') {
      if (Math.abs(mission.stepT - rooTold) > 6) { rooTold = mission.stepT; sub('Kirra: Not with that! You will only make him angrier. Use the dart rifle: press 8.', 4); }
      return false;
    }
    if (!r || r.chase || !roo?.active || mission.stepT - rooAt < 1.6 || rooHits >= r.hits) return false;
    rooAt = mission.stepT; rooHits++;
    // (it sleeps at the third of the step's darts, or bolts when the step has had its share: js/zoo-escape.js)
    if (rooHits >= r.hits && !r.flee) { while (roo.health > 1) { if (!roo.damage(1)) roo.damage(1, true); } roo.damage(1, true); } else roo.damage(roo.health > 1 ? 1 : 0.01);
    return true;
  }
  const LEAD_ROUTES = { ...ROUTES,
    // Doors: Bianca's run, down King St's east footpath and along Collins St's north one to William St
    DOORS_RUN: [[-923, -203], [-923, -4], [-722, -4]], ...SIDE_ROUTES };
  if (cast) cast.preload([STORY_CAST.Davo]);
  // everyone a job's scenes want is fetched while it is the next one, so nobody appears late (or not at all) in the cut scene
  const preloaded = new Set();
  function preloadCast(def, i) {
    if (!cast || preloaded.has(i)) return;
    preloaded.add(i);
    const who = new Set([def.giver, ...(def.with || []), ...(def.cut || []).map((l) => l[0])]);
    for (const st of def.steps || []) {
      for (const a of st.actors || []) who.add(a.who);
      if (st.talk) { who.add(st.talk.who); for (const w of st.talk.with || []) who.add(w); for (const l of st.talk.lines || []) who.add(l[0]); }
      if (st.choice) who.add(st.choice.who);
    }
    cast.preload([...who].map((n) => STORY_CAST[n]));
  }
  // the rest of the cast standing with the giver in a cut scene (a job's `with`), put away when it ends
  let cutExtras = new Set();
  function hideCutExtras() { for (const k of cutExtras) cast?.setActor(k, null, null); cutExtras = new Set(); }
  const flagsMatch = (when) => !when || Object.entries(when).every(([k, v]) => (save.flags[k] ?? false) === v);
  const D2R = Math.PI / 180;
  // a watcher's view cone on the ground: a fan of `fov` degrees out to `range` metres, facing +z (turned by heading)
  const coneMat = new THREE.MeshBasicNodeMaterial({ color: 0xff3030, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  const cones = new Map();
  function cone(key, fov, range) {
    if (cones.has(key)) return cones.get(key);
    const n = 24, pos = [0, 0, 0];
    for (let i = 0; i <= n; i++) {
      const a = (-fov / 2 + (fov * i) / n) * D2R;
      pos.push(Math.sin(a) * range, 0, Math.cos(a) * range);
    }
    const idx = [];
    for (let i = 1; i <= n; i++) idx.push(0, i, i + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, coneMat.clone());
    mesh.renderOrder = 9;
    mesh.visible = false;
    scene.add(mesh);
    cones.set(key, mesh);
    return mesh;
  }
  let shownActors = new Set();
  // the actors a step wants this frame (watchers, Davo), the rest put away
  function showActors(list) {
    const want = new Set(list.map((a) => a.key));
    for (const k of shownActors) if (!want.has(k)) cast?.setActor(k, null, null);
    for (const a of list) cast?.setActor(a.key, a.id, a.pose, a.anim);
    shownActors = want;
  }
  // where a watcher stands and looks now (sweeping, or walking its patrol and pausing at each end)
  function watcherPose(w, m) {
    const st = (m.watchState ||= {});
    const ws = (st[w.key] ||= { t: 0, leg: 0, pause: 0, x: 0, z: 0 });
    if (w.patrol) {
      const a = resolve(w.patrol[ws.leg % 2]), b = resolve(w.patrol[(ws.leg + 1) % 2]);
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (!ws.started) { ws.started = true; ws.x = a.x; ws.z = a.z; }
      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      if (ws.pause > 0) {
        // at the end of the leg: a look back the way it came (turning round over ~0.8 s), then on
        ws.want = heading + Math.PI + Math.sin(ws.pause * 1.6) * 0.9;
        return { x: ws.x, z: ws.z, heading: ws.h ?? (ws.h = ws.want), anim: 'look' };
      }
      ws.want = heading;
      return { x: ws.x, z: ws.z, heading: ws.h ?? (ws.h = ws.want), anim: 'walk', a, b, L };
    }
    const at = resolve(w.at);
    return { x: at.x, z: at.z, heading: w.heading + (w.sweep || 0) * D2R * Math.sin((ws.t / (w.period || 6)) * Math.PI * 2), anim: 'look' };
  }
  function stepWatchers(w, m, dt) {
    const ws = m.watchState[w.key];
    ws.t += dt;
    if (!w.patrol) return;
    if (ws.h !== undefined) { const d = Math.atan2(Math.sin(ws.want - ws.h), Math.cos(ws.want - ws.h)); ws.h += Math.max(-4 * dt, Math.min(4 * dt, d)); } // never more than 4 rad/s round
    if (ws.pause > 0) { ws.pause -= dt; if (ws.pause <= 0) ws.leg++; return; }
    const a = resolve(w.patrol[ws.leg % 2]), b = resolve(w.patrol[(ws.leg + 1) % 2]);
    const dx = b.x - ws.x, dz = b.z - ws.z, d = Math.hypot(dx, dz);
    const step = (w.speed || 1.3) * dt;
    if (d <= step) { ws.x = b.x; ws.z = b.z; ws.pause = 2.5; } else { ws.x += (dx / d) * step; ws.z += (dz / d) * step; }
    void a;
  }
  function hideWatchers() { for (const c of cones.values()) c.visible = false; }
  /** No menu (the default): they ask, the player gives the first answer they can pay for, and the story goes on */
  function playChoice(c, onPick) {
    const m = mission, cheapest = Math.min(...c.options.map((o) => o.cost || 0));
    const first = c.options.find((o) => !(o.cost > save.money)) || c.options.find((o) => (o.cost || 0) === cheapest);
    const pick = (i) => {
      const o = i === undefined ? first : c.options[i];
      if (!open || choiceOpen !== open || !o) return;
      choiceOpen = null;
      if (document.body.classList.contains('choosing')) document.body.classList.remove('cinematic', 'choosing');
      onPick(o);
    };
    const open = choiceOpen = { def: c, pick };
    if (held) document.body.classList.add('cinematic', 'choosing');
    const long = (said, text) => (said ? said.duration * (said.speech ? 1.2 : 1) : text.length / 14) + 0.4;
    const ask = long(voices?.sayText(c.text, { subtitle: false, who: c.who }), c.text);
    sub(`${c.who}: ${c.text}`, ask);
    later(ask, () => {
      if (mission !== m || choiceOpen !== open) return;
      const say = long(voices?.sayText(first.label, { subtitle: false, who: 'You' }), first.label);
      sub(`You: ${first.label}`, say);
      later(say, () => { if (mission === m) pick(); });
    });
  }
  // the choice panel (the "Story choices" option): buttons, or keys 1-3
  let choiceOpen = null; // { def, pick(i) }
  function openChoice(c, onPick) {
    if (!settings.get('storyChoices')) return playChoice(c, onPick);
    const d = describeChoice(c), n = c.options.length;
    elChoice.innerHTML = '';
    elChoice.scrollTop = 0;
    const b = document.createElement('b');
    b.textContent = `${d.who} is asking you`;
    const q = document.createElement('div');
    q.className = 'gm-ask';
    q.textContent = d.ask || c.text;
    const said = document.createElement('div');
    said.className = 'gm-said';
    said.textContent = `“${c.text}”`;
    elChoice.append(b, q);
    if (d.ask) elChoice.append(said);
    const pick = (i) => {
      if (!choiceOpen || !c.options[i]) return;
      if (c.options[i].cost > save.money && (c.options[i].cost || 0) !== Math.min(...c.options.map((o) => o.cost || 0))) return;
      choiceOpen = null;
      elChoice.hidden = true;
      if (document.body.classList.contains('choosing')) document.body.classList.remove('cinematic', 'choosing');
      showChosen(c.options[i], d.notes[i], i);
      onPick(c.options[i]);
    };
    // an option that costs more than the player has can't be picked (the cheapest always can: it takes what there is)
    const cheapest = Math.min(...c.options.map((o) => o.cost || 0));
    const can = (o) => !(o.cost > save.money) || (o.cost || 0) === cheapest;
    const dollars = (v) => `$${v.toLocaleString('en-AU')}`;
    c.options.forEach((o, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const k = document.createElement('i');
      k.textContent = String(i + 1);
      const main = document.createElement('span');
      const lab = document.createElement('strong');
      lab.textContent = o.label;
      main.append(lab);
      const note = document.createElement('small');
      const cost = !o.cost ? '' : !can(o) ? `Needs ${dollars(o.cost)} (you have ${dollars(save.money)}). `
        : o.cost > save.money ? `Costs ${dollars(o.cost)}: you only have ${dollars(save.money)}, so it takes that. ` : `Costs ${dollars(o.cost)}. `;
      note.textContent = `${cost}${d.notes[i] || ''}`.trim();
      if (note.textContent) main.append(note);
      btn.append(k, main);
      btn.disabled = !can(o);
      if (btn.disabled) btn.style.opacity = '0.45';
      btn.addEventListener('click', () => pick(i));
      elChoice.append(btn);
    });
    const hint = document.createElement('div');
    hint.className = 'gm-hint';
    hint.textContent = `Pick one: press ${n > 1 ? `1–${n}` : '1'} or tap it. It is saved and you can’t change it later.`;
    elChoice.append(hint);
    elChoice.hidden = false;
    choiceOpen = { def: c, pick };
    if (held) document.body.classList.add('cinematic', 'choosing');
    voices?.sayText(c.text, { subtitle: false, who: c.who });
  }
  // a short confirmation of what was just chosen
  let chosenT = 0;
  function showChosen(o, note, i) {
    elChosen.textContent = '';
    const t = document.createElement('b');
    t.textContent = `✓ You chose ${i + 1}: ${o.label}`;
    elChosen.append(t);
    if (note) { const s2 = document.createElement('span'); s2.textContent = note; elChosen.append(s2); }
    elChosen.hidden = false;
    clearTimeout(chosenT);
    chosenT = setTimeout(() => { elChosen.hidden = true; }, 6000);
  }
  window.addEventListener('keydown', (e) => {
    if (!choiceOpen) return;
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (i >= 0 && i < choiceOpen.def.options.length) { e.preventDefault(); e.stopPropagation(); choiceOpen.pick(i); }
  }, true);
  // a step's `run` (js/story/breakout.js): what it may use
  const runCtx = () => ({ scene, controllerManager, cameraSystem, cast, voices, gameplay, sub, cutting: () => cut,
    cut: (lines, done) => showCut(lines, done, { own: true }) });
  // everything a job set out in the world, put away (on a pass, a fail or a restart)
  function cleanup() {
    mission?.def.steps[mission.si]?.run?.stop();
    casino?.setAlarm(false);
    shots?.stop();
    ally.stop();
    mission?.def.tidy?.();
    if (skyWas !== null) { window.__city?.weather?.set(skyWas, { persist: false }); skyWas = null; }
    if (cut) { // a conversation still playing (the job was left from the Jobs list)
      cut = null;
      elCut.hidden = true;
      document.body.classList.remove('cinematic', 'cutscene');
      cast?.setPlayerAction(null);
      voices?.stopStory();
    }
    gameplay?.combat?.clear();
    pursuer.stop();
    leader.stop();
    roo?.stop();
    gameplay?.setPassenger?.(null); cast?.setActor('ranger', null, null);
    controllerManager.missionBoost = 1;
    hideWatchers();
    showActors([]);
    hideCutExtras();
    if (choiceOpen) { choiceOpen = null; elChoice.hidden = true; }
    held = null;
    if (document.body.classList.contains('choosing')) document.body.classList.remove('cinematic', 'choosing');
    elBlack.classList.remove('on');
  }

  // the player's game (js/gameplay.js) and the traffic (people, cars), attached once they exist
  let gameplay = null, traffic = null;
  // filmed scenes from data (a step's `shots`: js/story/shots.js)
  const shots = cast ? createShots({ scene, cast, cameraSystem, controllerManager, voices, resolve: (at) => resolve(at), peds: () => traffic?.peds }) : null;
  const counters = { talk: 0, rob: 0 };
  const placeMarker = (m, p, r) => {
    // on whatever is underfoot there: the footpath, a park's lawn, a bridge, St Kilda Pier, Arbory Afloat's deck (p.y: a place
    // inside the Quiet Room, js/interiors.js, or a footpath spot)
    m.position.set(p.x, (p.y ?? controllerManager.getGroundHeight(p.x, p.z, 'person')) + 0.2, p.z);
    m.scale.set(r, 1, r);
    m.visible = true;
  };

  // Where a job's giver stands: on the footpath nearest the job's marker (not out in the road)
  const giverCache = new Map();
  const giverSpot = (def) => kerbSpot(def.giverAt || def.start); // (giverAt: where the giver stands, when it isn't the marker)
  // the footpath nearest a place (where someone stands waiting: a job's giver, Davo at his pickup)
  function kerbSpot(at) {
    if (giverCache.has(at)) return giverCache.get(at);
    const q = resolve(at);
    const best = q.y !== undefined ? q : footpathNear(q); // (a place with its own height, a deck or a room, is used as it is)
    giverCache.set(at, best);
    return best;
  }
  function footpathNear(st) {
    const gy = (x, z) => controllerManager.getGroundHeight(x, z, 'person');
    let best = { x: st.x, y: gy(st.x, st.z), z: st.z };
    if (!blockAt(st.x, st.z)) {
      search: for (let r = 2; r <= 24; r += 1.5) {
        for (let a = 0; a < 16; a++) {
          const x = st.x + Math.cos((a / 16) * Math.PI * 2) * r, z = st.z + Math.sin((a / 16) * Math.PI * 2) * r;
          const b = blockAt(x, z);
          if (b && !(b.park > 0.6)) { best = { x, y: gy(x, z), z }; break search; }
        }
      }
    } else best.y = gy(st.x, st.z);
    return best;
  }

  const placeCache = new Map();
  function resolve(at) {
    if (placeCache.has(at)) return placeCache.get(at);
    let p = null;
    if (at.grid) {
      const st = ALL_STREETS.find((s) => s.name === at.grid[0]), av = ALL_AVENUES.find((a) => a.name === at.grid[1]);
      if (st && av) p = { x: av.x, z: st.z };
    } else if (at.cross) {
      const A = ROADS.filter((r) => r.raw === at.cross[0]), B = ROADS.filter((r) => r.raw === at.cross[1]);
      let best = Infinity;
      for (const r of A) for (const a of r.pts) for (const q of B) for (const b of q.pts) {
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < best) { best = d; p = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; }
      }
    } else if (at.cafe) {
      p = stkilda ? stkilda.marker() : { x: -985, z: 5470 };
    } else if (at.pier) {
      p = stkilda ? stkilda.pierEnd : { x: -1872, z: 5160 };
    } else if (typeof at.circuit === 'number') {
      // a point round the Albert Park Grand Prix circuit, moved `off` metres in towards the middle (a start marker
      // beside the track rather than on the racing line)
      p = circuitPoint(at.circuit);
      if (at.off) {
        const nx = -Math.cos(p.heading), nz = Math.sin(p.heading); // across the track, to the inside (it runs clockwise)
        p = { x: p.x + nx * at.off, z: p.z + nz * at.off };
      }
    } else if (at.road) {
      const pts = ROADS.filter((r) => r.raw === at.road).flatMap((r) => r.pts);
      if (pts.length) p = pts[pts.length >> 1];
    } else if (at.place) {
      const q = PLACES[at.place];
      if (q) p = q.y === undefined ? { x: q.x, z: q.z } : { x: q.x, z: q.z, y: q.y };
    } else if (typeof at.x === 'number') p = at;
    if (!p) { console.warn('[missions] no such place', at); p = { x: 0, z: 0 }; }
    if (at.kerb) p = footpathNear(p);
    placeCache.set(at, p);
    return p;
  }
  // 'lead': beside whoever the job has you chasing, wherever they stopped
  const spotOf = (at, off = [0, 0]) => (at === 'roo' && roo ? { x: roo.position.x + off[0], z: roo.position.z + off[1] } : at === 'lead' ? { x: leader.position.x + off[0], z: leader.position.z + off[1] } : resolve(at));
  const playerPos = () => controllerManager.getActiveEntity().position;
  function isPlainDrive() {
      const s = mission && mission.si >= 0 ? mission.def.steps[mission.si] : null;
      return !!(s && s.at && !s.foot && !s.lead && !s.roo && !s.ride && !s.evade && !s.watch && !s.targets && !s.inside && !s.time && !s.talk && !s.choice && !(mission.timer > 0));
  }
  const driving = () => controllerManager.activeMode === 'car';

  const staging = createStaging({ controllerManager, combat: () => gameplay?.combat });
  const ally = createAlly({ controllerManager, cast, gameplay: () => gameplay }); // (a step's `ally`: js/story/ally.js)
  let held = null; // the people of a talk that has just ended, kept in place (and in the picture) for the choice that follows it
  let mission = null; // { def, i, si, timer, data }
  let redo = null; // (?rat: the checkpoint a failed step goes back to)
  // seconds from one line being said to the next one starting (a little longer after a question)
  const lineGap = (text) => (/\?["')]*\s*$/.test(text) ? 0.5 : 0.25);
  // Timed lines (a ride, a step's `lines`) are said one at a time, in turn: a line never starts over the one before
  // (it waits for it to end), and when a DIFFERENT person answers it starts a breath (lineGap) after the last ended
  // even if its authored time is later (up to CHAIN_PULL seconds away), so back-and-forth flows.
  const CHAIN_PULL = 10;
  const nowS = () => performance.now() / 1000;
  const chain = { busy: false, hard: 0, endedAt: -1, who: null, text: '' };
  function chainSay(who, text) {
    chain.busy = true; chain.endedAt = -1; chain.who = who; chain.text = text;
    const said = voices?.sayText(text, { subtitle: false, who, onEnd: () => { if (chain.text === text) { chain.busy = false; chain.endedAt = nowS(); } } });
    if (said) chain.hard = nowS() + said.duration * 1.5 + 1.5; else chain.busy = false;
    return said;
  }
  /** May the next timed line, by `who`, start now? (`ahead`: seconds until its authored time, <= 0 when it is due) */
  function chainOpen(who, ahead) {
    if (chain.busy && nowS() < chain.hard) return false;
    chain.busy = false;
    const since = chain.endedAt >= 0 ? nowS() - chain.endedAt : 1e9;
    if (since < 0.2) return false;
    if (ahead <= 0) return true;
    return chain.who !== null && chain.who !== who && chain.endedAt >= 0 && ahead <= CHAIN_PULL && since >= lineGap(chain.text);
  }
  let cut = null; // { lines, k, done }
  let bigT = 0, subT = 0;
  // Delays on game time, not the wall clock: they hold while the tab is hidden and stretch when the game runs slowly
  const timers = []; // { t, fn }
  const later = (secs, fn) => timers.push({ t: secs, fn });
  let lastCard = null; // what the last chapter card showed (for scripted checks)

  function big(text, color, secs, small = '') {
    elBig.innerHTML = '';
    elBig.textContent = text;
    elBig.style.color = color;
    if (small) {
      const s = document.createElement('small');
      s.textContent = small;
      elBig.append(s);
    }
    elBig.style.opacity = '1';
    bigT = secs;
    if (RAT) document.body.classList.add('gm-titling');
  }
  let calling = false; // (?rat: the phone is ringing or in use: the caller's words stand alone)
  function sub(text, secs = 4, theCall = false) {
    if (calling && !theCall) return;
    text = String(text).replace(/^([\w ]+): "(.*)"$/, '$1: $2'); // (no quote marks round a said line)
    if (cut) return; // (never over a cut scene's own lines)
    elSub.textContent = text;
    subT = secs;
  }
  // The body language of a cut-scene line (an optional third entry in the line overrides it): anger at the war and
  // the betrayals, Vince sure of himself, Kaz cool, the player's questions with a shrug
  function moodOf(who, text, given) {
    if (given) return given;
    const t = text.toLowerCase();
    if (who === 'You') return /\?$/.test(text.trim()) ? 'shrug' : 'talk_cool';
    if (/war|torched|burnt|raided|singing|dog|bullet|gone now|loud|forgot/.test(t)) return 'talk_angry';
    if (/!|go\.|don't keep|bring it home|whose town/.test(t)) return 'talk_excited';
    return who === 'Kaz' ? 'talk_cool' : 'talk_assured';
  }
  // A job's cut scene is played out between the player and the giver (Vince or Kaz): letterbox bars, the player walks
  // up to the giver (on foot), and the camera cuts over the shoulder of whoever is listening to whoever is speaking
  function showCut(lines, done, opts = null) {
    held = null;
    hideCutExtras(); // (a talk that follows a choice: the last talk's people are still standing, and this one places its own)
    cut = { lines, k: 0, done, giver: null, scene: !opts && !!mission?.def?.scene, step: !!opts, who: opts?.who ?? mission?.def?.giver, spots: {} };
    cut.film = cut.scene && mission.def.scene === 'westgate';
    const def = mission?.def;
    if (opts?.own) { cut.own = true; } // (the step's own `run` places the people and films it)
    else if (opts?.frame && cast) { // (a set shot: the player stands on the west of them, the camera north of both, looking south)
      const q = spotOf(opts.at), gy = (x, z) => controllerManager.getGroundHeight(x, z, 'person');
      cut.giver = { x: q.x, y: gy(q.x, q.z), z: q.z };
      cut.frame = true;
      const person = controllerManager.entities.person;
      person.position.set(q.x - 1.8, gy(q.x - 1.8, q.z), q.z);
      person.heading = Math.PI / 2; person.speed = 0;
    } else if (def && cast && !cut.scene) {
      let at = giverSpot(def);
      if (opts?.at) { let off = [1.6, 1.0];
        if (opts.at === 'roo' && roo) { // (well clear of him, on the player's side: he fills the picture)
          const e = controllerManager.entities[controllerManager.activeMode].position, dx = e.x - roo.position.x, dz = e.z - roo.position.z, L = Math.hypot(dx, dz);
          off = L > 0.5 ? [dx / L * 8, dz / L * 8] : [8, 0];
        }
        const q = spotOf(opts.at, off); at = { x: q.x, y: q.y ?? controllerManager.getGroundHeight(q.x, q.z, 'person'), z: q.z }; }
      cut.giver = at;
      // driven into the marker: the car stops where it is and you get out to talk (not when they're only on the phone, far off)
      let carAt = null;
      if (controllerManager.activeMode === 'car' || controllerManager.activeMode === 'cyclist') {
        const p0 = playerPos();
        if (Math.hypot(p0.x - at.x, p0.z - at.z) < 40) { carAt = { x: p0.x, z: p0.z }; gameplay?.leaveCarNow?.(); }
      }
      const person = controllerManager.entities.person;
      if (controllerManager.activeMode === 'person') {
        // stand 1.7 m in front of the giver, facing them (out of a car: off to its side, so it isn't in the shot)
        const p = playerPos();
        let from = { x: p.x, z: p.z };
        if (carAt) from = { x: at.x - (carAt.z - at.z), z: at.z + (carAt.x - at.x) };
        const who = opts ? opts.with || [] : def.with || [];
        const S = staging.stand(at, from, who.length); // (nobody in a car or a wall, and room for the camera: js/staging.js)
        const gy = (q) => (at.y !== undefined && at.y > 1000 ? at.y : controllerManager.getGroundHeight(q.x, q.z, 'person'));
        at = cut.giver = { x: S.at.x, y: gy(S.at), z: S.at.z };
        person.position.set(S.me.x, at.y > 1000 ? at.y : gy(S.me) ?? person.position.y, S.me.z);
        person.heading = Math.atan2(at.x - person.position.x, at.z - person.position.z);
        person.speed = 0;
        who.forEach((w, n) => { const q = S.spots[n]; cut.spots[w] = { x: q.x, y: gy(q), z: q.z }; });
      } else {
        // (in a car still: only on the phone) the others in the scene stand either side of the giver, turned to the player
        const p = playerPos(), d = Math.hypot(p.x - at.x, p.z - at.z) || 1, fx = (p.x - at.x) / d, fz = (p.z - at.z) / d;
        (opts ? opts.with || [] : def.with || []).forEach((who, n) => {
          const side = (n % 2 ? -1 : 1) * (1.15 + 0.5 * (n >> 1));
          const x = at.x - fz * side - fx * 0.25, z = at.z + fx * side - fz * 0.25;
          cut.spots[who] = { x, y: controllerManager.getGroundHeight(x, z, 'person'), z };
        });
      }
    }
    document.body.classList.add('cinematic', 'cutscene');
    // nobody talks over the scene: whatever was being said (the call, the passenger, a line on the street) stops, and
    // its subtitle goes
    voices?.stopStory();
    subT = 0; elSub.textContent = '';
    elCall.classList.remove('on'); phone.cancel(); talking = 0; afterCall = '';
    renderCut();
  }
  // who does what on the current line: the speaker in their mood, the listener listening (a nod on the last line)
  function cutActions() {
    const [who, text, given] = cut.lines[cut.k];
    const last = cut.k === cut.lines.length - 1;
    const mood = moodOf(who, text, given);
    if (who === 'You') return { player: mood, giver: /\?$/.test(text.trim()) ? 'listen' : 'nod' };
    if (cut.spots[who]) return { player: 'listen', giver: 'listen', extra: who, mood }; // one of the others speaks
    return { player: last ? 'nod' : 'listen', giver: who === cut.who || !cut.step && !Object.keys(cut.spots).length ? mood : 'listen' };
  }
  // The camera for the line being spoken (called after the follow camera each frame; see main.js)
  const _eye = new THREE.Vector3(), _look = new THREE.Vector3();
  function applyCamera(dt) {
    if (!bridge.active) { const r = sceneCamera(dt); bridge.camera(); return r; } // (it remembers where the camera was)
    const r = bridge.phase === 'out' ? sceneCamera(dt) : false;
    return bridge.camera() || r;
  }
  function sceneCamera(dt) {
    { const run = mission?.def.steps[mission.si]?.run; if (run && !mission.blackout && run.camera(cut)) { if (cut) controllerManager.resetInput(); return true; } }
    if (shots?.active) return shots.camera(dt);
    if (cut && cut.scene && cut.film && cameraSystem) { // (Little G's drive)
      controllerManager.resetInput();
      const [who, text] = cut.lines[cut.k];
      return westgate.camera(cut.k, cut.lines[cut.k], dt, { k: cut.k, speaker: who, addressee: who === 'You' ? 'Little G' : 'You', mood: moodOf(who, text), question: /\?\s*$/.test(text),
        lineT: cut.lineT || 0, left: cut.ended ? 0 : Math.max(0, (cut.dur || 3) - (cut.lineT || 0)) });
    }
    if (cut && cut.scene && stkilda && cameraSystem) {
      controllerManager.resetInput();
      const shot = stkilda.camera(cut.k, cut.lines[cut.k][0], dt);
      if (!shot) return false;
      const cam = cameraSystem.camera;
      cameraSystem.currentPos.copy(shot.eye);
      cameraSystem.currentLookAt.copy(shot.look);
      cam.position.copy(shot.eye);
      cam.lookAt(shot.look);
      cam.updateMatrixWorld();
      return true;
    }
    if (!cut && held && choiceOpen && cameraSystem) return choiceCamera(dt);
    if (!cut || !cut.giver || !cameraSystem) return false;
    controllerManager.resetInput();
    const me = controllerManager.getActiveEntity().position;
    const onFoot = controllerManager.activeMode === 'person';
    const [who] = cut.lines[cut.k];
    if (cut.frame) { // over the listener's shoulder from the north, tipped up a little for what is behind
      const g = cut.giver, to = who === 'You' ? me : g, from = who === 'You' ? g : me, cam = cameraSystem.camera;
      if (cut.cutTo !== cut.k) { cut.cutTo = cut.k; cut.t0 = cut.lineT || 0; }
      const back = 2.7 + Math.min(0.25, (cut.lineT || 0) * 0.03); // (a slow pull back)
      const mid = (me.x + g.x) / 2;
      // (Davo's lines over your shoulder; yours as the two of you, so that the Shrine stays behind)
      if (who === 'You') { _eye.set(mid + 0.25, g.y + 1.5, g.z - back - 0.5); _look.set(mid, g.y + 1.35, g.z); }
      else { _eye.set(from.x + (from.x - to.x) * 0.3, g.y + 1.5, from.z - back); _look.set(to.x * 0.7 + from.x * 0.3, g.y + 1.35, to.z); }
      cameraSystem.currentPos.copy(_eye); cameraSystem.currentLookAt.copy(_look);
      cam.position.copy(_eye); cam.lookAt(_look); cam.updateMatrixWorld();
      return true;
    }
    const g = cut.spots[who] || cut.giver; // whoever is speaking (the giver, or one of the others)
    const youSpeak = who === 'You';
    // from the listener's side, past their shoulder, looking at the speaker's face; the other shoulder, side on or close up when a car
    // or a wall is in the way (js/staging.js). The first line of a scene shows them both
    const from = youSpeak ? g : me, to = youSpeak ? me : g;
    const headTo = (youSpeak ? (onFoot ? me.y : me.y + 0.2) : (g.y ?? 0)) + 1.62;
    if (cut.cutTo !== cut.k) cut.at = Math.hypot(to.x - from.x, to.z - from.z) > 6 || (g.y ?? 0) > 1000 ? { plain: true } : staging.eye(from, to, cut.k === 0 ? 'side' : null);
    const q = cut.at, wide = q.kind === 'side';
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
    const fx = dx / d, fz = dz / d, rx = -fz, rz = fx;
    if (q.plain) _eye.set(from.x - fx * 0.9 + rx * 0.55, headTo + 0.12, from.z - fz * 0.9 + rz * 0.55); // (far apart, or in a room)
    else _eye.set(q.x, headTo + q.h, q.z);
    _look.set(wide ? to.x * 0.6 + from.x * 0.4 : to.x, headTo - (wide ? 0.2 : 0.05), wide ? to.z * 0.6 + from.z * 0.4 : to.z);
    const cam = cameraSystem.camera;
    // a straight cut on each new line, then a slow push in (the shot keeps its own state: the follow camera would
    // pull it back every frame)
    if (cut.cutTo !== cut.k) {
      cut.cutTo = cut.k;
      cut.eye = _eye.clone(); if (q.kind !== 'side' && q.kind !== 'close') cut.eye.addScaledVector(new THREE.Vector3(fx, 0, fz), -0.15);
      cut.look = _look.clone();
    }
    cut.eye.lerp(_eye, Math.min(1, dt * 0.6));
    cut.look.lerp(_look, Math.min(1, dt * 3));
    cameraSystem.currentPos.copy(cut.eye);
    cameraSystem.currentLookAt.copy(cut.look);
    cam.position.copy(cut.eye);
    cam.lookAt(cut.look);
    cam.updateMatrixWorld();
    return true;
  }
  // While a choice is up after a talk: whoever is asking, and the player, held in the part of the picture over the panel
  function choiceCamera(dt) {
    controllerManager.resetInput();
    const me = controllerManager.getActiveEntity().position, g = held.giver, cam = cameraSystem.camera;
    held.shot ||= held.frame ? { x: g.x - 1.4, z: g.z - 3 } : staging.eye(me, g);
    const head = (g.y ?? 0) + 1.55, tan = Math.tan((cam.fov * Math.PI) / 360);
    const box = elChoice.getBoundingClientRect(), sideOn = box.left > innerWidth * 0.4; // (a wide screen: the panel stands on the right, the people on the left)
    const free = sideOn ? 1 : Math.max(0.16, Math.min(1, box.top / Math.max(1, innerHeight))); // how much of the picture is over the panel
    const back = 0.5 + Math.max(0, 0.6 - free) * 1.6, ex = held.shot.x, ez = held.shot.z, dx = ex - g.x, dz = ez - g.z, l = Math.hypot(dx, dz) || 1;
    const A = staging.around(ex, ez, 5), far = A.clear(ex + (dx / l) * back, ez + (dz / l) * back, 0.3) ? back : 0;
    _eye.set(ex + (dx / l) * far, head + 0.15, ez + (dz / l) * far);
    const dist = l + far, up = 1 - free; // (the head goes to the middle of what is free)
    const over = sideOn ? (1 - box.left / innerWidth) * tan * cam.aspect * dist : 0; // (to the right of him, so that he stands in the middle of the free part)
    _look.set(g.x + (dz / l) * over, head - 0.15 - up * tan * dist, g.z - (dx / l) * over);
    cameraSystem.currentPos.copy(_eye); cameraSystem.currentLookAt.copy(_look);
    cam.position.copy(_eye); cam.lookAt(_look); cam.updateMatrixWorld();
    return true;
  }
  function renderCut() {
    const [who, line] = cut.lines[cut.k];
    elCut.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = who;
    const t = document.createElement('span');
    t.textContent = line;
    const hint = document.createElement('i');
    hint.textContent = 'Plays by itself · Enter: next line · Esc or Skip: skip';
    elCut.append(b, t, hint);
    elCut.hidden = false;
    // the line spoken (a recording, or the browser's voice; the panel already shows the words). The scene plays itself:
    // the next line follows once this one has been said (Enter or a click still moves it on sooner)
    // The next line follows as soon as this one has really ended (the clip's `ended`, or the browser voice's `end`) plus a
    // short breath (GAP; longer after a question). `auto` is only the fallback if no end is ever reported.
    const mine = cut, k = cut.k, hold = cut.film ? westgate.hold(k) : 0; // (a filmed line stays up as long as what it shows takes)
    cut.lineT = 0; cut.dur = 0; cut.ended = false;
    voices?.preload?.(cut.lines.slice(k, k + 3).map((l) => l[1]));
    const said = voices?.sayText(line, { subtitle: false, who, onEnd: (ok) => {
      if (!ok || cut !== mine || cut.k !== k) return;
      cut.ended = true;
      cut.auto = 1e9; // (the timer below moves it on, not the frame count)
      setTimeout(() => { if (cut === mine && cut.k === k) advanceCut(); }, Math.max(lineGap(line), hold - (mine.lineT || 0)) * 1000);
    } });
    cut.dur = said ? said.duration : 0.8 + line.length / 14 - 1;
    cut.auto = said ? said.duration * (said.speech ? 1.4 : 1) + 1.2 : 0.8 + line.length / 14; // (no voice at all: time to read it)
    cut.auto = Math.max(cut.auto, hold);
  }
  function advanceCut(skip = false) {
    if (!cut) return;
    cut.k++;
    if (skip || cut.k >= cut.lines.length) {
      const done = cut.done, cut0 = cut;
      cut = null;
      held = cut0.step && cut0.giver && mission?.def.steps[mission.si + 1]?.choice ? cut0 : null;
      elCut.hidden = true;
      document.body.classList.remove('cinematic', 'cutscene');
      cast?.setPlayerAction(null);
      if (cut0.film) westgate.end(); else if (cut0.scene) stkilda?.standUp();
      voices?.stopStory();
      done();
    } else renderCut();
  }
  elCut.addEventListener('click', () => advanceCut());
  window.addEventListener('keydown', (e) => {
    if (!cut) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); advanceCut(); }
    if (e.code === 'Escape') { e.preventDefault(); advanceCut(true); }
  });

  // A job whose opening is filmed somewhere else (def.film, js/westgate-scene.js): a black card while it is built, the scene, a second card
  // while the player is set down where the job goes on, its car waiting. If it can't be built, the lines are played at the marker instead.
  function blackCard([title, small]) {
    elBlack.innerHTML = '';
    const b = document.createElement('b'), s = document.createElement('small');
    b.textContent = title; s.textContent = small || '';
    elBlack.append(b, s);
    elBlack.classList.add('on');
  }
  function playFilm(m, go) {
    const def = m.def, f = def.film, t0 = performance.now();
    const roll = (ok) => {
      if (mission !== m) return;
      m.blackout = false;
      elBlack.classList.remove('on');
      if (!ok) { showCut(def.cut, go, { who: def.giver, at: def.start }); return; }
      showCut(def.cut, () => {
        if (mission !== m) return;
        m.blackout = true;
        blackCard(f.after);
        gameplay?.leaveCarNow?.();
        if (f.car && gameplay?.placeCar) { const c = resolve({ place: f.car.place }); gameplay.placeCar(f.car.id, c.x, c.z, f.car.heading || 0); }
        later(3, () => { if (mission !== m) return; m.blackout = false; elBlack.classList.remove('on'); go(); });
      });
    };
    m.blackout = true;
    blackCard(f.card);
    voices?.preload?.(def.cut.slice(0, 4).map((l) => l[1]));
    const built = westgate ? Promise.race([westgate.prepare().then(() => true), new Promise((r) => setTimeout(() => r(false), 25000))]).catch((e) => { console.warn('[missions] the film could not be built', e); return false; }) : Promise.resolve(false);
    built.then((ok) => setTimeout(() => roll(ok && westgate.ok), Math.max(0, 2600 - (performance.now() - t0))));
  }

  function start(i, opts = null) {
    let def = MISSIONS[i];
    if (!def) return;
    if (barredJob(def)) { sub('That job is off in Kids mode.', 4); return; }
    cleanup();
    bridge.drop(); // (something else was started while a call was due)
    if (opts?.link) { // (the call has been: the first step is the drive there, played like any other)
      const steps = opts.link.steps(def.steps.map((s, k) => ({ ...s, orig: k })));
      steps[0] = { ...steps[0], trip: true, time: undefined, retry: undefined };
      if (steps[0].actors) steps[0].actors = steps[0].actors.map((a) => (a.waits ? { ...a, at: footpathNear(a.at) } : a)); // (on the footpath, not in the road)
      def = { ...def, steps, begin: null };
    }
    mission = { def, i, si: -1, timer: 0, data: {} };
    elCall.classList.remove('on'); phone.cancel(); talking = 0; callT = 0;
    if (cast) { // the job's people, fetched now so they are there when their scene comes
      const who = new Set([def.giver, ...(def.with || [])]);
      for (const st of def.steps) {
        for (const a of st.actors || []) who.add(a.who);
        if (st.talk) { who.add(st.talk.who); for (const w of st.talk.with || []) who.add(w); }
      }
      cast.preload([...who].map((n) => STORY_CAST[n]).filter(Boolean).concat(def.steps.map((st) => st.lead?.person).filter(Boolean)));
    }
    startMarker.visible = false;
    const m = mission;
    const sky = window.__city?.weather;
    const tint = opts?.bridge?.sky || opts?.link?.sky;
    if (tint && sky) { skyWas = sky.mode; sky.set(tint, { persist: false, instant: !opts.link }); }
    if (def.weather && sky) { skyWas = sky.mode; sky.set(def.weather, { persist: false, instant: !opts?.link }); }
    if (opts?.again && redo?.i === i) { // (?rat: where you stood, and in what, when that step began)
      const r = redo; redo = null; delete resume[i];
      return goTo(m, { at: r, car: r.car }, [def.name, 'Again'], () => { m.si = r.si - 1; nextStep(); });
    }
    const back = def.steps.findLastIndex((s, k) => s.retry && k <= (resume[i] ?? -1) && flagsMatch(s.when));
    if (back >= 0) { delete resume[i]; return goTo(m, def.steps[back].retry, [def.name, 'Picking up where you were'], () => { m.si = back - 1; nextStep(); }); }
    if (opts?.link) return nextStep();
    const open = () => {
      if (mission !== m) return;
      if (!opts?.bridge?.quiet) big(def.name, '#ff4fa3', 2.5, `${def.act ? def.act + ' · ' : ''}${def.giver} · ${def.crew}`);
      const go = () => { if (mission === m) nextStep(); };
      if (def.film) return playFilm(m, go);
      if (!def.cut) return go();
      // the first line waits (12 s at most) for the people who say it: on a first play their models are still coming
      const who = [def.giver, ...(def.with || [])].map((n) => STORY_CAST[n]).filter(Boolean), t0 = performance.now();
      const talk = () => {
        if (mission !== m) return;
        if (cast?.loaded && who.some((id) => !cast.loaded.includes(id)) && performance.now() - t0 < 12000) { m.blackout = true; return later(0.2, talk); }
        m.blackout = false;
        showCut(def.cut, go);
      };
      talk();
    };
    const b = def.begin || (opts?.chain ? { quick: true } : null);
    if (!b) return open();
    // a black card while the scene is set: out of any car, the job's car parked where it waits
    m.blackout = true;
    elBlack.innerHTML = '';
    const t = document.createElement('b');
    t.textContent = b.card ? b.card[0] : def.name;
    const sm = document.createElement('small');
    sm.textContent = b.card ? b.card[1] || '' : '';
    elBlack.append(t, sm);
    elBlack.classList.toggle('on', !opts?.bridge);
    gameplay?.leaveCarNow?.();
    if (b.car && gameplay?.placeCar) { const c = resolve({ place: b.car.place }); gameplay.placeCar(b.car.id, c.x, c.z, b.car.heading || 0); }
    { // handed over from the job before, or replayed from the Jobs list: set down at the start, whatever was going on and wherever the player was
      const st = resolve(def.start), tp = window.__city?.teleportTo, pp = playerPos();
      if (tp && (opts?.chain || Math.hypot(pp.x - st.x, pp.z - st.z) > 40)) tp(st.x, st.z, 0);
    }
    if (RAT && b.car && def.steps[0].car) { const c = resolve({ place: b.car.place }); Promise.resolve(gameplay?.boardCar?.(b.car.id, c.x, c.z, b.car.heading || 0)).catch(() => {}); } // (a job that opens with a drive opens at the wheel)
    if (opts?.bridge) { // (the link has the screen: it hands over once its wide shot is done)
      bridge.into(opts.bridge, { alive: () => mission === m, ready: () => !(b.car && def.steps[0].car) || controllerManager.activeMode === 'car',
        open: () => { m.blackout = false; open(); } });
      return;
    }
    later(opts?.fromIntro ? 1.5 : b.quick ? 1.6 : 3.2, () => { // (straight from the intro: a beat of black, not a second title card)
      if (mission !== m) return;
      m.blackout = false;
      elBlack.classList.remove('on');
      open();
    });
  }
  const arrivedSky = (m) => skyWas !== null && !!m.def.steps[m.si]?.jump;
  /** A black card while the player is set down at a place, on foot or in a car, then on */
  function goTo(m, to, card, then) {
    m.blackout = true;
    blackCard(card);
    if (arrivedSky(m)) { window.__city?.weather?.set(skyWas, { persist: false }); skyWas = null; } // (a later scene: the job's own sky is over)
    gameplay?.leaveCarNow?.();
    const c = typeof to.at === 'string' ? resolve({ place: to.at }) : to.at;
    if (controllerManager.activeMode !== 'person') window.__city?.selectMode?.('person');
    const h = to.heading || 0; // (which way they are set down facing: a retry's `heading`)
    window.__city?.teleportTo?.(c.x, c.z, h);
    Promise.resolve(to.car ? gameplay?.boardCar?.(to.car, c.x, c.z, h) : null).then(() => later(1.8, () => {
      if (mission !== m) return;
      m.blackout = false;
      elBlack.classList.remove('on');
      then();
    }));
  }
  /** ?rat keeps the film moving: 300 m into a long drive, once its talk is over, fade to a street 200 m short of the goal */
  function longDrive(m, s, p) {
    const g = resolve(s.at);
    if (Math.hypot(p.x - m.from.x, p.z - m.from.z) < 300 || Math.hypot(p.x - g.x, p.z - g.z) < 350) return;
    if (m.said < (s.lines?.length || 0) || (chain.busy && nowS() < chain.hard)) return;
    m.cutDone = true;
    let best = null, bd = Infinity;
    const aim = { x: g.x + (p.x - g.x) * (200 / Math.hypot(p.x - g.x, p.z - g.z)), z: g.z + (p.z - g.z) * (200 / Math.hypot(p.x - g.x, p.z - g.z)) };
    for (const r of ROADS) {
      if (/FREEWAY|LINK|BRIDGE|TUNNEL/.test(r.raw)) continue;
      for (let k = 1; k < r.pts.length; k++) {
        const a = r.pts[k - 1], b = r.pts[k], x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, d = Math.hypot(x - aim.x, z - aim.z);
        if (d < bd) { bd = d; const h = Math.atan2(b.x - a.x, b.z - a.z); best = { x, z, h: (b.x - a.x) * (g.x - x) + (b.z - a.z) * (g.z - z) < 0 ? h + Math.PI : h }; }
      }
    }
    if (!best || bd > 200) return;
    const here = () => mission === m && m.def.steps[m.si] === s;
    m.blackout = true;
    elBlack.innerHTML = '';
    elBlack.classList.add('on');
    later(0.8, () => { if (here()) window.__city?.teleportTo?.(best.x, best.z, best.h); });
    later(2, () => { if (!here()) return; m.blackout = false; elBlack.classList.remove('on'); });
  }
  // ---- from one part to the next (js/story/bridges.js)
  /** Does the part under way run on into another? */
  const runsOn = (m) => RAT && !!BRIDGES[m.def.id] && onStory() && focus === null && !!MISSIONS[m.i + 1]?.chain && save.progress <= m.i + 1;
  /** Is the step under way the last of a part with a screen link after it? */
  function linksNow() {
    const m = mission;
    if (!m || m.linked || m.si < 0 || !runsOn(m) || BRIDGES[m.def.id].call) return false;
    return !m.def.steps.slice(m.si + 1).some((s) => flagsMatch(s.when));
  }
  function linkOut(m) {
    const data = BRIDGES[m.def.id];
    m.linking = m.linked = m.blackout = true;
    elObjective.textContent = ''; goalMarker.visible = false;
    bridge.out(data, { alive: () => mission === m, money: `+$${m.def.reward.toLocaleString('en-AU')}`, black: () => {
      m.linking = false;
      window.__city?.wanted?.reset?.(); // (years, or a night, go by: nobody is still after you)
      shots?.stop();
      nextStep();
      if (MISSIONS[m.i + 1]) start(m.i + 1, { chain: true, bridge: data });
    } });
  }
  /** A part with a call after it is passed: the player plays on, then the phone, then the drive there */
  function callAfter(data, n) {
    const next = MISSIONS[n], c = data.call;
    let lines = c.lines;
    if (!lines) { // (that part's own filmed call, said down the real phone instead)
      const film = next.steps[c.part].shots;
      lines = (typeof film === 'function' ? film() : film).shots.flatMap((s) => s.lines || []).map((l) => [l[0], l[1]]);
    }
    if (controllerManager.activeMode !== 'car' || c.rider) { // (a car beside them, if theirs is nowhere near)
      const p = playerPos();
      if (controllerManager.activeMode !== 'car' && !(gameplay?.sportsBoxes?.() || []).some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 25)) {
        const to = kerbPlace({ x: p.x, y: p.y, z: p.z, halfL: 2.4, halfW: 1 }, [], vehiclesNear(p.x, p.z, 40));
        if (to) gameplay?.placeCar?.('comodo', to.x, to.z, to.heading);
      }
      if (c.rider) gameplay?.setPassenger?.(STORY_CAST[c.from], gameplay?.sportsId || 'comodo');
    }
    const at = () => mission === null && onStory() && save.progress === n;
    bridge.call(data, { from: c.from, lines, rider: c.rider, alive: at, money: `+$${MISSIONS[n - 1].reward.toLocaleString('en-AU')}`,
      ringing: () => { const sky = window.__city?.weather, to = data.sky || next.weather; if (to && sky && sky.mode !== to) sky.set(to, { persist: false }); },
      done: () => start(n, { link: data }) });
  }
  function nextStep(arrived = false) {
    const m = mission;
    if (arrived === true) m.si--;
    if (m.linking) return;
    if (linksNow()) return linkOut(m); // (?rat: the part's last moment is held while the camera leaves it)
    if (m.def.steps[m.si]?.trip) { // (arrived where the caller said: the part's name, and its film if it opens with one)
      if (!m.titled) { m.titled = true; bridge.title(m.def.name, `${m.def.act ? m.def.act + ' · ' : ''}${m.def.giver}`); }
      if (m.def.film && !m.filmed) { m.filmed = true; goalMarker.visible = false; elObjective.textContent = ''; return playFilm(m, () => nextStep()); }
    }
    const prev = m.def.steps[m.si]?.run;
    m.si++;
    while (m.si < m.def.steps.length && !flagsMatch(m.def.steps[m.si].when)) m.si++; // a branch not taken
    prev?.stop(!!m.def.steps[m.si]?.run);
    if (m.si >= m.def.steps.length) return pass();
    const s = m.def.steps[m.si];
    if (s.jump && arrived !== true) { elObjective.textContent = ''; goalMarker.visible = false; return goTo(m, s.jump, s.jump.card, () => nextStep(true)); }
    if (!s.ally) ally.stop(); // (or two of them: the one who fought, and the one in the film after)
    if (s.time && !(s.keepTime && m.timer > 0)) m.timer = s.time;
    if (s.alarm !== undefined) casino?.setAlarm(s.alarm); // (Crown Casino's alarm: the floor pulses red)
    if (!s.time && !s.keepTime) m.timer = 0;
    m.wait = 0;
    m.from = { x: playerPos().x, z: playerPos().z };
    if (RAT) {
      // (after a scene, or as a part opens, a drive starts at the wheel: nobody is left on foot looking for the car)
      const before = m.def.steps[m.si - 1];
      let car = driving() ? (s.ride2 || m.def.begin?.car?.id || 'comodo') : null;
      if (!car && (s.car || s.lead?.file) && !s.shots && !s.trip && !s.onFoot && (!before || before.shots || before.talk || before.run)) {
        car = s.ride2 || m.def.begin?.car?.id || 'comodo';
        const p = playerPos(), c = controllerManager.entities.car, near = Math.hypot(c.position.x - p.x, c.position.z - p.z) < 40;
        const at = m.def.begin?.car && !before ? resolve({ place: m.def.begin.car.place }) : near ? { x: c.position.x, z: c.position.z } : p;
        Promise.resolve(gameplay?.boardCar?.(car, at.x, at.z, near ? c.heading : m.def.begin?.car?.heading || 0)).catch(() => {});
      }
      m.check = { x: m.from.x, z: m.from.z, car };
      m.cutDone = false;
    }
    { const g = s.at && s.at !== 'lead' && s.at !== 'roo' ? resolve(s.at) : null; m.metres = g ? Math.hypot(m.from.x - g.x, m.from.z - g.z) : 0; }
    m.count0 = { talk: counters.talk, rob: counters.rob };
    m.targets = null;
    m.ambushed = false;
    if (s.targets && traffic) {
      // the people nearest the player become the targets
      const p = playerPos();
      // armed hostiles round the player (js/combat.js: they notice, aim and shoot back); if none could be placed, the people nearest
      // (s.bikies: they arrive as a pack of bikies on motorbikes who ride up, get off and fight: js/bikies.js)
      let armed = s.bikies && gameplay?.bikies ? gameplay.bikies.spawnPack({ n: s.targets, hostile: true, job: true, weapons: s.weapons, range: [90, 150], hidden: false }) : null;
      if (s.spawn && gameplay) armed = s.spawn(gameplay); // (a story's own gunmen, where it wants them)
      if (s.bikies && gameplay?.bikies) { // never on foot beside the player: a wider road search, then hidden, then a far ring
        const pack = (range, hidden) => gameplay.bikies.spawnPack({ n: s.targets, hostile: true, job: true, weapons: s.weapons, range, hidden });
        if (!armed?.length) armed = pack([70, 220], false);
        if (!armed?.length) armed = pack([70, 220], true);
        if (!armed?.length) armed = gameplay?.combat?.spawnGroup(p, s.targets, s.weapons || ['pistol', 'uzi'], (x, z) => !!blockAt(x, z), [60, 90]);
      } else if (!armed?.length) armed = gameplay?.combat?.spawnGroup(p, s.targets, s.weapons || ['pistol', 'uzi'], (x, z) => !!blockAt(x, z));
      m.targets = armed?.length ? armed : traffic.peds.filter((q) => q.placed && !q.dead)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, s.targets);
    }
    voices?.preload?.((s.lines || []).map((l) => l[2]));
    m.chatAt = null;
    m.stepT = 0;
    m.said = 0;
    m.clear = 0;
    m.seen = 0;
    m.lost = 0; m.warned = false;
    m.replyT = 0;
    if (s.ride) m.rider = null;
    if (s.roo?.chase && gameplay?.setPassenger) gameplay.setPassenger(STORY_CAST.Kirra, 'strainger');
    for (const t of targetMarkers) t.visible = false;
    rooArrow.visible = false;
    if (s.lead) {
      const L = s.lead;
      if (!leader.active || m.leadId !== L.id) {
        m.leadId = L.id;
        leader.start({ pts: LEAD_ROUTES[L.id], speed: L.speed, file: L.file, color: L.color, person: L.person, ease: L.far });
      }
      leader.seat(L.people);
      if (!L.hold) { leader.tune({ speed: L.speed, ease: L.far }); leader.go(); }
    } else leader.stop();
    if (s.roo) rooStart(m, s.roo);
    if (s.give) gameplay?.equip?.(s.give);
    s.onStart?.(); // (a step's own set-up: R4's gunfight, js/story/heat.js)
    if (s.tail && !pursuer.active) {
      const t = resolve({ place: s.tail.place });
      pursuer.start({ x: t.x, z: t.z, heading: s.tail.heading || 0, wait: true, speed: 29 });
    }
    if (s.evade) {
      if (!pursuer.active) {
        const p = playerPos(), o = { x: p.x - 30, z: p.z, heading: 0, ...s.evade.from, speed: s.evade.speed || 29 }; // (from: where the chasing car starts)
        if (s.evade.file) o.file = s.evade.file;
        if (s.evade.color !== undefined) o.color = s.evade.color;
        pursuer.start(o);
      }
      pursuer.release();
      hideWatchers();
    }
    if (!s.watch) hideWatchers();
    if (s.choice) {
      openChoice(s.choice, (o) => {
        if (mission !== m) return;
        Object.assign(save.flags, o.set || {});
        if (o.cost) { save.money = Math.max(0, save.money - o.cost); showMoney(); }
        persist();
        if (o.reply) {
          sub(`${s.choice.who}: ${o.reply}`, 5);
          const said = voices?.sayText(o.reply, { who: s.choice.who, onEnd: (ok) => {
            if (!ok || mission !== m || !(m.replyT > 0)) return;
            const si = m.si;
            m.replyT = 1e9;
            setTimeout(() => { if (mission === m && m.si === si && m.replyT > 0) { m.replyT = 0; nextStep(); } }, lineGap(o.reply) * 1000);
          } });
          // the answer is heard out, then on (as soon as it has ended, plus a breath; the timer is the fallback)
          m.replyT = said ? said.duration * (said.speech ? 1.4 : 1) + 1.2 : 0.8 + o.reply.length / 14;
        } else nextStep();
      });
    }
    elObjective.textContent = s.text;
    { const ns = m.def.steps.filter((q) => flagsMatch(q.when)); elObjective.dataset.job = `Job ${m.i + 1} of ${TOTAL} \u00B7 ${m.def.name} \u00B7 step ${ns.indexOf(s) + 1}/${ns.length}`; }
    if (s.at) {
      const p = resolve(s.at);
      placeMarker(goalMarker, p, s.r);
      if (mapSystem) mapSystem.waypoint = { x: p.x, z: p.z, name: getLocationLabel(p.x, p.z) };
    } else {
      goalMarker.visible = false;
      if (mapSystem && !s.lead) mapSystem.waypoint = null;
    }
    // a conversation part-way through the job: played like the opening cut scene, then on to the next step
    if (s.talk) showCut(s.talk.lines, () => { if (mission === m) nextStep(); }, s.talk);
    if (s.run) s.run.start(runCtx());
    if (s.shots) { gameplay?.leaveCarNow?.(); if (shots) shots.hold = linksNow; shots?.play(s.shots, () => { if (mission === m) nextStep(); }); }
    if (s.passenger) gameplay?.setPassenger?.(STORY_CAST[s.passenger], (s.trip || m.def.steps[0].trip ? gameplay?.sportsId : null) || s.ride2 || m.def.begin?.car?.id || 'comodo');
  }
  // a black card between chapters (2004, 2026) with the Ferryman's voice over it; no job starts under it
  const phone = createPhone({ audio: () => window.__city?.audio, controllerManager, cast, voices });
  if (window.__city) window.__city.phone = phone;
  const bridge = createBridge({ cameraSystem, controllerManager, phone, voices, sub: (text, secs) => sub(text, secs, true),
    onCalling: (on) => { if (on && !calling) { subT = 0; elSub.textContent = ''; } calling = on; } });
  let cardUp = false;
  let chainJob = null; // { n, t }: the next job (def.chain) starts by itself t seconds after the last one passed (and any chapter card)
  let ride = { job: -1, t: 0, said: 0 }; // the passenger's talk on the way to the next job
  // The phone call that sends you to the next job: a card with who is ringing, what they say and where to go. It rings
  // a few seconds after the last job (or after the game loads), and again if you've done nothing about it for a while
  let called = -1, callT = 0;
  const whereTo = (st) => {
    const p = playerPos(), d = Math.hypot(p.x - st.x, p.z - st.z);
    const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    const bearing = (Math.atan2(st.x - p.x, -(st.z - p.z)) * 180) / Math.PI - 19.18; // (the grid is turned ~19° off north)
    return `${d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(d / 10) * 10)} m`} ${dirs[(Math.round((((bearing % 360) + 360) % 360) / 45)) % 8]}`;
  };
  // It rings on the phone (js/phone.js). Answered: they say their line. Declined or missed: nothing is lost, the pink
  // marker and the "next job" line are already there
  function ring(def, st) {
    const near = Math.hypot(playerPos().x - st.x, playerPos().z - st.z) < 60;
    const hint = near ? `Next job: ${def.name}. Walk into the pink marker, just ahead.` : `Next job: ${def.name}. Follow the pink marker, ${whereTo(st)} (M opens the map).`;
    phone.ring({ from: def.call[0], onAnswer: () => answered(def.call[0], def.call[1], hint),
      onDecline: () => { if (storyMode) return sub(hint, 6); trail = false; sub(`No worries. ${def.name} is in the Jobs list when you want it.`, 6); }, onMiss: () => sub(`Missed call from ${def.call[0]}. ${hint}`, 6), onHangUp: () => { talking = 0; afterCall = ''; sub(hint, 6); } });
  }
  let talking = 0, afterCall = ''; // seconds left on an answered call, and what to say once it's over
  function answered(who, line, hint = '') {
    const said = voices?.sayText(line, { subtitle: false, who, phone: true, tag: 'phone' });
    talking = Math.max(said?.duration || 0, line.length / 14) + 2.5;
    afterCall = hint;
    sub(`${who}: ${line}`, talking);
  }
  function chapterCard(after, delay = 2.8) {
    cardUp = true;
    // a line that depends on a choice the player made (a saved flag), else the one line
    const line = after.lineIf ? (save.flags[after.lineIf.flag] ? after.lineIf.yes : after.lineIf.no) : after.line;
    later(delay, () => {
      elBlack.innerHTML = '';
      const t = document.createElement('b');
      t.textContent = after.card[0];
      const sm = document.createElement('small');
      sm.textContent = after.card[1] || '';
      elBlack.append(t, sm);
      lastCard = { card: after.card, line: line ? line[1] : null };
      if (line) {
        const v = document.createElement('i');
        v.textContent = line[1];
        v.style.cssText = 'margin-top:26px;font:italic 500 17px/1.4 Inter,system-ui,sans-serif;opacity:.85;max-width:min(560px,86vw)';
        elBlack.append(v);
        voices?.sayText(line[1], { subtitle: false, who: line[0] });
      }
      elBlack.classList.add('on');
      later(6.5, () => { elBlack.classList.remove('on'); cardUp = false; });
    });
  }
  function pass() {
    const def = mission.def, linked = mission.linked, link = !linked && runsOn(mission) && BRIDGES[def.id].call ? BRIDGES[def.id] : null;
    const n = mission.i + 1;
    cleanup();
    // the outro is said first; the chapter card's own line follows it a breath after it ends (not on a fixed 2.8 s)
    let outroSecs = 0;
    if (def.outro) {
      const said = voices?.sayText(def.outro[1], { who: def.outro[0] });
      outroSecs = said ? said.duration + lineGap(def.outro[1]) : 0;
      sub(`${def.outro[0]}: ${def.outro[1]}`, 5);
    }
    if (def.after) chapterCard(def.after, outroSecs > 0 ? Math.max(outroSecs, 1.2) : 2.8);
    save.money += def.reward;
    if (!(def.open && mission.i > save.progress)) save.progress = Math.max(save.progress, mission.i + 1); // (a side story done early leaves the story where it was)
    markDone(def);
    skipPlayed();
    leadOn(def);
    persist();
    showMoney();
    mission = null;
    elObjective.textContent = '';
    delete elObjective.dataset.job;
    elTimer.hidden = true;
    goalMarker.visible = false;
    for (const t of targetMarkers) t.visible = false;
    rooArrow.visible = false;
    if (mapSystem) mapSystem.waypoint = null;
    const rew = `+$${def.reward.toLocaleString('en-AU')}`;
    if (linked || link) { delete resume[n - 1]; called = n; if (link) callAfter(link, n); return; } // (no banner: the story runs on)
    if (n >= TOTAL && save.progress >= TOTAL) {
      big('MISSION PASSED', '#ffd23f', 5, `Job ${Math.min(n, TOTAL)} of ${TOTAL} \u00B7 ${rew}`);
      sub('That is every job for now. More of Act II, "The Board", comes in the next update; the city is yours to roam.', 7);
    } else big('MISSION PASSED', '#ffd23f', 3.5, `Job ${Math.min(n, TOTAL)} of ${TOTAL} \u00B7 ${rew}`);
    delete resume[n - 1];
    if (def.ending) later(4, () => ending(n - 1));
    if (RAT && n === TOTAL && shots) { trail = false; focus = null; elBig.style.opacity = '0'; bigT = 0; document.body.classList.remove('gm-titling'); elSub.textContent = ''; playCredits(shots, roam); return; }
    // the next job runs on from this one (def.chain): it starts by itself once MISSION PASSED has been read
    const nxt = MISSIONS[n];
    if (onStory() && focus === null && nxt && nxt.chain && save.progress === n) {
      called = n; // (no phone call to send you there: it's about to begin)
      chainJob = { n, t: 3.6 };
    }
    // a cheer on passing a job (on foot)
    if (cast && controllerManager.activeMode === 'person') { cast.setPlayerAction('cheer'); later(3.5, () => cast.setPlayerAction(null)); }
  }
  /** ?rat, after the credits: free roam, at the wheel on Southbank */
  function roam() {
    gameplay?.leaveCarNow?.();
    const c = resolve({ place: 'R9_START' });
    window.__city?.teleportTo?.(c.x, c.z, 0);
    Promise.resolve(gameplay?.boardCar?.('comodo', c.x, c.z, 0)).catch(() => {});
  }
  /** The title card after the last job; its second button goes back to the choice */
  function ending(i) {
    const jobs = MISSIONS.map((m, k) => k).filter((k) => !MISSIONS[k].retired);
    showEndCard({ end: save.flags.davo_end, done: jobs.filter(isDone).length, total: TOTAL, replay: () => {
      if (mission) return;
      resume[i] = MISSIONS[i].steps.findIndex((s) => s.choice);
      api.startNow(i);
    } });
  }
  function fail(why, count = true) {
    const again = RAT && count && mission && mission.i < TOTAL ? mission : null;
    if (mission && count) {
      fails[mission.i] = (fails[mission.i] || 0) + 1; resume[mission.i] = mission.def.steps[mission.si]?.orig ?? mission.si;
      if (!mission.def.retired) { trail = true; called = mission.i; callT = 0; } // (its marker stays up in free roam too; no call straight away)
    }
    cleanup();
    mission = null;
    elObjective.textContent = '';
    delete elObjective.dataset.job;
    elTimer.hidden = true;
    goalMarker.visible = false;
    for (const t of targetMarkers) t.visible = false;
    rooArrow.visible = false;
    if (mapSystem) mapSystem.waypoint = null;
    if (again) { // (the movie goes on: back to just before the bit that was failed, by itself)
      const { i, si, def, check } = again;
      if (!def.steps[si]?.retry && check) redo = { i, si: def.steps[si]?.orig ?? si, ...check };
      later(2.5, () => { if (!mission) start(i, { again: true }); });
      big('FAILED', '#e5383b', 2, 'Again');
      return sub(why, 3);
    }
    big('MISSION FAILED', '#e5383b', 3, 'Nothing is lost: walk back into the pink marker to try again');
    sub(why, 5);
  }
  /** Skip the job under way (or the one just failed twice): paid (half; all of it after two fails), the story moves on, and
   *  any choice it would have asked gets its first option's flags unless already set, so later jobs have what they need. */
  function skipJob() {
    const i = skipTarget();
    if (i < 0) return false;
    const def = MISSIONS[i], full = fails[i] >= 2;
    cleanup();
    for (const st of def.steps) {
      if (st.when && !Object.entries(st.when).every(([k, v]) => save.flags[k] === v)) continue;
      for (const [k, v] of Object.entries(st.choice?.options?.[0]?.set || {})) if (save.flags[k] === undefined) save.flags[k] = v;
    }
    const pay = Math.round(def.reward * (full ? 1 : 0.5));
    save.money += pay;
    save.progress = Math.max(save.progress, i + 1);
    markDone(def);
    skipPlayed();
    fails[i] = 0;
    leadOn(def);
    persist();
    showMoney();
    mission = null;
    elObjective.textContent = '';
    elObjective.removeAttribute('data-job');
    elTimer.hidden = true;
    goalMarker.visible = false;
    for (const t of targetMarkers) t.visible = false;
    rooArrow.visible = false;
    if (mapSystem) mapSystem.waypoint = null;
    big('MISSION SKIPPED', '#ffd23f', 3, `Job ${i + 1} of ${TOTAL} \u00B7 +$${pay.toLocaleString('en-AU')}`);
    const nxt = MISSIONS[i + 1];
    if (onStory() && focus === null && nxt && nxt.chain && save.progress === i + 1) { called = i + 1; chainJob = { n: i + 1, t: 3.6 }; }
    paintSkipJob();
    return true;
  }

  const tellStory = chatterPicker();
  // Tess's calls and texts, after her last job: now and then, when nothing else is going on (js/messages.js)
  const messages = createMessages({ el: elCall, voices, list: TESS_MESSAGES, from: 'Tess',
    ring: (from, text) => phone.ring({ from, onAnswer: () => answered(from, text) }),
    unlocked: () => isDone(MISSIONS.findIndex((m) => m.id === 'G4')), flagsMatch: (when) => flagsMatch(when),
    idle: () => !bridge.waiting && !mission && !cut && !choiceOpen && !cardUp && !chainJob && !phone.busy && bigT <= 0 && subT <= 0 && !document.body.classList.contains('cinematic') });

  const calls = createLittleGCalls({ phone, voices, subtitle: (text, secs) => { sub(text, secs); if (!text) elSub.textContent = ''; } });
  // The drive Little G may ring on: a mission step driven to a place (driveBar, js/little-g-calls.js), or the free drive
  // to the next job's marker once their call has been and whoever is in the car has finished
  function driveNow() {
    if (bridge.waiting) return null;
    if (!driving() || cut || mission?.blackout) return null;
    if (RAT) return null; // (the new story: he is in the car, or hasn't met you yet, or is where you're going)
    const s = mission && mission.si >= 0 ? mission.def.steps[mission.si] : null;
    let key, g, lines;
    if (s) {
      if (driveBar(mission.def, s, mission.metres ?? 0, mission.timer > 0 ? mission.timer + mission.stepT : 0)) return null;
      key = `${mission.i}:${mission.si}`; g = resolve(s.at); lines = mission.said >= (s.lines?.length || 0);
    } else if (!mission && onStory() && cur() < MISSIONS.length) {
      const def = MISSIONS[cur()];
      key = `next:${cur()}`; g = resolve(def.start);
      lines = (!def.call || called === cur()) && (!def.ride || (ride.job === cur() && ride.said >= def.ride.length));
    } else if (!mission && mapSystem?.waypoint && mapSystem.waypoint.job === undefined && !elCall.classList.contains('on') && isDone(MISSIONS.findIndex((m) => m.id === 'S1'))) {
      key = `free:${Math.round(mapSystem.waypoint.x)},${Math.round(mapSystem.waypoint.z)}`; g = mapSystem.waypoint; lines = true; // (their own drive to a waypoint, once they know him)
    } else return null;
    const p = playerPos();
    const calm = !choiceOpen && !cardUp && !(window.__city?.wanted?.stars > 0) && !document.body.classList.contains('cinematic');
    const quiet = lines && !voices?.speaking && !(chain.busy && nowS() < chain.hard) && subT <= 0 && bigT <= 0;
    return { key, distance: Math.hypot(p.x - g.x, p.z - g.z), calm, quiet };
  }

  function update(dt, elapsed) {
    phone.update(dt);
    bridge.update(dt);
    calmBox(dt);
    if (talking > 0 && (talking -= dt) <= 0) { phone.end(); if (afterCall) sub(afterCall, 6); afterCall = ''; }
    calls.update(dt, driveNow());
    messages.update(dt);
    if (roo?.active) {
      if (cut || document.body.classList.contains('cinematic')) roo.pause(); else roo.resume();
      roo.update(dt);
      if (mission && !mission.def.steps[mission.si]?.roo && !mission.def.steps[mission.si]?.rooStay && roo.distance() > 170) roo.stop(); // (bolted, and out of sight)
    }
    if (timers.length) { // the delays that have run out (callbacks may start new ones)
      const due = [];
      for (let i = 0; i < timers.length;) { timers[i].t -= dt; if (timers[i].t <= 0) due.push(...timers.splice(i, 1)); else i++; }
      for (const x of due) x.fn();
    }
    if (skipSure > 0) { skipSure -= dt; if (skipSure <= 0) skipSure = 0; }
    paintSkipJob();
    if (cut) cut.lineT = (cut.lineT || 0) + dt;
    const scene3 = mission?.def.act === 'Act III' && (cut || held); // (nobody wanders through the last three jobs' scenes)
    if (scene3?.giver) for (const q of traffic?.peds || []) if (q.placed && !q.dead && Math.hypot(q.x - scene3.giver.x, q.z - scene3.giver.z) < 9) q.placed = false;
    if (cut && cut.auto > 0 && !voices?.pendingStory) { cut.auto -= dt; if (cut.auto <= 0) advanceCut(); }
    if (bigT > 0) { bigT -= dt; if (bigT <= 0) { elBig.style.opacity = '0'; document.body.classList.remove('gm-titling'); } }
    if (subT > 0) { subT -= dt; if (subT <= 0) elSub.textContent = ''; }
    { // a short screen (a phone on its side): the spoken line goes under the job's box, not over it
      const box = innerHeight <= 520 && elSub.textContent && elObjective.textContent ? elObjective.getBoundingClientRect() : null;
      const top = box?.height ? `${Math.round(box.bottom) + 6}px` : '';
      if (elSub.style.top !== top) { elSub.style.top = top; elSub.style.bottom = top ? 'auto' : ''; }
    }
    // markers pulse
    const pulse = 0.45 + Math.sin(elapsed * 3) * 0.12;
    startMarker.children[0].material.opacity = pulse;
    goalMarker.children[0].material.opacity = pulse;
    if (RAT) { const q = playerPos(); goalMarker.children[0].visible = Math.hypot(q.x - goalMarker.position.x, q.z - goalMarker.position.z) > goalMarker.scale.x + 5; } // (close up, only the ring: the beam filled the screen)
    const p = playerPos();
    // the job's giver (Vince or Kaz) waits at the next job's marker and talks through its cut scene
    if (cast) {
      const def = mission ? mission.def : onStory() ? MISSIONS[cur()] : null;
      const inScene = !!(def && def.scene && def.scene !== 'westgate'), filming = !!cut?.film || !!cut?.own;
      if (def && !mission) preloadCast(def, cur());
      if (stkilda) {
        // the café: Kaz and Mick at their table before the job (and when you bring the watches back), all three in it
        const st = def && inScene ? resolve(def.start) : null;
        const near = st && Math.hypot(p.x - st.x, p.z - st.z) < 140;
        const returning = mission && inScene && mission.si === def.steps.length - 1;
        stkilda.update(dt, inScene && cut ? 'cut' : inScene && near && (!mission || returning) ? 'waiting' : 'off', cut ? cut.lines[cut.k] : null);
      }
      const show = def && !inScene && !filming && ((!mission && !RAT) || cut || held) && (cut || held || !document.body.classList.contains('cinematic'));
      if (inScene) cast.setGiver(null);
      if (show) {
        const at = (cut || held)?.giver || giverSpot(def);
        const acts = cut ? cutActions() : held ? { player: 'listen', giver: 'talk_nervous' } : null;
        if (acts && acts.player !== (cut || held).playerAct) { (cut || held).playerAct = acts.player; cast.setPlayerAction(acts.player); }
        cast.setGiver((cut || held)?.who || def.giver, at, p, acts && acts.giver, dt);
        // who is talking to whom (heads turn to the speaker, the listeners nod: js/people.js convoLayer)
        if (cut) {
          const [who, text, given] = cut.lines[cut.k], giverName = cut.who || def.giver;
          cast.setConversation({ k: cut.k, speaker: who, addressee: who === 'You' ? giverName : 'You', mood: moodOf(who, text, given), question: /\?\s*$/.test(text),
            lineT: cut.lineT || 0, left: cut.ended ? 0 : Math.max(0, (cut.dur || 3) - (cut.lineT || 0)) });
        } else cast.setConversation(null);
        // and whoever stands with them
        for (const [who, q] of Object.entries((cut || held)?.spots || {})) {
          const key = `cut_${who}`;
          cutExtras.add(key);
          cast.setActor(key, STORY_CAST[who], { ...q, heading: Math.atan2(p.x - q.x, p.z - q.z), ease: 7 }, acts?.extra === who ? acts.mood : 'listen');
        }
      } else {
        cast.setGiver(null);
        if (!filming) { // (at the café table: they look at whoever speaks; You speak to Kaz, the others to you)
          const [who, text, given] = cut && inScene ? cut.lines[cut.k] : [];
          cast.setConversation?.(who ? { k: cut.k, speaker: who, addressee: who === 'You' ? 'Kaz' : 'You', mood: moodOf(who, text, given), question: /\?\s*$/.test(text),
            lineT: cut.lineT || 0, left: cut.ended ? 0 : Math.max(0, (cut.dur || 3) - (cut.lineT || 0)) } : null);
        }
      }
      if (held && !cut && (!mission || !mission.def.steps[mission.si]?.choice)) { held = null; cast.setPlayerAction(null); }
      if (!cut && !held && cutExtras.size) hideCutExtras();
      // Davo on the kerb outside the pub (the first job), waving the player down; picked up, he's in the car
      const step = mission && !cut && mission.si >= 0 ? mission.def.steps[mission.si] : null;
      if (step && step.at && /Pick up Davo/.test(step.text)) {
        const k = kerbSpot(step.at);
        const near = Math.hypot(p.x - k.x, p.z - k.z) < 45;
        cast.setActor('davo', STORY_CAST.Davo, { x: k.x, y: k.y, z: k.z, heading: Math.atan2(p.x - k.x, p.z - k.z) }, near ? 'wave' : 'idle');
      } else cast.setActor('davo', null, null);
    }
    // the pointer: the objective's marker, or the nearest target, or the next job's
    if (cut || document.body.classList.contains('cinematic')) point(null);
    else if (mission && goalMarker.visible) point(goalMarker.position, '#ffd23f');
    else if (mission && targetMarkers.some((t) => t.visible)) {
      const t = targetMarkers.filter((q) => q.visible).sort((a, b) => Math.hypot(a.position.x - p.x, a.position.z - p.z) - Math.hypot(b.position.x - p.x, b.position.z - p.z))[0];
      point(t.position, '#ff2a2a');
    } else if (mission && rooArrow.visible && !onScreen(roo.position)) point(roo.position, '#ff2a2a');
    else if (!mission && startMarker.visible) point(startMarker.position, '#ff3d9a');
    else point(null);

    if (!mission && shots?.active) { startMarker.visible = false; showActors([]); return shots.update(dt); } // (?rat: the credits play between jobs)
    if (!mission && bridge.waiting) {
      startMarker.visible = false; showActors([]);
      const say = bridge.wait.phase === 'drive' ? 'Take a drive.' : '';
      if (elObjective.textContent !== say) { elObjective.textContent = say; delete elObjective.dataset.job; }
      if (mapSystem && mapSystem.waypoint?.job !== undefined) mapSystem.waypoint = null;
      return;
    }
    if (chainJob) {
      if (mission || focus !== null && focus !== chainJob.n || cur() !== chainJob.n) chainJob = null;
      else if (!cut && !choiceOpen && !cardUp && bigT <= 0 && !document.body.classList.contains('tap-first-up') && (chainJob.t -= dt) <= 0) { const n = chainJob.n; chainJob = null; start(n, { chain: true }); }
    }
    if (!mission && !onStory()) {
      // free roam: nothing pink, no phone, no objective line until a job is started from the Jobs list
      startMarker.visible = false;
      if (phone.state === 'ringing' && phone.from !== 'Tess' && phone.from !== 'Little G' && !phone.keep) phone.end();
      if (elObjective.textContent) { elObjective.textContent = ''; delete elObjective.dataset.job; }
      if (mapSystem && mapSystem.waypoint && mapSystem.waypoint.job !== undefined) mapSystem.waypoint = null;
      return;
    }
    if (!mission) {
      // the next job's marker
      if (cur() < MISSIONS.length) {
        const def = MISSIONS[cur()];
        const st = resolve(def.start);
        placeMarker(startMarker, st, 5);
        const d = Math.hypot(p.x - st.x, p.z - st.z);
        // the call that sends you there
        if (def.call && !cut && !cardUp && bigT <= 0 && subT <= 0 && d > 9 && !document.body.classList.contains('cinematic')) {
          callT += dt;
          if (called !== cur() && callT > 3.5) { called = cur(); callT = 0; ring(def, st); }
          else if (called === cur() && callT > 150 && !driving()) { callT = 0; ring(def, st); } // still standing about: they ring again
        }
        if (phone.state === 'ringing' && d < 9) phone.end();
        // someone in the car on the way there, talking (once per job)
        if (def.ride && driving() && !cut && !cardUp && d > 30 && !phone.busy) {
          if (ride.job !== cur()) ride = { job: cur(), t: 0, said: 0 };
          ride.t += dt;
          if (!ride.pre) { ride.pre = true; voices?.preload?.(def.ride.map((l) => l[2])); }
          while (ride.said < def.ride.length && chainOpen(def.ride[ride.said][1], def.ride[ride.said][0] - ride.t)) {
            const [, who, text] = def.ride[ride.said++];
            sub(`${who}: ${text}`, Math.max(4.5, text.length / 14));
            chainSay(who, text);
          }
        }
        if (!cut && d < 8 && bigT <= 0 && !cardUp) start(cur());
        else if (!cut) {
          // say where the next job is, and put it on the map
          const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
          // world z is grid south and the grid is turned ~19° off north
          const bearing = (Math.atan2(st.x - p.x, -(st.z - p.z)) * 180) / Math.PI - 19.18;
          const dir = dirs[(Math.round((((bearing % 360) + 360) % 360) / 45)) % 8];
          const dist = d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`;
          const text = `Next job: ${def.name} (${def.giver}). Go to the pink marker, ${dist} ${dir}.`;
          if (elObjective.textContent !== text) elObjective.textContent = text;
          elObjective.dataset.job = `Job ${cur() + 1} of ${TOTAL}${cur() < save.progress ? ' \u00B7 replay' : ''} \u00B7 next`;
          if (mapSystem && (!mapSystem.waypoint || (mapSystem.waypoint.job !== cur() && !mapSystem.waypoint.custom))) mapSystem.waypoint = { x: st.x, z: st.z, name: def.name, job: cur() };
        }
      } else startMarker.visible = false;
      return;
    }
    if (mission.blackout) return;
    mission.def.steps[mission.si]?.tick?.(dt, { cast, leader, gameplay }); // (a story step's own scenery and riders)
    { const run = mission.si >= 0 ? mission.def.steps[mission.si]?.run : null;
      if (run) { if (!cut) showActors([]); if (run.update(dt)) nextStep(); return; } }
    controllerManager.missionBoost = isPlainDrive() ? 1.3 : 1;
    if (shots?.active) { showActors([]); return shots.update(dt); }
    if (cut || mission.si < 0) { if (!cut || cut.step) showActors([]); return; }
    const m = mission, s = m.def.steps[m.si];
    m.stepT += dt;
    // an inside step's goal is in the room (y 1500): with the player out on the street, the marker and the GPS point at the street door instead
    if (s.inside || (s.at && resolve(s.at).y > 1000)) {
      const out = !roomOf(s)?.inside, key = `${m.si}:${out}`;
      if (m.doorPtr !== key) {
        m.doorPtr = key;
        const g = out ? resolve({ place: doorOf(s) }) : s.at ? resolve(s.at) : null;
        if (g) {
          placeMarker(goalMarker, g, out ? 3 : s.r);
          if (mapSystem) mapSystem.waypoint = { x: g.x, z: g.z, name: getLocationLabel(g.x, g.z) };
        } else { goalMarker.visible = false; if (mapSystem) mapSystem.waypoint = null; }
      }
    }
    // story actors and watchers for this step
    const acts = [];
    for (const a of s.actors || []) {
      if (held && (held.spots[a.who] || held.who === a.who)) continue; // (standing where the talk left him)
      if ((a.who === 'Davo' || a.near === 'player') && driving() && !a.waits) continue; // in the car with you (waits: not yet, he is at the kerb)
      let pose;
      if (a.near === 'player') {
        // walks to a spot picked once per step (beside the door, or where he already stands), then stays put
        const pp = playerPos(), ph = controllerManager.getActiveEntity().heading || 0;
        const ws = ((m.walkers ||= {})[a.key] ||= {});
        if (ws.si !== m.si) {
          ws.si = m.si;
          if (ws.x === undefined && a.from) { const f = resolve(a.from); ws.x = f.x; ws.z = f.z; } // comes over from where they waited
          const c = controllerManager.entities.car?.position, ch = controllerManager.entities.car?.heading || 0;
          if (ws.x === undefined && c && Math.hypot(c.x - pp.x, c.z - pp.z) < 5) { ws.x = c.x + Math.cos(ch) * 1.5; ws.z = c.z - Math.sin(ch) * 1.5; } // out of the passenger's door
          if (ws.x === undefined) { ws.x = pp.x + Math.cos(ph) * 1.6 - Math.sin(ph) * 0.8; ws.z = pp.z - Math.sin(ph) * 1.6 - Math.cos(ph) * 0.8; } // out of the car beside you
          ws.tx = ws.x; ws.tz = ws.z;
          if (s.at) {
            const g = resolve(s.at), gx = g.x - pp.x, gz = g.z - pp.z, L = Math.hypot(gx, gz) || 1;
            const spot = (k) => ({ x: g.x + (gz / L) * 2.2 * k + (gx / L) * 0.8, z: g.z - (gx / L) * 2.2 * k + (gz / L) * 0.8 });
            const sp = [spot(1), spot(-1)].find((q) => blockAt(q.x, q.z)) || spot(1);
            ws.tx = sp.x; ws.tz = sp.z;
          } else if (Math.hypot(pp.x - ws.x, pp.z - ws.z) < 1.4) {
            const ax = ws.x - pp.x || 0.01, az = ws.z - pp.z, L = Math.hypot(ax, az); // the player stopped on top of him: a step aside
            ws.tx = pp.x + (ax / L) * 2; ws.tz = pp.z + (az / L) * 2;
          }
        }
        const d = Math.hypot(ws.tx - ws.x, ws.tz - ws.z);
        const v = staging.walker(ws, ws.tx, ws.tz, d > 6 ? 2.4 : 1.6, dt); // (round cars and buildings: js/staging.js)
        const heading = v > 0.2 && ws.dir ? Math.atan2(ws.dir.x, ws.dir.z) : Math.atan2(pp.x - ws.x, pp.z - ws.z);
        pose = { x: ws.x, y: controllerManager.getGroundHeight(ws.x, ws.z, 'person'), z: ws.z, heading, speed: v, ease: 7 };
      } else {
        const at = spotOf(a.at), x = at.x + (a.off ? a.off[0] : 0), z = at.z + (a.off ? a.off[1] : 0);
        pose = { x, y: controllerManager.getGroundHeight(x, z, 'person'), z, heading: a.face === 'player' ? Math.atan2(p.x - x, p.z - z) : a.heading || 0, ease: 7 };
      }
      acts.push({ key: a.key, id: a.who ? STORY_CAST[a.who] : a.model, pose, anim: a.anim || 'idle' });
    }
    let seenNow = false;
    for (const w of s.watch || []) {
      const wp = watcherPose(w, m);
      stepWatchers(w, m, dt);
      acts.push({ key: w.key, id: w.model, pose: { x: wp.x, y: controllerManager.getGroundHeight(wp.x, wp.z, 'person'), z: wp.z, heading: wp.heading }, anim: wp.anim });
      const c = cone(w.key, w.fov, w.range);
      c.visible = true;
      // the view cone lies on the ground, following the hill (its vertices are raised to the terrain under them)
      const gy0 = terrainHeight(wp.x, wp.z);
      c.position.set(wp.x, gy0 + 0.1, wp.z);
      c.rotation.set(0, wp.heading, 0);
      {
        const pa = c.geometry.attributes.position, sh = Math.sin(wp.heading), ch = Math.cos(wp.heading);
        for (let i = 0; i < pa.count; i++) {
          const lx = pa.getX(i), lz = pa.getZ(i);
          pa.setY(i, terrainHeight(wp.x + lx * ch + lz * sh, wp.z - lx * sh + lz * ch) - gy0 + 0.16);
        }
        pa.needsUpdate = true;
      }
      const dx = p.x - wp.x, dz = p.z - wp.z, d = Math.hypot(dx, dz);
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - wp.heading), Math.cos(Math.atan2(dx, dz) - wp.heading)));
      const sees = d < w.range && off < (w.fov / 2) * D2R;
      c.material.opacity = sees ? 0.42 : 0.2;
      if (sees) { seenNow = true; m.seen += dt * (1.4 - (0.9 * d) / w.range); }
    }
    if (s.watch) {
      if (!seenNow) m.seen = Math.max(0, m.seen - dt * 0.3);
      if (m.seen >= 1) return fail(s.seenText || 'Kestrel made you. They know you\'re back.');
    }
    showActors(acts);
    // timed lines (Davo talking in the car)
    while (s.lines && m.said < s.lines.length && chainOpen(s.lines[m.said][1], s.lines[m.said][0] - m.stepT)) {
      const [, who, text] = s.lines[m.said++];
      sub(`${who}: ${text}`, 4.5);
      chainSay(who, text);
    }
    // housemate stories on the drive, once the step's own lines are said: a new one every so often
    if (s.chatter && driving() && !phone.busy && m.said >= (s.lines?.length || 0)) {
      m.chatAt ??= m.stepT + 7;
      if (m.stepT >= m.chatAt && chainOpen(s.chatter, 0)) {
        const text = tellStory(s.chatter);
        if (text) { sub(`${s.chatter}: ${text}`, Math.max(4.5, text.length / 14)); chainSay(s.chatter, text); }
        m.chatAt = m.stepT + 15;
      }
    }
    pursuer.update(dt);
    if (pursuer.active && !pursuer.parked) {
      placeMarker(targetMarkers[0], pursuer.position, 1.2);
      for (let k = 1; k < targetMarkers.length; k++) targetMarkers[k].visible = false;
    }
    if (choiceOpen) { controllerManager.resetInput(); return; }
    if (m.timer > 0) {
      m.timer -= dt;
      elTimer.hidden = false;
      const t = Math.max(0, Math.ceil(m.timer));
      elTimer.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      if (m.timer <= 0) return fail('Out of time.');
    } else elTimer.hidden = true;

    if (s.ambush && !m.ambushed && gameplay?.combat) { // armed men waiting at the marker open up as you come near (no marker: round where the step began)
      const ag = s.at ? resolve(s.at) : m.from;
      if (Math.hypot(p.x - ag.x, p.z - ag.z) < (s.ambush.near || 110)) { m.ambushed = true; gameplay.combat.spawnGroup(ag, s.ambush.n, s.ambush.weapons, (x, z) => !!blockAt(x, z), [10, 22]); }
    }
    let done = false;
    if (s.evade) {
      s.during?.(dt, m.stepT, pursuer);
      const d = s.evade.dist ? s.evade.dist(pursuer) : pursuer.distance();
      if (d > s.evade.lose) m.clear += dt; else m.clear = Math.max(0, m.clear - dt * 2);
      elObjective.textContent = m.clear > 0 ? `${s.text} Clear: ${m.clear.toFixed(1)} / ${s.evade.hold} s` : `${s.text} (${Math.round(d)} m)`;
      if (m.clear >= s.evade.hold) {
        for (const t of targetMarkers) t.visible = false;
    rooArrow.visible = false;
        pursuer.stop();
        if (s.say) sub(s.say, 5);
        return nextStep();
      }
      return;
    }
    if (m.replyT > 0) { m.replyT -= dt; if (m.replyT <= 0) nextStep(); return; }
    if (s.choice || s.talk) return;
    ally.update(dt, s.ally, m.targets, s.keepOut);
    s.during?.(dt, m.stepT); // (a step's own goings-on while it is played: Vince driving off, js/story/rat8.js)
    leader.update(dt);
    if (s.ride) return stepRide(m, s, dt);
    if (s.roo?.chase && roo?.active) {
      const q = roo.position, d = roo.distance();
      targetMarkers[0].visible = false;
      rooArrow.visible = true;
      rooArrow.position.set(q.x, q.y + 5.4 + Math.sin(m.stepT * 4) * 0.15, q.z);
      if (mapSystem) mapSystem.waypoint = { x: q.x, z: q.z, name: 'Big Kev' };
      if (d > CHASE.lose) m.lost += dt; else m.lost = Math.max(0, m.lost - dt);
      if (d > CHASE.warn && !m.warned) { m.warned = true; const t = 'You are losing him. Foot down, or we start again.'; sub(`Kirra: ${t}`, 4); chainSay('Kirra', t); }
      if (d < CHASE.warn * 0.6) m.warned = false;
      const slim = m.stepT > 6; // (the card shrinks to one short line: he runs right under it)
      if (slim) delete elObjective.dataset.job;
      elObjective.textContent = `${slim ? 'Big Kev' : s.text} (${Math.round(d)} m)${m.lost > 0 ? `  LOSING HIM ${Math.ceil(CHASE.hold - m.lost)}` : d > CHASE.warn ? '  FALLING BEHIND' : ''}`;
      if (m.lost > CHASE.hold) return retryChase(m);
      if (roo.arrived && d < CHASE.catch) {
        targetMarkers[0].visible = false;
        if (s.say) { sub(s.say, 5); const sm = /^([\w ]+): "(.*)"$/.exec(s.say); if (sm) voices?.sayText(sm[2], { subtitle: false, who: sm[1] }); }
        return nextStep();
      }
      return;
    }
    if (s.roo && roo?.active) {
      const q = roo.position, left = s.roo.hits - rooHits;
      if (mapSystem) mapSystem.waypoint = { x: q.x, z: q.z, name: 'Big Kev' };
      elObjective.textContent = `${s.text}  DARTS ${'\u25A0'.repeat(rooHits)}${'\u25A1'.repeat(Math.max(0, left))}${rooFlat ? `  FLATTENED ${rooFlat}` : ''}`;
      if (left <= 0 && (s.roo.flee ? m.stepT - rooAt > 1.8 : roo.asleep)) {
        if (s.roo.flee) roo.goTo(ROO_ROUTES[s.roo.flee], { speed: 17 });
        if (s.say) { sub(s.say, 5); const sm = /^([\w ]+): "(.*)"$/.exec(s.say); if (sm) voices?.sayText(sm[2], { subtitle: false, who: sm[1] }); }
        return nextStep();
      }
      return;
    }
    if (s.lead && !s.lead.hold) {
      // following or chasing: a red beam over them, the distance in the objective, lost if they get too far ahead
      const L = s.lead, d = leader.distance(), q = leader.position;
      placeMarker(targetMarkers[0], q, 1.2);
      if (mapSystem) mapSystem.waypoint = { x: q.x, z: q.z, name: 'Target' };
      if (d > L.far) m.lost += dt; else m.lost = Math.max(0, m.lost - dt);
      if (m.lost > (L.farHold || 5)) return fail(L.lostText || 'You lost them.');
      const close = L.near && d < L.near && !leader.arrived && m.stepT > 6; // (a moment's grace while it pulls out)
      if (close) m.seen += dt / (L.nearHold || 3); else m.seen = Math.max(0, m.seen - dt * 0.3);
      if (m.seen >= 1) return fail(L.seenText || 'They saw you coming.');
      elObjective.textContent = `${s.text} (${Math.round(d)} m)${close ? '  TOO CLOSE' : d > L.far * 0.8 ? '  FALLING BEHIND' : ''}`;
      if ((leader.arrived && d < (L.end || 14)) || (L.catch && d < L.catch)) {
        leader.halt();
        targetMarkers[0].visible = false;
        if (s.say) {
          sub(s.say, 5);
          const sm = /^([\w ]+): "(.*)"$/.exec(s.say);
          if (sm) voices?.sayText(sm[2], { subtitle: false, who: sm[1] });
        }
        return nextStep();
      }
      return;
    }
    if (s.watch && m.seen > 0.05) {
      const n = Math.min(5, Math.ceil(m.seen * 5));
      const meter = `  SEEN ${'■'.repeat(n)}${'□'.repeat(5 - n)}`;
      if (!elObjective.textContent.endsWith(meter)) elObjective.textContent = s.text + meter;
    } else if (s.watch && elObjective.textContent !== s.text && !/Get out/.test(elObjective.textContent)) elObjective.textContent = s.text;
    const stealOk = !s.steal || (gameplay && gameplay.driving && (s.steal === 'any' || gameplay.driving.bodyType === s.steal));
    if (RAT && !m.cutDone && s.at && s.car && !s.lead && !s.evade && m.metres > 650 && driving() && !s.trip) longDrive(m, s, p);
    if (s.targets && m.targets) {
      const left = m.targets.filter((q) => !q.dead);
      targetMarkers.forEach((tm, i) => {
        const q = left[i];
        if (q) placeMarker(tm, { x: q.x, z: q.z }, 0.8);
        else tm.visible = false;
      });
      if (left[0] && mapSystem) mapSystem.waypoint = { x: left[0].x, z: left[0].z, name: 'Target' };
      const grace = controlGraceLeft(s, m.stepT);
      elObjective.textContent = grace > 0 ? `Get ready — ${Math.ceil(grace)}s. ${left.length} left.` : `${s.text} ${left.length} left.`;
      done = left.length === 0 || (!!s.enough && m.stepT > s.enough.after && left.length <= s.enough.left); // (or long enough, with most of them down)
      if (done) for (const tm of targetMarkers) tm.visible = false;
    } else if (s.talkTo) {
      const n = counters.talk - m.count0.talk;
      elObjective.textContent = `${s.text} ${n} / ${s.talkTo}`;
      done = n >= s.talkTo;
    } else if (s.rob) {
      const n = counters.rob - m.count0.rob;
      elObjective.textContent = `${s.text} ${n} / ${s.rob}`;
      done = n >= s.rob;
    } else if (s.steal && !s.at) {
      done = stealOk;
    } else if (s.at && s.steal && !stealOk) {
      elObjective.textContent = `${s.text} (You need the ute.)`;
    } else if (s.enter) {
      done = !!roomOf(s)?.inside; // (the door of the Quiet Room, js/interiors.js, or with room: 'casino' Crown Casino's)
    } else if (s.leave) {
      done = !roomOf(s)?.inside && !roomOf(s)?.fading; // (out through the room's door, onto the street)
    } else if (s.at) {
      const g = resolve(s.at);
      const inside = Math.hypot(p.x - g.x, p.z - g.z) < s.r;
      const modeOk = (!s.car || driving()) && (!s.foot || controllerManager.activeMode === 'person') && (!s.inside || !!roomOf(s)?.inside);
      if (inside && !modeOk && s.foot) elObjective.textContent = `${s.text} (Get out of the car first.)`;
      if (inside && modeOk) {
        if (s.wait) {
          m.wait += dt;
          elObjective.textContent = `${s.text} ${Math.max(0, s.wait - m.wait).toFixed(1)} s`;
          done = m.wait >= s.wait;
        } else done = true;
      } else if (s.wait) m.wait = 0;
    } else if (s.away) {
      done = Math.hypot(p.x - m.from.x, p.z - m.from.z) > s.away;
    } else if (s.car) {
      done = driving();
    }
    if (done && s.lines && !s.at && m.said < s.lines.length) done = false; // already in a car: the step's lines are still said
    if (done && s.heard && chain.busy && nowS() < chain.hard) done = false; // and the last one is heard out
    if (done) {
      if (s.say) {
        sub(s.say, 5);
        const sm = /^([\w ]+): "(.*)"$/.exec(s.say); // 'Davo: "..."': said aloud too (a recording, or the browser's voice)
        if (sm) voices?.sayText(sm[2], { subtitle: false, who: sm[1] });
      }
      nextStep();
    }
  }

  const api = {
    update,
    /** A call is on its way (js/story/bridges.js): 'drive' (take a drive), 'ring' or 'talk' (js/autoplay.js) */
    get waiting() { return bridge.waiting ? bridge.wait.phase : null; },
    /** A part of the story is about to open by itself */
    get opening() { return !!chainJob; },
    /** Skip the current job (HUD button, pause menu): see skipJob() */
    skipMission() { return skipJob(); },
    /** The job a skip would apply to (index), or -1 */
    get skippable() { return skipTarget(); },
    get failCounts() { return { ...fails }; },
    sub,
    /** Take a tip back down, if it is still the one showing */
    clearSub(text) { if (elSub.textContent === text) { subT = 0; elSub.textContent = ''; } },
    /** gameplay.js and the traffic, once they exist; gameplay reports talks and hold-ups here */
    attach(g, t) {
      gameplay = g; traffic = t;
      if (RAT && MISSIONS[0].opener && save.progress === 0 && !new URLSearchParams(location.search).get('rat')) { // (?rat=N starts its own part: js/main.js)
        storyMode = true; chainJob = { n: 0, t: 2 }; } // (the new story opens by itself)
      else if (RAT) { storyMode = true; if (!new URLSearchParams(location.search).get('rat') && save.progress > 0 && save.progress < TOTAL) chainJob = { n: save.progress, t: 2 }; } // (carried on where it was, by itself)
      // a new game was asked for (below): on foot at the story's first spot, whatever the last game left behind
      let fresh = false;
      try { fresh = sessionStorage.getItem(NEW_KEY) === '1'; sessionStorage.removeItem(NEW_KEY); } catch { /* storage unavailable */ }
      if (fresh) {
        g.leaveCarNow?.();
        const q = PLACES.M1_PLAYER, e = controllerManager.entities.person;
        e.position.set(q.x, controllerManager.getGroundHeight(q.x, q.z, 'person'), q.z);
        e.heading = Math.atan2(PLACES.DOCK_COLLINS.x - q.x, PLACES.DOCK_COLLINS.z - q.z); // facing Davo and the first marker
        if (e.mesh) e.mesh.position.copy(e.position);
      }
    },
    /** Start the story again from the top: cash, progress, choices, the till and where you stood are all wiped, and
     *  the page reloads into the intro */
    newGame() {
      try {
        for (const k of [SAVE_KEY, SAVE_KEY_V1, 'gta-melbourne3d-till-v1', 'gta-melbourne3d-robbed', 'melbourne-player-state', 'gta-melbourne3d-intro-seen']) localStorage.removeItem(k);
        sessionStorage.setItem(NEW_KEY, '1');
      } catch { /* storage unavailable */ }
      save = clean(null);
      persist = () => {}; // (nothing written between here and the reload)
      const u = new URL(location.href);
      if (u.searchParams.get('rat')) { u.searchParams.delete('rat'); location.href = u.href; } // (from the first part, not the one in the address)
      else location.reload();
    },
    /** The player fired (gameplay.js): shots during a stealth step blow the job */
    onGunfire() {
      const st = mission && !cut && mission.si >= 0 ? mission.def.steps[mission.si] : null;
      if (st && st.watch) fail(st.shotText || 'Kestrel made you. They heard the shots.');
    },
    /** The player was killed (js/gameplay.js): where they wake, and the job lost */
    respawnSpot() { return giverSpot(mission ? mission.def : MISSIONS[cur()]); },
    failJob(why) { if (mission) fail(why); },
    onTalk(robbed) { if (robbed) counters.rob++; else counters.talk++; },
    addMoney(n) { save.money += n; persist(); showMoney(); },
    /** Hidden stashes found so far (js/stashes.js; saved with the game, wiped by New game) */
    get stashes() { return save.stashes.slice(); },
    collectStash(k) { if (!save.stashes.includes(k)) { save.stashes.push(k); persist(); } },
    resetStashes() { save.stashes = []; persist(); },
    missions: MISSIONS,
    /** "Who sold you out?": what has been found out so far (shown under the Jobs list) */
    clues() { return clueLines((id) => isDone(MISSIONS.findIndex((m) => m.id === id))); },
    /** A side story's state for the Jobs list: 'done', 'locked' or 'open' (null for the story's own jobs) */
    openState(i) { return !MISSIONS[i]?.open ? null : isDone(i) ? 'done' : isLocked(i) ? 'locked' : 'open'; },
    messages,
    get progress() { return save.progress; },
    /** Story choices made so far (saved) */
    get flags() { return { ...save.flags }; },
    /** The tail's footprint (for the player on foot), or null */
    /** The kangaroo on the loose, for the guns (js/gameplay.js trace) and for checks */
    get beast() { return roo?.active && mission?.def.steps[mission.si]?.roo ? { rayHit: roo.rayHit, hit: rooHit } : null; },
    get roo() { return roo; },
    /** A drive to a place with nothing to chase, tail, fight, hide from or beat the clock at */
    get plainDrive() { return isPlainDrive(); },
    get beastBody() { return roo?.active ? roo.kangaroo.group : null; },
    get rooState() { return { hits: rooHits, flat: rooFlat }; },
    /** A job's own police cars that bullets can hit (js/story/heat.js) */
    pursuitCars() { return mission?.def.cars?.() || []; },
    carBoxes() { return [pursuer.box(), leader.box(), ...(mission?.def.boxes?.() || [])].filter(Boolean); }, // (and a job's own cars: rat8.js)
    /** For scripted checks: where the job is up to */
    get littleG() { return calls; },
    /** for checks: every step driven to a place, how far from the one before, and why Little G can't ring on it */
    driveSteps() {
      const rows = [];
      for (const def of MISSIONS) {
        let from = resolve(def.start);
        def.steps.forEach((s, si) => {
          if (!s.at || s.at === 'lead' || s.at === 'roo') return;
          const g = resolve(s.at), metres = Math.round(Math.hypot(from.x - g.x, from.z - g.z));
          if (s.car) rows.push({ job: def.id, side: !!def.open, si, metres, time: s.time || 0, lines: s.lines?.length || 0, chatter: s.chatter || '', bar: driveBar(def, s, metres, s.time || 0),
            before: !(def.giver === 'Little G' || def.with?.includes('Little G') || s.lead || s.watch || s.evade || s.roo || s.talk || s.lines?.length || s.actors?.some((q) => q.who === 'Little G')) });
          from = g;
        });
      }
      return rows;
    },
    debug() {
      return { mission: mission ? mission.def.name : null, step: mission ? mission.si : -1, seen: mission ? mission.seen || 0 : 0,
        clear: mission ? mission.clear || 0 : 0, ride: ride.said, tail: pursuer.active ? { ...pursuer.position, parked: pursuer.parked, dist: pursuer.distance() } : null,
        choice: !!choiceOpen, inCut: !!cut, cutLine: cut ? cut.k : -1, blackout: !!(mission && mission.blackout), lost: mission ? mission.lost || 0 : 0,
        lead: leader.active ? { ...leader.position, moving: leader.moving, arrived: leader.arrived, dist: leader.distance() } : null,
        goal: goalMarker.visible ? { x: goalMarker.position.x, y: goalMarker.position.y - 0.2, z: goalMarker.position.z } : null };
    },
    /** What the last chapter card showed, and a way to run one now (scripted checks) */
    get lastCard() { return lastCard; },
    showChapter(i) { const a = MISSIONS[i]?.after; if (a) chapterCard(a); },
    setFlag(k, v) { save.flags[k] = v; persist(); },
    /** Pick option i of the open choice (scripted checks; players use the buttons or 1-3) */
    choose(i) { choiceOpen?.pick(i); },
    /** Skip the cut scene that's playing (scripted checks) */
    skipCut() { if (cut) advanceCut(true); },
    /** Next line of the cut scene (scripted checks) */
    nextCutLine() { if (cut) advanceCut(); },
    get money() { return save.money; },
    start,
    applyCamera,
    get inCut() { return !!cut; },
    staging,
    /** For checks: where the people of the scene stand and which shot is on */
    get stage() { const q = cut || held; return q?.giver ? { giver: q.giver, spots: q.spots, shot: (cut ? q.at : q.shot)?.kind, held: !cut } : null; },
    /** The step the job is on (or null) */
    /** For scripted checks: the open job's steps, and a way to jump to one */
    get steps() { return mission ? mission.def.steps : null; },
    debugAdvance(sec) { if (mission) mission.stepT += sec; },
    debugGotoStep(i) { if (mission) { mission.si = i - 1; nextStep(); } },
    get step() { return mission && mission.si >= 0 ? mission.def.steps[mission.si] : null; },
    /** Short, explicitly requested playable handoff window for a specific mission step. */
    get combatGrace() { return controlGraceLeft(api.step, mission?.stepT); },
    /** Story mode (phone, pink marker, chained jobs); off is free roam. Saved. */
    get storyMode() { return storyMode; },
    /** The next job is on its way: the marker is up and they ring (story mode, or free roam after a job) */
    get trail() { return onStory() ? cur() : -1; },
    set storyMode(v) { storyMode = !!v; if (!storyMode) trail = false; try { if (storyMode) localStorage.setItem(STORY_KEY, '1'); else localStorage.removeItem(STORY_KEY); } catch { /* storage unavailable */ } },
    /** A job is under way */
    get onJob() { return !!mission; },
    /** The name of the job under way (or null) */
    /** ?rat: a job's title is on the screen (pop-up notes wait for it) */
    get titling() { return RAT && (bigT > 0 || !!mission?.blackout); },
    /** A passing note (the car's name): held back, with ?rat, while a title shows */
    note(text, secs) { if (RAT && (bigT > 0 || mission?.blackout)) return later(Math.max(0.3, bigT + 0.8), () => api.note(text, secs)); sub(text, secs); },
    get jobName() { return mission ? mission.def.name : null; },
    /** No shooting, aiming, talking to people or getting into cars: a cut scene, a choice or a black card is up */
    get busy() { return !!cut || !!choiceOpen || cardUp || !!(mission && (mission.blackout || mission.def.steps[mission.si]?.run)); },
    /** Start a job now, wherever the player is (the Jobs list) */
    startNow(i) {
      if (mission) fail('You walked off the job.', false);
      if (i > save.progress && !MISSIONS[i].open) { save.progress = i; persist(); } // (ahead of the story: for checks; the Jobs list keeps these locked)
      if (RAT && i < TOTAL && save.progress > i) { save.progress = i; persist(); } // (?rat: play on from here, part after part)
      focus = i < save.progress || MISSIONS[i].open ? i : null;
      start(i);
      return resolve(MISSIONS[i].start);
    },
    /** Jump to a job: its start marker becomes the next one (the pause/jobs list) */
    jumpTo(i) {
      if (mission) fail('You walked off the job.', false);
      if (i > save.progress && !MISSIONS[i].open) { save.progress = i; persist(); }
      focus = i < save.progress || MISSIONS[i].open ? i : null;
      return resolve(MISSIONS[i].start);
    }
  };
  return api;
}
