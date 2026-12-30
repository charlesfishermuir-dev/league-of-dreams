-- Supabase refuses an update from the website that doesn't say which rows it means. league_config has only one row
-- (id is always true), so naming it changes nothing except that saving settings, final keepers and the switch-over work.
do $$
declare
  f record; src text; fixed text;
begin
  for f in select * from (values
      ('save_league_config(jsonb)', 'from jsonb_populate_record(c, p) n);', 'from jsonb_populate_record(c, p) n) where c.id;'),
      ('finalize_keepers()', 'update league_config set keepers_final = true;', 'update league_config set keepers_final = true where id;'),
      ('go_live(boolean)', 'update league_config set live = p_on;', 'update league_config set live = p_on where id;')) v(sig, old, new) loop
    src := pg_get_functiondef(f.sig::regprocedure);
    fixed := replace(src, f.old, f.new);
    if fixed = src then raise exception 'Nothing to fix in %', f.sig; end if;
    execute fixed;
  end loop;
end $$;
