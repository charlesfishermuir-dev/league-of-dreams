"""A small client for MLB's public stats feed (statsapi.mlb.com): schedule and box scores.

The feed is free for individual, non-commercial use and isn't officially supported,
so responses are checked before use.
"""
import time

import requests

BASE = "https://statsapi.mlb.com/api/v1"
BAT = {"atBats": "AB", "hits": "H", "runs": "R", "homeRuns": "HR", "rbi": "RBI", "stolenBases": "SB", "baseOnBalls": "BB",
       "hitByPitch": "HBP", "sacFlies": "SF", "totalBases": "TB"}
PIT = {"outs": "OUTS", "earnedRuns": "ER", "hits": "PH", "baseOnBalls": "PBB", "strikeOuts": "K", "wins": "W",
       "losses": "L", "saves": "SV"}
_FIELDS = ",".join(["teams", "home", "away", "players", "person", "id", "fullName", "stats", "batting", "pitching",
                    "gamesPlayed", *BAT, *PIT])


class MlbError(Exception):
    """MLB's feed is unreachable or answered in an unexpected shape."""


def get(path: str, retries: int = 4, timeout: int = 20, **params) -> dict:
    last = None
    for attempt in range(retries):
        try:
            resp = requests.get(f"{BASE}/{path}", params=params, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except (requests.RequestException, ValueError) as e:
            last = e
            if attempt < retries - 1:
                time.sleep(1 + 2 * attempt)
    raise MlbError(f"Could not load {path}: {last}")


def schedule(start: str, end: str) -> list[dict]:
    """Regular-season games between two dates (YYYY-MM-DD), one entry per game id and date."""
    data = get("schedule", retries=3, timeout=15, sportId=1, gameType="R", startDate=start, endDate=end)
    return [{"pk": g["gamePk"], "date": g["officialDate"], "start": g["gameDate"],
             "tbd": g["status"].get("startTimeTBD", False), "state": g["status"]["abstractGameState"],
             "detail": g["status"]["detailedState"], "home": g["teams"]["home"]["team"]["id"], "away": g["teams"]["away"]["team"]["id"]}
            for d in data["dates"] for g in d["games"]]


def boxscore(pk: int) -> list[dict]:
    """One line per player who appeared: {'id', 'name', 'bat': {...} or None, 'pit': {...} or None}."""
    data = get(f"game/{pk}/boxscore", retries=2, timeout=10, fields=_FIELDS)  # asked again a minute later anyway
    if "teams" not in data:
        raise MlbError(f"Box score {pk} has no teams")
    out = []
    for side in ("home", "away"):
        for p in data["teams"][side]["players"].values():
            bat, pit = p["stats"].get("batting") or {}, p["stats"].get("pitching") or {}
            line = {"id": p["person"]["id"], "name": p["person"]["fullName"],
                    "bat": {v: bat.get(k, 0) for k, v in BAT.items()} if bat.get("gamesPlayed") else None,
                    "pit": {v: pit.get(k, 0) for k, v in PIT.items()} if pit.get("gamesPlayed") else None}
            if line["bat"] or line["pit"]:
                out.append(line)
    return out


SHOW_HIT = {"atBats": "AB", "runs": "R", "homeRuns": "HR", "rbi": "RBI", "stolenBases": "SB", "avg": "AVG", "ops": "OPS"}
SHOW_PIT = {"inningsPitched": "IP", "wins": "W", "losses": "L", "saves": "SV", "strikeOuts": "K", "era": "ERA", "whip": "WHIP"}


def players(season: int, sport: int) -> list[dict]:
    """Everyone listed at one level (1 = MLB, 11 = AAA, 12 = AA, 13 = A+, 14 = A). Empty before a season's lists exist."""
    return get(f"sports/{sport}/players", season=season).get("people", [])


def organizations(season: int) -> dict[int, dict]:
    """Every club, majors and minors -> its MLB organization {'id', 'abbr'}."""
    majors = {t["id"]: {"id": t["id"], "abbr": t["abbreviation"]} for t in get("teams", sportId=1, season=season)["teams"]}
    if len(majors) != 30:
        raise MlbError(f"Expected 30 MLB teams, got {len(majors)}")
    out = dict(majors)
    for t in get("teams", sportIds="11,12,13,14", season=season).get("teams", []):
        if t.get("parentOrgId") in majors:
            out[t["id"]] = majors[t["parentOrgId"]]
    return out


def forty_man(team: int) -> list[tuple[int, str]]:
    """(player id, status code) for one club's 40-man roster, e.g. 'A', 'D10', 'D60'."""
    return [(r["person"]["id"], r["status"]["code"]) for r in get(f"teams/{team}/roster", rosterType="40Man").get("roster", [])]


def season_stats(season: int, group: str) -> list[dict]:
    """Every player's season line ('hitting', 'pitching') or line per position ('fielding')."""
    out: list[dict] = []
    while True:
        data = get("stats", stats="season", group=group, season=season, sportId=1, gameType="R", playerPool="ALL", limit=2000, offset=len(out))
        rows = data["stats"][0]["splits"] if data.get("stats") else []
        out += rows
        if len(rows) < 2000:
            return out
