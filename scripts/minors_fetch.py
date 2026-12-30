"""Save every minor league season's stats (2006 on) for scripts/prospects.ts. Reads MLB's feed only; touches no database.

  .venv/bin/python scripts/minors_fetch.py        # downloads whatever isn't saved yet
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor

import mlb
from common import ROOT

CACHE = ROOT / "data" / "cache" / "minors"
LEVELS = (11, 12, 13, 14, 16)  # AAA, AA, high A, A, rookie ball
FIRST, LAST = 2006, 2026
HIT = {"atBats": "AB", "plateAppearances": "PA", "runs": "R", "hits": "H", "doubles": "D", "triples": "T", "homeRuns": "HR", "rbi": "RBI", "stolenBases": "SB", "baseOnBalls": "BB", "strikeOuts": "K", "avg": "AVG", "ops": "OPS"}
PIT = {"inningsPitched": "IP", "battersFaced": "BF", "gamesStarted": "GS", "wins": "W", "losses": "L", "saves": "SV", "strikeOuts": "K", "baseOnBalls": "BB", "homeRuns": "HR", "era": "ERA", "whip": "WHIP"}


def one(job: tuple[int, int, str]) -> str:
    year, level, group = job
    path = CACHE / f"{group}-{level}-{year}.json"
    if path.exists():
        return ""
    keys, rows, offset = HIT if group == "hitting" else PIT, {}, 0
    while True:
        data = mlb.get("stats", stats="season", group=group, season=year, sportId=level, gameType="R", playerPool="ALL", limit=2000, offset=offset)
        got = data["stats"][0]["splits"] if data.get("stats") else []
        for r in got:
            s, i = r["stat"], r["player"]["id"]
            # Someone with two clubs has a line for each and a combined one, which has the most games.
            if s["gamesPlayed"] > rows.get(i, {"G": 0})["G"]:
                rows[i] = {"id": i, "name": r["player"].get("fullName", ""), "pos": r.get("position", {}).get("abbreviation", ""), "G": s["gamesPlayed"], **{v: s.get(k) for k, v in keys.items()}}
        offset += len(got)
        if len(got) < 2000:
            break
    if not rows:
        return f"nothing for {group} level {level} in {year}"
    path.write_text(json.dumps(list(rows.values()), ensure_ascii=False, separators=(",", ":")))
    return f"{group} {level} {year}: {len(rows)}"


def birthdays() -> str:
    """Everyone's birth date, and when he first played in the majors."""
    path = CACHE / "people.json"
    have = json.loads(path.read_text()) if path.exists() else {}
    ids = sorted({str(r["id"]) for f in CACHE.glob("*itching-*.json") for r in json.loads(f.read_text())} | {str(r["id"]) for f in CACHE.glob("hitting-*.json") for r in json.loads(f.read_text())})
    ids = [i for i in ids if i not in have]
    with ThreadPoolExecutor(5) as pool:
        for d in pool.map(lambda k: mlb.get("people", personIds=",".join(ids[k:k + 300]), fields="people,id,birthDate,mlbDebutDate"), range(0, len(ids), 300)):
            have |= {str(p["id"]): [p.get("birthDate"), p.get("mlbDebutDate")] for p in d.get("people", [])}
    have |= {i: [None, None] for i in ids if i not in have}  # MLB doesn't know them; don't ask again
    path.write_text(json.dumps(have, separators=(",", ":")))
    return f"{len(have)} birth dates"


def drafts() -> str:
    """Where everyone went in MLB's own draft, and his signing bonus when it's known: {player id: [year, overall pick, bonus]}."""
    out = {}
    with ThreadPoolExecutor(4) as pool:
        for year, d in zip(range(FIRST - 4, LAST + 1), pool.map(lambda y: mlb.get(f"draft/{y}"), range(FIRST - 4, LAST + 1))):
            for r in d["drafts"]["rounds"]:
                for p in r["picks"]:
                    if p.get("person", {}).get("id") and p.get("pickNumber"):
                        bonus = p.get("signingBonus")
                        out[str(p["person"]["id"])] = [year, p["pickNumber"], float(bonus) if bonus else None]
    (CACHE / "drafts.json").write_text(json.dumps(out, separators=(",", ":")))
    return f"{len(out)} drafted players"


def main() -> int:
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = [(y, s, g) for y in range(LAST, FIRST - 1, -1) for s in LEVELS for g in ("hitting", "pitching") if y != 2020]  # no minor league season in 2020
    with ThreadPoolExecutor(5) as pool:
        for note in pool.map(one, jobs):
            if note:
                print(note, flush=True)
    print(birthdays())
    print(drafts())
    return 0


if __name__ == "__main__":
    sys.exit(main())
