// Local mod (INVENTION): a picture-in-picture sniper scope (the owner,
// 2026-11-16: "Implement and test a realistic picture-in-picture (PiP)
// sniper scope for the No4 sniper ... make it so we can remove it if it's too
// process heavy or ugly").
//
// Retail has no such scope: zoomed, a sniper's world view narrows to the
// weapon's `zoomFov` and the HUD lays the scope picture over it
// (`scope-feel.js` here, with its raise, fade and lens). With PiP the rifle
// stays in the hands, the eye comes to the scope's eyepiece, the world view
// keeps its normal field of view, and the scope's own magnified view is drawn
// ON THE REAR LENS: a second camera from the eye along the aim, into a render
// target, sampled by the lens's own material, the nation's reticle on top.
//
// What the owner's GLB (`models/pip/No4Sniper-ads.glb`, a Blender export of
// the rifle) gives, and the only things read from it:
//   - `ADS_Anchor`, an Empty: the eye's place and facing in the rifle's frame
//     (0, 0.099, 0.017; no turn): 3.8 cm behind the lens on the scope's axis.
//   - The rear lens: the `ScopeLens` primitive of the scope's mesh, a 13-point
//     disc of radius 14.4 mm facing back (+Z). Its UVs are left-over atlas
//     coordinates, so the lens is mapped from its own positions instead.
// The rest of that file is the shipped rifle without the game's `extras`
// (no bound bones, no fire-arms data, no effect kinds), so the game keeps its
// own rig and hangs the lens and the anchor on the rig's own scope node. Its
// housing is the shipped one less the 13 points of glass, which the shipped
// scope draws with the scope's texture; the PiP lens sits 0.3 mm in front.
//
// Switches: `?pipscope=0` the full-screen scope as before; `?pipzoom=`
// magnification (4); `?pipres=` the target's size (768); `?pipeye=` the eye
// that many metres further back from the anchor (0); `?pipaa=` MSAA samples
// (0). Only rifles matching `PIP.weapons` use it, each with the owner's ADS
// GLB: the No4Sniper (the US, British and Soviet scouts), the K98Sniper (the
// German and Japanese scouts; 2026-11-16) and the Gewehr43_zf4 (Secret
// Weapons' German scout; 2026-11-16, its lens on the rifle's body, whose two
// primitives are swapped for the GLB's). Any other scope keeps the old one.
//
// What it costs: the world drawn a second time, through a ~11 degree view, at
// 768 x 768, only while the scope is up (`scopeIn` past `PIP.drawFrom`),
// without the shadow map's update and without the post chain (the frame's
// own grading, bloom and eye then run over the lens with the rest of the
// frame). The ground fog and the light shafts are a post pass of the main
// view (post-fx.js `afterWorld`); the scope's view gets its own run of it
// (`fogInto`, at half the target's size, `?pipfog=0` without).

import * as THREE from './vendor/three.module.js';
import { OPTICS, RETICLES, reticleFor } from './optic-overlay.js';
import { SCOPE_FEEL, SCOPE_MOTION } from './scope-feel.js';
import { GPU } from './gpu-renderer.js';
import { createLensNode } from './pip-scope-tsl.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();
const num = (k, d) => { const v = Number(params.get(k)); return params.has(k) && Number.isFinite(v) ? v : d; };

export const PIP = {
  on: params.get('pipscope') !== '0',
  /** The rifles that use it, by the hand weapon's name. */
  weapons: /^(no4sniper|k98sniper|gewehr43_zf4|m91)$/i,
  /** Their ADS GLB (the owner's), by name. */
  glb: {
    no4sniper: 'models/pip/No4Sniper-ads.glb',
    k98sniper: 'models/pip/K98Sniper-ads.glb',
    gewehr43_zf4: 'models/pip/Gewehr43_zf4-ads.glb',
    // Battlefield Vietnam's M91/30, the Soviet scout's (kit-swaps.js).
    m91: 'models/pip/M91-ads.glb',
  },
  /** Local mod: the smoke and the effects drawn after the scope's fog, as
   *  the main view draws them (`?piplate=0` the old single pass). */
  lateAfterFog: params.get('piplate') !== '0',
  /** Magnification against the main view. */
  mag: Math.max(1, num('pipzoom', 4)),
  /** The render target's side (px). */
  size: Math.max(128, Math.min(2048, Math.round(num('pipres', 1024)))),
  /** Local mod: the target sized to the lens as it stands on the screen, a
   *  texel to a pixel across the lens and its margin, at most `sizeMax` (the
   *  owner, 2026-11-22: "can you also increase the sniper scope
   *  resolution?"). It was 768 at any screen. Only the middle third of the
   *  lens's radius shows through the eyepiece, so at 768 the picture had
   *  about half a texel to a screen pixel; a 600-pixel-high frame asks 1408,
   *  and 1536 (four times the old pixels) is the most it gets: a texel to a
   *  pixel on a 1300-pixel-high frame would be ~3000, the whole frame's work
   *  again while scoped. `?pipres=` fixes the size instead; `size` is the
   *  first frame's. */
  autoSize: !params.has('pipres'),
  sizeMin: 768, sizeMax: Math.max(512, Math.min(2048, Math.round(num('pipmax', 1536)))),
  samples: Math.max(0, Math.min(8, Math.round(num('pipaa', 0)))),
  /** Scoped mouse speed relative to hip fire (local-look.js). */
  look: Math.max(0.05, num('piplook', 0.26)),
  /** The first-person view while scoped, against the hip's field of view:
   *  closer to the eyepiece, the scope's own field unchanged (the owner,
   *  2026-11-16: "zoom in a bit more of the first person view, not the actual
   *  optics. I just wanna get a bit closer to the scope"). */
  view: Math.max(0.3, Math.min(1, num('pipview', 0.8))),
  /** The eye this far behind the anchor (m), every rifle (`?pipeye=`). */
  eyeBack: num('pipeye', 0),
  /** And this much more for one rifle (m), by name. The Gewehr 43's ZF4 has
   *  a deep eyecup, 2.1 cm behind its lens, and its `ADS_Anchor` sits 1.6 cm
   *  behind that, so the cup filled the whole view; 2 cm more gives it the
   *  No4's 3.3 cm from the eye to the back of the eyepiece (the K98's 4.5). */
  eyeFor: { gewehr43_zf4: 0.02 },
  /** The share of the glass a rifle's eyepiece leaves in sight, by name: the
   *  old scope's tube mask and eye shadow are fitted to it, so their soft
   *  dark edge shows (the reticle and the view keep the whole lens). The
   *  M91's opening is 10.0 mm across a 12.1 mm lens, 0.83, and 0.8 keeps the
   *  edge clear of the opening's corners (the owner, 2026-11-16:
   *  "some gradient in the edges like the others"); the others show all of
   *  theirs. */
  windowFor: { m91: 0.8 },
  /** Other meshes of a rifle's ADS file drawn in place of the rig's own while
   *  PiP is on, by rifle and node name. The M91's eyepiece is part of its
   *  body (`M91Complex`), not of the lens's mesh, so without this the owner's
   *  round eyepiece never reached the game and BF Vietnam's 18-sided one
   *  stayed (the owner, 2026-11-16: "the edges are still weird"). */
  bodyFor: { m91: ['M91Complex'] },
  /** The scope's view this much wider than the lens shows, so a kick that
   *  carries the lens off the aim still finds picture under it. */
  margin: 1.25,
  /** The near pass's near plane at the eye (m): the lens is 3.8 cm off. */
  near: 0.01,
  /** The ground fog and light shafts over the scope's view (`?pipfog=0` off). */
  fog: params.get('pipfog') !== '0',
  /** The scope's view is drawn from this far into the scope-in. */
  drawFrom: 0.05,
  /** How far behind the lens the glass of the shipped housing sits (m). */
  lift: 0.0003,
};

// --------------------------------------------------------------------------
// The GLB: just its JSON and its binary, no textures decoded.

const loads = new Map();

function readAccessor(json, bin, index) {
  const a = json.accessors[index];
  const view = json.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const Type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType];
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const stride = view.byteStride ?? 0;
  const size = Type.BYTES_PER_ELEMENT * n;
  if (!stride || stride === size) return new Type(bin.buffer.slice(bin.byteOffset + start, bin.byteOffset + start + a.count * size));
  const out = new Type(a.count * n);
  const dv = new DataView(bin.buffer, bin.byteOffset);
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      const at = start + i * stride + k * Type.BYTES_PER_ELEMENT;
      out[i * n + k] = Type === Float32Array ? dv.getFloat32(at, true) : Type === Uint32Array ? dv.getUint32(at, true)
        : Type === Uint16Array ? dv.getUint16(at, true) : dv.getUint8(at);
    }
  }
  return out;
}

function nodeMatrix(node) {
  const m = new THREE.Matrix4();
  if (node.matrix) return m.fromArray(node.matrix);
  return m.compose(new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
    new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(node.scale ?? [1, 1, 1])));
}

/** `{ anchor: Matrix4 (in the scope node's frame), positions, index,
 *  centre: Vector3, radius }`, or null when the file lacks either part. */
export function parseAdsGlb(buffer, bodyNames = []) {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) return null;
  let off = 12, json = null, bin = null;
  while (off < buffer.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const body = new Uint8Array(buffer, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    off += 8 + len;
  }
  if (!json || !bin) return null;
  const nodes = json.nodes ?? [];
  const parent = new Map();
  nodes.forEach((n, i) => (n.children ?? []).forEach(c => parent.set(c, i)));
  const world = i => {
    const m = nodeMatrix(nodes[i]);
    for (let p = parent.get(i); p !== undefined; p = parent.get(p)) m.premultiply(nodeMatrix(nodes[p]));
    return m;
  };
  const anchorAt = nodes.findIndex(n => n.name === 'ADS_Anchor');
  const lensMaterial = (json.materials ?? []).findIndex(m => /scopelens/i.test(m.name ?? ''));
  let scopeAt = -1, lensPrim = null;
  nodes.forEach((n, i) => {
    if (n.mesh === undefined || lensPrim) return;
    const prim = json.meshes[n.mesh].primitives.find(p => p.material === lensMaterial);
    if (prim) { scopeAt = i; lensPrim = prim; }
  });
  if (anchorAt < 0 || !lensPrim) return null;
  const anchor = world(scopeAt).invert().multiply(world(anchorAt));
  const positions = readAccessor(json, bin, lensPrim.attributes.POSITION);
  const index = lensPrim.indices !== undefined ? readAccessor(json, bin, lensPrim.indices) : null;
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.length; i += 3) { v.fromArray(positions, i); lo.min(v); hi.max(v); }
  const centre = lo.clone().add(hi).multiplyScalar(0.5);
  const radius = Math.max(hi.x - lo.x, hi.y - lo.y) / 2;
  // The lens's sides: its points on the rim (a fan has one more, the middle).
  let sides = 0;
  for (let i = 0; i < positions.length; i += 3) {
    v.fromArray(positions, i);
    if (Math.hypot(v.x - centre.x, v.y - centre.y) > radius * 0.9) sides++;
  }
  // The housing: the lens's mesh's other primitives, in order (the owner's
  // remodelled eyepiece, 2026-11-16), drawn in place of the rig's own while
  // PiP is on. One for a scope that is its own mesh (the No4's and the K98's
  // `*Scope`); the whole body for a rifle whose scope is modelled into it
  // (the Gewehr 43's `*SniperComplex`, two).
  const housing = json.meshes[nodes[scopeAt].mesh].primitives
    .filter(p => p !== lensPrim && p.attributes?.POSITION !== undefined)
    .map(p => ({
      positions: readAccessor(json, bin, p.attributes.POSITION),
      normals: p.attributes.NORMAL !== undefined ? readAccessor(json, bin, p.attributes.NORMAL) : null,
      uvs: p.attributes.TEXCOORD_0 !== undefined ? readAccessor(json, bin, p.attributes.TEXCOORD_0) : null,
      index: p.indices !== undefined ? readAccessor(json, bin, p.indices) : null,
    }));
  const meshName = json.meshes[nodes[scopeAt].mesh].name ?? '';
  // The named body meshes (`PIP.bodyFor`), each its primitives in order.
  const prims = mesh => mesh.primitives.filter(p => p.attributes?.POSITION !== undefined).map(p => ({
    positions: readAccessor(json, bin, p.attributes.POSITION),
    normals: p.attributes.NORMAL !== undefined ? readAccessor(json, bin, p.attributes.NORMAL) : null,
    uvs: p.attributes.TEXCOORD_0 !== undefined ? readAccessor(json, bin, p.attributes.TEXCOORD_0) : null,
    index: p.indices !== undefined ? readAccessor(json, bin, p.indices) : null,
  }));
  const bodies = {};
  for (const name of bodyNames) {
    const node = nodes.find(n => n.name === name && n.mesh !== undefined);
    if (node) bodies[name] = { meshName: json.meshes[node.mesh].name ?? '', prims: prims(json.meshes[node.mesh]) };
  }
  return { anchor, positions, index, centre, radius, sides, housing, scopeName: nodes[scopeAt].name, meshName, bodies };
}

function loadFor(name) {
  const key = String(name ?? '').toLowerCase();
  const url = PIP.glb[key];
  if (!url) return null;
  let entry = loads.get(key);
  if (!entry) {
    entry = { data: null, failed: false };
    loads.set(key, entry);
    fetch(url).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
      .then(buf => {
        entry.data = parseAdsGlb(buf, PIP.bodyFor[key] ?? []);
        if (!entry.data) { entry.failed = true; console.warn(`[pip-scope] ${url}: no ADS_Anchor or ScopeLens`); }
      })
      .catch(err => { entry.failed = true; console.warn(`[pip-scope] ${url}:`, err); });
  }
  return entry;
}

// --------------------------------------------------------------------------
// The lens: one material for every rig, its uniforms shared.

export const LENS_U = {
  tView: { value: null },
  tRet: { value: null },
  uRetOn: { value: 0 },
  // The reticle sheet's clear window (radius 554.75 of 1820 x 1024 about its
  // middle, optic-overlay.js), as a share of the sheet across and up.
  uRetK: { value: new THREE.Vector2(554.75 / 1820, 554.75 / 1024) },
  uC: { value: new THREE.Vector3() },
  uR: { value: 0.0144 },
  uHole: { value: 0 },
  // The eyepiece's apparent half-angle, as a tangent: the lens's rim seen
  // from the eye at the anchor.
  uTan: { value: Math.tan(20.8 * Math.PI / 180) },
  uMargin: { value: 1.25 },
  // Where the reticle and the eye's shadow sit (lens units, -1..1), each
  // trailing the lens on a spring (`OPTIC`).
  uRetOff: { value: new THREE.Vector2() },
  uShadowOff: { value: new THREE.Vector2() },
  // The old scope's other two layers (scope-feel.js `SCOPE_MOTION`): the
  // tube's own mask (`sniper_wide.png`: its clear window, middle at 889 x
  // 511.5 of 1820 x 1024, radius 554.75) where the lens is plus its spring,
  // and the reticle's blur (lens radii) and the view's softness (0..1).
  tRing: { value: null },
  uRingOn: { value: 0 },
  uRingOff: { value: new THREE.Vector2() },
  uRingC: { value: new THREE.Vector2(889 / 1820, 1 - 511.5 / 1024) },
  uSmear: { value: 0 },
  uViewBlur: { value: 0 },
  // The eye shadow's soft edge (scope-feel.js `SCOPE_FEEL.shadow.feather`).
  uFeather: { value: 0.2 },
  // The share of the glass in sight (`PIP.windowFor`).
  uWin: { value: 1 },
  // ?pipdbg= (bits): 2 no reticle, 4 no tube mask, 8 no eye shadow, 16 no rim, 32 no glass.
  uDbg: { value: Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('pipdbg')) || 0 },
  // The glass's clear circle: the disc's inscribed one (cos of half a side's
  // angle), so a 12-sided disc reads round; past it, black.
  uRimIn: { value: 0.96 },
  // 0 at the hip (no view drawn): plain dark glass.
  uLive: { value: 0 },
  // The glass (`GLASS`): the level's cube, the sun's way and light, the
  // coating's tint and the reflection's strength.
  tEnv: { value: null },
  uEnvOn: { value: 0 },
  uSunW: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Vector3(1, 0.95, 0.85) },
  uCoat: { value: new THREE.Vector3(0.85, 0.8, 1.0) },
  uGlass: { value: 2.4 },
};

/** The lens as glass (the owner, 2026-11-16: "can you make the ScopeLens
 *  material glossy or metallic and use the ingame reflection map that is in
 *  the og files to make reflections? or whatever you think is best to make
 *  the ScopeLens material feel more like optics/glass"). The reflection map
 *  is the level's own cube, the one the engine binds for every `envmap true`
 *  surface (envmap.js; level-sky.js `levelEnvCube`). `coat` is a coated
 *  lens's faint purple-blue; `strength` lifts the reflection past bare
 *  glass's 4-6 % so it reads at the hip. */
export const GLASS = { coat: [0.85, 0.8, 1.0], strength: 2.4 };

/** The optics' feel (the owner, 2026-11-16: "it's important it feels like a
 *  scope, optical, a bit like the old system ... when you shoot, the
 *  projected zoomed in camera is too connected to the sniper motion, it's
 *  optical so it's more flowy"):
 *    - the picture: focused at infinity, so it stays on the aim and the
 *      lens moves over it like a window (sampled by the view's direction,
 *      not from the lens's middle);
 *    - the reticle: in the scope, where the rifle points, a beat late;
 *    - the eye's shadow: the eye and the tube out of line, slower still and
 *      further, and jolted by a shot (scope-feel.js's `shadow` and `kick`). */
export const OPTIC = {
  reticle: { rate: 10, gain: 1, max: 0.6 },
  /** The most the lens's middle is read off the eye's line (lens units). */
  reach: 1.5,
  shadow: { rate: 3.2, gain: 1, max: 0.9 },
  /** The view's softness at its most (lens radii of blur, at the old
   *  scope's full walk). */
  viewBlur: 0.012,
};

const LENS_VERT = `
uniform vec3 uC;
uniform float uR;
varying vec2 vT;
varying vec2 vL;
varying vec3 vPV;
varying vec3 vNx;
varying vec3 vNy;
varying vec3 vNz;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  // The glass's own frame in the view (its face is +Z), for its reflections.
  vPV = mv.xyz;
  vNx = normalize( normalMatrix * vec3( 1.0, 0.0, 0.0 ) );
  vNy = normalize( normalMatrix * vec3( 0.0, 1.0, 0.0 ) );
  vNz = normalize( normalMatrix * vec3( 0.0, 0.0, 1.0 ) );
  // The fragment's direction from the eye, as tangents of the view: the
  // picture follows the aim, not the glass; upright and unmirrored whatever
  // the rig's own axes are (the arms rigs are mirrored).
  vT = mv.xy / max( -mv.z, 1e-4 );
  vL = ( position.xy - uC.xy ) / uR;
  gl_Position = projectionMatrix * mv;
}`;

const LENS_FRAG = `
uniform sampler2D tView;
uniform sampler2D tRet;
uniform sampler2D tRing;
uniform float uRetOn;
uniform float uRingOn;
uniform vec2 uRetK;
uniform vec2 uRingC;
uniform float uHole;
uniform float uTan;
uniform float uMargin;
uniform vec2 uRetOff;
uniform vec2 uShadowOff;
uniform vec2 uRingOff;
uniform float uSmear;
uniform float uViewBlur;
uniform float uFeather;
uniform float uWin;
uniform float uDbg;
uniform float uRimIn;
uniform float uLive;
uniform samplerCube tEnv;
uniform float uEnvOn;
uniform vec3 uSunW;
uniform vec3 uSunCol;
uniform vec3 uCoat;
uniform float uGlass;
varying vec2 vT;
varying vec2 vL;
varying vec3 vPV;
varying vec3 vNx;
varying vec3 vNy;
varying vec3 vNz;
// The glass: the level's cube (the map the engine binds for its own glass,
// envmap.js), reflected in the WORLD's frame: the engine's camera-space
// vector is fixed on a rifle that rides with the camera, so the sky sat on
// the glass like paint (the owner, 2026-11-16: "completely static, even when
// moving around in the level, turning, rotating"). Off a convex outer element
// (the normal bent out from the middle), by Fresnel; a coated lens's tint;
// the sun's glint off it, and a smaller, dimmer one off the concave element
// behind.
vec3 lensN( vec2 l, float bulge ) { return normalize( vNx * ( l.x * bulge ) + vNy * ( l.y * bulge ) + vNz ); }
// The world's sky along a view-space ray, soft by bias (the cube's
// mipmaps): to the world's frame (the transpose of the near pass's view
// rotation; the camera-space vector the engine uses rides with the rifle and
// never moves), the cube as the wet ground reads it (weather.js).
vec3 skyAlong( vec3 r, float bias ) {
  vec3 rw = ( vec4( r, 0.0 ) * viewMatrix ).xyz;
  return uEnvOn > 0.5 ? textureCube( tEnv, vec3( - rw.x, rw.y, - rw.z ), bias ).rgb : vec3( 0.45, 0.5, 0.55 );
}
// Real optics (the owner, 2026-11-16: "too sharp of an image ... showing too
// much of the skybox ... optics surface reflection are a bit more complex and
// abstract"): two surfaces, each a soft, faint picture of only what is bright.
//   - the front element, gently convex: upright, shrunk, ~2 % head-on (a
//     coated lens), rising by Fresnel;
//   - an element inside, concave toward the eye: the same sky turned upside
//     down, smaller, fainter and softer;
//   - the coating's colour drifting with the angle (purple head-on, toward
//     green and amber as it turns away), as a thin film does;
//   - the sun's glint off each, the inner one inverted with it.
vec3 glassReflect( vec2 l, float glints, out float fres ) {
  vec3 v = normalize( vPV );
  vec3 n1 = lensN( l, 0.22 );
  float c = clamp( dot( -v, n1 ), 0.0, 1.0 );
  fres = 0.02 + 0.98 * pow( 1.0 - c, 5.0 );
  vec3 r1 = reflect( v, n1 );
  vec3 r2 = reflect( v, lensN( l, -0.85 ) );
  // Only the bright of the world reads in dark glass.
  vec3 e1 = max( skyAlong( r1, 3.0 ) - 0.12, 0.0 );
  vec3 e2 = max( skyAlong( r2, 5.0 ) - 0.2, 0.0 );
  vec3 film = 0.75 + 0.25 * cos( 6.2832 * ( ( 1.0 - c ) * 1.6 + vec3( 0.0, 0.33, 0.67 ) ) );
  vec3 sunV = normalize( ( viewMatrix * vec4( uSunW, 0.0 ) ).xyz );
  float s1 = max( dot( r1, sunV ), 0.0 );
  float spec = pow( s1, 900.0 ) * 6.0 + pow( s1, 60.0 ) * 0.15;
  float spec2 = pow( max( dot( r2, sunV ), 0.0 ), 1600.0 ) * 1.5;
  vec3 sky = ( e1 * fres + e2 * 0.012 * film.zxy ) * uGlass;
  return ( sky + uSunCol * ( spec + spec2 ) * glints ) * uCoat * film;
}
vec3 view( vec2 d ) { return texture2D( tView, clamp( d / uMargin * 0.5 + 0.5, 0.0, 1.0 ) ).rgb; }
vec4 ret( vec2 rd ) { return texture2D( tRet, vec2( 0.5 + rd.x * uRetK.x, 0.5 + rd.y * uRetK.y ) ); }
void main() {
  // The glass's own dark rim, round however many sides the disc has.
  float rim = smoothstep( uRimIn, uRimIn - 0.08, length( vL ) );
  float fres;
  vec3 refl = glassReflect( vL, 1.0 - uLive, fres );
  if ( uLive < 0.5 ) {
    // At the hip: the dark tube behind the glass, its reflections over it.
    vec3 inside = mix( vec3( 0.012, 0.010, 0.012 ), vec3( 0.03, 0.026, 0.03 ), 1.0 - length( vL ) );
    gl_FragColor = vec4( ( inside * ( 1.0 - fres ) + refl ) * rim, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  vec2 d = vT / uTan;
  // The view, soft while he walks and through a fast turn.
  vec3 col = view( d );
  if ( uViewBlur > 1e-4 ) {
    float b = uViewBlur;
    col = ( col * 2.0 + view( d + vec2( b, 0.0 ) ) + view( d - vec2( b, 0.0 ) )
          + view( d + vec2( 0.0, b ) ) + view( d - vec2( 0.0, b ) ) ) / 6.0;
  }
  // The reticle where the rifle points, a beat late, out of focus as the
  // view moves (the old layer's smear).
  if ( uRetOn > 0.5 && mod( floor( uDbg / 2.0 ), 2.0 ) < 0.5 ) {
    vec2 rd = d - uRetOff;
    vec4 r = ret( rd );
    if ( uSmear > 1e-4 ) {
      float s = uSmear;
      vec4 acc = r * 2.0;
      acc += ret( rd + vec2( s, 0.0 ) ) + ret( rd - vec2( s, 0.0 ) );
      acc += ret( rd + vec2( 0.0, s ) ) + ret( rd - vec2( 0.0, s ) );
      acc += ret( rd + vec2( s, s ) * 0.707 ) + ret( rd - vec2( s, s ) * 0.707 );
      acc += ret( rd + vec2( s, -s ) * 0.707 ) + ret( rd - vec2( s, -s ) * 0.707 );
      r = acc / 10.0;
    }
    col = mix( col, r.rgb, r.a );
  }
  // The tube's own mask: its worn window over the glass, a little behind.
  if ( uRingOn > 0.5 && mod( floor( uDbg / 4.0 ), 2.0 ) < 0.5 ) {
    vec2 q = ( d - uRingOff ) / uWin;
    vec2 ruv = uRingC + vec2( q.x * 554.75 / 1820.0, q.y * 554.75 / 1024.0 );
    vec4 m = texture2D( tRing, ruv );
    // The sheet's window (radius 554.75) is taller than the sheet (1024):
    // past its top and bottom the texture repeats its edge row, a clear strip
    // with black beside it, which drew flat cuts and steps across the glass
    // once a small eyepiece pulled the mask in (uWin). Off the sheet: clear
    // inside the window, the tube's black outside it, where the sheet's own
    // worn edge is (1.0 to 1.05 radii, measured off it; the eye shadow is
    // already closing from 1.04).
    // Toward the sheet's edges it hands over to a plain round window, so no
    // seam shows where the sheet's own worn edge meets the plain one.
    float sheetEdge = max( abs( ruv.x - 0.5 ), abs( ruv.y - 0.5 ) ) * 2.0;
    vec4 plain = vec4( 0.0, 0.0, 0.0, smoothstep( 1.02, 1.08, length( q ) ) );
    m = mix( m, plain, smoothstep( 0.8, 0.97, sheetEdge ) );
    col = mix( col, m.rgb, m.a );
  }
  // The eye's shadow: a black field with a soft round hole (the old layer's
  // gradient), its middle swimming on the eye and the tube parting; far
  // enough off, it covers the whole view. Shut until the eye is near.
  float hole = max( uHole, 1e-3 );
  float inner = hole * ( 1.0 - uFeather );
  float sd = length( d - uShadowOff ) / uWin;
  float shade = sd < inner ? 0.0 : sd < hole
    ? mix( 0.0, 1.0, smoothstep( inner, hole, sd ) ) : 1.0;
  if ( mod( floor( uDbg / 8.0 ), 2.0 ) < 0.5 ) col *= 1.0 - shade;
  // Scoped: only a faint sky toward the rim (the eye is close, and dark);
  // no sun glints, which read as blots over the view.
  float edge = smoothstep( 0.55, 1.0, length( vL ) );
  if ( mod( floor( uDbg / 32.0 ), 2.0 ) < 0.5 ) col = col * ( 1.0 - fres * 0.3 * edge ) + refl * 0.25 * edge;
  if ( mod( floor( uDbg / 16.0 ), 2.0 ) < 0.5 ) col *= rim;
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

let lensMaterial = null;
function lensMat() {
  if (GPU) return (lensMaterial ??= createLensNode(LENS_U));
  lensMaterial ??= new THREE.ShaderMaterial({
    name: 'pip scope lens', uniforms: LENS_U, vertexShader: LENS_VERT, fragmentShader: LENS_FRAG,
    depthTest: true, depthWrite: true, fog: false, toneMapped: true,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  return lensMaterial;
}

const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();

/** A geometry from one of the ADS file's primitives. */
function primGeometry(h) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(h.positions.slice(), 3));
  if (h.normals) g.setAttribute('normal', new THREE.BufferAttribute(h.normals.slice(), 3));
  else g.computeVertexNormals();
  if (h.uvs) g.setAttribute('uv', new THREE.BufferAttribute(h.uvs.slice(), 2));
  if (h.index) g.setIndex(new THREE.BufferAttribute(h.index.slice(), 1));
  g.computeBoundingSphere();
  return g;
}

/** The rig's meshes for a node: the node itself, or (a node of several
 *  primitives, three.js's group) its primitives' meshes in order, named for
 *  the mesh (`gewehr43_main_m1`, `gewehr43_main_m1_1`), not the child nodes
 *  beside them (the trigger, the bolt, the clip). */
function primMeshes(node, meshName) {
  if (!node) return [];
  if (node.isMesh) return [node];
  const prim = new RegExp(`^${(meshName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(_\\d+)?$`, 'i');
  return node.children.filter(o => o.isMesh && !o.isSkinnedMesh && (!meshName || prim.test(o.name || '')));
}

/** Hang the lens and the anchor on this rig's scope, once; the sights (the
 *  anchor as the eye, ads.js `applyAds`) in the grip's frame. */
function attach(hw, data) {
  const ud = hw.rig.userData;
  if (ud.pip !== undefined) return ud.pip;
  ud.pip = null;
  let scope = hw.rig.getObjectByName(data.scopeName);
  if (!scope) hw.rig.traverse(o => { if (!scope && o.isMesh && !o.isSkinnedMesh && /scope/i.test(o.name || '')) scope = o; });
  if (!scope || !hw.weaponNode) return null;
  const geo = new THREE.BufferGeometry();
  const pos = data.positions.slice();
  for (let i = 2; i < pos.length; i += 3) pos[i] += PIP.lift;
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (data.index) geo.setIndex(new THREE.BufferAttribute(data.index, 1));
  const lens = new THREE.Mesh(geo, lensMat());
  lens.name = 'pip scope lens';
  lens.frustumCulled = false;
  lens.renderOrder = 10;
  // The rig's own meshes under the node.
  const parts = primMeshes(scope, data.meshName);
  lens.layers.mask = (parts[0] ?? scope).layers.mask;
  lens.visible = false;
  scope.add(lens);
  // The GLB's housing in place of the rig's own scope (same frame, same
  // texture; the rig's material kept). The shipped scope drew its glass with
  // the scope's texture; this one has none, the lens stands in for it.
  // Swapped only when the GLB has a primitive for each of the rig's meshes
  // there, so a mismatch keeps the shipped one whole.
  let houseWas = null;
  if (data.housing.length && data.housing.length === parts.length) {
    houseWas = parts.map((part, i) => {
      const was = part.geometry;
      part.geometry = primGeometry(data.housing[i]);
      return was;
    });
  } else if (!data.housing.length && scope.isMesh) {
    // The lens is a mesh of its own, all glass (the M91's `W_M91_lens_m1`,
    // on the rifle's lens bone): the rig's copy of it goes, the PiP lens
    // (its child, so it rides the bone) stands in for it.
    houseWas = [scope.geometry];
    // Keep the transform for the child lens. An empty mesh still reaches
    // WebGPU's draw code, where a missing position attribute throws.
    scope.layers.disableAll();
  } else if (data.housing.length) {
    console.warn(`[pip-scope] ${hw.name}: ${data.housing.length} housing primitives for ${parts.length} rig meshes; the rig's own kept`);
  }
  // The rifle's other remodelled meshes (`PIP.bodyFor`): the M91's body,
  // which holds its eyepiece. Same rule: one primitive for each rig mesh.
  for (const [name, body] of Object.entries(data.bodies ?? {})) {
    const meshes = primMeshes(hw.rig.getObjectByName(name), body.meshName);
    if (meshes.length && meshes.length === body.prims.length) {
      meshes.forEach((m, i) => { (houseWas ??= []).push(m.geometry); m.geometry = primGeometry(body.prims[i]); });
    } else {
      console.warn(`[pip-scope] ${hw.name}: ${name} has ${body.prims.length} primitives for ${meshes.length} rig meshes; the rig's own kept`);
    }
  }
  const anchor = new THREE.Object3D();
  anchor.name = 'ADS_Anchor';
  data.anchor.decompose(anchor.position, anchor.quaternion, anchor.scale);
  scope.add(anchor);
  // In the grip's frame: the eye at the anchor, the line along its facing.
  hw.weaponNode.updateMatrixWorld(true);
  anchor.updateMatrixWorld(true);
  _inv.copy(hw.weaponNode.matrixWorld).invert();
  _m.copy(_inv).multiply(anchor.matrixWorld);
  const rear = new THREE.Vector3().setFromMatrixPosition(_m);
  const fwd = new THREE.Vector3(0, 0, -1).transformDirection(_m);
  const front = rear.clone().addScaledVector(fwd, 0.2);
  const eyeBack = PIP.eyeBack + (PIP.eyeFor[String(hw.name ?? '').toLowerCase()] ?? 0);
  ud.pip = {
    lens, anchor, scope, houseWas, housing: !!houseWas,
    sights: { front, rear, rearMiddle: rear.x, eyeAnchor: true, eyeBack },
    window: PIP.windowFor[String(hw.name ?? '').toLowerCase()] ?? 1,
    // The eyepiece's apparent half-angle from the eye, for the scope's view.
    halfAngle: Math.atan2(data.radius, Math.max(0.005, data.anchor.elements[14] + eyeBack - data.centre.z)),
  };
  LENS_U.uC.value.copy(data.centre).setZ(data.centre.z + PIP.lift);
  LENS_U.uR.value = data.radius;
  LENS_U.uTan.value = Math.tan(ud.pip.halfAngle);
  LENS_U.uRimIn.value = data.sides >= 3 ? Math.cos(Math.PI / data.sides) : 0.97;
  return ud.pip;
}

/**
 * `hand-fire.js`, once a frame for a sniper's scope: whether this weapon
 * takes the PiP scope now (its GLB read and its rig fitted). Sets
 * `hw.pipActive` for the rest of the page (scope-feel.js, local-look.js,
 * hand-weapon.js, ads.js).
 */
export function pipReady(hw) {
  hw.pipActive = false;
  if (!PIP.on || !hw?.rig || !PIP.weapons.test(hw.name ?? '')) return false;
  const entry = loadFor(hw.name);
  if (!entry?.data) return false;
  const pip = attach(hw, entry.data);
  hw.pipActive = !!pip;
  return hw.pipActive;
}

/** The sights `applyAds` lays along the view while PiP is up. */
export function pipSights(hw) {
  return hw?.pipActive ? hw.rig?.userData?.pip?.sights ?? null : null;
}

/** The look's factor while scoped (local-look.js): `PIP.look`. */
export function pipLookFactor() { return PIP.look; }

// --------------------------------------------------------------------------
// The scope's view, a frame.

/**
 * `page`: `renderer`, `scene`, `camera`, `handWeapon()`, `firstPerson()`,
 * `dead()`, `postFx()`, `vmCamera()` (the near pass's), and `hideLate()` /
 * `drawLate(late, camera)` (map.html's late effects: taken out of the scene,
 * drawn on their own). `render()` once a frame, after the camera is final and
 * before the world is drawn (map.html).
 */
export function createPipScope(page) {
  let target = null, fogged = null;
  // Local mod: the fogged view copied back over the world's own depth, so
  // the late effects can be drawn on it against that depth.
  const copyScene = new THREE.Scene();
  const copyCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const copyMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: 'uniform sampler2D tSrc; varying vec2 vUv; void main() { gl_FragColor = texture2D( tSrc, vUv ); }',
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  copyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copyMat));
  const cam = new THREE.PerspectiveCamera(10, 1, 0.2, 8000);
  cam.name = 'pip scope camera';
  // Under two pixels of the lens's picture is not drawn into it (three.webgpu.js patch #29).
  cam.bfMinSize = 0.002;
  const reticles = new Map();
  // Decoded off the main thread and sent as they arrive: as image elements the two (3640 x 2048) were decoded by the frame
  // that first raised the scope, 60 ms (2026-12-22).
  const loader = new THREE.ImageBitmapLoader();
  loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const picture = file => {
    const t = new THREE.Texture();
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    loader.load(`maps/_shared/hud/optics/${file}.png`, bitmap => { t.image = bitmap; t.needsUpdate = true; page.renderer.initTexture(t); });
    return t;
  };
  const stats = { frames: 0, ms: 0, last: 0, fov: 0 };
  const optic = { rx: 0, ry: 0, sx: 0, sy: 0, lx: 0, ly: 0, at: 0 };
  let ringTex = null;
  const ring = () => {
    return ringTex ??= picture(OPTICS.sniper.file);
  };
  const _c = new THREE.Vector3();
  const _t = new THREE.Vector3();
  // For the name tags (`projectTag`): whether the scope's view was drawn this
  // frame, and the lens's disc as the near pass sees it, in view tangents.
  let live = false;
  const lensDisc = { x: 0, y: 0, r: 0 };
  function ensureTarget() {
    if (target) return;
    const side = PIP.size;
    target = new THREE.WebGLRenderTarget(side, side, {
      type: THREE.HalfFloatType, samples: PIP.samples, colorSpace: THREE.NoColorSpace,
    });
    target.texture.name = 'pip scope view';
    // Its depth, for the ground fog laid over it (post-fx.js `fogInto`).
    target.depthTexture = new THREE.DepthTexture(side, side, THREE.UnsignedIntType);
    fogged = new THREE.WebGLRenderTarget(side, side, {
      type: THREE.HalfFloatType, depthBuffer: false, colorSpace: THREE.NoColorSpace,
    });
    fogged.texture.name = 'pip scope view, fogged';
  }
  /** The world, its fog and the late effects from `cam` into `target`. True when the fogged copy is the one to show. */
  function drawView() {
    const renderer = page.renderer;
    const was = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    const autoReset = renderer.info.autoReset;
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    // Local mod: the smoke and the effects after the fog, as the main view
    // draws them (map.html `drawLateFx`). Drawn with the world and fogged
    // with it, a cloud took the fog of the wall behind it, which its pixels
    // read (it writes no depth), and on a foggy level it faded away while
    // the men in front of that wall stayed sharp: the scope saw through
    // smoke (the owner, 2026-11-22: "the smoke from bombs and whatnot
    // isn't visible, so you can use the scope to see through smoke").
    const late = PIP.lateAfterFog ? page.hideLate?.() ?? null : null;
    const post = PIP.fog ? page.postFx?.() : null;
    const held = post?.holdWorldFog?.(true);
    try {
      renderer.setRenderTarget(target);
      renderer.render(page.scene, cam);
    } finally {
      if (held) post.holdWorldFog(false);
      if (late) for (const root of late) root.visible = true;
      renderer.setRenderTarget(was);
      renderer.shadowMap.autoUpdate = shadows;
      renderer.info.autoReset = autoReset;
    }
    // The ground fog and the light shafts, as the main view has them (a
    // post pass there, so not in the world's own draw).
    // WebGPU's (gpu-post.js) fogs the target itself ('inPlace'): nothing to copy back, the view is the target.
    const fogged_ = PIP.fog && page.postFx?.()?.fogInto?.(cam, target, fogged);
    let fog = !!fogged_ && fogged_ !== 'inPlace';
    stats.fog = !!fogged_;
    stats.lateAfterFog = !!late;
    if (late) {
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.info.autoReset = false;
      try {
        renderer.setRenderTarget(target);
        if (fog) {
          copyMat.uniforms.tSrc.value = fogged.texture;
          renderer.render(copyScene, copyCam);
        }
        page.drawLate?.(late, cam);
      } finally {
        renderer.setRenderTarget(was);
        renderer.autoClear = autoClear;
        renderer.info.autoReset = autoReset;
      }
      fog = false;
    }
    return fog;
  }
  // The first raise made the renderer's records of everything the view held, a 100 ms frame. Made instead while the rifle
  // is only carried: a turn round the eye, a slice a frame, after each new rifle in the hands (2026-12-22).
  const SWEEP = 24;
  let sweepRig = null, sweepLeft = 0;
  function sweep() {
    const camera = page.camera;
    ensureTarget();
    camera.updateMatrixWorld();
    cam.position.setFromMatrixPosition(camera.matrixWorld);
    cam.scale.set(1, 1, 1);
    cam.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, --sweepLeft / SWEEP * Math.PI * 2);
    cam.fov = 360 / SWEEP;
    cam.near = camera.near; cam.far = camera.far;
    cam.layers.mask = camera.layers.mask;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    drawView();
    return true;
  }
  /** The target's side the lens on the screen asks for (`PIP.autoSize`). */
  let wantSize = 0;
  const inLens = (tx, ty) => lensDisc.r > 0 && Math.hypot(tx - lensDisc.x, ty - lensDisc.y) < lensDisc.r;
  // Whether the lens shows the scope's view at `d` (lens units; the
  // fragment shader's `d`): inside the eye's shadow's hole and the tube's
  // window.
  const seen = (dx, dy) => {
    const w = LENS_U.uWin.value || 1;
    const so = LENS_U.uShadowOff.value, ro = LENS_U.uRingOff.value;
    return Math.hypot(dx - so.x, dy - so.y) / w < LENS_U.uHole.value
      && Math.hypot(dx - ro.x, dy - ro.y) / w < 1;
  };

  function reticle(key) {
    let t = reticles.get(key);
    if (!t) {
      t = picture(RETICLES[key]);
      reticles.set(key, t);
    }
    return t;
  }

  return {
    stats,
    /** Local mod (2026-11-20): fetch ahead what a scoped rifle among `names`
     *  (the side's kits, hand-weapon.js `preloadKitWeapons`) draws through:
     *  its ADS model, the eye's ring and the reticles. Asked for on the first
     *  look down the scope they arrived seconds late online (the owner on
     *  Gazala: "the vignetting took some time to load"). */
    prime(names = []) {
      const scoped = names.filter(n => PIP.weapons.test(String(n ?? '')));
      if (!scoped.length) return;
      for (const n of scoped) loadFor(n);
      ring();
      for (const key of Object.keys(RETICLES)) reticle(key);
    },
    /** For the test hook (map.html `?shots`): the weapon in hand. */
    get handWeapon() { return page.handWeapon(); },
    get target() { return target; },
    get optic() { return { ...optic, motion: JSON.parse(JSON.stringify(SCOPE_MOTION)) }; },
    /**
     * Where a name tag at `world` goes while the scope's view is up (the
     * owner, 2026-11-17: the tags took the main camera's place, not the
     * zoomed view's). Call after `render()` this frame (map.html draws the
     * tags right after the world). Returns the screen's NDC `{ x, y }` where
     * the lens shows that point; `false` when the lens covers the main
     * view's place for it but does not show it (the tube, the eye's shadow,
     * out of the scope's field): no tag; `null` when the scope is not up or
     * the point is outside the lens: the main camera's place, as before.
     */
    projectTag(world) {
      if (!live || !(lensDisc.r > 0)) return null;
      const vm = page.vmCamera?.();
      if (!vm) return null;
      // The scope's camera -> its view's texture -> the lens: the shader's
      // `d = vT / uTan` and `uv = d / uMargin * 0.5 + 0.5`, run backward.
      _t.copy(world).project(cam);
      if (_t.z > -1 && _t.z < 1) {
        const dx = _t.x * LENS_U.uMargin.value, dy = _t.y * LENS_U.uMargin.value;
        const tx = dx * LENS_U.uTan.value, ty = dy * LENS_U.uTan.value;
        if (seen(dx, dy) && inLens(tx, ty)) {
          _t.set(tx, ty, -1).applyMatrix4(vm.projectionMatrix);
          return { x: _t.x, y: _t.y };
        }
      }
      // Not in the scope's view: hidden where the lens covers its main place.
      _t.copy(world).project(page.camera);
      if (_t.z > 1 || _t.z < -1) return null;
      _t.set(_t.x, _t.y, 0.5).applyMatrix4(vm.projectionMatrixInverse);
      const z = -_t.z;
      return z > 1e-6 && inLens(_t.x / z, _t.y / z) ? false : null;
    },
    render() {
      const hw = page.handWeapon();
      const pip = hw?.pipActive ? hw.rig?.userData?.pip : null;
      const raw = hw?.scopeIn ?? 0;
      const want = !!pip && raw > PIP.drawFrom && hw.rig.visible && page.firstPerson() && !page.dead();
      if (pip) {
        const env = page.envCube?.() ?? null;
        const ok = !!env && env.image?.length === 6;
        LENS_U.tEnv.value = ok ? env : null;
        LENS_U.uEnvOn.value = ok ? 1 : 0;
        const sd = page.sunDir?.();
        if (sd) LENS_U.uSunW.value.copy(sd).normalize();
        const sc = page.sunColor?.();
        if (sc) LENS_U.uSunCol.value.copy(sc);
        LENS_U.uCoat.value.set(...GLASS.coat);
        LENS_U.uGlass.value = GLASS.strength;
      }
      // The lens is the eyepiece's glass now (the GLB's housing has none):
      // drawn always, the scope's view only while it is up.
      if (pip) pip.lens.visible = true;
      LENS_U.uLive.value = want ? 1 : 0;
      live = want;
      lensDisc.r = 0;
      if (!want) { optic.rx = optic.ry = optic.sx = optic.sy = optic.lx = optic.ly = 0; optic.at = 0;
        if (pip && sweepRig !== hw.rig) { sweepRig = hw.rig; sweepLeft = SWEEP; ring(); reticle(reticleFor(hw.soldier)); }
        return pip && sweepLeft > 0 && page.firstPerson() && !page.dead() ? sweep() : false;
      }
      const renderer = page.renderer;
      // Local mod: bigger once the lens stands a fifth larger than its picture. Never smaller again, and the target kept:
      // the lens is small on its way up and down, and a new target at each of those sizes built the fog's shaders
      // again, a 45 ms frame as the scope came up and another as it went down (2026-12-22).
      if (target && PIP.autoSize && wantSize > target.width * 1.2) { target.setSize(wantSize, wantSize); fogged.setSize(wantSize, wantSize); }
      ensureTarget();
      // From the eye, along the aim (the shot's own line: the reticle's
      // middle is where the round goes); the eyepiece's field over the
      // magnification.
      const camera = page.camera;
      camera.updateMatrixWorld();
      camera.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale);
      cam.scale.set(1, 1, 1);
      cam.fov = 2 * Math.atan(Math.tan(pip.halfAngle) * PIP.margin / PIP.mag) * 180 / Math.PI;
      LENS_U.uMargin.value = PIP.margin;
      cam.near = camera.near;
      cam.far = camera.far;
      cam.layers.mask = camera.layers.mask;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      stats.fov = cam.fov;
      const t0 = performance.now();
      const fog = drawView();
      stats.ms = performance.now() - t0;
      stats.frames++;
      LENS_U.tView.value = fog ? fogged.texture : target.texture;
      const key = reticleFor(hw.soldier);
      LENS_U.tRet.value = reticle(key);
      LENS_U.uRetOn.value = LENS_U.tRet.value?.image ? 1 : 0;
      // The optics' lag (`OPTIC`): where the lens's middle is from the eye
      // (last frame's near-pass camera; lens units), the reticle and the
      // shadow eased toward it, a shot jolting them.
      const vm = page.vmCamera?.();
      const dtS = Math.min(0.1, Math.max(1e-4, (t0 - (optic.at || t0)) / 1000));
      optic.at = t0;
      if (vm) {
        _c.copy(LENS_U.uC.value).applyMatrix4(pip.lens.matrixWorld).applyMatrix4(vm.matrixWorldInverse);
        // A kick can carry the glass back to the eye: no reading there, and
        // never more than a lens and a half off.
        const k = 1 / (Math.max(1e-4, -_c.z) * LENS_U.uTan.value);
        const clampL = v => Math.max(-OPTIC.reach, Math.min(OPTIC.reach, v));
        const lx = clampL(_c.x * k), ly = clampL(_c.y * k);
        if (-_c.z > 0.015 && Number.isFinite(lx) && Number.isFinite(ly)) {
          optic.lx = lx; optic.ly = ly;
          const ease = rate => 1 - Math.exp(-rate * dtS);
          const r = OPTIC.reticle, sh = OPTIC.shadow;
          optic.rx += (lx * r.gain - optic.rx) * ease(r.rate);
          optic.ry += (ly * r.gain - optic.ry) * ease(r.rate);
          optic.sx += (lx * sh.gain - optic.sx) * ease(sh.rate);
          optic.sy += (ly * sh.gain - optic.sy) * ease(sh.rate);
        }
      }
      // The lens's disc on the near pass's view, for the name tags.
      if (vm) {
        const geo = pip.lens.geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const bs = geo.boundingSphere;
        _t.copy(bs.center).applyMatrix4(pip.lens.matrixWorld).applyMatrix4(vm.matrixWorldInverse);
        const z = -_t.z;
        if (z > 1e-3) {
          lensDisc.x = _t.x / z;
          lensDisc.y = _t.y / z;
          lensDisc.r = bs.radius * pip.lens.matrixWorld.getMaxScaleOnAxis() / z;
          // The lens's radius in the frame's pixels, and the side that puts a
          // texel on each across it and its margin.
          const h = page.renderer.domElement?.height || 0;
          // The near pass's projection as drawn (its `fov` is not kept up).
          const px = lensDisc.r * (vm.projectionMatrix?.elements?.[5] ?? 1) * h / 2;
          stats.lensPx = Math.round(px);
          if (px > 0) {
            wantSize = Math.max(PIP.sizeMin, Math.min(PIP.sizeMax, Math.ceil(2 * px * PIP.margin / 128) * 128));
          }
          stats.size = target?.width ?? 0;
        }
      }
      const m = OPTIC.shadow.max, mr = OPTIC.reticle.max;
      optic.sx = Math.max(-m, Math.min(m, optic.sx)); optic.sy = Math.max(-m, Math.min(m, optic.sy));
      optic.rx = Math.max(-mr, Math.min(mr, optic.rx)); optic.ry = Math.max(-mr, Math.min(mr, optic.ry));
      // On top: the old scope's three layers, their springs as they were
      // (scope-feel.js `SCOPE_MOTION`: the turn, the walk, a shot's jolt).
      const mo = SCOPE_MOTION.on ? SCOPE_MOTION : null;
      LENS_U.uRetOff.value.set(optic.rx + (mo?.reticle.x ?? 0), optic.ry + (mo?.reticle.y ?? 0));
      LENS_U.uShadowOff.value.set(optic.sx + (mo?.shadow.x ?? 0), optic.sy + (mo?.shadow.y ?? 0));
      LENS_U.uRingOff.value.set(optic.lx + (mo?.ring.x ?? 0), optic.ly + (mo?.ring.y ?? 0));
      LENS_U.uSmear.value = mo?.smear ?? 0;
      LENS_U.uViewBlur.value = (mo?.blur ?? 0) * OPTIC.viewBlur;
      LENS_U.uFeather.value = SCOPE_FEEL.shadow.feather;
      LENS_U.uWin.value = pip.window ?? 1;
      LENS_U.tRing.value = ring();
      LENS_U.uRingOn.value = LENS_U.tRing.value?.image ? 1 : 0;
      // The exit pupil: shut at the start of the scope-in, all open at the
      // end (past the rim, so the rim's own edge is what shows).
      const s = Math.max(0, Math.min(1, (raw - 0.35) / 0.6));
      LENS_U.uHole.value = 0.05 + (SCOPE_FEEL.shadow.hole - 0.05) * s * s * (3 - 2 * s);
      return true;
    },
    /** The fog's shaders for this view, built with the level: at the first raise they were a 60 ms frame. */
    prewarm() {
      if (!PIP.fog) return;
      ensureTarget();
      cam.updateMatrixWorld(true);
      page.postFx?.()?.fogInto?.(cam, target, fogged);
    },
    dispose() { target?.dispose(); fogged?.dispose(); for (const t of reticles.values()) t.dispose(); },
  };
}
