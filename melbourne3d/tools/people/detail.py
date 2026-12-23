#!/usr/bin/env python3
"""Close-up versions of the Rocketbox people who are filmed close: their textures again from the 2048 px originals, with a roughness map
(skin, eyes, cloth and leather each their own shine) and, for Little G, a few days of stubble. The mesh and bones are the game's own GLB's.

    python3 melbourne3d/tools/people/detail.py <dir with the original .tga files>     (needs Pillow, numpy, scipy)

The originals: github.com/microsoft/Microsoft-Rocketbox (MIT), Assets/Avatars/Adults/<avatar>/Textures. Writes assets/people/Little_G.glb
(from Male_Adult_07) and Brayden.glb (from Male_Adult_17), which only their own jobs load.
"""
import io, json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
PEOPLE, SRC = Path(__file__).resolve().parents[2] / 'assets/people', Path(sys.argv[1])
load = lambda n: np.asarray(Image.open(SRC / f'{n}.tga').convert('RGB'), np.float32) / 255
smooth = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(np.clip((x - a) / (b - a), 0, 1))

def jpg(a, size, q): # (upside down: the converter, convert.html, stored the game's that way)
    b = io.BytesIO(); Image.fromarray((np.clip(a[::-1], 0, 1) * 255 + .5).astype(np.uint8)).resize((size, size), Image.LANCZOS).save(b, 'JPEG', quality=q, subsampling=0 if q > 88 else 2); return b.getvalue()

def ell(cx, cy, rx, ry, soft=.25, n=2048):
    y, x = np.mgrid[0:n, 0:n] / n
    return 1 - smooth(1 - soft, 1 + soft, np.hypot((x - cx) / rx, (y - cy) / ry))

def crisp(a, k=.55): return a + (a - gaussian_filter(a, (1.6, 1.6, 0))) * k

def stubble(head):
    """Short dark hairs over the jaw, chin and lip, thinning up the cheeks, each a few px long and lying downwards"""
    r = np.random.default_rng(5); n = 2048
    y, x = np.mgrid[0:n, 0:n] / n
    jaw = smooth(.375, .455, y + .20 * np.abs(x - .5) + gaussian_filter(r.normal(0, 1, (n, n)).astype(np.float32), 24) * .5) * (1 - smooth(.475, .54, y)) * (1 - smooth(.165, .215, np.abs(x - .5)))
    lip = ell(.5, .379, .056, .013, .5) * .9
    m = np.clip(np.maximum(jaw, lip) - ell(.5, .404, .053, .019, .25) * 1.2, 0, 1) # (not the lips themselves)
    ink = np.zeros((n, n), np.float32)
    for _ in range(42000):
        px, py = r.uniform(.27, .73) * n, r.uniform(.30, .56) * n
        if r.random() > m[int(py), int(px)] ** .8: continue
        a, L, w = np.pi / 2 + r.normal(0, .45) + (px / n - .5) * 1.2, r.uniform(2.5, 6), r.uniform(.25, .75)
        for t in np.linspace(0, 1, 9): ink[min(n - 1, int(py + np.sin(a) * L * t)), min(n - 1, int(px + np.cos(a) * L * t))] = max(w * (1 - t * .6), ink[min(n - 1, int(py + np.sin(a) * L * t)), min(n - 1, int(px + np.cos(a) * L * t))])
    ink = gaussian_filter(ink, .55)
    shade = m[..., None] * .16
    out = head * (1 - shade) + np.array([.23, .20, .19]) * shade
    k = np.clip(ink, 0, .6)[..., None]
    return out * (1 - k) + np.array([.10, .075, .065]) * k

def skin_mask(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    return ((r > .42) & (r > g * 1.18) & (g > b * 1.04)).astype(np.float32)

def rough(a, base, skin, extra=(), only=None):
    lum = a.mean(-1); fine = lum - gaussian_filter(lum, 5)
    s = skin_mask(a)
    if only: s[:int(only * len(s))] = 0; s[:, 620:1430] = 0 # (the hands, at the foot of the sheet: not a skin-coloured shirt)
    R = base + (skin - base) * gaussian_filter(s, 3) - fine * .5
    for m, v in extra: R = R * (1 - m) + v * m
    o = np.zeros(a.shape, np.float32); o[..., 0] = 1; o[..., 1] = np.clip(R, .05, 1); return o

def build(src, dst, pre, head_size=2048, body_size=2048, eye=(.26, .925), face=None):
    raw = (PEOPLE / f'{src}.glb').read_bytes(); n = struct.unpack('<I', raw[12:16])[0]
    j, blob = json.loads(raw[20:20 + n]), raw[28 + n:]
    head, body = load(f'{pre}_head_color'), load(f'{pre}_body_color')
    R_head = rough(head, .78, .5, extra=[(ell(*eye, .036, .036, .1), .07), (ell(.5, .404, .05, .017, .3) if face else 0, .36), (ell(.5, .30, .045, .10, .8) * .5, .42)])
    R_body = rough(body, .93, .55, only=.82)
    if face: head = face(head)
    new = {f'{pre}_body': [jpg(crisp(body), body_size, 84), jpg(load(f'{pre}_body_normal'), 1024, 88), jpg(R_body, 512, 82)],
           f'{pre}_head': [jpg(crisp(head, .35), head_size, 88), jpg(load(f'{pre}_head_normal'), 1024, 90), jpg(R_head, 1024, 86)]}
    views = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in j['bufferViews']]
    for m in j['materials']:
        if m['name'] not in new: continue
        c, nm, ro = new[m['name']]; pbr = m['pbrMetallicRoughness']
        views[j['images'][j['textures'][pbr['baseColorTexture']['index']]['source']]['bufferView']] = c
        views[j['images'][j['textures'][m['normalTexture']['index']]['source']]['bufferView']] = nm
        views.append(ro); j['bufferViews'].append({'buffer': 0})
        j['images'].append({'mimeType': 'image/jpeg', 'bufferView': len(views) - 1})
        t = {**j['textures'][pbr['baseColorTexture']['index']], 'source': len(j['images']) - 1}; j['textures'].append(t)
        pbr['metallicRoughnessTexture'] = {'index': len(j['textures']) - 1, 'texCoord': 0}; pbr['roughnessFactor'] = 1
    out = b''
    for v, d in zip(j['bufferViews'], views): v['byteOffset'], v['byteLength'] = len(out), len(d); out += d + b'\0' * (-len(d) % 4)
    j['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    (PEOPLE / f'{dst}.glb').write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + out)
    print(dst, round((28 + len(js) + len(out)) / 1e6, 2), 'MB'); return head, R_head, R_body

if __name__ == '__main__':
    a = build('Male_Adult_07', 'Little_G', 'm013', eye=(.263, .932), face=stubble)
    b = build('Male_Adult_17', 'Brayden', 'm022', eye=(.19, .717))
    if len(sys.argv) > 2: # (a sheet to look at)
        o = Image.new('RGB', (2100, 1400))
        for i, x in enumerate([a[0][500:1200, 600:1500], a[1], a[2], b[0][400:1200, 500:1500], b[1], b[2]]): o.paste(Image.fromarray((np.clip(x, 0, 1) * 255).astype(np.uint8)).resize((700, 700)), (i % 3 * 700, i // 3 * 700))
        o.save(sys.argv[2])
