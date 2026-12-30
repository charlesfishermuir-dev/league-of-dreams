-- Finished trades, pickups and drops post themselves in the chat. Offers, refusals and vetoes never do.
-- Only once the league runs here (league_config.live), so practice moves stay out. Archiving the channel turns the posts off.

alter table chat_channels add column moves boolean not null default false;
create unique index on chat_channels (moves) where moves;  -- at most one
insert into chat_channels (slug, topic, position, moves)
  values ('moves', 'Every trade, pickup and drop, posted as it happens', (select coalesce(max(position), 0) + 1 from chat_channels), true)
  on conflict (slug) do update set moves = true;

-- What moved, so the page can show it with colors and player links. The body holds the same thing in words, for search and replies.
--   {"type": "trade" | "claim" | "drop", "teams": [{"id", "name", "in": [player], "out": [player]}]}, player: {"id" (null for a pick), "name", "note"}
alter table chat_messages add column move jsonb;
alter table chat_messages add check (move is null or (author_id is null and deleted_at is null));

/* Writes one post for one set of moves. Called when the move is being saved for good. */
create function _chat_move(p_set text) returns void
  language plpgsql security definer set search_path = public
as $$
declare room int; what text; teams jsonb; words text; client uuid := md5(p_set)::uuid; lead int;
begin
  select id into room from chat_channels where moves and not archived;
  if room is null or not (select live from league_config) then return; end if;
  perform pg_advisory_xact_lock(hashtext('chat'));
  if exists (select 1 from chat_messages where author_id is null and client_id = client) then return; end if;

  select case when bool_or(type = 'trade') then 'trade' when bool_or(type = 'claim') then 'claim' else 'drop' end into what
    from transactions where fantrax_set_id = p_set and type in ('trade', 'claim', 'drop');
  with moved as (
    select t.id, t.type, t.franchise_id, jsonb_build_object('id', nullif(substring(t.player_id from '^mlb:(\d+)$'), '')::int, 'name', t.player_name,
        'note', nullif(concat_ws(', ', replace(t.player_positions, ',', '/'), t.player_mlb_team), '')) player
      from transactions t where t.fantrax_set_id = p_set and t.type in ('trade', 'claim', 'drop')
  ), team as (
    select f.id, f.name, min(m.id) first,
        coalesce(jsonb_agg(m.player order by m.id) filter (where m.type <> 'drop'), '[]') got,
        coalesce(jsonb_agg(m.player order by m.id) filter (where m.type = 'drop'), '[]') lost
      from moved m join franchises f on f.id = m.franchise_id group by f.id
  )
  select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'in', got, 'out', lost) order by first), (array_agg(id order by first))[1],
      string_agg(name || ' ' || concat_ws(' and ',
        case when got <> '[]' then case when what = 'trade' then 'gets ' else 'picked up ' end || _chat_players(got) end,
        case when lost <> '[]' then case when what = 'trade' then 'drops ' else 'dropped ' end || _chat_players(lost) end) || '.', ' ' order by first)
    into teams, lead, words from team;
  if teams is null then return; end if;

  insert into chat_messages (channel_id, author_id, client_id, franchise_id, author, body, move, rev)
    values (room, null, client, lead, case what when 'trade' then 'Trade' when 'claim' then 'Pickup' else 'Drop' end, left(words, 2000),
      jsonb_build_object('type', what, 'teams', teams), nextval('chat_rev'));
end $$;

/* "A, B and C" */
create function _chat_players(p jsonb) returns text language sql immutable
as $$
  select case when count(*) < 2 then min(n) else string_agg(n, ', ' order by o) filter (where o < last) || ' and ' || max(n) filter (where o = last) end
  from (select x ->> 'name' n, o, count(*) over () last from jsonb_array_elements(p) with ordinality e(x, o)) q
$$;

/* Waits until the whole move is ready to be saved, so a trade is one post and a refused move is none.
   A problem with the chat must never stop a trade or a pickup, so anything that goes wrong here is only noted. */
create function _chat_moved() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  perform _chat_move(new.fantrax_set_id);
  return null;
exception when others then
  raise warning 'The chat post for % failed: %', new.fantrax_set_id, sqlerrm;
  return null;
end $$;
create constraint trigger transactions_chat after insert on transactions deferrable initially deferred for each row
  when (new.fantrax_set_id like 'site:%' and new.fantrax_set_id not like 'site:keepers-%')
  execute function _chat_moved();

-- Deleting a post takes what it shows with it.
do $$
declare src text := pg_get_functiondef('chat_delete(bigint)'::regprocedure); fixed text;
begin
  fixed := replace(src, 'set body = '''', image_path = null,', 'set body = '''', move = null, image_path = null,');
  if fixed = src then raise exception 'Nothing to change in chat_delete'; end if;
  execute fixed;
end $$;

-- Pickups and drops happen all day in summer, so they don't add to the unread number. Trades do.
create or replace function chat_unread() returns table (channel_id int, unread int, mentions int, last_read bigint)
  language sql stable security definer set search_path = public
as $$
  select c.id, count(m.id)::int, count(n.message_id)::int, coalesce(r.last_read_id, 0)
  from chat_channels c
  left join chat_reads r on r.channel_id = c.id and r.user_id = auth.uid()
  left join chat_messages m on m.channel_id = c.id and m.id > coalesce(r.last_read_id, 0) and m.deleted_at is null and m.author_id is distinct from auth.uid()
    and (m.move is null or m.move ->> 'type' = 'trade')
  left join chat_mentions n on n.message_id = m.id and n.franchise_id = my_franchise()
  where chat_member() and not c.archived
  group by c.id, r.last_read_id
$$;

revoke all on function _chat_move(text), _chat_players(jsonb), _chat_moved() from public, anon, authenticated;
