-- When a team's time runs out in the draft, the next team is up. Nobody is picked for anyone, not even from a queue.
-- The team that missed can still make that pick whenever it's ready, while the draft goes on and after everyone has had a turn.
-- A missed pick is one marked skipped with no player yet. The draft is over once every pick is in, or the commissioner ends it.

create or replace function _next_pick(p_year int) returns void language plpgsql set search_path = public
as $$
declare n int; owed boolean;
begin
  select min(pick) filter (where not skipped), count(*) > 0 into n, owed from draft_picks where year = p_year and player is null;
  -- A late pick doesn't touch the clock of the team that's up.
  update draft_room set current_pick = n, status = case when owed then status else 'done' end,
    deadline_at = case when n is null then null when n = current_pick and deadline_at is not null then deadline_at else _pick_deadline(_now(), hours_per_pick) end
    where year = p_year;
end $$;

drop function _make_pick(int, int);
create function _make_pick(p_pick int, p_player int, p_drop int) returns void language plpgsql set search_path = public
as $$
declare r draft_room; d draft_picks; who text;
begin
  select * into r from draft_room where year = (select year from league_config) for update;
  if r.status is distinct from 'live' then raise exception 'The draft isn''t running right now.'; end if;
  select * into d from draft_picks where year = r.year and pick = p_pick and player is null and (skipped or pick = r.current_pick);
  if d.pick is null then raise exception 'That pick can''t be made right now.'; end if;
  select name into who from players where id = p_player;
  if who is null then raise exception 'Choose a player.'; end if;
  if exists (select 1 from roster_spots where player_id = p_player) then raise exception '% is already on a team.', who; end if;
  if p_drop is not null then
    perform _leave_team(p_drop, d.franchise_id, _move_day(p_drop));
    perform _log_move(_new_set(), 'drop', d.franchise_id, p_drop);
  end if;
  perform _join_team(p_player, d.franchise_id, _move_day(p_player), 'draft');
  perform _check_roster(d.franchise_id);
  update draft_picks set player = who, player_id = p_player, picked_at = _now() where year = r.year and pick = d.pick;
  delete from draft_queue where player_id = p_player;
  perform _next_pick(r.year);
end $$;

-- The pick on the clock comes first, so the draft keeps moving. Then the oldest one missed.
create or replace function draft_player(p_team int, p_player int, p_drop int default null) returns void
  language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  select d.pick into n from draft_room r join draft_picks d on d.year = r.year and d.player is null and (d.skipped or d.pick = r.current_pick)
    where r.year = (select year from league_config) and d.franchise_id = p_team
    order by d.pick is not distinct from r.current_pick desc, d.pick limit 1;
  if n is null then raise exception 'It isn''t your pick.'; end if;
  perform _make_pick(n, p_player, p_drop);
end $$;

-- Without a pick number it's the one on the clock.
drop function draft_for_team(int, int);
create function draft_for_team(p_player int, p_drop int default null, p_pick int default null) returns void
  language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  perform _must_be_admin();
  perform _roster_lock();
  select coalesce(p_pick, current_pick) into n from draft_room where year = (select year from league_config);
  perform _make_pick(n, p_player, p_drop);
  insert into league_log (action, detail) values ('Pick made by the commissioner', jsonb_build_object('pick', n, 'player', p_player));
end $$;

-- Every minute: when a pick's time is up, move on to the next team.
create or replace function draft_tick() returns void
  language plpgsql security definer set search_path = public
as $$
declare r draft_room;
begin
  perform _roster_lock();
  select * into r from draft_room where status = 'live' and deadline_at <= _now() and year = (select year from league_config) for update;
  if r.current_pick is null then return; end if;
  update draft_picks set skipped = true where year = r.year and pick = r.current_pick;
  insert into league_log (action, detail) select 'Missed a draft pick (time ran out)', jsonb_build_object('pick', pick, 'team', franchise_id)
    from draft_picks where year = r.year and pick = r.current_pick;
  perform _next_pick(r.year);
end $$;

create or replace function run_draft(p_action text, p_hours numeric default null) returns void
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
  elsif p_action = 'skip' and r.status = 'live' and r.current_pick is not null then
    update draft_picks set skipped = true where year = c.year and pick = r.current_pick;
    perform _next_pick(c.year);
  elsif p_action = 'finish' and r.status = 'live' and r.current_pick is null then
    update draft_room set status = 'done', deadline_at = null where year = c.year;
  elsif p_action = 'undo' and r.status in ('live', 'paused', 'done') then
    -- The latest one made, which isn't always the highest number. If it was made late, it goes back to being missed.
    select * into d from draft_picks where year = c.year and player_id is not null order by picked_at desc nulls last, pick desc limit 1;
    if d.pick is null then raise exception 'No picks to undo.'; end if;
    perform _leave_team(d.player_id, d.franchise_id, _move_day(d.player_id));
    update draft_picks set player = null, player_id = null, picked_at = null where year = c.year and pick = d.pick;
    update draft_room set status = 'live' where year = c.year;
    perform _next_pick(c.year);
  else raise exception 'The draft can''t do that right now.'; end if;
  insert into league_log (action, detail) values ('Draft: ' || p_action, jsonb_build_object('pick', coalesce(d.pick, r.current_pick)));
end $$;

revoke all on function _make_pick(int, int, int), draft_for_team(int, int, int) from public, anon, authenticated;
grant execute on function draft_for_team(int, int, int) to authenticated;
