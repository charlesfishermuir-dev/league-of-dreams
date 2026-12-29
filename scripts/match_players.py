"""Match Fantrax players to MLB player ids, writing data/player_ids.json.

  .venv/bin/python scripts/match_players.py

Matches on name, then uses MLB team and position to separate players who share one.
Anything uncertain is listed, never guessed; settle it in OVERRIDES below.
"""
import json
import re
import sys
import unicodedata
from collections import defaultdict

import mlb
from common import ROOT

CACHE = ROOT / "data" / "cache"
OVERRIDES: dict[str, int] = {  # fantrax player id -> MLB id
    "05tzo": 702275,  # J.R. Ritchie, "JR" at MLB
    "03div": 656641,  # Jake Latz, "Jacob" at MLB
}


def norm(name: str) -> str:
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    name = re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", re.sub(r"\(.*?\)|-[hp]$", "", name))
    return re.sub(r"[^a-z]", "", name)


def main() -> int:
    players = {}
    for path in sorted((CACHE / "lineups").glob("*.json")):
        for r in json.loads(path.read_text()):
            p = players.setdefault(r["player"], {"name": r["name"], "pos": r["pos"], "teams": set(), "groups": set()})
            p["teams"].add(r["mlb"])
            p["groups"].add(r["group"])
    teams = {t["id"]: t["abbreviation"] for t in mlb.get("teams", sportId=1, season=2026)["teams"]}
    by_name = defaultdict(dict)
    for sport in (1, 11, 12, 13, 14):  # MLB, then the minors for stashed prospects
        for m in mlb.get(f"sports/{sport}/players", season=2026)["people"]:
            for n in {m["fullName"], m.get("nameFirstLast", m["fullName"]), f"{m.get('useName', '')} {m.get('useLastName', '')}"}:
                by_name[norm(n)].setdefault(m["id"], {"sport": sport, "team": teams.get(m.get("currentTeam", {}).get("id")),
                                                      "pitcher": m["primaryPosition"]["abbreviation"] == "P",
                                                      "name": m["fullName"]})
    matched, unsure = {}, []
    for fid, p in players.items():
        found = by_name.get(norm(p["name"]), {})
        if fid in OVERRIDES:
            matched[fid] = OVERRIDES[fid]
            continue
        for keep in (lambda c: c["sport"] == 1, lambda c: c["team"] in p["teams"],
                     lambda c: c["pitcher"] == bool(re.search(r"\b(SP|RP|P)\b", p["pos"] or ""))):
            if len(found) > 1:
                found = {i: c for i, c in found.items() if keep(c)} or found
        if len(found) == 1:
            matched[fid] = next(iter(found))
        else:
            unsure.append((fid, p, found))
    shared = defaultdict(list)
    for fid, mid in matched.items():
        shared[mid].append((fid, players[fid]["name"]))
    (ROOT / "data" / "player_ids.json").write_text(json.dumps(
        {f: {"mlb_id": m, "name": players[f]["name"]} for f, m in sorted(matched.items())}, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(players)} players, {len(matched)} matched, {len(unsure)} unsure")
    for fid, p, found in unsure:
        print("  ?", fid, p["name"], p["pos"], sorted(filter(None, p["teams"])), found)
    for mid, who in shared.items():
        if len(who) > 1:
            print("  same MLB player:", mid, who)
    return 1 if unsure else 0


if __name__ == "__main__":
    sys.exit(main())
