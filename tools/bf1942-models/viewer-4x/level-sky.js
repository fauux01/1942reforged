// The level's sky and atmosphere: the SkyBox mesh or cubemap, the cloud
// layer, the water shader, the level's environment cubemap, the light rig,
// fog and the far plane. Out of level-load.js; `createLevel` builds one and
// drives it from `show()`.

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createWaterLookNode } from './water-look-tsl.js';
import { createSkyDomeNode, skyCubeNode } from './sky-fade-tsl.js';
import { createCloudNode } from './level-sky-tsl.js';
import { cubeFaceUrls } from './envmap.js';
import { scaledViewDistance, viewDistanceFog } from './video-settings.js';
import { RING } from './level-edge.js';
import { WATER_LOOK, createWaterLook, waterDisc } from './water-look.js';
import { FOG_HOOK, GFX, gfxWater, levelSkyRow, levelFogRow } from './gfx-lab.js';
import { customSkyFaces, levelCustomSky } from './custom-skies.js';
import { SKY_FADE, installSkyFade, setSkyFade, fadeSkyMaterial } from './sky-fade.js';

// Local mod (sky-fade.js): the cube background's shader fades the sky into the
// fog colour toward the horizon; patched before any background is drawn.
installSkyFade(THREE);

/**
 * Built once by `createLevel` (level-load.js). `page` hands in what it reads,
 * as getters (a value the level reassigns is read live):
 * `bust`, `camera`, `cubeLoader`, `DEFAULT_DRAW`, `extras`, `hemi`,
 * `MAPS_BASE`, `optEntire`, `optGameFog`, `scene`, `simTime`, `sun`,
 * `texLoader`, `vmScene`.
 */
export function createLevelSky(page) {
  const sky = {};
  sky.skybox = null;
  // Local mod (custom-skies.js): the level's own cube's URLs (Berlin's,
  // El Alamein's photo sky), and the photo sky the tuner put up in its place.
  sky.ownCube = null;
  sky.customSky = null;
  sky.skyRoot = null;       // the level's SkyBox mesh, reparented to the scene
  sky.backdrop = null;      // the land past the map's square (`setupBackdrop`)
  sky.cloudMesh = null;
  sky.cloudUniforms = null;
  sky.waterUniforms = null;
  sky.waterAssets = [];     // textures owned by the water/cloud shaders
  // The level's environment cubemap. The engine loads it once per level into the
  // StandardMesh draw context's +0x18 (0x005c01dd) and binds it to texture stage
  // 1 for every `envmap true` material (0x005bfab3) — it is not the water's, the
  // water shader just happens to want the same six faces. Owned here so a level
  // with no water still reflects, and disposed with `waterAssets`.
  sky.levelEnvCube = null;

  function disposeSky() {
    disposeSkyOnly();
    if (sky.backdrop) {
      sky.backdrop.geometry.dispose();
      sky.backdrop.material.dispose();
      page.scene.remove(sky.backdrop);
      const depth = sky.backdrop.userData.depth;
      if (depth) { depth.material.dispose(); page.scene.remove(depth); }
      sky.backdrop = null;
    }
    for (const tex of sky.waterAssets) tex.dispose();
    sky.waterAssets = [];
    sky.waterUniforms = null;
    sky.waterObj = null;
    sky.levelEnvCube = null;
  }

  /** The sky alone: its cube, its mesh and its clouds, not the water. */
  function disposeSkyOnly() {
    if (sky.skybox) {
      sky.skybox.dispose();
      sky.skybox = null;
    }
    if (sky.skyRoot) {
      sky.skyRoot.traverse(obj => {
        obj.geometry?.dispose();
        for (const m of [obj.material].flat().filter(Boolean)) {
          m.map?.dispose();
          m.dispose();
        }
      });
      page.scene.remove(sky.skyRoot);
      sky.skyRoot = null;
    }
    if (sky.cloudMesh) {
      sky.cloudMesh.geometry.dispose();
      sky.cloudMesh.material.dispose();
      page.scene.remove(sky.cloudMesh);
      sky.cloudMesh = null;
      sky.cloudUniforms = null;
    }
  }

  // The level cubemap, loaded once and shared by the envmap materials and the
  // water's fresnel term. Called before either wants it.
  function setupEnvCube(dir) {
    const urls = cubeFaceUrls(page.extras, `${page.MAPS_BASE}/${dir}`);
    if (!urls) { sky.levelEnvCube = null; return null; }
    sky.levelEnvCube = page.cubeLoader.load(urls.map(u => `${u}${page.bust()}`));
    sky.levelEnvCube.colorSpace = THREE.SRGBColorSpace;
    sky.waterAssets.push(sky.levelEnvCube);
    return sky.levelEnvCube;
  }

  function srgb(rgb, fallback) {
    const [r, g, b] = rgb || fallback;
    // Level .con colours are display values from a pre-colour-managed engine.
    return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  }

  // The engine draws the SkyBox mesh camera-centred with no fog and no lighting
  // (`lighting false` in every Sky_*.rs). Reparent it out of the level root so
  // distance culling never touches it, and swap its lit materials for unlit ones.
  function setupSky(root, dir) {
    let land = null;
    root.traverse(obj => {
      if (obj.userData?.kind === 'sky') sky.skyRoot = obj;
      else if (obj.userData?.kind === 'backdrop' && obj.isMesh) land = obj;
    });
    if (land) setupBackdrop(land);
    if (!sky.skyRoot) return;
    sky.skyRoot.parent.remove(sky.skyRoot);
    page.scene.add(sky.skyRoot);
    // Local mod: a level with a cube of its own (Berlin's, the owner's) does not
    // draw the mesh over it.
    if (page.extras.skybox?.length === 6 || sky.ownSkyId) sky.skyRoot.visible = false;
    sky.skyRoot.traverse(obj => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      obj.renderOrder = -100;
      const mats = [obj.material].flat().map(m => GPU
        ? createSkyDomeNode({ map: m.map || null, color: m.map ? 0xffffff : 0x9db4c0 })
        : fadeSkyMaterial(new THREE.MeshBasicMaterial({
        map: m.map || null,
        color: m.map ? 0xffffff : 0x9db4c0,
        fog: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      })));
      obj.material = Array.isArray(obj.material) ? mats : mats[0];
    });
    setupClouds(dir);
  }

  // Local mod (features/gavutu-tanambogo, "The horizon"): the land past the map's square, from 1.3 km out to
  // kilometres past the far plane. Its alpha is the coast, cut at a half. On WebGPU it is drawn with depth where it
  // stands, and what lies past 96% of the far plane is pulled in along its line of sight to just inside it: the sea
  // plane reaches the far plane, so land drawn under it without depth was hidden wherever it was nearer (2026-12-20).
  // Pulled in, a point stays in front of the sea along its ray and behind anything inside the square.
  // Elsewhere (WebGL) it is drawn shrunk round the camera, after the sky, without depth: its triangles run far to near.
  function setupBackdrop(land) {
    land.parent.remove(land);
    const baked = land.geometry.getAttribute('color');
    land.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(baked.count * 4), 4));
    if (GPU) {
      // Two passes over one geometry. The colour without depth, in the triangles' far-to-near order: pulled into the
      // last 4% before the far plane, the hills' depths sit closer together than the depth buffer can tell apart, and
      // depth-tested they flickered (2026-12-20). Then the depth alone, which the sea and everything after test against.
      const { Fn, float, positionLocal, cameraPosition, cameraFar, length, min, max, exp, MeshBasicNodeMaterial } = THREE;
      const pulled = Fn(() => {
        const v = positionLocal.sub(cameraPosition), d = length(v);
        const k = cameraFar.mul(0.96), span = cameraFar.mul(0.035);
        // min, not a branch (r169's conditional fails in a vertex node): equal to d below k, then easing into k + span
        const f = min(d, k.add(span.mul(float(1).sub(exp(max(d.sub(k), 0).div(span).negate())))));
        return cameraPosition.add(v.mul(f.div(d)));
      })();
      const pass = (props) => {
        const m = new MeshBasicNodeMaterial({ vertexColors: true, alphaTest: 0.5, fog: false, ...props });
        m.positionNode = pulled;
        return m;
      };
      land.material = pass({ depthTest: false, depthWrite: false });
      const depth = new THREE.Mesh(land.geometry, pass({ colorWrite: false }));
      for (const [mesh, order] of [[land, -50], [depth, -49]]) {
        mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;    // world = its own frame
        mesh.matrixWorld.identity();
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        page.scene.add(mesh);
      }
      land.userData.baked = baked;
      land.userData.depth = depth;
      sky.backdrop = land;
      return;
    }
    land.material = new THREE.MeshBasicMaterial({ vertexColors: true, alphaTest: 0.5, fog: false, depthTest: false, depthWrite: false });
    land.userData.baked = baked;
    land.frustumCulled = false;
    // Hung round the eye that is drawing, as it draws (the player's, the water's mirrored one, a scope's): shrunk this
    // far, a plane's one frame of travel would swing it by degrees.
    land.matrixAutoUpdate = land.matrixWorldAutoUpdate = false;
    land.onBeforeRender = (_renderer, _scene, camera) => {
      const s = camera.far * 0.95 / (land.userData.reach * 1.1), eye = camera.matrixWorld.elements;
      land.matrixWorld.makeScale(s, s, s).setPosition(eye[12] * (1 - s), eye[13] * (1 - s), eye[14] * (1 - s));
    };
    land.renderOrder = -50;
    page.scene.add(land);
    sky.backdrop = land;
  }

  function hazeBackdrop(fog) {
    if (!sky.backdrop) return;
    const { baked, centre } = sky.backdrop.userData;
    const color = sky.backdrop.geometry.getAttribute('color'), at = sky.backdrop.geometry.getAttribute('position');
    for (let i = 0; i < baked.count; i++) {
      const h = 1 - 0.8 * Math.exp(-Math.hypot(at.getX(i) - centre[0], at.getZ(i) - centre[1]) / 24000);
      color.setXYZW(i, baked.getX(i) * (1 - h) + fog.r * h, baked.getY(i) * (1 - h) + fog.g * h, baked.getZ(i) * (1 - h) + fog.b * h, baked.getW(i));
    }
    color.needsUpdate = true;
  }

  // `Sky.addCloud`: one alpha-blended layer scrolling at Cloud.setSpeed,
  // repeated Cloud.setTexScale times across the sky span. Drawn camera-locked
  // like the sky box, with a radial fade standing in for the engine's
  // cloud-distance falloff.
  function setupClouds(dir) {
    const clouds = page.extras.sky?.clouds;
    if (!clouds?.texture) return;
    const tex = page.texLoader.load(`${page.MAPS_BASE}/${dir}/${clouds.texture}${page.bust()}`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    sky.waterAssets.push(tex);
    sky.cloudUniforms = {
      map: { value: tex },
      uOffset: { value: new THREE.Vector2(0, 0) },
      uSpan: { value: 500 },
      uCam: { value: new THREE.Vector2(0, 0) },
      uFadeStart: { value: 400 },
      uFadeEnd: { value: 900 },
    };
    const material = GPU ? createCloudNode(sky.cloudUniforms) : new THREE.ShaderMaterial({
      uniforms: sky.cloudUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
      fragmentShader: `
      uniform sampler2D map;
      uniform vec2 uOffset, uCam;
      uniform float uSpan, uFadeStart, uFadeEnd;
      varying vec3 vWorld;
      void main() {
        vec2 uv = vWorld.xz / uSpan + uOffset;
        vec4 c = texture2D(map, uv);
        float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, distance(vWorld.xz, uCam));
        gl_FragColor = vec4(c.rgb, c.a * fade);
        #include <colorspace_fragment>
      }`,
    });
    // The far clouds fade into the fog colour as the sky does (sky-fade.js).
    if (!GPU) fadeSkyMaterial(material, { insertBefore: '#include <colorspace_fragment>' });
    sky.cloudMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
    sky.cloudMesh.frustumCulled = false;
    sky.cloudMesh.renderOrder = -99;
    page.scene.add(sky.cloudMesh);
  }

  // Everything the engine's PatchTerrain/Water shader does with the level's
  // `water.*` block: two scrolling colour layers combined modulate-2x, a
  // scrolling normal map feeding a sun specular, and colour/alpha ramps driven
  // by real water depth sampled from the exported heightmap-derived depth map.
  function setupWater(root, dir) {
    const w = page.extras.water;
    if (!w) return;
    let waterObj = null;
    root.traverse(obj => {
      if (obj.userData?.kind === 'water' && obj.isMesh) waterObj = obj;
    });
    if (!waterObj) return;
    const load = rel => {
      const tex = page.texLoader.load(`${page.MAPS_BASE}/${dir}/${rel}${page.bust()}`);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      sky.waterAssets.push(tex);
      return tex;
    };
    const texs = w.textures || {};
    const layer1 = texs.layer1 ? load(texs.layer1) : null;
    const layer2 = texs.layer2 ? load(texs.layer2) : null;
    const normal = texs.normal ? load(texs.normal) : null;
    const depth = texs.depth ? load(texs.depth) : null;
    if (layer1) layer1.colorSpace = THREE.SRGBColorSpace;
    if (layer2) layer2.colorSpace = THREE.SRGBColorSpace;
    if (depth) {
      // The engine's water is a grid of 256 m tiles masked by `n - 1` like the
      // terrain it lies on (`0x006557a0`, ledger WATER-1), so past the world's
      // edge the sea is the in-world sea again, depth and all: the map repeats.
      depth.wrapS = depth.wrapT = THREE.RepeatWrapping;
      // The depth map's row 0 is z = 0 (`bf42.terrain.depth_map`), and the
      // shader looks it up at v = -worldZ / worldSize, so row 0 must be
      // v = 0. TextureLoader's default flipY puts the PNG's first row at
      // v = 1, which read every level's depth mirrored north-south: M.I.A.'s
      // 56 m river sampled the dry hill across the map and drew at the
      // shallow alpha (0.5) over its own bed, while the shore read as deep.
      // The two colour layers and the normal map tile and scroll, so their
      // orientation is not observable; only the depth map addresses the world.
      depth.flipY = false;
    }
    // The retail water never samples the shader-manager envmap parameter: its
    // only reader is the StandardMesh sub-shader (ShaderManager vt+0x38 is
    // called once, 0x005c01cf), the PatchTerrain/Water passes (0x00651de0)
    // bind its layers and a half-vector cube it builds from the light
    // direction (0x0066d0d0), and `envMapEnable` / `envmapColor` (+0x6e,
    // +0x7c) are stored and read back only by their console getters. The
    // fresnel term below is the viewer's stand-in, calibrated against
    // captures, and borrows the level's cube for it. Where the level's cube
    // failed to load and the slot holds `texture/defaultTexture`
    // (`scene.json` `envmapTexture`), the six faces are that one grey: the
    // water's look does not change with the cube in retail, so it takes no
    // reflection term rather than a grey one.
    const env = page.extras.envmapTexture === 'texture/defaultTexture'
      ? null : sky.levelEnvCube;
    const ld = w.lightDirection || [-0.3, 0.5, 0.65];
    // `water.envmapColor` and `GeometryTemplate.waveHeight` (level-content.md
    // Gap 17): both are registered client properties. The tint multiplies the
    // reflected-cube term before the fresnel mix — Raid_on_Agheila's warm
    // 0.5/0.4/0.3 versus the shared green 0.7/0.8/0.7 is the visible case —
    // and the height drives a vertical swell, nonzero only on Santo_Croce and
    // Eagles_Nest (0.1). A level that declares neither keys neither, so
    // scenes extracted before this change read exactly as they did.
    const envColor = w.envmapColor || null;
    const waveHeight = w.waveHeight || 0;
    sky.waterUniforms = {
      tLayer1: { value: layer1 },
      tLayer2: { value: layer2 },
      tNormal: { value: normal },
      tDepth: { value: depth },
      tEnv: { value: env },
      uTime: { value: 0 },
      uWorldSize: { value: w.worldSize || page.extras.worldSize || 2048 },
      uMaxDepth: { value: w.maxDepth || 0 },
      // An island level's open sea past the map (setIslandSea).
      uIslandSea: { value: sky.islandSea ? 1 : 0 },
      uDir1: { value: new THREE.Vector2(...(w.scrollDir1 || [1, 0])) },
      uDir2: { value: new THREE.Vector2(...(w.scrollDir2 || [0, 1])) },
      uDirN: { value: new THREE.Vector2(...(w.scrollDirNormal || [1, 1])) },
      uScroll1: { value: w.scroll1 || 0 },
      uScroll2: { value: w.scroll2 || 0 },
      uScrollN: { value: w.scrollNormal || 0 },
      uTile1: { value: w.tile1 || 0.5 },
      uTile2: { value: w.tile2 || 0.5 },
      uTileN: { value: w.tileNormal || 1 },
      uShallow: { value: srgb(w.shallowColor, [0.4, 0.5, 0.55]) },
      uDeep: { value: srgb(w.deepColor, [0.3, 0.38, 0.42]) },
      uSpec: { value: srgb(w.specular ? w.specularColor : [0, 0, 0], [0, 0, 0]) },
      uLightDir: { value: new THREE.Vector3(ld[0], ld[1], ld[2]).normalize() },
      uShininess: { value: Math.min(120, Math.max(20, 0.06 / Math.max(w.streakFactor || 0.001, 1e-4))) },
      uShallowAlpha: { value: w.shallowAlpha ?? 0.5 },
      uAlphaDepth: { value: w.alphaDepth || 1.5 },
      uColorDepth: { value: w.colorDepth || 10 },
      // A level's own water clearness (m over which the floor fades out), 0 for the stock curve: Gavutu's lagoon.
      uClarity: { value: w.clarity || 0 },
      uEnvColor: { value: envColor ? srgb(envColor, [1, 1, 1]) : null },
      uWaveHeight: { value: waveHeight },
      fogColor: { value: new THREE.Color(0x808080) },
      fogNear: { value: 400 },
      fogFar: { value: 900 },
    };
    // Local mod: the moving sea (water-look.js); `?water=retail` keeps this one.
    // Local mod (gfx-lab.js, `?gfx=1`): the moving sea takes the shadows and
    // the tuned light.
    const material = GPU && WATER_LOOK.on && layer1 ? createWaterLookNode(sky.waterUniforms, w,
      page.extras.level ?? '', new THREE.Color(1.0, 0.94, 0.82), { depth: !!depth, env: !!env }, sky.waterAssets)
      : WATER_LOOK.on && layer1 ? gfxWater(createWaterLook(sky.waterUniforms, w,
      page.extras.level ?? '', new THREE.Color(1.0, 0.94, 0.82), { depth: !!depth, env: !!env }, sky.waterAssets))
      : new THREE.ShaderMaterial({
      uniforms: sky.waterUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
      uniform float uTime, uWaveHeight, uWorldSize;
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        // GeometryTemplate.waveHeight: a vertical swell across the plane,
        // nonzero only where a level ships it (Santo_Croce, Eagles_Nest).
        // One travelling sine in world space; 0.1 m is a swell, not surf.
        if (uWaveHeight > 0.0) {
          float k = 6.2831853 / 256.0;
          world.y += uWaveHeight * sin(world.x * k + uTime * 1.1)
                                  * cos(world.z * k * 0.63 - uTime * 0.7);
        }
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
      fragmentShader: `
      uniform sampler2D tLayer1, tLayer2, tNormal, tDepth;
      uniform samplerCube tEnv;
      uniform float uTime, uWorldSize, uMaxDepth, uIslandSea;
      uniform vec2 uDir1, uDir2, uDirN;
      uniform float uScroll1, uScroll2, uScrollN, uTile1, uTile2, uTileN;
      uniform vec3 uShallow, uDeep, uSpec, uLightDir, uEnvColor;
      uniform float uShininess, uShallowAlpha, uAlphaDepth, uColorDepth;
      uniform float uWaveHeight;
      uniform vec3 fogColor;
      uniform float fogNear, fogFar;
      varying vec3 vWorld;
      vec3 bfToSrgb( vec3 c ) {
        return mix( pow( c, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ),
            c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
      }
      vec3 bfFromSrgb( vec3 c ) {
        return mix( pow( c * ( 1.0 / 1.055 ) + vec3( 0.055 / 1.055 ),
                vec3( 2.4 ) ),
            c * ( 1.0 / 12.92 ),
            vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) );
      }
      void main() {
        vec2 wuv = vec2(vWorld.x, -vWorld.z);
        vec3 tex = vec3(1.0);
        #ifdef HAS_LAYERS
        // The engine's fixed-function MODULATE2X runs in 8-bit DISPLAY space,
        // like every other combine in this viewer (terrain detail, lightmaps,
        // dynamic shading). The old l1*l2*4.0 did it in linear, which squares
        // the layers' slight teal tint into the saturated turquoise the game
        // never shows - the water07/08 texels are a near-neutral grey
        // (mean 140/150/153).
        vec3 l1 = bfToSrgb(texture2D(tLayer1, wuv * uTile1 + uDir1 * uScroll1 * uTime).rgb);
        vec3 l2 = bfToSrgb(texture2D(tLayer2, wuv * uTile2 + uDir2 * uScroll2 * uTime).rgb);
        tex = min(vec3(1.0), l1 * l2 * 2.0);
        #endif
        float depth = uMaxDepth;
        #ifdef HAS_DEPTH
        vec2 duv = wuv / uWorldSize;
        // An island level's open sea past the map's square (setIslandSea).
        depth = (uIslandSea > 0.5 && (duv.x < 0.0 || duv.x > 1.0 || duv.y < 0.0 || duv.y > 1.0))
          ? uMaxDepth : texture2D(tDepth, duv).r * uMaxDepth;
        #endif
        vec3 base = mix(uShallow, uDeep, clamp(depth / max(uColorDepth, 0.001), 0.0, 1.0));
        vec3 col = bfFromSrgb(min(vec3(1.0), bfToSrgb(base) * tex));
        vec3 N = vec3(0.0, 1.0, 0.0);
        #ifdef HAS_NORMAL
        // The DX8-era normal map is not 0.5-centred; two offset samples
        // subtracted give a zero-mean, still-animated perturbation.
        vec2 nuv = wuv * uTileN + uDirN * uScrollN * uTime;
        vec2 dn = texture2D(tNormal, nuv).rg
                - texture2D(tNormal, nuv * 1.31 + vec2(0.5)).rg;
        N = normalize(vec3(dn.x * 0.6, 1.0, dn.y * 0.6));
        #endif
        vec3 V = normalize(cameraPosition - vWorld);
        #ifdef HAS_ENV
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        // Deliberately blurred (fixed coarse mip): the ENVMAP_G_.rcm faces
        // bake the island and its clouds, and a sharp per-pixel lookup mirrors
        // them as structured smudges marching across the mid-distance - shapes
        // the in-game water never shows. What the reference shots do show is a
        // soft brightness wash toward the horizon, which is exactly what the
        // cubemap's low mip is. LOD 4 of a 128px face is 8px - directional
        // light distribution kept, all structure gone. (A texture bias can't
        // do this: MAX_TEXTURE_LOD_BIAS may clamp as low as 2.) Calibrated
        // against the Wake defgun reference, same spirit as the fresnel
        // shaping below - not a decompiled engine behaviour.
        vec3 sky = textureLod(tEnv, R, 4.0).rgb;
        #ifdef HAS_ENVCOLOR
        // water.envmapColor tints the reflected cube (the engine's registered
        // property between envMapEnable and specularStreakFactor). Multiplied
        // before the fresnel mix so the rim term carries the same cast.
        sky *= uEnvColor;
        #endif
        // A plain Schlick fresnel (exponent 5, scaled to reach 1.0) turned the
        // lagoon into a near-perfect cloud mirror the moment the camera got low
        // and the view raked across open water -- exactly the case a flythrough
        // spends most of its time in, and not what the live-game reference
        // screenshots show even at the shoreline: the water keeps its own
        // shallow/deep tint and a soft sun-glint, not a crisp sky reflection.
        // The peak was 0.55 (steep exponent, Wake calibration). Measured on a
        // retail Ghost Town (EoD) capture from a soldier standing in the river,
        // 2026-10-10: the deep brown water reads (26..33, 20..26, 10..14) from
        // 18 m out to 100 m, which is 0.4 x deepColor plus almost no neutral --
        // the reflected cube contributes a few percent, not a third. With 0.55
        // the same view in the viewer read (62,58,56): grey, no ripple texture,
        // and the bed showing through the fresnel-boosted alpha. 0.06 lands the
        // viewer at (43,38,34) there (features/level-reflection-cube-and-water-
        // depth, "The water's own look"). The term stays for the rim glint.
        float fresnel = 0.02 + 0.06 * pow(1.0 - max(dot(N, V), 0.0), 10.0);
        col = mix(col, sky, clamp(fresnel, 0.0, 1.0));
        #endif
        vec3 H = normalize(normalize(uLightDir) + V);
        col += uSpec * pow(max(dot(N, H), 0.0), uShininess);
        float alpha = mix(uShallowAlpha, 0.96, clamp(depth / max(uAlphaDepth, 0.001), 0.0, 1.0));
        #ifdef HAS_ENV
        alpha = max(alpha, clamp(fresnel, 0.0, 1.0));
        #endif
        // LINEAR, not smoothstep: THREE.Fog on the terrain and the engine's
        // DX8 vertex fog are both linear ramps. An S-curve here under-fogs
        // the sea ahead of the midpoint and over-fogs it past it (up to ~9%
        // of the ramp), so the waterline would read differently hazed than
        // the shore it touches at the same distance.
        float fogF = clamp((length(cameraPosition - vWorld) - fogNear)
            / max(fogFar - fogNear, 0.001), 0.0, 1.0);
        col = mix(col, fogColor, fogF);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
      defines: {
        ...(layer1 && layer2 ? { HAS_LAYERS: '' } : {}),
        ...(normal ? { HAS_NORMAL: '' } : {}),
        ...(depth ? { HAS_DEPTH: '' } : {}),
        ...(env ? { HAS_ENV: '' } : {}),
        ...(envColor ? { HAS_ENVCOLOR: '' } : {}),
      },
    });
    waterObj.material.dispose();
    waterObj.material = material;
    // Local mod (water-reflection.js): the mesh, for the mirrored view.
    sky.waterObj = waterObj;
    if (depth) extendWater(waterObj);
    // Draw the water before every other transparent object. three sorts
    // transparents by the projected depth of the object's ORIGIN, and this
    // plane's origin is the world corner, which is usually beside or behind
    // the camera and so sorts as the nearest thing in the frame: the water
    // then painted over every splash, spray and ring that an impact raised
    // on it, leaving only the part above the horizon (Black Water, 2026-10-10,
    // "no splash on the sunny side": the dark water let 4% through, the
    // specular streak none). Clouds are -99 and the sky -100, so -1 keeps the
    // water above both and below everything that floats, flies or splashes.
    waterObj.renderOrder = -1;
  }

  // The sea does not stop at the heightmap's edge: the engine's tile loop runs
  // around the camera to the far plane and wraps into the same tile table
  // (level-edge.js, ledger WATER-1). The plane grows by the ring of worlds the
  // terrain copies cover (level-edge.js `RING`); the shader's depth lookup is
  // periodic, so each fragment out there shades as the in-world fragment it
  // wraps to. Only a level with a depth map has any water to repeat: a dry
  // level's tiles are all skipped by the engine.
  function extendWater(waterObj) {
    const geo = waterObj.geometry;
    if (!geo) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox;
    const W = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
    const E = RING * W;
    const y = b.min.y;
    if (WATER_LOOK.on && waterObj.material?.uniforms?.tRipple) {
      // The disc reaches as far as the plane's corner did; it follows the
      // camera in its vertex shader, so three must not cull it by its place.
      const disc = waterDisc(E + W, y);
      geo.dispose();
      waterObj.geometry = disc;
      waterObj.frustumCulled = false;
      return;
    }
    const x0 = b.min.x - E, x1 = b.max.x + E, z0 = b.min.z - E, z1 = b.max.z + E;
    const big = new THREE.BufferGeometry();
    big.setAttribute('position', new THREE.Float32BufferAttribute(
      [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], 3));
    big.setAttribute('normal', new THREE.Float32BufferAttribute(
      [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    big.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
    big.setIndex([0, 2, 1, 0, 3, 2]);
    big.computeBoundingSphere();
    geo.dispose();
    waterObj.geometry = big;
  }

  function syncWaterFog() {
    if (!sky.waterUniforms || !page.scene.fog) return;
    sky.waterUniforms.fogColor.value.copy(page.scene.fog.color);
    sky.waterUniforms.fogNear.value = page.scene.fog.near;
    sky.waterUniforms.fogFar.value = page.scene.fog.far;
  }

  // The sky box is 4000 m across but our far plane is much closer, so it is
  // drawn scaled down around the camera — with depth writes off and everything
  // overdrawing it, only its angular content matters, and that is scale-free.
  function updateSky() {
    if (sky.skyRoot) {
      const half = sky.skyRoot.userData.halfExtent || 2000;
      const s = page.camera.far * 0.95 / (half * 1.7320508);
      sky.skyRoot.scale.setScalar(s);
      // changeOfsSkyHeight lowers the box so the painted horizon sits below
      // eye level - Tobruk (150) shows sand-fade everywhere with the sign the
      // other way, and Wake (0) is indifferent.
      sky.skyRoot.position.set(
        page.camera.position.x,
        page.camera.position.y - (page.extras.sky?.heightOffset || 0) * s,
        page.camera.position.z,
      );
      if (sky.cloudMesh && sky.cloudUniforms) {
        const clouds = page.extras.sky?.clouds || {};
        const rise = ((clouds.height ?? 3500) - (clouds.ofsHeight ?? 0)) * s;
        const span = 4 * half * s / (clouds.texScale || 8);
        sky.cloudMesh.scale.set(page.camera.far * 4, 1, page.camera.far * 4);
        sky.cloudMesh.position.set(
          page.camera.position.x, page.camera.position.y + rise, page.camera.position.z);
        sky.cloudUniforms.uSpan.value = span;
        sky.cloudUniforms.uCam.value.set(page.camera.position.x, page.camera.position.z);
        sky.cloudUniforms.uFadeStart.value = page.camera.far * 1.2;
        sky.cloudUniforms.uFadeEnd.value = page.camera.far * 2.4;
      }
    }
  }

  /** The water's clock and the clouds' scroll, off the level's sim time. */
  function advanceSky() {
    if (sky.waterUniforms) sky.waterUniforms.uTime.value = page.simTime;
    if (sky.cloudUniforms) {
      const speed = page.extras.sky?.clouds?.speed || [0, 0];
      sky.cloudUniforms.uOffset.value.set(page.simTime * speed[0], page.simTime * speed[1]);
    }
  }

  function applyLighting() {
    const light = page.extras.lighting;
    if (!light) {
      page.hemi.color.set(0xe8dcc0);
      page.hemi.groundColor.set(0x5a4a32);
      page.hemi.intensity = 1.35;
      page.sun.color.set(0xfff1d0);
      page.sun.intensity = 2.4;
      return;
    }
    // renderer.diffuseColor is the sun's tint; keep overall exposure by
    // normalising it and carrying the magnitude into intensity.
    const diffuse = light.diffuse || [0.5, 0.5, 0.5];
    const peak = Math.max(...diffuse, 0.01);
    const tint = diffuse.map(c => c / peak);
    page.sun.color.setRGB(tint[0], tint[1], tint[2], THREE.SRGBColorSpace);
    page.sun.intensity = 2.4 * Math.min(1.4, peak / 0.5);
    // The engine has no sky-dome light: its only ambient terms are
    // renderer.ambientColor / globalAmbientColor, and neither is ever blue.
    // Tinting the hemisphere with the raw fog colour injected atmosphere blue
    // into the shading on marine maps - on Wake (fog 0.71/0.74/0.79 against sun
    // 1/.95/.9) the two cancelled to a dead-grey total and every vehicle picked
    // up a cool cast the game never shows. Keep the fog's LUMINANCE as the size
    // of the ambient bounce, but give it the sun's hue so the hemisphere can
    // never fight the level's declared light colour.
    const fog = page.extras.fogColor || [0.7, 0.7, 0.7];
    const atmos = 0.2126 * fog[0] + 0.7152 * fog[1] + 0.0722 * fog[2];
    page.hemi.color.setRGB(atmos * tint[0], atmos * tint[1], atmos * tint[2],
                      THREE.SRGBColorSpace);
    const ground = light.ambient || [0.2, 0.2, 0.2];
    page.hemi.groundColor.setRGB(
      Math.min(1, ground[0] * 2.5), Math.min(1, ground[1] * 2.5),
      Math.min(1, ground[2] * 2.5), THREE.SRGBColorSpace);
    page.hemi.intensity = 1.15;
  }

  // OPTIONS > VIDEO's VIEW DISTANCE: the client draws to the level's view
  // distance times the row's percentage (ledger VID-6), and the same call
  // rewrites the fog to the view distance's own law (FOG-4), so under 100 %
  // a level's declared fog words are gone. At 100 % nothing is called and
  // the level keeps what it declared.
  const viewPercent = () => {
    const p = page.viewDistancePercent?.() ?? 100;
    return p > 0 ? p : 100;
  };
  // Local mod: past 100 % the level keeps its own fog, stretched by the same factor, so the
  // haze keeps its look but starts and completes further out.
  const fogStretch = () => (sky.viewOverride === null ? Math.max(1, viewPercent() / 100) : 1);
  // `game.viewDistance v` typed at the console: the client's setter
  // (0x004427f0 -> 0x00462b30) draws to `v` itself, unscaled, and rewrites
  // the fog to the view distance's law (FOG-4), as VIEW DISTANCE does. It
  // lasts until the row moves or a level loads, both of which call the same
  // setter with the level's own distance times the row's percentage (VID-6).
  sky.viewOverride = null;
  // Whether the fog is the view distance's law rather than the level's words.
  const fogByLaw = () => sky.viewOverride !== null || viewPercent() < 100;

  // Resolve the level preset when settings change. Static culling calls
  // drawDistance every frame, so it must not read the tuning store.
  let presetFog = null;
  function drawDistance() {
    if (sky.viewOverride !== null) return sky.viewOverride;
    const authored = page.extras.drawDistance || page.DEFAULT_DRAW;
    const end = presetFog?.end;
    return scaledViewDistance(Number.isFinite(end) ? Math.max(authored, end) : authored, viewPercent());
  }

  function applyFar() {
    const world = page.extras.worldSize || 2048;
    presetFog = GPU ? { ...GFX.fog, ...levelFogRow(page.extras.level) } : null;
    const draw = drawDistance();
    // The engine's far plane IS the view distance: with fog saturating there,
    // the world ends in a completed haze wall that meets the sky painting.
    // Drawing past it (the old draw*1.6 with a 900 m floor) rasterised
    // fog-saturated terrain as crisp silhouettes against the paler sky band —
    // the "distant mountain ridge" the game never shows. Extend only to a
    // declared fogEnd beyond the view distance (Gazala: fog 500-850 vs VD 500)
    // so the wall always completes before the clip; 1.05 keeps the last
    // fog-saturated metres from z-fighting the plane.
    page.camera.far = page.optEntire.checked
      ? Math.max(4000, world * 1.5)
      : Math.max(draw, fogByLaw() ? 0 : (page.extras.fogEnd || 0) * fogStretch()) * 1.05;
    page.camera.updateProjectionMatrix();
  }

  function applyFog() {
    const color = page.extras.fogColor || [0.8, 0.72, 0.53];
    const draw = drawDistance();
    let start, end;
    if (page.optGameFog.checked) {
      // Nullish, not falsy: Berlin authors `fogstart 0` — fog from the eye
      // out — and a || default replaced that 0 with 150 against its declared
      // end of 100, which inverts the ramp and paints the whole world as one
      // fog wall.
      start = (page.extras.fogStart ?? 150) * fogStretch();
      end = (page.extras.fogEnd ?? 300) * fogStretch();
      if (fogByLaw()) ({ start, end } = viewDistanceFog(draw));
    } else if (!page.optEntire.checked) {
      start = draw * 0.55;
      end = draw;
    } else {
      start = 250;
      end = Math.max(1400, page.extras.worldSize || 2000);
    }
    // Local mod (gfx-lab.js `GFX.fog`, the tuner's FOG section): the level's
    // range kept for the tuner, then its own start, end and tint over it.
    FOG_HOOK.base.start = start;
    FOG_HOOK.base.end = end;
    FOG_HOOK.base.color = color;
    let tint = [1, 1, 1];
    let base = color;
    // WebGPU runs without the lab (BF_GFX_DEFAULT off), but the level's fog row is only numbers: same haze as WebGL.
    const lab = GFX.on ? GFX.fog : presetFog;
    if (lab) {
      if (!GPU || !fogByLaw()) {
        // Tuned ranges are absolute metres. Only the fallback scene fog
        // above stretches with view distance, as it did before the cull fix.
        if (Number.isFinite(lab.start)) start = lab.start;
        if (Number.isFinite(lab.end)) end = Math.max(lab.end, start + 1);
      }
      // The tuner's own fog colour in place of the level's, where it has one.
      if (Array.isArray(lab.color)) base = lab.color;
      tint = lab.tint ?? tint;
    }
    // Declared fog colours are display values from a pre-colour-managed engine.
    const fogColor = new THREE.Color().setRGB(
      base[0] * tint[0], base[1] * tint[1], base[2] * tint[2], THREE.SRGBColorSpace);
    // Local mod (sky-fade.js): the sky fades into this colour toward the
    // horizon, between the tuner's two heights (GFX.fog.sky*, every level's
    // default where its row says nothing; on with or without the tuner).
    setSkyFade({
      color: fogColor,
      start: lab?.skyStart ?? GFX.fog?.skyStart ?? SKY_FADE.start,
      end: lab?.skyEnd ?? GFX.fog?.skyEnd ?? SKY_FADE.end,
      amount: lab?.skyAmount ?? GFX.fog?.skyAmount ?? SKY_FADE.amount,
    });
    // The same Fog object when there is one: a program compiled against it
    // keeps its uniforms, and a slider moved does not rebuild the scene's fog.
    if (page.scene.fog?.isFog) {
      page.scene.fog.color.copy(fogColor);
      page.scene.fog.near = start;
      page.scene.fog.far = end;
    } else {
      page.scene.fog = new THREE.Fog(fogColor, start, end);
    }
    // The near pass's scene shares the object, so the arms' materials compile
    // against the same fog the world does — here, before the rig's warm-up
    // compile, and not per frame, or that compile would be for a fogless
    // program the first drawn frame then replaces.
    page.vmScene.fog = page.scene.fog;
    page.scene.background = sky.skybox ? (GPU ? skyCubeNode(sky.skybox, page.scene) : sky.skybox) : fogColor;
    hazeBackdrop(fogColor);
    applySkyYaw();
    syncWaterFog();
    // The tuner's FOG section shows the level's range and colour just read.
    FOG_HOOK.changed?.();
  }

  // The tuner moves the distance fog through this (gfx-lab.js `FOG_HOOK`).
  FOG_HOOK.apply = applyFog;

  /** The level's own cube's six URLs: its `scene.json` `skybox` (Berlin's),
   *  else its photo sky (custom-skies.js `LEVEL_SKIES`, El Alamein's); null
   *  when it draws its sky mesh. */
  function cubeOf(entry) {
    const dir = entry.glb.replace(/\/[^/]+$/, '');
    // Local mod (the owner, 2026-11-23): a level's tuner row can name its sky
    // and turn (gfx-lab.js `levelSkyRow`, the row's `sky`): that photo sky is
    // the level's own, before its `skybox` or its `LEVEL_SKIES` one.
    sky.ownSkyId = null;
    sky.ownYaw = 0;
    const rowSky = GFX.on || GPU ? levelSkyRow(page.extras.level ?? dir.split('/').pop()) : null;
    if (Number.isFinite(Number(rowSky?.yaw))) sky.ownYaw = Number(rowSky.yaw);
    if (rowSky?.id && customSkyFaces(rowSky.id)) {
      sky.ownSkyId = rowSky.id;
      return customSkyFaces(rowSky.id);
    }
    const faces = page.extras.skybox;
    if (faces?.length === 6) return faces.map(f => `${page.MAPS_BASE}/${dir}/${f}${page.bust()}`);
    const id = levelCustomSky(dir.split('/').pop());
    if (id) sky.ownSkyId = id;
    return id ? customSkyFaces(id) : null;
  }

  async function loadSky(entry) {
    disposeSkyOnly();
    sky.customSky = null;
    sky.ownCube = cubeOf(entry);
    if (!sky.ownCube) return;
    const tex = await page.cubeLoader.loadAsync(sky.ownCube);
    tex.colorSpace = THREE.SRGBColorSpace;
    sky.skybox = tex;
    // A photo sky as the level's own: its saved turn, and the level's sky
    // mesh and clouds under it hidden (as a picked photo sky hides them).
    setSkyYaw(sky.ownYaw);
    if (sky.ownSkyId) {
      if (sky.skyRoot) sky.skyRoot.visible = false;
      if (sky.cloudMesh) sky.cloudMesh.visible = false;
    }
  }

  /**
   * The sun tuner's SKY list (sky-switch.js): a photo sky (custom-skies.js)
   * as the background in place of the level's sky, or null for the level's
   * own again (its own cube, or its sky mesh and clouds). The level's sky
   * mesh and cloud layer hide under a cube.
   */
  async function useCustomSky(id) {
    const urls = id ? customSkyFaces(id) : sky.ownCube;
    sky.customSky = id && urls ? id : null;
    const token = ++customToken;
    let tex = null;
    if (urls) {
      tex = await page.cubeLoader.loadAsync(urls);
      if (token !== customToken) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    sky.skybox?.dispose();
    sky.skybox = tex;
    const cube = !!tex;
    if (sky.skyRoot) sky.skyRoot.visible = !cube && !page.extras.skybox && !sky.ownSkyId;
    if (sky.cloudMesh) sky.cloudMesh.visible = !cube && !sky.ownSkyId;
    applyFog();
  }
  let customToken = 0;

  /** Local mod (the owner, 2026-11-23: "the skyboxes must be able to be
   *  rotated"): the sky cube turned about the vertical, in degrees (the sun
   *  tuner's SKY "Rotate", sky-switch.js). Any cube background, a photo sky's
   *  or a level's own; nothing else moves (the light is the tuner's). */
  sky.skyYaw = 0;
  /** Local mod (the owner, 2026-11-24): on an island level (level-terrain.js
   *  \`terrain.island\`) the sea past the map's square is open sea, not the
   *  map's shallows again (the depth map repeats); level-load.js sets it. */
  sky.islandSea = false;
  function setIslandSea(on) {
    sky.islandSea = !!on;
    if (sky.waterUniforms?.uIslandSea) sky.waterUniforms.uIslandSea.value = on ? 1 : 0;
  }
  function applySkyYaw() {
    const turn = sky.skybox ? sky.skyYaw * Math.PI / 180 : 0;
    page.scene.backgroundRotation?.set(0, turn, 0);
  }
  function setSkyYaw(deg) {
    const d = Number(deg) || 0;
    sky.skyYaw = ((d % 360) + 360) % 360;
    applySkyYaw();
    return sky.skyYaw;
  }

  Object.assign(sky, {
    advanceSky,
    applyFar,
    applyFog,
    applyLighting,
    disposeSky,
    drawDistance,
    loadSky,
    cubeOf,
    useCustomSky,
    setSkyYaw,
    setIslandSea,
    setupEnvCube,
    setupSky,
    setupWater,
    updateSky,
  });
  return sky;
}
