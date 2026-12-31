"""Do chat pictures get into the backup and back out? Uses a pretend picture store on this computer.

  .venv/bin/python -m unittest tests.test_backup_pictures
"""
import json
import os
import pathlib
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import backup  # noqa: E402

WHO = "11111111-2222-3333-4444-555555555555"
A, B = f"{WHO}/one.jpg", f"{WHO}/two.png"


class Store(BaseHTTPRequestHandler):
    files, asked, kinds = {}, [], {}

    def reply(self, code, body=b""):
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        name = self.path.removeprefix("/storage/v1/object/authenticated/chat/")
        self.asked.append(name)
        ok = self.headers["apikey"] == "k" and name in self.files
        self.reply(200 if ok else 400, self.files.get(name, b"") if ok else b"{}")

    def do_POST(self):
        name, body = self.path.removeprefix("/storage/v1/object/chat/"), self.rfile.read(int(self.headers["Content-Length"]))
        if name in self.files:
            return self.reply(400, b'{"error":"Duplicate","message":"The resource already exists"}')
        self.files[name], self.kinds[name] = body, self.headers["Content-Type"]
        self.reply(200)

    def log_message(self, *a):
        pass


class Pictures(unittest.TestCase):
    def setUp(self):
        Store.files, Store.asked, Store.kinds = {A: b"jpeg bytes", B: b"\x89PNG"}, [], {}
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Store)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.store = f"http://127.0.0.1:{self.server.server_port}", {"apikey": "k"}
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = pathlib.Path(self.tmp.name)
        self.listed = [(A, 10, "image/jpeg"), (B, 4, "image/png")]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def save(self, listed=None, store=0):
        held, wrong = backup.save_pictures(self.folder, self.listed if listed is None else listed, self.store if store == 0 else store)
        (self.folder / "contents.json").write_text(json.dumps({"pictures": held}))
        return held, wrong

    def test_there_and_back(self):
        before = dict(Store.files)
        held, wrong = self.save()
        self.assertEqual((set(held), wrong), ({A, B}, []))
        Store.files.clear()
        self.assertEqual(backup.pictures(self.folder, self.store), 0)
        self.assertEqual(Store.files, before)
        self.assertEqual(Store.kinds, {A: "image/jpeg", B: "image/png"})
        self.assertEqual(backup.pictures(self.folder, self.store), 0, "running it twice does no harm")

    def test_copies_each_picture_once(self):
        self.save()
        self.save()
        self.assertEqual(sorted(Store.asked), [A, B])

    def test_deleted_in_chat(self):
        self.save()
        held, wrong = self.save(self.listed[:1])
        self.assertEqual((set(held), wrong, (self.folder / "pictures" / B).exists()), ({A}, [], False))

    def test_one_failure_keeps_the_rest_and_is_reported(self):
        del Store.files[A]
        held, wrong = self.save()
        self.assertEqual(set(held), {B})
        self.assertIn("1 chat pictures", wrong[0])
        Store.files[A] = b"short"  # cut off on the way
        self.assertEqual(set(self.save()[0]), {B})
        Store.files[A] = b"jpeg bytes"  # the next week makes it good
        self.assertEqual(self.save()[1], [])

    def test_without_a_key(self):
        self.assertEqual(self.save([], None), ({}, []))
        self.assertIn("SUPABASE_SECRET_KEY", self.save(store=None)[1][0])
        self.save()
        self.assertEqual(self.save(store=None)[1], [], "pictures already copied are still there")

    def test_odd_names_never_leave_the_folder(self):
        for name in (f"{WHO}/../../../evil", "../evil", "/tmp/evil", f"{WHO}/.gitattributes", f"{WHO}/a/b"):
            held, wrong = self.save([(name, 1, "")])
            self.assertEqual((held, len(wrong)), ({}, 1), name)
        self.assertEqual(Store.asked, [])

    def test_damaged_copy_is_refused(self):
        self.save()
        (self.folder / "pictures" / A).write_bytes(b"jpeg bytez")
        Store.files.clear()
        with self.assertRaises(SystemExit):
            backup.pictures(self.folder, self.store)
        self.assertEqual(Store.files, {})

    def test_finds_the_project_from_the_database_address(self):
        ref = "abcdefghijklmnopqrst"
        for db in (f"postgresql://postgres.{ref}:pw@pooler.example.com:5432/postgres", f"postgresql://postgres:pw@db.{ref}.supabase.co:5432/postgres"):
            with mock.patch.dict(os.environ, {"SUPABASE_DB_URL": db, "SUPABASE_SECRET_KEY": "k", "NEXT_PUBLIC_SUPABASE_URL": ""}):
                self.assertEqual(backup.storage()[0], f"https://{ref}.supabase.co")


if __name__ == "__main__":
    unittest.main()
