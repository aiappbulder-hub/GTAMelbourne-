// tools/melbourne/list-side-lines.mjs: every spoken line of the side stories (js/side-stories.js, js/girlfriend.js) with
// who says it, written to docs/story/side-story-lines.json so that recordings can be made for them (tools/voices).
// Run: node tools/melbourne/list-side-lines.mjs
import fs from 'node:fs';
import { HOUSEMATE_JOBS, CHATTER } from '../../js/side-stories.js';
import { GIRLFRIEND_JOBS, TESS_MESSAGES } from '../../js/girlfriend.js';

const out = [], seen = new Set();
const add = (speaker, text, job, kind) => { const k = `${speaker}|${text}`; if (!seen.has(k)) { seen.add(k); out.push({ speaker, text, job, kind }); } };
for (const j of [...HOUSEMATE_JOBS, ...GIRLFRIEND_JOBS]) {
  add(j.call[0], j.call[1], j.id, 'call');
  for (const [who, text] of j.cut || []) add(who, text, j.id, 'cut');
  if (j.outro) add(j.outro[0], j.outro[1], j.id, 'outro');
  for (const st of j.steps) {
    for (const [, who, text] of st.lines || []) add(who, text, j.id, 'driving');
    for (const [who, text] of st.talk?.lines || []) add(who, text, j.id, 'talk');
    if (st.choice) { add(st.choice.who, st.choice.text, j.id, 'question'); for (const o of st.choice.options) add(st.choice.who, o.reply, j.id, 'reply'); }
    const said = /^([\w ]+): "(.*)"$/.exec(st.say || '');
    if (said) add(said[1], said[2], j.id, 'say');
  }
}
for (const [who, list] of Object.entries(CHATTER)) for (const text of list) add(who, text, null, 'chatter');
for (const m of TESS_MESSAGES) add('Tess', m.text, null, 'message');
fs.writeFileSync(new URL('../../docs/story/side-story-lines.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${out.length} lines`);
