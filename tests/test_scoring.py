"""Run: .venv/bin/python -m unittest discover tests"""
import pathlib
import sys
import unittest
from fractions import Fraction as F

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
from match_players import norm  # noqa: E402
from scoring import CATEGORIES, add_up, categories, compare, shortfalls  # noqa: E402


class Scoring(unittest.TestCase):
    def test_rates_come_from_summed_totals(self):
        t = categories(add_up([{"AB": 4, "H": 2, "TB": 5, "BB": 1}, {"AB": 6, "H": 1, "TB": 1, "SF": 1, "HBP": 1}]))
        self.assertEqual(t["AVG"], F(3, 10))
        self.assertEqual(t["OPS"], F(5, 13) + F(6, 10))

    def test_innings_are_counted_in_outs(self):
        t = categories(add_up([{"OUTS": 19, "ER": 2, "PH": 5, "PBB": 1}, {"OUTS": 2, "ER": 1, "PH": 1}]))
        self.assertEqual((t["ERA"], t["WHIP"]), (F(81, 21), F(21, 21)))

    def test_nothing_played_has_no_rates(self):
        t = categories(add_up([]))
        self.assertEqual([c for c in CATEGORIES if t[c] is None], ["AVG", "OPS", "ERA", "WHIP"])

    def test_low_is_good_for_losses_era_whip(self):
        base = dict.fromkeys(CATEGORIES, F(1))
        self.assertEqual(compare(base, base), (0, 0, 12))
        self.assertEqual(compare({**base, "L": F(0), "ERA": F(2), "HR": F(3)}, base), (2, 1, 9))

    def test_no_value_loses_to_a_value(self):
        base = dict.fromkeys(CATEGORIES, F(1))
        self.assertEqual(compare({**base, "ERA": None}, base), (0, 1, 11))
        self.assertEqual(compare(base, {**base, "AVG": None}), (1, 0, 11))

    def test_missing_a_minimum_forfeits_that_side(self):
        short = shortfalls(add_up([{"AB": 99, "OUTS": 75}]))
        self.assertEqual(short, {"R", "HR", "RBI", "SB", "AVG", "OPS"})
        self.assertEqual(len(shortfalls(add_up([{"AB": 100, "OUTS": 74}]))), 6)
        base = dict.fromkeys(CATEGORIES, F(1))
        self.assertEqual(compare(base, base, short, set()), (0, 6, 6))
        self.assertEqual(compare(base, base, set(), short), (6, 0, 6))

    def test_names(self):
        self.assertEqual(norm("Ronald Acuña Jr."), norm("Ronald Acuna"))


if __name__ == "__main__":
    unittest.main()
