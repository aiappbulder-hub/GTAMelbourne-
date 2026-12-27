# The trailer's sound: our own synthesised score, the game's effects, the recorded voice lines (music ducked 9 dB under them).
import subprocess, pathlib, numpy as np, soundfile as sf
ROOT = pathlib.Path(__file__).resolve().parents[3]; SR = 48000; N = SR * 30
VOICE = pathlib.Path('/tmp/claude-0/s/118523784818/scratchpad/voice')
# (id, at s, slice of the file (from, to), swear word to bleep in the clean cut (from, to))
LINES = [('n002', .30, None, None), ('n003', 2.38, None, None), ('n025', 7.05, None, None), ('n026', 11.10, (2.74, 3.80), None),
         ('n037', 12.12, (0, 2.34), None), ('n046', 16.15, None, None), ('n049', 18.25, None, (.55, .80)), ('n107', 21.80, None, None),
         ('n098', 23.82, None, None), ('n099', 25.80, None, (1.53, 1.76))]
def load(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
def clip_path(i): return next((p for p in (VOICE / 'story_g' / f'{i}.wav', VOICE / 'vd/story' / f'{i}.wav') if p.exists()), None)
def T(d): return np.arange(int(d * SR)) / SR
def lp(x, f):
    X = np.fft.rfft(x); w = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(X / np.sqrt(1 + (w / f) ** 4), len(x))
def saw(f, t): return 2 * ((f * t) % 1) - 1
def put(bus, x, at, g=1.0, pan=0.0):
    if x.ndim == 1: x = np.stack([x * min(1, 1 - pan), x * min(1, 1 + pan)], 1)
    i = int(at * SR); n = min(len(x), N - i)
    if n > 0: bus[i:i + n] += x[:n] * g
def env(d, a=0.01, r=0.1):
    t = T(d); return np.minimum(1, t / a) * np.minimum(1, (d - t) / r).clip(0)
def gate(spans, ramp=.02):  # 1 everywhere but the spans
    g = np.ones(N)
    for a, b in spans: g[int(a * SR):int(b * SR)] = 0
    k = int(ramp * SR); return np.convolve(g, np.ones(k) / k, 'same')[:, None]
def mix(out, clean):
    rng = np.random.default_rng(7)
    music, fx, voice = (np.zeros((N, 2)) for _ in range(3))
    noise = lambda d: rng.uniform(-1, 1, int(d * SR))
    def kick(): t = T(0.4); return np.sin(2 * np.pi * np.cumsum(45 + 110 * np.exp(-t * 28)) / SR) * np.exp(-t * 9)
    def snare(): t = T(0.25); n = noise(0.25); return (n - lp(n, 1500)) * np.exp(-t * 18) * 0.7 + np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25) * 0.5
    def hat(): t = T(0.07); n = noise(0.07); return (n - lp(n, 6000)) * np.exp(-t * 60)
    def impact(d=1.6): t = T(d); return np.sin(2 * np.pi * np.cumsum(32 + 70 * np.exp(-t * 8)) / SR) * np.exp(-t * 2.6) + lp(noise(d), 700) * np.exp(-t * 7) * 1.2
    def pad(at, d, notes, cut, g, a=.3, r=.2):
        t = T(d); put(music, lp(sum(saw(f * (1 + k), t) for f in notes for k in (-0.004, 0.004)), cut) * env(d, a, r), at, g)
    def riser(at, d, g): t = T(d); put(music, lp(noise(d), 3500) * (t / d) ** 3, at, g)
    def drive(a, b, g):
        for k in range(int(round((b - a) / .5))):
            at = a + k * .5
            put(music, kick(), at, .8 * g); put(music, hat(), at + .25, .25 * g, .3); put(music, hat(), at + .375, .12 * g, -.3)
            if k % 2: put(music, snare(), at, .55 * g)
            f = [36.71, 36.71, 43.65, 32.7][(k // 4) % 4]
            for q in (0, .25):
                t = T(.23); put(music, lp(saw(f * 2, t) + saw(f * 2.01, t), 420) * env(.23, .005, .05), at + q, (.22 if q == 0 else .3) * g)
    # 0 - 4.75: low tense pulse
    pad(0, 4.75, (36.71, 73.42, 110, 174.6), 600, .06, 1.2, .1)
    t = T(4.75); put(music, np.sin(2 * np.pi * 36.71 * t) * env(4.75, .8, .1), 0, .2)
    for i in range(1, 10): put(music, kick(), i * .5 - .25, .2 + .012 * i)
    riser(3.75, 1.0, .22)
    # 4.75 - 14.25: the hit, then the beat
    drive(4.75, 14.25, .85)
    for at, notes in [(4.75, (146.8, 220, 293.7)), (6.75, (146.8, 220, 349.2)), (8.75, (174.6, 261.6, 349.2)), (10.75, (130.8, 196, 261.6)), (12.75, (146.8, 220, 440))]:
        pad(at, min(2, 14.25 - at), notes, 1800, .045, .02, .1)
    # 15.35 - 18.25: build;  18.25 - 23.0: full;  then nothing till the title
    pad(14.35, 3.9, (29.14, 58.27, 116.5, 146.8), 700, .07, 1.0, .05)
    for i, at in enumerate(np.arange(14.5, 18.2, .5)): put(music, kick(), at, .2 + .05 * i)
    riser(16.85, 1.4, .3)
    drive(18.25, 22.75, 1.0)
    for at, notes in [(18.25, (146.8, 220, 293.7)), (20.25, (174.6, 261.6, 349.2))]: pad(at, 2, notes, 2000, .055, .02, .1)
    pad(22.25, .75, (146.8, 220, 440), 2400, .06, .02, .03); riser(22.0, 1.0, .35)
    music *= gate([(14.25, 14.35), (23.0, 28.25)])  # stops dead at the arrest; silence for the joke
    # the title
    put(music, kick(), 28.25, .9); pad(28.25, 1.75, (73.42, 146.8, 220, 293.7, 369.99), 1400, .09, .01, .6)
    for at, g in [(.25, .25), (4.75, .9), (5.5, .3), (6.25, .3), (7, .25), (12.1, .25), (14.25, .55), (15.35, .3), (18.2, .55), (20.1, .4), (21, .35), (21.75, .3), (28.25, 1.0)]:
        put(fx, impact(1.2), at, g)
    A = ROOT / 'melbourne3d/assets/audio/real'
    put(fx, load(A / 'gulls-1.mp3')[:int(.75 * SR)] * env(.75, .05, .15)[:, None], 4.75, .3)
    put(fx, load(A / 'skid-1.mp3')[:int(.75 * SR)] * env(.75, .02, .15)[:, None], 5.5, .55)
    for i, f in enumerate([1318.5, 1568, 2093, 1568, 2637, 2093]): t = T(.2); put(fx, np.sin(2 * np.pi * f * t) * np.exp(-t * 14), 6.25 + i * .11, .09, (-1) ** i * .5)
    put(fx, lp(noise(3.9), 350) * env(3.9, .5, .3), 7.0, .08)  # the street
    put(fx, lp(noise(3.0), 800) * env(3.0, .5, .3), 15.35, .07)  # the laundry
    def engine(d, f0, f1): t = T(d); ph = np.cumsum(np.linspace(f0, f1, len(t))) / SR; return (lp(saw(1, ph) + .6 * saw(.5, ph), 900) + lp(noise(d), 1200) * .3) * env(d, .03, .12)
    put(fx, engine(.95, 60, 150), 19.2, .2); put(fx, engine(.9, 110, 170), 20.1, .22)
    t = T(.9); ph = np.cumsum(650 + 450 * (.5 - .5 * np.cos(2 * np.pi * 2.6 * t))) / SR
    put(fx, lp(np.sign(np.sin(2 * np.pi * ph)), 2500) * env(.9, .05, .1), 20.1, .13, .3)
    boom = load(A / 'boom.mp3'); put(fx, boom, 23.0, 1.0); put(fx, impact(1.5), 23.0, .9)
    g = np.ones(N); i, j = int(23.5 * SR), int(23.85 * SR); g[i:j] = np.linspace(1, 0, j - i); g[j:int(28.25 * SR)] = 0; fx *= g[:, None]
    # voices
    speech = np.zeros(N)
    for ident, at, cut, swear in LINES:
        p = clip_path(ident)
        if not p: print('MISSING voice', ident); continue
        v = load(p)
        if clean and swear:
            i, j = int(swear[0] * SR), int(swear[1] * SR); t = T((j - i) / SR)
            v[i:j] = (0.09 * np.sin(2 * np.pi * 1000 * t[:j - i]) * env((j - i) / SR, .008, .008)[:j - i])[:, None]
        if cut: v = v[int(cut[0] * SR):int(cut[1] * SR)].copy()
        k = int(.015 * SR); v[:k] *= np.linspace(0, 1, k)[:, None]; v[-k:] *= np.linspace(1, 0, k)[:, None]
        m = v[:, 0]; blk = m[:len(m) // 960 * 960].reshape(-1, 960); rms = np.sqrt((blk ** 2).mean(1)); rms = np.sqrt((rms[rms > rms.max() * .1] ** 2).mean())
        v *= 0.16 / rms; v = np.tanh(v / .8) * .8
        put(voice, v, at); speech[int(max(0, at - .08) * SR):int(min(30, at + len(v) / SR + .08) * SR)] = 1
    duck = np.convolve(1 - speech * (1 - 10 ** (-9 / 20)), np.ones(3840) / 3840, 'same')[:, None]
    music *= duck; fx *= duck ** .7
    low = gate([(11.05, 12.1)], .1); music *= .4 + .6 * low; fx *= .4 + .6 * low  # (the ham is the joke: room for it)
    g = .65 + .35 * gate([(18.25, 20.05)], .08); music *= g; fx *= g
    bed = (music * .52 + fx * .55)
    s = speech > 0
    print('voice over music+effects while speaking: %.1f dB' % (10 * np.log10((voice[s] ** 2).mean() / (bed[s] ** 2).mean())))
    total = (bed + voice) * np.minimum(1, (30 - np.arange(N) / SR) / .25)[:, None]
    total = np.tanh(total * 1.05) * .9
    sf.write(out, total, SR)
    sf.write(str(out).replace('.wav', '-voice.wav'), voice, SR)
