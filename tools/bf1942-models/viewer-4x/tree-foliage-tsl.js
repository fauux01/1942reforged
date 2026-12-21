// Tree foliage on WebGPU (features/webgpu-renderer): tree-foliage.js's two
// onBeforeCompile patches as TSL node materials. The leaf sprite (camera-facing
// card re-built from its centre and half-size, 2x modulate in display space,
// mip-boosted and sharpened alpha) and the far impostor card (turns about the
// trunk, two strip frames blended), alone or many in one instanced draw (TREE_BATCH). The geometry's own parts (trunk,
// branch cards) need none and keep their plain materials. The post chain reads the same depth-only copy as WebGL (TREE_DEPTH).
import * as THREE from './vendor/three.module.js';

/** A view-space axis as an own uniform, not three's shared-render-group camera nodes. */
const camAxis = col => THREE.uniform(new THREE.Vector3())
  .onRenderUpdate(({ camera }, self) => { self.value.setFromMatrixColumn(camera.matrixWorld, col); });

/** The sprite material for `m` (a tree's `sprite_N` material). `leaf`:
 *  { sharp, cut, fade: [a, b], boost } from tree-foliage.js. */
export function createSpriteNode(m, leaf) {
  const {
    Fn, float, vec2, vec3, vec4, uniform, texture, attribute, uv, modelWorldMatrixInverse, modelScale,
    max, min, clamp, mix, smoothstep, step, log2, dot, dFdx, dFdy, fwidth, linearSRGBTosRGB, sRGBToLinearSRGB,
    MeshBasicNodeMaterial,
  } = THREE;
  const mat = new MeshBasicNodeMaterial({ side: m.side, transparent: true, depthWrite: false, alphaTest: 0.004 });
  mat.name = m.name;
  mat.userData = { ...m.userData, treeSprite: true };
  const right = camAxis(0), up = camAxis(1);
  const center = attribute('treeCenter', 'vec3'), offset = attribute('treeOffset', 'vec2');
  // The card is built in world space along the camera's axes, then taken back
  // to local space (positionNode keeps the standard transform and the node's scale).
  mat.positionNode = Fn(() => {
    const world = right.mul(offset.x.mul(modelScale.x)).add(up.mul(offset.y.mul(modelScale.y)));
    return center.add(modelWorldMatrixInverse.mul(vec4(world, 0)).xyz);
  })();
  // The map's size, for the mip level the alpha boost reads (the image may load after this is built).
  const size = uniform(new THREE.Vector2(256, 256)).onRenderUpdate((_, self) => {
    const img = m.map?.image;
    if (img?.width) self.value.set(img.width, img.height);
  });
  mat.colorNode = Fn(() => {
    const t = m.map ? texture(m.map) : vec4(1, 1, 1, 1);
    // MODULATE2X in display space.
    const rgb = sRGBToLinearSRGB(min(vec3(1), linearSRGBTosRGB(t.rgb).mul(2.0)));
    const px = uv().mul(size);
    const dx = dFdx(px), dy = dFdy(px);
    const mip = max(float(0), log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-8)).mul(0.5));
    const soft = clamp(t.a.mul(float(1).add(mip.mul(leaf.boost))), 0, 1);
    let a = soft;
    if (leaf.sharp) {
      const edge = clamp(t.a.sub(leaf.cut).div(max(fwidth(t.a), 1e-4)).add(0.5), 0, 1);
      a = mix(edge, soft, smoothstep(leaf.fade[0], leaf.fade[1], mip));
    }
    // Solid wherever the depth copy (TREE_DEPTH) says leaf: a half-clear leaf over depth it had
    // already claimed blended over the sky, not what was behind it (Jungle_tree15c, the owner 2026-12-19).
    if (leaf.solid !== undefined) a = max(a, step(float(leaf.solid), a));
    return vec4(rgb, a);
  })();
  return mat;
}

/** The far card: `texture` is the strip of `frames` views. `batch` (tree-foliage.js TREE_BATCH): the InstancedMesh
 *  drawing many such cards, each turned about its own trunk. */
export function createImpostorNode(tex, frames, eighthTurn, alphaTest, batch = null) {
  const {
    Fn, float, vec2, vec3, vec4, uniform, texture, uv, positionGeometry, modelWorldMatrixInverse,
    max, length, mix, floor, atan2, varying, MeshBasicNodeMaterial, dot, instancedBufferAttribute,
  } = THREE;
  const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, alphaTest });
  mat.name = 'tree impostor';
  // Own camera position (three's `cameraPosition` overruns the shared render group).
  const cam = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, self) => { self.value.setFromMatrixPosition(camera.matrixWorld); });
  // The camera in the card's own space; its bearing picks the frame.
  let local = modelWorldMatrixInverse.mul(vec4(cam, 1)).xyz;
  // Use the instance axes to choose the view. The WebGPU vertex pipeline
  // applies the instance matrix to the finished local card.
  if (batch) {
    const ib = new THREE.InstancedInterleavedBuffer(batch.instanceMatrix.array, 16, 1);
    batch.userData.treeInstances = ib;
    const c = [0, 8, 12].map(o => instancedBufferAttribute(ib, 'vec4', 16, o));
    const r = local.sub(c[2].xyz);
    local = vec3(dot(r, c[0].xyz).div(dot(c[0].xyz, c[0].xyz)), 0, dot(r, c[1].xyz).div(dot(c[1].xyz, c[1].xyz)));
  }
  const d0 = vec2(local.x.add(1e-6), local.z);
  const dir = d0.div(max(length(d0), 1e-6));
  // .tm azimuth: atan2(x, -z), one frame per eighth turn.
  const f = atan2(dir.x, dir.y.negate()).div(eighthTurn);
  const fw = f.sub(float(frames).mul(floor(f.div(frames))));
  const f0 = floor(fw);
  const card = vec3(dir.y, 0, dir.x.negate()).mul(positionGeometry.x).add(vec3(0, positionGeometry.y, 0));
  mat.positionNode = card;
  const vF0 = varying(f0, 'treeF0'), vW = varying(fw.sub(f0), 'treeW');
  mat.colorNode = Fn(() => {
    const u = uv().x, v = uv().y;
    const f1 = vF0.add(1);
    const next = f1.sub(float(frames).mul(float(f1.greaterThanEqual(frames))));
    const a = texture(tex, vec2(u.add(vF0).div(frames), v));
    const b = texture(tex, vec2(u.add(next).div(frames), v));
    return mix(a, b, vW);
  })();
  return mat;
}
