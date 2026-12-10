// Local mod (the owner, 2026-11-23; features/gfx-lab "Sky fade"): the sky
// fades into the level's fog colour toward the horizon, so the far edge of the
// map, which the distance fog turns to that colour, meets a sky of the same
// colour and the line where the world ends and the sky box begins goes. The
// owner did it by hand for El Alamein as a gradient map in Photoshop: solid fog
// colour below, the photo above, a gradient between. Here it is the sky's own
// shader, by the view's height above the horizon:
//
//   below `start` degrees   the fog colour
//   above `end` degrees     the sky as it is
//   between                 a smoothstep blend, at most `amount`
//
// Three kinds of sky take it: a cube background (the photo skies, Berlin's
// cube) through three's `backgroundCube` shader, patched here once; a level's
// sky dome mesh and its cloud layer (level-sky.js), through `fadeSkyMaterial`.
// All read one pair of typed arrays, which three keeps by reference when it
// clones a material's uniforms, so a slider moves every sky at once.

/** rgb: the fog colour (linear, as `scene.fog.color`); a: the amount. */
const FADE_COLOR = new Float32Array([0.8, 0.8, 0.8, 1]);
/** sin(start), sin(end) of the fade's two heights. */
const FADE_RANGE = new Float32Array([0, Math.sin(10 * Math.PI / 180)]);

/** The two arrays by reference, for sky-fade-tsl.js (WebGPU reads them live). */
export const SKY_FADE_ARRAYS = { color: FADE_COLOR, range: FADE_RANGE };

/** The defaults every level starts from (gfx-lab.js `DEFAULT_FOG`). */
export const SKY_FADE = { start: 0, end: 10, amount: 1 };

const GLSL = `
uniform vec4 skyFadeColor;
uniform vec2 skyFadeRange;
vec3 skyFadeMix(vec3 c, vec3 dir) {
  float e = normalize(dir).y;
  float f = 1.0 - smoothstep(skyFadeRange.x, max(skyFadeRange.y, skyFadeRange.x + 1e-4), e);
  return mix(c, skyFadeColor.rgb, f * skyFadeColor.a);
}
`;

/** Set the fade: `color` a THREE.Color (linear) or [r, g, b] linear,
 *  `start` / `end` in degrees above the horizon, `amount` 0..1. */
export function setSkyFade({ color = null, start = SKY_FADE.start, end = SKY_FADE.end, amount = SKY_FADE.amount } = {}) {
  if (color) {
    FADE_COLOR[0] = color.r ?? color[0]; FADE_COLOR[1] = color.g ?? color[1]; FADE_COLOR[2] = color.b ?? color[2];
  }
  FADE_COLOR[3] = Math.max(0, Math.min(1, Number(amount)));
  const s = Math.max(-30, Math.min(60, Number(start) || 0));
  const e = Math.max(s + 0.1, Math.min(80, Number.isFinite(Number(end)) ? Number(end) : SKY_FADE.end));
  FADE_RANGE[0] = Math.sin(s * Math.PI / 180);
  FADE_RANGE[1] = Math.sin(e * Math.PI / 180);
}

/** For a check: the fade as set now. */
export function skyFadeState() {
  return { color: [...FADE_COLOR.slice(0, 3)].map(v => +v.toFixed(3)), amount: +FADE_COLOR[3].toFixed(2),
    start: +(Math.asin(FADE_RANGE[0]) * 180 / Math.PI).toFixed(1), end: +(Math.asin(FADE_RANGE[1]) * 180 / Math.PI).toFixed(1) };
}

/** Patch three's cube background shader (once, before the first cube
 *  background is drawn: three builds its background material from
 *  `ShaderLib.backgroundCube` on first use). */
export function installSkyFade(THREE) {
  const lib = THREE.ShaderLib?.backgroundCube;
  if (!lib || lib.__skyFade) return;
  const hook = 'texColor.rgb *= backgroundIntensity;';
  if (!lib.fragmentShader.includes(hook)) return;
  lib.uniforms.skyFadeColor = { value: FADE_COLOR };
  lib.uniforms.skyFadeRange = { value: FADE_RANGE };
  lib.fragmentShader = lib.fragmentShader
    .replace('uniform float flipEnvMap;', `uniform float flipEnvMap;\n${GLSL}`)
    // The view's own direction (the world's up), not the turned sky's.
    .replace(hook, `${hook}\n\ttexColor.rgb = skyFadeMix( texColor.rgb, vWorldDirection );`);
  lib.__skyFade = true;
}

/** A sky dome's MeshBasicMaterial or the cloud layer's ShaderMaterial: the
 *  same fade by the direction from the camera. `insertBefore` is the chunk the
 *  mix goes in front of. */
export function fadeSkyMaterial(material, { insertBefore = '#include <tonemapping_fragment>' } = {}) {
  if (!material || material.userData?.skyFade) return material;
  material.userData.skyFade = true;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.uniforms.skyFadeColor = { value: FADE_COLOR };
    shader.uniforms.skyFadeRange = { value: FADE_RANGE };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vSkyFadeDir;\nvoid main() {')
      .replace(/}\s*$/, '  vSkyFadeDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;\n}');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying vec3 vSkyFadeDir;\n${GLSL}\nvoid main() {`)
      .replace(insertBefore, `gl_FragColor.rgb = skyFadeMix(gl_FragColor.rgb, vSkyFadeDir);\n${insertBefore}`);
  };
  material.customProgramCacheKey = () => 'skyfade';
  material.needsUpdate = true;
  return material;
}
