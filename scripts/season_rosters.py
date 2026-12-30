"""Save who was on each team when each season ended, writing data/season_rosters.json. Used to see how long a drafted player was kept.

  .venv/bin/python scripts/season_rosters.py          # adds seasons that aren't saved yet
  .venv/bin/python scripts/season_rosters.py 2026     # reads that season again

Run it once a year, after the season ends and before anyone is released. It only reads: Fantrax for the seasons
played there (2019 on), and this site's own rosters for seasons played here.

Some years the players nobody was keeping were released as soon as the fantasy playoffs ended (September 21, 2019 and
September 25, 2021, for example), so anyone dropped in the last ten days counts as finishing the season with that team.
"""
import json
import sys
from datetime import datetime, timedelta
from concurrent.futures import ThreadPoolExecutor

from common import ROOT, db_connect, setting
from fantrax import Fantrax, need

LAST_DAYS = timedelta(days=10)
OUT = ROOT / "data" / "season_rosters.json"


def main() -> int:
    again = {int(a) for a in sys.argv[1:]}
    saved = json.loads(OUT.read_text()) if OUT.exists() else {}
    ids = {f: v["mlb_id"] for f, v in json.loads((ROOT / "data" / "player_ids.json").read_text()).items()}
    with db_connect() as conn:
        conn.read_only = True
        teams = conn.execute("""select t.year, t.league_id, t.team_id, f.slug from fantrax_teams t join franchises f on f.id = t.franchise_id
                                where exists (select 1 from team_seasons s where s.year = t.year and s.finish = 'champion') order by 1, 4""").fetchall()
        own_year, live = conn.execute("select year, live from league_config").fetchone()
        own_done = conn.execute("select exists (select 1 from team_seasons where year = %s and finish = 'champion')", (own_year,)).fetchone()[0]
        own = conn.execute("""select f.slug, p.name, p.id from roster_spots r join franchises f on f.id = r.franchise_id
                              join players p on p.id = r.player_id order by 1, 2""").fetchall() if live and own_done else []
    if own and (str(own_year) not in saved or own_year in again):
        saved[str(own_year)] = {s: [[n, i] for t, n, i in own if t == s] for s in sorted({r[0] for r in own})}
    todo = [t for t in teams if t[0] != (own_year if live else None) and (str(t[0]) not in saved or t[0] in again)]
    if todo:
        fx = Fantrax(setting("FANTRAX_LEAGUE_ID"), setting("FANTRAX_COOKIE"))

        def late_drops(league: str) -> dict[str, dict[str, str]]:
            """Team id -> players dropped in the season's last ten days."""
            end = datetime.fromtimestamp(need(fx.call("getTeamRosterInfo", league_id=league, teamId=next(t[2] for t in todo if t[1] == league)),
                                              "displayedSelections", "displayedEndDate") / 1000)
            out: dict[str, dict[str, str]] = {}
            for page in range(1, 6):
                group: dict = {}
                for r in need(fx.call("getTransactionDetailsHistory", league_id=league, maxResultsPerPage="100", pageNumber=str(page)), "table", "rows"):
                    cells = {c.get("key"): c for c in r["cells"]}
                    if "date" in cells:
                        group = {"set": r["txSetId"], "team": cells["team"]["teamId"], "at": datetime.strptime(cells["date"]["content"], "%a %b %d, %Y, %I:%M%p")}
                    if group.get("set") != r["txSetId"]:
                        continue
                    if group["at"] < end - LAST_DAYS:
                        return out
                    if r.get("transactionCode") == "DROP" and r.get("executed", True):
                        out.setdefault(group["team"], {})[r["scorer"]["scorerId"]] = r["scorer"]["name"]
            return out

        def players(t):
            tables = need(fx.call("getTeamRosterInfo", league_id=t[1], teamId=t[2]), "tables")
            found = {r["scorer"]["scorerId"]: r["scorer"]["name"] for tb in tables for r in tb["rows"] if (r.get("scorer") or {}).get("name")}
            found |= dropped[t[1]].get(t[2], {})
            return [[n, ids.get(f)] for f, n in sorted(found.items(), key=lambda x: x[1])]

        with ThreadPoolExecutor(4) as pool:
            leagues = sorted({t[1] for t in todo})
            dropped = dict(zip(leagues, pool.map(late_drops, leagues)))
            got = list(pool.map(players, todo))
        for y in {t[0] for t in todo}:
            saved[str(y)] = {t[3]: r for t, r in zip(todo, got) if t[0] == y}
    OUT.write_text(json.dumps(dict(sorted(saved.items())), ensure_ascii=False, separators=(",", ":")) + "\n")
    for y, by_team in sorted(saved.items()):
        n = sorted(len(r) for r in by_team.values())
        print(y, f"{len(by_team)} teams, {sum(n)} players, {n[0]} to {n[-1]} each")
    return 0


if __name__ == "__main__":
    sys.exit(main())
