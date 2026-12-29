"""Replay all of 2026 through the real database and compare with what Fantrax recorded.

  TEST_DATABASE_URL=postgresql://... .venv/bin/python tests/replay_2026.py

Only for a throwaway copy of the database: it rewrites the league tables there. Needs data/cache/ (see backtest_fetch.py).
"""
import json
import os
import pathlib
import sys
from collections import defaultdict
from datetime import date, timedelta

import psycopg

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import live  # noqa: E402
from scoring import CATEGORIES  # noqa: E402

URL = os.environ["TEST_DATABASE_URL"]
assert "127.0.0.1" in URL or "localhost" in URL, "Refusing to run against a remote database"
SLOT = {"001": "C", "002": "1B", "003": "2B", "004": "3B", "005": "SS", "008": "INF", "012": "OF", "014": "UT", "015": "SP", "016": "RP", "017": "P"}
CACHE = ROOT / "data" / "cache"


def main() -> int:
    ids = {f: v["mlb_id"] for f, v in json.loads((ROOT / "data" / "player_ids.json").read_text()).items()}
    conn = psycopg.connect(URL, autocommit=True)
    conn.execute("update league_config set year = 2026, live = false")
    conn.execute("truncate own_periods, own_matchups, own_standings, lineup_days, lineup_spots, roster_spots, player_lines, mlb_games cascade")
    conn.execute("insert into own_periods select * from periods where year = 2026")
    conn.execute("""insert into own_matchups (year, period, stage, home_id, away_id)
                    select year, period, stage, home_id, away_id from matchups where year = 2026 and stage = 'regular'""")
    team = dict(conn.execute("select team_id, franchise_id from fantrax_teams where year = 2026").fetchall())
    known = {r[0] for r in conn.execute("select id from players")}
    missing = {(i, v) for v, i in ((v, i) for v, i in ids.items()) if i not in known}
    print("rostered in 2026 but not in our player list:", missing or "none")

    days, spots = set(), {}
    for path in sorted((CACHE / "lineups").glob("*.json")):
        for r in json.loads(path.read_text()):
            slot = SLOT[r["slot"]] if r["status"] == "1" else {"2": "BN", "3": "IL"}[r["status"]]
            key = (team[r["team"]], path.stem, ids[r["player"]])
            days.add(key[:2])
            if spots.get(key, "BN") in ("BN", "IL"):  # Ohtani is listed twice; keep his active slot
                spots[key] = slot
    with conn.cursor() as cur:
        cur.executemany("insert into lineup_days values (%s, %s)", list(days))
        cur.executemany("insert into lineup_spots values (%s, %s, %s, %s)", [(*k, v) for k, v in spots.items() if k[2] in known])
    live.refresh_games(conn, date(2026, 3, 25), date(2026, 9, 27))
    day_of = dict(conn.execute("select pk, day from mlb_games").fetchall())
    live.save_lines(conn, [(int(p.stem), day_of[int(p.stem)], True, json.loads(p.read_text())) for p in (CACHE / "boxes").glob("*.json")])

    conn.execute("analyze")  # a live database keeps these statistics up to date by itself

    # Score it the way it would have happened: once in the middle and once after every week.
    for start, end in conn.execute("select start_date, end_date from own_periods where year = 2026 order by period").fetchall():
        live.score(conn, 2026, start + timedelta(days=3))
        live.score(conn, 2026, end + timedelta(days=1))

    key = "select period, home_id, away_id, home_w, home_l, home_t, winner_id, status from {} where year = 2026"
    ours = {(r[0], frozenset(r[1:3])): r for r in conn.execute(key.format("own_matchups"))}
    theirs = {(r[0], frozenset(r[1:3])): r for r in conn.execute(key.format("matchups"))}
    flip = lambda r, home: r[3:] if r[1] == home else (r[4], r[3], *r[5:])
    bad = [(k, ours.get(k), theirs.get(k)) for k in ours.keys() | theirs.keys()
           if k not in ours or k not in theirs or flip(ours[k], theirs[k][1]) != theirs[k][3:]]
    print(f"matchups: {len(theirs) - len(bad)} of {len(theirs)} identical (score, winner, playoff pairings)", bad or "")
    q = "select franchise_id, place, wins, losses, ties, playoff_seed, finish from {} where year = 2026 order by place"
    a, b = conn.execute(q.format("own_standings")).fetchall(), conn.execute(q.format("team_seasons")).fetchall()
    print("standings, seeds and finishes identical:", a == b)
    if a != b:
        for x, y in zip(a, b):
            print("  ", x, y)
    sa, sb = (dict(conn.execute(f"select franchise_id, stats from {t} where year = 2026").fetchall()) for t in ("own_standings", "team_seasons"))
    diffs = defaultdict(list)
    for t in sa:
        for c in CATEGORIES:
            if abs(sa[t].get(c, 0) - sb[t].get(c, 0)) > 0.0006:
                diffs[c].append((t, sa[t].get(c), sb[t].get(c)))
    print("season category totals that differ:", dict(diffs) or "none")
    return 0 if not bad and a == b else 1


if __name__ == "__main__":
    sys.exit(main())
