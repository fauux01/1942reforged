# reforged-desktop-app

**Kind:** pipeline. **Status:** Windows v1.0.0 released 2026-12-08 (beta); a Mac build is made locally for testing.

## The question

Some players do not want to play in a browser. How do they get the game as a
Windows program?

## What was built

- `tools/reforged-desktop`: an Electron shell (`src/main.js`, about 20 lines).
  It opens `https://1942reforged.com/play/index.html` maximized, with no menu.
  F11 toggles fullscreen. Links that leave the site open in the system browser.
- The game files are not bundled. The site is 3.6 GB, which is over GitHub's
  2 GiB limit for a release file. The app downloads the files like the browser
  does and keeps them in its own cache.
- `.github/workflows/reforged-desktop.yml` builds `1942Reforged.exe` on a
  `windows-latest` runner. The EXE is portable: no install, one file. A tag
  named `reforged-desktop-v*` publishes it as the latest GitHub release of
  `fauux01/1942reforged`.
- The welcome page (`viewer-4x/welcome.html`) has a "Download for Windows"
  button that points to
  `https://github.com/fauux01/1942reforged/releases/latest/download/1942Reforged.exe`.
  The URL never changes between releases. The button hides itself inside the
  app. `ui/project-links.js` now holds the repository URL, which turns on the
  GitHub buttons on the welcome page, in Credits and on the fan notice. Credits
  names fauux01 as the creator. There is no contact email on purpose: the owner
  stays anonymous, and the rights dialog sends rights holders to GitHub issues.

## The Mac build (local testing)

```bash
cd tools/reforged-desktop && npm ci && npm run dist:mac
```

This writes `dist/1942Reforged.dmg` (Apple Silicon). It is ad-hoc signed
(`mac.identity: "-"`, hardened runtime off) because an Apple Silicon Mac will
not start an app whose signature is broken. A copy built on this Mac opens
normally. A downloaded copy would be blocked by Gatekeeper until it is
notarised, so the Mac build is not published.

## The download button

The welcome page labels it "Download for Windows (beta)". Its tooltip says the
app is new and not fully tested, and explains the SmartScreen warning.

## Releasing

```bash
git tag reforged-desktop-v1.0.0 && git push fauux reforged-desktop-v1.0.0
```

A new release is needed only when `tools/reforged-desktop` changes. Game
updates reach the app with each site deploy.

## Open

- The EXE is not code signed. Windows SmartScreen warns on first run: the
  player chooses More info, then Run anyway.
- There is no icon yet, so it uses Electron's default.
- No offline play: the app needs the site.
