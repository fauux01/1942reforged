// Local mod (features/blast-effects): the blasts' own shaders in the game's fog.
//
// The owner, 2026-12-04: "the explosion/smoke should blend into the scene
// too ... if it's far away it gotta be affected by both ground fog and
// distance fog". The fog every other material takes is three's fog chunk as
// post-fx.js `installHeightFog` rebuilt it: distance fog, height fog, and,
// for the late effects, the ground fog between the eye and the point
// (`GROUND_FOG_FX`). blast-fx.js, blast-volume.js and blast-flame.js write
// premultiplied colour (fire as light plus what its soot covers), which the
// chunk takes as such under two defines: `GF_PREMULT` (the ground fog's
// light weighted by the cover; map.html `tagLateFog` would add the same) and
// `BF_FOG_ONE` 2 (combat-light.js: the distance fog's colour weighted by
// the cover; gfx-lab.js: no sun shadow, this is light, not a lit surface).
// So (colour, cover) comes out as colour x what the fog lets through + the
// fog's light x cover. combat-light.js's flash term reads uniforms these
// materials do not carry, so it counts no flashes.

import * as THREE from './vendor/three.module.js';
import { HEIGHT_FOG, GROUND_FOG_FX } from './post-fx.js';

let shared = null;

/** The fog uniforms, one set for every blast material: three writes the
 *  scene's fog into them (`fog: true`); the height and ground fog are
 *  post-fx.js's own objects, by reference. */
export function blastFogUniforms() {
  shared ??= {
    fogDensity: { value: 0.00025 }, fogNear: { value: 1 }, fogFar: { value: 2000 },
    fogColor: { value: new THREE.Color(0xffffff) },
    heightFogA: { value: HEIGHT_FOG.a }, heightFogB: { value: HEIGHT_FOG.b }, heightFogC: { value: HEIGHT_FOG.c },
    groundFogA: { value: GROUND_FOG_FX.a }, groundFogB: { value: GROUND_FOG_FX.b }, groundFogL: { value: GROUND_FOG_FX.light },
  };
  return shared;
}

/** Fragment: the world's depth at this pixel as a distance along the ray
 *  `rd` from the eye (1e9 where there is none: the sky, or no depth this
 *  pass). blast-fx.js `setDepth` fills the uniforms from post-fx.js
 *  `lateDepth`. A ray stopped there is hidden by what hides it: a wreck's
 *  hull in front of its flames, a wall a fireball has rolled into. */
export const BLAST_DEPTH_FRAGMENT = /* glsl */`
uniform sampler2D uDepth;
uniform float uDepthOn;
uniform vec2 uDepthTexel;
uniform vec2 uCamNF;
float sceneRayLimit( vec3 rd ) {
  if ( uDepthOn < 0.5 ) return 1e9;
  float z = texture( uDepth, gl_FragCoord.xy * uDepthTexel ).r;
  if ( z >= 1.0 ) return 1e9;
  float cn = uCamNF.x, cf = uCamNF.y;
  float viewZ = ( cn * cf ) / ( ( cf - cn ) * z - cf );
  vec3 fw = - vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] );
  return - viewZ / max( dot( rd, fw ), 1e-3 );
}`;

/** The depth uniforms, shared by reference like the fog's. */
export function blastDepthUniforms() {
  depthShared ??= {
    uDepth: { value: null }, uDepthOn: { value: 0 },
    uDepthTexel: { value: new THREE.Vector2(1, 1) }, uCamNF: { value: new THREE.Vector2(0.1, 1000) },
  };
  return depthShared;
}
let depthShared = null;

export const BLAST_FOG_DEFINES = { BF_FOG_ONE: 2, GF_PREMULT: '' };

/** Vertex: after `#include <fog_pars_vertex>`, with `mvPosition` the view
 *  position the fog is reckoned at. */
export const BLAST_FOG_VERTEX = /* glsl */`
#include <fog_vertex>`;

/** Fragment: the helper, after the uniforms. `blastFog(vec4(rgb, cover))`
 *  for premultiplied colour. */
export const BLAST_FOG_FRAGMENT = /* glsl */`
#include <fog_pars_fragment>
vec4 blastFog( vec4 c ) {
  gl_FragColor = c;
  #include <fog_fragment>
  return gl_FragColor;
}`;
