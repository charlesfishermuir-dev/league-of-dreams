"""Dress rehearsal: play all of 2026 again through the site's own rules, on a private copy.

  .venv/bin/python tests/rehearsal/private_copy.py postgresql://postgres@127.0.0.1:PORT season
  .venv/bin/python tests/rehearsal/season.py postgresql://postgres@127.0.0.1:PORT/season [DAY]

Twelve stand-in managers and a commissioner do everything the real ones did, using only what the website lets them do:
keepers, the draft on its clock, every pickup, drop and trade, and every daily lineup. Games are scored night by night.
The end result must match what really happened. With a DAY (2026-08-18) it stops that morning, ready for evening.py; with the
word draft it stops in the middle of the draft. Needs data/cache/ (see tests/backtest_fetch.py).
"""
import json
import pathlib
import sys
import time
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from difflib import get_close_matches

import psycopg

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import live  # noqa: E402

CACHE, YEAR = ROOT / "data" / "cache", 2026
SLOT = {"001": "C", "002": "1B", "003": "2B", "004": "3B", "005": "SS", "008": "INF", "012": "OF", "014": "UT", "015": "SP", "016": "RP", "017": "P"}
BOSS = "boss@test.local"


class League:
    def __init__(self, url: str):
        assert "127.0.0.1" in url or "localhost" in url, "Only a database on this computer"
        self.c = psycopg.connect(url, autocommit=True)
        self.refused, self.bad = [], []

    def q(self, sql, *a):
        cur = self.c.execute(sql, a)
        return cur.fetchall() if cur.description else []

    def one(self, sql, *a):
        r = self.q(sql, *a)
        return r[0][0] if r else None

    def clock(self, central: str):
        self.now = central
        self.q("update test_clock set at = %s::timestamp at time zone 'America/Chicago'", central)

    def as_(self, who, sql, *a):
        """Do something as a signed-in person, with only the rights the website has."""
        with self.c.transaction():
            self.q("select set_config('request.jwt.claims', %s, true)", json.dumps({"email": who, "role": "authenticated"}))
            self.q("set local role authenticated")
            return self.one(sql, *a)

    def try_(self, what, who, sql, *a):
        """The same, but a refusal is written down instead of stopping. Returns the refusal, or None."""
        try:
            self.as_(who, sql, *a)
        except psycopg.Error as e:
            why = str(e).split("\n")[0]
            self.refused.append((self.now[:10], what, why))
            return why

    def must_refuse(self, words, who, sql, *a):
        try:
            self.as_(who, sql, *a)
        except psycopg.Error as e:
            if words not in str(e):
                self.bad.append(f"{self.now}: refused for the wrong reason: {e}")
            return
        self.bad.append(f"{self.now}: should have been refused ({words}): {sql} {a}")

    def check(self, ok, what):
        if not ok:
            self.bad.append(f"{self.now}: {what}")


def mail(team: int) -> str:
    return f"team{team}@test.local"


def main() -> int:
    L, stop = League(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else None
    q, one, began = L.q, L.one, time.monotonic()
    ids = {f: v["mlb_id"] for f, v in json.loads((ROOT / "data" / "player_ids.json").read_text()).items()}
    team_of = dict(q("select team_id, franchise_id from fantrax_teams where year = %s", YEAR))
    teams = sorted(team_of.values())
    names = dict(q("select id, name from players"))

    # What really happened: {day: {team: {player: slot}}}
    truth = {}
    for path in sorted((CACHE / "lineups").glob("*.json")):
        day = truth[path.stem] = {t: {} for t in teams}
        for r in json.loads(path.read_text()):
            slot = SLOT[r["slot"]] if r["status"] == "1" else {"2": "BN", "3": "IL"}[r["status"]]
            mine = day[team_of[r["team"]]]
            if mine.get(ids[r["player"]], "BN") in ("BN", "IL"):  # Ohtani is listed twice; keep his active slot
                mine[ids[r["player"]]] = slot
    days = list(truth)
    real = {k: q(s, YEAR) for k, s in {
        "matchups": "select period, stage, home_id, away_id, home_w, home_l, home_t, winner_id from matchups where year = %s",
        "standings": "select franchise_id, place, wins, losses, ties, playoff_seed, finish from team_seasons where year = %s order by place",
        "periods": "select period, start_date, end_date, is_playoffs from periods where year = %s order by 1",
        "draft": "select pick, round, franchise_id, origin_franchise_id, player from draft_picks where year = %s order by pick"}.items()}
    other_years = "select md5(string_agg(m::text, '' order by id)) from matchups m where year <> %s"
    history = one(other_years, YEAR)

    # ---------- turn the clock back to before 2026 ----------
    q("create table test_clock (at timestamptz)")
    q("insert into test_clock values (now())")
    q("create or replace function _now() returns timestamptz language sql stable security definer as $$ select at from public.test_clock $$")
    for t in ("matchups", "periods", "team_seasons", "rosters", "transactions", "draft_picks", "fantrax_teams", "seasons"):
        q(f"delete from {t} where year = %s", YEAR)
    q("update seasons set is_current = (year = 2025)")
    q("update league_config set year = %s", YEAR)
    q("truncate roster_spots, lineup_days, lineup_spots, mlb_games, player_lines, own_periods, own_matchups, own_standings, keepers, keeper_lists, draft_room, trades cascade")
    q("update players set on_il = false, il_ended_on = null")
    q("delete from pick_assets where year = %s", YEAR)
    for pick, rnd, owner, origin, _ in real["draft"]:
        q("insert into pick_assets (year, round, origin_id, owner_id) values (%s, %s, %s, %s)", YEAR, rnd, origin or owner, owner)

    # Who could play where in 2026: 20 games in 2025 or 10 in 2026 (the copy holds next season's list).
    saved = CACHE / "positions_2026.json"
    if not saved.exists():
        fielding, pitching = ({y: live.mlb.season_stats(y, g) for y in (YEAR - 1, YEAR)} for g in ("fielding", "pitching"))
        before, during = (live.eligibility(fielding[y], pitching[y]) for y in (YEAR - 1, YEAR))
        saved.write_text(json.dumps({p: live.positions(before[p], during[p], pos or "") for p, pos in q("select id, primary_pos from players")}))
    with L.c.cursor() as cur:
        cur.executemany("update players set positions = %s where id = %s", [(v, int(k)) for k, v in json.loads(saved.read_text()).items()])

    # Winter rosters: everyone on the opening-day teams who wasn't drafted, plus five spare players each to let go.
    search = {}
    for pid, name in q("select id, search_name from players order by level desc"):
        search[name] = pid
    drafted = {}
    for pick, *_, name in real["draft"]:
        near = get_close_matches(live.search_name(name), search, 1, 0.75)
        rostered = [p for t in teams for p in truth[days[0]][t] if near and names[p] and live.search_name(names[p]) == near[0]]
        drafted[pick] = rostered[0] if rostered else search[near[0]]
    L.clock("2026-02-01 12:00")
    opening = truth[days[0]]
    on_opening = {p for t in teams for p in opening[t]}
    spare = [r[0] for r in q("select id from players where level = 1 and team_id is not null and not (id = any(%s)) order by id", [*on_opening, *drafted.values()])]
    keep = {}
    for t in teams:
        mine = [p for p in opening[t] if p not in drafted.values()]
        keep[t], extra = mine[:21], [spare.pop() for _ in range(5)]
        q("insert into lineup_days values (%s, '2026-01-15')", t)
        for p in keep[t] + extra:
            q("insert into roster_spots (player_id, franchise_id, how, acquired_at) values (%s, %s, 'import', _now())", p, t)
            q("insert into lineup_spots values (%s, '2026-01-15', %s, 'BN')", t, p)
        L.as_(BOSS, "select set_manager(%s, %s)", mail(t), t)

    # ---------- keepers ----------
    L.as_(BOSS, "select save_league_config(%s)", json.dumps({"visible": True, "keeper_deadline": "2026-02-15T06:00:00Z", "trades_open": True}))
    for t in teams[:-1]:
        L.as_(mail(t), "select save_keepers(%s, %s)", t, keep[t])
    L.must_refuse("haven't saved keepers", BOSS, "select finalize_keepers()")
    L.as_(mail(teams[-1]), "select save_keepers(%s, %s)", teams[-1], keep[teams[-1]])
    L.clock("2026-02-15 12:00")
    L.must_refuse("deadline has passed", mail(2), "select save_keepers(2, %s)", keep[2][:3])
    L.as_(BOSS, "select finalize_keepers()")
    L.check(one("select count(*) from roster_spots") == sum(map(len, keep.values())), "keepers: wrong number of players left")
    print(f"keepers: {one('select count(*) from roster_spots')} kept, 60 let go")

    # ---------- the draft, twelve hours a pick, asleep from 10 pm to 7 am ----------
    L.clock("2026-02-21 09:00")
    L.as_(BOSS, "select run_draft('start', 12)")
    how = Counter()
    room = lambda: q("select current_pick, status, deadline_at at time zone 'America/Chicago' from draft_room where year = %s", YEAR)[0]
    for pick, _, owner, _, _ in real["draft"]:
        n, status, due = room()
        L.check((n, status) == (pick, "live"), f"draft: expected pick {pick}, got {n} ({status})")
        L.check(7 <= due.hour < 22 or (due.hour, due.minute) == (22, 0), f"draft: clock runs out at night ({due})")
        p, rival = drafted[pick], teams[(teams.index(owner) + 1) % 12]
        if stop == "draft" and pick == 21:
            print(f"stopped with pick {pick} on the clock at {L.now}, team {owner} up; problems so far: {len(L.bad)}")
            return 0
        if pick == 20:
            L.as_(BOSS, "select run_draft('pause')")
            L.must_refuse("isn't running", mail(owner), "select draft_player(%s, %s)", owner, p)
            L.as_(BOSS, "select run_draft('resume')")
            due = room()[2]
        full = one("select count(*) from roster_spots where franchise_id = %s", owner) >= 26  # has to let someone go to pick
        bye = one("select player_id from roster_spots where franchise_id = %s order by player_id = any(%s), acquired_at desc limit 1", owner, list(opening[owner])) if full else None
        if full:
            L.must_refuse("the limit is 26", mail(owner), "select draft_player(%s, %s)", owner, p)
            how["(with a drop to make room)"] += 1
        if pick % 7 == 0 and not full:  # asleep at the wheel: the next team is up, and this pick is made late
            q("delete from draft_queue where franchise_id = %s", owner)
            q("insert into draft_queue values (%s, %s, 1)", owner, p)  # only a list: nobody is picked from it
            L.clock(str(due - timedelta(minutes=1)))
            q("select draft_tick()")
            L.check(room()[0] == pick, f"draft: pick {pick} was passed before time ran out")
            L.clock(str(due))
            q("select draft_tick()")
            after = room()
            L.check(after[0] == pick + 1 and not one("select player_id from draft_picks where year = %s and pick = %s", YEAR, pick), f"draft: pick {pick} should have been passed, with no player")
            L.as_(mail(owner), "select draft_player(%s, %s)", owner, p)
            L.check(room() == after, f"draft: making pick {pick} late moved the clock")
            how["late, after time ran out"] += 1
        elif pick % 11 == 0 and not full:  # missed, then made by the commissioner
            q("delete from draft_queue where franchise_id = %s", owner)
            L.clock(str(due + timedelta(hours=1)))
            q("select draft_tick()")
            L.check(room()[0] == pick + 1, f"draft: pick {pick} wasn't passed")
            L.as_(BOSS, "select draft_for_team(%s, p_pick => %s)", p, pick)
            how["by the commissioner"] += 1
        else:
            L.clock(str(datetime.fromisoformat(L.now) + timedelta(minutes=47)))
            L.must_refuse("isn't your pick", mail(rival), "select draft_player(%s, %s)", rival, p)
            L.as_(mail(owner), "select draft_player(%s, %s, %s)", owner, p, bye)
            how["by the manager"] += 1
        if pick == 30:  # a mistake, taken back
            L.as_(BOSS, "select run_draft('undo')")
            L.check(room()[0] == 30, "draft: undo didn't go back to pick 30")
            L.as_(mail(owner), "select draft_player(%s, %s)", owner, p)
    L.check(room()[1] == "done", "draft: not finished")
    got = q("select pick, franchise_id, player_id from draft_picks where year = %s order by pick", YEAR)
    L.check(got == [(p[0], p[2], drafted[p[0]]) for p in real["draft"]], "draft: the board doesn't match the real draft")
    print("draft: 60 picks,", ", ".join(f"{v} {k}" for k, v in how.items()), "- finished", L.now[:16])

    # ---------- schedule, then the switch ----------
    L.clock("2026-03-15 10:00")
    L.as_(BOSS, "select create_season('2026-03-25', '2026-07-13')")
    L.check(q("select period, start_date, end_date, is_playoffs from own_periods where year = %s order by 1", YEAR) == real["periods"], "schedule: week dates differ from 2026")
    q("delete from own_matchups")  # the real 2026 pairings, so the results can be compared
    for period, stage, home, away, *_ in real["matchups"]:
        if stage == "regular":
            q("insert into own_matchups (year, period, stage, home_id, away_id) values (%s, %s, %s, %s, %s)", YEAR, period, stage, home, away)
    L.as_(BOSS, "select save_league_config(%s)", json.dumps({"lineups_open": True, "claims_open": True}))
    live.score(L.c, YEAR, date(2026, 3, 15))
    L.as_(BOSS, "select go_live(true)")

    # ---------- the season, one day at a time ----------
    games = defaultdict(list)
    listed = CACHE / "schedule_with_clubs.json"
    if not listed.exists():
        listed.write_text(json.dumps(live.mlb.schedule(days[0], days[-1])))
    for g in {x["pk"]: x for x in json.loads(listed.read_text()) if x["detail"] != "Postponed"}.values():  # a suspended game is listed twice
        if g["state"] == "Final" and g["detail"] not in ("Postponed", "Cancelled"):
            games[g["date"]].append(g)
    moves, slowest, not_eligible = Counter(), 0.0, []
    for i, day in enumerate(days):
        want, tomorrow = truth[day], str(date.fromisoformat(day) + timedelta(days=1))
        with L.c.cursor() as cur:
            cur.executemany("insert into mlb_games (pk, day, start_at, state, detail, home_team, away_team) values (%s, %s, %s, 'Preview', 'Scheduled', %s, %s) on conflict do nothing",
                            [(g["pk"], day, g["start"], g["home"], g["away"]) for g in games[day]])
        L.clock(f"{day} 06:00")
        hurt = [p for t in teams for p, s in want[t].items() if s == "IL"]
        q("update players set on_il = id = any(%s), il_ended_on = case when on_il and not id = any(%s) then _today() else il_ended_on end where on_il or id = any(%s)", hurt, hurt, hurt)

        have = defaultdict(dict)
        for t, p, s in q("select franchise_id, player_id, slot from lineup_spots s where day = _lineup_day(franchise_id, %s)", day):
            have[t][p] = s
        owner, goal = {p: t for t in teams for p in have[t]}, {p: t for t in teams for p in want[t]}
        # Trades: everyone who went straight from one team to another.
        swaps = defaultdict(list)
        for p, t in goal.items():
            if owner.get(p, t) != t:
                swaps[tuple(sorted((owner[p], t)))].append(p)
        for (a, b), ps in swaps.items():
            give, get = [p for p in ps if owner[p] == a], [p for p in ps if owner[p] == b]
            pick = lambda t: [one("select id from pick_assets where owner_id = %s and year = 2028 order by round desc, id limit 1", t)]
            drops = lambda t: [p for p in have[t] if p not in goal]
            why = L.try_("offer a trade", mail(a), "select propose_trade(%s, %s, %s, %s, %s, %s, %s)", a, b, give, get, [] if give else pick(a), [] if get else pick(b), drops(a))
            tr = one("select max(id) from trades")
            why = why or L.try_("accept a trade", mail(b), "select answer_trade(%s, 'accept', %s)", tr, drops(b)) or L.try_("approve a trade", BOSS, "select decide_trade(%s, true)", tr)
            moves["trades"] += not why
            for p in ps if why else []:
                L.as_(BOSS, "select force_move(%s, %s, 'rehearsal')", p, goal[p])
        for t in teams:
            now_ = {p for (p,) in q("select player_id from roster_spots where franchise_id = %s", t)}
            out, add = [p for p in now_ if p not in want[t]], [p for p in want[t] if p not in now_]
            stay = {p: s for p, s in want[t].items() if p in now_ and have[t].get(p) != s}
            # A hurt player moves to an IL slot first, which makes room.
            first = {p: "IL" for p, s in stay.items() if s == "IL"}
            if first and add:
                L.try_("put on IL", mail(t), "select set_lineup(%s, %s, %s)", t, day, json.dumps(first))
            back = [p for p, s in have[t].items() if s == "IL" and want[t].get(p, "IL") != "IL"]
            if back:  # back from the injured list: someone is let go before he's activated
                for p in out:
                    moves["drops"] += not L.try_("drop", mail(t), "select drop_player(%s, %s)", t, p)
                out = []
                L.try_("activate from IL", mail(t), "select set_lineup(%s, %s, %s)", t, day, json.dumps({p: "BN" for p in back if p in now_}))
            for p in add:
                bye = out.pop() if out else None
                why = L.try_("pickup", mail(t), "select claim_player(%s, %s, %s)", t, p, bye)
                moves["pickups"] += not why
                if why:
                    L.as_(BOSS, "select force_move(%s, %s, 'rehearsal')", p, t)
                    if bye:
                        out.append(bye)
            for p in out:
                moves["drops"] += not L.try_("drop", mail(t), "select drop_player(%s, %s)", t, p)
            now_ = dict(q("select player_id, slot from lineup_spots where franchise_id = %s and day = _lineup_day(%s, %s)", t, t, day))
            change = {p: s for p, s in want[t].items() if now_.get(p) != s}
            odd = {p: s for p, s in change.items() if s != "BN" and not one("select _fits(%s, p) from players p where id = %s", s, p)}
            for p, s in odd.items():  # Fantrax allowed it, we don't: check that we say so, then let the commissioner do it
                L.must_refuse("can't play", mail(t), "select set_lineup(%s, %s, %s)", t, day, json.dumps({p: s}))
                not_eligible.append((names[p], s, day))
            if change and L.try_("lineup", mail(t), "select set_lineup(%s, %s, %s)", t, day, json.dumps({**change, **dict.fromkeys(odd, "BN")})):
                L.check(False, f"a lineup was refused: team {t} {change} {L.refused[-1]}")
            for p, s in odd.items():
                L.as_(BOSS, "select force_slot(%s, %s, %s, %s, 'rehearsal')", t, day, p, s)
            moves["lineup changes"] += len(change)
        got = defaultdict(dict)
        for t, p, s in q("select franchise_id, player_id, slot from lineup_spots s where day = _lineup_day(franchise_id, %s)", day):
            got[t][p] = s
        L.check(got == want, f"lineups differ from the real ones: {[(t, set(want[t].items()) ^ set(got[t].items())) for t in teams if want[t] != got[t]][:3]}")
        L.check(not q("select 1 from roster_spots r full join (select player_id, franchise_id from lineup_spots where day = _lineup_day(franchise_id, %s)) l using (player_id, franchise_id) where r.player_id is null or l.player_id is null", day),
                "rosters and lineups don't list the same players")

        if day == stop:
            print(f"stopped on the morning of {day}; problems so far: {len(L.bad)}", *L.bad[:5])
            return 1 if L.bad else 0

        # Late in the evening: anyone who has played is locked, and a pickup counts from tomorrow.
        L.clock(f"{day} 22:45")
        on = q("select s.franchise_id, s.player_id, s.slot from lineup_spots s where s.day = _lineup_day(s.franchise_id, %s) and s.slot not in ('BN', 'IL') and _locked(s.player_id, %s) order by md5(s.player_id || %s) limit 1", day, day, day)
        for t, p, s in on:
            L.must_refuse("is locked", mail(t), "select set_lineup(%s, %s, %s)", t, day, json.dumps({p: "BN"}))
            moves["late moves refused"] += 1

        # Overnight: finals are in, everything is scored.
        L.clock(f"{tomorrow} 03:00")
        with L.c.cursor() as cur:
            cur.executemany("update mlb_games set state = 'Final', detail = 'Final' where pk = %s", [(g["pk"],) for g in games[day]])
        live.save_lines(L.c, [(g["pk"], day, True, json.loads((CACHE / "boxes" / f"{g['pk']}.json").read_text())) for g in games[day]])
        live.today = lambda d=date.fromisoformat(tomorrow): d
        t0 = time.monotonic()
        live.score(L.c, YEAR, date.fromisoformat(tomorrow))
        slowest = max(slowest, time.monotonic() - t0)
        L.check(q("select period, home_id, away_id, home_w, home_l, home_t, winner_id, status from own_matchups order by 1, 2") ==
                q("select period, home_id, away_id, home_w, home_l, home_t, winner_id, status from matchups where year = %s order by 1, 2", YEAR), "the public scores aren't the same as ours")
        if (i + 1) % 30 == 0:
            q("analyze")
            print(f"{day}: {dict(moves)} {time.monotonic() - began:.0f}s", flush=True)

    # ---------- did it come out the same? ----------
    print("season:", ", ".join(f"{v} {k}" for k, v in moves.items()), f"- slowest night's scoring {slowest:.1f}s")
    flip = lambda r, home: tuple(r) if r[2] == home else (r[0], r[1], r[3], r[2], r[5], r[4], r[6], r[7])
    ours = {(r[0], frozenset(r[2:4])): r for r in q("select period, stage, home_id, away_id, home_w, home_l, home_t, winner_id from matchups where year = %s", YEAR)}
    wrong = [(r, ours.get((r[0], frozenset(r[2:4])))) for r in real["matchups"] if (r[0], frozenset(r[2:4])) not in ours or flip(ours[r[0], frozenset(r[2:4])], r[2]) != tuple(r)]
    print(f"public matchups: {len(real['matchups']) - len(wrong)} of {len(real['matchups'])} the same", wrong or "")
    table = q("select franchise_id, place, wins, losses, ties, playoff_seed, finish from team_seasons where year = %s order by place", YEAR)
    print("public standings, seeds and champion the same:", table == real["standings"])
    L.check(one(other_years, YEAR) == history, "another season's results changed")
    print("other seasons untouched:", one(other_years, YEAR) == history)

    # ---------- the winter after: on to the next season ----------
    nxt, last = YEAR + 1, one("select max(end_date) from own_periods where year = %s", YEAR)
    for t in ("draft_picks", "draft_order", "draft_lotteries", "lottery_schedule", "drafts"):  # the real one may have been drawn already
        q(f"delete from {t} where year = %s", nxt)
    L.clock(f"{last + timedelta(days=7)} 12:00")
    L.must_refuse("can still be corrected", BOSS, "select start_new_season(%s)", nxt)
    L.clock(f"{last + timedelta(days=8)} 12:00")
    waiting = [r[0] for r in q("select id from trades where status = 'accepted'")]
    if waiting:
        L.must_refuse("trade waiting", BOSS, "select start_new_season(%s)", nxt)
    for t in waiting:
        L.as_(BOSS, "select decide_trade(%s, false)", t)
    kept = "select md5(string_agg(x, ',' order by x)) from (select m::text x from matchups m union all select (to_jsonb(t) - 'id')::text from team_seasons t union all select d::text from draft_picks d where year <= %s union all select r::text from roster_spots r) q"
    before = one(kept, YEAR)
    L.as_(BOSS, "select start_new_season(%s)", nxt)
    L.check(one(kept, YEAR) == before, "new season: something from the finished one changed")
    live.score(L.c, nxt, last + timedelta(days=9))
    L.as_(BOSS, "select run_lottery_now(%s)", nxt)
    board = q("select count(*), count(*) filter (where d.franchise_id = a.owner_id) from draft_picks d join pick_assets a on a.year = d.year and a.round = d.round and a.origin_id = d.origin_franchise_id where d.year = %s", nxt)[0]
    L.check(board == (60, 60), f"new season: the draft board shows {board} picks with the right owner")
    for t in teams:
        L.as_(mail(t), "select save_keepers(%s, %s)", t, [r[0] for r in q("select player_id from roster_spots where franchise_id = %s order by 1 limit 21", t)])
    L.as_(BOSS, "select finalize_keepers()")
    L.as_(BOSS, "select run_draft('start', 12)")
    up = one("select franchise_id from draft_picks where year = %s and pick = 1", nxt)
    L.as_(mail(up), "select draft_player(%s, %s)", up, one("select id from players p where level = 1 and team_id is not null and not exists (select 1 from roster_spots r where r.player_id = p.id) limit 1"))
    L.as_(BOSS, "select create_season(%s, %s)", f"{nxt}-03-24", f"{nxt}-07-12")
    live.score(L.c, nxt, date(nxt, 1, 5))
    L.check(one("select year from seasons where is_current") == YEAR and one(other_years, YEAR) == history, "new season: the public pages moved too early")
    print(f"on to {nxt}: lottery, keepers, first pick and schedule all fine")

    print(f"\nplayed somewhere on Fantrax that our rules don't allow: {len(not_eligible)} lineup spots,", dict(Counter((n, s) for n, s, _ in not_eligible)))
    kinds = Counter((what, why) for _, what, why in L.refused)
    print(f"\nrefused: {len(L.refused)}")
    for (what, why), n in kinds.most_common(40):
        print(f"  {n:4} {what}: {why}")
    (CACHE / "rehearsal_refused.json").write_text(json.dumps(L.refused, indent=1))
    print(f"\nproblems: {len(L.bad)}")
    for b in L.bad[:30]:
        print("  -", b[:400])
    print(f"took {time.monotonic() - began:.0f}s")
    return 1 if L.bad or wrong or table != real["standings"] else 0


if __name__ == "__main__":
    sys.exit(main())
