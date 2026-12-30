"""Does a saved copy really bring the league back? Restores it into a throwaway database on this computer and compares every row.

  .venv/bin/python tests/test_backup.py FOLDER postgresql://postgres@127.0.0.1:PORT
"""
import pathlib
import re
import shutil
import sys
import tempfile

import psycopg

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))
import backup  # noqa: E402


def refused(f, *a) -> str:
    try:
        f(*a)
    except SystemExit as e:
        return str(e)
    raise AssertionError("should have been refused")


def main() -> int:
    folder, server = pathlib.Path(sys.argv[1]), sys.argv[2]
    assert re.match(r"postgres(ql)?://[^/]*@(127\.0\.0\.1|localhost)[:/]?", server + "/"), "Only a database on this computer"
    url = f"{server}/restore_test"
    with psycopg.connect(f"{server}/postgres", autocommit=True) as c:
        c.execute("drop database if exists restore_test with (force)")
        c.execute("create database restore_test")
    try:
        with psycopg.connect(url) as c:
            c.execute((HERE / "rehearsal" / "supabase_stand_in.sql").read_text())
        with tempfile.TemporaryDirectory() as d:
            bad = pathlib.Path(d) / "copy"
            shutil.copytree(folder, bad)
            f = bad / "tables" / "matchups.csv"
            f.write_bytes(f.read_bytes()[:-50])
            assert "matchups" in refused(backup.restore, bad, url, True)
        assert backup.restore(folder, url, True) == 0
        assert backup.compare(folder, url) == 0
        assert "isn't empty" in refused(backup.restore, folder, url, True)
        with psycopg.connect(url) as c:  # new rows must get fresh numbers, not ones already used
            for t in ("news", "league_log"):
                top = c.execute(f"select coalesce(max(id), 0) from {t}").fetchone()[0]
                nxt = c.execute("select nextval(pg_get_serial_sequence(%s, 'id'))", (t,)).fetchone()[0]
                assert nxt > top or top == 0, t
            c.execute("update franchises set name = name || '!' where id = 2")
        assert backup.compare(folder, url) == 1, "a changed row must be noticed"
    finally:
        with psycopg.connect(f"{server}/postgres", autocommit=True) as c:
            c.execute("drop database if exists restore_test with (force)")
    print("The copy brings the whole league back.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
