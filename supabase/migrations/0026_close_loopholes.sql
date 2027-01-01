-- Ways around rules the league already has, found in the January 2027 loophole hunt. Each has a test in tests/test_league_rules.py.

-- 1. The 26-player limit wasn't checked for today if tomorrow's lineup was saved first, so a team could play 27 or more.
create or replace function _check_roster(p_team integer)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $$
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
  -- Today too: saving tomorrow's lineup first used to leave today unchecked. Someone already dropped or traded, who only finishes today, doesn't count.
  select count(*) filter (where s.slot <> 'IL') into n from lineup_spots s join roster_spots r using (franchise_id, player_id)
    where s.franchise_id = p_team and s.day = _lineup_day(p_team, _today());
  if n > c.max_roster then
    raise exception '% would have % players today (the limit is %, not counting the IL). Drop someone or use an IL slot.',
      (select name from franchises where id = p_team), n, c.max_roster;
  end if;
end $$;

-- 2. Once keepers were final, a released player could be picked up before the draft started.
create or replace function claim_player(p_team integer, p_add integer, p_drop integer DEFAULT NULL::integer)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare c league_config; p players; set_id text := _new_set(); d date;
begin
  perform _must_run_team(p_team);
  perform _roster_lock();
  select * into c from league_config;
  if not c.claims_open then raise exception 'Pickups are closed right now.'; end if;
  if exists (select 1 from draft_room where year = c.year and status in ('live', 'paused')) then
    raise exception 'Pickups are closed during the draft.';
  end if;
  -- Players who weren't kept go through the draft first.
  if c.keepers_final and not exists (select 1 from draft_room where year = c.year and status = 'done') then
    raise exception 'Pickups are closed until the draft is over.';
  end if;
  select * into p from players where id = p_add;
  if p.id is null then raise exception 'Choose a player.'; end if;
  if exists (select 1 from roster_spots where player_id = p_add) then raise exception '% is already on a team.', p.name; end if;
  if _claims_this_week(p_team) >= c.max_weekly_claims then
    raise exception 'You''ve used all % pickups this week. They reset on Sunday at 11 pm Central.', c.max_weekly_claims;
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

-- 3. A healthy player left in an IL slot over the winter gave his team an extra place in the draft.
create or replace function finalize_keepers()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  -- Nobody goes into the draft with a healthy player in an IL slot left over from last season.
  for r in select distinct s.franchise_id from lineup_spots s join players p on p.id = s.player_id
           where s.slot = 'IL' and not p.on_il and s.day >= _lineup_day(s.franchise_id, _today()) loop
    perform _open_day(r.franchise_id, _today());
    update lineup_spots s set slot = 'BN' from players p
      where p.id = s.player_id and s.franchise_id = r.franchise_id and s.day >= _today() and s.slot = 'IL' and not p.on_il;
  end loop;
  update league_config set keepers_final = true where id;
end $$;

-- 4. A team could take another team's name by adding a letter nobody can see, or have no visible name at all.
create or replace function rename_team(p_team integer, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
begin
  perform _must_run_team(p_team);
  p_name := regexp_replace(coalesce(p_name, ''), '[\u0001-\u0008\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0]', '', 'g');  -- letters nobody can see
  p_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if length(p_name) not between 1 and 40 then raise exception 'Team names are 1 to 40 characters.'; end if;
  if exists (select 1 from franchises where active and id <> p_team and lower(name) = lower(p_name)) then
    raise exception 'Another team already has that name.';
  end if;
  update franchises set name = p_name where id = p_team;
end $$;
