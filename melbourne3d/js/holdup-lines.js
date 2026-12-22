// The hold-up's lines (js/holdup.js), a set per kind of shop. One is picked from each list at random, never the same twice running.
export const HOLDUP_LINES = {
  milkbar: {
    greet: ['G\'day love. Just the milk, is it?', 'We close in five, so make it quick.', 'Evening. Bread\'s two for one, going stale.', 'You right there, champion?'],
    you: ['Not today. Till. Now.', 'Put the Redskins down and open the register.', 'I\'ll take everything that folds.', 'Hands where I can see them, champ.'],
    react: ['Oh, you are kidding me. On a school night?', 'Easy, easy! It\'s only a milk bar!', 'Again? The bloke last week had better manners.', 'Alright! Don\'t wave that thing around.'],
    push: ['Notes in the bag. Keep the lollies.', 'Less chat, more register.', 'Do I look like I\'ve got all arvo?', 'Faster than the 96 tram. Come on.'],
    give: ['There\'s about twelve bucks and a Freddo in here.', 'Fine. But you\'re not getting a receipt.', 'My nan ran this joint. She\'d have flogged you.', 'Alright, it\'s opening. It sticks.']
  },
  servo: {
    greet: ['Pump number?', 'Two pies for seven dollars, if you\'re keen.', 'You fuelling up or just having a look?', 'Card only after midnight. Oh. Nah, cash is fine.'],
    you: ['Pump number this. Open the drawer.', 'Never mind the pies. The cash.', 'I\'m not after the loyalty points, mate.', 'Fill her up. The bag, I mean.'],
    react: ['Mate, I\'m on eighteen bucks an hour!', 'Whoa! Okay! The sausage rolls aren\'t worth it either.', 'Seriously? I\'m literally clocking off.', 'Hands are up. Look, up.'],
    push: ['Then this won\'t take you long.', 'Every note. Coins can stay.', 'Do it before the pies go cold. Colder.', 'Chop chop. I\'m double parked.'],
    give: ['The safe\'s on a timer. You get the till.', 'Take it. The boss can sing for it.', 'This is coming out of my pay, you know.', 'Okay, okay. It\'s all yours.']
  }
};
export const BAG_LINES = {
  stall: ['The drawer\'s jammed, swear to God.', 'Hang on, the till\'s frozen. Bloody software.', 'I can\'t find the key...', 'Do you want the fives too? Let me count them.'],
  shout: ['OI! Hurry it up!', 'Open it. Now!', 'Stop mucking about!'],
  obey: ['Right, right, it\'s open!', 'Okay! Going as fast as I can!', 'Don\'t shout, I\'m doing it!'],
  plead: ['Please, I\'ve got a budgie to feed.', 'I\'ve got uni fees, mate. Have a heart.', 'My hands won\'t stop shaking...', 'Just don\'t tell me to lie on the floor, it\'s filthy.'],
  alarm: ['(click) ...that was my knee. Honest.', '(a little red light starts blinking under the counter)', 'I didn\'t press anything. Much.'],
  bat: ['Right. That\'s it. Meet the Kookaburra.', 'My grandpa made a ton with this bat!', 'Get out of my shop, ya galah!'],
  dropBat: ['Okay! It\'s down! It\'s down!', 'Alright, bat\'s away. Bit much, sorry.'],
  full: ['That\'s the lot. Truly.', 'Empty. Go on, get.'],
  leave: ['Pleasure doing business.', 'Keep the change.', 'Cheers. Lock up after me.', 'Stay down till the kettle boils.']
};
const last = new Map();
export function pickLine(list) {
  let i = Math.floor(Math.random() * list.length);
  if (i === last.get(list)) i = (i + 1) % list.length;
  last.set(list, i);
  return list[i];
}
