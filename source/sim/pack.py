# wind.bin + wind.bin.json -> wind.z (gzip: длина заголовка, json, кадры)
import sys,json,struct,zlib
from concurrent.futures import ThreadPoolExecutor
src,dst=sys.argv[1:3]; h=json.dumps(json.load(open(src+'.json'))).encode(); h+=b' '*(-(len(h)+4)%4)
data=struct.pack('<I',len(h))+h+open(src,'rb').read(); n=8<<20; parts=[data[i:i+n] for i in range(0,len(data),n)]
def z(k):
    c=zlib.compressobj(6,zlib.DEFLATED,-15); return c.compress(parts[k])+c.flush(zlib.Z_FINISH if k==len(parts)-1 else zlib.Z_FULL_FLUSH)
with ThreadPoolExecutor(8) as ex: out=list(ex.map(z,range(len(parts))))
crc=0
for p in parts: crc=zlib.crc32(p,crc)
open(dst,'wb').write(b'\x1f\x8b\x08\0\0\0\0\0\0\x03'+b''.join(out)+struct.pack('<II',crc,len(data)&0xffffffff)); print('raw MB',len(data)//10**6,'gz MB',sum(map(len,out))//10**6)
