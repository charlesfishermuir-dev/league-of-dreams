"""Checks the draft-pick scoring on made-up players, so it never depends on real downloads."""
import sys
import json
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import draft_values as dv  # noqa: E402


def hitter(n, **over):
    return {"PA": 600, "AB": 540, "R": 60 + n % 40, "HR": 10 + n % 25, "RBI": 55 + n % 45, "SB": n % 20, "AVG": .240 + (n % 30) / 1000, "OPS": .700 + (n % 50) / 500} | over


def pitcher(n, **over):
    p = {"IP": 150.0, "W": 6 + n % 9, "L": 5 + n % 7, "SV": 0, "K": 120 + n % 80, "ERA": 3.4 + (n % 12) / 10, "WHIP": 1.1 + (n % 20) / 100} | over
    return p | {"L/IP": p["L"] / p["IP"]}


class DraftValues(unittest.TestCase):
    def test_innings_use_thirds(self):
        self.assertAlmostEqual(dv.innings("162.1"), 162 + 1 / 3)
        self.assertEqual(dv.innings("70.0"), 70)

    def test_better_seasons_score_higher(self):
        players = {n: hitter(n) for n in range(400)}
        players[900] = hitter(0, R=130, HR=58, RBI=140, SB=30, AVG=.310, OPS=1.010)
        players[901] = hitter(0, PA=40, AB=36, R=2, HR=0, RBI=1, SB=0, AVG=.150, OPS=.400)
        v = dv.score(players, "hit")
        self.assertEqual(max(v, key=v.get), 900)
        self.assertLess(v[901], 0)

    def test_exactly_a_leagues_worth_of_players_have_value(self):
        v = dv.score({n: hitter(n, R=40 + n * .2, HR=n * .1) for n in range(400)}, "hit")
        self.assertEqual(sum(x >= 0 for x in v.values()), dv.ROSTERED["hit"])

    def test_not_pitching_is_not_rewarded(self):
        players = {n: pitcher(n) for n in range(300)}
        players[900] = pitcher(0, IP=186.0, W=11, L=9, K=223, ERA=3.14, WHIP=1.14)
        players[901] = pitcher(0, IP=2.0, W=0, L=0, K=1, ERA=3.9, WHIP=1.2)
        v = dv.score(players, "pit")
        self.assertGreater(v[900], v[901])

    def test_later_picks_are_expected_to_give_less(self):
        curve = dv.expected([(p, max(0, 8 - p * .1)) for p in range(1, 61)])
        self.assertGreater(curve(1), curve(20))
        self.assertGreaterEqual(curve(20), curve(60))
        self.assertGreaterEqual(curve(60), 0)

    def test_two_way_seasons_count_twice(self):
        self.assertEqual(dv.both_ways(12.0, 5.0), 17.0)
        self.assertEqual(dv.both_ways(12.0, -20.0), 12.0)
        self.assertEqual(dv.both_ways(-3.0, -20.0), -3.0)

    def test_value_since_the_draft(self):
        data = json.loads((Path(dv.ROOT) / "data" / "draft_values.json").read_text())
        rows = [(int(y), p) for y, picks in data["years"].items() for p in picks.values()]
        for year, p in rows:
            s = p["since"]
            self.assertLessEqual(s["value"], p["total"] + .01, f"{p['name']} in {year}")
            self.assertTrue(all(year <= z <= data["through"] for z in s["good"]))
            again = [y for y, x in rows if x["id"] == p["id"] and y > year]
            if again and s["good"]:  # a season only counts for the latest team to draft him
                self.assertLess(max(s["good"]), min(again), f"{p['name']} in {year}")


if __name__ == "__main__":
    unittest.main()
