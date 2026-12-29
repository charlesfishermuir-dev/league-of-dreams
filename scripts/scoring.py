"""The league's own scoring: turn box-score lines into category totals and matchup results.

Pure functions only (no network, no database), so live scoring and the backtest share the same rules.
"""
from collections import Counter
from collections.abc import Iterable
from fractions import Fraction

CATEGORIES = ["R", "HR", "RBI", "SB", "AVG", "OPS", "W", "L", "SV", "K", "ERA", "WHIP"]
LOWER_WINS = {"L", "ERA", "WHIP"}
PITCHING = {"W", "L", "SV", "K", "ERA", "WHIP"}
MIN_AT_BATS, MIN_OUTS = 100, 25 * 3  # per scoring period; falling short loses that whole side
_COUNTING = {"R", "HR", "RBI", "SB", "W", "L", "SV", "K"}


def add_up(lines: Iterable[dict]) -> Counter:
    """Sum the raw numbers (AB, H, OUTS, ER, ...) from any mix of batting and pitching lines."""
    total = Counter()
    for line in lines:
        total.update(line)
    return total


def categories(t: Counter) -> dict[str, Fraction | None]:
    """The 12 category values, exact. A rate with nothing to divide by (no at-bats, no innings) is None."""
    ratio = lambda a, b: Fraction(a, b) if b else None
    out = {c: Fraction(t[c]) for c in CATEGORIES if c in _COUNTING}
    out["AVG"] = ratio(t["H"], t["AB"])
    obp = ratio(t["H"] + t["BB"] + t["HBP"], t["AB"] + t["BB"] + t["HBP"] + t["SF"])
    slg = ratio(t["TB"], t["AB"])
    out["OPS"] = None if obp is None else obp + (slg or 0)
    out["ERA"] = ratio(27 * t["ER"], t["OUTS"])
    out["WHIP"] = ratio(3 * (t["PH"] + t["PBB"]), t["OUTS"])
    return {c: out[c] for c in CATEGORIES}


def shortfalls(t: Counter) -> set[str]:
    """Categories a team forfeits for missing the period's at-bat or innings minimum. Apply only to finished periods."""
    out = set()
    if t["AB"] < MIN_AT_BATS:
        out |= set(CATEGORIES) - PITCHING
    if t["OUTS"] < MIN_OUTS:
        out |= PITCHING
    return out


def compare(home: dict, away: dict, home_forfeits: set[str] = frozenset(),
            away_forfeits: set[str] = frozenset()) -> tuple[int, int, int]:
    """Categories won, lost and tied by the home team. Having no value loses to having one.

    The minimums follow the league's written rule. No team missed one in a 2026 matchup, so that part
    hasn't been checked against Fantrax. If both teams forfeit a category it is scored normally (our choice).
    """
    w = l = t = 0
    for c in CATEGORIES:
        h, a = home[c], away[c]
        if (c in home_forfeits) != (c in away_forfeits):
            w, l = (w, l + 1) if c in home_forfeits else (w + 1, l)
        elif h == a:
            t += 1
        elif a is None or (h is not None and (h < a if c in LOWER_WINS else h > a)):
            w += 1
        else:
            l += 1
    return w, l, t
