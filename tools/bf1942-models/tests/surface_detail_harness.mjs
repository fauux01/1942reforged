// OPTIONS > VIDEO's SURFACE DETAIL row (viewer-4x level-shading.js
// `setSurfaceDetail`): Off / Low / High map onto the three live strengths, and
// a URL knob for any of them keeps the look the link describes.
import { SURFACE_STRENGTHS as S, setSurfaceDetail } from
  '../viewer-4x/level-shading.js';

const read = () => ({ specular: S.specular.value, relief: S.relief.value,
  cavity: S.cavity.value });
const out = { did: setSurfaceDetail(0), off: read() };
setSurfaceDetail(1); out.low = read();
setSurfaceDetail(2); out.high = read();
setSurfaceDetail(9); out.clampedHigh = read();
setSurfaceDetail(-3); out.clampedOff = read();
console.log(JSON.stringify(out));
