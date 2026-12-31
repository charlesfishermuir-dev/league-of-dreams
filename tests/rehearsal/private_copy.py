"""Build a private copy of the league's database on this computer, for rehearsals.

  .venv/bin/python tests/rehearsal/private_copy.py postgresql://postgres@127.0.0.1:PORT NAME [--fresh]

Reads the real database once (read-only) and keeps that snapshot in data/cache/, which git ignores; --fresh reads it again.
Email addresses, commissioner accounts and chat are never copied.
"""
import pathlib
import pickle
import re
import sys

import psycopg
from psycopg.types.json import Jsonb

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
SNAPSHOT = ROOT / "data" / "cache" / "rehearsal_snapshot.pkl"
PRIVATE = {"admins", "team_managers", "schema_migrations", "trade_block", "trade_wants"}


def snapshot(fresh: bool) -> dict:
    if fresh or not SNAPSHOT.exists():
        from common import db_connect
        out = {}
        with db_connect() as real:
            real.read_only = True
            for (t,) in real.execute("select tablename from pg_tables where schemaname = 'public' order by 1").fetchall():
                if t not in PRIVATE and not t.startswith("chat_"):
                    cur = real.execute(f'select * from "{t}"')
                    out[t] = ([c.name for c in cur.description], [c.type_code for c in cur.description], cur.fetchall())
        SNAPSHOT.write_bytes(pickle.dumps(out))
    return pickle.loads(SNAPSHOT.read_bytes())


def build(server: str, name: str, fresh: bool = False) -> str:
    assert re.match(r"postgres(ql)?://[^/]*@(127\.0\.0\.1|localhost)[:/]?", server + "/"), "Only a database on this computer"
    data = snapshot(fresh)
    with psycopg.connect(f"{server}/postgres", autocommit=True) as c:
        c.execute(f'drop database if exists "{name}" with (force)')
        c.execute(f'create database "{name}"')
    with psycopg.connect(f"{server}/{name}") as c:
        c.execute((pathlib.Path(__file__).parent / "supabase_stand_in.sql").read_text())
        for f in sorted((ROOT / "supabase" / "migrations").glob("*.sql")):
            c.execute(f.read_text().replace("create extension if not exists pg_cron;", ""))
        c.execute("set session_replication_role = replica")
        have = {r[0] for r in c.execute("select tablename from pg_tables where schemaname = 'public'")}
        for t, (cols, types, rows) in data.items():
            if t not in have:
                print(f"skipped {t}: not in this branch's migrations")
                continue
            c.execute(f'delete from "{t}"')
            with c.cursor() as cur, cur.copy(f'copy "{t}" ({",".join(cols)}) from stdin') as copy:
                for r in rows:
                    copy.write_row([Jsonb(v) if ty in (114, 3802) and v is not None else v for v, ty in zip(r, types)])
            if "id" in cols and rows and isinstance(rows[0][cols.index("id")], int):
                seq = c.execute("select pg_get_serial_sequence(%s, 'id')", (t,)).fetchone()[0]
                if seq:
                    c.execute("select setval(%s, (select max(id) from " + t + "))", (seq,))
        c.execute("set session_replication_role = origin")
        c.execute("insert into admins values ('boss@test.local')")  # a stand-in commissioner
    with psycopg.connect(f"{server}/{name}", autocommit=True) as c:
        c.execute("analyze")
    return f"{server}/{name}"


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    print("built", build(args[0], args[1], "--fresh" in sys.argv))
