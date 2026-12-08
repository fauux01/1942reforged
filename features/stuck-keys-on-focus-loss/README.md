# Held keys are let go when the window loses focus

The owner, 2026-11-19, on Gazala: "for some reason [the Spitfire] wants to pitch down constantly, if I release any of the arrow keys it dips down and crashes into the ground". It could not be reproduced afterwards: "I was trying to record the screen using quicktime, maybe it was related to that?"

## What it was

`page-input.js` keeps the keys held in one set (`keys`): a keydown adds a key and its keyup removes it. A key held while the window loses focus never sends its keyup to the page. QuickTime's recording controls take the focus, and so do Cmd-Tab and another app. So the key stayed held until it was pressed and released again. Losing the pointer lock let go of the mouse buttons (`setFly(false)`, `releaseButtons`) but not the keys.

In a plane, the up arrow is the nose down (`c_PIPitch IDKey_ArrowUp IDKey_ArrowDown`: a stick pushed forward, as in retail). A stuck up arrow is a constant push down that no other key overrides: `slotValue` reads the first key of the pair before the second.

## Ruled out first

- **The flight model and data:** `aircraft.js` and the Spitfire's files are byte-identical to the old tree's, and the plane input code has not changed in weeks.
- **Hands-off flight** (Gazala, full throttle): the slow nose-up, nose-down swing of a plane left alone, the same in a BF109.
- **The keys:** a held arrow and its release work as designed; the plane keeps the attitude it had.
- **The mouse:** a burst of mouse travel and then a still mouse; the axis fell back to zero (`mouse-input.js` is a rate).

## The fix

`page-input.js`: on the window's `blur`, and on `visibilitychange` to hidden, every held key is let go (`keys`, `chatReleased`), and so is every mouse button (`releaseButtons`). Retail's DirectInput device is lost with the focus and reads nothing held when it comes back.

**Checked** (Berlin, `?shots`): the up arrow and W held, then a window `blur`, then nothing held. A key pressed after that, then a hidden tab, then nothing held. No console errors.
