"""Copy the drafts from before 2020 out of the Google Sheet into data/early_drafts.json, for the Draft pages.

  .venv/bin/python scripts/early_drafts.py

These tabs don't say whose pick was traded or how the order was set, so they are kept out of the database,
where every draft has both. They never change, so this only needs running again if the sheet is corrected.
"""
import json
import sys

from common import ROOT, db_connect
from drafts import _tab
from match_players import norm

OUT = ROOT / "data" / "early_drafts.json"
TABS = {2019: 1154278127, 2018: 0, 2017: 1221731333, 2016: 382858720, 2015: 192905687, 2014: 191612084, 2013: 2132024573, 2007: 103854840}
# Names on the draft tabs that differ from the team's name in that season's standings. Lawyers, Nannies and Redemptions are
# certain because the other eleven teams of those years are all accounted for.
SAME_TEAM = {
    "choppa 2 hoppas": "hitmen", "birmingham tba": "steamers", "birmingham racial riots": "steamers", "verbal herman youngsters": "mongers",
    "london lawyers": "canada", "shwashank redemptions": "canada", "nannies": "clevelanders", "mike schoder": "kegels", "north-side united": "gorillas",
}
# 2015 uses nicknames. None: show the name that team played under that season.
NICKNAMES_2015 = {
    "mojo": ("bandits", "Mojo Jojo"), "lawyers": ("canada", "London Lawyers"), "chronic": ("gorillas", None), "gizzle": ("gizzle", None), "mongers": ("mongers", None),
    "tortoises": ("kame", None), "heroin": ("pine-tar", None), "hitmen": ("hitmen", None), "riots": ("steamers", None), "grasshoppers": ("pineapples", None), "hustlers": ("hustlers", None),
}
# Teams in the 2007 draft that the 2007 standings list only by the manager's name, so which is which isn't recorded.
UNKNOWN_2007 = {"uber pwnage", "tea baggers", "ari gold"}


def main() -> int:
    with db_connect() as conn:
        conn.read_only = True
        season = {(y, norm(n)): (s, n) for y, n, s in conn.execute(
            "select t.year, t.team_name, f.slug from team_seasons t join franchises f on f.id = t.franchise_id").fetchall()}
    by_slug = {(y, s): n for (y, _), (s, n) in season.items()}
    any_year = {k: s for (_, k), (s, _) in sorted(season.items())}

    out, problems = {}, []
    for year, gid in sorted(TABS.items()):
        step, picks = (4 if year == 2007 else 3), {}
        rows = _tab(gid)
        for row in rows if year == 2007 else rows[1:13]:  # below that is a tally by team
            for k in range(0, len(row) - 2, step):
                number, player, team = (" ".join(c.split()) for c in row[k:k + 3])
                if not number.isdigit():
                    continue
                if year == 2007:
                    player = player.rpartition(",")[0].rpartition(" ")[0]  # "Albert Pujols StL, 1B": the club is from when the list was copied
                low, slug, name = team.lower(), None, team
                if year == 2015 and low in NICKNAMES_2015:
                    slug, name = NICKNAMES_2015[low]
                    name = name or by_slug[year, slug]
                elif (year, norm(team)) in season:
                    slug, name = season[year, norm(team)]
                elif low in SAME_TEAM or norm(team) in any_year:
                    slug = SAME_TEAM.get(low) or any_year[norm(team)]
                if (year == 2007 and low in UNKNOWN_2007):
                    slug = None
                elif slug is None:
                    fixed = next(((s, n) for (y, k), (s, n) in season.items() if y == year and k.startswith(norm(team))), None)
                    if fixed:
                        slug, name = fixed
                    else:
                        problems.append((year, number, team))
                if int(number) in picks:
                    problems.append((year, number, "listed twice"))
                picks[int(number)] = {"player": player or None, "team": name, "slug": slug}
        if sorted(picks) != list(range(1, len(picks) + 1)):
            problems.append((year, "picks missing"))
        out[str(year)] = [picks[n] for n in sorted(picks)]
    print({y: len(p) for y, p in out.items()}, "problems:", problems or "none")
    if problems:
        return 1
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    for y, p in out.items():
        print(y, sorted({(x["team"], x["slug"]) for x in p}, key=str), "no player:", [i + 1 for i, x in enumerate(p) if not x["player"]])
    return 0


if __name__ == "__main__":
    sys.exit(main())
