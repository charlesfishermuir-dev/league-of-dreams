-- The seven weekly pickups start over at midnight Eastern on Sunday night (11 pm Central), as they did on Fantrax.
-- In 2026 teams used that hour 37 times; counting from midnight Central would have refused some of those pickups.
create or replace function _claims_this_week(p_team int) returns int language sql stable set search_path = public
as $$
  select count(*)::int from transactions where franchise_id = p_team and type = 'claim' and fantrax_set_id like 'site:%'
    and occurred_at at time zone 'America/New_York' >= date_trunc('week', _now() at time zone 'America/New_York')
$$;
do $$ begin
  execute replace(pg_get_functiondef('claim_player(int, int, int)'::regprocedure), 'They reset on Monday.', 'They reset on Sunday at 11 pm Central.');
end $$;
