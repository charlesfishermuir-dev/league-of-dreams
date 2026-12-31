"""How well Savant's expected numbers called players' next seasons, 2015-2025. The Baseball Savant page quotes these. Reads only; about 10 seconds."""
import csv, io
from concurrent.futures import ThreadPoolExecutor
from statistics import correlation

import requests

YEARS = [y for y in range(2015, 2026) if y not in (2019, 2020)]  # pairs of seasons; 2020 was too short to use
URL = "https://baseballsavant.mlb.com/leaderboard/custom"


def load(job):
    side, year = job
    cols = "pa,on_base_plus_slg,xobp,xslg" if side == "batter" else "pa,p_era,xera"
    r = requests.get(URL, params={"year": year, "type": side, "filter": "", "min": 1, "selections": cols, "csv": "true"}, timeout=60)
    r.raise_for_status()
    return job, {x["player_id"]: x for x in csv.DictReader(io.StringIO(r.content.decode("utf-8-sig")))}


def numbers(side, r):
    """What happened and what was expected, both turned so that higher is better."""
    try:
        return (float(r["on_base_plus_slg"]), float(r["xobp"]) + float(r["xslg"])) if side == "batter" else (-float(r["p_era"]), -float(r["xera"]))
    except ValueError:
        return None


if __name__ == "__main__":
    years = sorted({y for a in YEARS for y in (a, a + 1)})
    with ThreadPoolExecutor(4) as pool:
        data = dict(pool.map(load, [(s, y) for s in ("batter", "pitcher") for y in years]))
    for side, least in (("batter", 300), ("pitcher", 250)):
        better = worse = tries = won = 0
        for y in YEARS:
            now, after, rows = data[side, y], data[side, y + 1], []
            for i in sorted(now.keys() & after.keys()):
                a, b = numbers(side, now[i]), numbers(side, after[i])
                if a and b and min(int(now[i]["pa"]), int(after[i]["pa"])) >= least:
                    rows.append((*a, b[0]))
            real, fair, later = zip(*rows)
            won += correlation(fair, later) > correlation(real, later)
            rows.sort(key=lambda r: round(r[1] - r[0], 4))
            worse += sum(r[2] < r[0] for r in rows[:25])
            better += sum(r[2] > r[0] for r in rows[-25:])
            tries += 25
        print(f"{side}s: of the 25 unluckiest each year {better} of {tries} improved; of the luckiest {worse} of {tries} got worse; expected beat actual in {won} of {len(YEARS)} years")
