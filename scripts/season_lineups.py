"""Save a finished Fantrax season's daily lineups with what each player did, for the matchup pages.

  .venv/bin/python scripts/season_lineups.py 2026

Needs data/cache/ (see backtest_fetch.py). Every matchup is scored again from the saved lines first,
and nothing is written unless every score comes out as Fantrax recorded it. A category total can still be off by
a run or so where MLB corrected a play later; those are listed.
From 2027 the site keeps its own lineups, so this is only for the last Fantrax season.
"""
import json
import pathlib
import sys
from collections import Counter, defaultdict

from common import db_connect
from scoring import CATEGORIES, add_up, categories, compare, shortfalls

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "cache"
SLOT = {"001": "C", "002": "1B", "003": "2B", "004": "3B", "005": "SS", "008": "INF", "012": "OF", "014": "UT", "015": "SP", "016": "RP", "017": "P"}
PITCH = {"SP", "RP", "P"}


def main() -> int:
    year = int(sys.argv[1])
    ids = {f: v["mlb_id"] for f, v in json.loads((ROOT / "data" / "player_ids.json").read_text()).items()}
    with db_connect() as conn:
        conn.read_only = True
        weeks = conn.execute("select period, start_date::text, end_date::text from periods where year = %s order by 1", (year,)).fetchall()
        games = conn.execute("""select period, home_id, away_id, home_w, home_l, home_t, home_stats, away_stats from matchups
                                where year = %s order by period, id""", (year,)).fetchall()
        team = dict(conn.execute("select team_id, franchise_id from fantrax_teams where year = %s", (year,)).fetchall())
        both_ways = {r[0] for r in conn.execute("select id from players where primary_pos = 'TWP'")}
        day_of = {pk: d for pk, d in ((g["pk"], g["date"]) for g in json.loads((CACHE / "schedule.json").read_text()) if g["detail"] != "Postponed")}
    lines = defaultdict(lambda: {"bat": Counter(), "pit": Counter()})
    for path in (CACHE / "boxes").glob("*.json"):
        for p in json.loads(path.read_text()):
            for side in ("bat", "pit"):
                if p[side]:
                    lines[day_of[int(path.stem)], p["id"]][side].update(p[side])
                    lines[day_of[int(path.stem)], p["id"]][side + "?"] = True

    names, out, used = {}, defaultdict(lambda: defaultdict(dict)), defaultdict(list)
    for period, start, end in weeks:
        for path in sorted((CACHE / "lineups").glob("*.json")):
            if not start <= path.stem <= end:
                continue
            spots = {}
            for r in json.loads(path.read_text()):
                slot = SLOT[r["slot"]] if r["status"] == "1" else {"2": "BN", "3": "IL"}[r["status"]]
                key = (team[r["team"]], ids[r["player"]])
                names[key[1]] = r["name"]
                if spots.get(key, "BN") in ("BN", "IL"):  # Ohtani is listed twice; keep his active slot
                    spots[key] = slot
            for (t, pid), slot in spots.items():
                did = lines.get((path.stem, pid))
                bat = did["bat"] if did and "bat?" in did else None
                pit = did["pit"] if did and "pit?" in did else None
                if pid not in both_ways:  # hitting spots count hitting, pitching spots count pitching
                    if slot in PITCH:
                        bat = None
                    elif slot != "BN":
                        pit = None
                if slot == "IL":
                    continue
                if slot != "BN":
                    used[period, t] += [x for x in (bat, pit) if x]
                small = lambda c: {k: v for k, v in c.items() if v}
                row = [pid, slot] + ([small(bat) if bat is not None else 0] if bat is not None or pit is not None else []) + ([small(pit)] if pit is not None else [])
                out[period][t].setdefault(path.stem, []).append(row)

    wrong, close = [], []
    for period, home, away, w, l, t, hs, as_ in games:
        h, a = add_up(used[period, home]), add_up(used[period, away])
        got = compare(categories(h), categories(a), shortfalls(h), shortfalls(a))
        off = [c for ours, theirs in ((categories(h), hs), (categories(a), as_)) for c in CATEGORIES if abs(float(ours[c] or 0) - float(theirs.get(c, 0))) > 0.006]
        if got != (w, l, t):
            wrong.append((period, home, away, got, (w, l, t)))
        elif off:
            close.append((period, home, away, off))
    print(f"{len(games) - len(wrong)} of {len(games)} scores come out as recorded", *wrong, "category totals slightly off:", *close, sep="\n")
    if wrong:
        return 1
    path = ROOT / "data" / f"lineups_{year}.json"
    path.write_text(json.dumps({"names": names, "both": sorted(both_ways & names.keys()), "weeks": out}, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {path.name}, {path.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
