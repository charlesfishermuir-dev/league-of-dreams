-- A thread for each weekly matchup: a chat channel tied to one game on the schedule, made when someone first posts.
-- All managers can read and post in every one. It keeps the teams and week it was made for, so it outlives the schedule.

alter table chat_channels
  add column year    int,
  add column period  int,
  add column week    text,   -- "Week 12", or the playoff round
  add column home_id int references franchises(id),
  add column away_id int references franchises(id),
  add check (num_nulls(year, period, week, home_id, away_id) in (0, 5)),
  drop constraint chat_channels_slug_check,
  add constraint chat_channels_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= case when year is null then 30 else 120 end);

/* The thread for a game on the schedule, made if it isn't there yet. The address matches threadSlug() in src/lib/chat/threads.ts. */
create function chat_open_thread(p_matchup int) returns int
  language plpgsql security definer set search_path = public
as $$
declare made int; g record;
begin
  perform _chat_begin();
  select m.year, m.period, m.home_id, m.away_id, h.name home, a.name away,
      case m.stage when 'final' then 'Championship' when 'semifinal' then 'Semifinals' else p.label end week,
      m.year || '-week-' || m.period || '-' || a.slug || '-vs-' || h.slug slug
    into g from own_matchups m join own_periods p using (year, period)
    join franchises h on h.id = m.home_id join franchises a on a.id = m.away_id where m.id = p_matchup;
  if not found then raise exception 'That matchup isn''t on the schedule any more.'; end if;
  select id into made from chat_channels where slug = g.slug;
  if made is null then
    insert into chat_channels (slug, topic, position, year, period, week, home_id, away_id)
      values (g.slug, left(g.away || ' vs ' || g.home, 120), 1000000, g.year, g.period, g.week, g.home_id, g.away_id) returning id into made;
  end if;
  return made;
end $$;
revoke all on function chat_open_thread(int) from public, anon, authenticated;
grant execute on function chat_open_thread(int) to authenticated;

/* As before, and threads are left out: they can't be renamed or archived, and don't count as an open channel. */
create or replace function chat_save_channel(p_id int, p_name text, p_topic text, p_archived boolean) returns int
  language plpgsql security definer set search_path = public
as $$
declare made int; s text := trim(both '-' from left(trim(both '-' from regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g')), 30));
begin
  perform _chat_begin();
  if not is_admin() then raise exception 'Only the commissioner can change channels.'; end if;
  if exists (select 1 from chat_channels where id = p_id and year is not null) then raise exception 'A matchup''s thread can''t be changed.'; end if;
  if s = '' then raise exception 'Give the channel a name with letters or numbers.'; end if;
  if s ~ '^\d{4}-week-' then raise exception 'Names like that are kept for matchup threads.'; end if;
  if length(_chat_clean(p_topic)) > 120 then raise exception 'Keep the description under 120 characters.'; end if;
  if exists (select 1 from chat_channels where slug = s and id is distinct from p_id) then raise exception 'There''s already a channel called #%.', s; end if;
  if p_archived and not exists (select 1 from chat_channels where not archived and year is null and id is distinct from p_id) then raise exception 'Keep at least one channel open.'; end if;
  if p_id is null then
    insert into chat_channels (slug, topic, position)
      values (s, _chat_clean(p_topic), (select coalesce(max(position), 0) + 1 from chat_channels where year is null)) returning id into made;
  else
    update chat_channels set slug = s, topic = _chat_clean(p_topic), archived = p_archived where id = p_id returning id into made;
  end if;
  return made;
end $$;

-- A thread adds to your unread number when it's your matchup or you've posted in it, this season only. A message that names you always does.
create or replace function chat_unread() returns table (channel_id int, unread int, mentions int, last_read bigint)
  language sql stable security definer set search_path = public
as $$
  select c.id, count(m.id)::int, count(n.message_id)::int, coalesce(r.last_read_id, 0)
  from chat_channels c
  cross join lateral (select c.year is null or (c.year = (select year from league_config) and (my_franchise() in (c.home_id, c.away_id)
    or exists (select 1 from chat_messages x where x.channel_id = c.id and x.author_id = auth.uid() and x.deleted_at is null))) mine) f
  left join chat_reads r on r.channel_id = c.id and r.user_id = auth.uid()
  left join chat_messages m on m.channel_id = c.id and m.id > coalesce(r.last_read_id, 0) and m.deleted_at is null and m.author_id is distinct from auth.uid()
    and (m.move is null or m.move ->> 'type' = 'trade')
    and (f.mine or exists (select 1 from chat_mentions x where x.message_id = m.id and x.franchise_id = my_franchise()))
  left join chat_mentions n on n.message_id = m.id and n.franchise_id = my_franchise()
  where chat_member() and not c.archived
  group by c.id, r.last_read_id
$$;
