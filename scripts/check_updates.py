"""Watchdog: fails when the site's data has stopped updating, so GitHub sends the commissioner one email.

Runs a few times a day (.github/workflows/watchdog.yml). It looks at when each update last worked, so it
catches a sync that is failing and a sync that has stopped running altogether.
"""
import sys
from datetime import datetime, timedelta, timezone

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


def main() -> int:
    from common import db_connect
    with db_connect() as conn:
        last = dict(conn.execute("select dataset, last_success from sync_status").fetchall())
        own = conn.execute("select coalesce(bool_or(live), false) from league_config").fetchone()[0]
    found = problems(last, own, datetime.now(timezone.utc))
    for p in found:
        print(f"::error title=The site has stopped updating::{p}")
    if not found:
        print("Everything is up to date.")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
