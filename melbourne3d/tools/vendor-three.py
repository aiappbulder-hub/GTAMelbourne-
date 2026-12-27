#!/usr/bin/env python3
"""Copy the parts of three.js the game imports (and what those import) into vendor/three/, so the game never waits on another site.
Usage: npm pack three@<version>, unpack it, then: python3 -I tools/vendor-three.py <the unpacked package folder>"""
import glob, os, re, shutil, sys
SRC = os.path.abspath(sys.argv[1]); HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(HERE, 'vendor/three')
NAMES = {'three': 'build/three.webgpu.js', 'three/webgpu': 'build/three.webgpu.js', 'three/tsl': 'build/three.tsl.js'}
IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\1""")
def resolve(spec, at=None):
    if spec in NAMES: return NAMES[spec]
    if spec.startswith('three/addons/'): return 'examples/jsm/' + spec[13:]
    if at and spec.startswith('.'): return os.path.normpath(os.path.join(os.path.dirname(at), spec))
todo, done = set(), set()
for f in glob.glob(HERE + '/js/**/*.js', recursive=True) + [HERE + '/index.html']:
    for _, spec in IMPORT.findall(open(f, encoding='utf8').read()):
        r = resolve(spec)
        if r: todo.add(r)
while todo:
    p = todo.pop()
    if p in done: continue
    src = os.path.join(SRC, p)
    if not os.path.isfile(src): sys.exit(f'missing: {p}')
    done.add(p); os.makedirs(os.path.dirname(os.path.join(OUT, p)), exist_ok=True); shutil.copyfile(src, os.path.join(OUT, p))
    for _, spec in IMPORT.findall(open(src, encoding='utf8').read()):
        r = resolve(spec, p)
        if r and r not in done: todo.add(r)
shutil.copyfile(SRC + '/LICENSE', OUT + '/LICENSE')
print(len(done), 'files', sum(os.path.getsize(os.path.join(OUT, p)) for p in done) // 1024, 'KB'); print('\n'.join(sorted(done)))
