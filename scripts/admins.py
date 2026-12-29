"""Manage who can sign in: commissioners and team managers.

Usage:
  .venv/bin/python scripts/admins.py list
  .venv/bin/python scripts/admins.py add someone@example.com
  .venv/bin/python scripts/admins.py remove someone@example.com
  .venv/bin/python scripts/admins.py manager-add someone@example.com team-slug   (slugs: data/franchises.json)
  .venv/bin/python scripts/admins.py manager-remove someone@example.com

Adding someone also creates their login (they sign in with an emailed link;
there's no password). Removing them takes away commissioner rights at once.
"""
import sys

import requests

from common import db_connect, setting


def create_login(email: str) -> None:
    url, key = setting("NEXT_PUBLIC_SUPABASE_URL"), setting("SUPABASE_SECRET_KEY")
    r = requests.post(f"{url}/auth/v1/admin/users", timeout=30,
                      headers={"apikey": key, "Authorization": f"Bearer {key}"},
                      json={"email": email, "email_confirm": True})
    if not r.ok and "already" not in r.text:
        sys.exit(f"Couldn't create a login for {email}: {r.text[:200]}")


def managers(args: list[str]) -> None:
    email = args[1].strip().lower()
    with db_connect() as conn:
        if args[0] == "manager-add":
            team = conn.execute("select id, name from franchises where slug = %s and active", (args[2],)).fetchone()
            if not team:
                slugs = [r[0] for r in conn.execute("select slug from franchises where active order by slug")]
                sys.exit(f"No active team '{args[2]}'. Choose from: {', '.join(slugs)}")
            create_login(email)
            conn.execute("insert into team_managers values (%s, %s) on conflict (email) do update set franchise_id = excluded.franchise_id", (email, team[0]))
            print(f"{email} now runs {team[1]}.")
        else:
            n = conn.execute("delete from team_managers where email = %s", (email,)).rowcount
            print(f"{email} removed." if n else f"{email} wasn't a manager.")


def main() -> None:
    args = sys.argv[1:]
    if (args[:1] == ["manager-add"] and len(args) == 3) or (args[:1] == ["manager-remove"] and len(args) == 2):
        return managers(args)
    if len(sys.argv) < 2 or sys.argv[1] not in ("list", "add", "remove") or (sys.argv[1] != "list" and len(sys.argv) != 3):
        sys.exit(__doc__)
    action = sys.argv[1]
    with db_connect() as conn:
        if action == "add":
            email = sys.argv[2].strip().lower()
            create_login(email)
            conn.execute("insert into admins (email) values (%s) on conflict do nothing", (email,))
            print(f"{email} is now a commissioner.")
        elif action == "remove":
            email = sys.argv[2].strip().lower()
            n = conn.execute("delete from admins where email = %s", (email,)).rowcount
            print(f"{email} removed." if n else f"{email} wasn't a commissioner.")
        emails = [r[0] for r in conn.execute("select email from admins order by email")]
        print("Commissioners:", ", ".join(emails) or "(none)")


if __name__ == "__main__":
    main()
