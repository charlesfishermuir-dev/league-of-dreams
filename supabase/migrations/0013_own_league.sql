-- Running the league ourselves instead of on Fantrax: players, rosters, daily
-- lineups, claims, trades, keepers, the live draft and scoring.
--
-- Every league rule is enforced here, in the database, so nobody can get
-- around one through the website. People only ever call the functions marked
-- "public API" at the end; they have no direct write access to these tables.
-- Until league_config.live is switched on, nothing here touches the tables
-- the public pages read (matchups, team_seasons, rosters, ...).

create table league_config (
  id               boolean primary key default true check (id),
  year             int not null,                      -- the season being run here
  visible          boolean not null default false,    -- show My Team, Players, ... in the menu
  live             boolean not null default false,    -- our scoring feeds the public pages (Fantrax is off)
  lineups_open     boolean not null default false,
  claims_open      boolean not null default false,
  trades_open      boolean not null default false,
  trade_deadline   timestamptz,
  keeper_deadline  timestamptz,
  keepers_final    boolean not null default false,
  max_keepers      int not null default 21,
  max_roster       int not null default 26,           -- not counting players in IL slots
  max_injured      int not null default 10,
  max_weekly_claims int not null default 7            -- Monday to Sunday, Central time
);
insert into league_config (year) values (2027);

-- Team logos kept on this site (public/logos), so they don't depend on Fantrax's server.
alter table franchises add column logo_url text;
update franchises f set logo_url = v.url from (values ('dawgs', '/logos/dawgs.webp'), ('gizzle', '/logos/gizzle.webp'), ('gorillas', '/logos/gorillas.jpg'), ('hitmen', '/logos/hitmen.jpg'), ('hustlers', '/logos/hustlers.jpg'), ('kame', '/logos/kame.jpg'), ('legends', '/logos/legends.jpg'), ('mongers', '/logos/mongers.webp'), ('pineapples', '/logos/pineapples.webp'), ('steamers', '/logos/steamers.jpg'), ('vulcans', '/logos/vulcans.webp'), ('warblers', '/logos/warblers.jpg')) v(slug, url) where f.slug = v.slug;

-- Which sign-in email runs which team. Private.
create table team_managers (
  email        text primary key check (email = lower(email)),
  franchise_id int not null references franchises(id)
);

-- Lineup slots and how many of each a team has.
create table lineup_slots (slot text primary key, sort int not null, places int);
insert into lineup_slots values ('C',1,1),('1B',2,1),('2B',3,1),('3B',4,1),('SS',5,1),('INF',6,1),('OF',7,4),('UT',8,2),
  ('SP',9,2),('RP',10,2),('P',11,3),('BN',12,null),('IL',13,10);

-- ---------- from MLB, kept fresh by scripts/live.py ----------
create table players (
  id           int primary key,                       -- MLB's player id
  name         text not null,
  search_name  text not null,                         -- lower case, no accents
  team_id      int,
  team         text,                                  -- 'CHC'; null = no MLB team
  primary_pos  text,
  positions    text[] not null default '{}',          -- fantasy eligibility
  extra_positions text[] not null default '{}',       -- added by the commissioner, kept through updates
  hitter       boolean not null default true,         -- may fill UT
  on_il        boolean not null default false,
  il_ended_on  date,
  mlb_status   text,
  level        int not null default 1,                -- 1 = MLB, 11 = AAA, ...
  stats        jsonb not null default '{}',           -- season stats, for display
  updated_at   timestamptz not null default now()
);
create index on players (search_name);

create table mlb_games (
  pk         int primary key,
  day        date not null,                           -- MLB's official date
  start_at   timestamptz,                             -- null while the time is to be decided
  state      text not null,                           -- 'Preview', 'Live', 'Final'
  detail     text,
  home_team  int not null,
  away_team  int not null,
  lines_final boolean not null default false          -- the box score was saved after the game ended
);
create index on mlb_games (day);

create table player_lines (
  game_pk    int not null references mlb_games(pk) on delete cascade,
  player_id  int not null,
  day        date not null,
  bat        jsonb,
  pit        jsonb,
  primary key (game_pk, player_id)
);
create index on player_lines (day);

-- ---------- rosters and lineups ----------
create table roster_spots (
  player_id    int primary key references players(id), -- a player is on one team at most
  franchise_id int not null references franchises(id),
  acquired_at  timestamptz not null default now(),
  how          text not null
);
create index on roster_spots (franchise_id);

-- A team's lineup is saved only on days it changes; every later day uses the last one saved.
create table lineup_days (
  franchise_id int not null references franchises(id),
  day          date not null,
  primary key (franchise_id, day)
);
create table lineup_spots (
  franchise_id int not null,
  day          date not null,
  player_id    int not null references players(id),
  slot         text not null references lineup_slots(slot),
  primary key (franchise_id, day, player_id),
  foreign key (franchise_id, day) references lineup_days(franchise_id, day) on delete cascade
);

-- ---------- trades and future draft picks ----------
create table pick_assets (
  id        serial primary key,
  year      int not null,
  round     int not null,
  origin_id int not null references franchises(id),
  owner_id  int not null references franchises(id),
  unique (year, round, origin_id)
);

create table trades (
  id           serial primary key,
  proposer_id  int not null references franchises(id),
  partner_id   int not null references franchises(id),
  status       text not null default 'proposed'
               check (status in ('proposed', 'accepted', 'rejected', 'cancelled', 'vetoed', 'done')),
  note         text,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check (proposer_id <> partner_id)
);
create table trade_items (
  id        serial primary key,
  trade_id  int not null references trades(id) on delete cascade,
  from_id   int not null references franchises(id),
  to_id     int references franchises(id),             -- null = dropped to make room
  player_id int references players(id),
  pick_id   int references pick_assets(id),
  check ((player_id is null) <> (pick_id is null)),
  check (pick_id is null or to_id is not null),
  unique (trade_id, player_id), unique (trade_id, pick_id)
);

-- ---------- keepers and the draft ----------
create table keepers (
  year         int not null,
  franchise_id int not null references franchises(id),
  player_id    int not null references players(id),
  primary key (year, player_id)
);
create table keeper_lists (                             -- a team has saved its list (even an empty one)
  year         int not null,
  franchise_id int not null references franchises(id),
  saved_at     timestamptz not null default now(),
  primary key (year, franchise_id)
);

create table draft_room (
  year           int primary key,
  status         text not null default 'setup' check (status in ('setup', 'live', 'paused', 'done')),
  current_pick   int,
  deadline_at    timestamptz,
  hours_per_pick numeric not null default 12 check (hours_per_pick > 0)
);
create table draft_queue (
  franchise_id int not null references franchises(id),
  player_id    int not null references players(id),
  rank         int not null,
  primary key (franchise_id, player_id)
);
alter table draft_picks add column player_id int references players(id);
alter table draft_picks add column skipped boolean not null default false;
alter table draft_picks add column picked_at timestamptz;

-- ---------- schedule and scores ----------
create table own_periods (
  year int not null, period int not null, label text not null,
  start_date date not null, end_date date not null, is_playoffs boolean not null default false,
  primary key (year, period)
);
create table own_matchups (
  id         serial primary key,
  year       int not null,
  period     int not null,
  stage      text not null check (stage in ('regular', 'semifinal', 'final')),
  home_id    int not null references franchises(id),
  away_id    int not null references franchises(id),
  home_w int not null default 0, home_l int not null default 0, home_t int not null default 0,
  home_stats jsonb not null default '{}', away_stats jsonb not null default '{}',
  winner_id  int references franchises(id),
  status     text not null default 'upcoming' check (status in ('final', 'live', 'upcoming')),
  foreign key (year, period) references own_periods(year, period) on delete cascade,
  unique (year, period, home_id), unique (year, period, away_id)
);
create table own_standings (
  year int not null, franchise_id int not null references franchises(id),
  place int not null, wins int not null, losses int not null, ties int not null,
  playoff_seed int, finish text, stats jsonb not null default '{}',
  primary key (year, franchise_id)
);

-- Everything the commissioner forces is written down where the whole league can see it.
create table league_log (
  id serial primary key, at timestamptz not null default now(), action text not null, detail jsonb not null default '{}'
);

-- ---------- who may read what ----------
create function my_franchise() returns int
  language sql stable security definer set search_path = public
as $$ select franchise_id from team_managers where email = lower(coalesce(auth.jwt() ->> 'email', '')) $$;

do $$
declare t text;
begin
  foreach t in array array['league_config','lineup_slots','players','mlb_games','player_lines','roster_spots','lineup_days',
      'lineup_spots','pick_assets','draft_room','own_periods','own_matchups','own_standings','league_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "public read" on %I for select using (true)', t);
  end loop;
end $$;
alter table team_managers enable row level security;
alter table trades        enable row level security;
alter table trade_items   enable row level security;
alter table keepers       enable row level security;
alter table keeper_lists  enable row level security;
alter table draft_queue   enable row level security;
create policy "admin read" on team_managers for select using (is_admin());
create policy "own trades" on trades for select
  using (status = 'done' or is_admin() or my_franchise() in (proposer_id, partner_id));
create policy "own trades" on trade_items for select using (exists (select 1 from trades t where t.id = trade_id));
create policy "own keepers" on keepers for select using (franchise_id = my_franchise() or is_admin()
  or (select keepers_final from league_config));
create policy "public read" on keeper_lists for select using (true);
create policy "own queue" on draft_queue for select using (franchise_id = my_franchise());

-- ====================================================================
-- Internal helpers
-- ====================================================================

create function _now() returns timestamptz language sql stable as $$ select now() $$;
create function _today() returns date language sql stable set search_path = public
as $$ select (_now() at time zone 'America/Chicago')::date $$;

-- The signed-in person may act for this team? Returns nothing, or stops with a plain message.
create function _must_run_team(p_team int) returns void
  language plpgsql stable security definer set search_path = public
as $$
begin
  if p_team is null or p_team is distinct from my_franchise() then
    raise exception 'You can only do this for your own team.';
  end if;
end $$;
create function _must_be_admin() returns void language plpgsql stable security definer set search_path = public
as $$ begin if not is_admin() then raise exception 'Only the commissioner can do this.'; end if; end $$;

-- One roster change at a time, league-wide: two people can't claim the same player.
create function _roster_lock() returns void language sql as $$ select pg_advisory_xact_lock(727001) $$;

-- A player locks 1 minute before his team's first game that day.
create function _locked(p_player int, p_day date) returns boolean
  language sql stable set search_path = public
as $$
  select p_day < _today() or exists (
    select 1 from players p join mlb_games g on p.team_id in (g.home_team, g.away_team)
    where p.id = p_player and g.day = p_day and coalesce(g.detail, '') not in ('Postponed', 'Cancelled')
      and (g.state in ('Live', 'Final') or g.start_at - interval '1 minute' <= _now()))
$$;
-- The first day a roster move for this player can count.
create function _move_day(p_player int) returns date language sql stable set search_path = public
as $$ select _today() + case when _locked(p_player, _today()) then 1 else 0 end $$;

create function _fits(p_slot text, p players) returns boolean language sql immutable set search_path = public
as $$
  select case p_slot
    when 'BN'  then true
    when 'IL'  then p.on_il
    when 'UT'  then p.hitter
    when 'INF' then (p.positions || p.extra_positions) && array['1B','2B','3B','SS']
    when 'P'   then (p.positions || p.extra_positions) && array['SP','RP']
    else p_slot = any (p.positions || p.extra_positions) end
$$;

create function _lineup_day(p_team int, p_day date) returns date language sql stable set search_path = public
as $$ select max(day) from lineup_days where franchise_id = p_team and day <= p_day $$;

-- Give a day its own saved lineup (a copy of the one in force) so it can be edited.
create function _open_day(p_team int, p_day date) returns void language plpgsql set search_path = public
as $$
declare prev date := _lineup_day(p_team, p_day);
begin
  if prev = p_day then return; end if;
  insert into lineup_days values (p_team, p_day);
  insert into lineup_spots select p_team, p_day, player_id, slot from lineup_spots
    where franchise_id = p_team and day = prev;
end $$;

create function _join_team(p_player int, p_team int, p_day date, p_how text, p_slot text default 'BN') returns void
  language plpgsql set search_path = public
as $$
begin
  insert into roster_spots (player_id, franchise_id, how, acquired_at) values (p_player, p_team, p_how, _now());
  perform _open_day(p_team, p_day);
  insert into lineup_spots select p_team, day, p_player, p_slot from lineup_days where franchise_id = p_team and day >= p_day
    on conflict do nothing;
end $$;
create function _leave_team(p_player int, p_team int, p_day date) returns void
  language plpgsql set search_path = public
as $$
begin
  delete from roster_spots where player_id = p_player and franchise_id = p_team;
  if not found then
    raise exception '% isn''t on that team any more.', (select name from players where id = p_player);
  end if;
  perform _open_day(p_team, p_day);
  delete from lineup_spots where franchise_id = p_team and player_id = p_player and day >= p_day;
  delete from keepers where player_id = p_player and franchise_id = p_team;
end $$;

-- Roster limits, from tomorrow on (today can briefly hold a player who was dropped after his game began).
create function _check_roster(p_team int) returns void language plpgsql stable set search_path = public
as $$
declare c league_config; d date; n int; il int;
begin
  select * into c from league_config;
  for d in select _lineup_day(p_team, _today() + 1) union select day from lineup_days where franchise_id = p_team and day > _today() loop
    select count(*) filter (where slot <> 'IL'), count(*) filter (where slot = 'IL') into n, il
      from lineup_spots where franchise_id = p_team and day = d;
    if n > c.max_roster then
      raise exception '% would have % players (the limit is %, not counting the IL). Drop someone or use an IL slot.',
        (select name from franchises where id = p_team), n, c.max_roster;
    end if;
    if il > c.max_injured then raise exception 'Only % players can be in IL slots.', c.max_injured; end if;
  end loop;
end $$;

-- A healthy player may sit in an IL slot for one day after coming off MLB's injured list; then claims and trades stop.
-- Only during the season: in winter MLB's injured list is empty.
create function _check_il(p_team int) returns void language plpgsql stable set search_path = public
as $$
declare who text;
begin
  if not exists (select 1 from own_periods where year = (select year from league_config) having min(start_date) <= _today()) then return; end if;
  select string_agg(p.name, ', ') into who from lineup_spots s join players p on p.id = s.player_id
    where s.franchise_id = p_team and s.day = _lineup_day(p_team, _today() + 1) and s.slot = 'IL'
      and not p.on_il and coalesce(p.il_ended_on, '-infinity') < _today();
  if who is not null then
    raise exception '% must leave the IL slot first (no longer on MLB''s injured list): %.',
      (select name from franchises where id = p_team), who;
  end if;
end $$;

create function _log_move(p_set text, p_type text, p_team int, p_player int, p_from int default null) returns void
  language sql set search_path = public
as $$
  insert into transactions (fantrax_set_id, year, occurred_at, type, franchise_id, from_franchise_id, player_id,
                            player_name, player_positions, player_mlb_team)
  select p_set, c.year, _now(), p_type, p_team, p_from, 'mlb:' || p.id, p.name,
         array_to_string(p.positions || p.extra_positions, ','), p.team
  from players p, league_config c where p.id = p_player
$$;
create function _new_set() returns text language sql as $$ select 'site:' || gen_random_uuid() $$;

create function _claims_this_week(p_team int) returns int language sql stable set search_path = public
as $$
  select count(*)::int from transactions where franchise_id = p_team and type = 'claim' and fantrax_set_id like 'site:%'
    and (occurred_at at time zone 'America/Chicago')::date >= date_trunc('week', _today())::date
$$;

-- When a draft pick made on this clock runs out. The clock stops from 10 pm to 7 am Central.
create function _pick_deadline(p_from timestamptz, p_hours numeric) returns timestamptz
  language plpgsql immutable set search_path = public
as $$
declare t timestamp := p_from at time zone 'America/Chicago'; left_ interval := p_hours * interval '1 hour'; stop timestamp;
begin
  loop
    if t::time < '07:00' then t := t::date + time '07:00';
    elsif t::time >= '22:00' then t := t::date + 1 + time '07:00'; end if;
    stop := t::date + time '22:00';
    if t + left_ <= stop then return (t + left_) at time zone 'America/Chicago'; end if;
    left_ := left_ - (stop - t);
    t := stop;
  end loop;
end $$;

-- Copy who owns this year's picks onto the draft board (picks already made stay as they are).
create function _sync_draft_board(p_year int) returns void language sql set search_path = public
as $$
  insert into draft_picks (year, pick, round, slot, franchise_id, origin_franchise_id)
  select a.year, (a.round - 1) * 12 + o.slot, a.round, o.slot, a.owner_id, a.origin_id
  from pick_assets a join draft_order o on o.year = a.year and o.franchise_id = a.origin_id where a.year = p_year
  on conflict (year, pick) do update set franchise_id = excluded.franchise_id, origin_franchise_id = excluded.origin_franchise_id
    where draft_picks.player is null
$$;

create function _next_pick(p_year int) returns void language plpgsql set search_path = public
as $$
declare n int;
begin
  select min(pick) into n from draft_picks where year = p_year and player is null and not skipped;
  update draft_room set current_pick = n, status = case when n is null then 'done' else status end,
    deadline_at = case when n is null then null else _pick_deadline(_now(), hours_per_pick) end where year = p_year;
end $$;

create function _make_pick(p_player int, p_drop int) returns void language plpgsql set search_path = public
as $$
declare r draft_room; d draft_picks; who text;
begin
  select * into r from draft_room where year = (select year from league_config) for update;
  if r.status is distinct from 'live' then raise exception 'The draft isn''t running right now.'; end if;
  select * into d from draft_picks where year = r.year and pick = r.current_pick;
  select name into who from players where id = p_player;
  if who is null then raise exception 'Choose a player.'; end if;
  if exists (select 1 from roster_spots where player_id = p_player) then raise exception '% is already on a team.', who; end if;
  if p_drop is not null then
    perform _leave_team(p_drop, d.franchise_id, _move_day(p_drop));
    perform _log_move(_new_set(), 'drop', d.franchise_id, p_drop);
  end if;
  perform _join_team(p_player, d.franchise_id, _move_day(p_player), 'draft');
  perform _check_roster(d.franchise_id);
  update draft_picks set player = who, player_id = p_player, picked_at = _now() where year = r.year and pick = r.current_pick;
  delete from draft_queue where player_id = p_player;
  perform _next_pick(r.year);
end $$;

-- ====================================================================
-- Public API: managers
-- ====================================================================

-- Set a day's lineup: {"<player id>": "<slot>", ...}. Players left out stay where they are.
create function set_lineup(p_team int, p_day date, p_slots jsonb) returns void
  language plpgsql security definer set search_path = public
as $$
declare k text; v text; cur text; p players; s record;
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  if not (select lineups_open from league_config) then raise exception 'Lineups aren''t open yet.'; end if;
  if p_day is null or p_day < _today() then raise exception 'That day is over.'; end if;
  if p_day > _today() + 14 then raise exception 'You can set lineups up to 14 days ahead.'; end if;
  perform _open_day(p_team, p_day);
  for k, v in select * from jsonb_each_text(p_slots) loop
    select slot into cur from lineup_spots where franchise_id = p_team and day = p_day and player_id = k::int;
    if cur is null then raise exception 'That player isn''t on your team.'; end if;
    if cur = v then continue; end if;
    select * into p from players where id = k::int;
    if _locked(p.id, p_day) then raise exception '% is locked: his game has started.', p.name; end if;
    if not exists (select 1 from lineup_slots where slot = v) or not _fits(v, p) then
      raise exception '% can''t play %.', p.name, case when v = 'IL' then 'in an IL slot (he isn''t on MLB''s injured list)' else v end;
    end if;
    update lineup_spots set slot = v where franchise_id = p_team and day = p_day and player_id = p.id;
  end loop;
  for s in select l.slot, l.places, count(*) n from lineup_spots x join lineup_slots l using (slot)
           where x.franchise_id = p_team and x.day = p_day and l.places is not null group by 1, 2 having count(*) > l.places loop
    raise exception 'Too many players at % (% of %).', s.slot, s.n, s.places;
  end loop;
  perform _check_roster(p_team);
end $$;

create function claim_player(p_team int, p_add int, p_drop int default null) returns date
  language plpgsql security definer set search_path = public
as $$
declare c league_config; p players; set_id text := _new_set(); d date;
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  select * into c from league_config;
  if not c.claims_open then raise exception 'Pickups are closed right now.'; end if;
  if exists (select 1 from draft_room where year = c.year and status in ('live', 'paused')) then
    raise exception 'Pickups are closed during the draft.';
  end if;
  select * into p from players where id = p_add;
  if p.id is null then raise exception 'Choose a player.'; end if;
  if exists (select 1 from roster_spots where player_id = p_add) then raise exception '% is already on a team.', p.name; end if;
  if _claims_this_week(p_team) >= c.max_weekly_claims then
    raise exception 'You''ve used all % pickups this week. They reset on Monday.', c.max_weekly_claims;
  end if;
  perform _check_il(p_team);
  if p_drop is not null then
    perform _leave_team(p_drop, p_team, _move_day(p_drop));
    perform _log_move(set_id, 'drop', p_team, p_drop);
  end if;
  d := _move_day(p_add);
  perform _join_team(p_add, p_team, d, 'claim');
  perform _log_move(set_id, 'claim', p_team, p_add);
  perform _check_roster(p_team);
  return d;
end $$;

create function drop_player(p_team int, p_player int) returns void
  language plpgsql security definer set search_path = public
as $$
declare c league_config;
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  select * into c from league_config;
  if not c.claims_open then raise exception 'Drops are closed right now.'; end if;
  if exists (select 1 from draft_room where year = c.year and status in ('live', 'paused')) then
    raise exception 'Drops are closed during the draft.';
  end if;
  perform _leave_team(p_player, p_team, _move_day(p_player));
  perform _log_move(_new_set(), 'drop', p_team, p_player);
end $$;

create function rename_team(p_team int, p_name text) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  perform _must_run_team(p_team);
  p_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if length(p_name) not between 1 and 40 then raise exception 'Team names are 1 to 40 characters.'; end if;
  if exists (select 1 from franchises where active and id <> p_team and lower(name) = lower(p_name)) then
    raise exception 'Another team already has that name.';
  end if;
  update franchises set name = p_name where id = p_team;
end $$;

-- ---------- trades ----------
create function _check_trade(p_trade int) returns void language plpgsql stable set search_path = public
as $$
declare t trades; i record; c league_config;
begin
  select * into t from trades where id = p_trade;
  select * into c from league_config;
  if exists (select 1 from draft_room where year = c.year and status in ('live', 'paused'))
     and exists (select 1 from trade_items x join pick_assets a on a.id = x.pick_id where x.trade_id = p_trade and a.year = c.year) then
    raise exception 'This year''s picks can''t be traded while the draft is running.';
  end if;
  for i in select x.*, p.name, r.franchise_id owner, a.owner_id pick_owner, a.year py, a.round pr
           from trade_items x left join players p on p.id = x.player_id left join roster_spots r on r.player_id = x.player_id
           left join pick_assets a on a.id = x.pick_id where x.trade_id = p_trade loop
    if i.player_id is not null and i.owner is distinct from i.from_id then
      raise exception '% isn''t on % any more.', i.name, (select name from franchises where id = i.from_id);
    end if;
    if i.pick_id is not null and i.pick_owner <> i.from_id then
      raise exception '% no longer owns that % round % pick.', (select name from franchises where id = i.from_id), i.py, i.pr;
    end if;
  end loop;
end $$;

create function _trading_open() returns void language plpgsql stable set search_path = public
as $$
declare c league_config;
begin
  select * into c from league_config;
  if not c.trades_open then raise exception 'Trading is closed right now.'; end if;
  if c.trade_deadline <= _now() then raise exception 'The trade deadline has passed.'; end if;
end $$;

create function propose_trade(p_team int, p_partner int, p_give int[], p_get int[], p_give_picks int[], p_get_picks int[],
                              p_drops int[] default '{}', p_note text default null) returns int
  language plpgsql security definer set search_path = public
as $$
declare t int;
begin
  perform _must_run_team(p_team);
  perform _trading_open();
  if not exists (select 1 from franchises where id = p_partner and active) then raise exception 'Choose a team to trade with.'; end if;
  if cardinality(coalesce(p_give, '{}') || coalesce(p_give_picks, '{}')) = 0
     or cardinality(coalesce(p_get, '{}') || coalesce(p_get_picks, '{}')) = 0 then
    raise exception 'Both teams have to give something.';
  end if;
  perform _check_il(p_team);
  insert into trades (proposer_id, partner_id, note, created_at) values (p_team, p_partner, nullif(left(p_note, 500), ''), _now()) returning id into t;
  insert into trade_items (trade_id, from_id, to_id, player_id) select t, p_team, p_partner, x from unnest(p_give) x;
  insert into trade_items (trade_id, from_id, to_id, player_id) select t, p_partner, p_team, x from unnest(p_get) x;
  insert into trade_items (trade_id, from_id, to_id, pick_id) select t, p_team, p_partner, x from unnest(p_give_picks) x;
  insert into trade_items (trade_id, from_id, to_id, pick_id) select t, p_partner, p_team, x from unnest(p_get_picks) x;
  insert into trade_items (trade_id, from_id, player_id) select t, p_team, x from unnest(p_drops) x;
  perform _check_trade(t);
  return t;
exception when unique_violation then raise exception 'The same player or pick is in the trade twice.';
end $$;

-- 'accept' or 'reject' (the other team), 'cancel' (the team that offered it, until the commissioner decides).
create function answer_trade(p_trade int, p_answer text, p_drops int[] default '{}') returns void
  language plpgsql security definer set search_path = public
as $$
declare t trades; me int := my_franchise();
begin
  select * into t from trades where id = p_trade for update;
  if t.id is null or me is null or me not in (t.proposer_id, t.partner_id) then raise exception 'That isn''t your trade.'; end if;
  if p_answer = 'cancel' and me = t.proposer_id and t.status in ('proposed', 'accepted') then
    update trades set status = 'cancelled', decided_at = _now() where id = p_trade;
  elsif p_answer = 'reject' and me = t.partner_id and t.status = 'proposed' then
    update trades set status = 'rejected', decided_at = _now() where id = p_trade;
  elsif p_answer = 'accept' and me = t.partner_id and t.status = 'proposed' then
    perform _trading_open();
    perform _check_il(me);
    insert into trade_items (trade_id, from_id, player_id) select p_trade, me, x from unnest(p_drops) x;
    perform _check_trade(p_trade);
    update trades set status = 'accepted' where id = p_trade;
  else raise exception 'That trade can''t be changed any more.'; end if;
exception when unique_violation then raise exception 'A player you''re dropping is already in the trade.';
end $$;

-- ---------- keepers ----------
create function save_keepers(p_team int, p_players int[]) returns void
  language plpgsql security definer set search_path = public
as $$
declare c league_config;
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  select * into c from league_config;
  if c.keepers_final then raise exception 'Keepers are already final.'; end if;
  if c.keeper_deadline <= _now() then raise exception 'The keeper deadline has passed.'; end if;
  if (select count(distinct x) from unnest(p_players) x) > c.max_keepers then
    raise exception 'You can keep up to % players.', c.max_keepers;
  end if;
  if exists (select 1 from unnest(p_players) x where not exists
             (select 1 from roster_spots where player_id = x and franchise_id = p_team)) then
    raise exception 'You can only keep players on your team.';
  end if;
  delete from keepers where year = c.year and franchise_id = p_team;
  insert into keepers select c.year, p_team, x from (select distinct unnest(p_players) x) q;
  insert into keeper_lists values (c.year, p_team, _now()) on conflict (year, franchise_id) do update set saved_at = _now();
end $$;

-- ---------- draft ----------
create function draft_player(p_team int, p_player int, p_drop int default null) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  if not exists (select 1 from draft_room r join draft_picks d on d.year = r.year and d.pick = r.current_pick
                 where r.year = (select year from league_config) and d.franchise_id = p_team) then
    raise exception 'It isn''t your pick.';
  end if;
  perform _make_pick(p_player, p_drop);
end $$;

create function save_queue(p_team int, p_players int[]) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  perform _must_run_team(p_team);
  delete from draft_queue where franchise_id = p_team;
  insert into draft_queue select p_team, x, min(n) from unnest(p_players) with ordinality q(x, n)
    where not exists (select 1 from roster_spots where player_id = x) group by x;
end $$;

-- Every minute: when a pick's time is up, take the top available player in that team's queue.
-- With an empty queue the pick simply waits (the draft page shows it as overdue).
create function draft_tick() returns void
  language plpgsql security definer set search_path = public
as $$
declare r record; q int;
begin
  perform _roster_lock();
  for r in select dr.*, d.franchise_id from draft_room dr join draft_picks d on d.year = dr.year and d.pick = dr.current_pick
           where dr.status = 'live' and dr.deadline_at <= _now() and dr.year = (select year from league_config) loop
    for q in select player_id from draft_queue where franchise_id = r.franchise_id order by rank loop
      begin
        perform _make_pick(q, null);
        insert into league_log (action, detail) values ('Automatic draft pick (time ran out)',
          jsonb_build_object('pick', r.current_pick, 'team', r.franchise_id, 'player', q));
        exit;
      exception when raise_exception then continue;  -- taken, or no roster room
      end;
    end loop;
  end loop;
end $$;

-- ====================================================================
-- Public API: commissioner
-- ====================================================================

create function save_league_config(p jsonb) returns void
  language plpgsql security definer set search_path = public
as $$
declare old jsonb;
begin
  perform _must_be_admin();
  select to_jsonb(c) into old from league_config c;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('visible','lineups_open','claims_open','trades_open',
      'trade_deadline','keeper_deadline','max_keepers','max_roster','max_injured','max_weekly_claims')) then
    raise exception 'Unknown setting.';
  end if;
  update league_config c set (visible, lineups_open, claims_open, trades_open, trade_deadline, keeper_deadline, max_keepers,
      max_roster, max_injured, max_weekly_claims) =
    (select n.visible, n.lineups_open, n.claims_open, n.trades_open, n.trade_deadline, n.keeper_deadline, n.max_keepers,
      n.max_roster, n.max_injured, n.max_weekly_claims from jsonb_populate_record(c, p) n);
  insert into league_log (action, detail) select 'Settings changed', coalesce(jsonb_object_agg(key, value), '{}')
    from jsonb_each(p) where old -> key is distinct from value;
end $$;

create function set_manager(p_email text, p_team int) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  perform _must_be_admin();
  p_email := lower(btrim(p_email));
  if p_team is null then delete from team_managers where email = p_email; return; end if;
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That doesn''t look like an email address.'; end if;
  insert into team_managers values (p_email, p_team) on conflict (email) do update set franchise_id = excluded.franchise_id;
end $$;

create function decide_trade(p_trade int, p_approve boolean) returns void
  language plpgsql security definer set search_path = public
as $$
declare t trades; i record; set_id text := _new_set(); d date; keep_il boolean;
begin
  perform _must_be_admin();
  perform _roster_lock();
  select * into t from trades where id = p_trade for update;
  if t.status is distinct from 'accepted' then raise exception 'That trade isn''t waiting for approval.'; end if;
  if not p_approve then
    update trades set status = 'vetoed', decided_at = _now() where id = p_trade;
    return;
  end if;
  perform _check_trade(p_trade);
  for i in select * from trade_items where trade_id = p_trade and player_id is not null loop
    d := _move_day(i.player_id);
    select s.slot = 'IL' and p.on_il into keep_il from lineup_spots s join players p on p.id = s.player_id
      where s.franchise_id = i.from_id and s.player_id = i.player_id and s.day = _lineup_day(i.from_id, _today() + 1);
    perform _leave_team(i.player_id, i.from_id, d);
    if i.to_id is null then perform _log_move(set_id, 'drop', i.from_id, i.player_id);
    else
      perform _join_team(i.player_id, i.to_id, d, 'trade', case when keep_il then 'IL' else 'BN' end);
      perform _log_move(set_id, 'trade', i.to_id, i.player_id, i.from_id);
    end if;
  end loop;
  for i in select x.from_id, x.to_id, a.* from trade_items x join pick_assets a on a.id = x.pick_id where x.trade_id = p_trade loop
    update pick_assets set owner_id = i.to_id where id = i.id;
    insert into transactions (fantrax_set_id, year, occurred_at, type, franchise_id, from_franchise_id, player_id, player_name)
      select set_id, c.year, _now(), 'trade', i.to_id, i.from_id, 'pick:' || i.year || '-' || i.round || '-' || i.origin_id,
             i.year || ' Round ' || i.round || ' (' || (select name from franchises where id = i.origin_id) || ') pick' from league_config c;
    perform _sync_draft_board(i.year);
  end loop;
  perform _check_roster(t.proposer_id);
  perform _check_roster(t.partner_id);
  update trades set status = 'done', decided_at = _now() where id = p_trade;
end $$;

-- Put a player on a team (or on no team), skipping the usual limits. Logged for the league to see.
create function force_move(p_player int, p_team int, p_reason text) returns void
  language plpgsql security definer set search_path = public
as $$
declare old int; d date := _move_day(p_player);
begin
  perform _must_be_admin();
  perform _roster_lock();
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give a reason. The league can see it.'; end if;
  select franchise_id into old from roster_spots where player_id = p_player;
  if old is not distinct from p_team then raise exception 'He''s already there.'; end if;
  if old is not null then perform _leave_team(p_player, old, d); end if;
  if p_team is not null then perform _join_team(p_player, p_team, d, 'commissioner'); end if;
  insert into league_log (action, detail) values ('Player moved by the commissioner',
    jsonb_build_object('player', p_player, 'from', old, 'to', p_team, 'reason', p_reason));
end $$;

-- Fix one player's slot on one day, even a past or locked one. Logged. Scores update on the next scoring run.
create function force_slot(p_team int, p_day date, p_player int, p_slot text, p_reason text) returns void
  language plpgsql security definer set search_path = public
as $$
declare old text; nxt date;
begin
  perform _must_be_admin();
  perform _roster_lock();
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Give a reason. The league can see it.'; end if;
  if _lineup_day(p_team, p_day) is null then raise exception 'That team has no lineup that day.'; end if;
  -- Only this one day changes: the next day keeps what it had.
  perform _open_day(p_team, p_day + 1);
  perform _open_day(p_team, p_day);
  update lineup_spots s set slot = p_slot from (select slot from lineup_spots where franchise_id = p_team and day = p_day and player_id = p_player) o
    where s.franchise_id = p_team and s.day = p_day and s.player_id = p_player returning o.slot into old;
  if old is null then raise exception 'He wasn''t on that team that day.'; end if;
  if exists (select 1 from lineup_slots l where l.slot = p_slot and l.places <
             (select count(*) from lineup_spots where franchise_id = p_team and day = p_day and slot = p_slot)) then
    raise exception 'That slot is already full that day. Move the other player out first.';
  end if;
  insert into league_log (action, detail) values ('Lineup fixed by the commissioner',
    jsonb_build_object('team', p_team, 'day', p_day, 'player', p_player, 'from', old, 'to', p_slot, 'reason', p_reason));
end $$;

create function set_extra_positions(p_player int, p_positions text[]) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  perform _must_be_admin();
  if not coalesce(p_positions, '{}') <@ array['C','1B','2B','3B','SS','OF','SP','RP'] then raise exception 'Unknown position.'; end if;
  update players set extra_positions = coalesce(p_positions, '{}') where id = p_player;
  insert into league_log (action, detail) values ('Positions added by the commissioner', jsonb_build_object('player', p_player, 'positions', p_positions));
end $$;

-- Build a season: week 1 runs from opening day to the second Sunday, the All-Star break week is two weeks long,
-- everyone meets everyone twice (22 weeks), then two playoff weeks. Can be redone until a week has finished.
create function create_season(p_opening date, p_break_monday date) returns void
  language plpgsql security definer set search_path = public
as $$
declare y int := (select year from league_config); s date := p_opening; e date; w int; r int; i int; t int[]; a int; b int; saw_break boolean := false;
begin
  perform _must_be_admin();
  if extract(year from p_opening) <> y then raise exception 'Opening day must be in %.', y; end if;
  if extract(isodow from p_break_monday) <> 1 then raise exception 'The All-Star week must start on a Monday.'; end if;
  if exists (select 1 from own_matchups where year = y and status = 'final') then
    raise exception 'The season has started, so the schedule can''t be rebuilt.';
  end if;
  select array_agg(id order by random()) into t from franchises where active;
  if cardinality(t) <> 12 then raise exception 'Expected 12 active teams, found %.', cardinality(t); end if;
  delete from own_periods where year = y;
  delete from own_standings where year = y;
  for w in 1..24 loop
    e := s + (7 - extract(isodow from s)::int);
    if w = 1 or s = p_break_monday then e := e + 7; end if;
    if s = p_break_monday then saw_break := true; end if;
    insert into own_periods values (y, w, case w when 23 then 'Playoffs · Round 1' when 24 then 'Championship' else 'Week ' || w end, s, e, w > 22);
    if w <= 22 then
      r := (w - 1) % 11;                               -- round-robin: team 12 stays put, the rest rotate
      for i in 0..5 loop
        a := case when i = 0 then t[12] else t[(r + i) % 11 + 1] end;
        b := t[(r + 11 - i) % 11 + 1];
        if (w > 11) <> ((i + r) % 2 = 0) then
          insert into own_matchups (year, period, stage, home_id, away_id) values (y, w, 'regular', a, b);
        else
          insert into own_matchups (year, period, stage, home_id, away_id) values (y, w, 'regular', b, a);
        end if;
      end loop;
    end if;
    s := e + 1;
  end loop;
  if not saw_break then raise exception 'The All-Star week isn''t inside the season.'; end if;
  insert into league_log (action, detail) values ('Schedule created', jsonb_build_object('opening', p_opening, 'all_star_week', p_break_monday));
end $$;

-- Release everyone who isn't kept. Refuses until every team has saved a list. The full rosters go in the log first.
create function finalize_keepers() returns void
  language plpgsql security definer set search_path = public
as $$
declare c league_config; missing text; r record;
begin
  perform _must_be_admin();
  perform _roster_lock();
  select * into c from league_config;
  if c.keepers_final then raise exception 'Keepers are already final.'; end if;
  select string_agg(name, ', ') into missing from franchises f where active
    and not exists (select 1 from keeper_lists k where k.year = c.year and k.franchise_id = f.id);
  if missing is not null then raise exception 'These teams haven''t saved keepers: %.', missing; end if;
  insert into league_log (action, detail) select 'Keepers final (rosters before release)', jsonb_object_agg(franchise_id, ids)
    from (select franchise_id, jsonb_agg(player_id) ids from roster_spots group by 1) q;
  for r in select * from roster_spots s where not exists
           (select 1 from keepers k where k.year = c.year and k.player_id = s.player_id and k.franchise_id = s.franchise_id) loop
    perform _leave_team(r.player_id, r.franchise_id, _move_day(r.player_id));
    perform _log_move('site:keepers-' || c.year || '-' || r.franchise_id, 'drop', r.franchise_id, r.player_id);
  end loop;
  update league_config set keepers_final = true;
end $$;

-- 'start', 'pause', 'resume', 'skip' (current pick), 'undo' (last pick). 
create function run_draft(p_action text, p_hours numeric default null) returns void
  language plpgsql security definer set search_path = public
as $$
declare c league_config; r draft_room; d draft_picks;
begin
  perform _must_be_admin();
  perform _roster_lock();
  select * into c from league_config;
  insert into draft_room (year) values (c.year) on conflict do nothing;
  select * into r from draft_room where year = c.year;
  if p_action = 'start' and r.status = 'setup' then
    if not c.keepers_final then raise exception 'Make keepers final first.'; end if;
    perform _sync_draft_board(c.year);
    if not exists (select 1 from draft_picks where year = c.year) then raise exception 'There''s no draft order for %.', c.year; end if;
    update draft_room set status = 'live', hours_per_pick = coalesce(p_hours, hours_per_pick) where year = c.year;
    perform _next_pick(c.year);
  elsif p_action = 'pause' and r.status = 'live' then
    update draft_room set status = 'paused', deadline_at = null where year = c.year;
  elsif p_action = 'resume' and r.status = 'paused' then
    update draft_room set status = 'live' where year = c.year;
    perform _next_pick(c.year);
  elsif p_action = 'skip' and r.status = 'live' then
    update draft_picks set skipped = true where year = c.year and pick = r.current_pick;
    perform _next_pick(c.year);
  elsif p_action = 'undo' and r.status in ('live', 'paused', 'done') then
    select * into d from draft_picks where year = c.year and player_id is not null order by pick desc limit 1;
    if d.pick is null then raise exception 'No picks to undo.'; end if;
    perform _leave_team(d.player_id, d.franchise_id, _move_day(d.player_id));
    update draft_picks set player = null, player_id = null, picked_at = null where year = c.year and pick = d.pick;
    update draft_room set status = 'live' where year = c.year;
    perform _next_pick(c.year);
  else raise exception 'The draft can''t do that right now.'; end if;
  insert into league_log (action, detail) values ('Draft: ' || p_action, jsonb_build_object('pick', coalesce(d.pick, r.current_pick)));
end $$;
create function draft_for_team(p_player int, p_drop int default null) returns void
  language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  perform _must_be_admin();
  perform _roster_lock();
  select current_pick into n from draft_room where year = (select year from league_config);
  perform _make_pick(p_player, p_drop);
  insert into league_log (action, detail) values ('Pick made by the commissioner', jsonb_build_object('pick', n, 'player', p_player));
end $$;

-- ====================================================================
-- Feeding the public pages (does nothing until the league is switched over)
-- ====================================================================
create function _publish() returns void language plpgsql set search_path = public
as $$
declare c league_config; cur int;
begin
  select * into c from league_config;
  if not c.live then return; end if;
  delete from rosters where year = c.year;
  insert into rosters (year, franchise_id, player_id, name, positions, slot, status, mlb_team, headshot_url, stats)
    select c.year, s.franchise_id, 'mlb:' || p.id, p.name, array_to_string(p.positions || p.extra_positions, ','), s.slot,
      case s.slot when 'BN' then 'reserve' when 'IL' then 'injured' else 'active' end, p.team,
      'https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_213,q_auto:best/v1/people/' || p.id || '/headshot/67/current',
      p.stats
    from franchises f join lineup_spots s on s.franchise_id = f.id and s.day = _lineup_day(f.id, _today())
    join players p on p.id = s.player_id join lineup_slots l on l.slot = s.slot
    where exists (select 1 from roster_spots r where r.player_id = p.id and r.franchise_id = f.id)
    order by f.id, l.sort, p.name;
  -- The finished season stays on the front page until two weeks before opening day.
  if _today() >= (select min(start_date) - 14 from own_periods where year = c.year) then
    select coalesce(max(period) filter (where start_date <= _today()), 1) into cur from own_periods where year = c.year;
    insert into seasons (year, league_name, num_teams, categories, source)
      values (c.year, 'League of Dreams', 12, array['R','HR','RBI','SB','AVG','OPS','W','L','SV','K','ERA','WHIP'], 'site')
      on conflict (year) do nothing;
    update seasons set is_current = (year = c.year) where is_current is distinct from (year = c.year);
    update seasons set current_period = cur, source = 'site' where year = c.year;
    insert into periods select * from own_periods where year = c.year
      on conflict (year, period) do update set label = excluded.label, start_date = excluded.start_date,
        end_date = excluded.end_date, is_playoffs = excluded.is_playoffs;
    delete from matchups m where year = c.year and not exists (select 1 from own_matchups o where 'site:' || o.id = m.fantrax_matchup_id);
    insert into matchups (year, period, stage, home_id, away_id, home_w, home_l, home_t, home_stats, away_stats, winner_id, source, fantrax_matchup_id, status)
      select year, period, stage, home_id, away_id, home_w, home_l, home_t, home_stats, away_stats, winner_id, 'site', 'site:' || id, status
      from own_matchups where year = c.year
      on conflict (year, period, fantrax_matchup_id) where fantrax_matchup_id is not null do update set
        home_w = excluded.home_w, home_l = excluded.home_l, home_t = excluded.home_t, home_stats = excluded.home_stats,
        away_stats = excluded.away_stats, winner_id = excluded.winner_id, status = excluded.status;
    delete from team_seasons where year = c.year;
    insert into team_seasons (year, franchise_id, manager_id, manager_label, team_name, place, wins, losses, ties, finish, playoff_seed, stats, source)
      select s.year, s.franchise_id, p.manager_id, coalesce(p.manager_label, f.name), f.name, s.place, s.wins, s.losses, s.ties, s.finish, s.playoff_seed, s.stats, 'site'
      from own_standings s join franchises f on f.id = s.franchise_id
      left join lateral (select manager_id, manager_label from team_seasons t where t.franchise_id = f.id and t.year < c.year order by year desc limit 1) p on true
      where s.year = c.year;
    insert into fantrax_teams (league_id, team_id, year, franchise_id, name, short_name, logo_url)
      select 'site', c.year || '-' || f.id, c.year, f.id, f.name, coalesce(f.short_name, l.short_name), coalesce(f.logo_url, l.logo_url) from franchises f
      left join lateral (select short_name, logo_url from fantrax_teams t where t.franchise_id = f.id and t.year < c.year order by year desc limit 1) l on true
      where f.active
      on conflict (league_id, team_id) do update set name = excluded.name, logo_url = excluded.logo_url;
    delete from fantrax_teams where year = c.year and league_id <> 'site';
    perform apply_record_overrides();
  end if;
  insert into sync_status (dataset, last_attempt, last_success, ok, message)
    select x, now(), now(), true, 'Scored on this site' from unnest(array['matchups','rosters','transactions','trades','draft_picks']) x
    on conflict (dataset) do update set last_attempt = now(), last_success = now(), ok = true, message = excluded.message;
end $$;

-- The switch. On: this site's scoring runs the public pages. The Fantrax sync leaves this season alone from then on.
create function go_live(p_on boolean) returns void
  language plpgsql security definer set search_path = public
as $$
declare c league_config;
begin
  perform _must_be_admin();
  select * into c from league_config;
  if p_on and not exists (select 1 from own_matchups where year = c.year) then raise exception 'Create the % schedule first.', c.year; end if;
  if p_on and (select count(distinct franchise_id) from roster_spots) < 12 then raise exception 'Not every team has a roster here yet.'; end if;
  if p_on and not exists (select 1 from own_standings where year = c.year) then raise exception 'Scoring hasn''t run for % yet.', c.year; end if;
  update league_config set live = p_on;
  if p_on then perform _publish(); end if;
  insert into league_log (action) values (case when p_on then 'Switched to our own scoring' else 'Switched our own scoring off' end);
end $$;

-- ---------- lock down the functions ----------
do $$
declare f record;
  api text[] := array['set_lineup','claim_player','drop_player','rename_team','propose_trade','answer_trade','save_keepers',
    'draft_player','save_queue','save_league_config','set_manager','decide_trade','force_move','force_slot','set_extra_positions',
    'create_season','finalize_keepers','run_draft','draft_for_team','go_live'];
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname = any (api) or p.proname = 'draft_tick'
             or p.proname in ('_now','_today','_must_run_team','_must_be_admin','_roster_lock','_locked','_move_day','_fits','_lineup_day',
               '_open_day','_join_team','_leave_team','_check_roster','_check_il','_log_move','_new_set','_claims_this_week','_pick_deadline',
               '_sync_draft_board','_next_pick','_make_pick','_check_trade','_trading_open','_publish')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = any (api) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function my_franchise() to anon, authenticated;

select cron.schedule('league-draft-tick', '* * * * *', 'select public.draft_tick()');
