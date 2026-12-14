// combat-light.js's flashes on WebGPU (features/webgpu-renderer): the light the
// GLSL fog chunk adds, as the factor fog-tsl.js multiplies every fogged
// material's colour by before its fog. Same slots, same falloff, same
// half-wrapped normal built from the fragment's own position derivatives.
//
// A loop bound read from a uniform hung the GPU once (README, "ADS blur and
// the GPU hang"): the slots' loop below runs to a constant.
import * as THREE from './vendor/three.module.js';
import { FLASH, flashSlots } from './combat-light.js';

// One WGSL function, so a frame with no flash costs one uniform branch per fragment: as a TSL graph the eight slots ran
// in every fogged fragment, lit or not, and doubled El Alamein's GPU time (grass cards overdraw a lot). The loop's bound
// is the constant 8, left early at `count` (a float).
let flashFn = null;
const flashWgsl = () => flashFn ??= THREE.wgslFn(`
fn bfFlash( fp: vec3f, n: vec3f, count: f32, p0: vec4f, p1: vec4f, p2: vec4f, p3: vec4f, p4: vec4f, p5: vec4f, p6: vec4f,
    p7: vec4f, c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f, c4: vec4f, c5: vec4f, c6: vec4f, c7: vec4f ) -> vec3f {
  if ( count < 0.5 ) { return vec3f( 1.0 ); }
  var P = array<vec4f, ${FLASH.slots}>( p0, p1, p2, p3, p4, p5, p6, p7 );
  var C = array<vec4f, ${FLASH.slots}>( c0, c1, c2, c3, c4, c5, c6, c7 );
  var flash = vec3f( 0.0 );
  for ( var i = 0; i < ${FLASH.slots}; i++ ) {
    if ( f32( i ) >= count ) { break; }
    let d = P[ i ].xyz - fp;
    let dist = length( d );
    let r = max( P[ i ].w, 1e-3 );
    if ( dist >= r ) { continue; }
    var fall = 1.0 - dist / r;
    fall = fall * fall;
    // Half wrapped: a face turned a little away still catches some.
    let ndl = clamp( dot( n, d / max( dist, 1e-3 ) ) * 0.7 + 0.3, 0.0, 1.0 );
    flash += C[ i ].rgb * ( C[ i ].w * fall * ndl );
  }
  return vec3f( 1.0 ) + flash;
}`);

/** vec3: 1 plus the flashes' light at this fragment. */
export function flashLightNode() {
  const { uniform, positionWorld, cameraPosition, cross, normalize, length, dot, max, select, renderGroup } = THREE;
  const { pos, col, info } = flashSlots();
  // Once per render for every draw in it (render group).
  const slot = read => uniform(new THREE.Vector4()).setGroup(renderGroup).onRenderUpdate((_, s) => { read(s.value); });
  const args = {};
  for (let i = 0; i < FLASH.slots; i++) {
    args['p' + i] = slot(v => v.fromArray(pos, i * 4));
    args['c' + i] = slot(v => v.fromArray(col, i * 4));
  }
  args.count = uniform(0).setGroup(renderGroup).onRenderUpdate(() => info.x);
  const fp = positionWorld;
  const toEye = cameraPosition.sub(fp);
  // The face's normal from the position's derivatives (outside the function: derivatives want uniform control flow);
  // with no face (a point) it turns to the eye.
  const fc = cross(fp.dFdx(), fp.dFdy());
  const fl = length(fc);
  const n0 = select(fl.greaterThan(1e-10), fc.div(max(fl, 1e-10)), normalize(toEye));
  args.fp = fp;
  args.n = select(dot(n0, toEye).lessThan(0), n0.negate(), n0);
  // shortcut: WebGL divides the flash by gfx-lab's dimming of the pixel (`gfxLightNow`), so a shadowed or moonlit wall
  // still lights up; here it adds as in full daylight. Upgrade when the sun-shadow shade is exposed per fragment.
  return flashWgsl()(args);
}
