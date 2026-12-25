# Cuts the filmed frames into the trailer: grade, 2.35:1 bars, fades, title card, sound.  usage: python edit.py [OUT_DIR]
import sys, subprocess, pathlib, shutil, numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = pathlib.Path(__file__).resolve().parent
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/claude-0/s/118523784818/scratchpad/trailer')
FPS, W, H, BAR = 24, 1280, 720, 88
# (shot, frames, gamma (>1 darker), contrast, saturation)
CUT = [('drone', 72, 1.3, 1.12, 1.2), ('flinders', 36, 1.12, 1.06, 1.12), ('yj', 36, 1.2, 1.1, 1.15), ('beach2', 72, 1.12, 1.08, 1.2),
       ('littleg', 120, 1.05, 1.05, 1.05), (None, 12, 1, 1, 1), ('drift', 36, 1.05, 1.1, 1.12), ('police', 36, 0.9, 1.1, 1.12), ('boom', 36, 1, 1.08, 1.1),
       ('jetski', 24, 1.05, 1.1, 1.15), ('plane', 24, 1.15, 1.1, 1.15), ('bridge', 30, 1.2, 1.12, 1.15), ('heli', 30, 1.15, 1.1, 1.15),
       ('roo', 84, 1, 1.08, 1.1), ('night', 72, 1.05, 1.08, 1.12)]
def grade(im, g, c, s):
    a = np.asarray(im, np.float32) / 255
    a = a ** g
    a = (a - 0.45) * c + 0.45
    l = a @ np.array([0.299, 0.587, 0.114], np.float32)
    a = l[..., None] + (a - l[..., None]) * s
    a += np.array([0.012, 0.0, -0.012], np.float32) * (l[..., None] - 0.45) * 2  # a touch of warm lights, cool shadows
    return np.clip(a, 0, 1)
def font(px, bold=True):
    return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf' % ('-Bold' if bold else ''), px)
def title_layer():
    t = Image.new('RGBA', (W, H)); d = ImageDraw.Draw(t)
    def spaced(y, s, f, gap, fill):
        w = sum(d.textlength(ch, font=f) + gap for ch in s) - gap; x = (W - w) / 2
        for ch in s:
            d.text((x + 3, y + 3), ch, font=f, fill=(0, 0, 0, 170)); d.text((x, y), ch, font=f, fill=fill); x += d.textlength(ch, font=f) + gap
    spaced(268, 'MELBOURNE', font(112), 14, (255, 248, 232, 255))
    spaced(414, 'Free. In your browser.', font(34, False), 2, (255, 214, 140, 255))
    return t
seq = OUT / 'seq'; shutil.rmtree(seq, ignore_errors=True); seq.mkdir(parents=True)
title, n, stills = title_layer(), 0, []
for name, count, g, c, s in CUT:
    start = n
    files = sorted((OUT / 'frames' / name).glob('*.jpg')) if name else []
    if name and len(files) < count: print('SHORT', name, len(files), 'of', count)
    for i in range(count):
        if name and files:
            a = grade(Image.open(files[min(i, len(files) - 1)]).convert('RGB').resize((W, H), Image.LANCZOS), g, c, s)
        else:
            a = np.zeros((H, W, 3), np.float32)
        t = n / FPS
        fade = min(1, t / 0.6)
        if name == 'littleg': fade = min(fade, (count - 1 - i) / 5)
        if name == 'night':
            u = i / FPS
            a = a * (1 - 0.35 * min(1, u / 0.5))
            fade = min(fade, max(0, (count - 1 - i) / 10))
        im = Image.fromarray((a * 255).astype(np.uint8))
        if name == 'night':
            k = min(1, max(0, (i / FPS - 0.1) / 0.35))
            layer = title.copy(); layer.putalpha(layer.getchannel('A').point(lambda v: int(v * k))); im.paste(layer, (0, 0), layer)
        if fade < 1: im = Image.fromarray((np.asarray(im) * max(0, fade)).astype(np.uint8))
        d = ImageDraw.Draw(im); d.rectangle([0, 0, W, BAR - 1], fill=(0, 0, 0)); d.rectangle([0, H - BAR, W, H], fill=(0, 0, 0))
        im.save(seq / f'{n:04d}.jpg', quality=95)
        if name and i == (count * 3 // 4 if name in ('roo', 'night', 'boom') else count // 2): stills.append((name, n))
        if name == 'roo' and i == int(2.55 * FPS): stills[-1:] = [(name, n)] if stills and stills[-1][0] == 'roo' else stills[-1:] + [(name, n)]
        n += 1
print('frames', n)
wav = OUT / 'sound.wav'
subprocess.run([sys.executable, str(HERE / 'audio.py'), str(wav)], check=True)
# loudness to -14 LUFS in two passes
import json, re
m = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(wav), '-af', 'loudnorm=I=-14:TP=-2:LRA=11:print_format=json', '-f', 'null', '-'], capture_output=True, text=True).stderr
j = json.loads(m[m.rindex('{'):])
af = f"loudnorm=I=-14:TP=-2:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true"
mp4 = OUT / 'trailer.mp4'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', str(seq / '%04d.jpg'), '-i', str(wav), '-af', af, '-ar', '48000',
                '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-maxrate', '5500k', '-bufsize', '11000k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
                '-shortest', '-movflags', '+faststart', str(mp4)], check=True)
sheet = Image.new('RGB', (480 * 3, 270 * ((len(stills) + 2) // 3)))
for k, (name, f) in enumerate(stills):
    im = Image.open(seq / f'{f:04d}.jpg').resize((480, 270)); ImageDraw.Draw(im).text((8, 4), f'{k + 1}. {name} {f / FPS:.1f}s', font=font(13), fill=(255, 220, 90))
    sheet.paste(im, (k % 3 * 480, k // 3 * 270))
sheet.save(OUT / 'contact.jpg', quality=88)
