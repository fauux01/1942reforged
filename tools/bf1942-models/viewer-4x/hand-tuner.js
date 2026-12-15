// Local mod: the Kit Inspector's hand tuner (`kits.html?handtune=1`,
// features/ppsh41). Sliders move the hold nodes `ppsh-hold.js` reads on the
// figure shown (the PPSh-41's, the M3's, the M1 Carbine's): each hand's
// palm, its turn, the elbow it swings toward and each finger's curl, live.
// "Copy" puts the result on the clipboard as JSON: for a carbine-style left
// hand `holdShift` and `handTurn` (the palm and turn sliders), otherwise the
// node's `pos` and `hand`; for the right `gripShift`, `gripTurn`, `index`;
// for both `elbow` and `fingers`. Each change rebuilds the
// hold from the clip (`releasePpsh`, `forgetHold`), so moves never pile up.

import * as THREE from './vendor/three.module.js';
import { releasePpsh, forgetHold } from './ppsh-hold.js';

const FINGERS = ['0', '1', '2', '3', '4'];
const NAMES = { 0: 'thumb', 1: 'index', 2: 'middle', 3: 'ring', 4: 'little' };
const AXES = ['x', 'y', 'z'];

function holdNodes(root) {
  let left = null, right = null;
  root?.traverse(o => {
    if (o.userData?.ppshHold === 'leftHand') left = o;
    if (o.userData?.ppshHold === 'rightHand') right = o;
  });
  return { left, right };
}

function bone(root, name) {
  return root.getObjectByName(name.replace(/ /g, '_')) || root.getObjectByName(name);
}

/** The node's values as the file has them, with every finger bone filled in
 *  (from the clip's own turn where the file names none). */
function snapshot(root, node, side) {
  const d = node.userData;
  const fingers = { ...(d.fingers ?? {}) };
  for (const f of FINGERS) for (const j of ['', '1', '2']) {
    const n = `Bip01 ${side} Finger${f}${j}`;
    if (!fingers[n]) { const b = bone(root, n); if (b) fingers[n] = b.quaternion.toArray(); }
  }
  return {
    pos: node.position.toArray(), hand: d.hand ? [...d.hand] : null,
    holdShift: d.holdShift ? [...d.holdShift] : null, handTurn: [...(d.handTurn ?? [0, 0, 0])],
    gripShift: [...(d.gripShift ?? [0, 0, 0])], gripTurn: [...(d.gripTurn ?? [0, 0, 0])],
    elbow: d.elbow ? [...d.elbow] : null, index: d.index ?? null, fingers,
  };
}

const r4 = v => +v.toFixed(4);

export function mountHandTuner({ getRoot, invalidate }) {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;right:12px;top:70px;z-index:50;width:300px;max-height:calc(100vh - 90px);'
    + 'overflow:auto;background:rgba(12,14,12,.92);color:#ddd;font:12px/1.35 ui-monospace,monospace;'
    + 'padding:10px 12px;border:1px solid #444;border-radius:6px';
  // Over the game (map.html), F2 frees the mouse for the sliders without the
  // menu Esc opens; a click on the game takes it back.
  addEventListener('keydown', e => {
    if (e.code !== 'F2' || !document.pointerLockElement) return;
    e.preventDefault(); e.stopPropagation();
    document.exitPointerLock();
  }, true);
  // Over the game (map.html): its keys and clicks stay out of the panel.
  for (const type of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'wheel', 'contextmenu']) {
    panel.addEventListener(type, e => e.stopPropagation());
  }
  document.body.appendChild(panel);

  const state = { root: null, nodes: null, base: null, side: 'left', d: null };
  const zero = () => ({ pos: [0, 0, 0], turn: [0, 0, 0], elbow: [0, 0, 0], curl: [0, 0, 0, 0, 0] });

  function apply() {
    const { root, nodes, base } = state;
    if (!root || !base) return;
    for (const side of ['left', 'right']) {
      const node = nodes[side], b = base[side], d = state.d[side];
      if (!node || !b) continue;
      const u = node.userData;
      if (side === 'left' && b.holdShift) {
        // A carbine-style hold: the clip's palm moved (`holdShift`) and its
        // hand turned about the palm (`handTurn`); the node's place is unused.
        u.holdShift = b.holdShift.map((v, i) => r4(v + d.pos[i]));
        const turn = b.handTurn.map((v, i) => +(v + d.turn[i]).toFixed(2));
        if (turn.some(v => v)) u.handTurn = turn; else delete u.handTurn;
      } else if (side === 'left') {
        node.position.fromArray(b.pos.map((v, i) => v + d.pos[i]));
        const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(...d.turn.map(v => v * Math.PI / 180), 'XYZ'));
        if (b.hand) u.hand = turn.multiply(new THREE.Quaternion().fromArray(b.hand)).toArray().map(r4);
      } else {
        u.gripShift = b.gripShift.map((v, i) => r4(v + d.pos[i]));
        u.gripTurn = b.gripTurn.map((v, i) => +(v + d.turn[i]).toFixed(2));
      }
      // The elbow point: from the file's, or from where the arm's elbow is
      // now (read once, before this pass is undone), so a first touch does
      // not throw the arm at the gun's origin. All zero: the file's again.
      if (!b.elbow && !b.elbowStart && d.elbow.some(v => v)) {
        const fore = bone(root, `Bip01 ${side === 'left' ? 'L' : 'R'} Forearm`);
        if (fore) b.elbowStart = node.parent.worldToLocal(fore.getWorldPosition(new THREE.Vector3())).toArray();
      }
      const elbow = b.elbow ?? b.elbowStart ?? [0, 0, 0];
      if (b.elbow || d.elbow.some(v => v)) u.elbow = elbow.map((v, i) => r4(v + d.elbow[i]));
      else delete u.elbow;
      const fingers = {};
      for (const [n, q] of Object.entries(b.fingers)) {
        const f = Number(n.match(/Finger(\d)/)[1]);
        const curl = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), d.curl[f] * Math.PI / 180);
        fingers[n] = new THREE.Quaternion().fromArray(q).multiply(curl).toArray().map(r4);
      }
      u.fingers = fingers;
    }
    releasePpsh(root);
    forgetHold(root);
    invalidate();
  }

  function slider(label, get, set, min, max, step) {
    const row = document.createElement('label');
    row.style.cssText = 'display:grid;grid-template-columns:62px 1fr 52px;gap:6px;align-items:center;margin:2px 0';
    const name = document.createElement('span'); name.textContent = label;
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min, max, step, value: get() });
    const out = document.createElement('span'); out.textContent = get();
    input.addEventListener('input', () => { set(+input.value); out.textContent = input.value; apply(); });
    row.append(name, input, out);
    return row;
  }

  function heading(text) {
    const h = document.createElement('div');
    h.textContent = text;
    h.style.cssText = 'margin:8px 0 2px;color:#c9b77a;text-transform:uppercase;letter-spacing:.06em';
    return h;
  }

  function render() {
    panel.textContent = '';
    const title = heading('Hand tuner');
    title.style.marginTop = '0';
    panel.append(title);
    if (!state.base) {
      panel.append('Show a kit whose gun has hold nodes (the Soviet medic\'s PPSh-41, the German assault\'s Panzerfaust).');
      return;
    }
    if (document.querySelector('canvas') && location.pathname.endsWith('map.html')) panel.append('F2 frees the mouse; click the game to look again.');
    const pick = document.createElement('div');
    for (const side of ['left', 'right']) {
      const b = document.createElement('button');
      b.textContent = side;
      b.disabled = !state.nodes[side];
      b.style.cssText = `margin-right:6px;padding:2px 10px;${state.side === side ? 'background:#c9b77a;color:#111' : ''}`;
      b.onclick = () => { state.side = side; render(); };
      pick.append(b);
    }
    panel.append(pick);
    const d = state.d[state.side];
    panel.append(heading('palm (m, gun frame: x right, y up, z back)'));
    AXES.forEach((a, i) => panel.append(slider(a, () => d.pos[i], v => { d.pos[i] = v; }, -0.06, 0.06, 0.001)));
    panel.append(heading('turn (degrees about the gun\'s axes)'));
    AXES.forEach((a, i) => panel.append(slider(a, () => d.turn[i], v => { d.turn[i] = v; }, -90, 90, 1)));
    panel.append(heading('elbow point (m)'));
    AXES.forEach((a, i) => panel.append(slider(a, () => d.elbow[i], v => { d.elbow[i] = v; }, -0.3, 0.3, 0.005)));
    panel.append(heading('finger curl (degrees)'));
    FINGERS.forEach((f, i) => panel.append(slider(NAMES[f], () => d.curl[i], v => { d.curl[i] = v; }, -60, 60, 1)));
    const bar = document.createElement('div');
    bar.style.marginTop = '10px';
    const copy = document.createElement('button');
    copy.textContent = 'Copy';
    copy.style.cssText = 'padding:3px 14px;margin-right:6px';
    const reset = document.createElement('button');
    reset.textContent = 'Reset';
    reset.style.padding = '3px 14px';
    const text = document.createElement('textarea');
    text.readOnly = true;
    text.style.cssText = 'display:none;width:100%;height:120px;margin-top:6px;font:10px ui-monospace,monospace';
    copy.onclick = async () => {
      const { left, right } = state.nodes;
      const out = {
        left: left ? { ...(left.userData.holdShift
          ? { holdShift: left.userData.holdShift, handTurn: left.userData.handTurn ?? null }
          : { pos: left.position.toArray().map(r4), hand: left.userData.hand ?? null }),
          elbow: left.userData.elbow ?? null, fingers: left.userData.fingers } : null,
        right: right ? { gripShift: right.userData.gripShift, gripTurn: right.userData.gripTurn,
          ...(right.userData.hand ? { hand: right.userData.hand } : {}),
          index: right.userData.index ?? null,
          elbow: right.userData.elbow ?? null, fingers: right.userData.fingers } : null,
      };
      text.value = JSON.stringify(out);
      text.style.display = 'block';
      text.select();
      try { await navigator.clipboard.writeText(text.value); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy'; }
      setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    };
    reset.onclick = () => { state.d = { left: zero(), right: zero() }; apply(); render(); };
    bar.append(copy, reset);
    panel.append(bar, text);
  }

  // A new figure (another kit, another stance's reload of the file): take its
  // nodes as they are as the base.
  (function watch() {
    const root = getRoot();
    if (root !== state.root) {
      state.root = root;
      state.nodes = holdNodes(root);
      const { left, right } = state.nodes;
      // The bones as the clip has them, not as the last hold pass left them
      // (the right index carries the pass's `index` lift).
      if (left || right) releasePpsh(root);
      state.base = left || right ? {
        left: left ? snapshot(root, left, 'L') : null,
        right: right ? snapshot(root, right, 'R') : null,
      } : null;
      state.d = { left: zero(), right: zero() };
      if (!left && right) state.side = 'right';
      render();
    }
    setTimeout(watch, 500);
  })();
}
