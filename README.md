# League of Dreams

The website for the League of Dreams fantasy baseball league (est. 2007): live scores, standings, schedule,
team pages with rosters, 20 years of history and records, news, and the league rules.

## How it fits together

```
 Google Sheet (2007–2025 history) ──import_history.py──┐
                                                        ├──► Supabase database ◄── website reads (Vercel)
 Fantrax (2019–now) ──sync_fantrax.py, every 5 min ─────┘          ▲
                      (GitHub Actions)                              └── commissioner edits (news, rules, awards, corrections)
```

| Piece | What it is | Where it lives | Cost |
|---|---|---|---|
| **Website** | Next.js app in `src/` | **Vercel** (rebuilds itself on every push to GitHub) | Free (Hobby plan) |
| **Database + login** | Postgres with row-level security; email sign-in links | **Supabase** project `league-of-dreams` | Free |
| **Fantrax sync** | `scripts/sync_fantrax.py`, run on a timer | **GitHub Actions** (`.github/workflows/sync.yml`) | Free (public repo) |
| **History import** | `scripts/import_history.py`, run by hand | Your computer | Free |

The website only ever reads the database; it never talks to Fantrax. If Fantrax is down or changes, the site keeps
showing the last good data with a warning, and "Updated … ago" times show how fresh everything is.

## Accounts and settings

| Account | Used for | Settings that matter |
|---|---|---|
| **GitHub** (`charlesfishermuir-dev`) | Code, scheduled sync | Repo → Settings → Secrets and variables → Actions: `FANTRAX_COOKIE`, `FANTRAX_LEAGUE_ID`, `SUPABASE_DB_URL` |
| **Supabase** (sign in with GitHub) | Database, commissioner login | Authentication → URL Configuration: **Site URL** = the live site; **Redirect URLs** include `https://<site>/auth/callback` and `http://localhost:3000/auth/callback`. Authentication → Emails → **Magic Link** template (see below). Authentication → Sign In / Providers: **new user sign-ups off** |
| **Vercel** (sign in with GitHub) | Hosting | Project → Settings → Environment Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| **Fantrax** | Source of live data | Your login cookie (`FX_RM`) powers the sync |

**Magic Link email template** (Supabase → Authentication → Emails → Magic Link), so sign-in links work in any
browser, including a phone's mail app:

```html
<h2>League of Dreams</h2>
<p>Your sign-in code:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
<p>Type it on the page where you asked to sign in.</p>
<p>Or <a href="{{ .ConfirmationURL }}">sign in with this link</a> instead.</p>
<p>The code and the link work once, for one hour. If you didn't ask to sign in, ignore this email.</p>
```

## Secrets

All passwords and keys live in `.env` on your computer (git ignores it) and in GitHub/Vercel settings.
`.env.example` lists the names with no values. **Never commit `.env` or paste its contents anywhere.**

| Name | What it is | Needed by |
|---|---|---|
| `FANTRAX_COOKIE` | `FX_RM=…` cookie from a logged-in fantrax.com request | sync (your computer, GitHub) |
| `FANTRAX_LEAGUE_ID` | `9g1kc613mg6tvuzu` (changes each season, see below) | sync |
| `SUPABASE_DB_URL` | Database connection string (Session pooler) with the database password | scripts, GitHub |
| `SUPABASE_SECRET_KEY` | `sb_secret_…`, full access | `scripts/admins.py` only (your computer) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public, read-only by design | website (your computer, Vercel) |

## Everyday tasks

Run these in Terminal from the project folder (`cd ~/league-of-dreams`).

### Commissioner tools

Sign in at **/login** (or the "Commissioner" link in the footer). You'll get an emailed sign-in link; there's no
password. From the dashboard you can post news, edit the rules (every version is kept and can be restored), add
awards, and correct records (corrections survive every import and sync, and can be undone).

Add or remove co-commissioners:

```sh
.venv/bin/python scripts/admins.py list
.venv/bin/python scripts/admins.py add someone@example.com
.venv/bin/python scripts/admins.py remove someone@example.com
```

### When the Fantrax cookie expires

The site shows "⚠ Fantrax sync is failing", the admin dashboard says "login cookie has expired", and GitHub
emails you that the workflow failed. To fix:

1. Log in at fantrax.com in Chrome, open your league, press **⌥⌘I** → **Network**, reload, filter for `req`.
2. Click a `req?leagueId=…` row → **Request Headers** → `cookie:`. Find the part that starts `FX_RM=` and copy it
   up to (not including) the next `;`.
3. Put it in `.env` as `FANTRAX_COOKIE=FX_RM=…`, then update the GitHub secret:
   `gh secret set FANTRAX_COOKIE --body "$(grep ^FANTRAX_COOKIE= .env | cut -d= -f2-)"`
4. On GitHub: **Actions → Fantrax sync → Run workflow** to sync right away.

### New season

Fantrax gives each season a new league ID. When the new season's league exists on Fantrax:

1. Update `FANTRAX_LEAGUE_ID` in `.env` and on GitHub (`gh secret set FANTRAX_LEAGUE_ID`).
2. Run the sync once by hand. The finished season stays in the database as history.
3. If a team renamed and the sync can't match it, see "Team can't be matched" below.

### Re-import history after fixing the Google Sheet

```sh
.venv/bin/python scripts/import_history.py --check   # just report problems
.venv/bin/python scripts/import_history.py           # report, then import
```

The import reads the sheet's **Seasons**, **Playoffs** and **Champions & Runner Ups** tabs.
The sheet's link sharing must stay on ("Anyone with the link can view").
Each team-season is matched to a franchise by **manager and year** using `data/franchises.json`.
If a new manager joins, or someone takes over a team, add them there.

The Leaderboards tab is **not** imported. The site calculates leaderboards from the season results.

**Corrections.** `data/corrections.json` lists fixes to the sheet's data, each with the reason: two mistyped records,
one misspelled team name, and category totals for 2019–2025 that differ from Fantrax (the official record for those
years). The import applies them every time, so the sheet itself doesn't have to change. Each fix only applies while
the sheet still has the old value. If you fix the sheet, the import says that correction can be deleted.

### Sync from Fantrax by hand

```sh
.venv/bin/python scripts/sync_fantrax.py                  # current season: standings, matchups, rosters, transactions, trades
.venv/bin/python scripts/sync_fantrax.py --backfill       # also every past Fantrax season (run once, or after fixing data)
.venv/bin/python scripts/sync_fantrax.py --replay-week 12 # TEST: show the current season as if week 12 were live
```

Run the plain command afterwards to undo a replay.

- **Fantrax 2018 is skipped.** That Fantrax league doesn't match the real 2018 results, so the sheet is the record.
- **2020** was an all-play season; the site counts it as one normal season in all-time totals and leaves it out of
  single-season records. The explanation is on the History page.
- **Team can't be matched** to a franchise (e.g. two teams renamed in the same off-season): add
  `"<fantrax team id>": "<franchise slug>"` to `fantrax_team_overrides` in `data/franchises.json`.

### Running the league here instead of on Fantrax

The site can run the whole league: rosters, daily lineups, pickups, trades, keepers, the draft and live scoring from
MLB's public stats feed. Until you press **Switch over**, it's in trial mode: Fantrax stays in charge and the public pages don't use it.

**Turn it on (once)**

1. `.venv/bin/python scripts/db_migrate.py` adds the new tables. Existing data isn't changed.
2. `.venv/bin/python scripts/live.py` loads players and games from MLB.
3. `.venv/bin/python scripts/import_rosters.py --check`, then again without `--check`, copies rosters and future picks from Fantrax.
4. `.venv/bin/python scripts/admins.py manager-add someone@example.com kame` for each manager (team slugs are in `data/franchises.json`).
5. In **Commissioner → Run the league**: create the schedule and open what you want people to try.

**Sign-in emails.** Supabase's built-in email only sends a few messages an hour, too few for 12 managers. Before inviting
everyone, connect an email service under Supabase → Authentication → Emails → SMTP Settings.

**Trial, then the real thing.** Let people try lineups, pickups and trades. Then erase the trial and copy Fantrax again with
`.venv/bin/python scripts/import_rosters.py --start-over`, run `scripts/live.py`, and press **Switch over**. Do keepers and the draft *after*
switching: draft picks appear on the public draft page as they're made.

Switch day, in order (practiced from start to finish on a private copy, December 31, 2026):

1. Run the backup: `gh workflow run backup.yml`, and wait for it to finish.
2. `.venv/bin/python scripts/sync_fantrax.py`, then `.venv/bin/python scripts/live.py`.
3. `.venv/bin/python scripts/import_rosters.py --check`. Anyone it can't match has to be sorted out first.
4. `.venv/bin/python scripts/import_rosters.py --start-over`. This erases every trial pickup, trade and **saved keeper list**. The schedule stays.
5. `.venv/bin/python scripts/live.py --no-players`, then **Switch over** on Run the league.
6. Tell the managers to save their keepers. Then keepers final, then the draft.

It has to happen before keepers are final and before the draft. The public front page moves to the new season two weeks before Opening Day by itself.
Leave the Fantrax update job (`sync.yml`) alone afterwards: it sees the league runs here and does nothing. Injured-list spots are only checked from
Opening Day, so a team with healthy players there has to move them, and maybe drop someone, before its first lineup change.

**How it works**

- Every rule (locks, roster limits, 7 pickups a week, trade approval, draft clock) is enforced in the database: `supabase/migrations/0013_own_league.sql`.
- `.github/workflows/scoring.yml` runs `scripts/live.py`. While games are on it stays running and rescores every minute.
- If MLB won't answer for one game, that game keeps its last numbers and the others carry on (`sync_status`, `mlb_boxes`). If the whole feed is down, every score
  stays as it was. Pages say "Scores are behind" once a game has been on for 6 minutes without an update, worked out on the visitor's own device (`src/lib/fresh.ts`).
- **Alarm.** In season `watchdog.yml` checks every 15 minutes that scores are current, the main pages open and MLB's feed answers. If not, its run fails and GitHub
  emails the commissioner: once per problem, then every three hours while it lasts. It runs on GitHub, so it can't warn about GitHub itself being down.
- Official scoring changes count for 7 days after a game. Once a playoff round is set, earlier results stand.
- Position eligibility: 20 games last season or 10 this season; pitchers 5 or 3 (starts for SP, relief for RP). The commissioner can add positions.
- When a drafter's time runs out, the next team is up (`0020_missed_picks.sql`). Nobody is picked for anyone; a queue is only the manager's own list. The team that missed can
  still make its pick at any time while the draft is on. After the last turn the draft stays open for missed picks until they're in or the commissioner ends it.
- Anything the commissioner forces is written in a log every manager can see.
- **Private plans** (`0025_private_plans.sql`). A lineup is public from its day on; before that only its team can read it. An offer can be read only by its two teams, and by the
  commissioner once both have agreed. A keeper list can be read only by its team until keepers are final. Draft queues are always the team's own. A finished trade loses its message.
  The database enforces this for everyone using the site. Whoever owns the Supabase account can still open the tables there, and backups hold them.
- **Loopholes closed** (`0026_close_loopholes.sql`, January 2027): more than 26 healthy players by saving tomorrow first; picking up released players before the draft;
  healthy players in IL slots at the draft; team names with invisible letters.
- **Start the next season** on Run the league (`0021_new_season.sql`) moves `league_config.year` on. It works from eight days after the championship week. Everything is kept by year,
  so the finished season isn't touched. It can be pressed before or after the lottery. The public pages stay on the finished season until two weeks before the new Opening Day.
  The Draft pages' results for the finished season are separate: run `scripts/draft_values.py`.
- After the switch-over, every finished trade, pickup and drop posts itself in the chat's #moves channel (`0017_chat_moves.sql`). Offers, refusals and vetoes
  never do. Only trades add to the unread number. Archiving the channel turns the posts off. The database change has to go in before the site that shows it.
- Every weekly matchup has its own chat under the score and in Chat (`0018_chat_threads.sql`). It's made when someone first posts, every manager can read
  and post in all of them, and it stays after the week ends. Your own matchup's thread, and any you've posted in, add to your unread number.
- The draft room shows the #draft channel beside the picks, or folded under the pick order on a phone. If it's renamed, the first channel with "draft" in its
  name is used, then the first open one.
- Any manager can post a poll in the chat (`0019_chat_polls.sql`): one say per team, everyone sees who picked what, and it can't be changed once posted.
  It closes at the time chosen, or when its author or the commissioner closes it.

**Checked against Fantrax (2026).** All 135 matchup scores are the same. Player by player and day by day, all 409,446 numbers match. 17 of 3,240 weekly category
totals differ, in 10 team-weeks, each by about one scoring decision: Fantrax's daily numbers agree with ours now, but its weekly totals weren't redone. None changed a category's winner.

**Tests.** `tests/test_league_rules.py` tries every rule, and `tests/replay_2026.py` replays all of 2026 through the database and compares it with
Fantrax. Both need a throwaway local Postgres. `scripts/backtest.py` checks scoring alone (`scripts/backtest_fetch.py lineups` and `boxes` download its data).

**Dress rehearsal** (`tests/rehearsal/`). Plays a real season again on a private copy, never touching the real league:

1. `private_copy.py postgresql://postgres@127.0.0.1:PORT season` copies the league to a local Postgres, without emails or chat.
2. `season.py postgresql://postgres@127.0.0.1:PORT/season` plays all of 2026 as twelve managers and a commissioner (about two minutes) and
   compares every matchup with what really happened. Add a day (`2026-08-18`) or `draft` to stop there.
3. `node time_machine.mjs 54340` answers like MLB's feed at any past minute, and `evening.py` runs the real scoring script through that night.
   `outage.py` breaks the feed in the middle of a night instead: down, silent, nonsense, one game failing, one game empty.
4. To see the site itself that night, build and start it with `NODE_OPTIONS="--require ./tests/rehearsal/then.cjs"`, `REHEARSAL_NOW` and
   `REHEARSAL_MLB`, pointed at a local PostgREST.

### Weekly recaps

When a week's games are all final, Commissioner → News offers a written-up recap (`src/lib/recap.ts`): results, standings, best in each stat, records
and streaks, all as of that week. It's worked out each time it's opened, so it includes stat corrections, and nothing is stored or public until the
commissioner saves or publishes it. A saved one is an ordinary post whose address, `recap-2027-week-5`, says which week it covers. The overview says
when a new one is ready, for ten days or until it's saved.

### Who's up, and MLB.TV

My Team and the matchup pages show who's at bat, on deck and pitching (`src/lib/up.ts`, `/api/up`, `src/components/watch`), from MLB's schedule feed,
asked every 15 seconds while games are on. Watch buttons open `mlb.com/tv/g{game}`, which MLB's own app also answers to. MLB doesn't let its player be
shown inside another site, so "Follow my players" opens it in its own window and moves that window. It goes to a hitter first, then a pitcher, then whoever
is on deck, and waits 45 seconds after an at-bat because the picture runs behind the numbers. Whether someone has MLB.TV is kept on their device only.

### Playoff odds and matchup chances

`/standings/odds` plays the rest of the season out 4,000 times (`src/lib/odds.ts`): each team is as good as its own weeks so far say, with the ups and
downs of real weeks from past seasons. During a week, a matchup page shows each side's chance to win from where the score stands and what's left to
play, and My Team says yours. Nothing is stored. `node --env-file=.env scripts/odds_check.ts` replays every season with weekly results and shows how
often the odds were right (after the 2027-01 fix: said about 90%, happened 90%; said about 97%, happened 97%). What isn't known about a team moves
together across categories (`shapes`) and teams change a little during a season (`DRIFT`, chosen by that replay). They don't know about trades, injuries or the weekly minimums.

### On a phone's home screen

`src/app/manifest.ts` lets the site open full screen from a home screen icon. On an iPhone that has its own sign-in and email links open Safari
instead, so managers type the code there. That only works while the Magic Link email template shows `{{ .Token }}` (see Accounts and settings).

### Trade block and trade report card

The trade block is on the managers' Trades page: tables `trade_block` and `trade_wants`, saved with `set_trade_block`. A player who's dropped or
traded comes off by himself. `/news/trades` is public and scores every trade of the season (`src/lib/report.ts`): what each side's players did in the
majors while on that team, in category wins beyond a free pickup, the rankings' measure. A used pick counts as the player taken with it. For 2026 the
days come from `data/trades_2026.json` (`scripts/season_trades.py`, from the daily lineups, because Fantrax's list of moves has gaps); from 2027 they
come from our own lineups. What a pickup is worth is in `data/yardstick.json`, made by `scripts/yardstick.ts` after a season ends.

### Weekly backup

Every Monday morning `.github/workflows/backup.yml` saves the whole league (rosters, picks, schedule, history, chat and its pictures, sign-in addresses) to a
separate **private** repository, `league-of-dreams-backups`. Each week is one entry in its history. This repository is public, so copies never go here.
If a backup fails or goes missing for nine days, GitHub emails the commissioner. To take one now: **Actions → Weekly backup → Run workflow**.

- `scripts/backup.py save FOLDER` takes a copy by hand. It only reads the database.
- `tests/test_backup.py FOLDER postgresql://postgres@127.0.0.1:PORT` restores a copy into a throwaway local database and compares every row.
- **Bring back one thing** (a deleted player, a lost lineup): find it in that week's `league/tables/*.csv` and put it back by hand.
- **Bring back everything**: make a new Supabase project, turn on its `pg_cron` extension, then `scripts/backup.py restore FOLDER DATABASE`. Point
  `.env`, the GitHub secret and Vercel at the new project, and run `scripts/backup.py logins FOLDER`,
  then `scripts/backup.py pictures FOLDER`. A restore refuses any database that isn't empty.
- **Chat pictures** need the GitHub secret `SUPABASE_SECRET_KEY`: a Supabase secret key of its own, named for the backup, so it can be cancelled
  alone. Without it everything else is still saved, and the run fails as soon as there's a picture it couldn't copy. A picture deleted in chat
  leaves the newest copy but stays in earlier weeks.
- **Not included:** Supabase's own settings (the league Gmail, the sign-in email's wording).

### The scheduled sync stopped

GitHub pauses scheduled workflows in a public repo after **60 days with no commits**. If live scores stop updating
(the site shows "⚠ Live scores may be behind"), go to **Actions → Fantrax sync** on GitHub and click
**Enable workflow**. Any commit to the repo also resets the 60-day clock.

### Apply database changes

```sh
.venv/bin/python scripts/db_migrate.py
```

### Run the website on your computer

```sh
npm run build && npm start      # then open http://localhost:3000
```

## Setting it up from scratch

Only needed on a new computer or if the project is ever rebuilt.

1. Install Node.js (LTS) and Python 3.12+. Clone the repo.
2. `npm install` and `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
3. Copy `.env.example` to `.env` and fill in the values (see **Secrets**).
4. `.venv/bin/python scripts/db_migrate.py` (creates the tables)
5. `.venv/bin/python scripts/import_history.py` then `.venv/bin/python scripts/sync_fantrax.py --backfill`
6. `.venv/bin/python scripts/admins.py add <your email>`
7. Connect the GitHub repo to Vercel, add the two `NEXT_PUBLIC_…` variables, and set the Supabase URL
   settings and email template above.

## Baseball Savant

Each player's page and `/players/savant` show Baseball Savant's numbers: actual against expected, where each skill ranks, and a pitcher's pitches.
They come from the download files on baseballsavant.mlb.com (`src/lib/savant-data.ts`), kept for three hours and never saved. Reading them is in
`src/lib/savant.ts` (`node --test tests/savant.test.ts`). If Savant is down or changes a file, that section disappears and the rest of the page still works.
Pickups and Trades show each player's expected OPS or ERA in a line on his card (`loadExpected`), and Pickups can sort by it.
Before a season's first games they show last season, with the year. How well expected numbers called the next season, quoted on the page, comes from
`.venv/bin/python scripts/savant_check.py`.

## Player rankings

`/players/rankings` rates every big leaguer for this league. The math is in `src/lib/rankings.ts` (`node --test tests/rankings.test.ts`), and
this season's ratings follow the stats on their own. The forecast is `data/outlook.json`. Remake it once a year when the season is over:
run `scripts/draft_values.py`, change `LAST` in `scripts/outlook.ts` to that year, then run `node scripts/outlook.ts`.
`node scripts/outlook.ts --test` shows how well it would have called past seasons.

Prospects are `data/prospects.json`. In the same yearly round, change `LAST` in `scripts/minors_fetch.py`, run it (it reads MLB's minor league
stats, about a minute), then `node scripts/prospects.ts`. Add `--test` to see how it would have called past prospects.
