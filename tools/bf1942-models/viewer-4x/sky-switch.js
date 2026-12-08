// Local mod (the whole module, INVENTION): another level's sky, live, in the
// sun tuner (`?suntune=1`, gfx-lab.js). The owner, 2026-11-14: "suntune=1
// setting quickly change skybox maybe? Might be cool to try".
//
// Every vanilla, Road to Rome and Secret Weapons level draws its sky as one
// SkyBox mesh in its `scene.glb` (`userData.kind === 'sky'`, level-sky.js
// `setupSky`): a box of six quads, one texture a face, its rotation baked into
// the vertices. The faces' textures are files of their own in the shared
// texture store (`textures/xx/<hash>.webp`), but the quads' corners and UVs
// sit in the glb's binary chunk, so a pick fetches that level's glb (one
// download, usually already in the browser's cache from playing it), reads
// the sky node's six primitives out of it by hand (nothing else in the file
// is decoded) and loads the six faces. It is drawn as the level's own is: an
// unlit box about the camera at the far plane, without fog or depth writes,
// lowered by that sky's own height offset. The level's sky mesh (and its
// cloud layer, which belongs to it) is hidden meanwhile and shown again by
// "Level's own"; a new level puts its own back. Only the picked sky is kept;
// the one before it is freed (2048 px faces are about 130 MB of GPU memory a
// sky).
//
// The level's light, sun and fog stay the level's unless "Use this sky's
// light and fog" is ticked: then the picked sky's level lends its tuned row
// (its sun, light, ground fog and shafts) and its own fog colour and range
// (`ctx.onLight`, gfx-lab.js `borrowLight`). The owner, 2026-11-14: "have a
// toggle to enable that specific suntune data for that specific skybox you
// selected". The box is kept per browser.

import * as THREE from './vendor/three.module.js';
import { VANILLA } from './mods.js';
import { CUSTOM_SKIES, levelCustomSky, turnedSun } from './custom-skies.js';

// Local mod (custom-skies.js, 2026-11-17): the photographed skies are in the
// list too ("Photo skies", value `custom:<id>`), drawn by level-sky.js
// `useCustomSky` as the background cube. Their light is their photo's sun.
// A level whose own sky is one of them (El Alamein) lists its original sky.
const CUSTOM = 'custom:';

/** The trees offered, by their maps.json; the page's own tree is added when
 *  it is none of these. */
const TREES = [
  { label: 'Battlefield 1942', base: VANILLA.paths.maps },
  { label: 'Road to Rome', base: `${VANILLA.paths.maps}/mods/xpack1` },
  { label: 'Secret Weapons', base: `${VANILLA.paths.maps}/mods/xpack2` },
];

const COMPONENTS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const NORMALISE = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const WRAP = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };

/** One accessor of a glb's binary chunk, as plain numbers. */
function readAccessor(json, bin, index) {
  const acc = json.accessors[index];
  const view = json.bufferViews[acc.bufferView];
  const Type = COMPONENTS[acc.componentType];
  const width = WIDTH[acc.type];
  const size = Type.BYTES_PER_ELEMENT;
  const stride = view.byteStride || width * size;
  const start = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Float32Array(acc.count * width);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const get = {
    5120: o => dv.getInt8(o), 5121: o => dv.getUint8(o), 5122: o => dv.getInt16(o, true),
    5123: o => dv.getUint16(o, true), 5125: o => dv.getUint32(o, true), 5126: o => dv.getFloat32(o, true),
  }[acc.componentType];
  const norm = acc.normalized ? NORMALISE[acc.componentType] : 0;
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < width; k++) {
      const v = get(start + i * stride + k * size);
      out[i * width + k] = norm ? Math.max(-1, v / norm) : v;
    }
  }
  return out;
}

/** The sky node of a glb, as six (or however many) primitives and its
 *  extras, without decoding the rest of the file. */
function skyOfGlb(buffer, url) {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen)));
  const binAt = 20 + jsonLen;
  const bin = new Uint8Array(buffer, binAt + 8, dv.getUint32(binAt, true));
  const node = json.nodes.find(n => n.extras?.kind === 'sky' && n.mesh !== undefined);
  if (!node) throw new Error('no sky in that level');
  const matrix = new THREE.Matrix4();
  if (node.matrix) matrix.fromArray(node.matrix);
  else {
    matrix.compose(
      new THREE.Vector3(...(node.translation || [0, 0, 0])),
      new THREE.Quaternion(...(node.rotation || [0, 0, 0, 1])),
      new THREE.Vector3(...(node.scale || [1, 1, 1])));
  }
  const parts = json.meshes[node.mesh].primitives.map(prim => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(readAccessor(json, bin, prim.attributes.POSITION), 3));
    if (prim.attributes.TEXCOORD_0 !== undefined) {
      geometry.setAttribute('uv', new THREE.BufferAttribute(readAccessor(json, bin, prim.attributes.TEXCOORD_0), 2));
    }
    if (prim.indices !== undefined) geometry.setIndex(Array.from(readAccessor(json, bin, prim.indices)));
    geometry.applyMatrix4(matrix);
    const mat = json.materials?.[prim.material];
    const tex = json.textures?.[mat?.pbrMetallicRoughness?.baseColorTexture?.index];
    const source = tex?.source ?? tex?.extensions?.EXT_texture_webp?.source;
    const uri = json.images?.[source]?.uri;
    const sampler = json.samplers?.[tex?.sampler] || {};
    return { geometry, image: uri ? new URL(uri, url).href : null, sampler };
  });
  return { parts, halfExtent: node.extras.halfExtent || 2000, heightOffset: node.extras.heightOffset || 0 };
}

/**
 * Built by the sun tuner. `ctx`: `scene`, and `page` with `extras`,
 * `levelSky` (level-sky.js's object) and `mapsBase` read live.
 */
export function createSkySwitch(ctx) {
  const { scene, page, onLight } = ctx;
  const LIGHT_KEY = 'bf42.skySwitch.light';
  let useLight = false;
  try { useLight = localStorage.getItem(LIGHT_KEY) === '1'; } catch { /* private window */ }
  let borrowed = null;   // the sky whose light is on, by its key
  let lightToken = 0;
  /** The picked sky's level's light on (key), or this level's back (null). */
  async function lendLight(key) {
    const mine = ++lightToken;
    if (!key || !useLight) {
      if (borrowed) { borrowed = null; onLight?.(null); }
      return;
    }
    if (key.startsWith(CUSTOM)) {
      // A photo sky lends its sun alone (custom-skies.js `sun`).
      const sun = turnedSun(CUSTOM_SKIES[key.slice(CUSTOM.length)]?.sun, page.levelSky?.skyYaw ?? 0);
      borrowed = sun ? key : null;
      onLight?.(sun ? { customSun: sun } : null);
      return;
    }
    try {
      const url = new URL(key.replace(/[^/]+$/, 'scene.json'), location.href).href;
      const other = await fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
      if (mine !== lightToken) return;
      borrowed = key;
      onLight?.(other);
    } catch (err) {
      if (mine === lightToken) say(`its light: ${err.message}`);
    }
  }
  const loader = new THREE.TextureLoader();
  let shown = null;      // { key, group, textures }
  let hidden = null;     // what was hidden: { root, rootVisible, cloud, cloudVisible }
  let levelOf = null;    // the level the pick was made on
  let token = 0;
  let select = null, status = null;
  let custom = null;     // the photo sky up in place of the level's, by id
  const say = text => { if (status) status.textContent = text; };

  // Local mod (the owner, 2026-11-23): the sky turned about the vertical
  // (level-sky.js `setSkyYaw`), -180..180 degrees on the slider; a new pick
  // starts it at 0.
  let yawInput = null, yawText = null;
  function setYaw(deg) {
    const d = Math.round(Number(deg) || 0);
    page.levelSky?.setSkyYaw?.(d);
    if (yawInput && Number(yawInput.value) !== d) yawInput.value = String(d);
    if (yawText) yawText.textContent = `${d}\u00b0`;
  }

  function restoreOwn() {
    token++;
    if (custom) { custom = null; page.levelSky?.useCustomSky?.(null); }
    if (shown) {
      scene.remove(shown.group);
      for (const m of shown.group.children) { m.geometry.dispose(); m.material.dispose(); }
      for (const t of shown.textures) t.dispose();
      shown = null;
    }
    if (hidden) {
      if (hidden.root) hidden.root.visible = hidden.rootVisible;
      if (hidden.cloud) hidden.cloud.visible = hidden.cloudVisible;
      hidden = null;
    }
    if (select) select.value = '';
    lendLight(null);
  }

  async function pick(key, label) {
    // A photo sky starts unturned; the level's own keeps its saved turn.
    setYaw(key ? 0 : (page.levelSky?.ownYaw ?? 0));
    if (!key) { restoreOwn(); say('the level\'s own sky'); return; }
    if (key.startsWith(CUSTOM)) return pickCustom(key, label);
    const mine = ++token;
    say(`loading ${label}...`);
    // A photo sky up goes first, so the level's sky mesh is back to hide.
    if (custom) {
      custom = null;
      await page.levelSky?.useCustomSky?.(null);
      if (mine !== token) return;
    }
    const url = new URL(key, location.href).href;
    let sky;
    try {
      const buffer = await fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); });
      sky = skyOfGlb(buffer, url);
    } catch (err) {
      if (mine === token) say(`${label}: ${err.message}`);
      return;
    }
    const textures = await Promise.all(sky.parts.map(p => p.image ? loader.loadAsync(p.image).then(t => {
      // As GLTFLoader hands a glTF texture over: unflipped, sRGB, the
      // sampler's wrap.
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = WRAP[p.sampler.wrapS] ?? THREE.RepeatWrapping;
      t.wrapT = WRAP[p.sampler.wrapT] ?? THREE.RepeatWrapping;
      t.needsUpdate = true;
      return t;
    }).catch(() => null) : null));
    if (mine !== token) {
      for (const t of textures) t?.dispose();
      for (const p of sky.parts) p.geometry.dispose();
      return;
    }
    const group = new THREE.Group();
    group.name = 'sky switch';
    group.userData = { halfExtent: sky.halfExtent, heightOffset: sky.heightOffset, key };
    sky.parts.forEach((p, i) => {
      const mesh = new THREE.Mesh(p.geometry, new THREE.MeshBasicMaterial({
        map: textures[i], color: textures[i] ? 0xffffff : 0x9db4c0,
        fog: false, depthWrite: false, side: THREE.DoubleSide,
      }));
      mesh.name = 'sky switch';
      mesh.frustumCulled = false;
      mesh.renderOrder = -100;
      group.add(mesh);
    });
    // The one before goes; the level's own is hidden once.
    const before = hidden;
    hidden = null;
    restoreOwnKeepToken();
    const ls = page.levelSky;
    hidden = before ?? {
      root: ls?.skyRoot ?? null, rootVisible: ls?.skyRoot?.visible ?? false,
      cloud: ls?.cloudMesh ?? null, cloudVisible: ls?.cloudMesh?.visible ?? false,
    };
    if (hidden.root) hidden.root.visible = false;
    if (hidden.cloud) hidden.cloud.visible = false;
    scene.add(group);
    shown = { key, group, textures: textures.filter(Boolean) };
    levelOf = page.extras;
    if (select) select.value = key;
    lendLight(key);
    say(`${label} (${textures.filter(Boolean).length} faces${textures[0]?.image ? `, ${textures[0].image.width} px` : ''})`);
  }

  /** A photo sky (custom-skies.js) in place of the level's. */
  async function pickCustom(key, label) {
    const id = key.slice(CUSTOM.length);
    if (!CUSTOM_SKIES[id] || !page.levelSky?.useCustomSky) { say(`${label}: not available`); return; }
    const mine = ++token;
    say(`loading ${label}...`);
    // A level's sky picked before goes back first.
    restoreOwnKeepToken();
    if (hidden) {
      if (hidden.root) hidden.root.visible = hidden.rootVisible;
      if (hidden.cloud) hidden.cloud.visible = hidden.cloudVisible;
      hidden = null;
    }
    try {
      await page.levelSky.useCustomSky(id);
    } catch (err) {
      if (mine === token) say(`${label}: ${err.message}`);
      return;
    }
    if (mine !== token) return;
    custom = id;
    levelOf = page.extras;
    if (select) select.value = key;
    lendLight(key);
    say(`${label} (photo sky, 6 faces)`);
  }

  /** Frees the shown pick without touching the token or the hidden sky. */
  function restoreOwnKeepToken() {
    if (!shown) return;
    scene.remove(shown.group);
    for (const m of shown.group.children) { m.geometry.dispose(); m.material.dispose(); }
    for (const t of shown.textures) t.dispose();
    shown = null;
  }

  async function fillList() {
    const trees = [...TREES];
    const own = page.mapsBase;
    if (own && !trees.some(t => t.base === own)) trees.unshift({ label: 'This mod', base: own });
    const level = String(page.extras?.level ?? '').toLowerCase();
    const groups = await Promise.all(trees.map(t => fetch(`${t.base}/maps.json`)
      .then(r => (r.ok ? r.json() : []))
      .then(rows => ({ ...t, rows: (Array.isArray(rows) ? rows : []).filter(r => r?.glb) }))
      .catch(() => ({ ...t, rows: [] }))));
    if (!select) return;
    const keep = select.value;
    // A level whose own sky is a photo one keeps its original in the list.
    const photoOwn = !!levelCustomSky(level);
    const photos = Object.entries(CUSTOM_SKIES)
      .map(([id, s]) => `<option value="${CUSTOM}${id}">${s.label}</option>`).join('');
    select.innerHTML = `<option value="">Level's own${level ? ` (${page.extras.level})` : ''}</option>`
      + `<optgroup label="Photo skies">${photos}</optgroup>`
      + groups.filter(g => g.rows.length).map(g => `<optgroup label="${g.label}">${g.rows
        .filter(r => photoOwn || !(g.base === own && r.glb.split('/')[0].toLowerCase() === level))
        .map(r => {
          const mine = g.base === own && r.glb.split('/')[0].toLowerCase() === level;
          const name = (r.loading?.title || r.name || r.glb).replace(/_/g, ' ');
          return `<option value="${g.base}/${r.glb}">${name}${mine ? ' (original)' : ''}</option>`;
        }).join('')}</optgroup>`).join('');
    select.value = keep;
  }

  const sw = {
    /** Debug, for the test hook. */
    state() {
      return {
        picked: shown?.key ?? (custom ? CUSTOM + custom : null),
        custom,
        levelSkyHidden: !!hidden?.root && !hidden.root.visible,
        faces: shown?.group.children.length ?? 0,
        useLight, borrowed, yaw: page.levelSky?.skyYaw ?? 0,
        options: select ? select.options.length : 0,
      };
    },
    pick(key) {
      const opt = select && [...select.options].find(o => o.value === key);
      return pick(key, opt?.textContent ?? key);
    },
    restore() { restoreOwn(); say('the level\'s own sky'); },
    rotate(deg) { setYaw(deg); return page.levelSky?.skyYaw ?? 0; },
    mount(slot) {
      slot.style.cssText = 'margin:4px 0 8px;border-top:1px solid rgba(255,208,64,0.3);padding-top:6px';
      slot.innerHTML = `
        <div style="color:#ffd040;margin-bottom:2px">SKY</div>
        <select data-sky style="width:100%;font:inherit"><option value="">Level's own</option></select>
        <label style="display:flex;gap:6px;align-items:center;margin-top:3px">Rotate
          <input type="range" data-sky-yaw min="-180" max="180" step="1" value="0" style="flex:1">
          <span data-sky-yaw-val style="min-width:3.2em;text-align:right">0&deg;</span></label>
        <label style="display:block;margin-top:3px"><input type="checkbox" data-sky-light> Use this sky's light and fog</label>
        <div style="display:flex;gap:4px;margin-top:4px">
          <button data-sky-back style="flex:1">Level's own sky</button>
        </div>
        <div data-sky-msg style="opacity:0.8;min-height:1.3em;margin-top:2px"></div>`;
      select = slot.querySelector('[data-sky]');
      yawInput = slot.querySelector('[data-sky-yaw]');
      yawText = slot.querySelector('[data-sky-yaw-val]');
      yawInput.addEventListener('input', () => {
        setYaw(Number(yawInput.value));
        const key = shown?.key ?? (custom ? CUSTOM + custom : null);
        say(`${select.selectedOptions[0]?.textContent ?? 'sky'}, rotated ${Math.round(Number(yawInput.value))}\u00b0`);
        // A photo sky's light turns with it.
        if (borrowed && key?.startsWith(CUSTOM)) lendLight(key);
      });
      status = slot.querySelector('[data-sky-msg]');
      const box = slot.querySelector('[data-sky-light]');
      box.checked = useLight;
      box.addEventListener('change', () => {
        useLight = box.checked;
        try { localStorage.setItem(LIGHT_KEY, useLight ? '1' : '0'); } catch { /* private window */ }
        lendLight(shown?.key ?? null);
      });
      select.addEventListener('change', () => pick(select.value, select.selectedOptions[0]?.textContent ?? ''));
      slot.querySelector('[data-sky-back]').addEventListener('click', () => { setYaw(page.levelSky?.ownYaw ?? 0); restoreOwn(); say('the level\'s own sky'); });
      fillList();
    },
    tick(camera) {
      // A new level brings its own sky back, and the list its name.
      if (page.extras !== levelOf) {
        // The new level's load put its own sky up (level-sky.js `loadSky`).
        custom = null;
        setYaw(page.levelSky?.ownYaw ?? 0);
        if (shown || hidden) restoreOwn();
        levelOf = page.extras;
        if (select && page.extras) fillList();
      }
      if (!shown) return;
      // Where level-sky.js `updateSky` puts the level's own: scaled to sit
      // inside the far plane, about the camera, lowered by its offset.
      const g = shown.group;
      const s = camera.far * 0.95 / (g.userData.halfExtent * 1.7320508);
      g.scale.setScalar(s);
      g.position.set(camera.position.x, camera.position.y - g.userData.heightOffset * s, camera.position.z);
    },
  };
  return sw;
}
