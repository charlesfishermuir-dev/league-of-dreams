"""What happens to the scores when MLB's feed breaks in the middle of a night of games. On a private copy, never the real league.

  .venv/bin/python tests/rehearsal/season.py postgresql://postgres@127.0.0.1:PORT/NAME 2026-08-03
  node tests/rehearsal/time_machine.mjs 54340 &
  .venv/bin/python tests/rehearsal/outage.py postgresql://postgres@127.0.0.1:PORT/NAME http://127.0.0.1:54340 2026-08-03

Scores have to stay as they were while it's down, one bad game mustn't hold up the others, and everything has to catch up after.
"""
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import psycopg
import requests

from evening import Clock
from season import League, live
from scoring import add_up

URL, MACHINE, DAY = sys.argv[1:4]
fault = {"kind": None, "game": None}


class Feed(BaseHTTPRequestHandler):
    """Passes everything on to the time machine, except what's broken."""

    def do_GET(self):
        kind, box = fault["kind"], self.path.endswith("boxscore") or "/boxscore?" in self.path
        mine = box and f"/game/{fault['game']}/" in self.path
        if kind == "silent" or kind == "one silent" and mine:
            time.sleep(60)
            return
        if kind == "down" or kind == "one down" and mine or kind == "boxes down" and box:
            return self.answer(503, b"unavailable")
        if kind == "nonsense":
            return self.answer(200, b"<html>We'll be right back</html>")
        if kind == "one empty" and mine:
            return self.answer(200, b'{"teams": {"home": {"players": {}}, "away": {"players": {}}}}')
        r = requests.get(MACHINE + self.path, timeout=60)
        self.answer(r.status_code, r.content)

    def answer(self, code, body):
        try:
            self.send_response(code)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *a):
        pass


def main() -> int:
    server = ThreadingHTTPServer(("127.0.0.1", 0), Feed)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    L = League(URL)
    live.mlb.BASE = f"http://127.0.0.1:{server.server_port}/api/v1"
    live.db_connect = lambda: psycopg.connect(URL)
    live.datetime = Clock
    scores = lambda: L.q("select home_id, away_id, home_w, home_l, home_t, home_stats, away_stats from own_matchups where status = 'live' order by 1")
    lines = lambda pk: L.q("select player_id, bat, pit from player_lines where game_pk = %s order by 1", pk)
    status = lambda d="own_scoring": L.q("select ok, last_success, message from sync_status where dataset = %s", d)[0]

    def at(hhmm, kind=None, game=None):
        Clock.moment = live.datetime.fromisoformat(f"{DAY}T{hhmm}").replace(tzinfo=live.CENTRAL)
        L.clock(f"{DAY} {hhmm}")
        requests.post(f"{MACHINE}/clock/{Clock.moment.astimezone(live.ZoneInfo('UTC')):%Y-%m-%dT%H:%M:%SZ}", timeout=10).raise_for_status()
        fault.update(kind=kind, game=game)
        t, why = time.monotonic(), None
        try:
            note = live.one_pass(False, False, False)
        except Exception as e:
            note, why = f"failed: {str(e)[:90]}", e
        print(f"{hhmm} {kind or 'healthy':11} {time.monotonic() - t:5.1f}s  {note}", flush=True)
        return why

    L.check(at("19:30") is None, "a healthy pass failed")
    before, seen = scores(), status()[1]
    for hhmm, kind in (("19:40", "down"), ("19:45", "nonsense"), ("19:50", "silent"), ("20:00", "boxes down")):
        L.check(at(hhmm, kind) is not None, f"{kind}: the pass should have failed")
        L.check(scores() == before, f"{kind}: scores changed while the feed was broken")
        L.check(status()[0] is False and status()[1] == seen, f"{kind}: the site would have said the scores were fresh")
    # One bad game: the others move on, it keeps what it had.
    at("20:10")
    game = L.one("select g.pk from mlb_games g join player_lines l on l.game_pk = g.pk where g.day = %s and g.state = 'Live' group by 1 order by count(*) desc limit 1", DAY)
    others = "select count(*), sum((bat->>'AB')::int) from player_lines l join mlb_games g on g.pk = l.game_pk where g.day = %s and g.pk <> %s"
    for hhmm, kind in (("20:25", "one down"), ("20:40", "one silent"), ("20:55", "one empty")):
        had, rest = lines(game), L.q(others, DAY, game)
        L.check(at(hhmm, kind, game) is None, f"{kind}: one bad game stopped everyone's scores")
        L.check(lines(game) == had and had, f"{kind}: the bad game lost its numbers")
        L.check(L.q(others, DAY, game) != rest, f"{kind}: the other games didn't move on")
        L.check(status("mlb_boxes")[0] is False and status("mlb_boxes")[2] == "1", f"{kind}: nothing says a game is missing")
    # Back to normal: everything has caught up with MLB.
    at("21:10")
    L.check(status("mlb_boxes")[0] is True and status()[0] is True, "still says something is wrong after it was fixed")
    for pk, in L.q("select pk from mlb_games where day = %s and state <> 'Preview' and coalesce(detail, '') <> 'Postponed'", DAY):
        want = add_up([x for p in live.mlb.boxscore(pk) for x in (p["bat"], p["pit"]) if x])
        have = add_up([x for _, b, p in lines(pk) for x in (b, p) if x])
        L.check(+want == +have, f"game {pk} hasn't caught up")
    print("problems:", len(L.bad))
    for b in L.bad:
        print("  -", b[:300])
    return 1 if L.bad else 0


if __name__ == "__main__":
    sys.exit(main())
