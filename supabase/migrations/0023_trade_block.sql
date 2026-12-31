-- The trade block: who a team would trade, and what it's looking for. Managers see it, visitors don't.

-- Hangs off roster_spots, so a player who's dropped or traded comes off the block by himself.
create table trade_block (
  player_id int primary key references roster_spots(player_id) on delete cascade,
  added_at  timestamptz not null default now()
);
create table trade_wants (
  franchise_id int primary key references franchises(id),
  wants        text not null check (length(wants) between 1 and 140),
  updated_at   timestamptz not null default now()
);
alter table trade_block enable row level security;
alter table trade_wants enable row level security;
create policy "managers read" on trade_block for select to authenticated using ((select my_franchise()) is not null or (select is_admin()));
create policy "managers read" on trade_wants for select to authenticated using ((select my_franchise()) is not null or (select is_admin()));
revoke all on trade_block, trade_wants from anon, authenticated;
grant select on trade_block, trade_wants to authenticated;

/* Saves a team's whole block at once: these players and no others, and what it wants (empty = nothing in particular). */
create function set_trade_block(p_team int, p_players int[], p_wants text) returns void
  language plpgsql security definer set search_path = public
as $$
declare said text := btrim(regexp_replace(coalesce(p_wants, ''), '\s+', ' ', 'g'));
begin
  perform _must_run_team(p_team);
  if length(said) > 140 then raise exception 'Keep what you''re looking for under 140 characters.'; end if;
  if exists (select 1 from unnest(coalesce(p_players, '{}')) x where not exists (select 1 from roster_spots r where r.player_id = x and r.franchise_id = p_team)) then
    raise exception 'One of those players isn''t on your team any more. Reload the page and try again.';
  end if;
  delete from trade_block b using roster_spots r
    where r.player_id = b.player_id and r.franchise_id = p_team and not b.player_id = any (coalesce(p_players, '{}'));
  insert into trade_block (player_id, added_at) select distinct x, _now() from unnest(p_players) x on conflict do nothing;
  if said = '' then delete from trade_wants where franchise_id = p_team;
  else
    insert into trade_wants values (p_team, said, _now())
      on conflict (franchise_id) do update set wants = excluded.wants, updated_at = excluded.updated_at where trade_wants.wants <> excluded.wants;
  end if;
end $$;
revoke all on function set_trade_block(int, int[], text) from public, anon, authenticated;
grant execute on function set_trade_block(int, int[], text) to authenticated;
