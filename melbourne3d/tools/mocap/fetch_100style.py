# Downloads single files out of the 1.4 GB 100STYLE.zip on Zenodo (CC BY 4.0) with HTTP range requests.
# Usage: python3 -I fetch_100style.py                      (lists the styles)
#        python3 -I fetch_100style.py <outdir> Name.bvh ...  (outdir: an empty scratch folder, never inside the repo)
import io,sys,zipfile,urllib.request,time
URL='https://zenodo.org/api/records/8127870/files/100STYLE.zip/content'
class R(io.RawIOBase):
    def __init__(s): s.p=0; s.n=1468515354; s.buf={}
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.p
    def seek(s,o,w=0):
        s.p={0:o,1:s.p+o,2:s.n+o}[w]; return s.p
    def get(s,a,b):
        for i in range(5):
            try:
                q=urllib.request.Request(URL,headers={'Range':f'bytes={a}-{b}','User-Agent':'mocap-fetch'})
                return urllib.request.urlopen(q,timeout=90).read()
            except Exception as e: print(e); time.sleep(20)
        raise SystemExit('download failed')
    def readinto(s,m):
        k=len(m)
        if s.p>=s.n or k==0: return 0
        C=1<<20; c=s.p//C
        if c not in s.buf: s.buf[c]=s.get(c*C,min(s.n,(c+1)*C)-1)
        d=s.buf[c][s.p-c*C:s.p-c*C+k]; m[:len(d)]=d; s.p+=len(d); return len(d)
z=zipfile.ZipFile(io.BufferedReader(R(),1<<16))
names=z.namelist()
if len(sys.argv)<3:
    print(len(names)); print([n for n in names if 'Neutral' in n or n.endswith('csv')]); print(sorted({n.split('/')[1] for n in names if n.count('/')>1}))
else:
    out=sys.argv[1]
    for want in sys.argv[2:]:
        for n in names:
            if n.rsplit('/',1)[-1]==want:
                open(f'{out}/{want}','wb').write(z.read(n)); print('got',n)
