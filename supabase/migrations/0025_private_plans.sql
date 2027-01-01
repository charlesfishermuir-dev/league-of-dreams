-- Plans stay private: nobody but the team itself sees what it hasn't made public, the commissioner included.

-- The clock the rules run on. It only tells the time, and the lineup rule below needs it.
grant execute on function _now(), _today() to anon, authenticated;

-- Lineups: today's and earlier are for everyone. Days ahead belong to the team.
drop policy "public read" on lineup_days;
create policy "read up to today, or your own" on lineup_days for select
  using (day <= (select _today()) or franchise_id = (select my_franchise()));
drop policy "public read" on lineup_spots;
create policy "read up to today, or your own" on lineup_spots for select
  using (day <= (select _today()) or franchise_id = (select my_franchise()));

-- Trades: the two teams see everything. The commissioner sees a trade once both have agreed and it needs approval. Everyone sees finished ones.
-- (What's in a trade follows the same rule, through "own trades" on trade_items.)
drop policy "own trades" on trades;
create policy "own trades" on trades for select
  using (status = 'done' or my_franchise() in (proposer_id, partner_id) or (status in ('accepted', 'vetoed') and is_admin()));

-- Keepers: only the team, until they're final. Who has saved a list (keeper_lists) is still public; what's on it isn't.
drop policy "own keepers" on keepers;
create policy "own keepers" on keepers for select
  using (franchise_id = my_franchise() or (select keepers_final from league_config));

-- A finished trade is public, so the message that went with the offer is taken off it.
create function _hide_trade_note() returns trigger language plpgsql set search_path = public
as $$ begin new.note := null; return new; end $$;
revoke execute on function _hide_trade_note() from public, anon, authenticated;
create trigger hide_trade_note before update on trades for each row when (new.status = 'done' and new.note is not null) execute function _hide_trade_note();
update trades set note = null where status = 'done' and note is not null;
