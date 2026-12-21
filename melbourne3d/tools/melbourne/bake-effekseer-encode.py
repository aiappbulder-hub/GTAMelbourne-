# Encodes the raw RGBA atlas from bake-effekseer.cjs: python3 -I bake-effekseer-encode.py in.rgba W H out.webp
import sys
from PIL import Image
raw, w, h, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
im = Image.frombytes('RGBA', (w, h), open(raw, 'rb').read())
im.save(out, 'WEBP', quality=90, alpha_quality=100, method=6, exact=True)
print('wrote', out, w, h)
