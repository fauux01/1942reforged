// Local mod (features/deploy-list, "Multiplayer off online"): what this copy
// of the game offers. The tree's own copy offers everything: the LAN game
// (`lan_game.py`) and a room server behind `/netcode`. The public site
// (1942reforged.com, the owner 2026-11-18: "can we just disable multiplayer
// for now?") has no room server, so `deploy_list.py` ships this file with
// `multiplayer: false`: the MULTIPLAYER tabs are hidden (`.mp-off`,
// ui/theme.css), the menu never opens that tab (`play/front-end.js`), and a
// room or sidecar link on `map.html` goes back to the menu.
export const SITE = Object.freeze({ multiplayer: true });
