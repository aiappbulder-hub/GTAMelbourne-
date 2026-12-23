// "Big Kev": the red kangaroo that kicked its way out of Melbourne Zoo (js/zoo.js), and the job of catching it. It is a plain-data
// side story (the format is at the top of js/missions.js), with one kind of step of its own:
//   step.roo: { route, speed, hits, flee, label }   the kangaroo is loose along ROO_ROUTES[route] (js/kangaroo-rampage.js): it
//     boxes and kicks whoever it reaches, jumps on cars (they burn after a few) and goes for the player on foot. `hits` darts end
//     the step: it bolts along ROO_ROUTES[flee], or, without a flee, goes to sleep. Kirra hands over the zoo's tranquilliser rifle (js/weapons.js 'dart'); nothing else stops him.
//   step.rooStay: true   it stays where it is (asleep) while people talk
import { ZOO_PLACES } from './zoo-plan.js';

export const ROO_PLACES = { ...ZOO_PLACES,
  ZOO_CAR: { x: 34, z: -3487, label: 'Elliott Avenue, outside the zoo', territory: 'PARKVILLE' },
  ROO_BREAK: { x: -339, z: -3780, label: 'The broken fence, Melbourne Zoo', territory: 'PARKVILLE' },
  ROO_UTE: { x: -326, z: -1585, label: 'Flemington Rd x Elizabeth St (Haymarket)', territory: 'PARKVILLE' }
};
const ELIZABETH = [[-240, -1015], [-239, -900], [-240, -700], [-246, -500], [-243, -300], [-240, -250]];
export const ROO_ROUTES = {
  ELIZABETH, // from the market down to the Mall
  MALL: [[-222, -232], [-150, -233], [-80, -233], [-6, -232], [0, -200], [1, -110], [1, 0], [1, 116], [2, 190]], // through the Mall, then Swanston St
  STATION: [[4, 212], [8, 240], [9, 262], [13, 290], [14, 312], [14, 330]], // Flinders St Station, on to the bridge
  FLEE_MALL: [[-229, -232], [-180, -233], [-60, -233], [0, -225], [1, -60]],
  FLEE_STATION: [[2, 200], [7, 236], [13, 290], [14, 340]]
};

const K = 'Kirra';
export const ROO_CHOICE_INFO = {
  kev_end: { who: K, ask: 'Kev is asleep on Swanston Street. Where does he wake up?', notes: { zoo: 'Free. Home, with a higher fence. A much higher fence.', bush: 'Free. The Grampians. No fence at all.', fighter: 'Free. Kirra will think about it for exactly one second.' } }
};
export const ZOO_JOBS = [{
  id: 'Z1', act: 'Side story', name: 'Big Kev', open: true, giver: K, crew: 'Melbourne Zoo', start: { place: 'ZOO_GATE' }, reward: 2500,
  begin: { card: ['BIG KEV', 'Melbourne Zoo · Parkville'], quick: true, car: { id: 'comodo', place: 'ZOO_CAR', heading: 2.6 } },
  call: [K, "Hi, it's Kirra from Melbourne Zoo. Do you own a car, and are you scared of kangaroos? Main gate. Hurry."],
  cut: [[K, 'Thank God. Big Kev is out. Ninety kilos, red, and he is in a mood.', 'talk_nervous'],
    ['You', 'Kev is a kangaroo.'],
    [K, 'Kev is a problem. A kid called him a big rabbit. He stared at that kid for an hour. Then he kicked a hole in the fence.', 'talk_angry'],
    ['You', 'Can he do that?'],
    [K, 'He can do that to a car. He is heading for the city and he is hitting everybody he meets.', 'talk_nervous'],
    [K, 'Take the dart rifle. It is loaded. It takes a few. The first one just makes him angrier.'],
    ['You', 'What do I do if he comes at me?'],
    [K, 'When he rears back, move. If he hugs you, that is not a hug.']],
  outro: [K, 'Free zoo for life. You, a guest, and nobody who says the word rabbit.'],
  steps: [
    { give: 'dart', text: 'See how he got out: the broken fence on the west side, by the kangaroo yard.', at: { place: 'ROO_BREAK' }, r: 12,
      lines: [[2, K, 'Left along the fence. Follow the screaming. That is mostly the baboons.']],
      say: 'Kirra: "He did not go over it. He went through it. That is a choice."' },
    { text: 'Drive south and follow the damage: Flemington Rd at Elizabeth St.', at: { place: 'ROO_UTE' }, r: 18, car: true,
      lines: [[2, K, 'I am on your phone. Police scanner says a kangaroo has just overtaken a tram on Royal Parade.'],
        [16, K, 'He has kicked a cyclist into a hedge. The cyclist is fine. The hedge is not.'],
        [32, 'Little G', 'Bro. Bro. There is a kangaroo on the news and it is winning. Where are you? Do not answer that.'],
        [48, K, 'He has had nothing to eat since lunch. That makes it worse. It makes everything worse.']] },
    { text: 'A tradie is yelling at his ute. Get out and ask him.', at: { place: 'ROO_UTE', kerb: true }, r: 5, foot: true,
      actors: [{ key: 'z_dz', who: 'Dazza', at: { place: 'ROO_UTE', kerb: true }, off: [1.6, 0.8], face: 'player', anim: 'talk_angry' }] },
    { text: 'The tradie.', talk: { who: 'Dazza', at: { place: 'ROO_UTE', kerb: true }, lines: [
      ['Dazza', 'He looked me in the eye, mate. Then he jumped on my ute. Twice. The second one was just for him.', 'talk_angry'],
      ['You', 'Which way?'],
      ['Dazza', 'Down Elizabeth, past the market. He has got a bread roll. It was my bread roll.'],
      ['You', 'I will see what I can do about the roll.']] } },
    { text: 'Get to Queen Victoria Market: Elizabeth St at Therry St.', at: { place: 'ELIZ_THERRY' }, r: 26, car: true,
      lines: [[2, K, 'Reports from the market. He is boxing people in the queue for the doughnuts.', 'talk_nervous']] },
    { text: 'There he is! Hit Kev with a dart.', roo: { route: 'ELIZABETH', speed: 11, hits: 1, flee: 'FLEE_MALL' },
      lines: [[1, K, 'That is him! Oh, he looks awful. He looks so angry. Shoot him!', 'talk_nervous'], [14, K, 'He is jumping on the cars. If one of them starts smoking, get away from it.'], [30, K, 'He is not running away from you. He is running at everybody else.']],
      say: 'Kirra: "Good shot! He felt that. Now he is really, really cross."' },
    { text: 'He has gone for the Bourke Street Mall. Follow him: Bourke St at Elizabeth St.', at: { x: -232, z: -240 }, r: 24,
      lines: [[1, K, 'The Mall. On a shopping day. This is going to be on my performance review.']] },
    { text: 'Two more darts. Mind the kick.', roo: { route: 'MALL', speed: 10, hits: 2, flee: 'FLEE_STATION' },
      lines: [[1, 'Little G', 'Bro, I am outside the Myer window. A kangaroo has just punched a mime. People are clapping.'], [15, K, 'Stay off to the side. He can only kick what is in front of him.'], [32, K, 'He is wearing somebody\'s scarf. No, that is my scarf. He took my scarf.']],
      say: 'Kirra: "Two in him! He is slowing down. He is heading for the station. He had better not get on a train."' },
    { text: 'Finish this: Flinders Street Station, Swanston St.', at: { x: 4, z: 196 }, r: 24,
      lines: [[1, K, 'I am nearly there. I got a lift with a tram. I told them why. They drove very fast.']] },
    { text: 'Put Big Kev to sleep.', roo: { route: 'STATION', speed: 8, hits: 3 },
      lines: [[1, K, 'He has stopped running. That is not good. That means he has picked you.', 'talk_nervous'], [12, K, 'Wait for the kick, step aside, then shoot.']],
      say: 'Kirra: "He is wobbling. Give him room. Down he goes. Oh, Kev."' },
    { text: 'Kirra has caught up.', rooStay: true, talk: { who: K, at: 'roo', lines: [
      [K, 'Look at him. Like a baby. A ninety kilo baby that broke eleven cars.'],
      ['You', 'He is still holding the bread roll.'],
      [K, 'He was never running away, you know. He just wanted a day out.'],
      ['You', 'He punched a mime.'],
      [K, 'I said a day out. I did not say a nice one.']] } },
    { text: 'What happens to Kev?', rooStay: true, choice: { who: K, text: 'So. The truck is on its way. Where do I tell them to take him?', options: [
      { label: 'Home to the zoo. Bigger fence.', set: { kev_end: 'zoo' }, reply: 'Double height. And a sign: do not say rabbit.' },
      { label: 'Let him go, in the Grampians.', set: { kev_end: 'bush' }, reply: 'Two hundred kilometres of nobody to punch. He will hate it. Then he will love it.' },
      { label: 'He could fight at the Pavilion.', set: { kev_end: 'fighter' }, reply: 'No. ... He would win, though. No.' }] } }
  ]
}];
