// Tess Marlowe: 29, drives the 96 tram, funny, quicker than the player and nobody's prize. Four side jobs, each opening when the
// last is passed (G1..G4), with choices that change what is said later, and messages from her now and then afterwards.
// Plain data (no three.js) so that tools/melbourne/list-side-lines.mjs can read every spoken line from node.

const T = 'Tess';
const FITZ = { place: 'FITZROY_GREY', kerb: true };
const CLOCKS = { place: 'FSS', kerb: true };
const CAFE = { cafe: true, kerb: true };
const PIER = { pier: true };
const BEV = { x: -2016, z: 2344, kerb: true };
const MALL = { place: 'MALL', kerb: true };
const SWHARF = { x: -1157, z: 739, kerb: true };

export const GIRLFRIEND_JOBS = [
  {
    id: 'G1', act: 'Side story', name: 'On My Tracks', open: true, giver: T, crew: 'Route 96', start: { place: 'FITZROY_GREY' }, reward: 400,
    begin: { card: ['ON MY TRACKS', 'Fitzroy Street · St Kilda'], quick: true, car: { id: 'comodo', place: 'FITZROY_GREY', heading: Math.PI / 2 } },
    call: ['Davo', "Mate, there's a tram stopped on Fitzroy Street and the driver is yelling about a Comodo. I think it's yours."],
    cut: [[T, 'Is that your car? On my tracks?', 'talk_angry'],
      ['You', 'It is a very short park.'],
      [T, 'It is a thirty tonne tram. I have forty people and a man with a cello.'],
      [T, 'Move it. Somewhere with a painted line around it. You know what a painted line is?'],
      ['You', 'I have seen them.']],
    outro: [T, 'Text me. Not while you are driving. Especially not while you are driving.'],
    steps: [
      { text: 'Get in a car and move it off the tracks: The Esplanade at Fitzroy St.', at: { place: 'ESPL_FITZROY' }, r: 16, car: true, chatter: T,
        lines: [[2, T, 'I am on your phone because your friend Davo gave me the number. He gives it to anyone.']] },
      { text: 'She has not had a coffee since Flinders Street. Get one from the Short Black on Acland St.', at: { cafe: true }, r: 14, car: true, time: 110,
        lines: [[2, T, 'Flat white. If it has foam art, I am sending it back.']] },
      { text: 'Get the coffee back to the tram before it goes cold.', at: { place: 'FITZROY_GREY' }, r: 16, car: true, time: 110,
        lines: [[3, T, 'You are holding it flat? Good. Most people drive like they are shaking it.']] },
      { text: 'Get out and hand it over.', at: FITZ, r: 4, foot: true,
        actors: [{ key: 'g1_t', who: T, at: FITZ, off: [1.6, 1.0], face: 'player', anim: 'wait' }] },
      { text: 'Tess.',
        talk: { who: T, at: FITZ, lines: [
          [T, 'It is hot. Huh. You are better at this than parking.'],
          ['You', 'I have range.'],
          [T, 'You have a Comodo with a taped-on mirror. Tess. I drive the 96.'],
          ['You', 'Callum.'],
          [T, 'Callum. I leave in two minutes. If you have something to say, I am the timetable.']] } },
      { text: 'The doors are about to close.', choice: { who: T, text: 'Well? Two minutes is a lot of minutes on a tram. Use one.',
        options: [
          { label: 'I would like to see you again.', set: { tess_opener: 'honest' }, reply: 'Huh. Just said it. All right. Friday. Under the clocks. Do not be late, I will know.' },
          { label: 'Do you come here often?', set: { tess_opener: 'smooth' }, reply: 'Every eleven minutes. It is literally my job. Friday, under the clocks, and do better.' }
        ] },
        actors: [{ key: 'g1_t', who: T, at: FITZ, off: [1.6, 1.0], face: 'player', anim: 'listen' }] }
    ]
  },
  {
    id: 'G2', act: 'Side story', name: 'A Nice Night Out', open: true, needs: 'G1', giver: T, crew: 'Route 96', start: { place: 'FSS' }, reward: 600,
    call: [T, 'It is Friday. I am under the clocks. You have until my patience runs out, which is soon.'],
    cut: [[T, 'You are on time. That is suspicious.'],
      ['You', 'I booked a table. Acland Street.'],
      [T, 'Booked it. In St Kilda. On a Friday. You really have been away.'],
      ['You', 'How do you know I have been away?'],
      [T, 'You looked surprised by a tram. In Melbourne. Drive.']],
    outro: [T, 'Worst night out I have had since my twenty-first. Do it again next week.'],
    steps: [
      { text: 'Drive Tess to the Short Black on Acland St. You have a booking.', at: { cafe: true }, r: 16, car: true, chatter: T,
        lines: [[2, T, 'Ground rules. You do not pick the music. You do not explain Melbourne to me.'], [18, T, 'You can ask me about trams. Nobody asks me about trams.']] },
      { text: 'Get out and go to the door.', at: CAFE, r: 7, foot: true,
        actors: [{ key: 'g2_t', who: T, near: 'player', anim: 'idle' }] },
      { text: 'The café.',
        talk: { who: T, at: CAFE, lines: [
          [T, 'Chairs up. Lights off. A sign that says "Back in five".'],
          ['You', 'How long has it said that?'],
          [T, 'It is written in chalk that has been rained on. Since August.'],
          [T, 'Right. Pier. Penguins. You cannot book a penguin.']] } },
      { text: 'Take her to the end of St Kilda Pier: drive to the foot of it, then walk.', at: PIER, r: 10, foot: true,
        actors: [{ key: 'g2_t', who: T, near: 'player', anim: 'idle' }],
        lines: [[3, T, 'My nonno used to fish out here. Caught nothing for thirty years. Very happy man.']] },
      { text: 'Watch for penguins. Stay in the marker.', at: PIER, r: 10, wait: 5, foot: true,
        actors: [{ key: 'g2_t', who: T, near: 'player', anim: 'idle' }],
        lines: [[0.5, T, 'There. No. That is a chip packet.'], [3, T, 'A chip packet with a beak? No.']] },
      { text: 'There is a grey Comodo idling at the foot of the pier. Get back to your car.', car: true,
        lines: [[0.5, T, 'Is that man looking at us, or at you specifically?'], [4, 'You', 'Specifically.']] },
      { text: 'It is following. Lose the grey Comodo: 200 m clear.', evade: { lose: 200, hold: 8, speed: 27 }, time: 160,
        lines: [[2, T, 'Left at the lights. No, your other left. I have driven this road nine hundred times.'], [22, T, 'You are doing great. You are doing terribly, but confidently.']] },
      { text: 'Take her home: Bridport St at Victoria Ave, Albert Park.', at: { x: -2016, z: 2344 }, r: 18, car: true, chatter: T,
        lines: [[3, T, 'So. When we stop, you are going to tell me what that was.']] },
      { text: 'Walk her to the gate.', at: BEV, r: 4, foot: true, actors: [{ key: 'g2_t', who: T, near: 'player', anim: 'idle' }] },
      { text: 'Tess wants an answer.', choice: { who: T, text: "Grey car. Followed us. And you didn't even look surprised. So what do you actually do?",
        options: [
          { label: 'Tell her the truth. All of it, roughly.', set: { tess_truth: 'truth' }, reply: 'Roughly. Okay. Thank you for not saying "consultant". I will need a week.' },
          { label: 'Hospitality. I own a bar.', set: { tess_truth: 'lie' }, reply: 'A bar. Right. Bars famously get tailed by grey Comodos. Goodnight, Callum.' }
        ] },
        actors: [{ key: 'g2_t', who: T, at: BEV, off: [1.6, 1.0], face: 'player', anim: 'listen' }] },
      { text: 'She has one more thing.', when: { tess_truth: 'truth' },
        talk: { who: T, at: BEV, lines: [
          [T, 'Nobody has been straight with me on a first date before. Weird. I liked it.'],
          ['You', 'It was the second date.'],
          [T, 'The coffee does not count. Come to Sunday lunch. My mum makes it. Bring a cake.']] } },
      { text: 'She has one more thing.', when: { tess_truth: 'lie' },
        talk: { who: T, at: BEV, lines: [
          [T, 'I check tickets for a living. I know what a lie looks like. It looks like your eyebrows.'],
          ['You', 'What is wrong with my eyebrows?'],
          [T, 'They went to work. Sunday lunch at my mum\'s. Bring a cake. Bring the truth, if it travels.']] } }
    ]
  },
  {
    id: 'G3', act: 'Side story', name: 'Sunday at Bev\'s', open: true, needs: 'G2', giver: T, crew: 'Route 96', start: { x: -2016, z: 2344 }, reward: 800,
    call: [T, 'Sunday. Mum is cooking. Dad is waiting. Bridport Street, and do not come empty handed.'],
    cut: [[T, 'Quick briefing. Mum will feed you. Dad will interview you. He was a tow truck driver for thirty years.'],
      ['You', 'Is that bad?'],
      [T, 'He can tell what a man does by his wheels. Cake. Clarendon Street. Go.']],
    outro: [T, 'Dad said "he is all right". Dad has said that about three things. One was a lawnmower.'],
    steps: [
      { text: 'Get a cake from the South Melbourne shops, Clarendon St at Coventry St.', at: { x: -1109, z: 1433 }, r: 16, car: true, time: 130,
        lines: [[3, T, 'Not a mud cake. Mum has opinions about mud cake.']] },
      { text: 'Get out and buy it. Stay in the marker.', at: { x: -1109, z: 1433, kerb: true }, r: 4, wait: 3, foot: true },
      { text: 'Back to Bridport St before the roast is carved.', at: { x: -2016, z: 2344 }, r: 16, car: true, time: 130, chatter: T,
        lines: [[3, T, 'If Dad asks how we met, you parked badly. That is the whole story. Do not improve it.']] },
      { text: 'Knock on the door.', at: BEV, r: 4, foot: true,
        actors: [{ key: 'g3_b', who: 'Bev', at: BEV, off: [1.6, 1.0], face: 'player', anim: 'wave' }] },
      { text: 'Bev and Frank.', when: { tess_truth: 'truth' },
        talk: { who: 'Bev', with: ['Frank', T], at: BEV, lines: [
          ['Bev', 'You must be Callum. A sponge. Lovely. Frank, he brought a sponge.'],
          ['Frank', 'Tess says you do something you cannot say at the table.'],
          [T, 'I said you would not like it at the table, Dad.'],
          ['Frank', 'I towed cars for thirty years. I have heard worse than you at this table.'],
          ['Bev', 'Sit. Eat. Confess after.']] } },
      { text: 'Bev and Frank.', when: { tess_truth: 'lie' },
        talk: { who: 'Bev', with: ['Frank', T], at: BEV, lines: [
          ['Bev', 'You must be Callum. A sponge. Lovely. Tess says you have a bar.'],
          ['Frank', 'What sort of bar parks on tram tracks?'],
          [T, 'He parks on tracks in a personal capacity, Dad.'],
          ['Frank', 'I will be watching you eat.'],
          ['Bev', 'Everyone eats. Then everyone lies less.']] } },
      { text: 'Offer to do the washing up. Stay in the marker while you scrub.', at: BEV, r: 3, wait: 7, foot: true,
        lines: [[0.5, 'Frank', 'No soaking. In this house, we do not soak. Wash it or it wins.'], [4, T, 'He is testing you. Every bloke says he will soak it.']] },
      { text: 'Frank wipes his hands.',
        talk: { who: 'Frank', with: [T], at: BEV, lines: [
          ['Frank', 'Right. You washed the roasting tray. That is something. Now.']] },
        actors: [{ key: 'g3_f', who: 'Frank', at: BEV, off: [1.6, 1.0], face: 'player', anim: 'talk' }] },
      { text: 'Frank is waiting.', choice: { who: 'Frank', text: 'What do you do for a crust, Callum? Say it to my face.',
        options: [
          { label: 'I run a bar in Flinders Lane.', set: { tess_family: 'bar' }, reply: 'Flinders Lane. Bad parking. Figures. I will come in and have one.' },
          { label: 'Logistics.', set: { tess_family: 'logistics' }, reply: 'Logistics. That is what my cousin said. He is in Barwon. Lovely bloke.' },
          { label: 'Right now I do your dishes.', set: { tess_family: 'washing' }, reply: 'Ha. All right. There is a lasagne tray from Christmas with your name on it.' }
        ] },
        actors: [{ key: 'g3_f', who: 'Frank', at: BEV, off: [1.6, 1.0], face: 'player', anim: 'listen' }] },
      { text: 'Tess walks you out.', when: { tess_truth: 'truth' },
        talk: { who: T, at: BEV, lines: [
          [T, 'You told him nothing and he likes you. That is a skill. A worrying one.'],
          ['You', 'Is he going to be a problem?'],
          [T, 'He has already written down your rego. So, yes, lovingly.']] } },
      { text: 'Tess walks you out.', when: { tess_truth: 'lie' },
        talk: { who: T, at: BEV, lines: [
          [T, 'Davo rang while you were washing up. On my phone. Again.'],
          ['You', 'What did he say?'],
          [T, 'Everything. Not a bar, then. Well, a bar, plus. You could have just said.', 'talk_angry'],
          ['You', 'I did not want you to run.'],
          [T, 'I drive a tram. I cannot run. I can only stop very slowly. Next time, tell me.']] } }
    ]
  },
  {
    id: 'G4', act: 'Side story', name: 'Last Service', open: true, needs: 'G3', giver: T, crew: 'Route 96', start: { place: 'MALL' }, reward: 2000,
    call: [T, 'Davo says the grey Comodo boys want your bar takings. Bourke Street Mall. Now. I have a plan.'],
    cut: [[T, 'Two blokes, one grey Comodo, watching your car. Your car is clamped. I checked. It is very clamped.', 'talk_nervous'],
      ['You', 'So what is the plan?'],
      [T, 'I drive. You bring a second car and follow. They watch you, not the girl in the ute with the bag.'],
      ['You', 'You have done this before?'],
      [T, 'I drive thirty tonnes through this mall at lunchtime on Saturdays. This is a holiday.', 'talk_excited']],
    outro: [T, 'Still the best thing I have ever done on a day off. Do not tell Mum. Tell Mum a bit.'],
    steps: [
      { text: 'Get a car. Any car (F by one, or the CAR button).', car: true,
        lines: [[0.5, T, 'Not that one. That one smells like a kebab. Actually, that one is fine.']] },
      { text: 'Tess is pulling out of the Mall in her ute. Stay with her and do not lose her.',
        lead: { id: 'TESS_RUN', speed: 15, file: 'strainger', color: 0xb23a2e, far: 190, farHold: 7, end: 40, lostText: 'You lost Tess. She is going to mention this for years.' },
        lines: [[3, T, 'Stay close. I signal. I am the only person in Victoria who signals.'], [17, T, 'Yellow light. I am going. You are going. Nobody tell my depot.'],
          [33, T, 'Down to the Wharf. If they follow me, you cut them off. If they follow you, well. Bless.']],
        say: 'Tess: "Parked. Bag is in the boot. Now the fun bit. They are behind you."' },
      { text: 'You are the decoy. Draw the grey Comodo off: lose it, 220 m clear.', evade: { lose: 220, hold: 8, speed: 29 }, time: 170,
        lines: [[2, T, 'Do not go past Flinders Street, it is all tram stops and tourists.'], [20, T, 'Right at the next one. Now. Good. See, you listen.']] },
      { text: 'Meet Tess back at her ute, by Clarendon St at Whiteman St.', at: { x: -1157, z: 739 }, r: 18, car: true,
        lines: [[3, T, 'I counted it. Twice. You were short forty bucks. I am putting that down to you.']] },
      { text: 'Get out. She is leaning on the bonnet.', at: SWHARF, r: 4, foot: true,
        actors: [{ key: 'g4_t', who: T, at: SWHARF, off: [1.6, 1.0], face: 'player', anim: 'wait' }] },
      { text: 'Tess.', when: { tess_truth: 'truth' },
        talk: { who: T, at: SWHARF, lines: [
          [T, 'You know what I liked? You told me first. So when it went pear shaped, I already had a plan.'],
          ['You', 'You had a plan?'],
          [T, 'I have had three since the pier. This was number two.'],
          [T, 'Come here.'],
          [T, 'That is a cheek kiss. Do not make it weird.']] } },
      { text: 'Tess.', when: { tess_truth: 'lie' },
        talk: { who: T, at: SWHARF, lines: [
          [T, 'You fibbed, I found out, and I still came. Do you know how rare that is?'],
          ['You', 'I am beginning to.'],
          [T, 'Next time I get the whole story, first. Then I save you. In that order.'],
          [T, 'Come here.'],
          [T, 'Cheek. You earn the rest of your face.']] } },
      { text: 'She is waiting.', choice: { who: T, text: 'So. Where does this leave us? Say something better than "do you come here often".',
        options: [
          { label: 'Dinner Fridays. No dishes left soaking.', set: { tess_end: 'slow' }, reply: 'Fridays. You know what is on Friday? Rent. Do not tell Little G I said that.' },
          { label: 'Take a key to the bar. You run things better than me.', set: { tess_end: 'key' }, reply: 'A key. Good. First thing I am doing is moving the jukebox. It is in the wrong spot.' }
        ] },
        actors: [{ key: 'g4_t', who: T, at: SWHARF, off: [1.6, 1.0], face: 'player', anim: 'listen' }] }
    ]
  }
];

// After G4, every so often when nothing else is going on: Tess rings or texts. `when` picks the ones that fit the choices made
export const TESS_MESSAGES = [
  { text: 'On the 96. A man is eating a whole rotisserie chicken in the first car. Thinking of you.' },
  { text: 'Did you move your car? Answer honestly. I have a camera on the front of my tram.' },
  { text: 'Mum wants to know if you eat lamb. I said you eat what you are given.' },
  { text: 'Finished at nine. There is a sausage sizzle at Bunnings and I am not too proud.' },
  { text: 'Somebody rang the bell for a stop we do not have. I blame you somehow.' },
  { text: 'The penguins were at the pier tonight. Thousands. You missed all of them.' },
  { text: 'Dad asked for your rego again. He says it is for a Christmas card.', when: { tess_family: 'logistics' } },
  { text: 'Dad is coming to your bar. Hide whatever a tow truck driver should not see.', when: { tess_family: 'bar' } },
  { text: 'Lasagne tray. Christmas. Still waiting. He says you promised.', when: { tess_family: 'washing' } },
  { text: 'I moved the jukebox. Gus had feelings about it. He is fine now.', when: { tess_end: 'key' } },
  { text: 'It is Friday. You are cooking. Do not say toast.', when: { tess_end: 'slow' } },
  { text: 'You told me the truth again today. Keep that up, it suits you.', when: { tess_truth: 'truth' } }
];
