// the trailer's spoken lines: text, and the recording if it is there yet
const fs = require('fs');
const S = '/tmp/claude-0/s/118523784818/scratchpad/voice';
const L = { n002: ['Vince', "So this is the one who doesn't talk."], n003: ['Callum', "I talk. I just don't rat."], n025: ['Brayden', 'I\'ve got a list of what could go wrong. It\'s just the word "me".'],
  n026: ['Little G', "Bro, there's a fucking ham in the staff fridge. Do we want a ham?"], n037: ['Marsh', "Callum Reid! Hands where I can see them. Not the water. I've got new shoes."],
  n046: ['Snake', 'Callum. Vince says hello.'], n049: ['Little G', 'DRIVE THE FUCKING CAR, BRAYDEN!'], n098: ['Brayden', 'Has this place got a dishwasher?'],
  n099: ['Little G', "IT'S YOU, BRAYDEN! YOU'RE THE FUCKING DISHWASHER!"], n107: ['Vince', 'Newspaper?'] };
exports.lines = (pcm) => Object.fromEntries(Object.entries(L).map(([id, [who, text]]) => {
  const f = [`${S}/story_g/${id}.wav`, `${S}/vd/story/${id}.wav`].find((p) => fs.existsSync(p) && Date.now() - fs.statSync(p).mtimeMs > 3000);
  const b = f && fs.readFileSync(f);
  const dur = b ? (b.length - 44) / b.readUInt32LE(28) : 0.5 + text.length / 16;
  return [id, { who, text, dur, file: f || null, pcm: pcm && b ? b.toString('base64') : null }];
}));
