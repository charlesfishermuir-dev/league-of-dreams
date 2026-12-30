"""Work out how every draft pick turned out, writing data/draft_values.json for the Draft pages.

  .venv/bin/python scripts/draft_values.py            # uses saved MLB downloads when there are any
  .venv/bin/python scripts/draft_values.py --fresh    # downloads everything again

Run it once a year, after the regular season ends. It only reads the league database.

How a season is scored: each of the league's 12 categories is measured against the other players good enough
to be on one of the 12 rosters, and a player's categories are added up. The score counts from the last of those
players, so someone who wasn't worth a roster spot is worth 0. Average, OPS, ERA, WHIP and losses are judged by rate and
count for more with more playing time (otherwise a pitcher who never pitched would win the losses category). "expected" is what a pick from that spot has usually been worth, so score minus expected says
how good or bad the pick was.

"kept" is the keeper-league version. A pick costs nothing to keep and can be kept for as long as the team likes, so it's worth
every season the team that made the pick still had the player at the end, up to the first season it didn't. That needs the end-of-season
rosters in data/season_rosters.json (scripts/season_rosters.py, run that first), so it covers drafts from 2019 on.
"""
import json
import math
import re
import statistics as st
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import mlb
from common import ROOT, db_connect
from match_players import norm

CACHE = ROOT / "data" / "cache" / "mlb_seasons"
OUT = ROOT / "data" / "draft_values.json"
ROSTERED = {"hit": 12 * 18, "pit": 12 * 13}  # what the twelve teams really carried in 2026: 221 and 155
CLEARLY_SHORT = -1  # this far under the last rostered player is a miss; closer than that is a coin flip
ROOKIE_LIMIT = {"AB": 130, "IP": 50}  # MLB's own line between a rookie and an established player
COUNTING = {"hit": ["R", "HR", "RBI", "SB"], "pit": ["W", "SV", "K"]}
RATES = {"hit": [("AVG", "AB", 1), ("OPS", "PA", 1)], "pit": [("ERA", "IP", -1), ("WHIP", "IP", -1), ("L/IP", "IP", -1)]}
# The draft sheets' spelling -> MLB's.
SPELLING = {
    "Lucas Giolitto": "Lucas Giolito", "Yoshitumo Tsutsugo": "Yoshi Tsutsugo", "Garrett Crotchet": "Garrett Crochet",
    "Kim Ha-seong": "Ha-Seong Kim", "Thomas Whtie": "Thomas White", "Kazuma Okamato": "Kazuma Okamoto",
    "Chris Sanchez": "Cristopher Sánchez", "Tobias Meyers": "Tobias Myers", "Leodalis de Vries": "Leo De Vries",
    "Christian Pache": "Cristian Pache", "Tristan Casas": "Triston Casas", "Cameron Schlittler": "Cam Schlittler", "Rasiel Iglesias": "Raisel Iglesias", "Jose Miranda": "Jose F Miranda",
    "Zach Britton": "Zack Britton", "Norchiki Aoiki": "Norichika Aoki", "Yordana Ventura": "Yordano Ventura", "Zach Wheeler": "Zack Wheeler", "Jonathan Singleton": "Jon Singleton",
    "Avasail Garcia": "Avisail Garcia", "Dee Gordon": "Dee Strange-Gordon", "Marcus Stoman": "Marcus Stroman", "Kolton Wong": "Kolten Wong",
    "Chris Cater": "Chris Carter", "Kohl Steward": "Kohl Stewart", "Marcel Ozuna": "Marcell Ozuna", "AJ Pollack": "A.J. Pollock", "Jake Magee": "Jake McGee",
    "Byong-ho Park": "Byung Ho Park", "Kendry Morales": "Kendrys Morales", "Randall Grichuk": "Randal Grichuk", "Colin McHugh": "Collin McHugh",
    "Brenden Rodgers": "Brendan Rodgers", "Vince Velaquez": "Vince Velasquez", "Jason Groome": "Jay Groome", "Dan Vogelbach": "Daniel Vogelbach",
    "Vlad Guerrero Jr": "Vladimir Guerrero Jr.", "Shohei Othani": "Shohei Ohtani", "Zach Godley": "Zack Godley", "Felipe Rivero": "Felipe Vazquez",
    "Chad Greene": "Chad Green", "Mike Soroka": "Michael Soroka", "Willie Adames": "Willy Adames", "Peter Alonso": "Pete Alonso",
}
# Not misspelled: the name the player went by when drafted, so that's the one shown.
AS_DRAFTED = {"Jose Miranda", "Dee Gordon", "Felipe Rivero", "Mike Soroka"}
# Two players had the name and the sheet doesn't say which. These are left out rather than guessed.
# Settle one by adding {(year, pick): MLB id}.
# The ones below are settled because the namesake wasn't playing yet or any more.
SETTLED: dict[tuple[int, int], int] = {
    (2013, 4): 594809, (2013, 39): 605228, (2015, 35): 474892, (2015, 58): 593372, (2018, 2): 665489, (2016, 50): 596064, (2017, 18): 605137, (2017, 24): 608070,
    (2018, 7): 665487, (2018, 17): 622491, (2019, 21): 571970, (2019, 26): 663531, (2023, 57): 691587, (2026, 51): 821270,
}


def innings(ip: str) -> float:
    """'162.1' means 162 and a third."""
    whole, _, part = str(ip).partition(".")
    return int(whole) + int(part or 0) / 3


def num(x) -> float:
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def score(players: dict[int, dict], kind: str) -> dict[int, float]:
    """MLB id -> value above the last rostered player. Who that is gets settled by scoring a few times over."""
    size = {"hit": "PA", "pit": "IP"}[kind]
    pool = sorted(players, key=lambda i: -players[i][size])[:ROSTERED[kind]]
    total: dict[int, float] = {}
    for _ in range(6):
        cols = {}
        for c in COUNTING[kind]:
            cols[c] = {i: p[c] for i, p in players.items()}
        for c, w, sign in RATES[kind]:
            avg = sum(players[i][c] * players[i][w] for i in pool) / sum(players[i][w] for i in pool)
            cols[c] = {i: sign * (p[c] - avg) * p[w] for i, p in players.items()}
        total = dict.fromkeys(players, 0.0)
        for col in cols.values():
            mean, sd = st.mean(col[i] for i in pool), st.pstdev([col[i] for i in pool]) or 1
            for i in players:
                total[i] += (col[i] - mean) / sd
        new = sorted(players, key=lambda i: -total[i])[:ROSTERED[kind]]
        if set(new) == set(pool):
            break
        pool = new
    floor = min(total[i] for i in pool)
    return {i: v - floor for i, v in total.items()}


def expected(points: list[tuple[int, float]]):
    """A smooth curve of value by pick number (straight line on the log of the pick, never below 0)."""
    xs, ys = [math.log(p) for p, _ in points], [v for _, v in points]
    mx, my = st.mean(xs), st.mean(ys)
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs)
    return lambda pick: max(0.0, my + slope * (math.log(pick) - mx))


def saved(name: str, load, fresh: bool):
    path = CACHE / f"{name}.json"
    if path.exists() and not fresh:
        return json.loads(path.read_text())
    data = load()
    if not data:
        raise mlb.MlbError(f"MLB returned nothing for {name}")
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))
    return data


def hit_line(s: dict) -> dict:
    return {"G": s["gamesPlayed"], "PA": s["plateAppearances"], "AB": s["atBats"], "R": s["runs"], "HR": s["homeRuns"], "RBI": s["rbi"],
            "SB": s["stolenBases"], "AVG": num(s.get("avg")), "OPS": num(s.get("ops"))}


def pit_line(s: dict) -> dict:
    ip = innings(s["inningsPitched"])
    return {"G": s["gamesPlayed"], "IP": ip, "W": s["wins"], "L": s["losses"], "SV": s["saves"], "K": s["strikeOuts"], "L/IP": s["losses"] / ip if ip else 0,
            "ERA": num(s.get("era")), "WHIP": num(s.get("whip"))}


def main() -> int:
    fresh = "--fresh" in sys.argv
    with db_connect() as conn:
        conn.read_only = True
        with conn.cursor() as cur:
            cur.execute("select p.year, p.pick, f.slug from draft_picks p join franchises f on f.id = p.franchise_id where p.player is not null")
            taken_by = {(y, n): slug for y, n, slug in cur.fetchall()}
            cur.execute("select p.year, p.pick, p.player from draft_picks p where p.player is not null order by 1, 2")
            picks = [tuple(r.values()) if isinstance(r, dict) else tuple(r) for r in cur.fetchall()]
            cur.execute("select distinct year from team_seasons where finish = 'champion'")
            done = {next(iter(r.values())) if isinstance(r, dict) else r[0] for r in cur.fetchall()}
    early = json.loads((ROOT / "data" / "early_drafts.json").read_text())
    picks += [(int(y), n, p["player"]) for y, ps in early.items() for n, p in enumerate(ps, 1) if p["player"]]
    picks = sorted(p for p in picks if p[0] in done)
    taken_by |= {(int(y), n): p["slug"] for y, ps in early.items() for n, p in enumerate(ps, 1)}
    rosters = json.loads((ROOT / "data" / "season_rosters.json").read_text())
    years = range(min(y for y, _, _ in picks), max(done) + 1)
    before = years[0] - 1  # also needed to tell who was still a rookie in the first draft

    jobs = {f"{g}-{y}": (lambda y=y, g=g: mlb.season_stats(y, g)) for y in [before, *years] for g in ("hitting", "pitching")}
    jobs |= {f"players-{s}-{y}": (lambda y=y, s=s: mlb.players(y, s)) for y in years for s in (1, 11, 12, 13, 14)
             if not (y == 2020 and s != 1)}
    with ThreadPoolExecutor(4) as pool:
        data = dict(zip(jobs, pool.map(lambda k: saved(k, jobs[k], fresh), jobs)))

    lines: dict[tuple[int, int], dict] = defaultdict(dict)  # (year, id) -> {"hit": line, "pit": line}
    values: dict[tuple[int, int], float] = {}
    ranks: dict[tuple[int, int], int] = {}
    raw: dict[tuple[int, int], float] = {}  # the same as values, but below 0 for someone who fell short of a roster spot
    for y in [before, *years]:
        both: dict[int, float] = {}
        for kind, group, line in (("hit", "hitting", hit_line), ("pit", "pitching", pit_line)):
            # Someone who changed teams has a line per team plus a combined one; the combined one has the most games.
            players: dict[int, dict] = {}
            for r in data[f"{group}-{y}"]:
                new = line(r["stat"])
                if new["G"] > players.get(r["player"]["id"], {"G": 0})["G"]:
                    players[r["player"]["id"]] = new
            players = {i: p for i, p in players.items() if p["PA" if kind == "hit" else "IP"] > 0}
            for i, p in players.items():
                lines[y, i][kind] = p
            for i, v in score(players, kind).items():
                both[i] = max(both.get(i, -99.0), v)
        for n, i in enumerate(sorted(both, key=lambda i: -both[i]), 1):
            values[y, i], ranks[y, i], raw[y, i] = max(0.0, both[i]), n, both[i]

    people: dict[int, dict] = {}
    by_name: dict[str, set[int]] = defaultdict(set)
    for key, rows in data.items():
        if key.startswith("players-"):
            for m in rows:
                old = people.setdefault(m["id"], {"name": m["fullName"], "debut": m.get("mlbDebutDate"), "pos": m["primaryPosition"]["abbreviation"]})
                old["debut"] = old["debut"] or m.get("mlbDebutDate")
                for n in {m["fullName"], f"{m.get('useName', '')} {m.get('useLastName', '')}", f"{m.get('nickName', '')} {m.get('lastName', '')}"}:
                    by_name[norm(n)].add(m["id"])
    for y in [before, *years]:  # someone hurt all season is on no list that year, but was in the stats before
        for r in data[f"hitting-{y}"] + data[f"pitching-{y}"]:
            if r["player"]["id"] not in people:
                people[r["player"]["id"]] = {"name": r["player"]["fullName"], "debut": f"{y}", "pos": r["position"]["abbreviation"]}
                by_name[norm(r["player"]["fullName"])].add(r["player"]["id"])

    rows, unsure, missing = [], [], []
    for y, pick, player in picks:
        found = by_name.get(norm(SPELLING.get(player, player)), set())
        if (y, pick) in SETTLED:
            found = {SETTLED[y, pick]}
        if len(found) > 1:
            # Someone who never reached the majors in these years isn't who the league drafted if a namesake was already there.
            up = {i for i in found if (people[i]["debut"] or "9999")[:4] <= str(y)}
            near = {i for i in found if any((z, i) in lines for z in years)}
            found = up if len(up) == 1 and len(near) <= 1 else near if len(near) == 1 else found
        if len(found) != 1:
            (unsure if found else missing).append((y, pick, player, [(i, people[i]["name"], people[i]["pos"], people[i]["debut"]) for i in found]))
            continue
        i = next(iter(found))
        rows.append({"y": y, "pick": pick, "id": i, "name": player if player in AS_DRAFTED else SPELLING.get(player, player), "v": values.get((y, i), 0.0)})

    def prospect(y: int, i: int) -> bool:
        """Still a rookie going into the season, so drafted for later."""
        debut = (people[i]["debut"] or "9999")[:4]
        if debut >= str(y):
            return True
        if debut < str(before):
            return False
        old = [lines[z, i] for z in [before, *years] if z < y and (z, i) in lines]
        return (sum(l.get("hit", {}).get("AB", 0) for l in old) <= ROOKIE_LIMIT["AB"]
                and sum(l.get("pit", {}).get("IP", 0) for l in old) <= ROOKIE_LIMIT["IP"])

    def kept(y: int, pick: int, i: int, name: str) -> list[int] | None:
        """The seasons, in a row from the draft, that the team that took him finished with him. None when we can't know."""
        if str(y) not in rosters or not taken_by.get((y, pick)):
            return None
        names = {norm(name), norm(people[i]["name"])} | {n for n, who in by_name.items() if i in who}
        held = []
        for z in range(y, max(years) + 1):
            team = rosters.get(str(z), {}).get(taken_by[y, pick], [])
            if not any(mlb_id == i if mlb_id else norm(n) in names for n, mlb_id in team):
                break
            held.append(z)
        return held

    for r in rows:
        held = kept(r["y"], r["pick"], r["id"], r["name"])
        r["kept"] = None if held is None else {"seasons": len(held), "value": sum(values.get((z, r["id"]), 0.0) for z in held),
                                               "good": sum(1 for z in held if values.get((z, r["id"]), 0) > 0), "still": bool(held) and held[-1] == max(years)}
    keeper_curve = expected([(r["pick"], r["kept"]["value"]) for r in rows if r["kept"]])
    curve = expected([(r["pick"], r["v"]) for r in rows])
    out: dict[str, dict] = defaultdict(dict)
    for r in rows:
        y, i, p = r["y"], r["id"], people[r["id"]]
        l = lines.get((y, i), {})
        kind = max(l, key=lambda k: l[k].get("PA", 0) + 4 * l[k].get("IP", 0)) if l else None
        out[str(y)][str(r["pick"])] = {
            "id": i, "name": r["name"], "pos": p["pos"], "kind": kind,
            "line": {k: round(v, 4) for k, v in l[kind].items() if k not in ("PA", "AB", "L/IP")} if kind else None,
            "value": round(r["v"], 2), "short": raw.get((y, i), -99) < CLEARLY_SHORT, "rank": ranks.get((y, i)), "edge": round(r["v"] - curve(r["pick"]), 2),
            "rookie": prospect(y, i),
            "total": round(sum(values.get((z, i), 0.0) for z in years if z >= y), 2),
            "seasons": sum(1 for z in years if z >= y and values.get((z, i), 0) > 0),
            "kept": r["kept"] and {**r["kept"], "value": round(r["kept"]["value"], 2), "edge": round(r["kept"]["value"] - keeper_curve(r["pick"]), 2)},
        }
    OUT.write_text(json.dumps({"through": max(years), "years": out}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(rows)} picks scored, {len(unsure)} unclear, {len(missing)} not found")
    for what, items in (("unclear", unsure), ("not found", missing)):
        for x in items:
            print(f"  {what}: {x}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
