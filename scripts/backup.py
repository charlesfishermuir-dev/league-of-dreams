"""Save a complete copy of the league as plain files, and bring it back.

  .venv/bin/python scripts/backup.py save FOLDER                # reads the real database; changes nothing in it
  .venv/bin/python scripts/backup.py restore FOLDER DATABASE    # into an EMPTY database only (a postgresql:// address)
  .venv/bin/python scripts/backup.py compare FOLDER DATABASE    # is that database the same as the copy?
  .venv/bin/python scripts/backup.py logins FOLDER              # after a restore to a new Supabase project: sign-ins again
  .venv/bin/python scripts/backup.py pictures FOLDER            # and then the pictures sent in chat

One spreadsheet-style file per table (tables/*.csv), sign-in addresses (logins.csv), chat pictures (pictures/) and a count of everything
(contents.json). Pictures need SUPABASE_SECRET_KEY; without it everything else is still saved, and the run says so.
The files hold email addresses and private chat: keep them somewhere private, NEVER in this repository, which is public.
Not included: passwords or keys (there are no passwords).
"""
import csv
import hashlib
import json
import os
import pathlib
import re
import sys
from datetime import datetime, timezone

import psycopg
import requests
from psycopg import sql

from common import ROOT, db_connect, db_url, setting

NEVER_FEWER = ("seasons", "team_seasons", "matchups", "franchises", "managers")  # history only grows
SKIP = {"schema_migrations"}  # written by the restore itself
MIGRATIONS = ROOT / "supabase" / "migrations"


def tables(conn) -> dict[str, tuple[list[str], list[str]]]:
    """Every public table: its columns, and the ones that identify a row (so files come out in the same order each week)."""
    out = {}
    for (t,) in conn.execute("select tablename from pg_tables where schemaname = 'public' order by 1").fetchall():
        if t not in SKIP:
            cols = [r[0] for r in conn.execute("""select column_name from information_schema.columns where table_schema = 'public'
                and table_name = %s and is_generated = 'NEVER' order by ordinal_position""", (t,)).fetchall()]
            key = [r[0] for r in conn.execute("""select a.attname from pg_index i cross join unnest(i.indkey) with ordinality k(n, o)
                join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.n
                where i.indrelid = format('public.%%I', %s::text)::regclass and i.indisprimary order by k.o""", (t,)).fetchall()]
            out[t] = cols, key or cols
    return out


def names(cols: list[str]) -> sql.Composed:
    return sql.SQL(", ").join(map(sql.Identifier, cols))


def dump(conn, query, *args) -> bytes:
    with conn.cursor() as cur, cur.copy(sql.SQL("copy ({}) to stdout with (format csv, header)").format(query), *args) as copy:
        return b"".join(bytes(b) for b in copy)


def read(conn) -> dict[str, bytes]:
    conn.execute("set local timezone = 'UTC'")
    return {t: dump(conn, sql.SQL("select {} from public.{} order by {}").format(names(cols), sql.Identifier(t), names(key)))
            for t, (cols, key) in tables(conn).items()}


def count(data: bytes) -> int:
    return sum(1 for _ in csv.reader(data.decode().splitlines(keepends=True))) - 1


PICTURE = re.compile(r"[0-9a-f-]{36}/[A-Za-z0-9_-][A-Za-z0-9._-]*")  # sender's id / file, as the chat names them. Never a path out of the folder.


def storage() -> tuple[str, dict[str, str]] | None:
    """Where the chat's pictures live and the key that opens them, or None without a key."""
    key = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    if not key:
        return None
    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    if not url:  # the weekly job only knows the database address, which has the project's name in it
        ref = re.search(r"//postgres\.([a-z]{20}):|@db\.([a-z]{20})\.supabase\.co", db_url())
        if not ref:
            sys.exit("Set NEXT_PUBLIC_SUPABASE_URL so the chat pictures can be found.")
        url = f"https://{ref[1] or ref[2]}.supabase.co"
    return url.rstrip("/"), {"apikey": key, "Authorization": f"Bearer {key}"}


def save_pictures(folder: pathlib.Path, listed: list[tuple[str, int, str]], store: tuple[str, dict[str, str]] | None) -> tuple[dict[str, dict], list[str]]:
    """Copy the pictures not copied before (one never changes once sent) and drop those deleted from the chat; earlier weeks still have them.
    `listed` is name, size and kind. Returns what the copy holds now, and what went wrong."""
    root, held, wrong = folder / "pictures", {}, []
    names_now = {n for n, _, _ in listed}
    for old in [f for f in root.rglob("*") if f.is_file()]:
        if old.relative_to(root).as_posix() not in names_now:
            old.unlink()
    failed = 0
    for name, size, kind in listed:
        f = root / name
        if not PICTURE.fullmatch(name):
            wrong.append("A picture has a name the chat doesn't use, so it wasn't copied")
            continue
        if not (f.is_file() and f.stat().st_size == size):
            if not store:
                failed += 1
                continue
            try:
                r = requests.get(f"{store[0]}/storage/v1/object/authenticated/chat/{name}", headers=store[1], timeout=30)
                data = r.content if r.ok else b""
            except requests.RequestException:
                data = b""
            if not data or len(data) != size:
                failed += 1
                continue
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
        held[name] = {"type": kind, "sha256": hashlib.sha256(f.read_bytes()).hexdigest()}
    if failed:
        wrong.append(f"{failed} chat pictures weren't copied" + ("" if store else ". The backup needs SUPABASE_SECRET_KEY to open them"))
    return held, wrong


def save(folder: pathlib.Path) -> int:
    with db_connect() as conn:
        conn.read_only = True
        conn.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ  # one moment in time, even if someone makes a move meanwhile
        data = read(conn)
        logins = dump(conn, sql.SQL("select id, email, created_at from auth.users where email is not null and deleted_at is null order by created_at, id"))
        listed = conn.execute("""select name, coalesce((metadata->>'size')::bigint, -1), coalesce(metadata->>'mimetype', '')
            from storage.objects where bucket_id = 'chat' order by name""").fetchall()
        built = [r[0] for r in conn.execute("select name from schema_migrations order by 1").fetchall()]
    rows = {t: count(b) for t, b in data.items()}
    note = folder / "contents.json"
    before = json.loads(note.read_text())["rows"] if note.exists() else {}
    fewer = [f"{t}: {before[t]} last time, {rows.get(t, 0)} now" for t in NEVER_FEWER if rows.get(t, 0) < before.get(t, 1)]
    (folder / "tables").mkdir(parents=True, exist_ok=True)
    for old in (folder / "tables").glob("*.csv"):
        if old.stem not in data:
            old.unlink()
    for t, b in data.items():
        (folder / "tables" / f"{t}.csv").write_bytes(b)
    (folder / "logins.csv").write_bytes(logins)
    pictures, wrong = save_pictures(folder, listed, storage())
    note.write_text(json.dumps({"saved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "migrations": built, "rows": rows,
        "logins": count(logins), "chat_pictures": len(listed), "sha256": {t: hashlib.sha256(b).hexdigest() for t, b in data.items()}, "pictures": pictures}, indent=1) + "\n")
    print(f"Saved {len(rows)} tables, {sum(rows.values()):,} rows, {len(logins) + sum(map(len, data.values())):,} bytes. Chat pictures: {len(pictures)} of {len(listed)}.")
    for f in fewer:
        print(f"::error title=League history got smaller::{f}. Earlier copies are still kept.")
    for w in wrong:
        print(f"::error title=Chat pictures::{w}. Everything else was saved.")
    return 1 if fewer or wrong else 0


def load(folder: pathlib.Path) -> tuple[dict, dict[str, bytes]]:
    note = json.loads((folder / "contents.json").read_text())
    data = {t: (folder / "tables" / f"{t}.csv").read_bytes() for t in note["rows"]}
    damaged = [t for t, b in data.items() if hashlib.sha256(b).hexdigest() != note["sha256"][t]]
    if damaged:
        sys.exit(f"These files changed since they were saved: {', '.join(damaged)}. Nothing was done.")
    return note, data


def restore(folder: pathlib.Path, url: str, rehearsal: bool = False) -> int:
    note, data = load(folder)
    with psycopg.connect(url, connect_timeout=15) as conn:  # all or nothing
        if conn.execute("select 1 from pg_tables where schemaname = 'public' limit 1").fetchone():
            sys.exit("That database isn't empty. A restore only ever goes into an empty one. Nothing was done.")
        conn.execute("create table schema_migrations (name text primary key, applied_at timestamptz default now())")
        conn.execute("alter table schema_migrations enable row level security")
        for name in note["migrations"]:
            text = (MIGRATIONS / name).read_text()
            conn.execute(text.replace("create extension if not exists pg_cron;", "") if rehearsal else text)
            conn.execute("insert into schema_migrations (name) values (%s)", (name,))
        conn.execute("set local session_replication_role = replica")  # rows arrive table by table, so check links at the end instead
        have = tables(conn)
        if set(have) != set(data):
            sys.exit(f"The copy and the site's setup files disagree about: {', '.join(sorted(set(have) ^ set(data)))}. Nothing was done.")
        for t in have:
            conn.execute(sql.SQL("delete from public.{}").format(sql.Identifier(t)))  # starting rows the setup files put in
        for t, b in data.items():
            cols = next(csv.reader(b.decode().splitlines()))
            with conn.cursor() as cur, cur.copy(sql.SQL("copy public.{} ({}) from stdin with (format csv, header)").format(sql.Identifier(t), names(cols))) as copy:
                copy.write(b)
            for c in cols:
                seq = conn.execute("select pg_get_serial_sequence(format('public.%%I', %s::text), %s)", (t, c)).fetchone()[0]
                if seq:
                    conn.execute(sql.SQL("select setval(%s, coalesce(max({}), 1), max({}) is not null) from public.{}").format(
                        sql.Identifier(c), sql.Identifier(c), sql.Identifier(t)), (seq,))
        conn.execute("set local session_replication_role = origin")
        broken = links(conn)
        if broken:
            sys.exit(f"Rows point at something that isn't there: {broken}. Nothing was done.")
    print(f"Restored the copy from {note['saved_at']}: {sum(note['rows'].values()):,} rows.")
    return 0


def links(conn) -> list[str]:
    """Links between tables that lead nowhere. Links to sign-ins are left out: those come back with the logins step."""
    out = []
    for name, a, b, ak, bk in conn.execute("""select c.conname, c.conrelid::regclass::text, c.confrelid::regclass::text,
          (select array_agg(attname::text order by o) from unnest(c.conkey) with ordinality k(n, o) join pg_attribute on attrelid = c.conrelid and attnum = n),
          (select array_agg(attname::text order by o) from unnest(c.confkey) with ordinality k(n, o) join pg_attribute on attrelid = c.confrelid and attnum = n)
        from pg_constraint c join pg_class r on r.oid = c.confrelid
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace and r.relnamespace = 'public'::regnamespace""").fetchall():
        on = " and ".join(f'b."{y}" = a."{x}"' for x, y in zip(ak, bk))
        full = " and ".join(f'a."{x}" is not null' for x in ak)
        n = conn.execute(f"select count(*) from {a} a where {full} and not exists (select 1 from {b} b where {on})").fetchone()[0]
        if n:
            out.append(f"{name} ({n})")
    return out


def compare(folder: pathlib.Path, url: str) -> int:
    _, data = load(folder)
    with psycopg.connect(url, connect_timeout=15) as conn:
        conn.read_only = True
        now = read(conn)
    different = [t for t in sorted(set(data) | set(now)) if data.get(t) != now.get(t)]
    print(f"Different: {', '.join(different)}" if different else f"Exactly the same: {len(data)} tables.")
    return 1 if different else 0


def logins(folder: pathlib.Path) -> int:
    """Uses NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY, so point those at the new project first. Keeps each account's id: chat depends on it."""
    url, key = setting("NEXT_PUBLIC_SUPABASE_URL"), setting("SUPABASE_SECRET_KEY")
    people = list(csv.DictReader((folder / "logins.csv").open()))
    failed = 0
    for p in people:
        r = requests.post(f"{url}/auth/v1/admin/users", timeout=30, headers={"apikey": key, "Authorization": f"Bearer {key}"},
                          json={"id": p["id"], "email": p["email"], "email_confirm": True})
        failed += not r.ok and "already" not in r.text
    print(f"{len(people) - failed} of {len(people)} sign-ins are in place.")
    return 1 if failed else 0


def pictures(folder: pathlib.Path, store: tuple[str, dict[str, str]] | None = None) -> int:
    """Put the chat's pictures back, under the same names the messages use. Needs the same two settings as `logins`. Safe to run again."""
    store = store or (setting("NEXT_PUBLIC_SUPABASE_URL").rstrip("/"), {"apikey": (key := setting("SUPABASE_SECRET_KEY")), "Authorization": f"Bearer {key}"})
    held = json.loads((folder / "contents.json").read_text()).get("pictures", {})
    files = {n: (folder / "pictures" / n).read_bytes() if PICTURE.fullmatch(n) and (folder / "pictures" / n).is_file() else b"" for n in held}
    damaged = [n for n, b in files.items() if hashlib.sha256(b).hexdigest() != held[n]["sha256"]]
    if damaged:
        sys.exit(f"{len(damaged)} pictures are missing or changed since they were saved. Nothing was done.")
    failed = 0
    for n, b in files.items():
        r = requests.post(f"{store[0]}/storage/v1/object/chat/{n}", data=b, timeout=60,
                          headers={**store[1], "Content-Type": held[n]["type"], "Cache-Control": "max-age=31536000"})
        failed += not r.ok and "exists" not in r.text.lower()
    print(f"{len(files) - failed} of {len(files)} pictures are in place.")
    return 1 if failed else 0


def main() -> int:
    what, rest = (sys.argv[1:2] or [""])[0], sys.argv[2:]
    if what == "save" and len(rest) == 1:
        folder = pathlib.Path(rest[0]).resolve()
        if folder.is_relative_to(ROOT) and not folder.is_relative_to(ROOT / "data" / "cache"):
            sys.exit("Not inside this project: it's public. Choose another folder.")
        return save(folder)
    if what == "restore" and len(rest) == 2:
        return restore(pathlib.Path(rest[0]), rest[1])
    if what == "compare" and len(rest) == 2:
        return compare(pathlib.Path(rest[0]), rest[1])
    if what == "logins" and len(rest) == 1:
        return logins(pathlib.Path(rest[0]))
    if what == "pictures" and len(rest) == 1:
        return pictures(pathlib.Path(rest[0]))
    sys.exit(__doc__)


if __name__ == "__main__":
    sys.exit(main())
