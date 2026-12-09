# reforged-desktop-app

**Kind:** pipeline. **Status:** Windows v1.0.0 released 2026-12-08 (beta). v1.1.0 adds the Mac app, released by the workflow on upload.

## The question

Some players do not want to play in a browser. How do they get the game as a
Windows or Mac program?

## What was built

- `tools/reforged-desktop`: an Electron shell (`src/main.js`, about 20 lines).
  It opens `https://1942reforged.com/play/index.html` maximized, with no menu.
  F11 toggles fullscreen. Links that leave the site open in the system browser.
- The game files are not bundled. The site is 3.6 GB, which is over GitHub's
  2 GiB limit for a release file. The app downloads the files like the browser
  does and keeps them in its own cache.
- `.github/workflows/reforged-desktop.yml` builds `1942Reforged.exe` on a
  `windows-latest` runner and `1942Reforged.dmg` on `macos-latest`. The EXE is
  portable: no install, one file. A version bump publishes both as the latest
  GitHub release of `fauux01/1942reforged` (see Releasing).
- The welcome page (`viewer-4x/welcome.html`) has a "Download for Windows"
  button that points to
  `https://github.com/fauux01/1942reforged/releases/latest/download/1942Reforged.exe`.
  The URL never changes between releases. The button hides itself inside the
  app. `ui/project-links.js` now holds the repository URL, which turns on the
  GitHub buttons on the welcome page, in Credits and on the fan notice. Credits
  names fauux01 as the creator. There is no contact email on purpose: the owner
  stays anonymous, and the rights dialog sends rights holders to GitHub issues.

## The Mac build

`1942Reforged.dmg` is universal (Apple Silicon and Intel), built on a macOS
runner, or locally with `npm ci && npm run dist:mac`. It is ad-hoc signed
(`mac.identity: "-"`, hardened runtime off) because an Apple Silicon Mac will
not start an app whose signature is broken. It is not notarised, so macOS
refuses a downloaded copy on first open. The player then opens System
Settings, Privacy & Security, and chooses Open Anyway. Published as a beta
from v1.1.0 (2026-12-08). The owner tested it and it works.

## The download buttons

The welcome page has "Download for Windows (beta)" and "Download for Mac
(beta)". Each tooltip says the app is new and not fully tested, and explains
the first-run warning. Both buttons hide inside the apps.

## Releasing

Bump `version` in `tools/reforged-desktop/package.json` and upload
(`scripts/push-github.sh`). On a push to main that touches the app, the
workflow builds both apps. When no release carries that version yet, it
publishes `reforged-desktop-v<version>` with `1942Reforged.exe` and
`1942Reforged.dmg` as the latest release. A push without a bump only builds.
`workflow_dispatch` runs the same thing by hand.

A new release is needed only when `tools/reforged-desktop` changes. Game
updates reach the apps with each site deploy.

## Open

- Neither app is code signed. Windows SmartScreen warns on first run: the
  player chooses More info, then Run anyway. macOS refuses the app until the
  player chooses Open Anyway in Privacy & Security. Notarising needs a paid
  Apple developer account.
- There is no icon yet, so it uses Electron's default.
- No offline play: the app needs the site.

## Off the site (2026-12-09)

The welcome page no longer offers the Windows and Mac downloads; anyone can build the apps from the public repository. The `reforged-desktop` workflow runs by hand only (`workflow_dispatch`) instead of on pushes to the app folder.
