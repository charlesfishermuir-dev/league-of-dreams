import pathlib
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
from check_updates import behind, problems, unreachable  # noqa: E402

JULY = datetime(2027, 7, 4, 20, tzinfo=timezone.utc)
JANUARY = datetime(2027, 1, 4, 20, tzinfo=timezone.utc)


def seen(now, hours, **other):
    return {d: now - timedelta(hours=other.get(d, hours)) for d in ("matchups", "rosters", "transactions", "own_scoring")}


class Watchdog(unittest.TestCase):
    def test_fresh_data_is_fine(self):
        self.assertEqual(problems(seen(JULY, 1), False, JULY), [])

    def test_one_stale_kind_is_named(self):
        self.assertEqual(problems(seen(JULY, 1, rosters=5), False, JULY), ["Rosters: last updated 5 hours ago."])

    def test_a_quiet_winter_day_is_fine_but_two_are_not(self):
        self.assertEqual(problems(seen(JANUARY, 30), False, JANUARY), [])
        self.assertEqual(len(problems(seen(JANUARY, 60), False, JANUARY)), 3)

    def test_never_updated(self):
        self.assertIn("Rosters: never updated.", problems({**seen(JULY, 1), "rosters": None}, False, JULY))

    def test_scores_that_stop_during_games_are_caught_in_minutes(self):
        ago = lambda m: JULY - timedelta(minutes=m)
        self.assertIsNone(behind(ago(5), ago(90), True, JULY))
        self.assertEqual(behind(ago(20), ago(90), True, JULY), "Scores are behind during games: last updated 20 minutes ago.")
        self.assertIsNone(behind(ago(20), ago(90), False, JULY))  # Fantrax's come every five minutes, often late
        self.assertIsNone(behind(ago(600), None, True, JULY))  # no games on
        self.assertIsNone(behind(ago(600), ago(5), True, JULY))  # just started
        self.assertIn("never", behind(None, ago(90), True, JULY))

    def test_pages_and_the_feed_are_named_when_they_dont_open(self):
        self.assertEqual(unreachable(lambda url, sign: None), [])
        self.assertEqual(unreachable(lambda url, sign: "Timeout" if "standings" in url else None), ["The site's standings page doesn't open: Timeout"])
        self.assertEqual(unreachable(lambda url, sign: "it answered 503" if "statsapi" in url else None), ["MLB's stats feed doesn't answer: it answered 503"])

    def test_after_the_switch_only_our_own_scoring_counts(self):
        self.assertEqual(problems(seen(JULY, 100, own_scoring=1), True, JULY), [])
        self.assertEqual(len(problems(seen(JULY, 1, own_scoring=9), True, JULY)), 1)


if __name__ == "__main__":
    unittest.main()
