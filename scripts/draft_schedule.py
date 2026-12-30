"""Draft a season's matchups on purpose instead of by lot, writing data/schedule_YEAR.json. Reads the database; changes nothing in it.

  .venv/bin/python scripts/draft_schedule.py 2027 2027-03-24 2027-07-12     # year, MLB's opening day, Monday of All-Star week

The shape is the one the league has always played: a long week 1, a two-week All-Star week, everybody twice (eleven weeks apart, once at
home and once away), then two playoff weeks. What is chosen:
  - the last regular week, and week 11 before it, is the closest rivalries: long series with the most even records between today's managers
  - week 1 has last year's championship again
  - nobody meets the opponent he had in the same week last year, or in either long week
"""
import itertools
import json
import random
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta

from common import ROOT, db_connect

WEEKS, HALF = 22, 11


def dates(opening: date, all_star: date) -> list[tuple[date, date]]:
    out, s = [], opening
    for w in range(1, WEEKS + 3):
        e = s + timedelta(days=7 - s.isoweekday() + (7 if w == 1 or s == all_star else 0))
        out.append((s, e))
        s = e + timedelta(days=1)
    if all_star not in [s for s, _ in out[:WEEKS]]:
        raise SystemExit("The All-Star week doesn't start one of the regular weeks.")
    return out


def rivalry(w: int, l: int, t: int) -> float:
    """Bigger for a longer and more even series."""
    met = w + l + t
    return met * (1 - abs(w - l) / met) if met else 0


def best_pairs(teams: list[int], score) -> tuple[float, list[tuple[int, int]]]:
    """The way to pair everyone off with the highest total."""
    if not teams:
        return 0, []
    a, rest = teams[0], teams[1:]
    return max(((score(a, b) + (s := best_pairs([x for x in rest if x != b], score))[0], [(a, b), *s[1]]) for b in rest), key=lambda x: x[0])


def rounds(t: list[int]) -> list[list[tuple[int, int]]]:
    """Eleven rounds in which everyone meets everyone once: the last team stays put and the rest rotate."""
    return [[(t[11], t[r])] + [(t[(r + i) % 11], t[(r - i) % 11]) for i in range(1, 6)] for r in range(11)]


def main() -> int:
    year, opening, all_star = int(sys.argv[1]), date.fromisoformat(sys.argv[2]), date.fromisoformat(sys.argv[3])
    with db_connect() as conn:
        conn.read_only = True
        rows = lambda q, *a: [tuple(r) for r in conn.execute(q, a).fetchall()]
        name = dict(rows("select id, name from franchises where active"))
        who = {(f, y): m for f, y, m in rows("select franchise_id, year, manager_label from team_seasons")}
        now = {f: who[f, max(y for g, y in who if g == f)] for f in name}
        # 2020's all-play weeks don't count as meetings, as everywhere else on the site.
        games = rows("select year, period, stage, home_id, away_id, winner_id, home_w, home_l from matchups where status = 'final' and not all_play and year < %s", year)
    if len(name) != 12:
        raise SystemExit(f"Expected 12 active teams, found {len(name)}")
    team = {m: f for f, m in now.items()}
    record: dict[frozenset, Counter] = defaultdict(Counter)
    for y, _, _, h, a, won, hw, hl in games:
        h2, a2 = team.get(who.get((h, y))), team.get(who.get((a, y)))
        if h2 and a2:
            winner = won or (h if hw > hl else a if hl > hw else None)
            record[frozenset((h2, a2))][{h: h2, a: a2}.get(winner, 0)] += 1
    score = lambda a, b: rivalry((r := record[frozenset((a, b))])[a], r[b], r[0])
    last = [g for g in games if g[0] == year - 1]
    title = next(frozenset(g[3:5]) for g in last if g[2] == "final")
    before = {(w, frozenset((h, a))) for _, w, stage, h, a, *_ in last if stage == "regular"}
    weeks = dates(opening, all_star)
    long = [w for w, (s, e) in enumerate(weeks[:WEEKS], 1) if (e - s).days > 7]
    was_long = {p for w, p in before if w in (1, 16)}

    # Week 11/22 is fixed first; then find an order for the rest that keeps every promise.
    _, close = best_pairs(sorted(name), lambda a, b: -1e9 if frozenset((a, b)) == title else score(a, b))
    dice, found = random.Random(year), None
    for _ in range(400_000):
        pairs = [list(p) for p in close]
        dice.shuffle(pairs)
        for p in pairs:
            dice.shuffle(p)
        t = [0] * 12
        t[11], t[0] = pairs[0]
        for i, p in enumerate(pairs[1:], 1):
            t[i], t[-i % 11] = p
        first, *rest = rounds(t)
        opener = next((r for r in rest if title in map(frozenset, r)), None)
        rest.remove(opener)
        dice.shuffle(rest)
        order = [opener, *rest, first]
        week = [(w, frozenset(p)) for w in range(1, WEEKS + 1) for p in order[(w - 1) % HALF]]
        if any(x in before for x in week) or any(w in long and p in was_long and p != title for w, p in week):
            continue
        found = order
        break
    if not found:
        raise SystemExit("No schedule keeps every promise.")
    out, homes = [], Counter()
    for w, (s, e) in enumerate(weeks, 1):
        label = "Playoffs · Round 1" if w == WEEKS + 1 else "Championship" if w == WEEKS + 2 else f"Week {w}"
        games_ = []
        if w <= WEEKS:
            for k, (a, b) in enumerate(found[(w - 1) % HALF]):
                if w <= HALF:  # whoever has had fewer home weeks gets this one; the second meeting is the other way round
                    h, v = (a, b) if (homes[a], k % 2) <= (homes[b], 0) else (b, a)
                    homes[h] += 1
                else:
                    h, v = next((v, h) for h, v in out[w - 1 - HALF]["games"] if {h, v} == {a, b})
                games_.append([h, v])
        out.append({"week": w, "label": label, "start": str(s), "end": str(e), "games": games_})

    met = Counter(frozenset(g) for w in out for g in w["games"])
    assert set(met.values()) == {2} and len(met) == 66
    assert all(sorted(x for g in w["games"] for x in g) == sorted(name) for w in out[:WEEKS])
    assert set(Counter(h for w in out for h, _ in w["games"]).values()) == {HALF}
    (ROOT / "data" / f"schedule_{year}.json").write_text(json.dumps({"year": year, "weeks": out}, ensure_ascii=False, indent=1) + "\n")
    for w in out:
        print(f"{w['label']:20} {w['start']} to {w['end']}  " + ", ".join(f"{name[v]} at {name[h]}" for h, v in w["games"]))
    print("\nRivalries:", "; ".join(f"{now[a]} v {now[b]} {record[frozenset((a, b))][a]}-{record[frozenset((a, b))][b]}-{record[frozenset((a, b))][0]}" for a, b in close))
    print("Home weeks in a row, most:", max(len(list(g)) for f in name for k, g in itertools.groupby([any(h == f for h, _ in w["games"]) for w in out[:WEEKS]]) if k))
    return 0


if __name__ == "__main__":
    sys.exit(main())
