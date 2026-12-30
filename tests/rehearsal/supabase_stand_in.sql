do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role authenticator login noinherit; grant anon,authenticated,service_role to authenticator; end if; end $$;
create schema auth; create schema extensions; create schema cron;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
create table cron.jobs(name text primary key, sched text, cmd text);
create function cron.schedule(n text,s text,c text) returns bigint language sql as $$ insert into cron.jobs values(n,s,c) on conflict(name) do update set sched=s,cmd=c returning 1::bigint $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
-- What the chat leans on: accounts, picture storage and live signals. Nothing is really stored or sent.
create table auth.users(id uuid primary key, email text, aud text, role text);
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create schema storage; create schema realtime;
grant usage on schema storage, realtime to anon, authenticated, service_role;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(bucket_id text, name text, owner_id text, created_at timestamptz default now());
create table realtime.messages(extension text);
create function realtime.topic() returns text language sql stable as $$ select null::text $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean) returns void language plpgsql as $$ begin end $$;
