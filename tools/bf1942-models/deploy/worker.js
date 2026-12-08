// The 1942reforged.com Worker (features/deploy-list). Cloudflare serves every
// file of the upload folder (`out/deploy-4x/site`) itself; this runs only for
// a path that is not one of them:
//
//   - `/` goes to the welcome page (the tree's `index.html` is the model
//     browser, which is not shipped);
//   - a byte-identical copy (`aliases.json`, written by deploy_list.py --site)
//     is answered with the one file shipped for it, so 7,106 paths cost no
//     upload and no file of the 20,000 a deploy may hold;
//   - a glb is answered with its `.gz` twin as `Content-Encoding: gzip`
//     (static assets would send it whole);
//   - `/netcode` answers that multiplayer is off: the public site has no room
//     server yet (site-config.js hides the way in);
//   - www. goes to the bare domain.
import ALIASES from './aliases.json';

const HOME = '/welcome.html';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    let path;
    try { path = decodeURIComponent(url.pathname).replace(/^\/+/, ''); } catch { path = url.pathname.slice(1); }
    if (path === '') return Response.redirect(new URL(HOME, url).toString(), 302);
    if (path === 'netcode' || path.startsWith('netcode/')) {
      return new Response(JSON.stringify({ error: 'Multiplayer is off on this site for now.' }),
        { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    const canonical = ALIASES[path] ?? path;
    if (canonical.endsWith('.glb')) {
      // Shipped only as its gzip twin (deploy_list.py): sent as the glb, encoded.
      const twin = await env.ASSETS.fetch(new Request(new URL(`/${canonical}.gz`, url), request));
      if (twin.status === 200 || twin.status === 304) {
        const headers = new Headers(twin.headers);
        headers.set('content-type', 'model/gltf-binary');
        headers.set('content-encoding', 'gzip');
        return new Response(twin.body, { status: twin.status, headers, encodeBody: 'manual' });
      }
    }
    if (canonical !== path) {
      const target = new URL(url);
      target.pathname = `/${canonical}`;
      return env.ASSETS.fetch(new Request(target.toString(), request));
    }
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
  },
};
