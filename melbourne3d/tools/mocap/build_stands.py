# Cuts the standing, talking, arguing and listening loops out of the CMU motion capture into assets/mocap/stands.json,
# played by js/stands.js (they replace the game's idle and talk clips). Same data layout as build_acts.py. The stretches were
# picked for hands that keep off the head and body (check with tools/mocap/rubs.py).
# Usage (from melbourne3d/):  python3 -I tools/mocap/build_stands.py <folder of SS_NN.bvh>
import json, os, sys
sys.dont_write_bytecode = True
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import build_acts as B

B.SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets/mocap/stands.json')

def loop(clip, t0, t1, mirror=False):
    return B.act(*B.cut(clip, t0, t1, mirror), 'LR', loop=True)

def main():
    A = {
        'idle1': loop('40_10', 0.0, 6.3),           # waiting for a bus
        'idle2': loop('40_11', 0.0, 5.9),
        'look': loop('40_10', 0.3, 5.6, True),           # the first stretch, mirrored
        'listen': loop('18_08', 2.0, 7.8),          # the other half of a conversation
        'talk1': loop('18_08', 8.0, 14.0),          # talking with the hands
        'talk2': loop('18_08', 11.4, 17.4, True),
        'talk3': loop('19_08', 9.0, 14.0),
        'angry': loop('18_10', 9.5, 14.5),          # arguing
    }
    m = B.load('40_10')[0]; J = m['names'].index
    dirs = {}
    for b, (j, child) in B.BONES.items():
        if child:
            d = B.np.array([1.0 if b.startswith('Left') else -1.0, 0, 0]) if b.endswith('Hand') else m['offset'][J(child)]
            dirs[b] = [round(float(x), 4) for x in d / B.np.linalg.norm(d)]
    json.dump({'source': 'CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), BVH conversion by B. Hahne; cut by tools/mocap/build_stands.py',
               'fps': B.FPS, 'bones': B.NAMES, 'dirs': dirs, 'acts': A}, open(OUT, 'w'), separators=(',', ':'))
    print(os.path.getsize(OUT), {k: round(v['n'] / B.FPS, 1) for k, v in A.items()})

main()
