/* The radio menu and the message log on the page: the overlay they draw on,
 * the F1..F8 keys, the voice lines, and the game events that write lines.
 *
 * The rules are in `radio.js` (what a key sends, what a message prints and
 * plays) and `chat-log.js` (the three sections, their timers and colours);
 * this is the page half -- fetching the extracted layouts, fonts, icons and
 * voices, and painting in the 800x600 virtual screen the HUD uses, at one
 * scale on both axes and anchored to the screen's edges the way `hud.js`
 * does (Local mod, `hudFrame`; retail stretches each axis, VHUD-11).
 *
 * The text chat line typed on K / L (`chat-input.js`) is painted here too,
 * in the same face and screen.
 *
 * Built once by the page. `page` hands in, as getters: `AUDIO_OFF`,
 * `audioBufferCache`, `audioListener`, `audioLoader`, `bust`,
 * `ensureAudioContext`, `extras`, `flags`, `gridRef`, `hudPaths`,
 * `localAlive`, `localName`, `localPosition`, `localTeam`, `MAPS_BASE`,
 * `masterVolume`, `radioIconType`, `roomSendChat`, `roomSendRadio`, `sprite`,
 * `teamNation`.
 */

import {
  RADIO_MESSAGES, CLOSEST_CONTROL_POINT, LOCAL_RANGE, ICON_ON_FOOT,
  pressRadioKey, isTeamMessage, remapLocal, closestControlPoint, radioChatText,
  radioPatch, RadioSpamLimit, radioGameMode, radioVars, visibleLeaves, leafText,
  nationStems,
} from './radio.js';
import {
  ChatLog, SECTION_CHAT, SECTION_INFO, SECTION_KILL, deathLines, captureLine,
  allPointsLine, rowGeometry, dividerGeometry, lineColor, playerChatLine,
} from './chat-log.js';
import { ChatInput, CHAT_BOX, promptText } from './chat-input.js';
import { GameplayAnnouncer, gamePlayMode, heartbeatUrls } from './announcer.js';
import { standDs3dPanner } from './ds3d-pan.js';
import { callOf, callSprite, createSupportCalls, expireCalls, hearCall } from './support-calls.js';
import { anchorOf, hudFrame, setAnchoredTransform } from './hud.js';
import { DISPLAY_NAMES } from './kit-swaps.js';

const VIRTUAL_W = 800;
const VIRTUAL_H = 600;

/** Local mod: the owner, 2026-11-13: "Don't stretch hud elements, rather try
 *  to place them based on screen formats." Everything here is drawn at one
 *  scale on both axes (`hud.js` `hudFrame`) and kept against its own edge.
 *  The radio strip (x 30..589) and the message log's box (x 0..620) are wider
 *  than a third of the screen, so their centres fall in the middle; both are
 *  left-set from the left edge and stay there, as the typed chat line under
 *  them does. The centre message is placed by its own rect (centred). */
const RADIO_ANCHOR = 'top-left';
const CHAT_ANCHOR = 'top-left';
const SAY_ANCHOR = 'left';

/** The eight 1-px copies the chat outline draws in black under each line
 *  (`chatOutline`, list data +0x1E, on at 0x0045F190). */
const OUTLINE = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

function xyz(p) {
  if (!p) return null;
  if (Array.isArray(p)) return { x: p[0], y: p[1], z: p[2] };
  return { x: p.x, y: p.y, z: p.z };
}

export function createComms(page) {
  const comms = {};
  const canvas = document.getElementById('comms-canvas');
  let radioLayout = null;
  let chatLayout = null;
  // Local mod (kit-swaps.js): a weapon from another game named as the kits
  // show it, over the chat layout's template names.
  let killNamesOf = null, killNamesCache = null;
  const killNames = () => {
    const base = chatLayout?.names ?? null;
    if (killNamesOf !== base) { killNamesOf = base; killNamesCache = { ...(base ?? {}), ...DISPLAY_NAMES }; }
    return killNamesCache;
  };
  let sounds = null;
  let font = null;
  const icons = new Map();
  const tinted = new Map();
  let chat = new ChatLog();
  const spam = new RadioSpamLimit();
  const radio = { category: 0, back: true, idle: 0 };
  /** `game.setRadioToolTip`: the heading under each button (`Radio/
   *  ShowRadioToolTip`). The shipped default profile turns it on; the owner's
   *  own profile turns it off, and his game shows the icons alone, so off is
   *  the page's default. The console word turns it back on. */
  let showToolTip = false;
  /** Whether the F1..F8 strip is drawn. A replay has no radio of its own to
   *  work (replay-feed.js turns it off); the message log still draws. */
  let radioShown = true;
  let centre = null;           // { text, until }
  let dirty = true;
  let lastSig = '';
  const lastAttack = new Map(); // victim id -> { killer, at }
  /** The line typed on K / L. */
  const say = new ChatInput({ send: sayLine });

  // --- loading ---------------------------------------------------------------

  const hudUrl = rel => `${page.hudPaths.url(rel)}${page.bust()}`;
  const sharedDir = () => (page.MAPS_BASE === 'maps' ? 'maps/_shared' : `${page.MAPS_BASE}/_shared`);

  function loadImage(src) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function load() {
    try {
      [radioLayout, chatLayout] = await Promise.all([
        fetch(hudUrl('radio-layout.json')).then(r => r.json()),
        fetch(hudUrl('chat-layout.json')).then(r => r.json()),
      ]);
    } catch (error) {
      console.warn('radio / chat layout unavailable', error);
      return;
    }
    chat = new ChatLog({ ...chatLayout.sections,
      timeUntilMessageRemoved: chatLayout.timeUntilMessageRemoved });
    const faceEntry = radioLayout.fontFiles?.standard6;
    const [meta, img] = await Promise.all([
      fetch(hudUrl(faceEntry?.glyphs ?? 'fonts/standard6.json')).then(r => r.json()).catch(() => null),
      loadImage(hudUrl(faceEntry?.file ?? 'fonts/standard6.png')),
    ]);
    if (meta && img) font = { meta, img };
    await Promise.all(Object.entries(radioLayout.icons || {}).map(async ([key, entry]) => {
      const icon = await loadImage(hudUrl(entry.file));
      if (icon) icons.set(key, icon);
    }));
    try {
      sounds = await fetch(`${sharedDir()}/voices/radio-sounds.json${page.bust()}`).then(r => r.json());
    } catch {
      sounds = null;
    }
    dirty = true;
  }
  comms.ready = load();

  // --- the radio state the menu reads -----------------------------------------

  /** The points the F4 page offers, in level order: every control point that
   *  can change hands (0x006D45A0 skips `unableToChangeTeam`), at most six.
   *  A capture-only flag is one of them (Midway's sea areas, Salerno's hill);
   *  the world lists those after its other flags, so the level's own order
   *  (`extras.controlPoints`) puts each back in its place. */
  function radioPoints() {
    const points = (page.flags || []).filter(f => f && !f.uncapturable && f.controlPointName != null);
    if (!points.some(f => f.captureOnly)) return points;
    const order = new Map((page.extras?.controlPoints || []).map((p, i) => [p?.name, i]));
    const at = f => order.get(f.controlPointName) ?? Infinity;
    return points.sort((a, b) => at(a) - at(b));
  }

  /** A point's name as the engine prints it: `Locale(controlPointName)`,
   *  the key through the lexicon (`SMALL_BRIDGE` -> "Stone Bridge"). */
  function pointLabel(flag) {
    const key = flag?.name ?? '';
    return chatLayout?.names?.[key] ?? key;
  }

  function gameMode() {
    return radioGameMode(page.extras?.gameplayMode);
  }

  function vars() {
    return radioVars(radioLayout, {
      category: radio.category,
      gameMode: gameMode(),
      iconType: page.radioIconType?.() ?? ICON_ON_FOOT,
      controlPointNames: radioPoints().slice(0, 6).map(f => pointLabel(f).toUpperCase()),
      showToolTip,
    });
  }

  comms.radioToolTip = () => showToolTip;
  comms.setRadioToolTip = on => {
    showToolTip = !!on;
    dirty = true;
    return showToolTip;
  };
  comms.setRadioShown = on => {
    radioShown = !!on;
    dirty = true;
    return radioShown;
  };

  /** The radio keys, `c_PIRadio1..8` in the control map — F1..F8 in the
   *  shipped maps, whatever an imported profile made them. The map hands
   *  the number over (`radioNumberOf`); comms only knows the radio's side.
   *  True when the key was the radio's (and was eaten). */
  comms.keydown = event => {
    const key = page.radioNumberOf?.(event.code) ?? 0;
    // A Ctrl held as the crouch key is no chord (page-input.js `gameCtrl`).
    if (!key || (event.ctrlKey && !event.gameCtrl) || event.metaKey || event.altKey) return false;
    event.preventDefault();
    // Local mod: with the new UI's command wheel (hold Q, command-wheel.js)
    // the F1..F8 menu is retired: the keys are still eaten (F5 must not
    // reload a battle) and do nothing. The classic UI and `?cmdwheel=0` keep it.
    if (comms.radioKeysOff) return true;
    if (event.repeat || !radioLayout) return true;
    const points = radioPoints();
    const next = pressRadioKey(radio, key, {
      gameMode: gameMode(),
      controlPoints: Math.min(6, points.length),
    });
    radio.category = next.category;
    radio.back = next.back;
    radio.idle = 0;
    dirty = true;
    if (next.message) send(next.message);
    return true;
  };

  /** The local player sends `id`: resolve CLOSEST, apply the vehicle remap,
   *  run the client's spam limit, then deliver it here the way the sender's
   *  own client does (its receive handler runs at once) and hand it to the
   *  room, whose server relays it to everyone else who should get it. */
  function send(id) {
    if (!page.localAlive?.()) return;
    const at = xyz(page.localPosition?.());
    let message = id;
    if (message === CLOSEST_CONTROL_POINT) {
      const pts = radioPoints().slice(0, 6).map(f => xyz(f.position)).filter(Boolean);
      message = at ? closestControlPoint(pts, at) : null;
      if (message == null) return;
    }
    if (!isTeamMessage(message)) message = remapLocal(message, page.radioIconType?.() ?? ICON_ON_FOOT);
    if (!spam.trySend()) return;
    const speaker = {
      name: page.localName?.() ?? 'Player',
      team: page.localTeam?.() ?? 0,
      position: at,
      local: true,
    };
    receive(message, speaker);
    page.roomSendRadio?.(message, isTeamMessage(message));
  }
  comms.send = send;

  /**
   * The spotter's own client on listing his marker (0x006a6540, ledger
   * SPOT-5): the log line (lexicon `PLAYER_CALLED_FOR_ARTILLERY`), then team
   * radio `id` (59) straight to the team send (0x006d41c0), not through the
   * key handler: no menu, no remap. The spam limit is inside that send, so
   * it is the keys' own counter: a spotter who marks faster than it allows
   * keeps his markers and his log lines and loses the radio call.
   */
  comms.callArtillery = (line, id) => {
    if (!page.localAlive?.()) return;
    const speaker = {
      name: page.localName?.() ?? 'Player',
      team: page.localTeam?.() ?? 0,
      position: xyz(page.localPosition?.()),
      local: true,
    };
    if (line && chat) {
      chat.add(SECTION_INFO, { text: line, team: speaker.team });
      dirty = true;
    }
    if (!spam.trySend()) return;
    receive(id, speaker);
    page.roomSendRadio?.(id, true);
  };

  /**
   * A radio message arriving (0x006D3400 team, 0x006D2790 shouted).
   * `speaker`: `{ name, team, position, local }`. Team radio is only ever
   * delivered to the speaker's team; a shout reaches anyone in 70 m but only
   * the speaker's team gets the line.
   *
   * `listener` is who hears it when that is not the page's own player: a
   * round replay's recording player (replay-feed.js), `{ team, silent }`.
   * The server has already chosen who got it, so no range is tested, and a
   * shout is placed at its speaker for the camera to hear; `silent` writes
   * the line without the voice (a log rebuilt after a seek).
   */
  function receive(id, speaker, listener = null) {
    const msg = RADIO_MESSAGES[id];
    if (!msg) return;
    // Both handlers return before the line and the voice unless the LOCAL
    // player is alive as well as the speaker: the BFPlayer alive byte +0xa9
    // (cleared on a death at 0x004946B2, set on a spawn at 0x004946E3) is
    // read for the listener at 0x006D344A (team radio) and 0x006D27DC (a
    // shout). So the spawn screen hears no radio. A replay's listener is the
    // recording's player, whose feed carries only what he got.
    if (!listener && page.localAlive && !page.localAlive()) return;
    const listenerTeam = listener ? listener.team ?? 0 : page.localTeam?.() ?? 0;
    // A teammate's "Medic!" or "Need repairs!" marks him for the local medic
    // or engineer (`support-calls.js`, HUD-25). A replay's listener is not
    // this page's player, so it raises nothing.
    if (!listener && !speaker.local && speaker.key != null) {
      hearCall(supportCalls, { msg: id, key: speaker.key, team: speaker.team, localTeam: listenerTeam,
                               localOnFoot: !!page.localOnFoot?.(), localKit: page.localKit?.() ?? null,
                               now: performance.now() / 1000 });
    }
    const team = msg.kind === 'team';
    let defend = false;
    let pointName = null;
    let gridAt = speaker.position;
    if (msg.cp != null) {
      const point = radioPoints()[msg.cp];
      if (!point) return;
      pointName = pointLabel(point);
      defend = point.team === speaker.team;
      gridAt = xyz(point.position) ?? gridAt;
    }
    if (team || speaker.team === listenerTeam) {
      const text = radioChatText(id, {
        name: speaker.name,
        grid: gridAt ? page.gridRef?.(gridAt.x, gridAt.z) : '',
        strings: radioLayout?.strings,
        pointName,
        defend,
      });
      if (text) {
        // The modern HUD's channel chip and name (hud-modern.js): the line's
        // own text after the speaker's "name: ", his grid square ("[E2] ",
        // team radio's) kept in front of it.
        const name = `${speaker.name}: `;
        const grid = /^\[[^\]]*\] /.exec(text)?.[0] ?? '';
        const rest = text.slice(grid.length);
        const body = rest.startsWith(name) ? grid + rest.slice(name.length) : text;
        chat.add(SECTION_CHAT, { text, team: speaker.team, buddy: isBuddy(speaker),
                                 parts: { kind: 'chat', channel: team ? 'radio' : 'shout', name: speaker.name, text: body } });
      }
    }
    dirty = true;
    const patch = radioPatch(id, defend);
    if (!patch || listener?.silent) return;
    if (patch.script === 'radio') {
      playVoice('radio', patch.patch, voiceOf(listenerTeam), null);
    } else {
      const here = listener ? null : xyz(page.localPosition?.());
      if (!speaker.local && here && speaker.position) {
        const d = Math.hypot(here.x - speaker.position.x, here.y - speaker.position.y,
          here.z - speaker.position.z);
        if (d > LOCAL_RANGE) return;
      }
      playVoice('local', patch.patch, voiceOf(speaker.team),
        speaker.local ? null : speaker.position);
    }
  }
  comms.receive = receive;

  // --- voices ------------------------------------------------------------------

  const missingVoices = new Set();

  /** A side's voice folder: its soldier's radio language (`teamVoice`),
   *  else its flag nation. */
  const voiceOf = team => (page.teamVoice ?? page.teamNation)?.(team);

  function voiceDirs(nation) {
    if (nation === false) return [];   // an unvoiced side (`teamVoice`)
    const shared = sharedDir();
    const dirs = [];
    if (nation && nation !== 'unknown') {
      dirs.push(`${shared}/voices/${nation}`);
      if (shared !== 'maps/_shared') dirs.push(`maps/_shared/voices/${nation}`);
    }
    dirs.push(`${shared}/voices/us`);
    return dirs;
  }

  async function voiceBuffer(url) {
    if (missingVoices.has(url) || !page.audioLoader) return null;
    const key = `radio:${url}`;
    let pending = page.audioBufferCache.get(key);
    if (!pending) {
      pending = page.audioLoader.loadAsync(`${url}${page.bust()}`).catch(() => {
        missingVoices.add(url);
        page.audioBufferCache.delete(key);
        return null;
      });
      page.audioBufferCache.set(key, pending);
    }
    return pending;
  }

  /**
   * One voice line. Team radio is a flat 2D line in the listener's own
   * language (`MenuRadioSound.ssc`, played by 0x006A5580). A shout is the
   * speaker's `SoldierVoice.ssc` patch in the speaker's language, in 3D on
   * his soldier: `minDistance 3` and a Distance -> Volume ramp, full to 10 m
   * and gone at 55 m -- a linear panner between those two distances. The
   * speaker's own shout is his own voice at his own ear. The side's
   * announcer (`GamePlay.ssc`) is flat 2D like the radio.
   *
   * Resolves to what played, `[{ dir, stem }]`, empty when nothing did.
   */
  async function playVoice(script, index, nation, position) {
    const played = [];
    if (page.AUDIO_OFF || !sounds || page.masterVolume() <= 0) return played;
    const patch = sounds[script]?.[index];
    if (!patch?.stems?.length) return played;
    const present = nationStems(sounds, patch, nation);
    if (!present.length) return played;
    page.ensureAudioContext();
    const listener = page.audioListener;
    if (!listener || listener.context.state === 'suspended') return played;
    // `randomPlay 1` picks one sample; otherwise every sample is a layer.
    const stems = patch.random
      ? [present[Math.floor(Math.random() * present.length)]]
      : present;
    for (const stem of stems) {
      let buffer = null;
      let from = null;
      for (const dir of voiceDirs(nation)) {
        buffer = await voiceBuffer(`${dir}/${stem}.mp3`);
        if (buffer) { from = dir; break; }
      }
      if (!buffer) continue;
      playBuffer(listener, buffer, patch, position);
      played.push({ dir: from, stem });
    }
    return played;
  }

  // --- the side's announcer ---------------------------------------------------

  const announcer = new GameplayAnnouncer();
  /** The level the latches belong to: a new one starts them again. */
  let announcerLevel = null;

  /**
   * One of the side's announcer lines, `GamePlay.ssc` patch `index` (0 a
   * point won, 1 lost, 2 heavy casualties, 3 tickets low, 4 leaving the
   * combat area), in `team`'s language: the client loads the script with the
   * local side's radio language (0x006A5BB0) and triggers it flat, the way
   * 0x006A5510 does. Null when the tree's manifest carries no announcer (it
   * was extracted before it did), so a caller can keep its own; otherwise a
   * promise of what played.
   */
  comms.playGameplay = (index, team = page.localTeam?.() ?? 0) => {
    if (!sounds?.gameplay?.[index]?.stems?.length) return null;
    return playVoice('gameplay', index, voiceOf(team), null);
  };

  /**
   * One drawn frame of the announcer's own lines (`announcer.js`): heavy
   * casualties, tickets low and leaving the combat area. `state` is what
   * `GameplayAnnouncer.frame` reads, less the mode, which is the level's.
   * Returns the patch indices it triggered.
   */
  comms.gameplayFrame = state => {
    if (announcerLevel !== page.extras) {
      announcerLevel = page.extras;
      announcer.reset();
    }
    const fired = announcer.frame({
      ...state, mode: gamePlayMode(page.extras?.gameplayMode),
    });
    for (const index of fired) comms.playGameplay(index, state.team);
    setHeartbeat(announcer.heartbeat);
    return fired;
  };

  // --- the heartbeat -----------------------------------------------------------

  /** `Heartbeats.ssc` as the tree's manifest has it, else vanilla's own: the
   *  loop and the identity ramps its two map channels go through. */
  const HEARTBEAT_DEFAULT = { stem: 'heartbeatloop', pitch: [0, 1, 0, 1], volume: [0, 1, 0, 1] };
  const heart = { source: null, gain: null, pending: false };
  const rampOf = ([a = 0, b = 1, base = 0, delta = 1] = [], x) =>
    (x <= a ? base : x >= b ? base + delta : base + delta * ((x - a) / (b - a)));

  /** The heartbeat's state for this frame (`announcer.js` `heartbeatLevel`):
   *  null releases the loop, a level starts it if it is not sounding and sets
   *  its gain and rate. Flat 2D, like the rest of the menu's scripts. */
  function setHeartbeat(level) {
    if (level === null || level === undefined || page.AUDIO_OFF || page.masterVolume() <= 0) {
      if (heart.source) {
        try { heart.source.stop(); heart.source.disconnect(); heart.gain.disconnect(); } catch (_) {}
      }
      heart.source = null;
      heart.gain = null;
      return;
    }
    const script = sounds?.heartbeat ?? HEARTBEAT_DEFAULT;
    const volume = Math.min(1, Math.max(0, rampOf(script.volume, level)));
    const rate = Math.max(0.01, rampOf(script.pitch, level));
    if (heart.source) {
      heart.gain.gain.value = volume * page.masterVolume();
      heart.source.playbackRate.value = rate;
      return;
    }
    if (heart.pending) return;
    const listener = page.audioListener;
    if (!listener || listener.context.state === 'suspended') return;
    heart.pending = true;
    const urls = heartbeatUrls(sharedDir(), sounds, script.stem);
    (async () => {
      let buffer = null;
      for (const url of urls) {
        buffer = await voiceBuffer(url);
        if (buffer) break;
      }
      heart.pending = false;
      // Stopped while it loaded, or started by another frame: the next frame
      // that wants it starts it.
      if (!buffer || heart.source || announcer.heartbeat === null) return;
      const ctx = listener.context;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = volume * page.masterVolume();
      source.connect(gain);
      gain.connect(listener.getInput());
      try { source.start(); } catch (_) { return; }
      heart.source = source;
      heart.gain = gain;
    })();
  }
  /** What the heartbeat is doing, for the `?data` hook and the tests. */
  comms.heartbeatState = () => ({
    level: announcer.heartbeat,
    playing: !!heart.source,
    gain: heart.gain?.gain.value ?? 0,
    rate: heart.source?.playbackRate.value ?? 0,
  });

  function playBuffer(listener, buffer, patch, position) {
    const ctx = listener.context;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = page.masterVolume();
    source.connect(gain);
    let panner = null;
    if (position && patch.ramp) {
      panner = ctx.createPanner();
      panner.distanceModel = 'linear';
      panner.refDistance = patch.ramp[0];
      panner.maxDistance = patch.ramp[1];
      panner.rolloffFactor = 1;
      // DirectSound's pan, not a head (`ds3d-pan.js`).
      standDs3dPanner(panner, listener.matrixWorld?.elements,
                      position.x, position.y + 1.6, position.z);
      gain.connect(panner);
    }
    (panner ?? gain).connect(listener.getInput());
    source.onended = () => {
      try { source.disconnect(); gain.disconnect(); panner?.disconnect(); } catch (_) {}
    };
    try { source.start(); } catch (_) {}
  }

  // --- the game's lines --------------------------------------------------------

  const strings = () => chatLayout?.strings;

  /** A line is green only when its player is on the reader's buddy list
   *  (`BfMap+0x13C`, 0x00468680); the engine has no special case for the
   *  reader himself, so his own lines take his team's colour. The viewer has
   *  no buddy list yet, so this is the hook one would answer through. */
  const isBuddy = player => !!(player && page.isBuddy?.(player));

  /**
   * A soldier died. `victim` and `killer` are `{ id, name, team, local,
   * vehicle, weapon }` (`vehicle` the template the killer sat in, if any,
   * `weapon` the hand weapon he holds); `killer` null for a death nobody
   * caused. `how` is the killing damage's `{ weapon, splash, roadkill }`,
   * which picks the kill line's bracketed word (`chat-log.js` `killStamp`).
   *
   * An ordinary kill prints the killer's line in his colour under his flag
   * (score event 3); the victim's own death is the no-message kind (5). A team
   * kill prints `killer killed a teammate` and the victim's `is no more` (6
   * then 4), both team 0. A death with no killer, or by one's own hand, is
   * `is no more` (4). The victim also gets the line in the centre of his
   * screen (0x006A88E0) when he is the local player.
   */
  comms.onKill = (victim, killer, how = null) => {
    const { lines, centre: centreText } = deathLines(victim, killer, strings(), killNames(), how);
    for (const { text, team, who, icon, iconAt, parts } of lines) {
      chat.add(SECTION_KILL, { text, team, buddy: isBuddy(who === 'killer' ? killer : victim), icon, iconAt, parts });
    }
    if (victim.local && centreText) {
      // Local mod: the line's parts ride with it, for the modern HUD's
      // centre message (hud-modern.js): the killer's line, or a plain one.
      const parts = lines.find(l => l.text === centreText)?.parts ?? { kind: 'plain', local: true };
      centre = { text: centreText, parts, until: performance.now() + (chatLayout?.killMessage?.seconds ?? 10) * 1000 };
    }
    dirty = true;
  };

  /** Remember who last hit a player and with what (`how`, as `onKill` takes
   *  it), so a death the page only notices later (the local soldier's Armor
   *  running out) still names its killer and his weapon. `killerId` is the
   *  same attacker as the page's player ids, which is what the round's score
   *  needs to credit him (`round-state.js` `kill`). */
  comms.noteAttack = (victimId, killer, how = null, killerId = null) => {
    lastAttack.set(victimId, { killer, killerId, how, at: performance.now() });
  };
  /** The last attack on `victimId` inside `withinMs`: `{ killer, killerId,
   *  how }`. */
  comms.lastAttack = (victimId, withinMs = 5000) => {
    const hit = lastAttack.get(victimId);
    return hit && performance.now() - hit.at <= withinMs ? hit : null;
  };
  comms.lastAttacker = (victimId, withinMs = 5000) => comms.lastAttack(victimId, withinMs)?.killer ?? null;

  // --- a teammate's call for a medic or an engineer (HUD-25) ------------------

  const supportCalls = createSupportCalls();
  /** The call a player's name tag pulses for ('medic', 'engineer' or null). */
  comms.callFor = key => {
    const now = performance.now() / 1000;
    expireCalls(supportCalls, now);
    return callOf(supportCalls, key, now);
  };
  /** The sprite a teammate's minimap marker draws instead of his arrow, or
   *  null: his call's, while the local player is on foot with its kit. */
  comms.callSpriteFor = key => {
    const now = performance.now() / 1000;
    expireCalls(supportCalls, now);
    return callSprite(supportCalls, key, now,
                      { localOnFoot: !!page.localOnFoot?.(), localKit: page.localKit?.() ?? null });
  };

  /** A control point changed hands: the game-information line, to everyone,
   *  and the all-points line when one side now holds every point. `flags`
   *  is what "every point" is read from: the page's own, or a recorded
   *  round's points as they stood (replay-feed.js). */
  comms.onCapture = (point, team, flags = page.flags) => {
    if (team !== 1 && team !== 2) return;
    chat.add(SECTION_INFO, { text: captureLine(pointLabel(point), team, strings()), team });
    const points = (flags || []).filter(f => f && f.controlPointName != null);
    if (points.length && points.every(f => (f === point ? team : f.team) === team)) {
      chat.add(SECTION_INFO, { text: allPointsLine(team, strings()), team: 0 });
    }
    dirty = true;
  };

  /** A plain line (a room message, a join): game information, no team. */
  comms.info = (text, team = 0) => {
    chat.add(SECTION_INFO, { text, team, parts: { kind: 'info', text } });
    dirty = true;
  };

  /** A chat-section line exactly as it was shown -- a recorded round's chat
   *  box (replay-feed.js), which already carries the `name: ` and any team
   *  word -- in the team's colour under its flag. */
  comms.chatLine = (text, team = 0, parts = null) => {
    chat.add(SECTION_CHAT, { text, team, parts: parts ?? chatParts(text) });
    dirty = true;
  };

  // --- the typed line (K / L) -------------------------------------------------

  /** Enter on a non-empty line. In a room the room sends it (the UDP
   *  sidecar's `ChatFragmentEvent`s, CHAT-1/CHAT-2) and writes the sender's
   *  own line, which the server never echoes (CHAT-4). With no room to take
   *  it, the line goes straight into this page's log as the local player's
   *  chat, in the shape a received one has. */
  function sayLine(line, team) {
    if (page.roomSendChat?.(line, team)) return;
    if (!line.trim()) return;
    const side = page.localTeam?.() ?? 0;
    const shown = playerChatLine(page.localName?.() ?? 'Player', line,
      { teamOnly: !!team, team: side, strings: chatLayout?.strings });
    comms.chatLine(shown, side, { kind: 'chat', channel: team ? 'team' : 'all', name: page.localName?.() ?? 'Player', text: line });
    // Local mod: the line as shown, for the page's round recording.
    page.onSaid?.(shown, side);
  }

  /** K (`c_PISayAll`, false) or L (`c_PISayTeam`, true). */
  comms.sayOpen = (team = false) => {
    say.open(team);
    dirty = true;
    return true;
  };
  /** Whether the typed line has the keyboard. */
  comms.sayCaptures = () => say.isOpen;
  /** A key while the line is open: true (swallowed), `'pass'` (a browser
   *  chord, left alone) or false (the line is shut). */
  comms.sayKeydown = event => {
    const taken = say.keydown(event);
    if (taken) dirty = true;
    return taken;
  };
  comms.sayClose = () => {
    say.close();
    dirty = true;
  };
  comms.sayState = () => say.state();

  /** The message log itself, for the `chat.*` console words
   *  (console-commands.js). Replaced once the layout loads. */
  comms.chatLog = () => chat;
  /** The lexicon the log prints with, for anyone writing the same words
   *  elsewhere (the replay's timeline): `{ strings, names }`, null until the
   *  layout has loaded. */
  comms.lexicon = () => (chatLayout ? { strings: chatLayout.strings ?? null, names: chatLayout.names ?? null } : null);

  comms.clear = () => {
    chat.clear();
    say.close();
    centre = null;
    radio.category = 0;
    radio.back = true;
    dirty = true;
  };

  // --- per frame -------------------------------------------------------------

  comms.tick = dt => {
    chat.tick(dt);
    if (say.tick(dt)) dirty = true;
    spam.tick(dt);
    // The open page's own timeout node: it runs while a page is open and
    // closes it after `Radio/RadioTimeOut` (TimeOutCommandInterface
    // 0x006D2480 returns to the strip, or to off).
    if (radio.category !== 0 && radio.category !== 8 && radioLayout) {
      radio.idle += dt;
      const limit = radioLayout.defaults?.['Radio/RadioTimeOut'] ?? 60;
      if (radio.idle > limit) {
        radio.category = radio.back ? 0 : 8;
        radio.idle = 0;
        dirty = true;
      }
    }
    if (centre && performance.now() > centre.until) {
      centre = null;
      dirty = true;
    }
  };

  // --- painting --------------------------------------------------------------

  function atlas(rgb) {
    const key = rgb.map(v => Math.round(v * 255)).join(',');
    let c = tinted.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = font.img.width;
    c.height = font.img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(font.img, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = `rgb(${key})`;
    ctx.fillRect(0, 0, c.width, c.height);
    tinted.set(key, c);
    return c;
  }

  function measure(text) {
    let w = 0;
    for (const ch of text) {
      const g = font.meta.glyphs[ch.charCodeAt(0)];
      if (g) w += g[0] + g[1] + g[2];
    }
    return w;
  }

  /** Glyphs on a baseline, in one colour. */
  function glyphs(ctx, text, x, baseline, rgb) {
    const sheet = atlas(rgb);
    let pen = x;
    for (const ch of text) {
      const g = font.meta.glyphs[ch.charCodeAt(0)];
      if (!g) continue;
      const [left, width, right, ascent, x0, y0, x1, y1] = g;
      if (ch !== ' ' && width > 0 && y1 > y0) {
        ctx.drawImage(sheet, x0, y0, x1 - x0, y1 - y0, pen + left, baseline - ascent, x1 - x0, y1 - y0);
      }
      pen += left + width + right;
    }
  }

  function text(ctx, str, x, baseline, rgb, outline) {
    if (outline) for (const [dx, dy] of OUTLINE) glyphs(ctx, str, x + dx, baseline + dy, [0, 0, 0]);
    glyphs(ctx, str, x, baseline, rgb);
  }

  /** A line in the log's face for another painter of the same 800 x 600
   *  space (the scout box, `map-spotter.js`): `y` is the line's top. Answers
   *  the width drawn, 0 while the face is on its way. */
  comms.text = (ctx, str, x, y, rgb = [1, 1, 1], outline = true) => {
    if (!font || !str) return 0;
    text(ctx, str, Math.round(x), Math.round(y) + font.meta.baseline, rgb, outline);
    return measure(str);
  };

  /** Point the context at the virtual screen for an anchor (set per paint). */
  let place = () => {};

  function paintRadio(ctx) {
    place(anchorOf(null, [VIRTUAL_W, VIRTUAL_H], radioLayout.anchor ?? RADIO_ANCHOR));
    const v = vars();
    for (const { el, alpha } of visibleLeaves(radioLayout, v)) {
      if (alpha <= 0) continue;
      const [x, y, w, h] = el.rect;
      ctx.globalAlpha = alpha;
      if (el.kind === 'picture') {
        const img = icons.get(el.texture);
        if (img) ctx.drawImage(img, x, y, w, h);
      } else if (el.kind === 'text' && font) {
        const str = leafText(el, v);
        if (!str) continue;
        const rgb = (el.color || [1, 1, 1]).slice(0, 3);
        const tw = measure(str);
        // BfOutlineStyle centres in its rect (the file pairs it with a
        // BfLeftOutlineStyle for left-set text); a plain Style is left-set.
        const tx = el.outline || el.align === 'center' ? x + (w - tw) / 2 : x;
        text(ctx, str, Math.round(tx), y + font.meta.baseline, rgb, el.outline);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Local mod: the pictures a log line can carry (`icons/hud/icon_<name>.png`),
   *  loaded on first use; null until one has arrived. */
  const lineIcons = new Map();
  function lineIcon(name) {
    let img = lineIcons.get(name);
    if (!img) {
      img = new Image();
      img.onload = () => { dirty = true; };
      img.src = `${page.iconsBase ?? 'icons'}/hud/icon_${name}.png`;
      lineIcons.set(name, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  /** Local mod: a chat line's parts read back off its retail text (a line
   *  from a recording or a room carries none of its own): `name [team]: text`
   *  is team chat, `name: text` all. */
  function chatParts(text) {
    const s = String(text ?? '');
    const team = /^(.+?) \[[^\]]+\]: (.*)$/s.exec(s);
    if (team) return { kind: 'chat', channel: 'team', name: team[1], text: team[2] };
    const all = /^(.+?): (.*)$/s.exec(s);
    if (all) return { kind: 'chat', channel: 'all', name: all[1], text: all[2] };
    return { kind: 'info', text: s };
  }

  /** Local mod (hud-modern.js): with the modern HUD on, the log and the
   *  F-key strip's idle root are its to draw, and the centre kill message
   *  (`centreKill`); this canvas keeps an open radio menu and the typed line. */
  comms.modern = false;
  /** Local mod (modern-hud.js `putRetailAway`): in a modern battle the game's
   *  centre kill line stays off the class screen too; the log stays there. */
  comms.retailAway = false;
  /** Local mod: the F1..F8 radio menu retired for the command wheel (map.html
   *  sets it with the new UI's wheel on): the keys do nothing, the menu and
   *  its strip are never drawn. The wheel's lines still go out by `send`. */
  comms.radioKeysOff = false;
  /** The log's rows with their parts, for the modern HUD. */
  comms.logRows = () => chat.rows().rows;
  /** The centre kill message while it lasts, `{ text, parts }`, for the
   *  modern HUD; null when none is up. */
  comms.centreKill = () => (centre && performance.now() <= centre.until
    ? { text: centre.text, parts: centre.parts ?? { kind: 'plain', local: true }, until: centre.until } : null);
  comms.version = () => chat.version;
  comms.pointLabel = flag => pointLabel(flag);
  /** Local mod (command-wheel.js): the F4 page's points as the wheel offers
   *  them (`22 + index`, at most six, the order `send` resolves CLOSEST
   *  against), their names and owners, and which is nearest him now. */
  comms.wheelPoints = () => {
    const flags = radioPoints().slice(0, 6);
    const points = flags.map((f, i) => ({ id: 22 + i, name: pointLabel(f), team: f.team ?? 0 }));
    const at = xyz(page.localPosition?.());
    const pts = flags.map(f => xyz(f.position)).filter(Boolean);
    const closest = at && pts.length === flags.length ? closestControlPoint(pts, at) : null;
    return { points, closest };
  };
  comms.gameMode = () => gameMode();

  function paintChat(ctx) {
    const { rows: allRows, dividers: allDividers } = chat.rows();
    const rows = comms.modern ? [] : allRows;
    const dividers = comms.modern ? [] : allDividers;
    place(anchorOf(chatLayout.box, [VIRTUAL_W, VIRTUAL_H], chatLayout.anchor ?? CHAT_ANCHOR));
    // The divider: a white 1-px column at the box's x 5, black either side
    // and black end caps (`menu/InGame`'s BfTransformNodeSize).
    for (const d of dividers) {
      const g = dividerGeometry(chatLayout, d.firstRow, d.count);
      ctx.fillStyle = '#000';
      ctx.fillRect(g.x - 1, g.y - 1, 3, g.h + 2);
      ctx.fillStyle = '#fff';
      ctx.fillRect(g.x, g.y, 1, g.h);
    }
    for (const row of rows) {
      const g = rowGeometry(chatLayout, row.row);
      if (row.team === 1 || row.team === 2) {
        const flag = page.sprite?.(`flag_ticket_${page.teamNation?.(row.team)}`);
        if (flag) ctx.drawImage(flag, ...g.flag);
      }
      if (!font) continue;
      // A headshot's icon in the killer's team colour (the owner's art:
      // Axis red, Allies blue, the ticket numbers' own), else the neutral one.
      const pic = row.icon
        ? (row.icon === 'headshot' && (row.team === 1 || row.team === 2)
          ? lineIcon(`headshot_${row.team === 1 ? 'axis' : 'allies'}`) : null) ?? lineIcon(row.icon)
        : null;
      if (pic && row.iconAt != null) {
        // Local mod: the line's icon (a headshot) drawn in it, before the
        // character `iconAt`, a line high. The team icons are pixel art (the
        // owner's), drawn unsmoothed like the log's own face; a painted one is
        // smoothed.
        const head = row.text.slice(0, row.iconAt), tail = row.text.slice(row.iconAt);
        const rgb = lineColor(chatLayout, row);
        text(ctx, head, g.textX, g.baseline, rgb, true);
        const size = font.meta.lineHeight + 3;
        let x = g.textX + measure(head);
        let y = g.baseline - font.meta.baseline - 2;
        let w = size, h = size;
        ctx.save();
        const pixelArt = pic.naturalWidth <= 32;
        ctx.imageSmoothingEnabled = !pixelArt;
        if (!pixelArt) ctx.imageSmoothingQuality = 'high';
        if (pixelArt) {
          // Every art pixel a whole block of screen pixels, on the screen's
          // grid. Art that fits in a line (the owner's 9 px icons) goes at
          // the font's own pixel size, or a whole multiple of it, so its
          // pixels are the letters' pixels; taller art at the whole-number
          // scale nearest a line's height.
          const m = ctx.getTransform();
          const sx = Math.abs(m.a) || 1, sy = Math.abs(m.d) || 1;
          const k = Math.floor(size / pic.naturalHeight);
          const n = Math.max(1, Math.round((k >= 1 ? k : size / pic.naturalHeight) * sy));
          w = pic.naturalWidth * n / sx;
          h = pic.naturalHeight * n / sy;
          // Centred on the line, then snapped to the device grid.
          y += (size - h) / 2;
          x = (Math.round(m.a * x + m.e) - m.e) / m.a;
          y = (Math.round(m.d * y + m.f) - m.f) / m.d;
        }
        ctx.drawImage(pic, x, y, w, h);
        ctx.restore();
        text(ctx, tail, Math.round(x + w + 3), g.baseline, rgb, true);
      } else {
        text(ctx, row.text, g.textX, g.baseline, lineColor(chatLayout, row), true);
      }
    }
    // Local mod: under the modern HUD the centre kill message is its own
    // (hud-modern.js `.hm-killed`), in the new UI's type, not the game's
    // bitmap font (the owner, 2026-11-30: "this font isn't part of the new UI").
    if (centre && font && !comms.modern && !comms.retailAway) {
      place(anchorOf(chatLayout.killMessage.rect, [VIRTUAL_W, VIRTUAL_H], chatLayout.killMessage.anchor ?? null));
      const [x, y, w] = chatLayout.killMessage.rect;
      const tw = measure(centre.text);
      text(ctx, centre.text, Math.round(x + (w - tw) / 2), y + font.meta.baseline,
        chatLayout.killMessage.color, true);
    }
  }

  /** The open line: the prompt over the text, the caret at its glyph. */
  function paintSay(ctx) {
    if (!say.isOpen || !font) return;
    place(anchorOf([CHAT_BOX.prompt[0], CHAT_BOX.prompt[1], CHAT_BOX.edit[2], CHAT_BOX.edit[1] + CHAT_BOX.edit[3] - CHAT_BOX.prompt[1]],
      [VIRTUAL_W, VIRTUAL_H], SAY_ANCHOR));
    const rgb = CHAT_BOX.color;
    const [px, py] = CHAT_BOX.prompt;
    text(ctx, promptText(say.team, chatLayout?.names), px, py + font.meta.baseline, rgb, true);
    const [ex, ey] = CHAT_BOX.edit;
    const baseline = ey + font.meta.baseline;
    text(ctx, say.text, ex, baseline, rgb, true);
    if (say.caretShown()) {
      const cx = ex + measure(say.text.slice(0, say.cursor));
      ctx.fillStyle = `rgb(${rgb.map(v => Math.round(v * 255)).join(',')})`;
      ctx.fillRect(cx, baseline - font.meta.baseline, CHAT_BOX.caretWidth, font.meta.lineHeight);
    }
  }

  comms.paint = (stageW, stageH) => {
    if (!canvas || !stageW || !stageH) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // The canvas sits over the spawn screen (map.css, the menu/InGame chain
    // puts the chat and the kill lines after it); the F-key strip is
    // menu/RadioMenu's, whose order against the spawn screen is not read, so
    // it stays off there, as it was when the whole canvas sat underneath.
    // (Never with the F1..F8 menu retired: no strip, no open menu.)
    const radioUp = !comms.radioKeysOff && radioShown && !page.deployActive?.() && (!comms.modern || radio.category !== 0);
    const sig = `${chat.version}|${comms.modern}|${comms.retailAway}|${radio.category}|${stageW}x${stageH}@${dpr}|${centre?.text ?? ''}|${icons.size}|${!!font}`
      + `|${page.radioIconType?.() ?? 0}|${radioPoints().map(f => f.team).join('')}|${radioUp}`
      + `|${say.version}|${say.caretShown()}`;
    if (!dirty && sig === lastSig) return;
    dirty = false;
    lastSig = sig;
    const cw = Math.round(stageW * dpr);
    const ch = Math.round(stageH * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    // Local mod: one scale on both axes, each part at its own anchor (`place`).
    const frame = hudFrame(stageW, stageH, [VIRTUAL_W, VIRTUAL_H]);
    place = anchor => setAnchoredTransform(ctx, frame, anchor, dpr);
    place([0, 0]);
    ctx.imageSmoothingEnabled = false;
    if (chatLayout) paintChat(ctx);
    if (radioLayout && radioUp) paintRadio(ctx);
    // Local mod: under the modern HUD the typed line is its chat bar
    // (hud-modern.js), not the game's prompt.
    if (!comms.modern) paintSay(ctx);
    say.tabSwitches = !!comms.modern;
  };

  /** For the test hooks: the log's rows and the menu's state. */
  comms.state = () => ({
    category: radio.category,
    back: radio.back,
    rows: chat.rows().rows.map(r => ({ row: r.row, section: r.section, text: r.text, team: r.team, buddy: r.buddy })),
    centre: centre?.text ?? null,
    say: say.state(),
    ready: !!(radioLayout && chatLayout && font),
  });

  return comms;
}
