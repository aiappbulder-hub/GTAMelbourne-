"""Cuts the recorded sounds the game plays (assets/audio/real/*.mp3, js/real-sounds.js) out of Freesound's CC0 recordings.
python3 -I tools/sounds/cut.py <folder holding <freesound id>.mp3> <out folder>      (needs ffmpeg and numpy; sources in CREDITS.md)
Each: name: (id, from s, to s, high-pass Hz or 0, low-pass Hz or 0, fade out s). `loop` ones are folded over themselves so they repeat cleanly."""
import subprocess, sys, os, numpy as np
R = 32000
CUTS = {
    'horn-1': (164627, .28, 1.7, 0, 0, .1), 'horn-2': (164626, .80, 1.5, 0, 0, .1), 'horn-3': (331540, 1.76, 2.55, 120, 0, .1),
    'horn-4': (331540, 4.14, 5.25, 120, 0, .1), 'horn-5': (331542, 2.55, 3.3, 120, 0, .1),
    'crash-1': (675844, 6.66, 7.42, 40, 0, .1), 'crash-2': (675844, 9.76, 11.2, 40, 0, .3), 'crash-3': (675844, 7.42, 9.2, 40, 0, .4),
    'skid-1': (71738, 6.02, 6.85, 300, 0, .15), 'skid-2': (71738, 8.2, 10.0, 300, 0, .4), 'skid-3': (71738, 6.95, 7.4, 300, 0, .12),
    'pistol': (828786, 0, 1.2, 0, 0, .3), 'm4': (881733, 0, 1.3, 0, 0, .3), 'shotgun': (882375, 0, 2.2, 0, 0, .5),
    'sniper': (431838, 1.17, 3.1, 0, 0, .5), 'shot-far': (370304, 0, 2.0, 0, 0, .4), 'boom': (840508, 0, 4.6, 0, 0, 1.2),
    'reload-1': (674743, 2.0, 2.9, 80, 0, .08), 'reload-2': (674743, 6.35, 6.95, 80, 0, .08), 'cock': (854459, .85, 1.35, 80, 0, .08),
    'door-open': (387983, .42, 1.12, 40, 0, .1), 'door-shut-1': (387983, 2.8, 3.25, 30, 0, .1), 'door-shut-2': (848932, 2.36, 3.1, 30, 0, .15),
    'magpie': (584903, 2.1, 6.5, 600, 0, .4), 'gulls-1': (331685, 5.0, 8.6, 500, 0, .4), 'gulls-2': (331685, 15.4, 18.6, 500, 0, .4),
    'tram-bell-1': (448366, 1.5, 3.2, 500, 0, .6), 'tram-bell-2': (448366, 3.95, 5.7, 500, 0, .6),
    'bark-1': (410555, 8.0, 8.5, 200, 0, .06), 'bark-2': (410555, 9.25, 9.75, 200, 0, .06), 'bark-3': (410555, 13.5, 14.0, 200, 0, .06), 'bark-4': (170015, 1.22, 1.9, 200, 0, .15),
}
LOOPS = {'horn-hold': (331540, 11.1, 12.5, 120, 0, .25), 'traffic': (319184, .5, 28.5, 60, 0, 3.0)}

def read(folder, i, hp, lp):
    f = ['aresample=%d' % R] + (['highpass=f=%d' % hp] * 2 if hp else []) + (['lowpass=f=%d' % lp] if lp else [])
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{folder}/{i}.mp3', '-af', ','.join(f), '-ac', '1', '-f', 'f32le', '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32).copy()

def write(a, path, peak=.85, kbps=64):
    a = a * (peak / max(1e-6, np.abs(a).max()))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', path], input=a.astype(np.float32).tobytes(), check=True)

def main():
    src, out = sys.argv[1:3]
    os.makedirs(out, exist_ok=True)
    for name, (i, t0, t1, hp, lp, fade) in CUTS.items():
        a = read(src, i, hp, lp)[int(t0 * R):int(t1 * R)]
        n = int(.003 * R); a[:n] *= np.linspace(0, 1, n)
        n = int(fade * R); a[-n:] *= np.linspace(1, 0, n) ** 2
        write(a, f'{out}/{name}.mp3')
    for name, (i, t0, t1, hp, lp, x) in LOOPS.items():
        a = read(src, i, hp, lp)[int(t0 * R):int(t1 * R)]
        n = int(x * R); k = np.linspace(0, 1, n)
        body = a[:-n].copy(); body[:n] = body[:n] * np.sqrt(k) + a[-n:] * np.sqrt(1 - k)
        # (an MP3 gets padding at both ends: the tail and head are repeated round the loop, and the game loops between the marks, 0.1 s in)
        p = int(.1 * R); write(np.concatenate([body[-p:], body, body[:p]]), f'{out}/{name}.mp3', kbps=48 if name == 'traffic' else 64)
    # footsteps: eight clean plants off one recording
    a = read(src, 321543, 90, 6500); env = np.abs(a); steps = []; t = 0
    while t < 10 * R and len(steps) < 8:
        if env[t] > .22:
            s = max(0, t - int(.008 * R)); c = a[s:s + int(.2 * R)].copy(); n = int(.09 * R); c[-n:] *= np.linspace(1, 0, n) ** 2; c[:60] *= np.linspace(0, 1, 60)
            steps.append(c); t += int(.35 * R)
        else: t += 1
    for k, c in enumerate(steps): write(c, f'{out}/step-{k + 1}.mp3')
    print(len(steps), 'steps')

main()
