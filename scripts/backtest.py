"""Re-score the whole 2026 season with our own engine and compare every matchup with Fantrax's result.

  .venv/bin/python scripts/backtest_fetch.py lineups   (once, with "boxes" too)
  .venv/bin/python scripts/backtest.py [-v]            -v lists every category that differs

Reads the database; never writes to it.
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import timedelta

from common import ROOT, db_connect
from scoring import CATEGORIES, add_up, categories, compare, shortfalls

CACHE = ROOT / "data" / "cache"
ACTIVE, HITTING = "1", "10"


def daily_lines() -> dict:
    """(date, MLB id) -> {'bat': Counter, 'pit': Counter}, adding doubleheaders together."""
    dates = {g["pk"]: g["date"] for g in json.loads((CACHE / "schedule.json").read_text()) if g["state"] == "Final"}
    out = defaultdict(lambda: {"bat": Counter(), "pit": Counter()})
    for path in (CACHE / "boxes").glob("*.json"):
        for p in json.loads(path.read_text()):
            for kind in ("bat", "pit"):
                if p[kind]:
                    out[dates[int(path.stem)], p["id"]][kind].update(p[kind])
    return out


def main() -> int:
    verbose = "-v" in sys.argv
    ids = {f: v["mlb_id"] for f, v in json.loads((ROOT / "data" / "player_ids.json").read_text()).items()}
    lines = daily_lines()
    with db_connect() as conn:
        conn.read_only = True
        team_of = dict(conn.execute("select team_id, franchise_id from fantrax_teams where year = 2026").fetchall())
        periods = conn.execute("select period, start_date, end_date from periods where year = 2026 order by 1").fetchall()
        matchups = conn.execute("""select period, home_id, away_id, home_w, home_l, home_t, home_stats, away_stats
                                   from matchups where year = 2026 and status = 'final' order by 1""").fetchall()
    totals, forfeits, missing = {}, {}, Counter()
    for period, start, end in periods:
        raw = defaultdict(list)
        for i in range((end - start).days + 1):
            day = str(start + timedelta(days=i))
            for r in json.loads((CACHE / "lineups" / f"{day}.json").read_text()):
                if r["status"] != ACTIVE:
                    continue
                if r["player"] not in ids:
                    missing[r["name"]] += 1
                elif (day, ids[r["player"]]) in lines:
                    # Fantrax lists a two-way player (Ohtani) twice, once per group, so each row counts one side.
                    # On our own site he'll hold one slot, and that slot must count both.
                    raw[team_of[r["team"]]].append(lines[day, ids[r["player"]]]["bat" if r["group"] == HITTING else "pit"])
        for team, rows in raw.items():
            total = add_up(rows)
            totals[period, team], forfeits[period, team] = categories(total), shortfalls(total)

    same_result = same_cats = n_cats = 0
    off, winner_flips = Counter(), 0
    for period, home, away, w, l, t, hs, as_ in matchups:
        ours = compare(totals[period, home], totals[period, away], forfeits[period, home], forfeits[period, away])
        same_result += ours == (w, l, t)
        sign = lambda a, b: (a > b) - (a < b)
        flip = sign(ours[0], ours[1]) != sign(w, l)
        winner_flips += flip
        if ours != (w, l, t):
            print(f"period {period}: {home} v {away}: ours {ours}, Fantrax {(w, l, t)}{'  WINNER DIFFERS' if flip else ''}")
        for team, theirs in ((home, hs), (away, as_)):
            for c in CATEGORIES:
                mine, n_cats = totals[period, team][c], n_cats + 1
                if mine is not None and c in theirs and abs(float(mine) - theirs[c]) < 0.000002:
                    same_cats += 1
                else:
                    off[c] += 1
                    if verbose:
                        print(f"   period {period} team {team} {c}: ours {mine and round(float(mine), 6)}, Fantrax {theirs.get(c)}")
    print(f"\nMatchup scores identical: {same_result} of {len(matchups)}  (different winner: {winner_flips})")
    print(f"Category totals identical: {same_cats} of {n_cats}   differences by category: {dict(off)}")
    for period, home, away, *_ in matchups:
        if forfeits[period, home] or forfeits[period, away]:
            print(f"Below a minimum, period {period}: {home} {sorted(forfeits[period, home])} v {away} {sorted(forfeits[period, away])}")
    if missing:
        print("Active but unmatched players (days):", dict(missing))
    return 0 if same_result == len(matchups) else 1


if __name__ == "__main__":
    sys.exit(main())
