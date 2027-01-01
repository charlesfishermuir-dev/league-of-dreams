-- A player who has already played today stays locked, even if MLB then trades him to a club that hasn't started.
-- Before this, the lock only looked at his new club's games, so a manager could start him after seeing what he'd done.
create or replace function _locked(p_player int, p_day date) returns boolean
  language sql stable set search_path = public
as $$
  select p_day < _today() or exists (
    select 1 from players p join mlb_games g on p.team_id in (g.home_team, g.away_team)
    where p.id = p_player and g.day = p_day and coalesce(g.detail, '') not in ('Postponed', 'Cancelled')
      and (g.state in ('Live', 'Final') or g.start_at - interval '1 minute' <= _now()))
    or exists (select 1 from player_lines l where l.day = p_day and l.player_id = p_player);
$$;
