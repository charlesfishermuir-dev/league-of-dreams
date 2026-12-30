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
