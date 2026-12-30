-- League chat. Only someone on the manager list (team_managers) can read anything here, and every change goes
-- through a function below, which checks who is asking. Nobody's email is ever stored in or returned by these tables.

create table chat_channels (
  id         serial primary key,
  slug       text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 30),
  topic      text not null default '' check (length(topic) <= 120),
  archived   boolean not null default false,
  position   int not null default 0,
  created_at timestamptz not null default now()
);
insert into chat_channels (slug, topic, position) values
  ('general', 'Anything about the league', 1),
  ('trash-talk', 'Say it here', 2),
  ('trade-block', 'Who you would move and what you want', 3),
  ('draft', 'Prospects, picks and the lottery', 4);

create sequence chat_rev;  -- goes up on every change, so a phone that was offline can ask for everything it missed

create table chat_messages (
  id           bigint generated always as identity primary key,
  channel_id   int not null references chat_channels(id),
  author_id    uuid references auth.users(id) on delete set null,
  client_id    uuid not null,                       -- made on the sender's device before sending, so a retry can't post twice
  franchise_id int not null references franchises(id),
  author       text not null,                       -- the manager's name when it was posted
  body         text not null default '' check (length(body) <= 2000),
  image_path   text,
  image_w      int check (image_w between 1 and 10000),
  image_h      int check (image_h between 1 and 10000),
  reply_to     bigint references chat_messages(id),
  created_at   timestamptz not null default now(),
  edited_at    timestamptz,
  deleted_at   timestamptz,
  pinned_at    timestamptz,
  rev          bigint not null default 0,
  unique (author_id, client_id),
  check (deleted_at is null or (body = '' and image_path is null and pinned_at is null))
);
create index on chat_messages (channel_id, id desc);
create index on chat_messages (rev);
create index on chat_messages (author_id, created_at desc);
create index on chat_messages (image_path) where image_path is not null;

create table chat_reactions (
  message_id   bigint not null references chat_messages(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  franchise_id int not null references franchises(id),
  emoji        text not null,
  primary key (message_id, user_id, emoji)
);
create table chat_mentions (
  message_id   bigint not null references chat_messages(id) on delete cascade,
  franchise_id int not null references franchises(id),
  primary key (message_id, franchise_id)
);
create table chat_reads (
  user_id      uuid not null references auth.users(id) on delete cascade,
  channel_id   int not null references chat_channels(id),
  last_read_id bigint not null default 0,
  primary key (user_id, channel_id)
);

-- ---------- who may read ----------
create function chat_member() returns boolean
  language sql stable security definer set search_path = public
as $$ select auth.uid() is not null and my_franchise() is not null $$;

alter table chat_channels  enable row level security;
alter table chat_messages  enable row level security;
alter table chat_reactions enable row level security;
alter table chat_mentions  enable row level security;
alter table chat_reads     enable row level security;
create policy "managers read" on chat_channels  for select to authenticated using ((select chat_member()));
create policy "managers read" on chat_messages  for select to authenticated using ((select chat_member()));
create policy "managers read" on chat_reactions for select to authenticated using ((select chat_member()));
create policy "managers read" on chat_mentions  for select to authenticated using ((select chat_member()));
create policy "own marks"     on chat_reads     for select to authenticated using (user_id = (select auth.uid()) and (select chat_member()));

-- A second lock: signed-out visitors have no rights on these tables at all, and managers can only read them directly.
revoke all on chat_channels, chat_messages, chat_reactions, chat_mentions, chat_reads from anon, authenticated;
revoke all on sequence chat_rev from anon, authenticated;
grant select on chat_channels, chat_messages, chat_reactions, chat_mentions, chat_reads to authenticated;

-- ---------- live updates ----------
-- Only "something changed" is sent out, never the words. Each device then asks for the change, and is checked again.
create policy "managers listen" on realtime.messages for select to authenticated
  using ((select realtime.topic()) = 'chat' and extension = 'broadcast' and (select public.chat_member()));

create function _chat_nudge() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  perform realtime.send(jsonb_build_object('at', now()), 'changed', 'chat', true);
  return null;
end $$;
create trigger chat_messages_nudge after insert or update on chat_messages for each statement execute function _chat_nudge();
create trigger chat_channels_nudge after insert or update on chat_channels for each statement execute function _chat_nudge();

-- ---------- helpers ----------
/* One change at a time, so changes always become visible in the order they are numbered and none can be skipped. */
create function _chat_begin() returns int
  language plpgsql set search_path = public
as $$
declare team int := my_franchise();
begin
  if auth.uid() is null or team is null then raise exception 'Only league managers can use the chat.'; end if;
  perform pg_advisory_xact_lock(hashtext('chat'));
  return team;
end $$;

create function _chat_person(p_team int) returns text
  language sql stable set search_path = public
as $$ select manager_label from team_seasons where franchise_id = p_team order by year desc limit 1 $$;

/* Tidy text: no invisible control or direction-flipping characters (they can disguise a link), no edge spaces. */
create function _chat_clean(t text) returns text language sql immutable
as $$ select btrim(regexp_replace(coalesce(t, ''), '[\u0001-\u0008\u000B-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), E' \n\t') $$;

create function _chat_mentions(p_message bigint, p_team int, p_body text) returns void
  language sql set search_path = public
as $$
  delete from chat_mentions where message_id = p_message;
  insert into chat_mentions select p_message, f.id from franchises f
    where f.active and f.id <> p_team and strpos(lower(p_body), '@' || lower(_chat_person(f.id))) > 0;
$$;

-- ---------- what people can do ----------
create function chat_post(p_client uuid, p_channel int, p_body text, p_reply bigint default null,
                          p_image text default null, p_w int default null, p_h int default null) returns bigint
  language plpgsql security definer set search_path = public
as $$
declare team int := _chat_begin(); made bigint; words text := _chat_clean(p_body);
begin
  select id into made from chat_messages where author_id = auth.uid() and client_id = p_client;
  if made is not null then return made; end if;  -- a retry of something that did arrive

  if (select count(*) from chat_messages where author_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'You''re posting too fast. Wait a minute and try again.' using errcode = 'P0429';
  end if;
  if not exists (select 1 from chat_channels where id = p_channel and not archived) then raise exception 'That channel is closed.'; end if;
  if words = '' and p_image is null then raise exception 'Write something first.'; end if;
  if length(words) > 2000 then raise exception 'That message is too long. The limit is 2,000 characters.'; end if;
  if p_reply is not null and not exists (select 1 from chat_messages where id = p_reply and channel_id = p_channel) then
    raise exception 'The message you''re replying to isn''t in this channel.';
  end if;
  if p_image is not null and (split_part(p_image, '/', 1) <> auth.uid()::text or p_w is null or p_h is null
      or not exists (select 1 from storage.objects where bucket_id = 'chat' and name = p_image)) then
    raise exception 'That image didn''t upload. Try again.';
  end if;

  insert into chat_messages (channel_id, author_id, client_id, franchise_id, author, body, image_path, image_w, image_h, reply_to, rev)
    values (p_channel, auth.uid(), p_client, team, _chat_person(team), words, p_image, p_w, p_h, p_reply, nextval('chat_rev'))
    returning id into made;
  perform _chat_mentions(made, team, words);
  insert into chat_reads values (auth.uid(), p_channel, made)
    on conflict (user_id, channel_id) do update set last_read_id = greatest(chat_reads.last_read_id, excluded.last_read_id);
  return made;
end $$;

create function chat_edit(p_id bigint, p_body text) returns void
  language plpgsql security definer set search_path = public
as $$
declare team int := _chat_begin(); m chat_messages; words text := _chat_clean(p_body);
begin
  select * into m from chat_messages where id = p_id;
  if m.author_id is distinct from auth.uid() then raise exception 'You can only edit your own messages.'; end if;
  if m.deleted_at is not null then raise exception 'That message was deleted.'; end if;
  if words = '' and m.image_path is null then raise exception 'Write something first.'; end if;
  if length(words) > 2000 then raise exception 'That message is too long. The limit is 2,000 characters.'; end if;
  if words = m.body then return; end if;
  update chat_messages set body = words, edited_at = now(), rev = nextval('chat_rev') where id = p_id;
  perform _chat_mentions(p_id, team, words);
end $$;

/* Removes the words and the picture for good. Returns the picture's address so its file can be removed too. */
create function chat_delete(p_id bigint) returns text
  language plpgsql security definer set search_path = public
as $$
declare m chat_messages;
begin
  perform _chat_begin();
  select * into m from chat_messages where id = p_id;
  if m.id is null or m.deleted_at is not null then return null; end if;
  if m.author_id is distinct from auth.uid() and not is_admin() then raise exception 'You can only delete your own messages.'; end if;
  delete from chat_reactions where message_id = p_id;
  delete from chat_mentions where message_id = p_id;
  update chat_messages set body = '', image_path = null, image_w = null, image_h = null, pinned_at = null,
    deleted_at = now(), rev = nextval('chat_rev') where id = p_id;
  return m.image_path;
end $$;

create function chat_react(p_id bigint, p_emoji text, p_on boolean) returns void
  language plpgsql security definer set search_path = public
as $$
declare team int := _chat_begin(); n int;
begin
  if not exists (select 1 from chat_messages where id = p_id and deleted_at is null) then raise exception 'That message was deleted.'; end if;
  if p_on then
    -- An emoji only: short, with no plain letters, digits or symbols in it.
    if p_emoji is null or length(p_emoji) not between 1 and 12 or p_emoji ~ '[\u0001-\u00A0]' then raise exception 'That isn''t an emoji.'; end if;
    if (select count(*) from chat_reactions where message_id = p_id and user_id = auth.uid()) >= 10 then raise exception 'That''s enough reactions on one message.'; end if;
    insert into chat_reactions values (p_id, auth.uid(), team, p_emoji) on conflict do nothing;
  else
    delete from chat_reactions where message_id = p_id and user_id = auth.uid() and emoji = p_emoji;
  end if;
  get diagnostics n = row_count;
  if n > 0 then update chat_messages set rev = nextval('chat_rev') where id = p_id; end if;
end $$;

create function chat_mark_read(p_channel int, p_id bigint) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  if not chat_member() then raise exception 'Only league managers can use the chat.'; end if;
  insert into chat_reads values (auth.uid(), p_channel, least(p_id, (select coalesce(max(id), 0) from chat_messages where channel_id = p_channel)))
    on conflict (user_id, channel_id) do update set last_read_id = greatest(chat_reads.last_read_id, excluded.last_read_id);
end $$;

/* Per open channel: messages from others since I last looked, how many of those name me, and where I got to. */
create function chat_unread() returns table (channel_id int, unread int, mentions int, last_read bigint)
  language sql stable security definer set search_path = public
as $$
  select c.id, count(m.id)::int, count(n.message_id)::int, coalesce(r.last_read_id, 0)
  from chat_channels c
  left join chat_reads r on r.channel_id = c.id and r.user_id = auth.uid()
  left join chat_messages m on m.channel_id = c.id and m.id > coalesce(r.last_read_id, 0) and m.deleted_at is null and m.author_id is distinct from auth.uid()
  left join chat_mentions n on n.message_id = m.id and n.franchise_id = my_franchise()
  where chat_member() and not c.archived
  group by c.id, r.last_read_id
$$;

-- ---------- commissioner ----------
create function chat_pin(p_id bigint, p_on boolean) returns void
  language plpgsql security definer set search_path = public
as $$
begin
  perform _chat_begin();
  if not is_admin() then raise exception 'Only the commissioner can pin messages.'; end if;
  update chat_messages set pinned_at = case when p_on then now() end, rev = nextval('chat_rev')
    where id = p_id and deleted_at is null and (pinned_at is not null) <> p_on;
end $$;

/* Adds a channel (no id) or changes one. Returns its id. */
create function chat_save_channel(p_id int, p_name text, p_topic text, p_archived boolean) returns int
  language plpgsql security definer set search_path = public
as $$
declare made int; s text := trim(both '-' from left(trim(both '-' from regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g')), 30));
begin
  perform _chat_begin();
  if not is_admin() then raise exception 'Only the commissioner can change channels.'; end if;
  if s = '' then raise exception 'Give the channel a name with letters or numbers.'; end if;
  if length(_chat_clean(p_topic)) > 120 then raise exception 'Keep the description under 120 characters.'; end if;
  if exists (select 1 from chat_channels where slug = s and id is distinct from p_id) then raise exception 'There''s already a channel called #%.', s; end if;
  if p_archived and not exists (select 1 from chat_channels where not archived and id is distinct from p_id) then raise exception 'Keep at least one channel open.'; end if;
  if p_id is null then
    insert into chat_channels (slug, topic, position) values (s, _chat_clean(p_topic), (select coalesce(max(position), 0) + 1 from chat_channels)) returning id into made;
  else
    update chat_channels set slug = s, topic = _chat_clean(p_topic), archived = p_archived where id = p_id returning id into made;
  end if;
  return made;
end $$;

-- ---------- pictures ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('chat', 'chat', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

create function chat_may_upload() returns boolean
  language sql stable security definer set search_path = public
as $$ select chat_member() and (select count(*) from storage.objects where bucket_id = 'chat' and owner_id = auth.uid()::text and created_at > now() - interval '1 minute') < 10 $$;
/* A picture can be seen while the message it belongs to is up, and by whoever just uploaded it. */
create function chat_may_see(p_name text) returns boolean
  language sql stable security definer set search_path = public
as $$ select chat_member() and (split_part(p_name, '/', 1) = auth.uid()::text or is_admin() or exists (select 1 from chat_messages where image_path = p_name)) $$;

create policy "chat upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and split_part(name, '/', 1) = (select auth.uid())::text and public.chat_may_upload());
create policy "chat see" on storage.objects for select to authenticated
  using (bucket_id = 'chat' and public.chat_may_see(name));
create policy "chat remove" on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and (select public.chat_member()) and (split_part(name, '/', 1) = (select auth.uid())::text or (select public.is_admin())));

-- ---------- who may call what ----------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'chat\_%' or p.proname like '\_chat\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text not like '\_chat\_%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
