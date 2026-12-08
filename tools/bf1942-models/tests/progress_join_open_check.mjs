// `viewer-4x/progress.js` `joinOpenFor`: the spawn screen stays shut from a
// load's start until its briefing is accepted (a class picked under the
// loading picture stood a soldier, and the briefing's CHOOSE YOUR CLASS then
// dropped him straight in). Run: node tests/progress_join_open_check.mjs
import assert from 'node:assert/strict';
import { joinOpenFor } from '../viewer-4x/progress.js';

assert.equal(joinOpenFor(undefined), true);   // no load has started
assert.equal(joinOpenFor('done'), true);      // briefing accepted
for (const s of ['busy', 'briefing', 'error']) assert.equal(joinOpenFor(s), false, s);
console.log('ok');
