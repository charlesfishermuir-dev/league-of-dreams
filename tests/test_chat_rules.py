"""Who can read, post and change what in the league chat, tried against the real database.

  CHAT_TEST=1 .venv/bin/python -m unittest tests.test_chat_rules

Each test happens inside a transaction that is undone, so nothing is ever saved or sent. Before the chat's migration
has been applied, the test applies it inside the same transaction. Skipped unless CHAT_TEST is set.
"""
import json
import os
import sys
import unittest
import uuid
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
A, B, OUT, BOSS = (str(uuid.UUID(int=n)) for n in (1, 2, 3, 4))
MAIL = {A: "a@chat.test", B: "b@chat.test", OUT: "out@chat.test", BOSS: "boss@chat.test"}


@unittest.skipUnless(os.environ.get("CHAT_TEST"), "set CHAT_TEST=1 to run against the database")
class ChatRules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from common import db_url
        cls.c = psycopg.connect(db_url())
        cls.c.execute("set local lock_timeout = '5s'")
        if not cls.c.execute("select to_regclass('public.chat_messages')").fetchone()[0]:
            cls.c.execute((ROOT / "supabase/migrations/0014_chat.sql").read_text())
        for i, m in MAIL.items():
            cls.c.execute("insert into auth.users (id, email, aud, role) values (%s, %s, 'authenticated', 'authenticated')", (i, m))
        cls.c.execute("insert into team_managers values ('a@chat.test', 2), ('b@chat.test', 5), ('boss@chat.test', 7)")
        cls.c.execute("insert into admins (email) values ('boss@chat.test')")
        cls.ch = cls.c.execute("select id from chat_channels where slug = 'general'").fetchone()[0]

    @classmethod
    def tearDownClass(cls):
        cls.c.rollback()
        cls.c.close()

    def setUp(self):
        self.c.execute("savepoint one")

    def tearDown(self):
        self.c.execute("rollback to savepoint one")
        self.c.execute("reset role")

    def be(self, who):
        self.c.execute("reset role")
        claims = {"sub": who, "email": MAIL[who], "role": "authenticated"} if who else {"role": "anon"}
        self.c.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
        self.c.execute(f"set local role {'authenticated' if who else 'anon'}")

    def q(self, sql, *args):
        return self.c.execute(sql, args).fetchall()

    def no(self, sql, *args, says=""):
        self.c.execute("savepoint two")
        with self.assertRaises(psycopg.Error) as e:
            self.c.execute(sql, args)
        self.c.execute("rollback to savepoint two")
        self.assertIn(says, str(e.exception))

    def post(self, body="hello", client=None, **more):
        names = {"p_reply": None, "p_image": None, "p_w": None, "p_h": None} | more
        return self.q("select chat_post(%s, %s, %s, %s, %s, %s, %s)", client or str(uuid.uuid4()), self.ch, body, *names.values())[0][0]

    def msg(self, i):
        return self.q("select body, image_path, edited_at, deleted_at, pinned_at, author, franchise_id, rev from chat_messages where id = %s", i)[0]

    TABLES = ("chat_channels", "chat_messages", "chat_reactions", "chat_mentions", "chat_reads")

    def test_signed_out_gets_nothing(self):
        self.be(A)
        self.post()
        self.be(None)
        for t in self.TABLES:
            self.no(f"select * from {t}", says="permission denied")
        for call in ("chat_unread()", "chat_member()", f"chat_post(gen_random_uuid(), {self.ch}, 'x')", "chat_delete(1)", "chat_may_see('x')"):
            self.no(f"select {call}", says="permission denied")
        self.assertEqual(self.q("select count(*) from storage.objects where bucket_id = 'chat'")[0][0], 0)

    def test_signed_in_but_not_a_manager_gets_nothing(self):
        self.be(A)
        self.post()
        self.be(OUT)
        for t in self.TABLES:
            self.assertEqual(self.q(f"select count(*) from {t}")[0][0], 0, t)
        self.assertEqual(self.q("select * from chat_unread()"), [])
        self.no("select chat_post(gen_random_uuid(), %s, 'x')", self.ch, says="Only league managers")
        self.no("select chat_mark_read(%s, 1)", self.ch, says="Only league managers")

    def test_removed_manager_loses_access_at_once(self):
        self.be(A)
        self.post()
        self.c.execute("reset role")
        self.c.execute("delete from team_managers where email = 'a@chat.test'")
        self.be(A)
        self.assertEqual(self.q("select count(*) from chat_messages")[0][0], 0)

    def test_tables_cannot_be_changed_directly(self):
        self.be(BOSS)
        self.no("insert into chat_messages (channel_id, client_id, franchise_id, author, body) values (%s, gen_random_uuid(), 5, 'Someone Else', 'x')", self.ch, says="permission denied")
        self.no("update chat_messages set body = 'x'", says="permission denied")
        self.no("delete from chat_messages", says="permission denied")
        self.no("insert into chat_channels (slug) values ('x')", says="permission denied")

    def test_posts_as_the_managers_name_without_an_email(self):
        self.be(A)
        m = self.msg(self.post("  hi there \n"))
        self.assertEqual((m[0], m[6]), ("hi there", 2))
        self.assertTrue(m[5])
        self.c.execute("reset role")
        cols = [r[0] for r in self.q("select column_name from information_schema.columns where table_schema = 'public' and table_name like 'chat%%'")]
        self.assertFalse([x for x in cols if "mail" in x])

    def test_a_retry_never_posts_twice(self):
        self.be(A)
        same = str(uuid.uuid4())
        first = self.post("once", same)
        self.assertEqual(self.post("once", same), first)
        self.assertEqual(self.q("select count(*) from chat_messages where client_id = %s", same)[0][0], 1)

    def test_ten_a_minute(self):
        self.be(A)
        same = str(uuid.uuid4())
        self.post("0", same)
        for n in range(9):
            self.post(str(n))
        self.no("select chat_post(gen_random_uuid(), %s, 'x')", self.ch, says="too fast")
        self.post("0", same)  # a retry isn't a new message
        self.be(B)
        self.post("someone else still can")

    def test_empty_long_and_disguised_text(self):
        self.be(A)
        self.no("select chat_post(gen_random_uuid(), %s, '  ')", self.ch, says="Write something")
        self.no("select chat_post(gen_random_uuid(), %s, repeat('x', 2001))", self.ch, says="too long")
        self.assertEqual(self.msg(self.post("a\u202eb\u2066c\nd"))[0], "abc\nd")

    def test_only_the_author_edits(self):
        self.be(A)
        i = self.post("one")
        self.be(BOSS)
        self.no("select chat_edit(%s, 'changed')", i, says="your own")
        self.be(A)
        rev = self.msg(i)[7]
        self.q("select chat_edit(%s, 'two')", i)
        m = self.msg(i)
        self.assertEqual(m[0], "two")
        self.assertTrue(m[2])
        self.assertGreater(m[7], rev)

    def test_delete_own_or_as_commissioner(self):
        self.be(A)
        i, j = self.post("mine"), self.post("bad")
        self.be(B)
        self.no("select chat_delete(%s)", i, says="your own")
        self.be(A)
        self.q("select chat_react(%s, '🔥', true)", i)
        self.q("select chat_delete(%s)", i)
        self.assertEqual(self.msg(i)[0], "")
        self.assertTrue(self.msg(i)[3])
        self.assertEqual(self.q("select count(*) from chat_reactions where message_id = %s", i)[0][0], 0)
        self.no("select chat_edit(%s, 'back')", i, says="deleted")
        self.be(BOSS)
        self.q("select chat_delete(%s)", j)
        self.assertTrue(self.msg(j)[3])

    def test_only_the_commissioner_pins_and_runs_channels(self):
        self.be(A)
        i = self.post()
        self.no("select chat_pin(%s, true)", i, says="commissioner")
        self.no("select chat_save_channel(null, 'mine', '', false)", says="commissioner")
        self.be(BOSS)
        self.q("select chat_pin(%s, true)", i)
        self.assertTrue(self.msg(i)[4])
        n = self.q("select chat_save_channel(null, '#Hot Takes!', 'Go', false)")[0][0]
        self.assertEqual(self.q("select slug from chat_channels where id = %s", n)[0][0], "hot-takes")
        self.no("select chat_save_channel(null, 'hot takes', '', false)", says="already")
        self.q("select chat_save_channel(%s, 'hot-takes', '', true)", n)
        self.no("select chat_post(gen_random_uuid(), %s, 'x')", n, says="closed")

    def test_reactions(self):
        self.be(A)
        i = self.post()
        self.be(B)
        for _ in range(2):
            self.q("select chat_react(%s, '⚾️', true)", i)
        self.assertEqual(self.q("select franchise_id, emoji from chat_reactions where message_id = %s", i), [(5, "⚾️")])
        for bad in ("lol", "<b>", "", "🔥x"):
            self.no("select chat_react(%s, %s, true)", i, bad, says="emoji")
        self.q("select chat_react(%s, '⚾️', false)", i)
        self.assertEqual(self.q("select count(*) from chat_reactions where message_id = %s", i)[0][0], 0)

    def test_unread_and_mentions(self):
        self.be(B)
        count = lambda: next(r for r in self.q("select * from chat_unread()") if r[0] == self.ch)
        before = count()[1]
        self.c.execute("reset role")
        name = self.q("select _chat_person(5)")[0][0]
        self.be(A)
        self.post("no name")
        i = self.post(f"nice trade @{name.upper()}!")
        self.be(B)
        self.assertEqual(count()[1:3], (before + 2, 1))
        self.q("select chat_mark_read(%s, 999999999)", self.ch)
        self.assertEqual(count()[1:3], (0, 0))
        self.assertEqual(count()[3], i)
        self.be(A)
        self.assertEqual([r for r in self.q("select * from chat_unread()") if r[0] == self.ch][0][1], 0)  # my own aren't unread

    def test_reads_are_private(self):
        self.be(A)
        self.post()
        self.be(B)
        self.assertEqual(self.q("select count(*) from chat_reads where user_id <> %s", B)[0][0], 0)

    def test_replies_stay_in_their_channel(self):
        self.be(A)
        i = self.post()
        self.post("yes", p_reply=i)
        other = self.q("select id from chat_channels where slug = 'draft'")[0][0]
        self.no("select chat_post(gen_random_uuid(), %s, 'x', %s)", other, i, says="this channel")

    def test_pictures(self):
        put = "insert into storage.objects (bucket_id, name, owner_id) values ('chat', %s, %s)"
        name = f"{A}/one.webp"
        self.be(B)
        self.no(put, name, B, says="row-level security")
        self.be(OUT)
        self.no(put, f"{OUT}/x.webp", OUT, says="row-level security")
        self.be(None)
        self.no(put, "x.webp", None, says="row-level security")
        self.be(A)
        self.c.execute(put, (name, A))
        self.no("select chat_post(gen_random_uuid(), %s, '', null, %s, 10, 10)", self.ch, f"{A}/missing.webp", says="didn't upload")
        see = lambda: self.q("select count(*) from storage.objects where name = %s", name)[0][0]
        self.be(B)
        self.assertEqual(see(), 0)  # not posted yet
        self.no("select chat_post(gen_random_uuid(), %s, '', null, %s, 10, 10)", self.ch, name, says="didn't upload")
        self.be(A)
        i = self.post("", p_image=name, p_w=10, p_h=10)
        self.be(B)
        self.assertEqual(see(), 1)
        for who in (OUT, None):
            self.be(who)
            self.assertEqual(see(), 0)
        self.be(A)
        self.assertEqual(self.q("select chat_delete(%s)", i)[0][0], name)
        self.be(B)
        self.assertEqual(see(), 0)

    def test_live_updates_are_for_managers_only(self):
        self.be(A)
        self.post("secret words")
        self.c.execute("reset role")
        sent = self.q("select payload::text, private from realtime.messages where topic = 'chat' and inserted_at >= now()")
        self.assertTrue(sent)
        self.assertTrue(all(private and "secret" not in p for p, private in sent))
        for who, topic, n in ((A, "chat", True), (A, "other", False), (OUT, "chat", False), (None, "chat", False)):
            self.be(who)
            self.c.execute("select set_config('realtime.topic', %s, true)", (topic,))
            self.assertEqual(self.q("select count(*) > 0 from realtime.messages")[0][0], n, (who, topic))


if __name__ == "__main__":
    unittest.main()
