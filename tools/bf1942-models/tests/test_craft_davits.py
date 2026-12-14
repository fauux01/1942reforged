"""`viewer-4x/craft-davits.js`: deck bots and landing craft in their davits
(features/bot-boats-and-beaching, 2026-12-14). A man on a deck over open
water, and only there, is a deck man; he is sent to the deck by the nearest
davit he has seen a craft in, and keeps his own order off the deck; a bot helm
waits in the davit for a crew, but never past the longest wait.

`craft-davits.js` and `doctrine-landing.js` import no three.js and no DOM,
so node runs them straight from the tree.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

HARNESS = r"""
import { DECK_BOARD, onShipDeck, deckOrder, holdForCrew, boardingCraft, crewSeat, boardFromDeck } from '%(viewer)s/craft-davits.js';
const out = {};
// Water at 20; open sea (bed at 0) for x < 100, an island (bed at 25) beyond. A deck at 25 for |z| < 10, x < 100.
const collider = {
  waterLevel: 20,
  heightfield: { height: x => (x < 100 ? 0 : 25) },
  surfaceHeight: (x, z) => (x >= 100 ? 25 : Math.abs(z) < 10 ? 25 : 0),
};
out.deck = [onShipDeck([0, 26, 0], collider), onShipDeck([0, 18.6, 0], collider), onShipDeck([150, 26, 0], collider)];
// A craft hangs at (0, 22, 14), off the deck's edge.
const craft = (seatId, isRoot, occupiedBy = null, held = true) =>
  ({ vehicleId: 'lcvp', template: 'Lcvp', seatId, isRoot, held, occupiedBy, pos: [0, 22, 14] });
const order = { kind: 'WPMoveTo', point: [500, 0], radius: 20, noMount: true, area: 'beach' };
const bot = { position: [0, 26, -5], world: { collider }, vehicleCandidates: [craft('Lcvp', true)] };
const w = deckOrder(bot, order, 0);
out.wait = { point: w.point, radius: w.radius, noMount: w.noMount, area: w.area, same: deckOrder(bot, order, 1) === w,
             urgencyFar: w.urgency(0, -5), urgencyThere: w.urgency(w.point[0], w.point[1]) };
// Off the deck, his own order.
const ashore = { position: [150, 26, 0], world: { collider }, vehicleCandidates: [] };
out.ashore = deckOrder(ashore, order, 2) === order;
// The helm waits for a crew of `crew`, then goes; and goes at `maxWait` whoever is aboard.
const helm = { };
const m = { vehicleId: 'lcvp', seatId: 'Lcvp' };
const seats = n => [craft('Lcvp', true, 'me'), ...[1, 2, 3, 4, 5].map(i => craft(`P${i}`, false, i <= n ? `p${i}` : null))];
out.crew = [holdForCrew(helm, m, seats(0), 0), holdForCrew(helm, m, seats(2), 5), holdForCrew(helm, m, seats(3), 6)];
const lone = {};
out.timeout = [holdForCrew(lone, m, seats(0), 0), holdForCrew(lone, m, seats(0), DECK_BOARD.maxWait + 0.1)];
// Nobody new boarding for `idle` s: he goes with who is aboard; a new man restarts the count.
const idler = {}, I = DECK_BOARD.idle;
out.idle = [holdForCrew(idler, m, seats(1), 0), holdForCrew(idler, m, seats(1), I - 1), holdForCrew(idler, m, seats(2), I - 0.5),
            holdForCrew(idler, m, seats(2), 2 * I - 1), holdForCrew(idler, m, seats(2), 2 * I)];
// A craft let go of its davit: no wait.
out.released = holdForCrew({}, m, seats(0).map(c => ({ ...c, held: false })), 0);
// Three craft in reach: the one with most aboard and a free seat is filled; ties go to the lowest id; a full one is not.
const seat = (id, occ, x = 0) => ({ vehicleId: id, template: 'Lcvp', held: true, occupiedBy: occ, pos: [x, 22, 14], isRoot: false });
out.boarding = [
  boardingCraft([0, 26, 0], [seat('b', null), seat('b', null), seat('a', null), seat('c', 'x'), seat('c', null)]),
  boardingCraft([0, 26, 0], [seat('b', null), seat('a', null)]),
  boardingCraft([0, 26, 0], [seat('c', 'x'), seat('a', null)]),
  boardingCraft([0, 26, 0], [seat('far', null, 1000)]),
];
// Spawns: a man spawned at craft 'b' while 'a' has a helm and free seats joins 'a'; the helm of an empty craft first.
const row = (id, seatId, drives, occ) => ({ id: `${id}:${seatId}`, vehicleId: id, seatId, drives, template: 'Lcvp', held: true, occupiedBy: occ, pos: [0, 22, 14] });
const fleet = [row('a', 'helm', true, 'h'), row('a', 'p1', false, null), row('b', 'helm', true, null), row('b', 'p1', false, null)];
out.spawn = [crewSeat(fleet[2], fleet).id, crewSeat(fleet[2], fleet.map(r => ({ ...r, occupiedBy: null }))).id,
             crewSeat({ ...fleet[2], held: false }, fleet).id];
// A deck man within Use's reach of a held craft's free seat presses Use for it; not one out of reach, nor ashore.
const near = { team: 1, position: [0, 26, 8], world: { collider }, vehicleCandidates: [{ ...craft('Lcvp', true), id: 'lcvp:Lcvp', hullTeam: 0 }] };
const far = { team: 1, position: [0, 26, -9], world: { collider }, vehicleCandidates: near.vehicleCandidates };
const enemy = { team: 2, position: [0, 26, 8], world: { collider }, vehicleCandidates: [{ ...near.vehicleCandidates[0], hullTeam: 1 }] };
out.board = [boardFromDeck(near) && near.enterRequest.vehicleId, boardFromDeck(far), boardFromDeck(enemy)];
out.config = DECK_BOARD;
console.log(JSON.stringify(out));
"""


class CraftDavits(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        proc = subprocess.run(["node", "--input-type=module", "-e", HARNESS % {"viewer": VIEWER.as_posix()}],
                              capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise AssertionError(proc.stderr)
        cls.out = json.loads(proc.stdout)

    def test_a_deck_is_over_open_water_and_above_it(self):
        self.assertEqual(self.out["deck"], [True, False, False])

    def test_a_deck_man_waits_on_the_deck_by_the_davit_free_to_board(self):
        w = self.out["wait"]
        x, z = w["point"]
        # On the deck (|z| < 10), on the davit's side, not out over the water where the craft hangs.
        self.assertLess(abs(z), 10)
        self.assertGreater(z, 5)
        self.assertEqual(w["radius"], self.out["config"]["spot"])
        self.assertFalse(w["noMount"])
        self.assertEqual(w["area"], "beach")
        self.assertTrue(w["same"])
        self.assertEqual(w["urgencyFar"], 1)
        self.assertEqual(w["urgencyThere"], 0)

    def test_ashore_his_own_order_stands(self):
        self.assertTrue(self.out["ashore"])

    def test_deck_men_fill_one_craft_at_a_time(self):
        self.assertEqual(self.out["boarding"], ["c", "a", "a", None])

    def test_a_deck_man_beside_a_craft_boards_it(self):
        self.assertEqual(self.out["board"], ["lcvp:Lcvp", False, False])

    def test_spawns_crew_one_craft_at_a_time(self):
        self.assertEqual(self.out["spawn"], ["a:p1", "a:helm", "b:helm"])

    def test_the_helm_waits_for_a_crew_and_not_forever(self):
        crew = self.out["config"]["crew"]
        self.assertEqual(crew, 4)
        self.assertEqual(self.out["crew"], [True, True, False])
        self.assertEqual(self.out["timeout"], [True, False])
        self.assertFalse(self.out["released"])
        self.assertEqual(self.out["idle"], [True, True, True, True, False])
        self.assertLess(self.out["config"]["idle"], self.out["config"]["maxWait"])


if __name__ == "__main__":
    unittest.main()
