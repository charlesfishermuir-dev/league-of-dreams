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


def get(path: str, retries: int = 4, **params) -> dict:
    last = None
    for attempt in range(retries):
        try:
            resp = requests.get(f"{BASE}/{path}", params=params, timeout=20)
            resp.raise_for_status()
            return resp.json()
        except (requests.RequestException, ValueError) as e:
            last = e
            time.sleep(1 + 2 * attempt)
    raise MlbError(f"Could not load {path}: {last}")


def schedule(start: str, end: str) -> list[dict]:
    """Regular-season games between two dates (YYYY-MM-DD), one entry per game id and date."""
    data = get("schedule", sportId=1, gameType="R", startDate=start, endDate=end)
    return [{"pk": g["gamePk"], "date": g["officialDate"], "start": g["gameDate"],
             "state": g["status"]["abstractGameState"], "detail": g["status"]["detailedState"]}
            for d in data["dates"] for g in d["games"]]


def boxscore(pk: int) -> list[dict]:
    """One line per player who appeared: {'id', 'name', 'bat': {...} or None, 'pit': {...} or None}."""
    data = get(f"game/{pk}/boxscore", fields=_FIELDS)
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
