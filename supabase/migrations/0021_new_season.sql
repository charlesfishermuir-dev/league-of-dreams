-- Moving the league on to the next season, once the last one is over and its scores can't change any more.
-- Everything is kept by year, so nothing from the finished season is touched: this only turns the page.

create function start_new_season(p_year int) returns void
  language plpgsql security definer set search_path = public
as $$
declare c league_config; ends date;
begin
  perform _must_be_admin();
  perform _roster_lock();
  select * into c from league_config for update;
  if p_year is distinct from c.year + 1 then raise exception 'The next season is %. Reload the page and try again.', c.year + 1; end if;
  if not c.live then raise exception 'This site isn''t running the league yet, so there''s no season to finish.'; end if;
  if not exists (select 1 from own_standings where year = c.year and finish = 'champion') then raise exception 'The % season isn''t over yet.', c.year; end if;
  -- MLB's scoring changes count for a week (CORRECTION_DAYS in scripts/live.py).
  select max(end_date) into ends from own_periods where year = c.year;
  if _today() <= ends + 7 then raise exception 'Scores can still be corrected through %. You can do this the day after.', to_char(ends + 7, 'FMMonth FMDD'); end if;
  if exists (select 1 from trades where status = 'accepted') then raise exception 'There''s a trade waiting for you. Approve it or turn it down first.'; end if;

  perform _publish();  -- the finished season's last word
  -- Old offers would come back to life once the trade deadline is cleared.
  update trades set status = 'cancelled', decided_at = _now() where status = 'proposed';
  delete from draft_queue where true;
  update league_config set year = p_year, keepers_final = false, keeper_deadline = null, trade_deadline = null, lineups_open = false, claims_open = false where id;
  -- Picks can be traded five drafts ahead, so each new season adds one more.
  insert into pick_assets (year, round, origin_id, owner_id)
    select y, r, f.id, f.id from generate_series(p_year, p_year + 4) y, generate_series(1, 5) r, franchises f where f.active
    on conflict (year, round, origin_id) do nothing;
  perform _sync_draft_board(p_year);  -- if the lottery has been drawn
  insert into league_log (action, detail) values ('New season started', jsonb_build_object('year', p_year));
end $$;
revoke all on function start_new_season(int) from public, anon, authenticated;
grant execute on function start_new_season(int) to authenticated;

-- As soon as a lottery is drawn, the Draft page can show who owns each pick, trades included.
create function _lottery_board() returns trigger language plpgsql security definer set search_path = public
as $$ begin perform _sync_draft_board(new.year); return null; end $$;
revoke all on function _lottery_board() from public, anon, authenticated;
create trigger lottery_board after insert on draft_lotteries for each row execute function _lottery_board();

-- A pick from a draft that's over is worth nothing, so it can't be traded.
do $$
declare src text := pg_get_functiondef('_check_trade(int)'::regprocedure); fixed text;
begin
  fixed := replace(src, '    if i.pick_id is not null and i.pick_owner <> i.from_id then', '    if i.pick_id is not null and (i.py < c.year or (i.py = c.year and exists (select 1 from draft_room where year = c.year and status = ''done''))) then
      raise exception ''The % draft is over, so its picks can''''t be traded.'', i.py;
    end if;
    if i.pick_id is not null and i.pick_owner <> i.from_id then');
  if fixed = src then raise exception 'Nothing to change in _check_trade'; end if;
  execute fixed;
end $$;
