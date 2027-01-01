"""Dress rehearsal of one real evening: scripts/live.py runs every few minutes while MLB's feed replays that night.

  .venv/bin/python tests/rehearsal/season.py  postgresql://postgres@127.0.0.1:PORT/season 2026-08-18
  node tests/rehearsal/time_machine.mjs 54340 &
  .venv/bin/python tests/rehearsal/evening.py postgresql://postgres@127.0.0.1:PORT/season http://127.0.0.1:54340 2026-08-18 [FROM TO EVERY]

FROM and TO are Central times like 17:00 and 26:00 (2 am), EVERY is minutes. Stops with the database as it was at TO.
"""
import json
import sys
from collections import Counter
from datetime import date, datetime, timedelta

import psycopg
import requests

from season import CACHE, League, live, mail
from scoring import categories, compare

URL, MACHINE, DAY = sys.argv[1:4]
FROM, TO, EVERY = (sys.argv[4:7] + ["12:00", "27:00", "10"][len(sys.argv) - 4:])[:3]


class Clock(datetime):
    """datetime, except that now() is the rehearsal's moment."""
    moment = None

    @classmethod
    def now(cls, tz=None):
        return cls.moment.astimezone(tz) if tz else cls.moment.astimezone().replace(tzinfo=None)


def main() -> int:
    L = League(URL)
    live.mlb.BASE = f"{MACHINE}/api/v1"
    live.db_connect = lambda: psycopg.connect(URL)
    live.datetime = Clock
    midnight = datetime.fromisoformat(DAY).replace(tzinfo=live.CENTRAL)
    at = lambda hhmm: midnight + timedelta(hours=int(hhmm.split(":")[0]), minutes=int(hhmm.split(":")[1]))
    now, seen, scores = at(FROM), {}, None
    while now <= at(TO):
        Clock.moment = now
        L.clock(now.strftime("%Y-%m-%d %H:%M"))
        requests.post(f"{MACHINE}/clock/{now.astimezone(live.ZoneInfo('UTC')).strftime('%Y-%m-%dT%H:%M:%SZ')}", timeout=10).raise_for_status()
        try:
            note = live.one_pass(False, False, False)
        except Exception as e:
            L.bad.append(f"{L.now}: a scoring pass failed: {e}")
            note = "FAILED"
        L.q("update sync_status set last_attempt = _now(), last_success = _now() where last_attempt > _now()")
        games = L.q("select pk, state, detail, start_at at time zone 'America/Chicago', home_team, away_team, lines_final from mlb_games where day = %s", DAY)
        for pk, state, detail, start, home, away, saved in games:
            was = seen.get(pk, ("Preview", ""))[0]
            order = ["Preview", "Live", "Final"]
            L.check(order.index(state) >= order.index(was) or detail == "Postponed", f"game {pk} went from {was} back to {state} ({detail})")
            if (state, detail) != seen.get(pk):
                seen[pk] = (state, detail)
            # A started game's players are locked; one still to come leaves them free.
            started = L.now[:10] > DAY or state != "Preview" or start and start <= datetime.fromisoformat(L.now) + timedelta(minutes=1)
            for p, locked in L.q("select p.id, _locked(p.id, %s) from players p join roster_spots r on r.player_id = p.id where p.team_id in (%s, %s)", DAY, home, away):
                twice = sum(1 for g in games if {home, away} & {g[4], g[5]}) > 1
                L.check(twice or detail in ("Postponed", "Cancelled") or locked == bool(started), f"player {p}: locked is {locked}, but his game is {state} ({detail}), start {start}")
        # Add the week up a second way and compare with what the public page shows.
        week, first = L.q("select period, start_date from own_periods where %s between start_date and end_date", DAY)[0]
        raw = live.team_totals(L.c, first, date.fromisoformat(L.now[:10]))
        now_scores = {}
        for a, b, w, l, t, status, winner in L.q("select home_id, away_id, home_w, home_l, home_t, status, winner_id from matchups where year = 2026 and period = %s", week):
            now_scores[a, b] = (w, l, t)
            L.check(w + l + t == 12, f"{a} v {b}: {w}-{l}-{t} isn't 12 categories")
            L.check(compare(categories(raw.get(a, Counter())), categories(raw.get(b, Counter()))) == (w, l, t) or status == "final", f"{a} v {b}: the public score is behind")
            L.check((status == "live" and winner is None) or L.now[:10] > str(date.fromisoformat(DAY)), f"{a} v {b} is {status} with winner {winner}")
        states = Counter(s for s, _ in seen.values())
        print(L.now[11:], note, dict(states), "score changes" if scores and scores != now_scores else "", flush=True)
        scores = now_scores
        now += timedelta(minutes=int(EVERY))
    # Every finished game's lines must be the final ones.
    off = 0
    for (pk,) in L.q("select pk from mlb_games where day = %s and state = 'Final' and lines_final", DAY):
        want = {p["id"]: (p["bat"], p["pit"]) for p in json.loads((CACHE / "boxes" / f"{pk}.json").read_text())}
        short = lambda x: {k: v for k, v in (x or {}).items() if v}
        got = {p: (b, i) for p, b, i in L.q("select player_id, bat, pit from player_lines where game_pk = %s", pk)}
        diff = {p for p in want.keys() | got.keys() if tuple(map(short, want.get(p, (None, None)))) != tuple(map(short, got.get(p, (None, None))))}
        off += len(diff)
        if diff:
            print(f"  game {pk}: {len(diff)} players' lines differ from MLB's final ones")
    print("problems:", len(L.bad))
    for b in L.bad[:25]:
        print("  -", b[:300])
    return 1 if L.bad else 0


if __name__ == "__main__":
    sys.exit(main())
