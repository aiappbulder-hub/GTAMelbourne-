#!/usr/bin/env python3
"""Writes js/council-trees.bin.gz from the City of Melbourne tree survey (CC BY 4.0).

usage: python3 tools/melbourne/build-council-trees.py trees.csv

Source: "Trees, with species and dimensions (Urban Forest)", data.melbourne.vic.gov.au.
Trees are projected into the game frame (osm.mjs toWorld), quantised to 0.5 m, grouped into ten shapes, sized from the
trunk diameter, thinned, and put in Morton order. Buildings, roads and water are filtered by the game at load
(js/council-trees.js), with its own geometry.
Format (gzipped): 'MTR1', u32 count, u32 xBytes, u32 zBytes, zigzag varint x deltas, z deltas, count x (type<<4 | size).
"""
import csv, gzip, math, os, struct, sys

LAT0, LON0, BEARING = -37.815488, 144.966545, -19.18
A, E2 = 6378137.0, 6.69437999014e-3
PHI = math.radians(LAT0); S = math.sin(PHI)
KX = math.radians(1) * (A / math.sqrt(1 - E2 * S * S)) * math.cos(PHI)
KY = math.radians(1) * (A * (1 - E2)) / (1 - E2 * S * S) ** 1.5

def world(lon, lat):
    e, n = (lon - LON0) * KX, (lat - LAT0) * KY
    t = math.radians(BEARING); c, s = math.cos(t), math.sin(t)
    return e * c - n * s, -(e * s + n * c)

PLANE, ELM, REDGUM, LEMONGUM, FIG, SHEOAK, WATTLE, PALM, BROAD, CONIFER = range(10)
# typical mature trunk diameter (cm) per shape: a tree this thick is drawn a little over the nominal size
TYPICAL = [65, 75, 70, 55, 100, 35, 25, 60, 40, 55]
GENUS = {'Platanus': PLANE, 'Ulmus': ELM, 'Zelkova': ELM, 'Celtis': ELM, 'Eucalyptus': REDGUM, 'Corymbia': LEMONGUM,
         'Angophora': LEMONGUM, 'Ficus': FIG, 'Allocasuarina': SHEOAK, 'Casuarina': SHEOAK, 'Acacia': WATTLE,
         'Phoenix': PALM, 'Washingtonia': PALM, 'Livistona': PALM, 'Syagrus': PALM, 'Howea': PALM, 'Trachycarpus': PALM,
         'Butia': PALM, 'Jubaea': PALM, 'Araucaria': CONIFER, 'Pinus': CONIFER, 'Cedrus': CONIFER, 'Agathis': CONIFER,
         'Callitris': CONIFER, 'Cupressus': CONIFER, 'Sequoia': CONIFER, 'Picea': CONIFER}
SHRUBS = {'Bursaria', 'Kunzea', 'Myrsine', 'Hakea', 'Grevillea', 'Callistemon', 'Leptospermum', 'Correa'}

def main(path):
    trees = []
    with open(path, encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            try:
                x, z = world(float(r['longitude']), float(r['latitude']))
            except ValueError:
                continue
            genus = r['genus'].strip()
            kind = GENUS.get(genus, WATTLE if genus in SHRUBS else BROAD)
            try:
                dbh = float(r['diameter_breast_height'])
            except ValueError:
                dbh = 0
            if genus in SHRUBS and dbh < 20:
                continue
            if dbh <= 0:
                dbh = TYPICAL[kind] * {'Juvenile': 0.2, 'Semi-Mature': 0.45}.get(r['age_description'], 0.7)
            size = max(0, min(15, round(math.sqrt(dbh / TYPICAL[kind]) * 12)))
            trees.append((dbh, round(x * 2), round(z * 2), kind, size))
    # thin: biggest first, a minimum spacing (wider for small trees) and a cap per 40 m square for the dense parks
    trees.sort(key=lambda t: (-t[0], t[1], t[2]))
    grid, square, kept = {}, {}, []
    for _, qx, qz, kind, size in trees:
        x, z = qx / 2, qz / 2
        gap = 5.5 if kind in (WATTLE, SHEOAK) else 3.5
        cx, cz = int(x // 6), int(z // 6)
        if any((x - a) ** 2 + (z - b) ** 2 < gap * gap
               for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in grid.get((cx + i, cz + j), ())):
            continue
        sq = (int(x // 40), int(z // 40))
        if square.get(sq, 0) >= 22:
            continue
        square[sq] = square.get(sq, 0) + 1
        grid.setdefault((cx, cz), []).append((x, z))
        kept.append((qx, qz, kind, size))

    def morton(t):
        x, z = t[0] + 32768, t[1] + 32768
        return sum(((x >> i) & 1) << (2 * i) | ((z >> i) & 1) << (2 * i + 1) for i in range(16))
    kept.sort(key=morton)

    def stream(values):
        out, prev = bytearray(), 0
        for v in values:
            d, prev = v - prev, v
            d = d * 2 if d >= 0 else -d * 2 - 1
            while d > 127:
                out.append(d & 127 | 128); d >>= 7
            out.append(d)
        return bytes(out)
    xs, zs = stream(t[0] for t in kept), stream(t[1] for t in kept)
    raw = b'MTR1' + struct.pack('<III', len(kept), len(xs), len(zs)) + xs + zs + bytes(k << 4 | s for _, _, k, s in kept)
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../js/council-trees.bin.gz')
    with open(out, 'wb') as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    print(f'{len(kept)} of {len(trees)} trees, {os.path.getsize(out)} bytes')
    print('per shape', [sum(t[2] == k for t in kept) for k in range(10)])

if __name__ == '__main__':
    main(sys.argv[1])
