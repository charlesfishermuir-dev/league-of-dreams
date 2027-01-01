"""Every league rule, tried against a real (throwaway) database.

  TEST_TEMPLATE_URL=postgresql://postgres@127.0.0.1:PORT/dbname .venv/bin/python -m unittest tests.test_league_rules

The named database must hold the migrations, players and imported rosters (scripts/live.py, scripts/import_rosters.py).
Each test runs in a transaction that is rolled back. Skipped when TEST_TEMPLATE_URL isn't set.
"""
import json
import os
import re
import unittest
from datetime import date, timedelta

import psycopg

URL = os.environ.get("TEST_TEMPLATE_URL", "")


@unittest.skipUnless("127.0.0.1" in URL or "localhost" in URL, "needs a local TEST_TEMPLATE_URL")
class Rules(unittest.TestCase):
    def setUp(self):
        self.c = psycopg.connect(URL)
        self.q("insert into team_managers values ('a@x.co', 2), ('b@x.co', 5), ('z@x.co', 1)")
        self.q("create table test_clock (at timestamptz)")
        self.q("insert into test_clock values (now())")
        self.q("create or replace function _now() returns timestamptz language sql stable security definer as $$ select at from public.test_clock $$")
        self.clock("2027-04-13 09:00")  # a Tuesday morning, Central
        self.q("update league_config set lineups_open = true, claims_open = true, trades_open = true")
        # Start before anyone has made a schedule or picked keepers, whatever the real league has done by now.
        for table in ("own_periods", "keepers", "keeper_lists"):
            self.q(f"delete from {table} where year = 2027")
        # A tidy team for each manager: known hitters and pitchers, all healthy.
        self.q("delete from roster_spots where franchise_id in (1, 2, 5)")
        self.q("delete from lineup_days where franchise_id in (1, 2, 5)")
        self.q("insert into lineup_days values (1, '2027-04-01'), (2, '2027-04-01'), (5, '2027-04-01')")
        self.q("update players set on_il = false")
        free = "select id from players p where level = 1 and team_id is not null and not exists (select 1 from roster_spots r where r.player_id = p.id)"
        pool = lambda extra, n: [r[0] for r in self.q(f"{free} and {extra} order by id limit {n}")]
        self.c1b = pool("positions = '{1B}'", 6)
        self.of = pool("positions = '{OF}'", 14)
        self.sp = pool("positions = '{SP}'", 12)
        self.rp = pool("positions = '{RP}'", 12)
        self.a = self.c1b[:2] + self.of[:5] + self.sp[:3] + self.rp[:2]
        self.b = self.c1b[2:4] + self.of[5:9] + self.sp[3:6] + self.rp[2:5]
        self.free = [self.c1b[4], self.c1b[5], *self.of[9:14], *self.sp[6:], *self.rp[5:]]
        for team, ps in ((2, self.a), (5, self.b)):
            for p in ps:
                self.q("insert into roster_spots (player_id, franchise_id, how) values (%s, %s, 'test')", p, team)
                self.q("insert into lineup_spots values (%s, '2027-04-01', %s, 'BN')", team, p)
        self.q("delete from mlb_games where day between '2027-04-12' and '2027-04-20'")

    def tearDown(self):
        self.c.rollback()
        self.c.close()

    # ---------- tools ----------
    def q(self, sql, *args):
        cur = self.c.execute(sql, args)
        return cur.fetchall() if cur.description else None

    def one(self, sql, *args):
        r = self.q(sql, *args)
        return r[0][0] if r else None

    def clock(self, central):
        self.q("update test_clock set at = %s::timestamp at time zone 'America/Chicago'", central)

    def as_(self, email, sql, *args):
        """Run as a signed-in person, with only the rights the website has. Returns the first value."""
        self.q("savepoint s")
        try:
            self.q("select set_config('request.jwt.claims', %s, true)", json.dumps({"email": email, "role": "authenticated"} if email else {"role": "anon"}))
            self.q("set local role " + ("authenticated" if email else "anon"))
            return self.one(sql, *args)
        except psycopg.Error:
            self.q("rollback to s")
            raise
        finally:
            self.q("reset role")
            self.q("select set_config('request.jwt.claims', '', true)")

    def refuse(self, words, *call):
        with self.assertRaises(psycopg.Error) as e:
            self.as_(*call)
        self.assertRegex(str(e.exception), words)

    def lineup(self, who, team, day, slots):
        return self.as_(who, "select set_lineup(%s, %s, %s)", team, day, json.dumps({str(k): v for k, v in slots.items()}))

    def slot(self, team, day, player):
        return self.one("select slot from lineup_spots where franchise_id = %s and player_id = %s and day = _lineup_day(%s, %s)", team, player, team, day)

    def game(self, player, start, state="Preview", detail="Scheduled"):
        self.q("""insert into mlb_games (pk, day, start_at, state, detail, home_team, away_team)
                  select %s, left(%s, 10)::date, %s::timestamp at time zone 'America/Chicago', %s, %s, team_id, 0 from players where id = %s""",
               900000 + self.one("select count(*)::int from mlb_games where pk >= 900000"), start, start, state, detail, player)

    # ---------- who can do what ----------
    def test_a_player_traded_by_mlb_after_he_played_stays_locked(self):
        p, old, new = self.of[0], 901, 902
        self.q("insert into mlb_games (pk, day, start_at, state, detail, home_team, away_team) values (99000001, '2027-04-13', '2027-04-13 08:00-05', 'Final', 'Final', 901, 903), (99000002, '2027-04-13', '2027-04-13 19:00-05', 'Preview', 'Scheduled', 902, 904)")
        locked = lambda day: self.q("select _locked(%s, %s)", p, day)[0][0]
        self.q("update players set team_id = %s where id = %s", old, p)
        self.assertTrue(locked("2027-04-13"))
        self.q("insert into player_lines (game_pk, player_id, day, bat) values (99000001, %s, '2027-04-13', '{\"HR\": 1}')", p)
        self.q("update players set team_id = %s where id = %s", new, p)
        self.assertTrue(locked("2027-04-13"))
        self.assertFalse(locked("2027-04-14"))

    def test_only_your_own_team(self):
        self.refuse("your own team", "b@x.co", "select drop_player(2, %s)", self.a[0])
        self.refuse("your own team", "stranger@x.co", "select drop_player(2, %s)", self.a[0])
        self.refuse("your own team", "boss@test.local", "select drop_player(2, %s)", self.a[0])
        self.refuse("permission denied", None, "select drop_player(2, %s)", self.a[0])

    def test_no_back_doors(self):
        for fn in ("_leave_team(%s, 2, '2027-04-13')", "_join_team(%s, 5, '2027-04-13', 'x')", "_make_pick(1, %s, null)", "_publish()", "draft_tick()"):
            self.refuse("permission denied", "a@x.co", f"select {fn}", *([self.a[0]] if "%s" in fn else []))
        for table in ("league_config", "roster_spots", "lineup_spots", "players", "own_matchups", "pick_assets"):
            self.as_("a@x.co", f"delete from {table}")
            self.assertGreater(self.one(f"select count(*) from {table}") if table != "own_matchups" else 1, 0)
            self.refuse("row-level security", "a@x.co", f"insert into {table} select * from {table} limit 1") if table not in ("own_matchups",) else None
        for call in ("go_live(true)", "start_new_season(2028)", "finalize_keepers()", "run_draft('start')", "decide_trade(1, true)", "set_manager('a@x.co', 5)",
                     "save_league_config('{}')", "force_move(1, 2, 'x')", "create_season('2027-03-24', '2027-07-12')"):
            self.refuse("Only the commissioner", "a@x.co", f"select {call}")

    def test_every_change_says_which_rows(self):
        """Supabase blocks website updates and deletes without a WHERE. This database doesn't, so read the code instead."""
        for name, src in self.q("select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'"):
            for part in re.sub(r"--[^\n]*", "", src).split(";"):
                # Leave out anything in brackets, so a WHERE inside a subquery doesn't count.
                flat = part
                while (less := re.sub(r"\([^()]*\)", " ", flat)) != flat:
                    flat = less
                for change in re.findall(r"(?is)(?<!do )(?<!for )\b(?:update\s+(?!set\b)\w+|delete\s+from\s+\w+)\b.*", flat):
                    self.assertRegex(change, r"(?i)\bwhere\b", f"{name}: {' '.join(change.split())[:120]}")

    def test_private_things_stay_private(self):
        self.assertEqual(self.as_("a@x.co", "select count(*) from team_managers"), 0)
        self.as_("a@x.co", "select save_queue(2, %s)", self.free[:3])
        self.as_("a@x.co", "select save_keepers(2, %s)", self.a[:3])
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[0]], [self.b[0]])
        for who, seen in (("a@x.co", (3, 3, 1)), ("b@x.co", (0, 0, 1)), ("z@x.co", (0, 0, 0)), (None, (0, 0, 0))):
            got = tuple(self.as_(who, s, *a) for s, a in (("select count(*) from draft_queue", ()), ("select count(*) from keepers", ()),
                                                         ("select count(*) from trades where id = %s", (t,))))
            self.assertEqual(got, seen, who)

    def test_plans_stay_private(self):
        """Lineups for days ahead, offers, keepers and trade messages: only the teams they belong to, not even the commissioner."""
        boss, sees = "boss@test.local", lambda who, sql, *a: self.as_(who, f"select count(*) from {sql}", *a)
        self.lineup("a@x.co", 2, "2027-04-13", {self.of[0]: "OF"})
        self.lineup("a@x.co", 2, "2027-04-20", {self.of[0]: "OF"})
        for who, ahead in (("a@x.co", len(self.a)), ("b@x.co", 0), (boss, 0), (None, 0)):
            self.assertEqual(sees(who, "lineup_spots where franchise_id = 2 and day = '2027-04-20'"), ahead, who)
            self.assertEqual(sees(who, "lineup_days where franchise_id = 2 and day = '2027-04-20'"), int(ahead > 0), who)
            self.assertEqual(sees(who, "lineup_spots where franchise_id = 2 and day = '2027-04-13' and slot = 'OF'"), 1, who)
        self.clock("2027-04-20 00:01")  # the day comes, and everyone sees it
        self.assertEqual(sees(None, "lineup_spots where franchise_id = 2 and day = '2027-04-20'"), len(self.a))
        self.as_("a@x.co", "select save_keepers(2, %s)", self.a[:3])
        self.assertEqual((sees("a@x.co", "keepers"), sees(boss, "keepers"), sees(boss, "keeper_lists")), (3, 0, 1))
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}', '{}', 'just us')", [self.a[0]], [self.b[0]])
        see = lambda who: (sees(who, "trades where id = %s", t), sees(who, "trade_items where trade_id = %s", t))
        self.assertEqual((see("b@x.co"), see(boss), see("z@x.co"), see(None)), ((1, 2), (0, 0), (0, 0), (0, 0)))
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.assertEqual((see(boss), see("z@x.co"), see(None)), ((1, 2), (0, 0), (0, 0)))  # the commissioner has to approve it
        self.as_(boss, "select decide_trade(%s, true)", t)
        self.assertEqual((see("z@x.co"), see(None)), ((1, 2), (1, 2)))
        self.assertIsNone(self.as_(None, "select note from trades where id = %s", t))
        other = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[1]], [self.b[1]])
        self.as_("b@x.co", "select answer_trade(%s, 'reject')", other)
        self.assertEqual((sees(boss, "trades where id = %s", other), sees("b@x.co", "trades where id = %s", other)), (0, 1))

    # ---------- loopholes ----------
    def fill(self, team, n):
        for (p,) in self.q("select id from players p where level = 1 and team_id is not null and not exists (select 1 from roster_spots r where r.player_id = p.id) order by id desc limit %s",
                           n - self.one("select count(*)::int from roster_spots where franchise_id = %s", team)):
            self.q("insert into roster_spots (player_id, franchise_id, how) values (%s, %s, 'test')", p, team)
            self.q("insert into lineup_spots select %s, day, %s, 'BN' from lineup_days where franchise_id = %s", team, p, team)

    def test_roster_limit_counts_today(self):
        """Saving tomorrow's lineup first used to let a 27th healthy player in today."""
        p, q = self.of[0], self.of[1]
        self.season()
        self.q("update players set on_il = true where id = %s", p)
        self.lineup("a@x.co", 2, "2027-04-13", {p: "IL"})
        self.fill(2, 27)
        self.lineup("a@x.co", 2, "2027-04-14", {q: "OF"})
        self.q("update players set on_il = false, il_ended_on = '2027-04-13' where id = %s", p)
        self.refuse("27 players today", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(p): "OF"}))
        self.lineup("a@x.co", 2, "2027-04-13", {q: "OF"})  # other changes still go through
        # Swapping someone who has already played for someone who hasn't is fine: both count today, one leaves tomorrow.
        self.game(q, "2027-04-13 08:00", "Live", "In Progress")
        self.as_("a@x.co", "select claim_player(2, %s, %s)", self.free[0], q)
        self.lineup("a@x.co", 2, "2027-04-13", {self.of[2]: "OF"})

    def test_released_players_go_through_the_draft(self):
        self.ready_to_draft_without_starting()
        self.refuse("until the draft is over", "a@x.co", "select claim_player(2, %s)", self.free[0])
        self.q("insert into draft_room (year, status) values (2027, 'done') on conflict (year) do update set status = 'done'")
        self.as_("a@x.co", "select claim_player(2, %s)", self.free[0])

    def test_no_healthy_players_in_il_slots_at_the_draft(self):
        hurt, well = self.a[0], self.a[1]
        self.q("update lineup_spots set slot = 'IL' where franchise_id = 2 and player_id in (%s, %s)", hurt, well)
        self.q("update players set on_il = true where id = %s", hurt)
        self.ready_to_draft_without_starting()
        self.assertEqual((self.slot(2, "2027-04-13", hurt), self.slot(2, "2027-04-13", well)), ("IL", "BN"))

    def ready_to_draft_without_starting(self):
        self.q("insert into keeper_lists select 2027, id from franchises where active and id <> 2")
        self.as_("a@x.co", "select save_keepers(2, %s)", self.a[:4])
        self.as_("boss@test.local", "select finalize_keepers()")

    def test_team_names_have_no_hidden_letters(self):
        theirs = self.one("select name from franchises where id = 5")
        self.refuse("already has that name", "a@x.co", "select rename_team(2, %s)", theirs + "\u200b")
        self.refuse("1 to 40", "a@x.co", "select rename_team(2, %s)", "\u200b\u3164")
        self.as_("a@x.co", "select rename_team(2, %s)", "カメ é 🐢")
        self.assertEqual(self.one("select name from franchises where id = 2"), "カメ é 🐢")

    # ---------- lineups ----------
    def test_positions_and_slot_limits(self):
        first, second = self.a[:2]
        self.lineup("a@x.co", 2, "2027-04-13", {first: "1B", second: "INF", self.a[2]: "OF", self.a[3]: "UT", self.a[7]: "SP", self.a[8]: "P", self.a[10]: "RP"})
        for player, slot in ((first, "OF"), (first, "2B"), (first, "SP"), (self.a[7], "UT"), (self.a[7], "RP"), (self.a[10], "SP"), (first, "XX")):
            self.refuse("can't play", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(player): slot}))
        self.refuse("Too many players at 1B", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(second): "1B"}))
        self.refuse("isn't on your team", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(self.b[0]): "1B"}))

    def test_lineup_carries_forward_and_past_is_closed(self):
        p = self.a[0]
        self.lineup("a@x.co", 2, "2027-04-15", {p: "UT"})
        self.lineup("a@x.co", 2, "2027-04-13", {p: "1B"})
        self.assertEqual([self.slot(2, d, p) for d in ("2027-04-12", "2027-04-13", "2027-04-14", "2027-04-15", "2027-05-01")], ["BN", "1B", "1B", "UT", "UT"])
        self.refuse("day is over", "a@x.co", "select set_lineup(2, '2027-04-12', %s)", json.dumps({str(p): "1B"}))

    def test_locks_one_minute_before_the_game(self):
        p, other = self.a[0], self.a[2]
        self.game(p, "2027-04-13 13:10")
        self.clock("2027-04-13 13:08:59")
        self.lineup("a@x.co", 2, "2027-04-13", {p: "1B"})
        self.clock("2027-04-13 13:09:00")
        self.refuse("locked", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(p): "BN"}))
        self.lineup("a@x.co", 2, "2027-04-13", {p: "1B", other: "OF"})  # unchanged locked player is fine
        self.lineup("a@x.co", 2, "2027-04-14", {p: "BN"})               # tomorrow is still open

    def test_postponed_and_undecided_games_dont_lock(self):
        p = self.a[0]
        self.game(p, "2027-04-13 08:00", "Final", "Postponed")
        self.q("insert into mlb_games (pk, day, start_at, state, home_team, away_team) select 800001, '2027-04-13', null, 'Preview', team_id, 0 from players where id = %s", p)
        self.lineup("a@x.co", 2, "2027-04-13", {p: "1B"})
        self.q("update mlb_games set state = 'Live' where pk = 800001")
        self.refuse("locked", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(p): "BN"}))

    def test_injured_slot_needs_the_injured_list(self):
        p = self.a[0]
        self.refuse("injured list", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(p): "IL"}))
        self.q("update players set on_il = true where id = %s", p)
        self.lineup("a@x.co", 2, "2027-04-13", {p: "IL"})
        # Healthy again today: one day of grace, then pickups stop until he's moved.
        self.season()
        self.q("update players set on_il = false, il_ended_on = '2027-04-13' where id = %s", p)
        self.as_("a@x.co", "select claim_player(2, %s)", self.free[0])
        self.clock("2027-04-14 09:00")
        self.refuse("must leave the IL", "a@x.co", "select claim_player(2, %s)", self.free[1])
        self.lineup("a@x.co", 2, "2027-04-14", {p: "BN"})
        self.as_("a@x.co", "select claim_player(2, %s)", self.free[1])

    # ---------- pickups ----------
    def season(self):
        self.as_("boss@test.local", "select create_season('2027-03-24', '2027-07-12')")

    def test_claim_and_drop(self):
        add, drop = self.free[0], self.a[0]
        self.assertEqual(self.as_("a@x.co", "select claim_player(2, %s, %s)", add, drop), date(2027, 4, 13))
        self.assertEqual((self.slot(2, "2027-04-13", add), self.slot(2, "2027-04-13", drop), self.slot(2, "2027-04-12", drop)), ("BN", None, "BN"))
        self.refuse("already on a team", "b@x.co", "select claim_player(5, %s)", add)
        self.as_("b@x.co", "select claim_player(5, %s)", drop)  # no waivers: free straight away
        kinds = self.q("select type from transactions where fantrax_set_id like 'site:%%' and franchise_id = 2 order by type")
        self.assertEqual([k[0] for k in kinds], ["claim", "drop"])

    def test_moves_after_first_pitch_count_tomorrow(self):
        add, drop = self.free[0], self.a[0]
        self.lineup("a@x.co", 2, "2027-04-13", {drop: "1B"})
        self.game(add, "2027-04-13 08:00", "Live")
        self.game(drop, "2027-04-13 08:00", "Live")
        self.assertEqual(self.as_("a@x.co", "select claim_player(2, %s, %s)", add, drop), date(2027, 4, 14))
        self.assertEqual([self.slot(2, d, p) for d in ("2027-04-13", "2027-04-14") for p in (drop, add)], ["1B", None, None, "BN"])

    def test_seven_pickups_a_week_reset_sunday_night(self):
        for p in self.free[:7]:
            self.as_("a@x.co", "select claim_player(2, %s)", p)
        self.refuse("all 7 pickups", "a@x.co", "select claim_player(2, %s)", self.free[7])
        self.clock("2027-04-18 22:59")
        self.refuse("all 7 pickups", "a@x.co", "select claim_player(2, %s)", self.free[7])
        self.clock("2027-04-18 23:01")
        self.as_("a@x.co", "select claim_player(2, %s)", self.free[7])

    def test_roster_limit(self):
        self.q("update league_config set max_roster = %s", len(self.a))
        self.refuse("the limit is", "a@x.co", "select claim_player(2, %s)", self.free[0])
        self.as_("a@x.co", "select claim_player(2, %s, %s)", self.free[0], self.a[0])
        # An IL slot makes room, and that room is needed back when he returns.
        self.q("update players set on_il = true where id = %s", self.a[1])
        self.lineup("a@x.co", 2, "2027-04-13", {self.a[1]: "IL"})
        self.as_("a@x.co", "select claim_player(2, %s)", self.free[1])
        self.refuse("the limit is", "a@x.co", "select set_lineup(2, '2027-04-13', %s)", json.dumps({str(self.a[1]): "BN"}))

    def test_closed_means_closed(self):
        self.q("update league_config set lineups_open = false, claims_open = false, trades_open = false")
        self.refuse("closed", "a@x.co", "select claim_player(2, %s)", self.free[0])
        self.refuse("closed", "a@x.co", "select drop_player(2, %s)", self.a[0])
        self.refuse("aren't open", "a@x.co", "select set_lineup(2, '2027-04-13', '{}')")
        self.refuse("closed", "a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[0]], [self.b[0]])

    # ---------- trades ----------
    def pick(self, owner, year=2028, rnd=1):
        return self.one("select id from pick_assets where owner_id = %s and year = %s order by round = %s desc, id limit 1", owner, year, rnd)

    def test_trade_from_offer_to_approval(self):
        give, get, gp, tp = self.a[0], self.b[0], self.pick(2), self.pick(5, 2027)
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, %s, %s)", [give], [get], [gp], [tp])
        self.refuse("isn't your trade", "z@x.co", "select answer_trade(%s, 'accept')", t)
        self.refuse("can't be changed", "a@x.co", "select answer_trade(%s, 'accept')", t)
        self.refuse("isn't waiting", "boss@test.local", "select decide_trade(%s, true)", t)
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.assertEqual(self.one("select franchise_id from roster_spots where player_id = %s", give), 2)  # nothing moves before approval
        self.as_("boss@test.local", "select decide_trade(%s, true)", t)
        self.assertEqual([self.one("select franchise_id from roster_spots where player_id = %s", p) for p in (give, get)], [5, 2])
        self.assertEqual([self.one("select owner_id from pick_assets where id = %s", p) for p in (gp, tp)], [5, 2])
        self.assertEqual(self.one("""select d.franchise_id from draft_picks d join pick_assets a on a.year = d.year and a.round = d.round
                                     and a.origin_id = d.origin_franchise_id where a.id = %s""", tp), 2)
        self.assertEqual(self.one("select count(*) from transactions where type = 'trade' and fantrax_set_id like 'site:%%'"), 4)

    # ---------- moves post themselves in the chat ----------
    def posts(self):
        """What the chat got, once everything so far counts as saved."""
        self.q("set constraints all immediate")
        self.q("set constraints all deferred")
        return self.q("select author, body, move from chat_messages where move is not null order by id")

    def name(self, player):
        return self.one("select name from players where id = %s", player)

    def test_finished_trade_is_one_post(self):
        self.q("update league_config set live = true")
        give, get, pick = self.a[0], self.b[0], self.pick(2)
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, %s, '{}')", [give], [get], [pick])
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.assertEqual(self.posts(), [])  # an offer, even an accepted one, is nobody else's business yet
        self.as_("boss@test.local", "select decide_trade(%s, true)", t)
        [(author, body, move)] = self.posts()
        self.assertEqual((author, move["type"], len(move["teams"])), ("Trade", "trade", 2))
        got = {t["id"]: [p["name"] for p in t["in"]] for t in move["teams"]}
        self.assertEqual(got[2], [self.name(get)])
        self.assertEqual(got[5][0], self.name(give))
        self.assertIn("Round", got[5][1])
        for who in (give, get):
            self.assertIn(self.name(who), body)
        self.assertEqual(len(self.posts()), 1)
        self.assertNotIn("dropped", body)

    def test_refused_trades_never_post(self):
        self.q("update league_config set live = true")
        offer = ("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[0]], [self.b[0]])
        t = self.as_(*offer)
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.as_("boss@test.local", "select decide_trade(%s, false)", t)
        t = self.as_(*offer)
        self.as_("b@x.co", "select answer_trade(%s, 'reject')", t)
        self.assertEqual(self.posts(), [])

    def test_pickup_and_drop_posts(self):
        self.q("update league_config set live = true")
        self.as_("a@x.co", "select claim_player(2, %s, %s)", self.free[0], self.a[0])
        self.as_("a@x.co", "select drop_player(2, %s)", self.a[1])
        self.refuse("already on a team", "a@x.co", "select claim_player(2, %s)", self.b[0])
        team = self.one("select name from franchises where id = 2")
        claim, drop = self.posts()
        self.assertEqual(claim[:2], ("Pickup", f"{team} picked up {self.name(self.free[0])} and dropped {self.name(self.a[0])}."))
        self.assertEqual(drop[:2], ("Drop", f"{team} dropped {self.name(self.a[1])}."))
        self.assertEqual(claim[2]["teams"][0]["in"][0]["id"], self.free[0])

    def test_practice_keepers_and_a_closed_channel_stay_quiet(self):
        self.as_("a@x.co", "select drop_player(2, %s)", self.a[0])
        self.assertEqual(self.posts(), [])  # still practice
        self.q("update league_config set live = true")
        self.q("select _log_move('site:keepers-2027-2', 'drop', 2, %s)", self.a[1])
        self.q("select _log_move('fantrax-1', 'drop', 2, %s)", self.a[1])
        self.assertEqual(self.posts(), [])
        self.q("update chat_channels set archived = true where moves")
        self.as_("a@x.co", "select drop_player(2, %s)", self.a[2])
        self.assertEqual(self.posts(), [])

    def test_a_broken_chat_never_stops_a_move(self):
        self.q("update league_config set live = true")
        self.q("alter table chat_messages add constraint broken check (move is null)")
        self.as_("a@x.co", "select claim_player(2, %s)", self.free[0])
        self.assertEqual(self.posts(), [])
        self.assertEqual(self.one("select franchise_id from roster_spots where player_id = %s", self.free[0]), 2)

    def test_only_trades_count_as_unread_and_only_the_commissioner_deletes_posts(self):
        self.q("update league_config set live = true")
        a, boss = "00000000-0000-0000-0000-0000000000a1", "00000000-0000-0000-0000-0000000000b1"
        self.q("insert into auth.users (id, email) values (%s, 'a@x.co'), (%s, 'boss@test.local')", a, boss)
        self.q("insert into team_managers values ('boss@test.local', 7) on conflict do nothing")
        self.as_("b@x.co", "select drop_player(5, %s)", self.b[4])
        self.posts()
        mine = lambda sql, *args: self.chat(a, "a@x.co", sql, *args)
        self.assertEqual(mine("select sum(unread)::int from chat_unread()"), 0)
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[0]], [self.b[0]])
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.as_("boss@test.local", "select decide_trade(%s, true)", t)
        self.posts()
        self.assertEqual(mine("select sum(unread)::int from chat_unread()"), 1)
        post = self.one("select max(id) from chat_messages")
        for sql in ("select chat_delete(%s)", "select chat_edit(%s, 'ha')"):
            self.q("savepoint s")
            with self.assertRaises(psycopg.Error):
                mine(sql, post)
            self.q("rollback to savepoint s")
        self.chat(boss, "boss@test.local", "select chat_delete(%s)", post)
        self.assertEqual(self.q("select body, move from chat_messages where id = %s", post), [("", None)])

    def chat(self, who, email, sql, *args):
        self.q("select set_config('request.jwt.claims', %s, true)", json.dumps({"sub": who, "email": email, "role": "authenticated"}))
        self.q("set local role authenticated")
        out = self.one(sql, *args)
        self.q("reset role")
        return out

    def test_trade_stops(self):
        offer = ("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[0]], [self.b[0]])
        t = self.as_(*offer)
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.as_("boss@test.local", "select decide_trade(%s, false)", t)
        self.assertEqual(self.one("select status from trades where id = %s", t), "vetoed")
        t = self.as_(*offer)
        self.as_("a@x.co", "select drop_player(2, %s)", self.a[0])
        self.refuse("any more", "b@x.co", "select answer_trade(%s, 'accept')", t)
        self.refuse("any more", "a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.b[1]], [self.b[0]])
        self.refuse("Both teams", "a@x.co", "select propose_trade(2, 5, %s, '{}', '{}', '{}')", [self.a[1]])
        self.refuse("twice", "a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[1], self.a[1]], [self.b[0]])
        self.q("update league_config set trade_deadline = _now() - interval '1 second'")
        self.refuse("deadline", "a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[1]], [self.b[0]])

    def test_trade_block(self):
        on = lambda who: self.as_(who, "select coalesce(array_agg(player_id order by player_id), '{}') from trade_block")
        wants = lambda who: self.as_(who, "select string_agg(wants, '|' order by franchise_id) from trade_wants")
        self.as_("a@x.co", "select set_trade_block(2, %s, '  A closer,\n or   speed ')", self.a[:3])
        self.as_("b@x.co", "select set_trade_block(5, %s, '')", self.b[:1])
        self.assertEqual(on("z@x.co"), sorted(self.a[:3] + self.b[:1]))
        self.assertEqual((wants("b@x.co"), on("boss@test.local")), ("A closer, or speed", on("a@x.co")))
        self.assertEqual(on("stranger@x.co"), [])
        self.refuse("permission denied", None, "select count(*) from trade_block")
        self.refuse("permission denied", "a@x.co", "delete from trade_block where true")
        self.refuse("your own team", "b@x.co", "select set_trade_block(2, '{}', '')")
        self.refuse("permission denied", None, "select set_trade_block(2, '{}', '')")
        self.refuse("isn't on your team", "a@x.co", "select set_trade_block(2, %s, '')", [self.a[0], self.b[0]])
        self.refuse("under 140", "a@x.co", "select set_trade_block(2, '{}', %s)", "x" * 141)
        # Saving again keeps when a player went up, and takes off the ones left out. The other team's stay.
        self.clock("2027-04-14 09:00")
        self.as_("a@x.co", "select set_trade_block(2, %s, 'Speed')", [self.a[1], self.a[2], self.a[3]])
        self.assertEqual(self.one("select count(*) from trade_block where added_at < '2027-04-14'"), 3)
        self.assertEqual((on("a@x.co"), wants("a@x.co")), (sorted(self.a[1:4] + self.b[:1]), "Speed"))
        # Dropped or traded, he comes off by himself. A lineup change leaves him on.
        self.as_("a@x.co", "select drop_player(2, %s)", self.a[1])
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", [self.a[2]], [self.b[0]])
        self.assertEqual(len(on("a@x.co")), 3)
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.as_("boss@test.local", "select decide_trade(%s, true)", t)
        self.assertEqual(on("a@x.co"), [self.a[3]])
        self.as_("a@x.co", "select set_trade_block(2, null, null)")
        self.assertEqual((on("a@x.co"), wants("a@x.co")), ([], None))

    def test_uneven_trade_needs_a_drop(self):
        self.q("update league_config set max_roster = %s", len(self.b))
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", self.a[:2], [self.b[0]])
        self.as_("b@x.co", "select answer_trade(%s, 'accept')", t)
        self.refuse("the limit is", "boss@test.local", "select decide_trade(%s, true)", t)
        self.as_("a@x.co", "select answer_trade(%s, 'cancel')", t)
        t = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", self.a[:2], [self.b[0]])
        self.as_("b@x.co", "select answer_trade(%s, 'accept', %s)", t, [self.b[1]])
        self.as_("boss@test.local", "select decide_trade(%s, true)", t)
        self.assertIsNone(self.one("select franchise_id from roster_spots where player_id = %s", self.b[1]))

    # ---------- keepers and draft ----------
    def ready_to_draft(self):
        self.refuse("haven't saved", "boss@test.local", "select finalize_keepers()")
        self.refuse("keepers final", "boss@test.local", "select run_draft('start')")
        self.q("insert into keepers select 2027, franchise_id, player_id from (select *, row_number() over (partition by franchise_id order by player_id) n from roster_spots) x where n <= 21 and franchise_id not in (2)")
        self.q("insert into keeper_lists select 2027, id from franchises where active and id <> 2")
        self.as_("a@x.co", "select save_keepers(2, %s)", self.a[:4])
        self.as_("boss@test.local", "select finalize_keepers()")
        self.assertEqual(self.one("select count(*) from roster_spots where franchise_id = 2"), 4)
        self.assertEqual(self.one("select max(n) from (select count(*) n from roster_spots group by franchise_id) x"), 21)
        self.refuse("already final", "a@x.co", "select save_keepers(2, %s)", self.a[:1])
        self.clock("2027-02-07 09:00")
        self.as_("boss@test.local", "select run_draft('start')")

    def test_keeper_limits(self):
        self.q("update league_config set max_keepers = 2")
        self.refuse("up to 2", "a@x.co", "select save_keepers(2, %s)", self.a[:3])
        self.refuse("on your team", "a@x.co", "select save_keepers(2, %s)", [self.b[0]])
        self.q("update league_config set keeper_deadline = _now()")
        self.refuse("deadline", "a@x.co", "select save_keepers(2, %s)", self.a[:1])

    def test_draft(self):
        self.ready_to_draft()
        on_clock = lambda: self.q("select d.pick, d.franchise_id from draft_room r join draft_picks d on d.year = r.year and d.pick = r.current_pick")[0]
        self.q("update draft_picks set franchise_id = case pick when 1 then 2 when 2 then 5 else 2 end where year = 2027 and pick <= 3")
        self.assertEqual(on_clock(), (1, 2))
        self.refuse("isn't your pick", "b@x.co", "select draft_player(5, %s)", self.free[0])
        self.refuse("closed during the draft", "a@x.co", "select claim_player(2, %s)", self.free[0])
        self.refuse("already on a team", "a@x.co", "select draft_player(2, %s)", self.a[0])
        self.as_("a@x.co", "select draft_player(2, %s)", self.free[0])
        self.assertEqual(on_clock(), (2, 5))
        # Team 5's time runs out: nobody is picked for them, even with a queue, and the next team is up on a fresh clock.
        self.as_("b@x.co", "select save_queue(5, %s)", self.free[1:3])
        self.clock("2027-02-07 20:59")
        self.q("select draft_tick()")
        self.assertEqual(on_clock()[0], 2)
        self.clock("2027-02-07 21:00")
        self.q("select draft_tick()")
        self.assertEqual(on_clock(), (3, 2))
        self.assertIsNone(self.one("select player_id from draft_picks where year = 2027 and pick = 2"))
        due = lambda: str(self.one("select deadline_at at time zone 'America/Chicago' from draft_room"))
        self.assertEqual(due(), "2027-02-08 18:00:00")
        # They pick late, while someone else is on the clock, which doesn't move that team's clock.
        self.clock("2027-02-08 10:00")
        self.refuse("isn't your pick", "z@x.co", "select draft_player(1, %s)", self.free[1])
        self.as_("b@x.co", "select draft_player(5, %s)", self.free[1])
        self.assertEqual((on_clock(), due()), ((3, 2), "2027-02-08 18:00:00"))
        self.assertEqual(self.one("select player_id from draft_picks where year = 2027 and pick = 2"), self.free[1])
        self.refuse("isn't your pick", "b@x.co", "select draft_player(5, %s)", self.free[2])
        # Undo takes back the latest one made. It was late, so it's missed again and the clock stays where it is.
        self.as_("boss@test.local", "select run_draft('undo')")
        self.assertEqual((on_clock(), due()), ((3, 2), "2027-02-08 18:00:00"))
        self.assertIsNone(self.one("select franchise_id from roster_spots where player_id = %s", self.free[1]))
        self.as_("boss@test.local", "select draft_for_team(%s, p_pick => 2)", self.free[1])
        self.refuse("can't be made", "boss@test.local", "select draft_for_team(%s, p_pick => 2)", self.free[2])
        self.refuse("can't be made", "boss@test.local", "select draft_for_team(%s, p_pick => 9)", self.free[2])

    def test_missed_picks(self):
        self.ready_to_draft()
        room = lambda: self.q("select current_pick, status from draft_room")[0]
        made = lambda: [r[0] for r in self.q("select pick from draft_picks where year = 2027 and player_id is not null order by pick")]
        self.q("update draft_picks set franchise_id = case when pick in (1, 2, 4) then 2 when pick in (3, 60) then 5 else 1 end where year = 2027")
        for day in (8, 9, 10):
            self.clock(f"2027-02-{day:02} 21:00")
            self.q("select draft_tick()")
            self.q("select draft_tick()")  # running again the same minute changes nothing
        self.assertEqual(room(), (4, "live"))
        # On the clock with two missed: the pick on the clock is made first, then the oldest missed.
        self.as_("boss@test.local", "select run_draft('pause')")
        self.refuse("isn't running", "a@x.co", "select draft_player(2, %s)", self.free[0])
        self.as_("boss@test.local", "select run_draft('resume')")
        for n, want in enumerate(([4], [1, 4], [1, 2, 4])):
            self.as_("a@x.co", "select draft_player(2, %s)", self.free[n])
            self.assertEqual(made(), want)
        self.refuse("isn't your pick", "a@x.co", "select draft_player(2, %s)", self.free[3])
        self.refuse("can't do that", "boss@test.local", "select run_draft('finish')")
        for _ in range(5, 61):
            self.as_("boss@test.local", "select run_draft('skip')")
        # Everyone has had a turn: it stays open for the missed picks, with no clock.
        self.assertEqual(room(), (None, "live"))
        self.q("select draft_tick()")
        self.refuse("can't do that", "boss@test.local", "select run_draft('skip')")
        self.refuse("closed during the draft", "a@x.co", "select claim_player(2, %s)", self.free[4])
        self.clock("2027-02-11 10:00")
        self.as_("b@x.co", "select draft_player(5, %s)", self.free[3])
        self.assertEqual((made(), room()), ([1, 2, 3, 4], (None, "live")))
        self.as_("boss@test.local", "select run_draft('finish')")
        self.assertEqual(room(), (None, "done"))
        self.refuse("isn't running", "b@x.co", "select draft_player(5, %s)", self.free[4])
        # Undoing after the end opens it again, and it ends by itself when the last pick comes in.
        self.as_("boss@test.local", "select run_draft('undo')")
        self.assertEqual((made(), room()), ([1, 2, 4], (None, "live")))
        self.q("update draft_picks set player = 'x' where year = 2027 and player is null and pick <> 3")
        self.as_("b@x.co", "select draft_player(5, %s)", self.free[3])
        self.assertEqual(room(), (None, "done"))

    def test_new_season(self):
        boss, go = "boss@test.local", "select start_new_season(2028)"
        self.refuse("Only the commissioner", "a@x.co", go)
        self.refuse("next season is 2028", boss, "select start_new_season(2029)")
        self.refuse("isn't running the league", boss, go)
        self.season()
        self.q("insert into own_standings (year, franchise_id, place, wins, losses, ties) select 2027, id, id, 0, 0, 0 from franchises where active on conflict do nothing")
        self.q("update league_config set live = true, keepers_final = true, trade_deadline = '2027-08-01', keeper_deadline = '2027-02-01'")
        self.refuse("isn't over", boss, go)
        self.q("update own_standings set finish = 'champion' where year = 2027 and franchise_id = 1")
        ends = self.one("select max(end_date) from own_periods where year = 2027")
        self.clock(f"{ends + timedelta(days=7)} 12:00")
        self.refuse("can still be corrected", boss, go)
        self.clock(f"{ends + timedelta(days=8)} 12:00")
        self.q("update league_config set trade_deadline = null")
        offer = self.as_("a@x.co", "select propose_trade(2, 5, %s, %s, '{}', '{}')", self.a[:1], self.b[:1])
        self.q("update trades set status = 'accepted' where id = %s", offer)
        self.refuse("trade waiting", boss, go)
        self.q("update trades set status = 'proposed' where id = %s", offer)
        self.q("update pick_assets set owner_id = 5 where year = 2028 and round = 1 and origin_id = 2")  # traded earlier: stays traded
        old = "select md5(string_agg(x, ',' order by x)) from (select m::text x from matchups m union all select (to_jsonb(t) - 'id')::text from team_seasons t union all select o::text from own_matchups o union all select r::text from roster_spots r union all select k::text from keepers k) q"
        self.q("select _publish()")
        before = self.one(old)
        self.as_(boss, go)
        self.assertEqual(self.one(old), before)
        self.assertEqual(self.q("select year, live, keepers_final, lineups_open, claims_open, trades_open, trade_deadline, keeper_deadline from league_config")[0], (2028, True, False, False, False, True, None, None))
        self.assertEqual(self.one("select status from trades where id = %s", offer), "cancelled")
        self.assertEqual(self.q("select min(year) filter (where year >= 2028), max(year), count(*) filter (where year = 2032 and owner_id = origin_id) from pick_assets")[0], (2028, 2032, 60))
        self.assertEqual(self.one("select owner_id from pick_assets where year = 2028 and round = 1 and origin_id = 2"), 5)
        self.refuse("next season is 2029", boss, go)  # a second press does nothing
        # Scoring keeps running all winter without a schedule, last year's picks are used up, and keepers start again.
        self.q("select _publish()")
        self.assertEqual(self.one("select year from seasons where is_current"), 2027)
        pick = lambda y: [self.one("select id from pick_assets where year = %s and owner_id = 2 order by id limit 1", y)]
        self.refuse("draft is over", "a@x.co", "select propose_trade(2, 5, '{}', %s, %s, '{}')", self.b[:1], pick(2027))
        self.as_("a@x.co", "select propose_trade(2, 5, '{}', %s, %s, '{}')", self.b[:1], pick(2032))
        self.as_("a@x.co", "select save_keepers(2, %s)", self.a[:3])
        self.assertEqual(self.one("select count(*) from keepers where year = 2028"), 3)

    def test_used_picks_cannot_be_traded(self):
        self.q("insert into draft_room (year, status) values (2027, 'done') on conflict (year) do update set status = 'done'")
        mine = self.one("select id from pick_assets where year = 2027 and owner_id = 2 limit 1")
        self.refuse("2027 draft is over", "a@x.co", "select propose_trade(2, 5, '{}', %s, %s, '{}')", self.b[:1], [mine])

    def test_draft_clock_sleeps_at_night(self):
        end = lambda s, h=12: str(self.one("select _pick_deadline(%s::timestamp at time zone 'America/Chicago', %s) at time zone 'America/Chicago'", s, h))
        self.assertEqual(end("2027-02-07 09:00"), "2027-02-07 21:00:00")
        self.assertEqual(end("2027-02-07 15:00"), "2027-02-08 12:00:00")
        self.assertEqual(end("2027-02-07 23:30"), "2027-02-08 19:00:00")
        self.assertEqual(end("2027-02-07 03:00", 40), "2027-02-09 17:00:00")
        self.assertEqual(end("2027-03-13 21:00", 2), "2027-03-14 08:00:00")  # the night the clocks change

    # ---------- season ----------
    def test_schedule(self):
        self.season()
        self.assertEqual(self.one("select count(*) from own_matchups where year = 2027"), 132)
        self.assertEqual(self.q("""select min(n), max(n), min(h), max(h) from (select count(*) n, count(*) filter (where home_id = f.id) h from franchises f
            join own_matchups m on f.id in (home_id, away_id) and m.year = 2027 group by f.id) x""")[0][:2], (22, 22))
        self.assertEqual(self.q("select distinct count(*) from own_matchups where year = 2027 group by least(home_id, away_id), greatest(home_id, away_id)"), [(2,)])
        self.assertEqual(self.q("select distinct count(distinct t) from own_matchups m, unnest(array[home_id, away_id]) t where year = 2027 group by period"), [(12,)])
        p = {r[0]: r[1:] for r in self.q("select period, start_date, end_date from own_periods where year = 2027")}
        self.assertEqual((p[1], p[2][0], p[16], p[24]), ((date(2027, 3, 24), date(2027, 4, 4)), date(2027, 4, 5), (date(2027, 7, 12), date(2027, 7, 25)), (date(2027, 9, 13), date(2027, 9, 19))))
        self.refuse("start on a Monday", "boss@test.local", "select create_season('2027-03-24', '2027-07-13')")

    def test_commissioner_fixes_are_logged_and_only_touch_one_day(self):
        p = self.a[0]
        self.refuse("reason", "boss@test.local", "select force_slot(2, '2027-04-10', %s, '1B', '')", p)
        self.as_("boss@test.local", "select force_slot(2, '2027-04-10', %s, '1B', 'site was down')", p)
        self.assertEqual([self.slot(2, d, p) for d in ("2027-04-09", "2027-04-10", "2027-04-11")], ["BN", "1B", "BN"])
        self.as_("boss@test.local", "select force_move(%s, 5, 'agreed fix')", p)
        self.assertEqual(self.one("select count(*) from league_log where detail ->> 'reason' is not null"), 2)

    def test_switching_over(self):
        before = self.q("select * from matchups order by id"), self.q("select * from team_seasons order by id")
        self.refuse("schedule first", "boss@test.local", "select go_live(true)")
        self.season()
        self.q("insert into own_standings (year, franchise_id, place, wins, losses, ties) select 2027, id, row_number() over (order by id), 0, 0, 0 from franchises where active")
        self.q("insert into roster_spots (player_id, franchise_id, how) values (%s, 1, 'test')", self.free[0])
        self.clock("2027-02-01 09:00")
        self.as_("boss@test.local", "select go_live(true)")
        self.assertEqual(self.one("select max(year) from seasons where is_current"), 2026)
        self.assertGreater(self.one("select count(*) from rosters where year = 2027"), 200)
        self.clock("2027-03-12 09:00")
        self.q("select _publish()")
        self.q("select _publish()")
        self.assertEqual(self.q("select year, current_period from seasons where is_current"), [(2027, 1)])
        self.assertEqual(self.one("select count(*) from matchups where year = 2027"), 132)
        self.assertEqual(self.one("select count(*) from team_seasons where year = 2027 and manager_label <> team_name"), 12)
        after = self.q("select * from matchups where year < 2027 order by id"), self.q("select * from team_seasons where year < 2027 order by id")
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
