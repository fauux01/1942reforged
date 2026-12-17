// Local mod (blast-noise.js): the fireball's noise made off the main thread
// (about a second of work), sent back as its buffer.
import { blastNoiseData } from './blast-noise.js';

self.onmessage = e => {
  const data = blastNoiseData(e.data?.size ?? 96);
  self.postMessage(data, [data.buffer]);
};
