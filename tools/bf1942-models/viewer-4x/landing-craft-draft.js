// Local mod (features/bot-boats-and-beaching, the owner 2026-12-14: "lower the landing boats more into the water ...
// the waves shouldn't clip into the standing deck"). Most of the cork-like ride was a page bug, fixed in
// vehicle-detail.js: the far rung's copy of the hull doubled her floats. At retail's own law an LCVP's keel is 1.0 m
// under (her hold floor 0.5 to 0.9 m under the waterline) and a Daihatsu's 0.6 m. INVENTION: the Daihatsu rides
// `deeper` lower still; the real craft drew about 0.9 m.
//
//  * `sinkLandingCraft` weakens a landing craft's float lift so it settles `CRAFT_DRAFT.deeper` m lower. The page's
//    placement (`equilibriumRootY`) and the ship law (`ship.js`, its floats read off the same nodes) both read the
//    lift, so they agree on the new draft.
//  * Sunk that far, an LCVP's hold floor is under the waterline. `DRY_HULLS` hands the sea shader
//    (water-look-tsl.js) the waterline footprint of each landing craft afloat near the camera, and the sea draws
//    nothing there, so the hold is dry from every side, the riders' view included.
import * as THREE from './vendor/three.module.js';
import { equilibriumRootY, floatNodesOf } from './body-float.js';
import { LANDING_CRAFT_RE } from './doctrine-landing.js';

export const CRAFT_DRAFT = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('craftDraft') !== '0',
  /** Metres lower than retail's float, by template. */
  deeper: { lcvp: 0, daihatsu: 0.25 },
  /** The footprint is the box of the hull's mesh at her waterline in x/z, inset this far, so her own sides hide the
   *  cut's edge. */
  inset: 0.3,
  /** Metres either side of the waterline the footprint is measured over. */
  band: 0.35,
  /** How far a hull's root may be off its floating height and still count as afloat (a hung or beached craft cuts no
   *  hole in the sea). */
  afloat: 1.5,
  /** Hulls the shader takes (the nearest the camera first). */
  max: 8,
};

/** Whether `node` is a landing craft. */
export const isLandingCraft = node => LANDING_CRAFT_RE.test(String(node?.userData?.control ?? node?.name ?? ''));

/** The float lift scale that sinks `floats` `deeper` m, by bisection (support is linear in the lift). */
export function liftScaleFor(floats, deeper) {
  const y0 = equilibriumRootY(floats, 0);
  if (!Number.isFinite(y0)) return 1;
  const scaled = s => floats.map(f => ({ ...f, floatMinLift: f.floatMinLift * s, floatMaxLift: f.floatMaxLift * s }));
  let lo = 0.05, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = 0.5 * (lo + hi);
    const y = equilibriumRootY(scaled(mid), 0);
    if (Number.isFinite(y) && y > y0 - deeper) hi = mid; else lo = mid;
  }
  return hi;
}

/** Sinks a landing craft `CRAFT_DRAFT.deeper` m (its float nodes' lift scaled, once), and lists it for the sea's
 *  cut-out. Run before anything reads its floats. */
export function sinkLandingCraft(node) {
  if (!CRAFT_DRAFT.on || !isLandingCraft(node) || node.userData.craftDraft) return;
  const floats = floatNodesOf(node);
  if (!floats.length) return;
  const deeper = CRAFT_DRAFT.deeper[String(node.userData?.control ?? '').toLowerCase()] ?? 0;
  const s = deeper > 0 ? liftScaleFor(floats, deeper) : 1;
  for (const f of floats) {
    const p = f.node.userData.physics;
    if (p.floatMinLift != null) p.floatMinLift *= s;
    if (p.floatMaxLift != null) p.floatMaxLift *= s;
  }
  // The root's height afloat with water at 0, and the footprint, in the hull's own frame.
  const floatY = equilibriumRootY(floatNodesOf(node), 0);
  node.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const box = new THREE.Box3(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  node.traverse(o => {
    const pos = o.isMesh && o.geometry?.attributes?.position;
    if (!pos) return;
    for (let a = o; a && a !== node; a = a.parent) if (!a.visible) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    // At the waterline only (the root sits `floatY` over the water): the rudder and the propeller hang under it and
    // stick out past the stern, and a box round them showed the sky through the sea behind her.
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      if (Math.abs(v.y + floatY) <= CRAFT_DRAFT.band) box.expandByPoint(v);
    }
  });
  node.userData.craftDraft = { scale: s, floatY };
  if (box.isEmpty() || !Number.isFinite(floatY)) return;
  const k = CRAFT_DRAFT.inset;
  DRY_HULLS.list.push({
    node, floatY,
    centre: new THREE.Vector3((box.min.x + box.max.x) / 2, 0, (box.min.z + box.max.z) / 2),
    half: [Math.max(0, (box.max.x - box.min.x) / 2 - k), Math.max(0, (box.max.z - box.min.z) / 2 - k)],
  });
}

/** The landing craft of the level loaded (`list`), and what the sea shader reads each frame (`slots`: per hull a
 *  centre and axis `[cx, cz, ax, az]` and half sizes `[halfAcross, halfAlong, on, 0]`, world metres). */
export const DRY_HULLS = { list: [], slots: [], waterLevel: NaN };
for (let i = 0; i < CRAFT_DRAFT.max; i++) DRY_HULLS.slots.push([new THREE.Vector4(), new THREE.Vector4()]);

/** A new level: forget the last one's craft. */
export function clearDryHulls(waterLevel = NaN) { DRY_HULLS.list.length = 0; DRY_HULLS.waterLevel = waterLevel; }

const _c = new THREE.Vector3(), _x = new THREE.Vector3();
/** Fills `DRY_HULLS.slots` for this frame: the afloat craft nearest `camera`. */
export function updateDryHulls(camera, waterLevel) {
  const near = [];
  if (Number.isFinite(waterLevel)) {
    const cam = camera?.getWorldPosition?.(_c) ?? null;
    for (const h of DRY_HULLS.list) {
      const n = h.node;
      if (!n.parent || !n.visible) continue;
      const e = n.matrixWorld.elements;
      if (Math.abs(e[13] - (waterLevel + h.floatY)) > CRAFT_DRAFT.afloat) continue;
      const d = cam ? Math.hypot(e[12] - cam.x, e[14] - cam.z) : 0;
      near.push([d, h]);
    }
    near.sort((a, b) => a[0] - b[0]);
  }
  for (let i = 0; i < DRY_HULLS.slots.length; i++) {
    const [a, b] = DRY_HULLS.slots[i];
    const h = near[i]?.[1];
    if (!h) { b.set(0, 0, 0, 0); continue; }
    const e = h.node.matrixWorld.elements;
    _x.set(e[0], e[1], e[2]);   // the hull's x axis in the world: across her beam
    const len = Math.hypot(_x.x, _x.z) || 1;
    _c.copy(h.centre).applyMatrix4(h.node.matrixWorld);
    a.set(_c.x, _c.z, _x.x / len, _x.z / len);
    b.set(h.half[0], h.half[1], 1, 0);
  }
}
