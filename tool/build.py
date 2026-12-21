"""원본 폴더를 잠긴 본체로 묶는다.  TW_CODE=개통코드 python3 tool/build.py <원본 폴더>
원본과 개통 코드는 이 저장소에 넣지 않는다."""
import gzip, hashlib, json, os, re, struct, sys, glob
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
src, here = sys.argv[1], os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
code = re.sub(r'[^A-Z0-9]', '', os.environ['TW_CODE'].upper())
files = sorted(os.path.relpath(os.path.join(d, f), src) for d, _, fs in os.walk(src) for f in fs)
blobs = [open(os.path.join(src, f), 'rb').read() for f in files]
head = json.dumps([[f, len(b)] for f, b in zip(files, blobs)]).encode()
plain = gzip.compress(struct.pack('>I', len(head)) + head + b''.join(blobs), 9)
iv = os.urandom(12)
out = iv + AESGCM(hashlib.sha256(b'tw-bundle:' + code.encode()).digest()).encrypt(iv, plain, None)
for p in glob.glob(here + '/app.*.bin'): os.remove(p)
name = 'app.' + hashlib.sha256(out).hexdigest()[:10] + '.bin'
open(os.path.join(here, name), 'wb').write(out)
open(os.path.join(here, 'bundle.js'), 'w').write("window.TW_BUNDLE = '%s';\n" % name)
print(name, len(out))
