"""Download what scripts/backtest.py needs into data/cache/ (skips anything already there).

  .venv/bin/python scripts/backtest_fetch.py lineups   # every team's daily 2026 lineup, from Fantrax
  .venv/bin/python scripts/backtest_fetch.py boxes     # every 2026 box score, from MLB
"""
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import requests

import mlb
from common import ROOT, setting
from fantrax import ENDPOINT, USER_AGENT, need

CACHE = ROOT / "data" / "cache"
FIRST, DAYS = date(2026, 3, 25), 180  # Fantrax "period" N is the Nth day of the season


def save(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj))
    tmp.replace(path)


def lineups():
    out = CACHE / "lineups"
    out.mkdir(parents=True, exist_ok=True)
    league, headers = setting("FANTRAX_LEAGUE_ID"), {"User-Agent": USER_AGENT, "Content-Type": "application/json",
                                                      "Cookie": setting("FANTRAX_COOKIE")}

    def ask(msgs):
        for attempt in range(4):
            try:
                r = requests.post(ENDPOINT, params={"leagueId": league}, headers=headers, timeout=60, data=json.dumps(
                    {"msgs": [{"method": m, "data": {"leagueId": league, **d}} for m, d in msgs]}))
                r.raise_for_status()
                payload = r.json()
                if payload.get("pageError"):
                    raise ValueError(payload["pageError"])
                return [need(x, "data") for x in need(payload, "responses")]
            except (requests.RequestException, ValueError) as e:
                err = e
                time.sleep(2 + 3 * attempt)
        raise SystemExit(f"Fantrax request failed: {err}")

    teams = list(ask([("getStandings", {"view": "REGULAR_SEASON"})])[0]["fantasyTeamInfo"])

    def day(n):
        path = out / f"{FIRST + timedelta(days=n - 1)}.json"
        if path.exists():
            return
        rows = []
        for team, data in zip(teams, ask([("getTeamRosterInfo", {"teamId": t, "period": str(n)}) for t in teams]), strict=True):
            shown = data["displayedSelections"]
            if shown["displayedPeriod"] != n or shown["displayedFantasyTeamId"] != team:
                raise SystemExit(f"Asked for {team} day {n}, Fantrax answered {shown}")
            for table in data["tables"]:
                for row in table["rows"]:
                    if p := row.get("scorer"):
                        rows.append({"team": team, "player": p["scorerId"], "name": p["name"], "mlb": p.get("teamShortName"),
                                     "pos": p.get("posShortNames"), "slot": row.get("posId"), "status": row.get("statusId"),
                                     "group": table.get("scGroup")})
        save(path, rows)

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(day, range(1, DAYS + 1)))
    print(f"lineups: {len(list(out.glob('*.json')))} days")


def boxes():
    out = CACHE / "boxes"
    out.mkdir(parents=True, exist_ok=True)
    games = mlb.schedule(str(FIRST), str(FIRST + timedelta(days=DAYS - 1)))
    save(CACHE / "schedule.json", games)
    pks = {g["pk"] for g in games if g["state"] == "Final" and g["detail"] not in ("Postponed", "Cancelled")}

    def one(pk):
        path = out / f"{pk}.json"
        if not path.exists():
            save(path, mlb.boxscore(pk))

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(one, pks))
    print(f"boxes: {len(list(out.glob('*.json')))} of {len(pks)} games")


if __name__ == "__main__":
    t = time.time()
    {"lineups": lineups, "boxes": boxes}[sys.argv[1]]()
    print(f"{time.time() - t:.0f}s")
