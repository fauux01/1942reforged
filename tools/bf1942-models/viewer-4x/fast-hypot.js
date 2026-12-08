// Local mod (viewer-4x, 60 fps): `Math.hypot` without the garbage.
//
// V8's `Math.hypot` boxes its arguments on every call, and the bots, the
// bodies and the guns call it hundreds of thousands of times a second: it was
// 6 % of everything the page allocated in a fight (features/
// bot-fight-performance, "Garbage"), on top of being several times slower
// than the square root it stands for. This replaces it, for the page only,
// with the square root of the sum of squares for two to four arguments (every
// call the page makes). The original guards against overflow at 1e154, which
// a world 2 km across never reaches; an infinite argument still gives
// Infinity. Any other count goes to the original. `?fasthypot=0` keeps it.

const native = Math.hypot;
const on = typeof location === 'undefined'
  || new URLSearchParams(location.search).get('fasthypot') !== '0';

function fastHypot(a, b, c, d) {
  let s;
  switch (arguments.length) {
    case 2: s = Math.sqrt(a * a + b * b); break;
    case 3: s = Math.sqrt(a * a + b * b + c * c); break;
    case 4: s = Math.sqrt(a * a + b * b + c * c + d * d); break;
    default: return native.apply(Math, arguments);
  }
  // hypot(Infinity, NaN) is Infinity; the sum would be NaN.
  return s === s ? s : native.apply(Math, arguments);
}

if (on && Math.hypot === native) Math.hypot = fastHypot;
