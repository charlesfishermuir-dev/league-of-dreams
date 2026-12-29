"""Copy today's Fantrax rosters and future draft picks into our own league (one time, before switching over).

  .venv/bin/python scripts/import_rosters.py --check   # report only
  .venv/bin/python scripts/import_rosters.py
  .venv/bin/python scripts/import_rosters.py --start-over   # after a trial: erase every move made here, then import

Run scripts/live.py first, so every player exists. Safe to repeat until managers start making moves here;
after that it refuses, because it would undo them. --start-over works only while the site isn't switched over.
"""
import argparse
import json
import sys
from collections import Counter

from common import ROOT, db_connect, setting
from fantrax import Fantrax, need
from live import search_name


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--start-over", action="store_true")
    args = ap.parse_args()
    ids = {f: v["mlb_id"] for f, v in json.loads((ROOT / "data" / "player_ids.json").read_text()).items()}
    fx = Fantrax(setting("FANTRAX_LEAGUE_ID"), setting("FANTRAX_COOKIE"))
    with db_connect() as conn:
        year, live = conn.execute("select year, live from league_config").fetchone()
        moved = conn.execute("""select (select count(*) from transactions where fantrax_set_id like 'site:%')
                                + (select count(*) from league_log where action like 'Player moved%') + (select count(*) from keeper_lists)""").fetchone()[0]
        if live or (moved and not args.check and not args.start_over):
            sys.exit("Managers have already made moves on this site, so importing again would undo them. Nothing changed.")
        season = conn.execute("select max(year) from rosters where year < %s or year = %s", (year, year)).fetchone()[0]
        roster = conn.execute("select franchise_id, player_id, name, status from rosters where year = %s", (season,)).fetchall()
        known = {r[0]: r[1] for r in conn.execute("select id, name from players")}
        by_name = {}
        for pid, name in known.items():
            by_name.setdefault(search_name(name), []).append(pid)
        spots, problems = {}, []
        for team, fid, name, status in roster:
            pid = ids.get(fid)
            if pid is None:
                same = by_name.get(search_name(name), [])
                pid = same[0] if len(same) == 1 else None
            if pid not in known:
                problems.append(f"{name} (Fantrax {fid}) isn't matched to an MLB player: add him to scripts/match_players.py")
            elif pid in spots and spots[pid][0] != team:
                problems.append(f"{name} is on two teams")
            else:
                spots[pid] = (team, "IL" if status == "injured" else "BN")

        team_fid = dict(conn.execute("select team_id, franchise_id from fantrax_teams where league_id = %s", (fx.league_id,)).fetchall())
        picks = {}
        for team_id, owner in team_fid.items():
            for y in need(fx.roster(team_id), "draftPicksData", "draftPicksPerYear"):
                for p in y["draftPickList"]:
                    key = (y["year"], p["round"], team_fid[p["origOwnerTeamId"]])
                    if key in picks:
                        problems.append(f"Pick {key} has two owners")
                    picks[key] = owner
        for y, n in Counter(k[0] for k in picks).items():
            if n != 60:
                problems.append(f"{y}: expected 60 picks, found {n}")

        teams = Counter(t for t, _ in spots.values())
        print(f"{len(spots)} players on {len(teams)} teams ({season} rosters), {len(picks)} picks for {sorted({k[0] for k in picks})}, "
              f"{sum(o != k[2] for k, o in picks.items())} traded")
        for p in problems:
            print("  ✗", p)
        if problems or len(teams) != 12:
            print("Nothing was changed.")
            return 1
        if args.check:
            return 0
        if args.start_over:
            conn.execute("delete from transactions where fantrax_set_id like 'site:%'")
            for table in ("trades", "keepers", "keeper_lists", "draft_queue", "draft_room", "league_log"):
                conn.execute(f"delete from {table}")
            conn.execute("update draft_picks set player = null, player_id = null, picked_at = null, skipped = false where player_id is not null or skipped")
            conn.execute("update league_config set keepers_final = false")
        conn.execute("delete from lineup_days")
        conn.execute("delete from roster_spots")
        conn.execute("delete from pick_assets")
        with conn.cursor() as cur:
            cur.executemany("insert into roster_spots (player_id, franchise_id, how) values (%s, %s, 'fantrax')", [(p, t) for p, (t, _) in spots.items()])
            cur.execute("insert into lineup_days select id, _today() from franchises where active")
            cur.executemany("insert into lineup_spots values (%s, _today(), %s, %s)", [(t, p, s) for p, (t, s) in spots.items()])
            cur.executemany("insert into pick_assets (year, round, origin_id, owner_id) values (%s, %s, %s, %s)", [(*k, o) for k, o in picks.items()])
        print("Imported.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
