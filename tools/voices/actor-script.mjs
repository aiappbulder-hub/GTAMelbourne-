// tools/voices/actor-script.mjs: a recording script for one character, for a person to read out. Run from the repo root:
//   node tools/voices/actor-script.mjs "Little G" out.html   (also writes out.json: number -> line, to match the recordings back up)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , WHO, OUT] = process.argv, root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), js = (f) => path.join(root, 'melbourne3d/js', f);
const src = fs.readFileSync(js('missions.js'), 'utf8'), a = src.indexOf('const MISSIONS = ['), b = src.indexOf('\n];', a) + 3;
const M = new Function('Math', 'STORY_CAST', 'return ' + src.slice(a + 'const MISSIONS = '.length, b).replace(/;\s*$/, ''))(Math, {});
const side = await import(pathToFileURL(js('side-stories.js'))), zoo = await import(pathToFileURL(js('zoo-escape.js'))), gf = await import(pathToFileURL(js('girlfriend.js')));
const MOOD = { talk_angry: 'Annoyed', talk_nervous: 'Worried', talk_excited: 'Over the moon' };
const seen = new Set(), scenes = [];
let n = 0;
for (const m of [...M, ...side.HOUSEMATE_JOBS, ...gf.GIRLFRIEND_JOBS, ...zoo.ZOO_JOBS]) {
  let sc = null, prev = null;
  const part = (title) => { sc = { title, lines: [] }; prev = null; (m.out ||= []).push(sc); };
  const say = (who, text, dir) => {
    if (who === WHO && text && !seen.has(text)) { seen.add(text); sc.lines.push({ text, dir, cue: prev }); }
    prev = who === WHO ? null : `${who === '' ? 'You' : who}: ${text}`;
  };
  part('On the phone'); if (m.call) say(m.call[0], m.call[1], 'On the phone');
  part('Opening scene'); for (const [w, t, an] of m.cut || []) say(w, t, MOOD[an]);
  for (const st of m.steps || []) {
    part(st.text);
    for (const [, w, t] of st.lines || []) { prev = null; say(w, t); }
    const q = /^([^:]+): "(.*)"$/.exec(st.say || ''); if (q) { prev = null; say(q[1], q[2]); }
    for (const [w, t, an] of st.talk?.lines || []) say(w, t, MOOD[an]);
    if (st.choice) { say(st.choice.who, st.choice.text); for (const o of st.choice.options) { prev = `You pick: ${o.label}`; say(st.choice.who, o.reply); } }
  }
  part('The end of the job'); if (m.outro) say(m.outro[0], m.outro[1]);
  const parts = m.out.filter((p) => p.lines.length);
  if (parts.length) scenes.push({ title: m.name, parts });
}
const chat = (side.CHATTER[WHO] || []).map((text) => ({ text }));
if (chat.length) scenes.push({ title: 'Brayden stories', note: 'One-off stories told in the car. Each stands on its own. Tell them like you still can’t believe it.', parts: [{ title: 'In the car, any time', lines: chat }] });
scenes.push({ title: 'Sounds and quick reactions', note: 'Two or three goes at each. No need to stick to the exact words.', parts: [{ title: 'Any order', lines: [
  'A long drag on the vape, then breathe out', 'A cough after too big a drag', 'A proper laugh', 'A small laugh through the nose', 'A big fed-up sigh', 'A groan, stuck in traffic',
  'Bro.', 'Bro!', 'Nah. Nah, nah, nah.', 'Unreal.', 'Oi! Watch it!', 'Slow down, slow down!', 'Go, go, go!', 'Yes! Get in!', 'Are you serious?', 'Humming to yourself, bored'].map((text) => ({ text, extra: true })) }] });
const flat = {}, id = () => String(++n).padStart(3, '0');
for (const s of scenes) for (const p of s.parts) for (const l of p.lines) { l.n = id(); flat[l.n] = { text: l.text, job: s.title, ...(l.extra ? { extra: true } : {}) }; }
const e = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
fs.writeFileSync(OUT, `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>${e(WHO)} recording script</title><style>
@page{size:A4;margin:16mm 16mm 18mm}body{font:12.5pt/1.45 "Liberation Sans",Arial,sans-serif;color:#1b1b1b;margin:0}h1{font-size:26pt;margin:0 0 2mm}h2{font-size:17pt;margin:9mm 0 1mm;padding-top:3mm;border-top:2px solid #1b1b1b;break-after:avoid}
h3{font-size:10pt;font-weight:400;color:#666;margin:4mm 0 1mm;break-after:avoid}.l{display:grid;grid-template-columns:13mm 1fr;break-inside:avoid;padding:1.4mm 0}.n{font-weight:700;color:#a33a16}.cue{font-size:10pt;color:#666}.d{font-size:10pt;font-style:italic;color:#a33a16}.t{font-size:14pt}.note{color:#444}li{margin:.8mm 0}</style>
<h1>${e(WHO)}: recording script</h1><p>GTA Melbourne. ${n} takes, about 20 to 30 minutes of recording. Each number is one take. The grey line above some of them is what is said just before yours: don’t read that out.</p>
<b>How to record</b><ul><li>Use your phone’s voice memo app in a small quiet room with soft stuff in it, like a bedroom. No music, fan or TV.</li><li>Hold the phone a hand’s width from your mouth, a little to the side.</li><li>Say the number, wait a second, then the line. Leave two seconds before the next number.</li>
<li>One recording per section is fine. Stuffed a line up? Just say it again and keep going.</li><li>Change the words if it’s not how you’d say it. It should sound like you talking to a mate, not reading.</li></ul>
<b>Who he is</b><p>${e(WHO)} is a relaxed, funny bloke from the west. He’s always a bit tired, always vaping, and never over what his old housemate Brayden did to him. He complains, but he’s never nasty. The more ridiculous the line, the straighter he says it.</p>` +
  scenes.map((s) => `<h2>${e(s.title)}</h2>${s.note ? `<p class="note">${e(s.note)}</p>` : ''}` + s.parts.map((p) => `<h3>${e(p.title)}</h3>` + p.lines.map((l) => `<div class="l"><div class="n">${l.n}</div><div>${l.cue ? `<div class="cue">${e(l.cue)}</div>` : ''}${l.dir ? `<div class="d">${l.dir}</div>` : ''}<div class="t">${e(l.text)}</div></div></div>`).join('')).join('')).join('') + '</html>');
fs.writeFileSync(OUT.replace(/\.html$/, '.json'), JSON.stringify(flat, null, 1) + '\n');
console.log(n, 'takes;', scenes.map((s) => `${s.title} ${s.parts.reduce((k, p) => k + p.lines.length, 0)}`).join(', '));
