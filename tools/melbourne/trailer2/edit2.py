# Cuts the filmed frames into trailer.mp4 and trailer-clean.mp4 (1920x1080, 24 fps), with titles, our own score and the voices.
# usage: python edit2.py [OUT_DIR]   (needs numpy, Pillow, soundfile; ffmpeg). Missing voice clips leave a silent slot.
import sys, json, subprocess, pathlib, shutil, numpy as np
from PIL import Image, ImageDraw, ImageFont
import audio2
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/claude-0/s/118523784818/scratchpad/trailer2')
FPS, W, H, BAR = 24, 1920, 1080, 131
# (shot, start s, end s, first footage frame, gamma (>1 darker), contrast, saturation)
CUT = [(None, 0, .25, 0), ('vince', .25, 2.35, 7, 1, 1.05, 1.05), ('callum', 2.35, 4.75, 3, .95, 1.05, 1.05),
       ('drone', 4.75, 5.5, 0, 1.15, 1.12, 1.18), ('drift', 5.5, 6.25, 6, 1.05, 1.08, 1.1), ('casino', 6.25, 7, 0, 1.05, 1.06, 1.05),
       ('brayden', 7, 11, 2, .95, 1.05, 1.05), ('ham', 11, 12.1, 1, 1.08, 1.08, 1.05), ('arrest', 12.1, 14.25, 2, 1, 1.06, 1.05),
       ('=TEN YEARS LATER', 14.25, 15.35, 0), ('yard', 15.35, 16.1, 0, 1.08, 1.08, 1.05), ('snake', 16.1, 18.2, 2, .9, 1.08, 1.05),
       ('car', 18.2, 20.1, 1, .88, 1.08, 1.08), ('police', 20.1, 21, 2, .9, 1.08, 1.1), ('tess', 21, 21.75, 0, 1, 1.06, 1.05),
       ('paper', 21.75, 22.75, 2, .95, 1.06, 1.05), ('boom', 22.75, 23.75, 2, 1, 1.08, 1.1), ('dish', 23.75, 25.75, 1, 1, 1.05, 1.05),
       ('gee', 25.75, 28.25, 2, 1, 1.05, 1.05), ('night', 28.25, 30, 0, 1, 1.06, 1.08)]
def grade(a, g, c, s):
    a = a ** g; a = (a - 0.45) * c + 0.45
    l = a @ np.array([0.299, 0.587, 0.114], np.float32)
    a = l[..., None] + (a - l[..., None]) * s
    a += np.array([0.012, 0.0, -0.012], np.float32) * (l[..., None] - 0.45) * 2
    return np.clip(a, 0, 1)
def font(px, bold=True): return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf' % ('-Bold' if bold else ''), px)
def text(lines):
    t = Image.new('RGBA', (W, H)); d = ImageDraw.Draw(t)
    for y, s, f, gap, fill in lines:
        x = (W - sum(d.textlength(ch, font=f) + gap for ch in s) + gap) / 2
        for ch in s:
            d.text((x + 4, y + 4), ch, font=f, fill=(0, 0, 0, 190)); d.text((x, y), ch, font=f, fill=fill); x += d.textlength(ch, font=f) + gap
    return t
title = text([(380, 'MELBOURNE', font(176), 22, (255, 248, 232, 255)), (626, 'A free game. In your browser. Coming soon.', font(46, False), 2, (255, 214, 140, 255))])
seq = OUT / 'seq'; shutil.rmtree(seq, ignore_errors=True); seq.mkdir(parents=True)
stills, n = [], 0
for cut in CUT:
    name, t0, t1, off = cut[:4]; a0, a1 = round(t0 * FPS), round(t1 * FPS); count = a1 - a0; assert a0 == n
    black = name is None or name.startswith('=')
    files = [] if black else sorted((OUT / 'frames' / name).glob('*.jpg'))
    if not black and len(files) < off + count: print('SHORT', name, len(files), 'of', off + count)
    card = text([(495, name[1:], font(84), 16, (240, 236, 228, 255))]) if name and name.startswith('=') else None
    for i in range(count):
        if black or not files: im = Image.new('RGB', (W, H))
        else:
            im = Image.open(files[min(off + i, len(files) - 1)]).convert('RGB')
            if im.size != (W, H): im = im.resize((W, H), Image.LANCZOS)
            im = Image.fromarray((grade(np.asarray(im, np.float32) / 255, *cut[4:]) * 255 + .5).astype(np.uint8))
        if card: im.paste(card, (0, 0), card)
        if name == 'ham': sub = text([(H - BAR - 70, 'Do we want a ham?', font(40, False), 1, (255, 255, 255, 255))]); im.paste(sub, (0, 0), sub)  # (the one line that's hard to catch)
        fade = 1.0
        if name == 'vince': fade = min(1, (i + 1) / 10)
        if name == 'night':
            k = min(1, i / 6); layer = title.copy()
            im = Image.fromarray((np.asarray(im) * (1 - 0.35 * k)).astype(np.uint8))
            layer.putalpha(layer.getchannel('A').point(lambda v: int(v * k))); im.paste(layer, (0, 0), layer)
            fade = min(1, (count - 1 - i) / 6)
        if fade < 1: im = Image.fromarray((np.asarray(im) * max(0, fade)).astype(np.uint8))
        d = ImageDraw.Draw(im); d.rectangle([0, 0, W, BAR - 1], fill=(0, 0, 0)); d.rectangle([0, H - BAR, W, H], fill=(0, 0, 0))
        im.save(seq / f'{n:04d}.jpg', quality=95)
        if name and i == count * 2 // 3: stills.append((name, n))
        n += 1
print('frames', n)
for clean, out in ((False, 'trailer.mp4'), (True, 'trailer-clean.mp4')):
    wav = OUT / out.replace('.mp4', '.wav'); audio2.mix(wav, clean)
    m = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(wav), '-af', 'loudnorm=I=-14:TP=-1.5:LRA=14:print_format=json', '-f', 'null', '-'], capture_output=True, text=True).stderr
    j = json.loads(m[m.rindex('{'):])
    af = f"loudnorm=I=-14:TP=-1.5:LRA=14:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true"
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', str(seq / '%04d.jpg'), '-i', str(wav), '-af', af, '-ar', '48000',
                    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-maxrate', '5600k', '-bufsize', '11200k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
                    '-t', '30', '-movflags', '+faststart', str(OUT / out)], check=True)
    print(out, (OUT / out).stat().st_size)
sheet = Image.new('RGB', (480 * 4, 270 * ((len(stills) + 3) // 4)))
for k, (name, f) in enumerate(stills):
    im = Image.open(seq / f'{f:04d}.jpg').resize((480, 270), Image.LANCZOS); ImageDraw.Draw(im).text((8, 8), f'{k + 1}. {name.strip("=")}  {f / FPS:.1f}s', font=font(15), fill=(255, 220, 90))
    sheet.paste(im, (k % 4 * 480, k // 4 * 270))
sheet.save(OUT / 'contact.jpg', quality=90)
