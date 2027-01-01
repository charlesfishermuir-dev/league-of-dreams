"""Run the league: keep players and games fresh from MLB, score every matchup, and update the standings.

  .venv/bin/python scripts/live.py                 # one full pass (players, games, scores)
  .venv/bin/python scripts/live.py --loop 340      # keep going for up to 340 minutes while games are on
  .venv/bin/python scripts/live.py --no-players    # skip the slower player refresh

Results go to the own_* tables. The public pages only change once the commissioner has switched the league over
(league_config.live). A pass that fails changes nothing and is recorded in sync_status as 'own_scoring'.
"""
import argparse
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from fractions import Fraction
from zoneinfo import ZoneInfo

from psycopg.types.json import Jsonb

import mlb
from common import db_connect
from scoring import add_up, categories, compare, shortfalls

CENTRAL = ZoneInfo("America/Chicago")
CORRECTION_DAYS = 7  # official scoring changes count for a week after a game, as they did on Fantrax
OUTFIELD = {"LF": "OF", "CF": "OF", "RF": "OF"}
FIELD = {"C", "1B", "2B", "3B", "SS", "OF"}


def today() -> date:
    return datetime.now(CENTRAL).date()


def search_name(name: str) -> str:
    return unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()


# ---------- players ----------

def eligibility(fielding: list[dict], pitching: list[dict]) -> dict[int, Counter]:
    """Games by position for one season: {player id: {'2B': 31, 'OF': 12, 'SP': 4, 'RP': 20}}."""
    games = defaultdict(Counter)
    for x in fielding:
        pos = x["position"]["abbreviation"]
        games[x["player"]["id"]][OUTFIELD.get(pos, pos)] += x["stat"]["gamesPlayed"]
    for x in pitching:
        starts = x["stat"]["gamesStarted"]
        games[x["player"]["id"]].update({"SP": starts, "RP": x["stat"]["gamesPlayed"] - starts})
    return games


def positions(previous: Counter, current: Counter, primary: str) -> list[str]:
    """League rule: 20 games last season or 10 this season (pitchers: 5 or 3). Otherwise the listed position."""
    out = [p for p in ("C", "1B", "2B", "3B", "SS", "OF", "SP", "RP")
           if previous[p] >= (20 if p in FIELD else 5) or current[p] >= (10 if p in FIELD else 3)]
    if out:
        return out
    primary = OUTFIELD.get(primary, primary)
    most = [p for p, n in previous.most_common() if n and (p in FIELD or p in ("SP", "RP"))]
    if most:
        return most[:1]
    return [primary] if primary in FIELD else ["SP", "RP"] if primary in ("P", "TWP") else []


def refresh_players(conn, year: int) -> str:
    # Last season's lists fill in unsigned players and winters when the new lists are short.
    jobs = {("list", y, s): lambda y=y, s=s: mlb.players(y, s) for y in (year, year - 1) for s in (1, 11, 12, 13, 14)}
    for y in (year - 1, year):
        for g in ("fielding", "pitching", "hitting"):
            jobs[g, y] = lambda y=y, g=g: mlb.season_stats(y, g)
    with ThreadPoolExecutor(6) as pool:
        got = dict(zip(jobs, pool.map(lambda f: f(), jobs.values())))
        orgs = mlb.organizations(year)
        clubs = [t for t, o in orgs.items() if t == o["id"]]
        status = {pid: st for rows in pool.map(mlb.forty_man, clubs) for pid, st in rows}
    if not got["list", year, 1] and not got["list", year - 1, 1]:
        raise mlb.MlbError("MLB returned no players")
    if len(status) < 900:
        raise mlb.MlbError(f"MLB returned only {len(status)} players on 40-man rosters")
    before, now = eligibility(got["fielding", year - 1], got["pitching", year - 1]), eligibility(got["fielding", year], got["pitching", year])
    shown = year if got["hitting", year] else year - 1
    stats = defaultdict(dict)
    for g, keys in (("hitting", mlb.SHOW_HIT), ("pitching", mlb.SHOW_PIT)):
        for x in got[g, shown]:
            stats[x["player"]["id"]].update({v: str(x["stat"][k]) for k, v in keys.items() if x["stat"].get(k) is not None})
    batch, seen = [], set()
    for y, level in ((y, s) for y in (year, year - 1) for s in (1, 11, 12, 13, 14)):
        for m in got["list", y, level]:
            if m["id"] in seen:
                continue
            seen.add(m["id"])
            pos = m.get("primaryPosition", {}).get("abbreviation", "")
            org = orgs.get(m.get("currentTeam", {}).get("id"))
            st = status.get(m["id"], "")
            batch.append((m["id"], m["fullName"], search_name(m["fullName"]), org and org["id"], org and org["abbr"], pos,
                          positions(before[m["id"]], now[m["id"]], pos), pos != "P", bool(re.match(r"D\d", st)), st or None, level,
                          Jsonb(stats.get(m["id"], {}))))
    with conn.transaction(), conn.cursor() as cur:
        cur.executemany(
            """insert into players (id, name, search_name, team_id, team, primary_pos, positions, hitter, on_il, mlb_status, level, stats)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
               on conflict (id) do update set name = excluded.name, search_name = excluded.search_name, team_id = excluded.team_id,
                 team = excluded.team, primary_pos = excluded.primary_pos, positions = excluded.positions, hitter = excluded.hitter,
                 il_ended_on = case when players.on_il and not excluded.on_il then _today() else players.il_ended_on end,
                 on_il = excluded.on_il, mlb_status = excluded.mlb_status, level = excluded.level, stats = excluded.stats, updated_at = now()
               where (players.name, players.team_id, players.team, players.primary_pos, players.positions, players.hitter, players.on_il,
                      players.mlb_status, players.level, players.stats)
                 is distinct from (excluded.name, excluded.team_id, excluded.team, excluded.primary_pos, excluded.positions, excluded.hitter,
                      excluded.on_il, excluded.mlb_status, excluded.level, excluded.stats)""", batch)
    return f"{len(batch)} players, {sum(b[8] for b in batch)} on the injured list"


# ---------- games and box scores ----------

def refresh_games(conn, start: date, end: date) -> int:
    games = {}
    for g in mlb.schedule(str(start), str(end)):
        # A postponed game is listed twice under one id; keep the entry for when it's really played.
        if g["pk"] not in games or g["detail"] != "Postponed":
            games[g["pk"]] = g
    with conn.transaction(), conn.cursor() as cur:
        cur.executemany(
            """insert into mlb_games (pk, day, start_at, state, detail, home_team, away_team) values (%s, %s, %s, %s, %s, %s, %s)
               on conflict (pk) do update set day = excluded.day, start_at = excluded.start_at, state = excluded.state,
                 detail = excluded.detail, home_team = excluded.home_team, away_team = excluded.away_team,
                 lines_final = mlb_games.lines_final and excluded.state = 'Final'  -- a game called over too soon is read again
               where (mlb_games.day, mlb_games.start_at, mlb_games.state, mlb_games.detail)
                 is distinct from (excluded.day, excluded.start_at, excluded.state, excluded.detail)""",
            [(g["pk"], g["date"], None if g["tbd"] else g["start"], g["state"], g["detail"], g["home"], g["away"]) for g in games.values()])
    return len(games)


def refresh_lines(conn, recheck: bool) -> tuple[int, int]:
    """Save box scores of games in progress and just finished; with recheck, also the last week's (scoring changes).

    Returns how many were saved and how many games MLB wouldn't answer for. Those keep the numbers they had, and the rest carry on:
    one bad game must not hold up everyone's scores.
    """
    games = conn.execute(
        """select pk, day, state from mlb_games where coalesce(detail, '') not in ('Postponed', 'Cancelled')
           and (state = 'Live' or (state = 'Final' and (not lines_final or (%s and day >= %s))))""",
        (recheck, today() - timedelta(days=CORRECTION_DAYS))).fetchall()
    have = dict(conn.execute("select game_pk, count(*) from player_lines where game_pk = any(%s) group by 1", ([g[0] for g in games],)).fetchall())

    def read(game):
        pk, _, state = game
        try:
            box = mlb.boxscore(pk)
        except (mlb.MlbError, KeyError, TypeError, AttributeError):  # no answer, or one that isn't a box score
            return None
        # A finished game with nobody in it, or one that has lost most of its players, is a bad answer and not a score.
        return None if len(box) < have.get(pk, 2 if state == "Final" else 0) / 2 else box

    with ThreadPoolExecutor(8) as pool:
        got = [(pk, day, state == "Final", box) for (pk, day, state), box in zip(games, pool.map(read, games))]
    good = [g for g in got if g[3] is not None]
    if games and not good:
        raise mlb.MlbError(f"MLB sent none of {len(games)} box scores")
    save_lines(conn, good)
    return len(good), len(got) - len(good)


def save_lines(conn, boxes: list[tuple]) -> None:
    raw = lambda x: Jsonb({k: v for k, v in x.items() if v}) if x else None
    with conn.transaction(), conn.cursor() as cur:
        pks = [b[0] for b in boxes]
        cur.execute("delete from player_lines where game_pk = any(%s)", (pks,))
        cur.executemany("insert into player_lines (game_pk, player_id, day, bat, pit) values (%s, %s, %s, %s, %s)",
                        [(pk, p["id"], day, raw(p["bat"]), raw(p["pit"])) for pk, day, _, box in boxes for p in box])
        cur.execute("update mlb_games set lines_final = true where pk = any(%s)", ([b[0] for b in boxes if b[2]],))


# ---------- scoring ----------

def team_totals(conn, start: date, end: date) -> dict[int, Counter]:
    """Each team's raw totals from its active players, day by day, using the lineup in force that day.

    Hitting slots count hitting and pitching slots count pitching (a catcher who mops up an inning doesn't touch
    your ERA). Only a true two-way player (MLB lists him as 'TWP') counts for both, from whichever slot he's in.
    """
    out = defaultdict(list)
    for team, bat, pit in conn.execute(
            """with used as materialized (      -- which saved lineup each team is on, each day
                 select f.id as team, d::date as day, (select max(x.day) from lineup_days x where x.franchise_id = f.id and x.day <= d) as saved
                 from generate_series(%s::date, %s::date, '1 day') d cross join franchises f where f.active),
               active as materialized (
                 select u.team, u.day, s.player_id, p.primary_pos = 'TWP' as both_ways, s.slot in ('SP', 'RP', 'P') as pitching
                 from used u join lineup_spots s on s.franchise_id = u.team and s.day = u.saved and s.slot not in ('BN', 'IL')
                 join players p on p.id = s.player_id)
               select a.team, case when a.both_ways or not a.pitching then l.bat end, case when a.both_ways or a.pitching then l.pit end
               from active a join player_lines l on l.day = a.day and l.player_id = a.player_id""", (start, end)):
        out[team] += [x for x in (bat, pit) if x]
    return {team: add_up(lines) for team, lines in out.items()}


def rank(records: dict[int, list[int]], games: list[tuple]) -> list[int]:
    """Standings order: category winning percentage, then record among the tied teams, then most wins."""
    pct = lambda r: Fraction(2 * r[0] + r[2], 2 * sum(r)) if sum(r) else Fraction(0)
    groups = defaultdict(list)
    for team, r in records.items():
        groups[pct(r)].append(team)
    order = []
    for p in sorted(groups, reverse=True):
        tied = groups[p]
        among = {t: [0, 0, 0] for t in tied}
        for home, away, w, l, t in games:
            if home in among and away in among:
                for team, res in ((home, (w, l, t)), (away, (l, w, t))):
                    among[team] = [a + b for a, b in zip(among[team], res)]
        order += sorted(tied, key=lambda t: (-pct(among[t]), -records[t][0], t))
    return order


def score(conn, year: int, now: date | None = None) -> str:
    now = now or today()
    periods = conn.execute("select period, start_date, end_date, is_playoffs from own_periods where year = %s order by 1", (year,)).fetchall()
    if not periods:
        return "no schedule yet"
    with conn.transaction():
        bracket_from = conn.execute("select min(period) from own_matchups where year = %s and stage <> 'regular'", (year,)).fetchone()[0]
        for i, (period, start, end, _) in enumerate(periods):
            if start > now:
                break
            games = conn.execute("select id, stage, home_id, away_id, status from own_matchups where year = %s and period = %s", (year, period)).fetchall()
            later = conn.execute("select 1 from own_matchups where year = %s and period > %s and stage <> 'regular' limit 1", (year, period)).fetchone()
            done = all(g[4] == "final" for g in games)
            # Once the next playoff round is set, or a week after the games, results stand.
            if done and (not games or later or end < now - timedelta(days=CORRECTION_DAYS)):
                continue
            unfinished = conn.execute(
                """select 1 from mlb_games where day between %s and %s and state <> 'Final'
                   and coalesce(detail, '') not in ('Postponed', 'Cancelled') and day >= %s limit 1""", (start, end, now - timedelta(days=2))).fetchone()
            unsaved = conn.execute("""select 1 from mlb_games where day between %s and %s and state = 'Final' and not lines_final
                   and coalesce(detail, '') not in ('Postponed', 'Cancelled') limit 1""", (start, end)).fetchone()
            final = end < now and not unfinished and not unsaved
            raw = team_totals(conn, start, end)
            for mid, stage, home, away, _ in games:
                h, a = raw.get(home, Counter()), raw.get(away, Counter())
                ch, ca = categories(h), categories(a)
                w, l, t = compare(ch, ca, shortfalls(h), shortfalls(a)) if final else compare(ch, ca)
                winner = None
                if final:
                    winner = home if w > l else away if l > w else None
                    if winner is None and stage != "regular":  # a tied playoff matchup goes to the higher seed
                        winner = conn.execute("""select franchise_id from own_standings where year = %s and franchise_id in (%s, %s)
                                                 order by playoff_seed limit 1""", (year, home, away)).fetchone()[0]
                show = lambda c: Jsonb({k: round(float(v), 6) for k, v in c.items() if v is not None})
                conn.execute("""update own_matchups set home_w = %s, home_l = %s, home_t = %s, home_stats = %s, away_stats = %s,
                                  winner_id = %s, status = %s where id = %s""",
                             (w, l, t, show(ch), show(ca), winner, "final" if final else "live", mid))
        standings(conn, year, periods, now)
        conn.execute("select _publish()")
    return f"scored through {now}" + (" (playoffs)" if bracket_from else "")


def standings(conn, year: int, periods: list[tuple], now: date) -> None:
    teams = [r[0] for r in conn.execute("select id from franchises where active")]
    reg = conn.execute("""select home_id, away_id, home_w, home_l, home_t from own_matchups
                          where year = %s and stage = 'regular' and status = 'final'""", (year,)).fetchall()
    left = conn.execute("select 1 from own_matchups where year = %s and stage = 'regular' and status <> 'final' limit 1", (year,)).fetchone()
    records = {t: [0, 0, 0] for t in teams}
    for home, away, w, l, t in reg:
        for team, res in ((home, (w, l, t)), (away, (l, w, t))):
            records[team] = [a + b for a, b in zip(records[team], res)]
    order = rank(records, reg)
    playoffs = conn.execute("select period, stage, home_id, away_id, winner_id from own_matchups where year = %s and stage <> 'regular' order by period, id",
                            (year,)).fetchall()
    rounds = [p[0] for p in periods if p[3]]
    if not left and not playoffs and len(rounds) == 2:
        for hi, lo in ((0, 3), (1, 2)):
            conn.execute("insert into own_matchups (year, period, stage, home_id, away_id) values (%s, %s, 'semifinal', %s, %s)",
                         (year, rounds[0], order[hi], order[lo]))
    seeds = {t: i for i, t in enumerate(order[:4], 1)} if not left else {}
    semis, final = [p for p in playoffs if p[1] == "semifinal"], [p for p in playoffs if p[1] == "final"]
    if len(semis) == 2 and all(s[4] for s in semis) and not final:
        home, away = sorted((s[4] for s in semis), key=seeds.get)
        conn.execute("insert into own_matchups (year, period, stage, home_id, away_id) values (%s, %s, 'final', %s, %s)", (year, rounds[1], home, away))
    finish = {t: "semifinal" for t in seeds} if semis else {}
    if final and final[0][4]:
        for t in final[0][2:4]:
            finish[t] = "champion" if t == final[0][4] else "runner_up"
    raw = team_totals(conn, periods[0][1], min(now, periods[-1][2]))
    conn.execute("delete from own_standings where year = %s", (year,))
    with conn.cursor() as cur:
        cur.executemany(
            """insert into own_standings (year, franchise_id, place, wins, losses, ties, playoff_seed, finish, stats)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            [(year, t, i, *records[t], seeds.get(t), finish.get(t),
              Jsonb({k: round(float(v), 6) for k, v in categories(raw.get(t, Counter())).items() if v is not None}))
             for i, t in enumerate(order, 1)])


# ---------- running it ----------

def one_pass(players: bool, games_all: bool, recheck: bool) -> str:
    started = datetime.now().astimezone()
    with db_connect() as conn:
        conn.autocommit = True
        if not conn.execute("select pg_try_advisory_lock(727002)").fetchone()[0]:
            return "another scoring run is active; skipped"
        try:
            year = conn.execute("select year from league_config").fetchone()[0]
            notes = [refresh_players(conn, year)] if players else []
            now = today()
            span = (date(year, 3, 1), date(year, 11, 15)) if games_all else (now - timedelta(days=1), now + timedelta(days=1))
            notes.append(f"{refresh_games(conn, *span)} games")
            saved, missing = refresh_lines(conn, recheck)
            notes += [f"{saved} box scores" + (f" ({missing} missing)" if missing else ""), score(conn, year)]
            conn.execute("""insert into sync_status (dataset, last_attempt, last_success, ok, message) values ('mlb_boxes', %(t)s, case when %(n)s = 0 then %(t)s end, %(n)s = 0, %(n)s::text)
                            on conflict (dataset) do update set last_attempt = excluded.last_attempt, ok = excluded.ok, message = excluded.message,
                              last_success = coalesce(excluded.last_success, sync_status.last_success)""", {"t": started, "n": missing})
            ok, message = True, ", ".join(notes)
        except Exception as e:
            ok, message = False, f"{type(e).__name__}: {e}"[:500]
            if conn.closed:
                raise
        conn.execute("""insert into sync_status (dataset, last_attempt, last_success, ok, message)
                        values ('own_scoring', %(t)s, case when %(ok)s then %(t)s end, %(ok)s, %(m)s)
                        on conflict (dataset) do update set last_attempt = excluded.last_attempt, ok = excluded.ok, message = excluded.message,
                          last_success = coalesce(excluded.last_success, sync_status.last_success)""", {"t": started, "ok": ok, "m": message})
    if not ok:
        raise RuntimeError(message)
    return message


def games_soon() -> bool:
    """A game is on, or starts within 20 minutes."""
    with db_connect() as conn:
        return conn.execute("""select exists (select 1 from mlb_games where day between %s and %s and coalesce(detail, '') not in ('Postponed', 'Cancelled')
            and (state = 'Live' or (state = 'Final' and not lines_final) or (state = 'Preview' and start_at between now() - interval '6 hours'
                 and now() + interval '20 minutes')))""", (today() - timedelta(days=1), today())).fetchone()[0]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-players", action="store_true")
    ap.add_argument("--loop", type=int, metavar="MINUTES", default=0)
    args = ap.parse_args()
    with db_connect() as conn:
        if not conn.execute("select to_regclass('public.league_config') is not null").fetchone()[0]:
            print("The league tables aren't in this database yet (scripts/db_migrate.py). Nothing to do.")
            return 0
    began, failures = time.monotonic(), 0
    full = began
    try:
        print(one_pass(not args.no_players, True, True), flush=True)
    except Exception as e:
        if not args.loop or not games_soon():
            raise
        failures = 1  # with games on, keep trying for ten minutes before giving up
        print("✗", e, flush=True)
    while time.monotonic() - began < args.loop * 60 and games_soon():
        time.sleep(60)
        try:
            hourly = time.monotonic() - full > 3600  # injured list, positions, rainouts, scoring changes
            if hourly:
                full = time.monotonic()
            print(datetime.now(CENTRAL).strftime("%H:%M"), one_pass(hourly, hourly, hourly), flush=True)
            failures = 0
        except Exception as e:  # one bad minute shouldn't end the night; ten in a row should
            failures += 1
            print("✗", e, flush=True)
            if failures >= 10:
                return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
