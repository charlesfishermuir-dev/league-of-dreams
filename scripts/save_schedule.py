"""Save a drafted schedule (data/schedule_YEAR.json, from draft_schedule.py) to the database, exactly as drafted.

  .venv/bin/python scripts/save_schedule.py 2027            # rehearse: does everything, then takes it back
  .venv/bin/python scripts/save_schedule.py 2027 --save

Refuses if that year already has a schedule, so it can never replace one. All or nothing.
"""
import json
import sys

from common import ROOT, db_connect


def main() -> int:
    year, save = int(sys.argv[1]), "--save" in sys.argv
    weeks = json.loads((ROOT / "data" / f"schedule_{year}.json").read_text())["weeks"]
    periods = [(year, w["week"], w["label"], w["start"], w["end"], not w["games"]) for w in weeks]
    games = [(year, w["week"], h, a) for w in weeks for h, a in w["games"]]
    with db_connect() as conn:
        if conn.execute("select year from league_config").fetchone()[0] != year:
            raise SystemExit(f"The league isn't set to {year}. Nothing was changed.")
        for table in ("own_periods", "own_matchups"):
            if conn.execute(f"select count(*) from {table} where year = %s", (year,)).fetchone()[0]:
                raise SystemExit(f"{year} already has a schedule. Nothing was changed.")
        with conn.cursor() as cur:
            cur.executemany("insert into own_periods (year, period, label, start_date, end_date, is_playoffs) values (%s, %s, %s, %s, %s, %s)", periods)
            cur.executemany("insert into own_matchups (year, period, stage, home_id, away_id) values (%s, %s, 'regular', %s, %s)", games)
            cur.execute("insert into league_log (action, detail) values ('Schedule created', %s)",
                        (json.dumps({"opening": weeks[0]["start"], "all_star_week": next(w["start"] for w in weeks[1:] if w["week"] == 16), "drafted": True}),))
        got_p = [tuple(map(str, r)) for r in conn.execute("select year, period, label, start_date, end_date, is_playoffs from own_periods where year = %s order by period", (year,)).fetchall()]
        got_g = [tuple(r) for r in conn.execute("select year, period, home_id, away_id from own_matchups where year = %s", (year,)).fetchall()]
        if got_p != [tuple(map(str, p)) for p in periods] or sorted(got_g) != sorted(games):
            raise SystemExit("What was stored doesn't match the draft. Nothing was changed.")
        if not save:
            conn.rollback()
        print(f"{'Saved' if save else 'Rehearsed, nothing saved'}: {len(periods)} weeks, {len(games)} matchups.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
