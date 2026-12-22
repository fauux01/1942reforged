#!/bin/bash
# Puts worker.js and page.js in front of a script (look.js, late.js) for bench_63.mjs --eval: build.sh <script> <out>
cd "$(dirname "$0")" && python3 - "$1" "$2" <<'P'
import json, sys
worker, page = open('worker.js').read(), open('page.js').read()
open(sys.argv[2], 'w').write(page.replace('__WORKER__', json.dumps(worker), 1) + '\n' + open(sys.argv[1]).read())
P
