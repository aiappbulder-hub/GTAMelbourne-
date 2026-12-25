// "Big Kev": the red kangaroo that kicked its way out of Melbourne Zoo (js/zoo.js), and the job of catching it. It is a plain-data
// side story (the format is at the top of js/missions.js), with one kind of step of its own:
//   step.roo: { route, speed, hits, flee, label }   the kangaroo is loose along ROO_ROUTES[route] (js/kangaroo-rampage.js): it
//     boxes and kicks whoever it reaches, jumps on cars (they burn after a few) and goes for the player on foot. `hits` darts end
//     the step: it bolts along ROO_ROUTES[flee], or, without a flee, goes to sleep.
//   step.roo: { chase: true, route, speed }   followed by road in the ranger's ute: the step ends when it has stopped at the
//     route's end and the player is close; left too far behind, the chase starts again. route 'RUN' is found along the streets.
//   step.ride: { who, car }   `who` walks to the passenger door and gets in; the step ends once the player is at the wheel.
// Kirra hands over the zoo's tranquilliser rifle (js/weapons.js 'dart'); nothing else stops him.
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
  BRIDGE: [[14, 330], [13, 290], [9, 262]], // back off the bridge, for the last stand
  FLEE_MALL: [[-229, -232], [-180, -233], [-60, -233], [0, -225], [1, -60]],
  FLEE_STATION: [[2, 200], [7, 236], [13, 290], [14, 340]]
};

const K = 'Kirra';
export const ROO_CHOICE_INFO = {
  kev_end: { who: K, ask: 'Kev is asleep on Swanston Street. Where does he wake up?', notes: { zoo: 'Free. Home, with a higher fence. A much higher fence.', bush: 'Free. The Grampians. No fence at all.', fighter: 'Free. Kirra will think about it for exactly one second.' } }
};
export const ZOO_JOBS = [{
  id: 'Z1', act: 'Side story', name: 'Big Kev', open: true, retired: true, // (not offered any more: js/kangaroo-player.js is Big Kev's game now)
  giver: K, crew: 'Melbourne Zoo', start: { place: 'ZOO_GATE' }, reward: 2500,
  begin: { card: ['BIG KEV', 'Melbourne Zoo · Parkville'], quick: true, car: { id: 'strainger', place: 'ZOO_CAR', heading: 2.6 } },
  call: [K, "Hi, it's Kirra, ranger at Melbourne Zoo. Can you drive a ute, and are you scared of kangaroos? Main gate. Hurry."],
  cut: [[K, 'Thank God. Big Kev is out. Four metres tall, red, and he is in a mood.', 'talk_nervous'],
    ['You', 'Kev is a kangaroo.'],
    [K, 'Kev is a problem. A kid called him a big rabbit. Then he went through the fence. Not over. Through.', 'talk_angry'],
    ['You', 'And what do I do?'],
    [K, 'You drive my ute. I point, I yell, and I hold the dart rifle. Come on.']],
  outro: [K, 'Free zoo for life. You, a guest, and nobody who says the word rabbit.'],
  steps: [
    { text: 'Walk to Kirra\'s ute and get in to drive.', at: { place: 'ZOO_CAR' }, r: 3, ride: { who: K, car: 'strainger' },
      lines: [[1, K, 'That is mine. The one with the dent. The other dents are also mine.']] },
    { text: 'Chase Big Kev south. Keep up with him.', roo: { chase: true, route: 'RUN', speed: 14 },
      lines: [[2, K, 'There he goes. South, down the parkway. Stay on him, and do not hit him, he holds grudges.', 'talk_nervous'],
        [16, K, 'You drive like a man who has never chased a marsupial. Faster.'],
        [34, K, 'Police scanner says a kangaroo has just overtaken a tram on Royal Parade. The tram is upset.'],
        [55, 'Little G', 'Bro. There\'s a kangaroo on the news and it\'s winning. Are you in that ute? Don\'t answer that.'],
        [80, K, 'Straight on for the Haymarket. He likes a roundabout. He has no idea how they work.']],
      say: 'Kirra: "Haymarket. He has stopped to yell at a tradie\'s ute. Honestly, fair."' },
    { text: 'Follow him down Elizabeth Street.', roo: { chase: true, route: 'ELIZABETH', speed: 13 },
      lines: [[1, 'Dazza', 'On your ute radio, mate. He jumped on my ute. Twice. The second one was just for him.'],
        [9, 'Dazza', 'He has got a bread roll. It was my bread roll.'],
        [16, K, 'We will see what we can do about the roll, Dazza.'],
        [24, K, 'He is jumping on cars. If one starts smoking, go round it. I am not insured for fire.']],
      say: 'Kirra: "He is turning for the Mall. On a shopping day. This is going on my performance review."' },
    { text: 'Left into the Bourke Street Mall. Stay with him.', roo: { chase: true, route: 'MALL', speed: 12 },
      lines: [[2, K, 'Left! Left into the Mall. You are allowed. I have a lanyard.'],
        [16, K, 'He is wearing somebody\'s scarf. No. That is my scarf. He took my scarf.', 'talk_angry']],
      say: 'Kirra: "Down Swanston. He is heading for Flinders Street. He had better not get on a train."' },
    { text: 'Follow him to Flinders Street Station.', roo: { chase: true, route: 'STATION', speed: 12 },
      lines: [[2, K, 'Under the clocks. Everybody meets under the clocks. He has no friends, so this is new.']],
      say: 'Kirra: "He has stopped. Out of the ute. Three darts, and step aside when he rears up."' },
    { give: 'dart', text: 'Get out and put Big Kev to sleep.', roo: { route: 'BRIDGE', speed: 8, hits: 3 }, actors: [{ key: 'z_k', who: K, near: 'player' }],
      lines: [[1, K, 'He has stopped running. That is not good. That means he has picked you.', 'talk_nervous'], [12, K, 'Wait for the kick, step aside, then shoot.']],
      say: 'Kirra: "He is wobbling. Give him room. Down he goes. Oh, Kev."' },
    { text: 'Kirra has caught up.', rooStay: true, talk: { who: K, at: 'roo', lines: [
      [K, 'Look at him. Like a baby. A four metre baby that broke eleven cars.'],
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
