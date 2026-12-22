#!/usr/bin/env python3
"""Give the low-settings characters (assets/ara/<name>-low.glb: half-size textures, only the blink and jaw shapes) the mouth and
brow shapes that js/face-acting.js speaks with, copied from the full file beside each (the meshes are the same, vertex for vertex).
Stored as sparse 16-bit deltas, so a head gains 0.2-0.6 MB. Run again after tools/ara/optimize.py makes new files.

usage: python3 tools/ara/add_low_shapes.py assets/ara        (skips a file that has them already)
"""
import glob
import json
import struct
import sys
import numpy as np

SHAPES = ['viseme_PP', 'viseme_FF', 'viseme_I', 'viseme_O', 'viseme_U', 'mouthSmile', 'mouthFrown', 'browInnerUp', 'browDownLeft', 'browDownRight']
PARTS = ['Skin', 'Skin details', 'Eyebrows', 'Teeth', 'Tongue', 'Beard']


def load(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    return json.loads(b[20:20 + n]), b[20 + n + 8:]


def dense(j, data, ai):
    a = j['accessors'][ai]
    out = np.zeros((a['count'], 3), np.float32)
    if 'bufferView' in a:
        v = j['bufferViews'][a['bufferView']]
        out[:] = np.frombuffer(data, np.float32, a['count'] * 3, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, 3)
    if 'sparse' in a:
        s = a['sparse']
        iv, vv = j['bufferViews'][s['indices']['bufferView']], j['bufferViews'][s['values']['bufferView']]
        idx = np.frombuffer(data, {5121: np.uint8, 5123: np.uint16, 5125: np.uint32}[s['indices']['componentType']], s['count'], iv.get('byteOffset', 0))
        out[idx.astype(np.int64)] = np.frombuffer(data, np.float32, s['count'] * 3, vv.get('byteOffset', 0)).reshape(-1, 3)
    return out


def part(j, name):
    return next((m for m in j['meshes'] if m.get('name') == name and m.get('extras', {}).get('targetNames') and 'targets' in m['primitives'][0]), None)


for low in sorted(glob.glob(f'{sys.argv[1]}/*-low.glb')):
    j, data = load(low)
    full, fdata = load(low.replace('-low', ''))
    blob = bytearray(data[:j['buffers'][0]['byteLength']])
    added = 0

    def view(raw):
        while len(blob) % 4: blob.append(0)
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw)})
        blob.extend(raw)
        return len(j['bufferViews']) - 1
    for name in PARTS:
        a, b = part(j, name), part(full, name)
        if not a or not b: continue
        pa, pb = a['primitives'][0], b['primitives'][0]
        assert np.allclose(dense(j, data, pa['attributes']['POSITION']), dense(full, fdata, pb['attributes']['POSITION'])), (low, name)
        for shape in SHAPES:
            have, src = a['extras']['targetNames'], b['extras']['targetNames']
            if shape in have or shape not in src: continue
            d = dense(full, fdata, pb['targets'][src.index(shape)]['POSITION'])
            nz = np.nonzero(np.abs(d).max(1) > 1e-4)[0]
            if not len(nz): continue
            q = np.round(np.clip(d[nz], -1, 1) * 32767).astype(np.int16)
            iv, vv = view(nz.astype(np.uint16).tobytes()), view(q.tobytes())
            j['accessors'].append({'componentType': 5122, 'normalized': True, 'count': len(d), 'type': 'VEC3', 'min': q.min(0).tolist(), 'max': q.max(0).tolist(),
                                   'sparse': {'count': len(nz), 'indices': {'bufferView': iv, 'componentType': 5123}, 'values': {'bufferView': vv}}})
            pa['targets'].append({'POSITION': len(j['accessors']) - 1})
            have.append(shape)
            if 'weights' in a: a['weights'].append(0)
            added += 1
    if not added:
        print('has them', low)
        continue
    while len(blob) % 4: blob.append(0)
    j['buffers'][0]['byteLength'] = len(blob)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    before = len(data)
    with open(low, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    print(low, f'+{added} shapes, +{(len(blob) - before) / 1e6:.2f} MB')
