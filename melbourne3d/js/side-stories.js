// Little G and the housemate from hell: three more side stories after "Little G" (js/missions.js S1), and what the side stories
// (these and js/girlfriend.js) need from the game: the pool of housemate stories told in the car, the choice panel's notes, the
// routes their chases follow. Everything here is plain data plus a small chatter picker: no three.js, so that
// tools/melbourne/list-side-lines.mjs can read every spoken line from node (to make recordings of them later).
//
// The jobs are in the format of js/missions.js (see the top of that file). Extra to it:
//   needs: 'S2'          the job stays locked until that side story has been passed
//   step.chatter: 'Little G'   while driving on this step, that person tells the next story nobody has heard yet this session

// Places these jobs add (world metres, as js/story/places.js). NAN_BOX and NAN_PATROL_*: the footpath outside Nan's
export const SIDE_PLACES = {
  NAN_STREET: { x: 446, z: -1595, label: 'Cardigan St x Grattan St (Nan\'s place)', territory: 'CARLTON' },
  NAN_BOX: { x: 455, z: -1590, label: 'Nan\'s letterbox, Cardigan St', territory: 'CARLTON' },
  NAN_PATROL_N: { x: 455, z: -1602, label: 'Outside Nan\'s, north end', territory: 'CARLTON' },
  NAN_PATROL_S: { x: 455, z: -1566, label: 'Outside Nan\'s, south end', territory: 'CARLTON' }
};

// Routes for the chases, along the streets ([x, z]); MARKET_UTE (js/story/routes.js) is used as it is
export const SIDE_ROUTES = {
  FRYER_RUN: [[-228,860],[-296,970],[-294,973],[-333,1036],[-340,1040],[-581,1420],[-728,1638],[-743,1622],[-778,1540],[-779,1530],[-782,1527],[-891,1525],[-895,1523],[-901,1513],[-902,1508],[-907,1505],[-906,1398],[-1081,1400],[-1082,1430]],
  TESS_RUN: [[-242,-222],[-236,226],[-239,229],[-684,235],[-691,242],[-692,293],[-684,306],[-665,313],[-619,309],[-610,313],[-603,321],[-650,463],[-764,638],[-815,618],[-870,621],[-1106,732],[-1134,736],[-1139,734],[-1142,737],[-1157,739]]
};

// What the choice panel says about each choice (as js/story/choices.js)
export const SIDE_CHOICE_INFO = {
  nan_brayden: {
    who: 'Little G', ask: 'Brayden is living with Nan. How do you get him out?',
    notes: { dob: 'Free. Nan hears about the pan. Little G will mention it again.', pay: 'Costs $50. The cheapest fifty you will ever regret.',
      wifi: 'Free. Cruel, effective, legal.' }
  },
  market_buyer: {
    who: 'Hamish', ask: 'Hamish paid eighty dollars for Little G\'s PlayStation. What do you tell him?',
    notes: { refund: 'Costs $80. Hamish leaves a good review.', haunted: 'Free. Hamish believes it. Hamish believes a lot of things.' }
  },
  brayden_end: {
    who: 'Little G', ask: 'Brayden has nowhere to go. What happens to him?',
    notes: { contract: 'Free. He moves back in, on paper, with a dish roster.', nan: 'Free. Nan takes him. Nan has rules.',
      geelong: 'Costs $40 for the train. Nobody looks for anyone in Geelong.' }
  },
  tess_opener: {
    who: 'Tess', ask: 'Tess has two minutes before her timetable eats her alive. What do you say?',
    notes: { honest: 'Free. Say you would like to see her again. Plainly.', smooth: 'Free. Try to be charming. She drives trams; she has heard it.' }
  },
  tess_truth: {
    who: 'Tess', ask: 'She saw the grey Comodo. What do you tell Tess about your work?',
    notes: { truth: 'Free. All of it, roughly. It changes how the next two go.', lie: 'Free. "Hospitality." It changes how the next two go.' }
  },
  tess_family: {
    who: 'Frank', ask: 'Frank wants to know what you do for a crust.',
    notes: { bar: 'Free. Technically true.', logistics: 'Free. Technically true, if you are generous.', washing: 'Free. Say nothing about work. Offer to wash up again.' }
  },
  tess_end: {
    who: 'Tess', ask: 'Where does this leave the two of you?',
    notes: { slow: 'Free. Dinner Fridays. No dishes left overnight.', key: 'Free. She gets a key to the Quiet Room, and a say.' }
  }
};

// Stories and one-liners told on the drive. A session never hears one twice (chatterPicker)
export const CHATTER = {
  'Little G': [
    'He ate my birthday cake. The night before my birthday. Then sang to me.',
    'He used my towel as a bath mat. I found out because it had footprints.',
    'One month he paid rent in scratchies. None of them won.',
    'He had a "system" for the bins. The system was me.',
    'He borrowed my charger in June. I saw it last week on his ankle monitor cable.',
    'He got a parcel from China, addressed to me, that I paid for. It was slippers. For him.',
    'He put a traffic cone in the lounge and called it a lamp.',
    'Once he did the dishes. In the bath. With me waiting to get in it.',
    'He kept a yabby in the sink for a week. Said it was self-cleaning.',
    'He told the landlord I was subletting. To him. From him.',
    'He microwaved a sock to dry it. The microwave still smells like a foot.',
    'His girlfriend moved in for a weekend. That was eighteen months ago. She left. He kept her chair.',
    'He drank the oat milk and filled it with water. Twice. He thinks I can\'t tell.',
    'He did a podcast from the toilet. Eleven episodes. All long.',
    'He had a sourdough starter. He named it. He let it starve. He cried at it.',
    'He said he\'d fix the fly screen. He removed the fly screen.',
    'My Netflix is now in Portuguese and I am too proud to change it.',
    'He used my good pan for a candle. For "ambience". There is no ambience. There is wax.',
    'He does his own haircuts in my bathroom and leaves them there like a nest.',
    'He borrowed forty bucks to pay me back thirty.',
    'When the gas got cut off he said we were trying a raw diet.',
    'He put a lock on the fridge. My fridge. And lost the key.',
    'He once cooked fish in the kettle. I have not had tea since.',
    'He asked if I could do him a favour, then moved a whole couch into my room.'
  ],
  Tess: [
    'My old housemate did her tax on the back of a pizza box. Then recycled it.',
    'I lived with a bloke who rehearsed bagpipes. Practice chanter, he said. At two.',
    'One housemate labelled her eggs individually. With names. Gary was the fourth.',
    'I had a flatmate who only showered at other people\'s houses. Big fan of dinner parties.',
    'My last one took my bike, sold it, and asked to borrow my other bike.',
    'She kept a jar of toenail clippings. For science. She works in real estate.',
    'Never again. Now I live alone and nobody touches my yoghurt. Bliss.'
  ]
};

/** The next story by `who` that hasn't been told (null when they're all told). `told` is kept by the caller for the session */
export function chatterPicker(told = new Set(), random = Math.random) {
  return (who) => {
    const fresh = (CHATTER[who] || []).filter((t) => !told.has(t));
    if (!fresh.length) return null;
    const text = fresh[Math.floor(random() * fresh.length) % fresh.length];
    told.add(text);
    return text;
  };
}

const G = 'Little G';
const NAN = { place: 'NAN_STREET', kerb: true };
const NANBOX = { place: 'NAN_BOX', kerb: true };
const SMITH = { place: 'SMITH_GERT', kerb: true };
const MALL = { place: 'MALL', kerb: true };
const YARDS = { place: 'DUDLEY_WURU', kerb: true };
const FLAT = { place: 'STURT_SBB', kerb: true };
const SOUTH = { x: -1082, z: 1430, kerb: true };
const G_HOME = { place: 'CLAR_WHITE', kerb: true };

export const HOUSEMATE_JOBS = [
  {
    id: 'S2', act: 'Side story', name: 'Nan\'s Place', open: true, needs: 'S1', giver: G, crew: 'The West', start: { place: 'CLAR_WHITE' }, reward: 700,
    call: [G, 'Bro. Emergency. Brayden has moved in with my nan. My NAN. Clarendon Street.'],
    cut: [[G, 'She rang me. "Your friend is such a nice boy." Friend, bro. She said friend.', 'talk_angry'],
      ['You', 'How did he find your nan?'],
      [G, 'I showed him a photo of her lamingtons. Once. Three years ago.'],
      [G, 'And she keeps her bingo money in a biscuit tin by the letterbox. He knows about the tin.', 'talk_nervous'],
      ['You', 'So we get the tin first.'],
      [G, 'Quietly. If he sees you he will say you are me, and she will believe him. She is eighty-four.']],
    outro: [G, 'She says you are a lovely boy. You are in the will now. Behind Brayden.'],
    steps: [
      { text: 'Drive Little G to his nan\'s in Carlton: Cardigan St at Grattan St.', at: { place: 'NAN_STREET' }, r: 16, car: true, chatter: G,
        lines: [[2, G, 'She still calls me Gerard. Nobody calls me Gerard.']] },
      { text: 'Get out. Brayden is pacing the footpath. Get the biscuit tin from the letterbox without being seen: stay in the marker.', at: NANBOX, r: 3, wait: 3, foot: true,
        seenText: 'Brayden saw you. "G\'s mate! Nan, hide the good biscuits!"',
        watch: [{ key: 's2_brayden', model: 'Male_Adult_17', patrol: [{ place: 'NAN_PATROL_N', kerb: true }, { place: 'NAN_PATROL_S', kerb: true }], speed: 1.1, fov: 70, range: 15 }],
        say: 'Little G: "Got it. Go, go. Wait. He has stopped. He is looking at us."' },
      { text: 'Brayden.',
        talk: { who: 'Brayden', with: [G], at: NANBOX, lines: [
          ['Brayden', 'Is that the tin? I was just going to put it somewhere safe. In my pocket.'],
          [G, 'You are not living with my nan.', 'talk_angry'],
          ['Brayden', 'She does my washing, bro. She folds it. I did not know it folded.'],
          ['You', 'How long were you planning on staying?'],
          ['Brayden', 'Till Friday.']] },
        actors: [{ key: 's2_b', who: 'Brayden', at: NANBOX, off: [1.6, 1.0], face: 'player', anim: 'talk' }] },
      { text: 'Little G wants him gone.', choice: { who: G, text: "Right. You're the ideas guy. How do we get him out of Nan's?",
        options: [
          { label: 'Tell Nan about the pan.', set: { nan_brayden: 'dob' }, reply: 'Since Easter. She will not sleep. She will burn the sheets.' },
          { label: 'Give him fifty bucks to go.', cost: 50, set: { nan_brayden: 'pay' }, reply: 'You are paying him. You are paying him to leave. I need to sit down.' },
          { label: 'Change her wifi password.', set: { nan_brayden: 'wifi' }, reply: 'Oh, that is dark. He will be gone by the ad break.' }
        ] },
        actors: [{ key: 's2_b', who: 'Brayden', at: NANBOX, off: [1.6, 1.0], face: 'player', anim: 'listen' }] },
      { text: 'Get the tin to Nan at bingo on Lygon St, by Argyle Square, before the first call.', at: { place: 'ARGYLE_SQ' }, r: 16, car: true, time: 120, chatter: G,
        lines: [[3, G, 'If she misses the first game she does not talk to anyone till Sunday.']] }
    ]
  },
  {
    id: 'S3', act: 'Side story', name: 'Everything Must Go', open: true, needs: 'S2', giver: G, crew: 'The West', start: { place: 'CLAR_WHITE' }, reward: 900,
    call: [G, 'He put my whole flat on Marketplace. Every chair. Come to Clarendon Street.'],
    cut: [[G, '"Moving overseas, everything must go." I am not moving overseas. I get nervous at Geelong.', 'talk_nervous'],
      ['You', 'What has sold?'],
      [G, 'Beanbag, gone to a bloke on Smith Street. My plant, to a lady in the Mall.', 'talk_angry'],
      [G, 'PlayStation, to someone called Hamish at the market, who has a ute and no patience.'],
      ['You', 'How long have we got?'],
      [G, 'Buyers pick up in the arvo. It is the arvo. It has been the arvo for ages.']],
    outro: [G, 'Home. All of it. Except one cushion. It belongs to the Mall now.'],
    steps: [
      { text: 'Get to Smith St at Gertrude St before the beanbag leaves.', at: { place: 'SMITH_GERT' }, r: 16, car: true, time: 170, chatter: G,
        lines: [[3, G, 'It is not a good beanbag. It has a leak. It is MY leak.']] },
      { text: 'Get out and take the beanbag back.', at: SMITH, r: 4, wait: 3, foot: true },
      { text: 'Deb has the beanbag.',
        talk: { who: 'Deb', with: [G], at: SMITH, lines: [
          ['Deb', 'I paid fifteen dollars for this. It is mostly beans.'],
          [G, 'Those are my beans.', 'talk_angry'],
          ['Deb', 'You can have them. They are leaving anyway.']] } },
      { text: 'Next: the plant, on the Bourke St Mall. Get there before it goes on a tram.', at: { place: 'MALL' }, r: 16, car: true, time: 150, keepTime: false, chatter: G,
        lines: [[4, G, 'His name is Terry. The plant. He has had one leaf since May.']] },
      { text: 'Out you get. Rescue Terry the plant.', at: MALL, r: 4, wait: 3, foot: true, say: 'Little G: "Terry! Look at you. You\'ve got two leaves."' },
      { text: 'Hamish is at Queen Victoria Market with the PlayStation. Get over there.', at: { place: 'VIC_QUEEN' }, r: 20, car: true, time: 150,
        lead: { id: 'MARKET_UTE', hold: true, file: 'strainger', color: 0x2f5d8a },
        lines: [[3, G, 'If he sees me coming he will run. I have that effect on people with my stuff.']] },
      { text: 'Hamish has seen your face. He is off. Chase the blue ute!', lead: { id: 'MARKET_UTE', speed: 17, file: 'strainger', color: 0x2f5d8a, far: 210, farHold: 7, end: 40, catch: 9, lostText: 'Hamish got away with the PlayStation.' },
        lines: [[3, G, 'He is doing the speed limit. He is a criminal with manners.'], [20, G, 'My save game, bro. Seventy hours.'], [45, G, 'Dudley Street. Nobody escapes on Dudley Street.']],
        say: 'Little G: "He has pulled up. Get out. Be gentle. He is a Hamish."' },
      { text: 'Get out and walk up to Hamish.', at: YARDS, r: 4, foot: true, lead: { id: 'MARKET_UTE', hold: true },
        actors: [{ key: 's3_h', who: 'Hamish', at: YARDS, off: [1.6, 1.0], face: 'player', anim: 'nervous_idle' }] },
      { text: 'Hamish.', lead: { id: 'MARKET_UTE', hold: true },
        talk: { who: 'Hamish', with: [G], at: YARDS, lines: [
          ['Hamish', 'I have done nothing wrong. I paid eighty dollars. I have a receipt. It is a text.'],
          [G, 'It was not his to sell.', 'talk_angry'],
          ['Hamish', 'He said you had moved to Portugal.'],
          ['You', 'Does he look like he has been anywhere sunny?']] } },
      { text: 'Hamish is waiting, holding the controller like a baby.', lead: { id: 'MARKET_UTE', hold: true },
        choice: { who: 'Hamish', text: "So do I get my money back or what? I've already paired my headset.",
          options: [
            { label: 'Here is your eighty. Hand it over.', cost: 80, set: { market_buyer: 'refund' }, reply: 'Cheers. Five stars. Would get chased again.' },
            { label: 'It is haunted. Ask him.', set: { market_buyer: 'haunted' }, reply: 'Haunted? I thought the load times were a bit much. Take it. Take it!' }
          ] },
        actors: [{ key: 's3_h', who: 'Hamish', at: YARDS, off: [1.6, 1.0], face: 'player', anim: 'listen' }] },
      { text: 'Take the lot home: Little G\'s, Clarendon St at Whiteman St.', at: { place: 'CLAR_WHITE' }, r: 16, car: true, time: 170, chatter: G,
        lines: [[3, G, 'He listed the front door. Somebody has put a deposit on the front door.']] }
    ]
  },
  {
    id: 'S4', act: 'Side story', name: 'Open for Inspection', open: true, needs: 'S3', giver: G, crew: 'The West', start: { place: 'CLAR_WHITE' }, reward: 1500,
    call: [G, 'He is holding an inspection. Of my flat. With a lanyard. Clarendon Street, now.'],
    cut: [[G, 'Forty strangers in my lounge. One of them is opening my cupboards and going "hmm".', 'talk_angry'],
      ['You', 'Where did he get a lanyard?'],
      [G, 'Off a conference about drainage. He is wearing it like it means something.'],
      [G, 'And he is showing people the air fryer. As a feature. "Comes with."', 'talk_nervous'],
      ['You', 'Right. Sturt Street.']],
    outro: [G, 'Chips. Real ones. In my own fryer, in my own house. I might cry into them.'],
    steps: [
      { text: 'Get to the inspection on Sturt St, by Southbank Boulevard.', at: { place: 'STURT_SBB' }, r: 16, car: true, chatter: G,
        lines: [[2, G, 'If he says "great natural light", I will lose it. It faces a wall.']] },
      { text: 'Walk up to the door.', at: FLAT, r: 4, foot: true,
        actors: [{ key: 's4_b', who: 'Brayden', at: FLAT, off: [2.2, 1.4], face: 'player', anim: 'talk' }] },
      { text: 'Brayden is giving the tour.',
        talk: { who: 'Brayden', with: [G], at: FLAT, lines: [
          ['Brayden', 'And through here we have a lovely open plan, with a feature pan.'],
          [G, 'That is the Easter pan.', 'talk_angry'],
          ['Brayden', 'Heritage pan. Adds value.'],
          [G, 'Where is my six hundred dollars?'],
          ['Brayden', 'Funny you should ask. The bond is six hundred.'],
          ['You', 'Brayden. Everyone out.']] } },
      { text: 'Clear the queue: tell three people on the street that the flat has mould (T next to someone).', talkTo: 3,
        lines: [[1, G, 'Tell them it is black mould. Tell them it has a name.']], say: 'Little G: "They are running. One has taken a photo of the pan."' },
      { text: 'Brayden has grabbed the air fryer and jumped in a car! Get in one and chase him.', car: true, lead: { id: 'FRYER_RUN', hold: true, file: 'barrina', color: 0xc23b3b } },
      { text: 'Chase the red hatch. He has the air fryer.', lead: { id: 'FRYER_RUN', speed: 15, file: 'barrina', color: 0xc23b3b, far: 200, farHold: 7, end: 40, catch: 9, lostText: 'Brayden got away. With the air fryer. Again.' },
        lines: [[3, G, 'He has put a seatbelt on it. The air fryer. Not himself.'], [18, G, 'He is indicating. Bro indicated on the way to rob me.']],
        say: 'Little G: "He has stalled it. Course he has. He never put petrol in anything."' },
      { text: 'Get out. Walk up to him.', at: SOUTH, r: 4, foot: true, lead: { id: 'FRYER_RUN', hold: true },
        actors: [{ key: 's4_b', who: 'Brayden', at: SOUTH, off: [1.6, 1.0], face: 'player', anim: 'nervous_idle' }] },
      { text: 'Brayden.', when: { little_g: 'fryer' }, lead: { id: 'FRYER_RUN', hold: true },
        talk: { who: 'Brayden', with: [G], at: SOUTH, lines: [
          ['Brayden', 'Okay. I borrowed it again. Technically I only returned it temporarily.'],
          [G, 'You gave it back and then you took it back.'],
          ['Brayden', 'Some would call that a loan.'],
          [G, 'Some would call the police.', 'talk_angry'],
          ['Brayden', 'Funny you say that. The neighbour has.']] } },
      { text: 'Brayden.', when: { little_g: 'cash' }, lead: { id: 'FRYER_RUN', hold: true },
        talk: { who: 'Brayden', with: [G], at: SOUTH, lines: [
          ['Brayden', 'I spent your six hundred buying your air fryer back. Then I kept it. For safety.'],
          [G, 'That is not how any of those words work.', 'talk_angry'],
          ['Brayden', 'Also the pan is in the boot. He missed you.'],
          ['You', 'What is that siren?'],
          ['Brayden', 'The neighbour. She did not care for the lanyard.']] } },
      { text: 'Brayden has rung the police on himself by accident. Get a car and lose them: 220 m clear.', evade: { lose: 220, hold: 8, speed: 27, file: 'police', color: 0xf4f6f8 }, time: 170,
        lines: [[2, G, 'I have got the fryer on my lap like a child. Drive!'], [26, G, 'If they ask, it is a medical air fryer.']] },
      { text: 'Get home: Clarendon St at Whiteman St.', at: { place: 'CLAR_WHITE' }, r: 16, car: true, chatter: G,
        lines: [[3, G, 'Brayden is in the boot. By choice. He says it is the first room he has had to himself.']] },
      { text: 'Get out and walk to the door.', at: G_HOME, r: 4, foot: true,
        actors: [{ key: 's4_g', who: G, near: 'player', anim: 'idle' }] },
      { text: 'Little G has the air fryer, Brayden has nowhere to live.', choice: { who: G, text: "Okay, final answer. What do we do with him? Don't say anything with a roster unless you mean it.",
        options: [
          { label: 'He moves back in, with a contract and a roster.', set: { brayden_end: 'contract' }, reply: 'Clause one: the pan. Clause two: the pan. He is signing with the pan.' },
          { label: 'Nan takes him. Nan has rules.', set: { brayden_end: 'nan' }, reply: 'He has to be home by nine. He is thirty-one. It is beautiful.' },
          { label: 'Put him on the Geelong train.', cost: 40, set: { brayden_end: 'geelong' }, reply: 'He waved from the window. He owes the conductor money already.' }
        ] },
        actors: [{ key: 's4_b', who: 'Brayden', at: G_HOME, off: [1.8, 1.2], face: 'player', anim: 'listen' }] },
      { text: 'Brayden has one last thing.', when: { brayden_end: 'contract' },
        talk: { who: 'Brayden', with: [G], at: G_HOME, lines: [
          ['Brayden', 'I washed the pan. It took an hour. I found a fork I thought was dead.'],
          [G, 'Say it.'],
          ['Brayden', 'Rent is Friday. This Friday. Today. Here.'],
          [G, 'Oh my God. Money. From his hand. I need a chair.', 'talk_excited']] } },
      { text: 'Brayden has one last thing.', when: { brayden_end: 'nan' },
        talk: { who: 'Brayden', with: [G], at: G_HOME, lines: [
          ['Brayden', 'Nan says I have to give you this. It is six hundred dollars in bingo vouchers.'],
          [G, 'That is not money.'],
          ['Brayden', 'It is at bingo.'],
          [G, 'You know what? Fine. Fine. I am going to bingo.']] } },
      { text: 'Brayden has one last thing.', when: { brayden_end: 'geelong' },
        talk: { who: 'Brayden', with: [G], at: G_HOME, lines: [
          ['Brayden', 'Before I go. I put something in your freezer. It is for you.'],
          [G, 'If it is the pan I am ringing the police again.'],
          ['Brayden', 'It is a Cornetto. From the servo. I did not even eat the chocolate end.'],
          [G, '...Get on the train, Brayden. Get on it before I feel something.', 'talk_nervous']] } }
    ]
  }
];
