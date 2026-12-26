// js/story/rat6.js: "Breakout", part 6 of the main story (docs/story/SCRIPT_2026.md). Plain data in the step format of js/missions.js;
// its steps each switch on a piece of js/story/breakout.js (`run`), which films the scenes and runs the sneaking.
import { breakout } from './breakout.js';

export const PLACES = {}; // { ID: { x, z, label } }, ids start R6_
export const ROUTES = {}; // for `lead` steps, ids start R6_

export const JOBS = [
  {
    id: 'R6', act: '2026', name: 'Breakout', giver: 'Little G', crew: 'Pentridge', chain: true, weather: 'midnight', start: { place: 'PR_START' }, reward: 6000,
    call: ['Little G', "Bro, don't talk, just listen."],
    begin: { card: ['2026', 'Pentridge Prison · D Division'] },
    steps: [
      { text: 'Little G is ringing.', run: breakout('phone', [
        ['Little G', "Bro, don't talk, just listen. Snake's in there. He's in there for you."],
        ['You', 'I get out Friday.'],
        ['Little G', 'Not if he gets you tonight, bro. East wall, ten minutes. Bring nothing. What would you fucking bring?'],
        ['You', 'Who told you?'],
        ['Little G', 'Tess. From the pub. She heard Vince paying him. She said to say you still owe her a stool.'],
        ['You', "Who's driving?"],
        ['Little G', "...Don't worry about who's driving."]]) },
      { text: 'Sneak to the laundry. Stay out of the torches and the tower lights.', at: { place: 'PR_LAUNDRY_DOOR' }, r: 1.6, retry: { at: 'PR_START' }, run: breakout('sneak') },
      { text: 'Somebody is folding washing.', retry: { at: 'PR_LAUNDRY_DOOR' }, run: breakout('snake', [
        ['Snake', 'Callum. Vince says hello.'],
        ['You', "Tell him I'll drop in."]]) },
      { text: 'Out the back door, to the east gate. Go!', at: { place: 'PR_EAST_GATE' }, r: 3, retry: { at: 'PR_LAUNDRY_BACK' }, run: breakout('gate') },
      { text: 'Your lift.', retry: { at: 'PR_EAST_GATE' }, run: breakout('car', [
        ['Brayden', 'Hey, mate! You look heaps old!'],
        ['Little G', 'DRIVE THE FUCKING CAR, BRAYDEN!']]) }
    ]
  }
];
