"""Which days each traded player spent on the team that got him, for the trade report card.

  .venv/bin/python scripts/season_trades.py 2026

Fantrax's list of moves leaves out some drops and holds a trade that was undone, so this goes by the daily lineups
(data/lineups_YEAR.json) instead. A draft pick that was traded and then used follows the player it became.
Only reads the database. Writes data/trades_YEAR.json: trade and player -> his MLB id and the days that count.
From 2027 the site keeps its own lineups, so this is only for the last Fantrax season.
"""
import json
import pathlib
import re
import sys
from collections import defaultdict
from datetime import date, timedelta

from common import db_connect

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"


def runs(days: list[str]) -> list[list[str]]:
    out: list[list[str]] = []
    for d in days:
        if out and date.fromisoformat(d) - date.fromisoformat(out[-1][1]) == timedelta(days=1):
            out[-1][1] = d
        else:
            out.append([d, d])
    return out


def main() -> int:
    year = int(sys.argv[1])
    ids = {f: v["mlb_id"] for f, v in json.loads((DATA / "player_ids.json").read_text()).items()}
    drafted = json.loads((DATA / "draft_values.json").read_text())["years"][str(year)]
    where = defaultdict(dict)  # player -> day -> team
    for week in json.loads((DATA / f"lineups_{year}.json").read_text())["weeks"].values():
        for team, days in week.items():
            for day, players in days.items():
                for p in players:
                    where[p[0]][day] = int(team)
    with db_connect() as conn:
        conn.read_only = True
        moves = conn.execute("""select fantrax_set_id, (occurred_at at time zone 'America/Chicago')::date::text, type, franchise_id, from_franchise_id, player_id, player_name
            from transactions where year = %s and fantrax_set_id not like 'site:%%' order by occurred_at, id""", (year,)).fetchall()
        picks = {(r, s): (n, f) for n, r, s, f in conn.execute("select pick, round, slot, franchise_id from draft_picks where year = %s", (year,)).fetchall()}
    out: dict[str, dict] = {}
    for trade, day, kind, team, _, key, name in moves:
        if kind != "trade":
            continue
        if used := re.fullmatch(rf"{year} Round (\d+) Pick (\d+) pick", name):
            number, picker = picks[int(used[1]), int(used[2])]
            if picker != team:
                out.setdefault(trade, {})[key] = {"moved": True}  # traded again before the draft
                continue
            player = drafted[str(number)]["id"]
        elif key.startswith("pick:"):
            continue
        else:
            player = ids[key]
        left = min((d for _, d, k, f, frm, p, _ in moves if ids.get(p) == player and d >= day and ((k == "drop" and f == team) or (k == "trade" and frm == team))), default="9999")
        mine = []
        for d in sorted(d for d in where[player] if d >= day):
            if d == day and where[player][d] != team:
                continue  # traded after his game had started, so he moved the next day
            if where[player][d] != team or d > left:
                break
            mine.append(d)
        out.setdefault(trade, {})[key] = {"id": player, "days": runs(mine)}
    (DATA / f"trades_{year}.json").write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v, separators=(',', ':'))}" for k, v in out.items()) + "\n}\n")
    print(f"{len(out)} trades with players, {sum(len(v) for v in out.values())} players and used picks.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
