// Regenerates every GLB in assets/props/sculta/ from the .sculta scripts in this folder (Sculta, GPL-3.0, wrong-nebula).
//   node melbourne3d/tools/sculta/build.mjs [--render <dir>]    (--render also writes a 4-view studio PNG per prop into <dir>)
// Needs network access for `npx -y sculta-3d` (version 0.4.7 was used). Run it from anywhere: it works in a temp directory.
import { execFileSync } from 'node:child_process';
import { readdirSync, mkdirSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../assets/props/sculta');
const ri = process.argv.indexOf('--render');
const renderDir = ri > 0 ? process.argv[ri + 1] : null;
mkdirSync(out, { recursive: true });
if (renderDir) mkdirSync(renderDir, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'sculta-'));
let failed = 0;
for (const f of readdirSync(here).filter((n) => n.endsWith('.sculta')).sort()) {
  const name = basename(f, '.sculta');
  try {
    execFileSync('npx', ['-y', 'sculta-3d@0.4.7', 'eval', '--strict', '--scene', '--out', join(tmp, name + '.glb'), '--render', join(tmp, name + '.png'), join(here, f)], { cwd: tmp, stdio: 'pipe' });
    copyFileSync(join(tmp, name + '.glb'), join(out, name + '.glb'));
    if (renderDir) copyFileSync(join(tmp, name + '.png'), join(renderDir, 'prop-' + name + '.png'));
    console.log('ok  ', name);
  } catch (e) { failed++; console.error('FAIL', name, String(e.stderr || e.message).slice(0, 400)); }
}
rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
