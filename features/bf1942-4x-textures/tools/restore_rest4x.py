"""Undo install_rest4x.py: copy every backed-up file back into viewer-4x."""
import os, shutil, sys
BAK, V = sys.argv[1:3]
n = 0
for r, _, fs in os.walk(BAK):
    for f in fs:
        src = os.path.join(r, f)
        dst = os.path.join(V, os.path.relpath(src, BAK))
        shutil.copy2(src, dst + '.tmprestore'); os.replace(dst + '.tmprestore', dst); n += 1
print('restored', n)
