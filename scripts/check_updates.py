"""Watchdog: fails when something managers would notice is wrong, so GitHub emails the commissioner.

Runs every 15 minutes in season (.github/workflows/watchdog.yml). It looks at when each update last worked, so it catches a sync
that is failing and one that has stopped running altogether. During games it also wants scores to be minutes old, not hours. It
opens the public site and asks MLB for today's schedule too, so a morning run finds trouble before the first pitch does.
"""
import sys
import time
from datetime import datetime, timedelta, timezone

import requests

SITE = "https://league-of-dreams.vercel.app"

FANTRAX = {"matchups": "Scores and standings", "rosters": "Rosters", "transactions": "Trades and pickups"}
OWN = {"own_scoring": "Scores and standings"}


def limit(now: datetime) -> timedelta:
    """How old is too old. March to October updates run every few minutes; in winter once an hour or once a day."""
    return timedelta(hours=3) if 3 <= now.month <= 10 else timedelta(hours=48)


def problems(last_success: dict, own_league: bool, now: datetime) -> list[str]:
    """One plain sentence per kind of data that is too old. After the switch from Fantrax only our own scoring counts."""
    out = []
    for dataset, label in (OWN if own_league else FANTRAX).items():
        last = last_success.get(dataset)
        if last is None:
            out.append(f"{label}: never updated.")
        elif now - last > limit(now):
            hours = int((now - last).total_seconds() // 3600)
            out.append(f"{label}: last updated {hours} hours ago.")
    return out


GAMES_LIMIT = {True: timedelta(minutes=12), False: timedelta(minutes=45)}  # our own scoring, or Fantrax's


def behind(last: datetime | None, first_pitch: datetime | None, own_league: bool, now: datetime) -> str | None:
    """Scores that stopped while games are on. first_pitch is the start of the earliest game that isn't over."""
    slack = GAMES_LIMIT[own_league]
    if first_pitch is None or now - first_pitch <= slack or (last is not None and now - last <= slack):
        return None
    return f"Scores are behind during games: last updated {int((now - last).total_seconds() // 60)} minutes ago." if last else "Scores are behind during games: never updated."


def unreachable(get) -> list[str]:
    """Pages that don't open, and MLB's feed. Each is tried three times, because one bad minute isn't news."""
    out = []
    for what, url, sign in ((f"The site's {p or 'front'} page", f"{SITE}/{p}", "League of Dreams") for p in ("", "standings", "schedule", "login")):
        out += [f"{what} doesn't open: {why}"] if (why := get(url, sign)) else []
    if why := get(f"https://statsapi.mlb.com/api/v1/schedule?sportId=1&date={datetime.now(timezone.utc):%Y-%m-%d}", '"dates"'):
        out.append(f"MLB's stats feed doesn't answer: {why}")
    return out


def try_page(url: str, sign: str) -> str | None:
    """None when the page opens and has the words it should, or what went wrong."""
    why = None
    for attempt in range(3):
        if attempt:
            time.sleep(10)
        try:
            r = requests.get(url, timeout=20)
            why = None if r.ok and sign in r.text and "Rain delay" not in r.text else f"it answered {r.status_code}" if not r.ok else "it opens but shows an error"
        except requests.RequestException as e:
            why = type(e).__name__
        if why is None:
            return None
    return why


def main() -> int:
    found = league_data() + unreachable(try_page)
    for p in found:
        print(f"::error title=Something is wrong on the site::{p}")
    if not found:
        print("Everything is up to date.")
    return 1 if found else 0


def league_data() -> list[str]:
    import psycopg
    from common import db_connect
    for attempt in range(3):
        try:
            conn = db_connect()
            break
        except psycopg.OperationalError:
            time.sleep(15)
    else:
        return ["The league's database doesn't answer."]
    with conn:
        last = dict(conn.execute("select dataset, last_success from sync_status").fetchall())
        own = conn.execute("select coalesce(bool_or(live), false) from league_config").fetchone()[0]
        first_pitch = conn.execute("""select min(start_at) from mlb_games where state <> 'Final' and coalesce(detail, '') not in ('Postponed', 'Cancelled')
                                      and start_at between now() - interval '18 hours' and now()""").fetchone()[0]
        stuck = conn.execute("select message from sync_status where dataset = 'mlb_boxes' and not ok and last_success < now() - interval '30 minutes'").fetchone()
    now = datetime.now(timezone.utc)
    found = problems(last, own, now)
    if not found and (late := behind(last.get("own_scoring" if own else "matchups"), first_pitch, own, now)):
        found.append(late)
    if own and stuck:
        found.append(f"MLB hasn't sent the stats for {stuck[0]} game(s) in over half an hour. Every other game is current.")
    return found


if __name__ == "__main__":
    sys.exit(main())
