#!/usr/bin/env python3
"""A LAN game: the 4x viewer and a room server, reachable from this network.

    python3 lan_game.py                      # port 5280, Berlin
    python3 lan_game.py 5280 --level berlin --viewer viewer-4x

Starts the room server (`server/server.mjs`, the netcode's own, on
127.0.0.1-reachable port `--room-port`) and the viewer's static server
(`serve_viewer.py`, every interface, `/netcode` passed through to the room
server), then prints the links to open on each machine. The two die together
on Ctrl-C or SIGTERM. features/lan-multiplayer.

The page joins a room with `?room=`: everyone who opens a link with the same
room code is in the same match; the room server puts each on a side.
"""

from __future__ import annotations

import argparse
import signal
import socket
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent


def lan_address() -> str:
    """This machine's address on the network it routes out of (no packet is sent)."""
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("10.255.255.255", 1))
        return probe.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        probe.close()


def port_busy(port: int) -> bool:
    """Something already listens on `port` (this machine, any interface)."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.5)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("port", nargs="?", type=int, default=5280)
    ap.add_argument("--viewer", default="viewer-4x", help="the viewer tree, under tools/bf1942-models")
    ap.add_argument("--old-sim", action="store_true",
                    help="run the room on the old viewer tree's game code (the server's own imports)")
    ap.add_argument("--level", default="berlin", help="the room server's level (a maps/ folder)")
    ap.add_argument("--map", default="Berlin", help="the level's name on the page's ?map=")
    ap.add_argument("--mod", default="bf1942")
    ap.add_argument("--room", default="LAN")
    ap.add_argument("--room-port", type=int, default=8797)
    ap.add_argument("--retail-speed", action="store_true",
                    help="the room moves humans at retail's walk and run, not the 4x page's (a check)")
    args = ap.parse_args()

    # A port already taken means another copy (or something else) would
    # answer the links this one prints: say so and stop, rather than print
    # links to someone else's server (2026-11-15: the owner's Terminal copy
    # printed its links while a copy started by Claude held the port).
    busy = [p for p in (args.port, args.room_port) if port_busy(p)]
    if busy:
        sys.exit(f"lan_game: port {', '.join(map(str, busy))} is already in use. Stop the other copy "
                 f"(see `lsof -nP -iTCP:{busy[0]} -sTCP:LISTEN`) or pick other ports "
                 f"(`lan_game.py 5290 --room-port 8798`).")

    viewer = (HERE / args.viewer).resolve()
    # The room runs the same game code as the pages it serves (three-hook.mjs
    # `SIM_TREE`): the server's own imports name `../viewer`, and the old tree's
    # soldier, hulls and collider disagreeing with the 4x pages' came back as
    # corrections (stuck getting out of a hull, jumping about inside buildings,
    # 2026-11-17). `--old-sim` keeps the old tree's.
    sim_env = dict(os.environ)
    if not args.old_sim:
        sim_env["SIM_TREE"] = viewer.name
    kids = [
        subprocess.Popen(["node", "--import", (HERE / "server" / "three-hook.mjs").as_uri(),
                          str(HERE / "server" / "server.mjs"), "--port", str(args.room_port),
                          "--viewer", str(viewer), "--default-level", args.level,
                          # The 4x page's own walk and run (stamina.js walkScale
                          # 3/2 m/s, runScale 6.5/6 m/s), so the room agrees.
                          *([] if args.retail_speed else ["--human-speed", f"{1.5},{6.5 / 6:.6f}"])],
                         env=sim_env),
        subprocess.Popen([sys.executable, str(HERE / "serve_viewer.py"), str(args.port), str(viewer),
                          "--netcode", str(args.room_port)]),
    ]

    def stop(*_: object) -> None:
        for kid in kids:
            if kid.poll() is None:
                kid.terminate()
        for kid in kids:
            try:
                kid.wait(timeout=5)
            except subprocess.TimeoutExpired:
                kid.kill()
        sys.exit(0)

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)

    # Ready when both listen; either one dying first is the end.
    deadline = time.monotonic() + 60
    while not (port_busy(args.port) and port_busy(args.room_port)):
        if any(kid.poll() is not None for kid in kids) or time.monotonic() > deadline:
            print("lan_game: a server did not start (its error is above).", file=sys.stderr)
            stop()
        time.sleep(0.5)
    host = lan_address()
    base = f"http://{host}:{args.port}/map.html?map={quote(args.map)}&mod={quote(args.mod)}&room={quote(args.room)}"
    print(f"""
  LAN game ready ({args.map}, room {args.room})
    this machine   http://127.0.0.1:{args.port}/map.html?map={quote(args.map)}&mod={quote(args.mod)}&room={quote(args.room)}&name=Host
    other machine  {base}&name=Guest
    rooms          http://{host}:{args.port}/netcode/rooms

  Every visit shows in the log below with the visitor's address: a line
  starting {host} is this machine, any other is the other machine.
""", flush=True)

    while all(kid.poll() is None for kid in kids):
        time.sleep(1)
    stop()


if __name__ == "__main__":
    main()
