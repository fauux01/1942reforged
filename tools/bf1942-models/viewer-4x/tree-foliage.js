/**
 * Trees the way the engine draws them: leaf sprites that face the camera, and
 * one pre-rendered card per tree past `billboardDistance`.
 *
 * A Refractor TreeMesh is three kinds of part. The trunk and the branch cards
 * are ordinary geometry. The leaf sprites are not: each is a point with a
 * half-size, and the engine expands it into a camera-facing quad every frame.
 * The exporter (`bf42/treemesh.py`) has to bake something a glTF can hold, so
 * it writes each sprite as a quad lying in the mesh's own XY plane. Look at
 * that from the -z side and the canopy is full; walk round to +x and every
 * card is edge-on and the tree is a stick with a few slivers hanging off it —
 * the "depending on the angle the bush renders" report on Bocage. The quads
 * still carry everything needed to undo that: the four corners share one
 * centre and their offsets are the authored half-sizes. `bindTreeFoliage`
 * recovers centre and offset per vertex into two attributes and the sprite
 * material's vertex shader re-expands the card in view space, which is what
 * the engine does. No re-extract: the bake is right, it was only ever drawn
 * flat.
 *
 * Past `GeometryTemplate.billboardDistance` (50 m for every vanilla tree) the
 * engine draws none of that geometry and puts up one card textured from
 * `treeMesh/Billboards/<mesh>.dds`: eight views of the whole tree 45 degrees
 * apart, pre-rendered soft and dense. Those cards are what every distant tree
 * in the retail game is. Drawing the geometry out to the fog instead shows
 * alpha-tested leaf cards whose mip-averaged alpha falls under the cutoff, so
 * the far trees thin to sticks. `extract_tree_billboards.py` ships the strips
 * as `_shared/trees.json` + `_shared/trees/*.png`; here each placed tree gets
 * an impostor quad that turns about its trunk to face the camera and picks the
 * strip frame for the viewing azimuth, and a per-render pass swaps geometry
 * for card at the template's distance.
 *
 * The engine's swap is a hard cut at `billboardDistance`, and drawn here it
 * read as a pop: the sprite canopy is sparser than the pre-rendered card, so
 * a tree walking through 50 m visibly thickens in one frame. The swap is a
 * fade instead, over a band centred on the template's distance (`FADE_SPAN`
 * of it, 40..60 m for a 50 m tree): the geometry stays opaque through the
 * band while the card blends in over it, from clear at the near edge to
 * solid at the far edge, where the geometry is then dropped underneath it.
 * Nothing ever pops in view: the card is invisible when the geometry goes
 * on and covers it when the geometry goes off. Each placed tree has its own
 * card material so the opacity is per tree; the card's alpha test scales
 * with the opacity so its coverage holds while it fades.   [HOUSE RULES]
 *
 * The swap runs from `scene.onBeforeRender`, which `WebGLRenderer.render`
 * calls before it collects visible objects, so nothing in the page's frame
 * loop has to know about trees. Only the meshes under a tree are toggled,
 * never the tree node itself, so the page's own distance cull of statics
 * (`applyVisibility`) keeps the final say on the node.
 */
import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { fovModifier } from './mesh-cull.js';
import { touchStatic } from './static-batch.js';
import { createSpriteNode, createImpostorNode } from './tree-foliage-tsl.js';

const SPRITE_MATERIAL = /^sprite_\d+$/;
const BRANCH_MATERIAL = /^branch_\d+$/;
const TRUNK_MATERIAL = /^trunk_\d+$/;
const TREE_PART = /^(sprite|trunk|branch)_\d+$/;
const EIGHTH_TURN = Math.PI / 4;
/** Width of the dissolve band as a fraction of `billboardDistance`, centred on
 *  it. Not an engine number: the engine cuts. 0.4 is the narrowest band that
 *  still reads as a fade at walking pace. */
export const FADE_SPAN = 0.5;
/** Where a tree turns into its card, as a fraction of the viewer's own
 *  swap (`billboardDistance`, unscaled). OPTIONS > VIDEO's GRAPHICS QUALITY
 *  moves it: the client multiplies each tree's distance by TreeRenderer's
 *  `billboardDistanceScale` (+0x80, 0x0064dd7c), which the video apply sets
 *  to 2, 1.5 and 1 for HIGH, MEDIUM and LOW (ledger VID-1). The viewer's swap
 *  stays at HIGH's, so the scale here is the setting's over HIGH's: 1, 0.75,
 *  0.5. The band (`fadeStart`..`fadeEnd`) scales with it. */
/** Local mod: real trees this many times farther out than retail. The owner
 *  saw the flat cards too close with the longer view distance. 2.5 until
 *  2026-12-14, then 6 (features/tree-range-bench: 586 real trees instead of
 *  114 on Kursk's forest edge for 0.2 fps). `?treerange=` overrides it. */
const TREE_RANGE = Number(typeof location === 'undefined' ? 0 : new URLSearchParams(location.search).get('treerange')) || 6;
let distanceScale = TREE_RANGE;
export function setBillboardDistanceScale(scale) {
  distanceScale = (scale > 0 ? scale : 1) * TREE_RANGE;
}
export function billboardDistanceScale() {
  return distanceScale;
}

/** A leaf sprite's alpha is raised by this much per mip level read
 *  (`patchSpriteMaterial`): 0.6 matched the near canopy to its far card on
 *  Bocage's birches at 35 m against 60 m (2026-12-03). */
const LEAF_MIP_BOOST = 0.6;

/** Local mod (2026-12-05, the owner, close under a Bocage tree: "I'm still
 *  not happy about the way close up trees are rendered, or the leaves ...
 *  doesn't it look weird?"). A leaf texture's alpha is a soft gradient round
 *  each leaf. Read up close, magnified, it is a blur: each leaf drew as a
 *  half-clear blob with the sky and the walls through it, the screen fog took
 *  the half-clear rims for sky (grey halos), and the dark texels round each
 *  leaf rimmed it. Near, the alpha is now sharpened to an edge one pixel wide
 *  at `cut` (alpha divided by its own screen-space change): each leaf solid
 *  with a clean anti-aliased outline at any distance from the eye. It hands
 *  back to the soft alpha (and LEAF_MIP_BOOST) between mip levels `fade[0]`
 *  and `fade[1]`, where a leaf is a few pixels and the soft canopy reads
 *  better. `?leafsharp=0` draws the soft leaves as before. */
export const LEAF_SHARP = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('leafsharp') !== '0',
  cut: 0.5,
  fade: [1.5, 3.0],
};

/** Billboard.pso state, retail (0x0064db10): ALPHAFUNC GREATER, ALPHAREF 0. */
const CARD_ALPHA_TEST = 0.004;

/**
 * Local mod (gfx-lab.js, `?gfx=1`): the depth the leaves and branch cards do
 * not write. Retail draws both blended with Z write off, and so does the page;
 * but the screen passes after the world (the near haze, the ground fog, the
 * rays toward the sun, the occlusion, the sights' focus) read the depth
 * buffer, and behind a leaf that was the sky: a canopy took the sky's whole
 * fog and drew as a pale ghost round a dark trunk (the owner, 2026-11-14,
 * Battle of the Bulge). Each such mesh gets a child drawn first, opaque, with
 * colour writes off, writing depth where its picture is at least `alpha`
 * solid. The blended draw is unchanged; only the depth under it is now the
 * leaf's. `?treedepth=0` leaves it out.
 */
export const TREE_DEPTH = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('treedepth') !== '0',
  alpha: 0.5,
  /** The depth copy's polygon offset (`depthClone`): behind the leaf's own draw. */
  offsetFactor: 1,
  offsetUnits: 8,
};
/** For the parts of a mixed mesh that need no depth child (a trunk writes its own). */
const NO_DRAW = new THREE.MeshBasicMaterial({ visible: false });

/** A depth-only copy of a soft tree material: the same program (its sprite
 *  expansion included), colour off, depth on, cut at `TREE_DEPTH.alpha`. */
function depthClone(material) {
  const clone = material.clone();
  clone.onBeforeCompile = material.onBeforeCompile;
  clone.customProgramCacheKey = material.customProgramCacheKey;
  clone.userData = { ...material.userData, treeDepth: true };
  clone.name = `${material.name} depth`;
  clone.transparent = false;
  clone.colorWrite = false;
  clone.depthWrite = true;
  clone.alphaTest = TREE_DEPTH.alpha;
  // Pushed a hair back. The copy's program is not the leaf's to the last bit
  // (gl_Position came out a few depth steps apart), and at an exact tie the
  // leaf's own blended draw failed against its depth: holes and stripes
  // through the canopy that changed with every move of the view (the owner,
  // 2026-11-14). The offset is in depth steps, so a fraction of a metre
  // even far off; the fog does not see it.
  clone.polygonOffset = true;
  clone.polygonOffsetFactor = TREE_DEPTH.offsetFactor;
  clone.polygonOffsetUnits = TREE_DEPTH.offsetUnits;
  return clone;
}

/** The depth child of a mesh holding sprite or branch parts, or null. */
function addDepthChild(mesh, cache) {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const soft = m => m && (SPRITE_MATERIAL.test(m.name || '') || BRANCH_MATERIAL.test(m.name || ''));
  if (!mats.some(soft)) return null;
  const pick = m => {
    if (!soft(m)) return NO_DRAW;
    let c = cache.get(m);
    if (!c) { c = depthClone(m); cache.set(m, c); }
    return c;
  };
  const depth = new THREE.Mesh(mesh.geometry, Array.isArray(mesh.material) ? mats.map(pick) : pick(mesh.material));
  depth.name = 'tree depth';
  depth.castShadow = false;
  depth.receiveShadow = false;
  depth.frustumCulled = mesh.frustumCulled;
  // Not a shadow caster (gfx-lab.js `casts`), not a surface anything hits.
  depth.userData.effect = true;
  depth.userData.treeDepth = true;
  depth.layers.mask = mesh.layers.mask;
  depth.matrixAutoUpdate = false;
  mesh.add(depth);
  depth.updateMatrixWorld(true);
  return depth;
}

/** Put a tree's card at `opacity`: solid cards draw opaque (depth-written,
 *  sorted with the scenery); a fading one blends over the geometry beneath. */
function setCardOpacity(material, opacity) {
  material.opacity = opacity;
}

const manifestByBase = new Map();
const textureByUrl = new Map();

/** Recover per-vertex sprite centre and half-size offsets from the baked quads.
 *  Returns false when the geometry is not the exporter's sprite layout. */
function attachSpriteAttributes(geometry) {
  if (geometry.userData.treeSprite !== undefined) return geometry.userData.treeSprite;
  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!pos || !index || index.count % 6 !== 0) {
    geometry.userData.treeSprite = false;
    return false;
  }
  const n = pos.count;
  const center = new Float32Array(n * 3);
  const offset = new Float32Array(n * 2);
  const owner = new Int32Array(n).fill(-1);
  // Every vertex defaults to "no expansion": a card the walk below rejects
  // still draws exactly as it did.
  for (let i = 0; i < n; i++) {
    center[i * 3] = pos.getX(i);
    center[i * 3 + 1] = pos.getY(i);
    center[i * 3 + 2] = pos.getZ(i);
  }
  const corners = new Set();
  let quads = 0;
  for (let q = 0; q < index.count; q += 6) {
    corners.clear();
    for (let k = 0; k < 6; k++) corners.add(index.getX(q + k));
    // Two triangles of one card: four corners, two of them shared.
    if (corners.size !== 4) continue;
    let cx = 0, cy = 0, cz = 0;
    for (const v of corners) { cx += pos.getX(v); cy += pos.getY(v); cz += pos.getZ(v); }
    cx /= 4; cy /= 4; cz /= 4;
    let flat = true;
    for (const v of corners) {
      // The exporter's card lies in the mesh XY plane, so a corner's z is the
      // centre's; anything else is not a sprite quad and stays as baked.
      if (Math.abs(pos.getZ(v) - cz) > 1e-3 || (owner[v] !== -1 && owner[v] !== q)) flat = false;
    }
    if (!flat) continue;
    for (const v of corners) {
      owner[v] = q;
      center[v * 3] = cx; center[v * 3 + 1] = cy; center[v * 3 + 2] = cz;
      offset[v * 2] = pos.getX(v) - cx;
      offset[v * 2 + 1] = pos.getY(v) - cy;
    }
    quads++;
  }
  if (!quads) {
    geometry.userData.treeSprite = false;
    return false;
  }
  geometry.setAttribute('treeCenter', new THREE.BufferAttribute(center, 3));
  geometry.setAttribute('treeOffset', new THREE.BufferAttribute(offset, 2));
  geometry.userData.treeSprite = true;
  return true;
}

/** The engine's sprite expansion, in the material's own vertex program: the
 *  card is re-built in view space from its centre and authored half-size, so
 *  it faces the camera whatever the tree's yaw or the viewer's bearing. The
 *  placed node's scale (Bocage scales each tree a little) still applies. */
function patchSpriteMaterial(material) {
  if (material.userData?.treeSprite) return;
  material.userData = material.userData || {};
  material.userData.treeSprite = true;
  // TreeRenderer::renderAll 0x0064db10 and shaders/Tree/Sprite.vso (retail):
  // a leaf is not lit by the scene at all. The vertex shader writes the
  // template's constant colour (default 1,1,1) as the diffuse, stage 0 is
  // MODULATE2X(texture, diffuse), and the draw is ALPHAFUNC GREATER at
  // ALPHAREF 0 with SRCALPHA / INVSRCALPHA blending and Z write off. So a
  // leaf is `2 * texture` in display space with its own soft alpha, where the
  // dynamic-shading pass had given it the sun's N.L and a 0.4 cutout.
  material.transparent = true;
  material.depthWrite = false;
  material.alphaTest = 0.004;
  material.customProgramCacheKey = () => `bf-tree-sprite-unlit-mip${LEAF_SHARP.on ? '|sharp' : ''}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {',
        'attribute vec3 treeCenter;\nattribute vec2 treeOffset;\nvoid main() {')
      .replace('#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * vec4( treeCenter, 1.0 );
         mvPosition.xy += treeOffset
             * vec2( length( modelMatrix[0].xyz ), length( modelMatrix[1].xyz ) );
         gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {',
        `vec3 bfLeaf2x( vec3 c ) {
           vec3 s = mix( pow( c, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ),
               c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
           s = min( vec3( 1.0 ), s * 2.0 );
           return mix( pow( s * ( 1.0 / 1.055 ) + vec3( 0.055 / 1.055 ), vec3( 2.4 ) ),
               s * ( 1.0 / 12.92 ), vec3( lessThanEqual( s, vec3( 0.04045 ) ) ) );
         }
         void main() {`)
      .replace('#include <map_fragment>',
        '#include <map_fragment>\n  diffuseColor.rgb = bfLeaf2x( diffuseColor.rgb );')
      // Local mod (2026-12-03, the owner: near trees "look very transparent
      // and thin (leaves not the log) compared to the one further away"). A
      // leaf texture's mips average each leaf with the clear gaps round it,
      // so a few metres out the blended canopy's alpha sank and the sky
      // showed through, grey-blue, while the far card (its own dense
      // picture) did not. The alpha is raised with the mip level read, so
      // the canopy keeps its coverage at every range; at mip 0 (up close)
      // nothing changes. The depth copy (`depthClone`) shares this program.
      .replace('#include <alphatest_fragment>',
        `{ vec2 bfPx = vMapUv * vec2( textureSize( map, 0 ) );
           float bfMip = max( 0.0, 0.5 * log2( max( dot( dFdx( bfPx ), dFdx( bfPx ) ), dot( dFdy( bfPx ), dFdy( bfPx ) ) ) ) );
           ${LEAF_SHARP.on ? `float bfSharp = clamp( ( diffuseColor.a - ${LEAF_SHARP.cut.toFixed(3)} )
               / max( fwidth( diffuseColor.a ), 1.0e-4 ) + 0.5, 0.0, 1.0 );` : ''}
           diffuseColor.a = clamp( diffuseColor.a * ( 1.0 + bfMip * ${LEAF_MIP_BOOST.toFixed(3)} ), 0.0, 1.0 );
           ${LEAF_SHARP.on ? `diffuseColor.a = mix( bfSharp, diffuseColor.a,
               smoothstep( ${LEAF_SHARP.fade[0].toFixed(2)}, ${LEAF_SHARP.fade[1].toFixed(2)}, bfMip ) );` : ''} }
         #include <alphatest_fragment>`);
  };
  material.needsUpdate = true;
}

/** Branch cards and trunks, per `TreeMesh::draw` 0x0067daa0: cards are lit,
 *  alpha-tested at ref 0 and blended with Z write off; a trunk is opaque with
 *  the alpha test off. The glb carries both as MASK 0.4. */
// Shaded materials can share the source metadata. Keep each patch marker
// local to the material so subsequent instances also get the correct alpha.
function softenCard(material) {
  if (material.userData?.treeCardSoft) return;
  material.userData = { ...material.userData, treeCardSoft: true };
  material.transparent = true;
  material.depthWrite = false;
  material.alphaTest = 0.004;
  material.needsUpdate = true;
}

function opaqueTrunk(material) {
  if (material.userData?.treeTrunkOpaque) return;
  material.userData = { ...material.userData, treeTrunkOpaque: true };
  material.transparent = false;
  material.alphaTest = 0;
  material.needsUpdate = true;
}

/** The far card: a quad the tree's height tall and its footprint's diagonal
 *  wide, standing on the trunk base, turned about Y toward the camera,
 *  showing the strip frame nearest the camera's azimuth. `bounds` are `.tm`
 *  order and handedness (see extract_tree_billboards.py); the exporter
 *  negates z, and so does the azimuth here.
 *
 *  The width is measured, not read: a frame's alpha spans ~96% of its height
 *  and 55..73% of its width, and drawn square the card came out 1.41x wider
 *  than the same tree's geometry at every bearing (Bocage's EU_Birtch2_M1,
 *  eight azimuths, 2026-09-23) while matching its height to 2%. The XZ
 *  diagonal of the bounding box is the one width that holds the tree from
 *  every azimuth, and it is what the strip's fill implies (17.9 m x 0.71 =
 *  12.7 m against a 12.4 m diagonal). */
function impostorGeometry(entry) {
  const [x0, y0, z0, x1, y1, z1] = entry.bounds;
  const h = y1 - y0;
  const w = Math.hypot(x1 - x0, z1 - z0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -w / 2, y0, 0, w / 2, y0, 0, w / 2, y1, 0, -w / 2, y1, 0,
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  // A flat quad's sphere already holds every rotation of it about its own
  // centre line: the corners stay hypot(w, h) / 2 from (0, mid, 0).
  geometry.computeBoundingSphere();
  return geometry;
}

function impostorMaterial(texture, frames) {
  if (GPU) {
    const node = createImpostorNode(texture, frames, EIGHTH_TURN, CARD_ALPHA_TEST);
    node.userData.impostor = { texture, frames }; // a batch's own material is built from these (buildBatches)
    return node;
  }
  // Billboard.pso (retail): two adjacent strip frames blended by the
  // fractional azimuth, rgb = strip * tint, alpha-blended with Z write off.
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    alphaTest: CARD_ALPHA_TEST,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.name = 'tree impostor';
  material.customProgramCacheKey = () => `bf-tree-impostor3:${frames}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float vBfFrameW;\nvarying float vBfU1;\nvoid main() {')
      .replace('#include <uv_vertex>',
        `mat4 bfModel = modelMatrix;
         #ifdef USE_INSTANCING
         bfModel = modelMatrix * instanceMatrix;
         #endif
         vec3 bfCam = ( inverse( bfModel ) * vec4( cameraPosition, 1.0 ) ).xyz;
         vec2 bfDir = normalize( bfCam.xz + vec2( 1e-6, 0.0 ) );
         vec3 bfRight = vec3( bfDir.y, 0.0, -bfDir.x );
         // .tm azimuth: atan2( x, z_tm ), with z_tm = -z.
         float bfAz = atan( bfDir.x, -bfDir.y );
         // Frame f is the camera at azimuth 45 f (scored against the tree's own
         // geometry, 2026-09-23); between two the engine blends the neighbours.
         float bfF = mod( bfAz / ${EIGHTH_TURN.toFixed(8)}, ${frames.toFixed(1)} );
         float bfF0 = floor( bfF );
         vBfFrameW = bfF - bfF0;
         #include <uv_vertex>
         float bfU = vMapUv.x;
         vMapUv.x = ( bfU + bfF0 ) / ${frames.toFixed(1)};
         vBfU1 = ( bfU + mod( bfF0 + 1.0, ${frames.toFixed(1)} ) ) / ${frames.toFixed(1)};`)
      .replace('#include <begin_vertex>',
        'vec3 transformed = bfRight * position.x + vec3( 0.0, position.y, 0.0 );');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vBfFrameW;\nvarying float vBfU1;\nvoid main() {')
      .replace('#include <map_fragment>',
        `vec4 bfTexA = texture2D( map, vMapUv );
         vec4 bfTexB = texture2D( map, vec2( vBfU1, vMapUv.y ) );
         diffuseColor *= mix( bfTexA, bfTexB, vBfFrameW );`);
  };
  return material;
}

/** One instanced card per tree kind, under the level's root, for `syncBatch`. */
function buildBatches(root, trees, geometries, materials) {
  const byEntry = new Map();
  for (const tree of trees) {
    let list = byEntry.get(tree.entry);
    if (!list) byEntry.set(tree.entry, list = []);
    list.push(tree);
  }
  root.updateMatrixWorld?.(true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const batches = [];
  // WebGPU: r169 binds an instanced mesh's matrices as one uniform buffer up to 1000 (64 KB), so a kind past that is
  // drawn in several batches (Battle of the Bulge's largest kind is 695).
  const lists = [];
  for (const [entry, list] of byEntry) {
    for (let i = 0; i < list.length; i += GPU ? 1000 : list.length) lists.push([entry, list.slice(i, i + (GPU ? 1000 : list.length))]);
  }
  for (const [entry, list] of lists) {
    const base = materials.get(entry);
    const geometry = geometries.get(entry);
    if (!base || !geometry || list.length < 2) continue;
    const material = base.clone();
    material.onBeforeCompile = base.onBeforeCompile;
    material.customProgramCacheKey = base.customProgramCacheKey;
    material.opacity = 1;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    // WebGPU: a card material that reads each instance's matrix itself (tree-foliage-tsl.js).
    if (GPU) mesh.material = createImpostorNode(base.userData.impostor.texture, base.userData.impostor.frames, EIGHTH_TURN, CARD_ALPHA_TEST, mesh);
    mesh.name = 'tree cards';
    mesh.userData.treeImpostor = true;
    mesh.count = 0;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    // Drawn just after the sea (-1) and before every other see-through
    // thing, as the far cards sorted by distance mostly were.
    mesh.renderOrder = -0.5;
    mesh.layers.mask = list[0].impostor.layers.mask;
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    batches.push({ mesh, trees: list, inverse });
  }
  return batches;
}

function loadManifest(mapsBase, bust) {
  let pending = manifestByBase.get(mapsBase);
  if (!pending) {
    pending = fetch(`${mapsBase}/_shared/trees.json${bust()}`)
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(doc => {
        const byName = new Map();
        for (const [name, entry] of Object.entries(doc?.trees || {})) {
          if (entry?.file && entry.distance > 0 && entry.bounds?.length === 6) {
            byName.set(name.toLowerCase(), entry);
          }
        }
        return byName;
      });
    manifestByBase.set(mapsBase, pending);
  }
  return pending;
}

function loadStrip(url, texLoader, maxAnisotropy) {
  let tex = textureByUrl.get(url);
  if (!tex) {
    tex = texLoader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = maxAnisotropy || 1;
    textureByUrl.set(url, tex);
  }
  return tex;
}

/** Clone of a tree material for a tree inside its blend band: the same
 *  program (the patch and its cache key are carried over by hand, as
 *  `Material.clone` drops both), its own opacity. */
function bandClone(material) {
  const clone = material.clone();
  clone.onBeforeCompile = material.onBeforeCompile;
  clone.customProgramCacheKey = material.customProgramCacheKey;
  clone.userData = material.userData;
  // static-batch.js: the merge a part belongs to is its own material's, which it wears again past the band.
  // Not enumerable: three.js walks a material's own fields for shader nodes, found the other material's through this one
  // and built every fading tree a shader of its own as it first came near (25 ms each).
  Object.defineProperty(clone, 'bfBandOf', { value: material });
  return clone;
}

/** Local mod (map.html `warmLateFx`): one hidden mesh a tree material in its fading clone, for the level's warm-up. */
export function warmTreeBands(scene) {
  const group = new THREE.Group(), done = new Set();
  for (const tree of scene.userData.treeFoliage?.state?.trees ?? []) for (const mesh of tree.near) for (const m of [mesh.material].flat()) {
    if (!m || m.bfBandOf || done.has(m)) continue;
    done.add(m);
    const clone = bandClone(m);
    clone.transparent = true;
    group.add(new THREE.Mesh(mesh.geometry, clone));
  }
  return group;
}

function setGeometryOpacity(tree, opacity) {
  if (opacity >= 1) {
    if (!tree.originals) return;
    for (const [mesh, original] of tree.originals) mesh.material = original;
    tree.originals = null;
    // Local mod (TREE_DEPTH): solid again, the leaves write their depth again.
    for (const d of tree.depth ?? []) d.visible = true;
    return;
  }
  // Fading out, the leaves must not hide the card coming in behind them.
  for (const d of tree.depth ?? []) d.visible = false;
  if (!tree.originals) {
    tree.originals = new Map();
    tree.bandMaterials = tree.bandMaterials || new Map();
    for (const mesh of tree.near) {
      const original = mesh.material;
      tree.originals.set(mesh, original);
      const swap = m => {
        let c = tree.bandMaterials.get(m);
        if (!c) { c = bandClone(m); tree.bandMaterials.set(m, c); }
        return c;
      };
      mesh.material = Array.isArray(original) ? original.map(swap) : swap(original);
    }
  }
  for (const c of tree.bandMaterials.values()) {
    c.transparent = true;
    c.opacity = opacity;
  }
}

const camPos = new THREE.Vector3();
const spriteNodes = new WeakMap();
/** The band's depth once the scale has moved it out, as a share of the
 *  retail band's metres: 10 m for a 50 m tree, where it is a few pixels
 *  tall. Each tree inside it draws whole on its own and its card besides. */
const BAND_SCALED = 0.4;

function installHook(scene, state) {
  if (scene.userData.treeFoliage) {
    scene.userData.treeFoliage.state = state;
    return;
  }
  const hook = { state };
  scene.userData.treeFoliage = hook;
  const previous = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sceneArg, camera, target) {
    if (typeof previous === 'function') previous.call(this, renderer, sceneArg, camera, target);
    const trees = hook.state?.trees;
    if (!trees?.length) return;
    // Only the eye's own pass swaps. WebGPU runs this hook for every render: the sun shadow (an orthographic camera
    // ~450 m up), the water reflection (a mirrored eye under the sea) and the late effects (the world hidden, which
    // un-batched every far card). Swapping in each flipped the palms between geometry and card and rebuilt the far
    // batches twice a frame; the other passes now keep the eye's swap.
    if (camera.isOrthographicCamera || camera.userData.treeSwap === false || !shownTree(hook.state.root)) return;
    camPos.setFromMatrixPosition(camera.matrixWorld);
    const inv = 1 / distanceScale;
    // Small shrubs cost several draws apiece in the blend band. At the
    // normal lens, let their instanced cards take over at half the range.
    // Keep full detail for magnified views and steep angles from above.
    const shrubScale = Math.max(1, 2 / Math.max(1, fovModifier(camera.fov, camera.zoom)));
    for (const tree of trees) {
      const e = tree.group.matrixWorld.elements;
      const dx = e[12] - camPos.x, dy = e[13] - camPos.y, dz = e[14] - camPos.z;
      // The distance against the band at the page's scale, as the band over it.
      const flat2 = dx * dx + dz * dz;
      let d = Math.sqrt(flat2 + dy * dy) * inv;
      if (tree.shrub && shrubScale > 1) {
        const angle = Math.min(1, Math.abs(dy) / Math.sqrt(flat2 + 1));
        d *= 1 + (shrubScale - 1) * (1 - angle);
      }
      // 1 this side of the band, 0 past it, the fade between. Local mod
      // (features/bot-fight-performance, 2026-12-21): the scale moves the
      // band out but keeps it the retail band's depth in metres. Scaled with
      // it (TREE_RANGE 6), Gavutu's band ran 112-225 m across the whole
      // island: 300 trees each drawn whole, on its own cloned materials, and
      // its own card, about 900 draws.
      const fadeStart = tree.fadeEnd - (tree.fadeEnd - tree.fadeStart) * (inv < 1 ? inv * BAND_SCALED : 1);
      const fade = d <= fadeStart ? 1
        : d >= tree.fadeEnd ? 0
        : 1 - (d - fadeStart) / (tree.fadeEnd - fadeStart);
      if (fade === tree.fade) continue;
      tree.fade = fade;
      const nearOn = fade > 0;
      for (const mesh of tree.near) touchStatic(mesh);
      for (const mesh of tree.depth ?? []) touchStatic(mesh);
      if (nearOn !== tree.nearOn) {
        tree.nearOn = nearOn;
        for (const mesh of tree.near) mesh.visible = nearOn;
      }
      // Inside the band the engine blends the geometry out as the card comes
      // in (alpha cos / sin, TFACTOR alpha on the geometry); here the band's
      // trees swap to cloned materials carrying the geometry's opacity.
      setGeometryOpacity(tree, fade > 0 && fade < 1 ? Math.cos(Math.PI / 2 * (1 - fade)) : 1);
      tree.impostor.visible = fade < 1;
      if (fade < 1) setCardOpacity(tree.impostor.material, Math.sin(Math.PI / 2 * (1 - fade)));
    }
    for (const batch of hook.state.batches ?? []) syncBatch(batch);
  };
}

/** Local mod (viewer-4x, 60 fps): every tree of one kind that shows only its
 *  solid card is drawn in ONE instanced draw (`batch.mesh`), not one draw a
 *  tree; a tree inside the blend band keeps its own card, whose opacity is
 *  its own. Wake drew 394 cards a frame, one call each. `?treebatch=0`
 *  draws them one by one again. */
export const TREE_BATCH = {
  on: (typeof location === 'undefined' || new URLSearchParams(location.search).get('treebatch') !== '0'),
};
const _inst = new THREE.Matrix4();

/** Drawn as far as its own and its ancestors' flags go (the page's distance
 *  cull of statics hides the tree node itself). */
function shownTree(node) {
  for (let n = node; n; n = n.parent) {
    if (!n.visible) return false;
    if (n.isScene) return true;
  }
  return false;
}

function syncBatch(batch) {
  let changed = false;
  for (const tree of batch.trees) {
    const want = TREE_BATCH.on && tree.fade === 0 && shownTree(tree.group);
    if (want !== tree.batched) { tree.batched = want; changed = true; }
    if (want) tree.impostor.visible = false;
    else tree.impostor.visible = tree.fade < 1;
  }
  if (!changed) return;
  const mesh = batch.mesh;
  let n = 0;
  for (const tree of batch.trees) {
    if (!tree.batched) continue;
    _inst.multiplyMatrices(batch.inverse, tree.impostor.matrixWorld);
    mesh.setMatrixAt(n++, _inst);
  }
  mesh.count = n;
  mesh.visible = n > 0;
  mesh.instanceMatrix.clearUpdateRanges?.();
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.userData.treeInstances) mesh.userData.treeInstances.needsUpdate = true; // WebGPU's own read of the matrices
  // The frustum test on the drawn cards' union (InstancedMesh.boundingSphere).
  if (n > 0) mesh.computeBoundingSphere();
}

/** A layer no camera of the page enables: what `renderer.drawTrees 0` puts a
 *  tree's parts and card on, so the per-frame swap above, which writes
 *  `visible`, cannot bring them back. */
export const TREES_HIDDEN_LAYER = 30;

/**
 * `renderer.drawTrees` (access 4): every TreeMesh under `root` drawn or not,
 * its trunk, branches, sprites and far card alike. Returns how many meshes it
 * moved.
 */
export function setTreesDrawn(root, on) {
  let n = 0;
  root?.traverse?.(obj => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const part = obj.userData?.treeImpostor || mats.some(m => m && TREE_PART.test(m.name || ''));
    if (!part) return;
    if (on) {
      if (obj.userData.treeLayersMask === undefined) return;
      obj.layers.mask = obj.userData.treeLayersMask;
      delete obj.userData.treeLayersMask;
    } else {
      if (obj.userData.treeLayersMask === undefined) obj.userData.treeLayersMask = obj.layers.mask;
      obj.layers.set(TREES_HIDDEN_LAYER);
    }
    n++;
  });
  return n;
}

/** The tree group a part mesh hangs off, and its geometry template name. */
function treeOf(mesh) {
  const group = mesh.parent;
  if (!group) return null;
  const name = group.userData?.geometry
    || group.userData?.control
    || (group.name || '').replace(/_\d+$/, '');
  return { group, name: String(name || '').toLowerCase() };
}

/**
 * Bind every TreeMesh under `root`: sprite cards face the camera from here,
 * and once the mod's strip manifest arrives each tree with a billboard gets
 * its far card. Call after the material passes (`bindDynamicShading` and the
 * lightmap bind rebuild materials, and a rebuilt material has no patch) and
 * after `indexScene` has frozen the statics; the impostor computes its own
 * world matrix once, as a frozen child would never get one.
 */
export function bindTreeFoliage(root, { scene, mapsBase, bust = () => '', texLoader, maxAnisotropy = 1 }) {
  const state = { trees: [], shrubs: new Map(), root, generation: (scene.userData.treeFoliage?.state?.generation || 0) + 1 };
  installHook(scene, state);
  const groups = new Map();
  let sprites = 0;
  const depthCache = new Map();
  root.traverse(obj => {
    if (obj.userData?.treeDepth) return;
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const part = mats.find(m => m && TREE_PART.test(m.name || ''));
    if (!part) return;
    // A single-primitive glTF node is itself the mesh. A multipart
    // plant stores its template and transform on the parent instead.
    const source = obj.userData.geometry ? obj : obj.parent;
    const species = source?.userData.geometry;
    if (species && /bush|shrub|jungle_plant|monstrea|fern/i.test(species)) {
      let plant = state.shrubs.get(species);
      if (!plant) state.shrubs.set(species, plant = { source, parts: [] });
      if (plant.source === source) plant.parts.push(obj);
    }
    const tree = treeOf(obj);
    if (!tree) return;
    let rec = groups.get(tree.group);
    if (!rec) {
      rec = { group: tree.group, name: tree.name, near: [], depth: [] };
      groups.set(tree.group, rec);
    }
    rec.near.push(obj);
    for (const m of mats) {
      if (!m) continue;
      if (BRANCH_MATERIAL.test(m.name || '')) softenCard(m);
      else if (TRUNK_MATERIAL.test(m.name || '')) opaqueTrunk(m);
      if (!SPRITE_MATERIAL.test(m.name || '')) continue;
      if (attachSpriteAttributes(obj.geometry)) {
        if (!GPU) patchSpriteMaterial(m);
        else if (!m.userData?.treeSprite) {
          let node = spriteNodes.get(m);
          if (!node) spriteNodes.set(m, node = createSpriteNode(m, { ...LEAF_SHARP, boost: LEAF_MIP_BOOST, solid: TREE_DEPTH.on ? TREE_DEPTH.alpha : undefined }));
          obj.material = Array.isArray(obj.material) ? obj.material.map(x => (x === m ? node : x)) : node;
        }
        sprites++;
      }
    }
    // Local mod (TREE_DEPTH): after the patches above, so the copy carries them.
    if (TREE_DEPTH.on) {
      const depth = addDepthChild(obj, depthCache);
      if (depth) rec.depth.push(depth);
    }
  });
  if (!groups.size) return Promise.resolve({ trees: 0, sprites: 0, impostors: 0 });

  return loadManifest(mapsBase, bust).then(manifest => {
    // A later level bound the scene while the manifest was in flight.
    if (scene.userData.treeFoliage?.state !== state) return { trees: groups.size, sprites, impostors: 0 };
    const geometries = new Map();
    const materials = new Map();
    let impostors = 0;
    for (const rec of groups.values()) {
      const entry = manifest.get(rec.name);
      if (!entry) continue;
      let geometry = geometries.get(entry);
      if (!geometry) { geometry = impostorGeometry(entry); geometries.set(entry, geometry); }
      let material = materials.get(entry);
      if (!material) {
        const tex = loadStrip(`${mapsBase}/_shared/${entry.file}${bust()}`, texLoader, maxAnisotropy);
        material = impostorMaterial(tex, entry.frames || 8);
        materials.set(entry, material);
      }
      // The tree's own card material: `Material.clone` keeps the map and
      // flags but drops `onBeforeCompile` and the cache key, so both are
      // carried across by hand.
      const cardMaterial = material.clone();
      // Material.clone serializes userData. Keep the actual strip texture
      // for the grass batches instead of its JSON descriptor.
      if (GPU) cardMaterial.userData.impostor = material.userData.impostor;
      cardMaterial.onBeforeCompile = material.onBeforeCompile;
      cardMaterial.customProgramCacheKey = material.customProgramCacheKey;
      const impostor = new THREE.Mesh(geometry, cardMaterial);
      impostor.name = `${rec.group.name} billboard`;
      impostor.userData.treeImpostor = true;
      impostor.visible = false;
      impostor.matrixAutoUpdate = false;
      rec.group.add(impostor);
      // Statics are frozen by now (no automatic world-matrix walk reaches a
      // new child), so the card's world matrix is composed here, once.
      impostor.updateMatrixWorld(true);
      state.trees.push({
        group: rec.group, near: rec.near, depth: rec.depth, impostor, fade: 1, nearOn: true, entry, batched: false,
        // TreeRenderer 0x0064dd10: the blend band is [D - F, D) with F = D / 2.
        shrub: entry.bounds[4] - entry.bounds[1] <= 2.5,
        fadeStart: entry.distance * (1 - FADE_SPAN),
        fadeEnd: entry.distance,
      });
      impostors++;
    }
    if (TREE_BATCH.on) state.batches = buildBatches(root, state.trees, geometries, materials);
    return { trees: groups.size, sprites, impostors };
  });
}


// Reuse the level's actual near meshes. Exclude sprite-only canopies and
// tall or narrow saplings. Each species shares placements across its parts.
export function shrubBatches(scene, limit) {
  const plants = [];
  for (const [name, {parts}] of scene.userData.treeFoliage.state.shrubs) {
    const box = new THREE.Box3();
    if (parts.some(part => {
      const g = part.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(g.boundingBox);
      return Array.isArray(part.material) || !/^(branch|trunk)_/.test(part.material.name);
    })) continue;
    const {x, y, z} = box.getSize(new THREE.Vector3());
    if (y < 0.25 || y > 2.5 || Math.min(x,z) < 0.65 * y) continue;
    plants.push({name, parts, width: Math.min(x,z)});
  }
  return plants.sort((a,b) => b.width - a.width).slice(0,3).map(({name,parts}) =>
    parts.map(part => {
      const material = bandClone(part.material);
      material.opacity = 1;
      material.transparent = false;
      material.depthWrite = true;
      if (BRANCH_MATERIAL.test(material.name)) material.alphaTest = 0.42;
      const mesh = new THREE.InstancedMesh(part.geometry, material, limit);
      mesh.name = 'Grass shrubs ' + name;
      mesh.userData.effect = true;
      mesh.count = 0;
      mesh.frustumCulled = false;
      return mesh;
    }));
}
