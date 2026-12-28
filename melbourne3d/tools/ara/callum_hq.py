#!/usr/bin/env python3
"""Callum (the player, ara:player) at close-up quality, on the same skeleton, proportions and clips as before:
a new skin (MakeHuman's middle-aged skin with pores, creases, stubble hair by hair; normal and roughness maps, its UVs laid out
again so the head and hands get more of the sheet), a short crop of strand cards over a painted under-layer, wet eyes,
fuller brows, the hidden flat stubble layer dropped and the teeth slimmed. Textures are WebP (GLTFLoader reads it natively).

    git show a05f67b:melbourne3d/assets/ara/player.glb > /tmp/player-base.glb
    python3 tools/ara/callum_hq.py /tmp/player-base.glb middleage_lightskinned_male_diffuse.png

(the second file: MakeHuman's system asset skins/middleage_caucasian_male, CC0; needs numpy, Pillow, scipy.)
Writes assets/ara/player.glb and player-low.glb.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
import callum_clothes as clothes
import callum_head as head
from callum_glb import Glb, arr, decimate, image

ARA = Path(__file__).resolve().parents[2] / 'assets/ara'


def build(src, mid, low):
    rng = np.random.default_rng(11)
    g = Glb(src)
    g.mid_skin = arr(Image.open(mid))
    img = {i: (im, 86) for i, im in enumerate(g.images)}
    sized = lambda im, n: im.resize((n, n), Image.LANCZOS) if im.width > n else im
    if low:  # (the game's low settings: everything at half size)
        img = {i: (im.resize((max(128, im.width // 2),) * 2, Image.LANCZOS), 80) for i, im in enumerate(g.images)}
    del g.parts['Skin details']  # the flat stubble shell, hidden by js/people.js: it is painted into the skin
    decimate(g.parts['Teeth'], 1500)

    col, nor, ro = head.skin(g, 2048, rng, low)
    s = g.material('Skin')
    tex = lambda t: g.j['textures'][t['index']].get('source')
    n = 1024 if low else 2048
    img[tex(s['pbrMetallicRoughness']['baseColorTexture'])] = (sized(image(col), n), 80 if low else 88)
    img[tex(s['pbrMetallicRoughness']['metallicRoughnessTexture'])] = (sized(image(ro), n // 2), 80)
    img[tex(s['normalTexture'])] = (sized(image(nor), n), 80 if low else 86)

    h = g.material('Hair')
    img[tex(h['pbrMetallicRoughness']['baseColorTexture'])] = (head.hair(g, 512 if low else 1024, rng, cards=260 if low else 700), 88)
    h['pbrMetallicRoughness']['roughnessFactor'] = .85
    h['alphaCutoff'] = .35

    e = g.material('Eyes')
    img[tex(e['pbrMetallicRoughness']['baseColorTexture'])] = (image(head.eyes(g, 256 if low else 512, rng)), 90)
    e['pbrMetallicRoughness']['roughnessFactor'] = .06
    b = g.material('Eyebrows')
    img[tex(b['pbrMetallicRoughness']['baseColorTexture'])] = (Image.fromarray((head.brows(g, 256 if low else 512, rng) * 255).astype(np.uint8), 'RGBA'), 90)
    b['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, 1]

    o = g.material('Outfit')
    col, nor, count = clothes.outfit(g, 1024 if low else 2048, rng)
    print('buttons', count)
    img[tex(o['pbrMetallicRoughness']['baseColorTexture'])] = (image(col), 80 if low else 86)
    img[tex(o['normalTexture'])] = (image(nor), 78 if low else 84)
    o['pbrMetallicRoughness']['roughnessFactor'] = .9
    print('skin tucked under the shirt:', clothes.tuck_skin(g))

    sh = g.material('Shoes')
    col, nor = clothes.boots(g, 512 if low else 1024, rng)
    img[tex(sh['pbrMetallicRoughness']['baseColorTexture'])] = (image(col), 82 if low else 88)
    img[tex(sh['normalTexture'])] = (image(nor), 80 if low else 86)
    sh['pbrMetallicRoughness']['roughnessFactor'] = .62

    out = ARA / f'player{"-low" if low else ""}.glb'
    size = g.write(out, img)
    print(out.name, round(size / 1e6, 2), 'MB', {k: len(v['idx']) for k, v in g.parts.items()}, sum(len(v['idx']) for v in g.parts.values()), 'triangles')


if __name__ == '__main__':
    for low in (False, True):
        build(sys.argv[1], sys.argv[2], low)
