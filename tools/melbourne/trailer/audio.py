# The trailer's sound: our own synthesised score, the game's voice lines and effects. usage: python audio.py OUT.wav
# Cuts fall on 120 bpm beats (0.5 s). Run from anywhere; paths are found from this file.
import sys, subprocess, pathlib, numpy as np, soundfile as sf
ROOT = pathlib.Path(__file__).resolve().parents[3]; SR = 48000; N = SR * 30
rng = np.random.default_rng(7)
def load(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(ROOT / p), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()
def T(d): return np.arange(int(d * SR)) / SR
def lp(x, f):  # one-pole low pass (FFT, gentle)
    X = np.fft.rfft(x); w = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(X / np.sqrt(1 + (w / f) ** 4), len(x))
def noise(d): return rng.uniform(-1, 1, int(d * SR))
def saw(f, t): return 2 * ((f * t) % 1) - 1
def put(bus, x, at, g=1.0, pan=0.0):
    if x.ndim == 1: x = np.stack([x * min(1, 1 - pan), x * min(1, 1 + pan)], 1)
    i = int(at * SR); n = min(len(x), N - i)
    if n > 0: bus[i:i + n] += x[:n] * g
def env(d, a=0.01, r=0.1):
    t = T(d); return np.minimum(1, t / a) * np.minimum(1, (d - t) / r).clip(0)
music, fx, voice = (np.zeros((N, 2)) for _ in range(3))
def kick(): t = T(0.4); return np.sin(2 * np.pi * np.cumsum(45 + 110 * np.exp(-t * 28)) / SR) * np.exp(-t * 9)
def snare(): t = T(0.25); return (noise(0.25) - lp(noise(0.25), 1500)) * np.exp(-t * 18) * 0.7 + np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25) * 0.5
def hat(): t = T(0.07); n = noise(0.07); return (n - lp(n, 6000)) * np.exp(-t * 60)
def impact(d=1.6):
    t = T(d); return np.sin(2 * np.pi * np.cumsum(32 + 70 * np.exp(-t * 8)) / SR) * np.exp(-t * 2.6) + lp(noise(d), 700) * np.exp(-t * 7) * 1.2
# 0-14 s: a low drone in D minor and a soft pulse, building
for at, d, notes in [(0, 6, (36.71, 73.42, 110, 174.6)), (6, 3, (29.14, 58.27, 116.5, 146.8)), (9, 5, (36.71, 73.42, 110, 130.8))]:
    t = T(d)
    pad = sum(saw(f * (1 + k), t) for f in notes for k in (-0.004, 0.004))
    put(music, lp(pad, 650) * env(d, 0.8 if at == 0 else 0.3, 0.5), at, 0.055)
    put(music, np.sin(2 * np.pi * notes[0] * t) * env(d, 0.5, 0.4), at, 0.22)
for i in range(2, 27):  # the heartbeat
    put(music, kick(), i * 0.5, 0.16 + 0.012 * i if i < 18 else 0.14)
for i, f in enumerate([293.7, 349.2, 440, 349.2] * 3):
    t = T(0.45); put(music, (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * np.exp(-t * 7), 3 + i * 0.5, 0.07, (-1) ** i * 0.5)
t = T(1.0); put(music, lp(noise(1.0), 3500) * (t / 1.0) ** 3, 13.0, 0.25)  # riser into the silence
# 14.5-23.5: the drop
for b in range(18):
    at = 14.5 + b * 0.5
    put(music, kick(), at, 0.85); put(music, hat(), at + 0.25, 0.25, 0.3); put(music, hat(), at + 0.375, 0.12, -0.3)
    if b % 2: put(music, snare(), at, 0.55)
    f = [36.71, 36.71, 43.65, 32.7][(b // 4) % 4]
    for k in (0, 0.25):
        t = T(0.23); put(music, lp(saw(f * 2, t) + saw(f * 2.01, t), 420) * env(0.23, 0.005, 0.05), at + k, 0.22 if k == 0 else 0.3)
for i, at in enumerate(np.arange(14.5, 23.5, 2.0)):
    d = min(2.0, 23.5 - at); t = T(d); chord = [(146.8, 220, 293.7), (146.8, 220, 349.2), (174.6, 261.6, 349.2), (130.8, 196, 261.6), (146.8, 220, 440)][i]
    put(music, lp(sum(saw(f * (1 + k), t) for f in chord for k in (-0.005, 0.005)), 1800) * env(d, 0.02, 0.15) * (0.55 + 0.45 * ((t * 4) % 1)), at, 0.05)
# cuts
for at, g in [(3, .22), (4.5, .18), (6, .3), (9, .2), (14.5, .9), (16, .5), (17.5, .4), (19, .45), (20, .45), (21, .45), (22.25, .45)]:
    put(fx, impact(), at, g)
# the game's own effects
A = 'melbourne3d/assets/audio/real/'
boom = load(A + 'boom.mp3'); put(fx, boom * np.minimum(1, (len(boom) - np.arange(len(boom))) / (1.5 * SR))[:, None], 17.58, 0.95)
put(fx, load(A + 'gulls-1.mp3'), 6.1, 0.3)
skid = load(A + 'skid-1.mp3'); put(fx, skid, 14.55, 0.5); put(fx, skid, 15.3, 0.4)
put(fx, load(A + 'horn-2.mp3'), 4.55, 0.12, )
# siren (yelp) under the police shot
t = T(1.5); ph = np.cumsum(650 + 450 * (0.5 - 0.5 * np.cos(2 * np.pi * 2.6 * t))) / SR
put(fx, lp(np.sign(np.sin(2 * np.pi * ph)), 2500) * env(1.5, .05, .1), 16.0, 0.12, 0.3)
def engine(d, f0, f1, rough=0.3):
    t = T(d); f = np.linspace(f0, f1, len(t)); ph = np.cumsum(f) / SR
    return (lp(saw(1, ph) + 0.6 * saw(0.5, ph), 900) + lp(noise(d), 1200) * rough) * env(d, .03, .12)
put(fx, engine(1.5, 70, 150), 14.5, 0.22); put(fx, engine(1.5, 110, 160), 16.0, 0.14)
put(fx, engine(1.0, 120, 170, 1.4), 19.0, 0.2)      # jetski
put(fx, engine(1.0, 88, 90, 0.5), 20.0, 0.24)       # light plane
put(fx, engine(1.25, 95, 180), 21.0, 0.24)          # bridge
t = T(1.25); put(fx, lp(noise(1.25), 500) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * 12 * t))) * env(1.25, .05, .1), 22.25, 0.45)  # rotor
# the kangaroo: nothing but the birds, then him
put(fx, load(A + 'magpie.mp3')[:int(2.0 * SR)] * env(2.0, .1, .4)[:int(2.0 * SR), None], 23.6, 0.35)
for at, g in [(24.5, .45), (25.0, .65), (25.5, .85)]: put(fx, impact(0.6), at, g)
put(fx, impact(1.2), 25.72, 1.0); put(fx, load(A + 'crash-3.mp3'), 25.7, 0.8)
t = T(0.8); put(fx, lp(noise(0.8), 1500) * np.sin(np.pi * t / 0.8) ** 3, 25.85, 0.55)  # it goes over
# title
put(fx, impact(3.0), 27.0, 1.0)
t = T(3.0); put(music, lp(sum(saw(f * (1 + k), t) for f in (73.42, 146.8, 220, 293.7, 369.99) for k in (-0.004, 0.004)), 1400) * np.exp(-t * 0.7) * env(3.0, .01, .8), 27.0, 0.09)
put(music, kick(), 27.0, 0.8)
# voices, with the music ducked under them
for p, at in [('assets/audio/dialogue/player/player_p156.mp3', 0.25), ('assets/audio/dialogue/little-g/little_g_014.mp3', 9.12)]:
    v = load(p); v *= 0.6 / max(1e-6, np.abs(v).max()); put(voice, v, at)
    d = len(v) / SR; i = int((at - 0.15) * SR); j = int((at + d + 0.2) * SR); duck = np.ones(N); duck[i:j] = 0.38
    duck = np.convolve(duck, np.ones(4800) / 4800, 'same'); music *= duck[:, None]; fx *= (0.5 + 0.5 * duck)[:, None]
mix = music * 0.8 + fx * 0.8 + voice * 1.15
gate = np.ones(N); gate[int(14.02 * SR):int(14.48 * SR)] = 0; gate = np.convolve(gate, np.ones(960) / 960, 'same')  # the beat of silence
gate *= np.minimum(1, (30 - np.arange(N) / SR) / 0.5)
mix = np.tanh(mix * gate[:, None] * 1.1) * 0.89
sf.write(sys.argv[1], mix, SR)
