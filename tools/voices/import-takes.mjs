// tools/voices/import-takes.mjs: turns a person's recording of a script (tools/voices/actor-script.mjs) into game clips. Run from the repo root:
//   node tools/voices/import-takes.mjs recording.m4a tools/voices/little-g-recorded.json
// The JSON says who it is and, per take number, where the line sits in the recording (seconds) and the words really said, which must
// be the words in the game's script (a clip is found by its text). Each clip is trimmed, evened out to the other voices' loudness and
// written to assets/audio; its line in data/character-voices.json is added or replaced (marked `take`, so sync-lines --prune leaves it be).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile), root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), [, , REC, LIST] = process.argv;
const LOUD = -20, PRE = 0.06, POST = 0.14; // LUFS (the generated voices sit at -20 to -21); breath left round each line (s)
const DATA = path.join(root, 'data/character-voices.json'), data = JSON.parse(fs.readFileSync(DATA, 'utf8')), list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
const { id: who, folder } = list.character;
data.characters[who] = { ...data.characters[who], ...list.character.entry };
fs.mkdirSync(path.join(root, 'assets/audio', folder), { recursive: true });
const TONE = 'highpass=f=75,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=120';
async function clip([n, t]) {
  const file = `${folder}/${who}_${n}.mp3`, out = path.join(root, 'assets/audio', file), from = t.from - PRE, len = t.to - t.from + PRE + POST;
  const src = ['-hide_banner', '-ss', from.toFixed(3), '-t', len.toFixed(3), '-i', REC];
  const { stderr } = await run('ffmpeg', [...src, '-af', `${TONE},ebur128`, '-f', 'null', '-']);
  const loud = Number([...stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()[1]);
  await run('ffmpeg', [...src, '-y', '-af', `${TONE},volume=${(LOUD - loud).toFixed(2)}dB,alimiter=limit=0.84:level=false,afade=t=in:d=0.03,afade=t=out:st=${(len - 0.08).toFixed(3)}:d=0.08`,
    '-map_metadata', '-1', '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', out]);
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]);
  return { id: `${who}_${n}`, character: who, category: 'story', folder, text: t.said, file, duration: Math.round(Number(stdout) * 100) / 100, take: n };
}
const todo = Object.entries(list.takes).sort(([a], [b]) => a - b), made = [];
while (todo.length) made.push(...await Promise.all(todo.splice(0, 4).map(clip)));
for (const l of made) { const i = data.lines.findIndex((q) => q.id === l.id); if (i < 0) data.lines.push(l); else data.lines[i] = l; }
fs.writeFileSync(DATA, JSON.stringify(data, null, 2) + '\n');
console.log(`${made.length} takes, ${made.reduce((s, l) => s + l.duration, 0).toFixed(0)} s`);
