-- Polls in the chat. A poll is a message whose words are the question. Each team has one say, everyone sees who picked what,
-- and once it's posted nobody can change the question or the choices, so a vote always means what it said when it was cast.

--   {"options": ["Sat, March 13", ...], "multi": pick more than one?, "closes": when it stops by itself, or null}
alter table chat_messages add column poll jsonb;
alter table chat_messages add check (poll is null or (move is null and deleted_at is null));

create table chat_votes (
  message_id   bigint not null references chat_messages(id) on delete cascade,
  franchise_id int not null references franchises(id),
  option       int not null check (option >= 0),  -- its place in the poll's options, from 0
  primary key (message_id, franchise_id, option)
);
alter table chat_votes enable row level security;
create policy "managers read" on chat_votes for select to authenticated using ((select chat_member()));
revoke all on chat_votes from anon, authenticated;
grant select on chat_votes to authenticated;

/* Posts a poll. The message itself goes through chat_post, so the same limits and checks apply. */
create function chat_post_poll(p_client uuid, p_channel int, p_question text, p_options text[], p_multi boolean, p_hours int default null) returns bigint
  language plpgsql security definer set search_path = public
as $$
declare made bigint; choices text[];
begin
  perform _chat_begin();
  select id into made from chat_messages where author_id = auth.uid() and client_id = p_client;
  if made is not null then return made; end if;  -- a retry of something that did arrive
  if _chat_clean(p_question) = '' then raise exception 'Write a question first.'; end if;
  if length(_chat_clean(p_question)) > 300 then raise exception 'Keep the question under 300 characters.'; end if;
  select array_agg(x order by n) into choices
    from (select regexp_replace(_chat_clean(o), '\s+', ' ', 'g') x, n from unnest(p_options) with ordinality u(o, n)) q where x <> '';
  if coalesce(cardinality(choices), 0) < 2 then raise exception 'Give people at least two choices.'; end if;
  if cardinality(choices) > 10 then raise exception 'A poll can have up to 10 choices.'; end if;
  if exists (select 1 from unnest(choices) x where length(x) > 100) then raise exception 'Keep each choice under 100 characters.'; end if;
  if (select count(distinct lower(x)) from unnest(choices) x) < cardinality(choices) then raise exception 'Two of the choices are the same.'; end if;
  if p_hours not between 1 and 720 then raise exception 'A poll can stay open for up to 30 days.'; end if;
  made := chat_post(p_client, p_channel, p_question);
  update chat_messages set poll = jsonb_build_object('options', choices, 'multi', coalesce(p_multi, false), 'closes', now() + make_interval(hours => p_hours)) where id = made;
  return made;
end $$;

create function _chat_poll(p_id bigint) returns chat_messages
  language plpgsql set search_path = public
as $$
declare m chat_messages;
begin
  select * into m from chat_messages where id = p_id;
  if m.poll is null then raise exception 'That poll was deleted.'; end if;
  if (m.poll ->> 'closes')::timestamptz <= now() or (select archived from chat_channels where id = m.channel_id) then raise exception 'That poll is closed.'; end if;
  return m;
end $$;

/* Picks a choice for your team, or takes it back. When only one is allowed, a new pick replaces the old one. */
create function chat_vote(p_id bigint, p_option int, p_on boolean) returns void
  language plpgsql security definer set search_path = public
as $$
declare team int := _chat_begin(); m chat_messages := _chat_poll(p_id);
begin
  if p_option is null or p_option not between 0 and jsonb_array_length(m.poll -> 'options') - 1 then raise exception 'That isn''t one of the choices.'; end if;
  if p_on then
    if not (m.poll ->> 'multi')::boolean then delete from chat_votes where message_id = p_id and franchise_id = team and option <> p_option; end if;
    insert into chat_votes values (p_id, team, p_option) on conflict do nothing;
  else
    delete from chat_votes where message_id = p_id and franchise_id = team and option = p_option;
  end if;
  update chat_messages set rev = nextval('chat_rev') where id = p_id;
end $$;

create function chat_close_poll(p_id bigint) returns void
  language plpgsql security definer set search_path = public
as $$
declare team int := _chat_begin(); m chat_messages := _chat_poll(p_id);
begin
  if m.author_id is distinct from auth.uid() and not is_admin() then raise exception 'Only the person who made the poll or the commissioner can close it.'; end if;
  update chat_messages set poll = poll || jsonb_build_object('closes', now()), rev = nextval('chat_rev') where id = p_id;
end $$;

revoke all on function chat_post_poll(uuid, int, text, text[], boolean, int), _chat_poll(bigint), chat_vote(bigint, int, boolean), chat_close_poll(bigint) from public, anon, authenticated;
grant execute on function chat_post_poll(uuid, int, text, text[], boolean, int), chat_vote(bigint, int, boolean), chat_close_poll(bigint) to authenticated;

-- A poll's question can't be edited, and deleting it takes the choices and votes with it.
do $$
declare src text; fixed text;
begin
  src := pg_get_functiondef('chat_edit(bigint,text)'::regprocedure);
  fixed := replace(src, '  if words = '''' and m.image_path', '  if m.poll is not null then raise exception ''A poll can''''t be changed once it''''s posted. Delete it and make a new one.''; end if;
  if words = '''' and m.image_path');
  if fixed = src then raise exception 'Nothing to change in chat_edit'; end if;
  execute fixed;
  src := pg_get_functiondef('chat_delete(bigint)'::regprocedure);
  fixed := replace(replace(src, 'move = null,', 'move = null, poll = null,'), '  delete from chat_mentions where', '  delete from chat_votes where message_id = p_id;
  delete from chat_mentions where');
  if fixed not like '%poll = null%' or fixed not like '%chat_votes%' then raise exception 'Nothing to change in chat_delete'; end if;
  execute fixed;
end $$;
