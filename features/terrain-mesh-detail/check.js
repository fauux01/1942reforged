// Paste into the console of map.html?map=<level>&mute=1 once the level has
// loaded (terrain-detail.js on). It prints what must hold: no road, water or
// out-of-map cell moved (all 9 fine points of each 4 m cell), no placed
// object's footprint moved, and every drawn 2 m vertex on the collider.
(() => {
  const st = window.__terrainDetail.TERRAIN_DETAIL.state; const N = st.dim + 1, s = st.spacing;
  const M = st.materials; const road = /road|water|reserved|paved|concrete|asphalt/i;
  let roadCells = 0, roadMoved = 0;
  for (let c = 0; c < M.dim * M.dim; c++) {
    if (!road.test(M.labels[M.ids[c]] || '')) continue; roadCells++;
    const ci = c % M.dim, cj = (c - ci) / M.dim, r = M.spacing / s;
    for (let j = cj * r; j <= (cj + 1) * r; j++) for (let i = ci * r; i <= (ci + 1) * r; i++) {
      if (i < st.dim && j < st.dim && st.delta[j * N + i] !== 0) roadMoved++;
    }
  }
  let fpMoved = 0;
  for (const [x0, x1, z0, z1] of st.footprints) {
    let mx = 0;
    for (let iz = Math.max(0, Math.floor(z0 / s)); iz <= Math.min(st.dim - 1, Math.ceil(z1 / s)); iz++)
      for (let ix = Math.max(0, Math.floor(x0 / s)); ix <= Math.min(st.dim - 1, Math.ceil(x1 / s)); ix++)
        mx = Math.max(mx, Math.abs(st.delta[iz * N + ix]));
    if (mx > 0) fpMoved++;
  }
  let drawOff = 0;
  for (const m of st.meshes) {
    const p = m.geometry.attributes.position, top = m.geometry.userData.skirtStart;
    for (let v = 0; v < top; v++) {
      const ix = Math.round(p.getX(v) / s) % st.dim, iz = Math.round(-p.getZ(v) / s) % st.dim;
      if (Math.abs(p.getY(v) - st.heights[iz * N + ix]) > 0.001) drawOff++;
    }
  }
  const out = { level: st.level, painted: +st.painted.toFixed(3), maxDelta: st.maxDelta, roadCells, roadMoved,
    footprints: st.footprints.length, fpMoved, drawOff };
  console.log('[terrain-detail check]', out, roadMoved || fpMoved || drawOff ? 'FAIL' : 'ok');
  return out;
})();
