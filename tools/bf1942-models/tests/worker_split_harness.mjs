// Runs deploy/worker.js outside Cloudflare against an upload folder on disk
// and prints one JSON line per asked path: status, headers, and the sha256 of
// the body after its Content-Encoding is undone (features/split-large-assets).
//   node tests/worker_split_harness.mjs <site dir> <aliases.json> <split.json> <path>...
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [site, aliasesPath, splitPath, ...paths] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
let src = readFileSync(join(here, '..', 'deploy', 'worker.js'), 'utf8');
src = src.replace(/import ALIASES from '\.\/aliases\.json';/, `const ALIASES = ${readFileSync(aliasesPath, 'utf8')};`)
  .replace(/import SPLIT from '\.\/split\.json';/, `const SPLIT = ${readFileSync(splitPath, 'utf8')};`);
// Cloudflare's FixedLengthStream: a pass-through that knows its length.
globalThis.FixedLengthStream = class extends TransformStream { constructor() { super(); } };
const worker = (await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`)).default;

const env = { ASSETS: { fetch: async req => {
  const file = join(site, decodeURIComponent(new URL(req.url).pathname));
  return existsSync(file) ? new Response(readFileSync(file), { status: 200 }) : new Response('nf', { status: 404 });
} } };
const pending = [];
const ctx = { waitUntil: p => pending.push(p) };
for (const p of paths) {
  const res = await worker.fetch(new Request(`https://1942reforged.com/${p}?v=1`), env, ctx);
  let body = Buffer.from(await res.arrayBuffer());
  if (res.headers.get('content-encoding') === 'gzip') body = gunzipSync(body);
  console.log(JSON.stringify({ path: p, status: res.status, type: res.headers.get('content-type'),
    encoding: res.headers.get('content-encoding'), length: Number(res.headers.get('content-length')),
    sha256: createHash('sha256').update(body).digest('hex') }));
}
await Promise.all(pending);
