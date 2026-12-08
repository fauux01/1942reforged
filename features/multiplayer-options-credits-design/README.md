# Multiplayer, Options and Credits: the designs (plan)

Status: designed in Figma 2026-11-17. Built in game so far: the fan-project notice, the rights-holder dialog, CREDITS, the new OPTIONS, MULTIPLAYER (LAN, Create game), the landing page, the multiplayer messages, REPLAY and the map vote (below).

The owner, 2026-11-17: "can you start building the layout and logic of the
new multiplayer and LAN mode in Figma? I know we haven't bought a domain or
server yet. Just planning for the future. You can also start building the
revised Options screen. Lastly we should have a credits page [...] plus the
work I've done and the original github repo we used as a starting platform.
we also need somewhere that always says in the menu [...] this is unlicensed
and unofficial [...] non-profit fan made etc, and a button for github/contact
if someone request the future page to be shut down".

## Where it is (file `tTEyPrv2qixsT1qKLSj1Ct`, page 1)

Below the Berlin menu frames, from y 3800:

| Frame | Node | Position |
|---|---|---|
| Multiplayer / Server browser | 184:664 | 200, 3800 |
| Multiplayer / LAN | 184:875 | 2320, 3800 |
| Multiplayer / Create game | 185:818 | 4440, 3800 |
| Multiplayer / Lobby (host) | 185:969 | 6560, 3800 |
| Options / Video | 186:930 | 200, 5080 |
| Options / Audio | 186:1080 | 2320, 5080 |
| Credits | 187:1095 | 4440, 5080 |
| Rights holder contact (dialog) | 187:1206 | 6560, 5080 |
| Multiplayer and LAN / Flow and logic (plan) | 188:1152 | 200, 6360 |
| Options / Game | 190:1286 | 200, 7700 |
| Options / Controls | 189:1183 | 2320, 7700 |
| Website / Landing (first visit) | 192:1369 | 200, 9000 |
| Replay / Shared rounds | 193:1400 | 2320, 9000 |
| Replay / Playback | 193:1551 | 4440, 9000 |
| Singleplayer / Mods | 194:1495 | 6560, 9000 |
| Multiplayer / Join by code (dialog) | 194:1618 | 200, 11200 |
| Multiplayer / Messages (errors and states) | 194:1735 | 2320, 11200 |
| In battle / Connection lost (reconnecting) | 195:1637 | 4440, 11200 |
| Options / Accessibility | 196:1825 | 6560, 11200 |
| Multiplayer / End of round / Map vote | 195:1709 | 200, 12480 |
| In battle / Chat (typing) | 195:1905 | 2320, 12480 |
| In battle / Host menu (Esc) | 195:1976 | 4440, 12480 |
| Phone (landscape) / Menu | 196:1981 | 6560, 12480 |
| Phone (landscape) / Battle, touch controls | 196:2025 | 7500, 12480 |
| Phone (landscape) / Multiplayer / LAN | 210:1912 | 200, 15800 |
| Phone (landscape) / Multiplayer / Join by code (keyboard up) | 210:2013 | 1140, 15800 |
| Phone (landscape) / Multiplayer / Create game | 211:1921 | 2080, 15800 |
| Phone (landscape) / Multiplayer / Lobby | 211:2022 | 3020, 15800 |
| Phone (landscape) / Options / Video | 211:2119 | 200, 16300 |
| Phone (landscape) / Options / Touch controls | 211:2264 | 1140, 16300 |
| Phone (landscape) / Replay | 211:2386 | 2080, 16300 |
| Phone (landscape) / Credits | 211:2508 | 3020, 16300 |
| Components | 183:664 | 8680, 3800 |

The Berlin menu frame (31:136) also got the fan-project footer and a CREDITS
item in its top-right nav.

## How it is drawn

- The menu's own look: its background, scrim, logo and header line are
  cloned from the Berlin menu frame; panels, strokes and the accent are its
  values (#141d19 panels, #39433a lines, #d4df97 accent).
- Fira Sans, as in the HUD frames: Trebuchet MS is not in Figma's font
  library, and the menu's own components carry no text properties, so the
  nav is redrawn with a CREDITS item.
- New components (183:664): Button (Primary, Secondary, Ghost, Disabled),
  Tab / Sub, Server / Row (Default, Selected, Full; Locked), Lobby / Player
  row (Ready yes / no; Host), Option / Slider row, Option / Toggle row,
  Option / Select row, Input / Field, Credits / Entry, Footer / Fan notice,
  Controls / Binding row (Default, Listening, Conflict), Replay / Card.
  Every screen is built from them.

## The fan-project notice

`Footer / Fan notice` sits at the bottom of every menu screen: a FAN
PROJECT badge, "Unofficial, free and non-profit. Not affiliated with,
endorsed or sponsored by Electronic Arts Inc. or DICE. Battlefield and
Battlefield 1942 are trademarks of Electronic Arts Inc.", and two buttons:
GitHub, and "Rights holder? Contact us", which opens the dialog (what helps,
an issue on GitHub, an email address). The wording is a draft, not legal
advice. The email is a placeholder until there is a domain.

## Multiplayer logic (the board)

- **Today (LAN):** `lan_game.py` runs the page (5280) and the room server
  (8797) on the host. A room is a code of 3 or more characters, made by the
  first player to name it; the room server runs the world and puts players
  on sides, up to 16; map and game type are fixed when it is made.
- **Online adds:** a public room server at our own address, one server list
  fed by every room (name, map, game type, players, region, version), ping
  per region, join by code or link, private rooms unlisted, a version check,
  names first and sign-in later. The server browser shows a PREVIEW banner
  until then.
- **Room states:** lobby, loading, battle, round over (about 20 s), next map
  or back to the lobby; mid-round joins go to loading then choose class.
- **Errors to design:** host not reachable, room full, wrong version,
  kicked, room ended, connection lost (reconnect for 30 s).
- **Open questions** (the owner's call): map rotation per room, bots filling
  multiplayer by default, voice chat, name rules and moderation, regions.

## Options

GAME, VIDEO, AUDIO, CONTROLS tabs, all four drawn. Each has a panel
explaining the setting in focus (cost, when it takes effect) and a reset to
defaults; changes save as they are made, as now.

- **VIDEO, AUDIO:** the settings `video-settings.js` and `sound-options.js`
  hold today, plus a few proposed ones (frame rate cap, show frame rate,
  quiet in the background).
- **GAME (2026-11-17):** player name, preferred side, kit on joining; the
  menu and HUD style (Modern / Classic, today `?classicui=1`), name tags,
  crosshair colour (the profile's `setCrossHairColor`, yellow), minimap
  (`game.setStaticMinimap`, north up); the kill feed, hints (T), hurt
  vignette; the view on entering a vehicle, view bob, blast shake. Preferred
  side, kit on joining, the vehicle view and the three HUD and camera
  switches are proposals: the page has the effects but no switch for them.
- **CONTROLS (2026-11-17):** sets On foot, Land vehicles, Aircraft, Common
  and chat (the game's four `Controls/*.con`). The keys drawn are the
  shipped defaults (`controls-defaults.js`): W/S, D/A, Space, L Ctrl, Z,
  LMB, RMB, R, 1-6, the wheel, E, G, M/N, Tab; L Shift to run and Q for the
  command wheel are this version's (marked NEW). A row waiting for a key,
  and a key used in another set in red, show the two states. Right: mouse
  sensitivity, aiming sensitivity, invert; the controller's state; importing
  a BF1942 profile folder (what the controls screen does today) and reset.

## Credits

This project (a placeholder for the owner's name, and Claude), built on
bfstats by skandia (github.com/sila-skandia/bfstats, MIT, play.bfstats.io),
the original game (DICE, Electronic Arts; the expansions, the Bf 110 from The
Road to Rome) with a button for the original game's credits (the retail menu
has a CreditsMenu in `menu.rfa`), mod teams, libraries, the superphat
Freesound recording (#417690) and a thanks line.

## The rest of the gaps (2026-11-17)

The owner, asked what else to design: "make it all".

- **Landing page:** the first thing a visitor sees once public: what it is
  (free, in the browser, made by fans), PLAY NOW, the first download (about
  250 MB), browsers and controls, the three ways to play (online marked
  coming later), what you need, and the fan-project notice with Credits and
  the rights-holder contact.
- **Replay:** the feed as cards (cover, mod badge, length, title, level,
  game type, server, who shared it, views, age) with order, server, shared-by
  and mod filters, Watch a file and Share a recording; the player with the
  timeline (surges, comment markers), the controls (surge, 5 s, pause), the
  four cameras, speed, Players / Comments / Log / ? / Fullscreen / More, who
  is followed, and the comments panel with the box at the playhead. All of
  it is what `replay-ui.js` and the replay feed do today, redrawn.
- **Mods:** BATTLEFIELDS / MODS under SINGLEPLAYER: the mod list, the
  selected mod's picture, facts, description, its credits, PLAY and its web
  page. The figures on it (14 battlefields, about 300 MB a level) are
  placeholders.
- **Join by code** (a dialog over the server browser, with the room found)
  and **Messages**: can't reach the host, room full, different version,
  removed, room ended, online not live yet.
- **In battle:** connection lost with a 30 s reconnect countdown; the map
  vote at the end of a round (four options, keys 1-4, the player's vote,
  closes in 18 s), in place of the best-players column; chat with All / Team;
  the host's Escape menu (players with Remove, next battlefield, bots, lock
  the room, end or restart the round, close the room). The scoreboard
  already has a PING column, so it was left as it is.
- **Options / Accessibility:** team colours (standard, blue and orange,
  light and dark), text and HUD size, fewer flashes, radio captions, sound
  direction markers, hold or toggle for aim, run and crouch, camera shake.
  None of these exists in game yet.
- **Phone, landscape (844 x 390):** the menu (battlefields, picture, side,
  bots, tickets, START, the fan-project line) and a battle with the touch
  controls the page has today (move stick, fire, sights, jump, crouch,
  reload, use, weapon switch, menu, minimap).

## Scope: the base game only (2026-11-17)

The owner, on the Mods frame: "idk about mod support as of now, that sounds
like a can of worms to translate all to js and three.js lol, think we
should stick with the base game+ the extension packs we have and the work we
have done to enhance the original game". The Mods frame (194:1495) is
shelved, and Credits names no mod teams.

## Built in game (2026-11-17)

The owner: "start building things in game". First, the notice and Credits:

- `ui/fan-notice.js`: the footer (badge, notice, GitHub, "Rights holder?
  Contact us") on the new menu (`play/sp-menu.js`, also in the in-game Escape
  menu) and on Credits, and the rights-holder dialog it opens (what helps,
  an issue on GitHub, email, Close; Escape closes it, and the menu's Enter
  does not start a game behind it). `.m-status` moved up to 994 px to make
  room.
- `ui/project-links.js`: `github`, `contact` and `owner` are null until the
  owner fills them in; while null the GitHub and email buttons show disabled
  ("Not set up yet") and the dialog says the links are not set up, and
  Credits names "The project's creator (name to come)". `upstream` is
  github.com/sila-skandia/bfstats.
- `ui/credits-modern.js`: the CREDITS tab of `play/front-end.js` (new front
  end only; `?tab=credits` opens it), with the menu's top bar, the intro and
  disclaimer, and the sections This project, Built on, Open source, The
  original game, Sound, Thanks. Escape and the nav go back. It takes the
  page's sound button into its nav while it is up, as the menu does.
- Styles at the end of `ui/theme.css` (`.ui-fan`, `.ui-btn2`, `.ui-btn3`,
  `.ui-rights`, `.cr-*`).

Checked on 5274 (`play/index.html?mute=1`, 1600x900): the footer and the
CREDITS item on the menu; CREDITS opens, its address is `?tab=credits`, a
page opened there has the sound button in the nav; the dialog opens from
both screens, Escape closes it and a second Escape goes back to the menu;
Enter with the dialog open on the menu starts nothing. Not checked: the
footer in the in-game Escape menu.

## OPTIONS in game (2026-11-17)

The owner: "New Options screens". `ui/options-modern.js`, with GAME, VIDEO,
AUDIO and CONTROLS, in the new front end (`play/front-end.js`: the OPTIONS
tab, `?tab=options`) and over a level (`page-console.js`: the Escape menu's
OPTIONS; Escape goes back to the menu). The game's own screen stays for
`?classicui=1`.

Only what the game really has; every row writes the store the old screen
writes, so the level applies it the same way:

- **VIDEO:** preset (Low, Medium, High, Custom), graphics, effects and
  texture quality, enhanced graphics, environment mapping, lightmaps (the
  last two of those and anti-aliasing say "Takes effect on the next level"
  when the level was built the other way), view distance, field of view,
  render scale, anti-aliasing. `video-settings.js` `changeVideo`,
  `render-antialias.js`.
- **AUDIO:** master volume and sound on/off (`sound-options.js`
  `changeSound`).
- **GAME:** player name (`bf42-mesh-player-name`, used from the next
  battle), menu and HUD style (new: `ui/stage.js` `UI_STYLE_KEY`; Classic
  stored is the same as `?classicui=1`, `?classicui=0` overrides it; after a
  reload), third-person views and nose camera (`server-settings.js`; on a
  level through the page's own boxes, which `seat-camera.js` hears).
- **CONTROLS:** the bindings the control map holds for On foot, Land and
  sea, Aircraft, Common and chat (`controls.js` `rowLabels` on
  `controls-rows.js`), importing a BF1942 profile folder and the defaults
  back. No rebinding: the game reads keys from the profile.

The Figma frames' proposals the game does not have (preferred side, kit on
joining, hints, view bob, blast shake, frame-rate cap, quiet in the
background, mouse sensitivity rows, key rebinding, the ACCESSIBILITY tab)
are left out until they exist.

Checked on 5274, muted, 1600x900: OPTIONS opens from the menu and on
`?tab=options`; graphics quality, field of view, environment mapping and
master volume wrote their stores (and Preset read Custom); GAME's four rows
and CONTROLS' On foot bindings (W, S, A, D, SPACE, LEFT SHIFT...) show; the
settings were put back after. On Berlin: the Escape menu's OPTIONS is the
new screen, and Escape on it goes back to the menu (which shows the
fan-project footer). Not checked: a setting changed in game taking effect
live (it is the store `video-apply.js` already follows), a profile import.

## MULTIPLAYER in game: LAN and Create game (2026-11-17)

The owner: "LAN screens". `ui/multiplayer-modern.js`, the MULTIPLAYER tab
of the new front end (no longer greyed out; still greyed out over a running
level, where it would leave the battle). The game's own MULTIPLAY screen
stays for `?classicui=1`.

- **SERVER BROWSER:** the preview banner only (online servers need a domain
  and a host).
- **LAN:** the rooms of the room server behind this page (`/netcode/rooms`,
  polled every 3 s while the tab is up): code, map, game type, players;
  select and JOIN ROOM (or double-click) goes to
  `map.html?room=&name=&map=`, as the old screen's join. JOIN A GAME ON YOUR
  NETWORK opens another computer's page by its address
  (`http://<address>:5280/play/index.html?tab=multiplay`; the port is
  added when left out, and the address is remembered). HOST A LAN GAME
  shows the link to share and Copy link: on a page opened on localhost the
  address comes from the room server's new `GET /netcode/info`
  (`server/server.mjs` `lanAddresses`, this computer's IPv4 addresses,
  private ranges first). With no room server behind the page it says how to
  start one (`python3 lan_game.py`).
- **CREATE GAME:** the battlefields (the base game's, not the packs':
  the room server's level table is the vanilla tree's), the level's
  picture, the game types its report offers (fetched for the level
  picked), a room code (5 random letters and digits, editable, checked
  against `ROOM_CODE_RE`) and your name. CREATE GAME goes to
  `map.html?room=<code>&name=&map=<dir>` (and `&mode=` for a type that is not
  the level's default), and the room server makes the room on the first
  join, as with the old dialog.
- The name is the one OPTIONS > GAME keeps (`bf42-mesh-player-name`).
- A room made here waits in its lobby until the host starts it (built
  2026-11-18, below). The map vote and the host menu are built too.

Checked on the LAN server (5280, muted, after a restart for the new
endpoint): LAN found the room server and showed the share link (the Mac's
address had moved to 192.168.10.144, and the link followed it); Create game
listed the battlefields, El Alamein's four game types, and CREATE GAME with
code UITEST went to `map.html?room=UITEST&name=Player&map=el_alamein`, where
the room server made the room (El Alamein, Conquest, 1 player); the LAN
tab then listed it and JOIN ROOM UITEST joined it (1 player again). The LAN
server was restarted after, to clear the test room. Not checked: a second
computer opening the page by address, Copy link.

## The landing page in game (2026-11-17)

The owner: "Landing page". `viewer-4x/welcome.html`, a normal scrolling web
page (not the 1920x1080 stage) on the menu's theme (`ui/theme.css`), from
the Figma frame "Website / Landing (first visit)": the top bar (logo, How it
works, What you need, Credits, GitHub when `project-links.js` has one,
PLAY), the hero over Berlin's art (`ui/assets/art/berlin.jpg`) with the
three tags, the headline, PLAY NOW and How it works, three facts and the
unofficial line; WAYS TO PLAY (singleplayer, LAN, online coming later);
WHAT YOU NEED (browser, computer, download, controls) beside the fan-project
box (Credits, the rights-holder dialog); the notice along the foot. PLAY goes
to `play/index.html`, Credits to its `?tab=credits`.

The wording is kept to what is true today: "a current desktop browser with
WebGL 2 ... made and tested in Chrome" (Firefox and Safari are not checked),
"about 250 MB" for the first battle (Berlin loads about 220 to 235 MB), no
memory figure.

A first visit to the bare menu address (`play/index.html` with no query)
goes to the landing page once: `welcome.html` sets `bf42-welcomed`, and
`play/index.html`'s first script sends a visit without it there. Any address
with a query (a tab, a level, `?mute=1`) opens the menu as before, and the
game links (`map.html`) never go through it.

Checked on 5274: at 1600x900 the hero, the cards and the foot as in Figma;
at 375x812 (a phone) no sideways scroll, the cards and needs stacked, the
buttons full width, the dialog fits; a visit to `play/index.html` with the
flag cleared landed on the landing page and the next one on the menu (the
pane's flag cleared again after). Not checked: Firefox, Safari, a real
phone.

### The background loop (2026-11-23)

The owner sent `bf1942-background-loop-video.mp4` (11.1 s, 1722x1080, H.264,
50 fps, no sound, 2.8 MB, its index at the front so it plays while it loads)
for the landing page. It is `ui/assets/video/welcome-loop.mp4`, playing in the
hero (`.wl-hero-video`: `autoplay muted loop playsinline`, `object-fit:
cover`) under the two shades, which now sit above it (`z-index: 1`). Its
first frame, `welcome-loop-poster.jpg`, is the poster and the hero's
background while it loads, in place of Berlin's art. A visitor whose system
asks for reduced motion keeps that still frame. `ui/assets/` ships whole, so
both files go online with the site.

Checked on 5274: the video plays muted, loops at 11.1 s, fills the hero under
the shades with the headline readable over it, and the page's seven requests
all load. Not checked: Safari, a phone. Published 2026-11-23 (version
`bc56791c`): the live video is served as `video/mp4`.

## Multiplayer messages in game (2026-11-17)

The owner: "Multiplayer messages". `ui/room-message.js`, one dialog worded
per failure, in the new UI (the game's own box, `#roomIssue`, stays for
`?classicui=1` and for a sidecar's retail server):

- **In a battle** (`net-room.js` `roomIssueShow`, now told the kind):
  can't reach the host (the socket never opened), room full (`room_full`),
  no such room (`bad_room`), that name can't be used (`bad_name`),
  connection lost (`no_peer`, `silent_timeout`, and new: a joined LAN room
  whose socket dropped with no word from the server, which used to leave the
  page quiet), the room server had a problem (`handler_error`). Buttons as
  each fits: Try again (reload), Back to multiplayer
  (`play/index.html?tab=multiplay`), Play solo. A refusal the server gave is
  no longer overwritten by the generic can't-reach line that followed it.
- **On the LAN tab:** Connect first asks the host's `/netcode/rooms` (4 s;
  the room server allows any origin), so an address that does not answer is
  "Can't reach the host" with Try again, not a browser error page.
- Not built, as nothing reports it yet: different version (the room server
  has no version check). "Removed by the host", "room closed" and "room
  locked" came with the host menu (below). A dropped room is "connection lost" with Try again; there is no
  automatic reconnect with a countdown.

Checked, muted: the LAN tab with 192.168.10.251 (nothing there) showed
can't reach; a room link on 5274 (no room server) showed can't reach, and
Play solo left the player in the level; the code `A!` on 5280 showed "No
room called A!" (not overwritten), and Back to multiplayer opened the
Multiplayer tab; a joined room LOSTTEST whose LAN server was stopped showed
connection lost; `?classicui=1` still shows the game's own box. The LAN
server was restarted after.

## REPLAY in game (2026-11-18)

The owner: "Replay screens". The feed of shared rounds
(`play/recordings-feed.js`: cards, filters, pages, comments, sharing,
accounts) and the replay player (`replay-ui.js`) were already full DOM
apps, so they were not redrawn; they were given the new UI's frame and
palette:

- `ui/replay-modern.js`: REPLAY's frame in the new front end (the top bar
  with REPLAY lit, the fan-project footer), with the same feed placed over
  its content area (`.rpl-area`) and placed again on every resize. The old
  frame (the game's background and strip, `play/replay-screen.js`) stays for
  `?classicui=1`.
- The feed in the new palette: `.rf-root.rf-modern` in `ui/theme.css` sets
  its own variables (plates, edges, the accent for its khaki, the ink) and
  flattens it (4 px corners, no heavy shadow, the heading as a ruled line,
  wider cards).
- The player in the new palette: `replay-ui.js` adds `rp-modern` to its root
  under the new UI (`.rp-root.rp-modern`: the same variables, a flatter bar).

The Figma frame's own layout for the player (the comments panel on the
right, words instead of icons on the buttons) is not built: the player's
controls, panels and keys are unchanged.

Checked, muted, 1600x900: REPLAY shows the live feed (54 rounds, the cards,
the filters, Watch a file) in the frame; a card's recording (Operation
Battleaxe) opened in the player with `rp-modern` and the accent on its bar.

## The map vote in game (2026-11-18)

The owner: "Map vote". A LAN round's end offers four battlefields and the
room goes to the one with the most votes.

- **The room server** (`server/room-vote.mjs`, new): on `roundEnd` the room
  offers the map being played first and three others picked from the
  server's level table (not the harness's `test`), and sends `mapVote`
  (`options`, `restartIn`, `counts`). A pick is MSG_ACTION `{type: 'vote',
  option}`, changeable; each change sends `voteTally`, and a player who
  leaves takes his vote with him. When the restart is due (the round's 10 s,
  ROUND-9) the most votes win; a tie or no votes keep the map, which is the
  restart the room always did. Another map is not built in place (a room
  is one level's world): `authority.mjs` asks the room first
  (`beforeRestart`, new), the room sends `nextMap {level}`, and the registry
  retires it (`retireRoom`: `next_map` to each socket, then closed, the code
  freed). Each page reloads into the same code on the new level
  (`net-room.js`, `room.leaving`, so no "connection lost"), and the first
  one back makes the room again (create-on-join).
- **The screen** (`ui/end-modern.js`): the vote in place of the top scorer,
  the best players and your line, from the Figma frame: four cards with the
  level's picture, the key (1 to 4), the votes and a bar, "Your vote" on
  the pick, "This battlefield again" on the first, and the countdown. Keys
  1 to 4 or a click pick (`bf42:vote`, which `net-room.js` sends). The rows
  reach it as `bf42:mapvote` window events.
- Not retail: BF1942's own vote is a yes-or-no on one proposed map during
  the round (Insert, 7 / 8).

Checked: `tests/test_room_vote.py` (`room_vote_harness.mjs`): the options
(the current map first, four, no repeats, no `test`), the winner rules
(none and ties keep the map), and a real room on the server's code (Berlin
and El Alamein, two scripted players): the round ended by hand, `mapVote`,
both voting El Alamein (a vote for a seventh option ignored), `nextMap`
El Alamein, no restart, the sockets closed `next_map`, the code free and
made again on El Alamein by the next join; with no votes the same map
restarted and the room stayed. The screen, mounted alone at 1600x900 with a
vote row: the four cards, key 2 picked Stalingrad and sent the vote, the
tally redrawn. The LAN server was restarted to run it. Not checked: a whole
round on LAN ending into the vote with two browsers (the reload into the
next map is `net-room.js`'s level-change path, tested only in the harness's
server half). `./scripts/verify.sh` stops at Kasserine_Pass before it; the
test passes on its own.

## The host menu in game (2026-11-18)

The owner's "Host menu": Figma "In battle / Host menu (Esc)" (195:1976).

- **Who is host** (`server/room.mjs`): the first player into a room. When the
  host leaves, the player who has been in longest takes over, and everyone
  gets a `host` row ("X is the host now" in the message log). `hello` carries
  `host` and `locked`; `/netcode/rooms` lists `locked` and the host's name.
- **The host's actions** are MSG_ACTION `{type: 'host', op}`, and the server
  ignores them from anyone else:
  - `kick {slot}`: that player gets MSG_CLOSED `kicked` and leaves.
  - `lock {on}`: a locked room refuses newcomers with `room_locked`
    (broadcast as `roomLock`).
  - `endRound`: ends the round; the ticket leader wins (a draw if level).
  - `restart`: ends the round if it is still running, then restarts
    straight away. If a map vote has just started, the map stays.
  - `close`: everyone gets `room_ended`, and the code is free again
    (`room-registry.mjs` `retireRoom(room, code)`).
- **The page** (`net-room.js` `window.bf42Room`): `active`, `isHost`,
  `players()`, `locked`, `level`, `roundOver`, and `kick`, `lock`,
  `endRound`, `restart` and `close`. A `bf42:room` event fires when the
  players, host, lock or round change. `netcode-client.js` adds `roster()`.
- **The panel** (`ui/room-panel.js`, styles `.rh-*` in `ui/theme.css`): over
  a LAN room, Escape shows it instead of the battlefield list.
  - Players: name, HOST and YOU badges, side, and Remove (host only).
  - Room: battlefield; next battlefield (the vote at round end); lock the
    room; End round now and Restart round.
  - Foot: Resume, Options, and Close the room (host) or Leave the room.
  - Remove, Restart and Close ask first.
  - Guests see the same panels without the controls, and a line saying only
    the host can change the room.
  - A host who closes the room goes straight back to MULTIPLAYER. Everyone
    else gets "The host closed the room".
- **Left out of the frame:** the ping column (the room server measures no
  per-player ping) and "Bots fill empty slots" (a LAN room has no bots).
- **Tests:** `tests/room_host_harness.mjs` + `tests/test_room_host.py` (7
  tests) drive a real room with scripted players: host and hand-over,
  guests ignored, lock refusal, kick, end, restart (also mid-round), close.

Checked, muted, on the LAN server (5280, restarted for the server change)
with two pages in room HOSTUI:
- The host saw both players with Remove on the guest.
- Lock showed in `/netcode/rooms`; the guest's rejoin got "Room HOSTUI is
  locked".
- Remove gave the guest "The host removed you from the room".
- After unlocking, the guest got back in and saw the room without controls.
- End round now ended the round (the button then greys out); Restart round
  restarted it.
- Close the room: the host went to MULTIPLAYER, the guest got "The host
  closed the room", and the room list was empty.

## The lobby in game (2026-11-18)

The owner's "Lobby": Figma "Multiplayer / Lobby (host)" (185:969).

- **Which rooms have one:** CREATE GAME adds `lobby=1` to the link, and that
  first join makes the room in its lobby (`server/room.mjs` `lobby`). A room
  joined by a bare link plays at once, as before. Anyone joining a room
  that is still in its lobby lands in it. The room list tags such rooms
  LOBBY (and LOCKED ones LOCKED).
- **While in the lobby:**
  - The round is frozen: no bleed, no captures, no round clock. The
    authority's `afterStep` is skipped.
  - Nobody can deploy: a spawn gets `spawnRefused`.
  - The level loads behind the lobby screen, so it is usually ready when
    the battle starts.
- **Actions** (MSG_ACTION `{type: 'lobby', op}`):
  - `ready {on}`: the `ready` row.
  - `team {team}`: a side holds half the room (8) at most. Rows: `team`,
    and the page's spawn screen moves to that side.
  - `start`: host only. Sends `lobbyStart`, then the authority's new
    `restart()`, so the round begins from its first second.
  - Out of the lobby, `ready` and `team` are ignored.
- **Room chat:** `{type: 'chat', text}`, at most 120 characters, one line
  per 400 ms. It goes to everyone else (or to the side with `team`); the
  sender's page writes its own line. `netcode-client.js` got `chat()`, so
  in a LAN battle the chat box's typed lines now reach the room too (the
  page already showed received `chat` rows).
- **The screen** (`ui/lobby-modern.js`, styles `.lb-*`): fixed over
  map.html, under the room messages.
  - Header: the room code, the address friends can reach (the Mac's LAN
    address from `/netcode/info`), and Copy invite link.
  - Each side: the nation banner from the pack's `menu-levels.json`, and
    players with HOST, YOU and READY.
  - Switch to (the other nation).
  - The map card: preview, game type, place and year, and the room chat
    with a Say box (Enter sends).
  - Leave room, plus a status line.
  - START BATTLE for the host; READY / NOT READY for everyone else.
  - Keys stop at the screen, so the console, the Escape menu and movement
    don't hear them.
  - The nav along the top leaves the room for that screen.
- **Left out of the frame:** the kit and ping columns (unknown before the
  battle), and bots filling the sides (a LAN room has none).
- **Fixed on the way:** the room client's join dropped everything but room,
  name, team and level. So the game type picked in CREATE GAME never reached
  the room server, and a non-default type was played on the default layer.
  It now sends `mode` (and `lobby`).
- **Empty rooms close:** a room nobody is in closes after 20 s
  (`room-registry.mjs` `EMPTY_ROOM_MS`, time for a reload to come back).
  Before this, every room ever made stayed in the LAN list with 0 players,
  and an abandoned lobby would wait forever.
- **Player name:** the room's name now falls back to the one saved in
  OPTIONS when the link has none, which an invite link never does.
- **Tests:** `tests/room_lobby_harness.mjs` + `tests/test_room_lobby.py` (7
  tests) on a real room:
  - Only CREATE GAME makes a lobby.
  - Frozen for a scripted minute, while a plain room in the same minute
    bleeds.
  - Deploy refused; ready and its undo.
  - Side switch and the cap of 8.
  - Chat trimmed, not echoed, a burst held back.
  - Only the host starts, and the round restarts.
  - An empty room closes unless somebody is back first (7th test).

Checked, muted, on the LAN server (5280, restarted) with two pages in room
LOBBY2:
- The host's page made the lobby, and the guest's bare link landed in it.
- The guest's Ready and chat line showed on the host's screen.
- The host switched to the Soviet Union, chatted, and pressed START BATTLE.
  Both lobby screens closed, and the host's briefing said "You fight for the
  Soviet Union".
- CREATE GAME on the multiplayer screen went to `map.html?room=LOBBY3&...&lobby=1`.

## Join by code in game (2026-11-18)

The owner's "Join by code": Figma "Multiplayer / Join by code (dialog)"
(194:1618).

- **Where:** a Join by code button at the right of MULTIPLAYER's tabs opens
  the dialog (`ui/join-code.js`, styles `.jc-*`). A link with
  `?tab=multiplay&join=CODE` opens it with the code filled in. The lobby's
  Copy invite link now gives that link (on the Mac's LAN address), so a
  friend picks a name before joining. The old invite went straight into the
  battle as "Player".
- **The dialog:**
  - Fields: room code (shown in capitals) and your name (saved as the
    OPTIONS name).
  - A status line checks the code against a fresh read of `/netcode/rooms`
    as you type. The possible states:
    - Room found (its map, game type, players, and "in its lobby").
    - Locked by its host.
    - Full.
    - No room called X here.
    - Not a valid code.
    - No room server behind this page.
  - Cancel and JOIN ROOM; Enter joins, Escape closes.
- **Only a room that is there can be joined:** the room server makes a room
  for any code it doesn't know, so a mistyped code would quietly start an
  empty room. Codes match whatever their case (the exact spelling first).
- **Also:** a room list row's map name is title-cased even before the level
  list has loaded.
- **Tests:** `tests/join_code_harness.mjs` + `tests/test_join_code.py` (2
  tests) run `codeState` and `findRoom` over every state and the case rules.

Checked, muted, on the LAN server with a host page in room JOIN42 (in its
lobby):
- `?tab=multiplay&join=join42` opened the dialog with JOIN42 filled in and
  found the room (Berlin, Conquest, 1 / 16, in its lobby).
- Typed, `ab` was not a valid code and NOPE1 was not here; Join stayed off
  for both.
- Escape closed the dialog and left MULTIPLAYER up.
- JOIN42 with the name Kari joined the lobby as Kari, beside the host.
- The host's Copy invite link gave
  `http://192.168.10.144:5280/play/index.html?tab=multiplay&join=JOIN42`.

## Connection lost in game (2026-11-18)

The owner's "Connection lost": Figma "In battle / Connection lost
(reconnecting)" (195:1637).

- **The server holds a dropped slot** (`server/room.mjs` `hold`, `RESUME_MS`
  30 s in `room-rules.mjs`). Two cases count as a drop:
  - A joined player's socket closes without a leave.
  - The player goes silent for the heartbeat window. The server closes the
    socket and holds the slot, where before it dropped him for good.

  A held slot keeps the player's side, kit, score, host status and
  standing soldier. Everyone else gets an `away` row ("X lost the
  connection").
- **When it is let go:** a real leave (MSG_LEAVE, so leaving the page or
  removing a player) holds nothing. After 30 s the slot is gone for good,
  with the usual `leave` row.
- **Coming back:** HELLO gives each player a `resume` word (and
  `resumeMs`). A join carrying that word while the slot is held
  (`heldBy`/`resume`, routed in `room-registry.mjs`) takes the same slot
  back:
  - It gets a fresh HELLO and snapshot.
  - The world's input count is reset, since the page counts from 1 again.
  - The others get `back` ("X is back").
  - The word stays the same, so a second drop works too.
  - A word nobody holds any more is an ordinary join.
- **The card** (`ui/reconnect.js`, styles `.rc-*`): over the battle, with
  the Reconnecting count, a draining bar, the text, and Leave the room.
  Keys stop at the card.
- **The retry loop:** every 2 s the page asks `/netcode/rooms`. As soon as
  the room server answers, the page reloads into the room with
  `?resume=<word>`; the word leaves the address once it is used. If the time
  runs out, the "connection lost" message comes up with Try again.
- **Classic UI:** keeps the old box.
- **Leave the room:** goes to MULTIPLAYER.
- **Why it reloads rather than rejoining in place:** a drop puts the page
  back in single-player mode (`netTeardownRoom`), and a second join on a
  loaded level is not a path the page has.
- **What a return looks like:** the returning page gets the spawn screen.
  Its soldier is moved there when it deploys, with no death booked.
- **Test hook:** `window.__roomDrop()` closes the page's socket with no
  leave, the way a network blip does.
- **Older harnesses:** `room_host_harness.mjs` and `room_lobby_harness.mjs`
  now send a real leave before closing a socket, since a bare close is a
  drop now. A dropped host stays host while held.
- **Also fixed:** the briefing named the side from the link's `?team=`
  (Allies by default), so an Axis room player read "You fight for the Soviet
  Union". The room's side now wins (`briefing-modern.js` `setTeam`, from
  net-room's join and a lobby switch).
- **Tests:** `tests/room_resume_harness.mjs` + `tests/test_room_resume.py`
  (5 tests):
  - The word in HELLO, and only in your own.
  - A dropped socket holds the slot, and the others hear it.
  - The word takes the same slot and side back, and the next input is
    taken.
  - A used word is no use while you are connected.
  - Expiry, a real leave, and silence held.

Checked, muted, on the LAN server (restarted) with one page in room DROP1:
- The dropped socket brought up the card.
- The room list still showed Ann while held.
- The page rejoined into slot 1 on the same side, with no second player
  made. The server logged "slot 1 back as Ann", and the address lost its
  `resume`.
- After the fix the briefing said "You fight for Germany" for the Axis
  player.
- With the room server check failing, the card counted down (16 s at the
  halfway check), then gave way to the "connection lost" message. The
  server let the slot go.

`tests/room_socket_test.py` fails before it starts: it copies a fixed list
of viewer files to a temp folder and misses `viewer/vault.js`. That is not
part of this change.

## In-battle chat in game (2026-11-18)

The owner's "In-battle chat": Figma "In battle / Chat (typing)" (195:1905).

- **What was there:** K and L already opened the game's own typed line
  (`chat-input.js`, painted on the comms canvas). Since the lobby, room chat
  also reaches the room (`netcode-client.js` `chat`, server/room.mjs
  `#onChat`).
- **The bar** (`ui/hud-modern.js` `.hm-say`, styles in `ui/theme.css`): under
  the modern HUD, the typed line is drawn under the message log.
  - Channel chips All (K) and Team (L), the open one lit.
  - The text with the caret where it stands.
  - The hint "Enter sends · Tab switches All / Team · Esc cancels".
  - The log and the bar share a column (`.hm-chatcol`), so the bar follows
    however many lines are up.
  - The game's canvas prompt is not painted under the modern HUD
    (`comms.js`), and `modern-hud.js` hands the line's state to the HUD.
- **Tab** switches All and Team only under the modern HUD
  (`ChatInput.tabSwitches`). The game's own line keeps swallowing Tab, as
  retail does.
- **Tests:** `tests/test_chat_bar.py` (Tab with and without `tabSwitches`,
  against the 4x tree). `tests/test_chat_input.py` covers the base tree's
  line as before.

Checked, muted, on the LAN server with two deployed pages in room CHAT2
(Host on the Axis, Guest on the Allies):
- K opened the bar on All, and Tab moved it to Team.
- The typed text showed in the field with the caret (zoomed capture).
- An All line reached the guest's log.
- The host's Team line stayed off the guest's screen (other side) but showed
  in the host's own log as Team.

## Accessibility in game (2026-11-18)

The owner's "Accessibility": Figma "Options / Accessibility" (196:1825).

**The tab.** OPTIONS has a fifth tab, ACCESSIBILITY (`ui/options-modern.js`
`accessSection`), in both the front end and the menu over a battle, with
Reset accessibility to defaults. Changes act at once, a battle behind the
menu included.

**The store.** `ui/accessibility.js`: `bf42-access` in localStorage, cleaned
on read (`cleanAccess`). `access` is one live object that every reader
shares; `changeAccess` and `onAccessChange` handle changes, and other tabs
follow through the `storage` event.

**Each setting, where it acts:**
- **Team colours** (Standard / Blue and orange):
  - The new HUD's `--hm-axis` / `--hm-allies`, so the kill feed, chat
    names, capture banner and minimap bars, from a `<style>`
    (`installAccessCss`).
  - The name tags over soldiers (`nametags.js` `setTagPalette`, over
    HUD-20's red and blue).
  - The About panel offers the pairs as buttons, with a sample line.
- **Text size** (90-150 %): `zoom` on the HUD's kill feed and its chat
  column (log and typing bar).
- **HUD size** (80-130 %): `scale` on the HUD's panels, each from its own
  corner: class and health, ammo, the kit, the vehicle cards and seat
  weapons, and the capture banner. The minimap is not scaled, since it has to
  line up with the game's own minimap.
- **Fewer flashes:** `combat-light.js` `FLASH.dim` = 0.3 on the light that
  muzzle flashes and blasts throw on the scene (and the own-weapon flash).
- **Sound direction markers** (`ui/sound-markers.js`): an arc round the
  crosshair toward every round another soldier fires within 90 m, from
  `page-audio.js` `playWorldShot` (bots, room players, replays) through
  `page.onWorldShot`.
  - The bearing comes from the camera's own frame; nearer shots are
    brighter, and each mark fades over 1.4 s.
  - The player's own rounds leave none.
  - `window.__soundMarkers` under `?shots`.
- **Hold or toggle:**
  - **Aim down sights:** `page-input.js` `footAltPress`. One press raises
    the sights, the next lowers them, and the release does nothing. Scoped
    rifles still latch per press, as in the original game.
  - **Run and Crouch:** `local-player.js` `heldTrigger` through
    `createLatch`, read once a frame. The latch lets go when the soldier is
    dead or gone. "Run" is `c_PIWalk`, which runs on Shift here (stamina.js).
- **Camera shake** (0-100 %): the weapon's kick (`hand-fire.js`
  `stepViewShake`) and a blast's jolt (`view-motion.js` `blastShare`). The
  aim is not moved.
- **View bob:** this project's walking bob (`view-motion.js`
  `VIEW_MOTION.bob`, the same switch as `?bob=0`, which still wins). The
  original game has none: its `cameraShakeFactor` is 0 (soldier.js).

**Left out of the frame:**
- "Light and dark" team colours: a dark side colour can't be read on the
  HUD's dark panels.
- "Radio captions": the message log already prints every radio call as
  text, as the original game does. The markers' About text says so.

**Tests:** `tests/test_accessibility.py` (4 tests):
- A stored record cleaned.
- Hold, toggle, and the latch letting go.
- The marker bearing for three camera turns, out of range and on top.
- The HUD's CSS.

**Checked, muted, on 5274** (the pane hidden, so the game loop barely ran):
- The tab drew as the frame: Seeing, Hearing, Hold or toggle, Motion, and
  the colour pairs in the About panel.
- With every setting changed, a Berlin battle had:
  - the HUD's colours #f2a33c / #5ea8ff, text zoom 1.3 and panel scale 1.2;
  - the Axis tag [255, 150, 30];
  - `FLASH.dim` 0.3 and the bob off.
- Two markers drew where they should against the camera's own frame (ahead
  at the top, right on the right). One 300 m away was refused.
- The run/crouch latch could not be driven in a hidden pane (no frames), so
  the unit test carries it.
- The test settings were removed from the browser afterwards.

**Two failures that are not this change:** `test_fire_shake`'s count of
shipped shake states (40 of 42 in the extracted viewmodels) and
`test_viewmodel_level_skin`'s worker prefill.

## Phone layouts in game (2026-11-18)

The owner's "Phone layouts": Figma "Phone (landscape) / Menu" (196:1981)
and "Phone (landscape) / Battle, touch controls" (196:2025).

**The menu** (`ui/phone-menu.js`, styles `.pm-*` in `ui/theme.css`):
- The desktop menu is a 1920 x 1080 stage fitted to the window, a third of
  its size on an 844 x 390 phone. On a short landscape screen
  (`orientation: landscape` and height up to 520 px) the singleplayer screen
  shows this instead, in the phone's own pixels, driven by the same
  controller (`play/sp-menu.js` creates it and repaints it with every
  `refresh`).
- **Top:** logo; PLAY, MULTIPLAYER, REPLAY; and More.
- **Body:** the battlefields down the left; the picked one's picture and
  name; then SIDE, BOTS and TICKETS cards over START.
  - SIDE flips the side when the level has both.
  - BOTS and TICKETS open a match settings sheet: bots, intelligence,
    tickets and round time, with thumb-sized handles.
- **Foot:** the fan-project line, with Info opening the rights dialog.
- **More** opens a sheet with Briefing, Custom game, Options, Credits, and
  About this fan project.
- **Over a battle** it is the in-game menu as well:
  - START reads RESUME while nothing has changed.
  - MULTIPLAYER is greyed out.
  - More has End current game in place of Custom game and Credits.
  - Over a LAN room the room's own menu (the host menu, on the stage) shows
    instead.

**The battle:**
- **MENU button** (`#mobile-menu-btn`, top left beside VIEW): opens the
  in-battle menu. A phone had no way to reach it once the briefing was gone.
- **The touch controls in the new look** (`map.css`, under
  `body.ui-modern`): glass buttons with a light rim, the accent when held,
  bold labels. The placement is the playtested one in `touch-controls.js`,
  unchanged.
- **The new HUD with the touch controls up** (`ui/theme.css`, `body:has(
  #mobile-controls:not([hidden]))`): each panel moves into a gap between the
  thumbs' buttons, at about twice its size, and the accessibility sizes still
  multiply:
  - class and health under the top-left FIRE;
  - ammo beside the weapon bar;
  - the kill feed top centre;
  - the message log left of centre;
  - the capture banner a little bigger.

  The vehicle cards and seat weapons are hidden there, since the touch
  layer has its own.
- **Left as they were:** the Figma frame's button arrangement (MOVE with USE,
  RELOAD, SIGHTS, FIRE, JUMP and CROUCH in one cluster, a ‹ weapon ›
  switcher). The touch layer's own placement was playtested and is
  documented thumb by thumb in `touch-controls.js`, so only its look changed.

**Checked, muted, on 5274:**
- At 844 x 390 the menu matched the frame. SIDE flipped United States /
  Italy on Anzio, and the settings sheet fitted after a slider width fix.
- At 740 x 360 with touch emulation, a Berlin battle had the restyled
  controls, MENU, the class panel top left, the minimap with tickets, and
  ammo by the weapons.
- MENU opened the phone in-game menu, and RESUME went back to the battle.
- At desktop size the stage menu shows and the phone one stays hidden.

**Not covered:** the other screens (MULTIPLAYER, OPTIONS, REPLAY, CREDITS)
are still the fitted stage on a phone. The frames drew only the menu and the
battle.

## The other phone screens, designed (2026-11-18)

The owner's "Yes, design them" after the phone menu and battle were built.
Eight frames at 844 x 390 in a new row under everything (y 15800 and
16300, table above). Each is the phone menu's own chrome (background, logo,
PLAY / MULTIPLAYER / REPLAY, More, the fan line) with its body built in the
same type and colours (Fira Sans in Figma; Trebuchet in the game).

- **Multiplayer / LAN:**
  - ONLINE (with a Soon chip), LAN and CREATE GAME, plus Join by code.
  - The room list, tagged LOBBY and LOCKED.
  - A side panel with your name, the host's address with Connect, and the
    friends' address with Copy link.
  - JOIN BERLIN42.
- **Join by code (keyboard up):** a phone held sideways loses its lower
  half to the keyboard, so the dialog is a sheet along the top: code and
  name side by side, the found-room line, Cancel and JOIN ROOM. The
  keyboard is drawn in.
- **Create game:**
  - The battlefields; the picture; game type as a four-way switch with its
    note.
  - Room code with New, your name, and CREATE GAME.
- **Lobby:**
  - Two side columns with HOST, YOU and READY.
  - A map card with the room chat folded to its last line and Open.
  - Switch side and START BATTLE.
  - Leave room with the status line.
- **Options / Video:**
  - Back and the OPTIONS title in place of the nav; the five tabs.
  - Two columns of rows; a select is a pill and a slider sits under its
    label.
  - The desktop's About panel becomes an i on each row, whose note opens
    under it (Anti-aliasing is drawn open).
- **Options / Touch controls:** CONTROLS on a phone. These are proposals,
  since the touch layer has fixed values today: look speed, invert look,
  button size, left-handed, the index-finger buttons, vibrate on hit, and a
  row saying a plugged-in keyboard or controller uses the game's bindings.
- **Replay:** filter chips (All rounds, Mine, Level), Open a recording, and
  the shared rounds as a sideways strip of cards with page dots.
- **Credits:** the six sections down the left, This project open on the
  right with the game's own wording, and the rights-holder button.

Not drawn: the phone Options' GAME, AUDIO and ACCESSIBILITY tabs (the
same rows in the same two columns), and portrait: every phone frame is
landscape, as the owner's two were.

## Phone screens in game (2026-11-18)

The owner's "Build them" for the eight phone frames above.

- **How:** each screen keeps its own markup.
  - On a phone held sideways (`PHONE_QUERY` in `ui/stage.js`,
    `(orientation: landscape) and (max-height: 520px)`), a screen that opts
    in (`fitStage(el, stage, { phone: true })`) stops being a scaled
    1920 x 1080 stage.
  - `ui/theme.css` lays its parts out in the phone's own pixels (the
    `.ph-screen` rules).
  - `ui/phone-bar.js` adds the phone menu's top bar in place of the stage's
    logo and navs: PLAY / MULTIPLAYER / REPLAY, or Back and the title, plus
    More, a sheet with the screens the bar has no room for.
  - The fan line shrinks to one line along the foot.
  - Every handler and all the state are the computer's.
- **MULTIPLAYER** (`.mp-screen`):
  - LAN is the rooms list, with the host address and name in one compact
    row and JOIN ROOM under it. On the right are the room server's status,
    the friends' link and Create LAN game. The hosting steps are hidden,
    except the note when no room server runs.
  - CREATE GAME is the battlefields, the picture with the game type
    switch, and the room code, name and CREATE GAME.
- **JOIN BY CODE** (`.jc-dialog`): a sheet along the top, code and name
  side by side, since the phone's keyboard takes the lower half.
- **OPTIONS** (`.op-screen`):
  - Two columns of compact rows, and the About panel is gone. In its place
    each row has an i that opens its note under it (`addRowNotes`); both are
    hidden on a computer.
  - CONTROLS on a phone is the touch section, `ui/touch-settings.js`
    (`bf42-touch`), live in the battle:
    - look speed and invert look (`touchLook`, at the touch look's two
      sites: `page-input.js` the drag, `touch-controls.js` the glide);
    - button size (`--touch-btn`, a zoom on the touch buttons and pads; not
      the SPAWN and MENU pills, which sit beside other things);
    - index-finger buttons (`touch-no-claw` hides the top-edge FIRE and
      AIM/ALT);
    - vibrate on hit (`hitBuzz` from `soldier-hud.js` `raiseHitIndication`);
    - a note that a plugged-in keyboard or controller uses the game's
      bindings.
  - Left-handed (in the frame) is not built: mirroring the touch layer's
    placement, which was tuned thumb by thumb.
- **REPLAY** (`.rpl-screen`): the feed over the whole body; it places
  itself from the area.
- **CREDITS** (`.cr-screen`): a section index (`.cr-index`, hidden on a
  computer) scrolls one panel. The introduction gives way to its
  rights-holder button.
- **The LOBBY** (`.lb-screen`, map.html): the two sides, the map card with
  chat and the Say box, Switch side and Leave room on the left, START BATTLE
  at the bottom right.
- **Tests:** `tests/test_touch_settings.py` (a record cleaned; look speed
  and invert).

Checked in the in-app browser:
- At 844 x 390: MULTIPLAYER's LAN and CREATE GAME tabs, JOIN BY CODE along
  the top, OPTIONS Video with i notes, CONTROLS as the touch section,
  CREDITS with its index scrolling the panel, REPLAY with the feed, and the
  lobby (room PHONE1 on the LAN server).
- At 740 x 360 with touch emulation, Large buttons zoomed to 1.2 and the
  index-finger pair was hidden. The SPAWN pill was pushed off the edge, so it
  and MENU were taken out of the zoom.
- At desktop size the stages scale as before, with no bar, the About panel,
  the keyboard table and no index.
- The test settings were removed from the browser.

Known: the phone screens have no menu-music toggle (it lives in the
stage's hidden nav).

## Custom game taken out of the new menu (2026-11-18)

The owner: "can you hide Custom game from the new menu? we don't need it".
- **Navs:** the button is gone from the top-right nav of SINGLEPLAYER
  (`play/sp-menu.js`), MULTIPLAYER, OPTIONS, REPLAY and CREDITS. Their navs
  now read Options, Replay, Credits (and the sound button).
- **Phone:** it is gone from the More sheets (`ui/phone-menu.js`,
  `ui/phone-bar.js`).
- **Classic UI:** keeps the original game's CUSTOM GAME (`play/front-end.js`,
  `?classicui=1`).

## This version's own keys in CONTROLS (2026-11-27)

The owner: "can you also add more of the keybindings to the options menu? Like
H for hide UI, Z, X for tank stuff, the sniper hold breath also had a key I
forgot, probably some more I forgot?"

The CONTROLS tables listed only the rows retail's pages have
(`controls-rows.js`), read from the player's profile. The page's own keys
were nowhere on the screen, except H, Q and Escape named in one sentence.
Each tab now ends with **This version's keys**: a sub-heading, then one row
per key, the key in the first box. They are fixed in code, so there is nothing
to rebind.

| Tab | Key | What it does | Listened for in |
|---|---|---|---|
| On foot | the profile's WALK key (LEFT SHIFT) | hold breath while aiming a scope | `local-player.js` `breathHold` |
| On foot | UP ARROW / DOWN ARROW | the bazooka sight's range, aimed | `launcher-sight.js` |
| On foot | NUM 9 | open the parachute (beside retail's 9) | `local-player.js` |
| Land and sea | Z | the tank gun sight | `tank-sight.js` |
| Land and sea | X | switch shell, AP / HE | `tank-sight.js` |
| Common | H | hide the HUD | `map.html` `setCinematic` |
| Common | E E E | take a friendly bot's seat at its door | `page-input.js` |
| Common | Q (hold) | the command wheel | `command-wheel.js` |
| Common | CAPS LOCK | the spawn screen (beside retail's Enter) | `page-input.js` |
| Common | ENTER, 1-9 | on the spawn screen: spawn, pick a point | `page-input.js` |
| Common | ESC | the menu | `page-input.js` |

- **The list.** It lives in `viewer-4x/own-keys.js`. The options screen runs
  in the front end, which does not load the sights' modules, so the codes are
  copied there rather than imported. `tests/test_own_keys.py` fails when a
  copy and the module that listens for it disagree.
- **Key names.** Spelled by `controls.js` `gameKeyName` (now exported), the
  same function the profile rows use, so both halves of a table read alike.
- **Hold breath** shows whatever key the profile binds to WALK.
- **The aircraft tab** has none; no key of the page's own is for flying.
- **Left out.** The tuning panels' keys (`ads.js`, `mg-feel.js`,
  `reflector-sight.js`, F7's combat audio panel) are developer tools, not the
  game's.
- **The classic UI** (`play/controls-screen.js`) is unchanged. It paints
  retail's own pages, which have no rows for these.
- **Checked** in the front end's OPTIONS > CONTROLS: the three tabs show the
  rows above, with no console errors.
- **Published** the same day to 1942reforged.com (version `01383d7c`): the
  three changed files (`own-keys.js`, `ui/options-modern.js`, `controls.js`)
  match the live site by sha256.

## Not done

- Every Figma frame is built in game, the phone ones included (Left-handed
  touch layout excepted). The phone OPTIONS GAME, AUDIO and ACCESSIBILITY
  tabs use the Video tab's layout; no frame drew them.
- The owner's name on Credits, the contact address, the final notice
  wording.
- The superphat recording's licence wording on Credits (the owner said it is
  free to use; check its Freesound page before publishing).

## Models and effects (2026-12-04)

The owner: "can you add this weapon to the credits" (the Sketchfab M1 Carbine,
https://sketchfab.com/3d-models/m1-carbine-d9edbccc56fe4b6db765ebc494dc2ceb,
by roelandvermeulen, CC Attribution) "and maybe some of the smoke, flame and
explosion too be credited if you used some of those assets". A new section,
"Models and effects", in `ui/credits-modern.js`:

- the M1 Carbine (features/m1-carbine), with its link, licence and what was
  changed, as CC BY asks;
- Unity Labs' Explosion01 and Explosion02 flipbooks, the only outside art in
  the blast effects (features/blast-effects; `blast-flip.webp`);
- @wolffo/three-fire (MIT), whose idea the close-up flame follows; no code
  was copied.

The smoke, the flame tongues, the atlas and the volume noise are made by
`make_blast_atlas.py` and the shaders themselves, from no outside art, so
they need no credit. Checked in the page: the section sits in the right
column, nothing overflows.
