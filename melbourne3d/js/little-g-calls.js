// Little G rings on the longer mission drives with another story about his housemate Brayden (side stories S1 to S4,
// js/side-stories.js). Each story is told in short lines over the phone (js/phone.js). Recorded takes go in
// assets/audio/dialogue/little-g-calls/<story>_<n>.mp3 and are named in that folder's index.json (["emu_1", ...]);
// a line that isn't listed there is said in the browser's own voice.

import { kidsMode } from './kids-mode.js';

export const STORIES = {
  emu: ["Bro! Don't come over! There is a fucking EMU in the shower!", "He swapped my couch for it! My fucking couch! He goes, it's an investment!",
    "It's eaten my AirPods, bro! I can hear my own music coming out of a fucking emu!"],
  ghost: ["Bro! Brayden reckons the house is haunted! He's hired a bloke! Two hundred bucks!",
    "This dickhead's walking round with a TV aerial going, I'm sensing a presence!",
    "Yeah, no shit! It's fucking Darren! Darren's been living in our roof since March!", "And Brayden's been charging the cunt rent!"],
  funeral: ["I come home, there's forty people in black in my fucking lounge room! Sandwiches! Some lady's hugging me!", "I go, who died? She goes, you did!",
    "That prick told his work I died, so he could get a week off!", "There was a slideshow, bro! I looked fucking good!"],
  dating: ["He's been using my photos on the apps! I'm at Coles and a girl slaps the shit out of me! Never met her!",
    "Turns out I've been with her four months! I've met her fucking parents!", "Her dad likes me, bro! I'm going there for Christmas!"],
  rooster: ["Bro! Why is there a fucking rooster in the laundry?! Because Brayden wanted fresh eggs!",
    "I said, mate, that's a rooster! He goes, give him time!", "Four in the fucking morning, every morning! He's given him three weeks!"],
  wall: ["He's knocked a fucking wall down! Said he wanted open plan!", "It's the bathroom wall, bro! I'm open plan now!",
    "I had a shower this morning and made eye contact with the fucking postie!"],
  restaurant: ["I come home, there's a queue out the front! That dickhead's opened a restaurant!", "In my kitchen! It's two minute noodles! Twenty-two fucking bucks!",
    "He's got four stars, bro! The only shit review is mine!"],
  moon: ["He's bought a block of land on the fucking moon! With the bond money!", "OUR bond money! He showed me the certificate! It's got a kangaroo on it!",
    "He reckons I can stay there if I don't make a mess! Me! A fucking mess!"],
  twin: ["There's another Brayden in the kitchen, bro! Same mullet! Same fucking thongs!", "Mine goes, this is my stunt double! He does the chores!",
    "He doesn't do any fucking chores either! Now there's two of the pricks!"],
  plunger: ["He's entered my couch cushion in an art show! With a fucking plunger stuck in it!", "Called it Untitled! It won! It fucking WON!",
    "Now I'm not allowed to sit on it, bro! It's worth more than me!"]
};

export const CLIP_DIR = 'dialogue/little-g-calls/';
const FAR = 350, AFTER = 5, GAP = 0.45; // metres left to tell a story, seconds into the drive (or of quiet), between lines
const LONG = 900; // metres still to go for a second story on the same drive
export const APART = 120; // seconds at least from one of his calls to the next

/** Why he may never ring on this mission step (null: he may). `metres` it covers, `seconds` on the clock (0: untimed).
 *  Passenger lines don't bar it: he waits until they've been said */
export function driveBar(def, s, metres, seconds = 0) {
  if (!s.at) return 'no destination';
  if (s.inside || s.foot) return 'on foot';
  if (s.lead || s.tail) return 'chase or tail';
  if (s.watch || s.evade || s.roo || s.targets || s.ambush) return 'chase or fight';
  if (s.talk) return 'a talk';
  if (seconds && seconds < metres / 8 + 20) return 'tight timer'; // (needs better than about 29 km/h all the way)
  const g = 'Little G';
  if (def.giver === g && def.scene === 'westgate' || s.chatter === g || s.lines?.some((l) => l[1] === g) || s.actors?.some((a) => a.who === g)) return 'Little G in the car';
  return null;
}

export function createLittleGCalls({ phone, voices = null, subtitle = () => {}, random = Math.random }) {
  voices?.loadClips?.(CLIP_DIR);
  const told = new Set();
  let rang = null, no = null, key = null, t = 0, since = APART, story = null; // story: { id, k, wait, busy, read, spent }
  const pick = () => {
    let fresh = Object.keys(STORIES).filter((s) => !told.has(s));
    if (!fresh.length) { told.clear(); fresh = Object.keys(STORIES); }
    return fresh[Math.floor(random() * fresh.length) % fresh.length];
  };
  const finish = () => { story = null; subtitle('', 0); phone.end(); };
  function nextLine() {
    const st = story, text = STORIES[st.id][st.k], k = ++st.k;
    st.busy = true;
    st.wait = 2.5 + text.length / 11; // (in case the voice never says it has finished)
    st.read = text.length / 16; st.spent = 0; // (on screen long enough to read, even with no voice on the device)
    const done = () => { if (story === st && st.k === k && st.busy) { st.busy = false; st.wait = Math.max(GAP, st.read - st.spent); } };
    subtitle(`Little G: ${text}`, st.wait + 1);
    const said = voices?.sayClip?.(`${CLIP_DIR}${st.id}_${k}`, text, { who: 'Little G', phone: true, tag: 'phone', subtitle: false, onEnd: done });
    if (said && st.busy) st.wait = said.duration * 1.4 + 2;
  }
  return {
    /** `drive`: null when not on a mission drive, else { key, distance, calm (no chase, police or cut scene), quiet (nobody talking) } */
    update(dt, drive) {
      since += dt;
      if (story) {
        if (!drive || drive.key !== key || !drive.calm) { voices?.stopStory?.('phone'); voices?.stopSpeech?.(); return finish(); }
        story.spent += dt;
        if ((story.wait -= dt) <= 0) {
          if (story.busy) { story.busy = false; story.wait = GAP; } else if (story.k < STORIES[story.id].length) nextLine(); else finish();
        }
        return;
      }
      if (phone.state === 'ringing' && rang !== null && rang === key && phone.from === 'Little G' && (!drive || drive.key !== key || !drive.calm)) phone.end();
      if (!drive || kidsMode()) return;
      if (drive.key !== key) { key = drive.key; t = 0; }
      if (no === key || (rang === key && drive.distance < LONG) || !drive.calm || !drive.quiet || phone.busy || since < APART) return;
      t += dt;
      if (t < AFTER || drive.distance < FAR) return;
      const id = pick();
      if (phone.ring({ from: 'Little G', onAnswer: () => { told.add(id); story = { id, k: 0, wait: 0.6, busy: false }; }, onHangUp: () => { no = key; story = null; subtitle('', 0); }, onDecline: () => { no = key; } })) { rang = key; since = 0; }
    },
    get told() { return [...told]; },
    get telling() { return story?.id || null; }
  };
}
