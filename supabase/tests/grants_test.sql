-- Column grants the app depends on (0031, 0032). Compare with the live database using the
-- query in docs/BETA.md ("Check live grants") after applying migrations.

\ir helpers.sql

do $$
begin
  perform t.check('players can set is_spoiler when posting',
    has_column_privilege('authenticated', 'public.community_posts', 'is_spoiler', 'INSERT'));
  perform t.check('players can change is_spoiler when editing',
    has_column_privilege('authenticated', 'public.community_posts', 'is_spoiler', 'UPDATE'));
  perform t.check('players can post photos and link a tournament',
    has_column_privilege('authenticated', 'public.community_posts', 'images', 'INSERT')
    and has_column_privilege('authenticated', 'public.community_posts', 'tournament_id', 'INSERT'));
  perform t.check('no table-wide INSERT on profiles',
    not has_table_privilege('authenticated', 'public.profiles', 'INSERT')
    or not has_column_privilege('authenticated', 'public.profiles', 'banned_until', 'INSERT'));
  perform t.check('players cannot set protected profile columns',
    not has_column_privilege('authenticated', 'public.profiles', 'banned_until', 'INSERT')
    and not has_column_privilege('authenticated', 'public.profiles', 'age_band', 'INSERT')
    and not has_column_privilege('authenticated', 'public.profiles', 'birth_month', 'INSERT')
    and not has_column_privilege('authenticated', 'public.profiles', 'terms_version', 'INSERT')
    and not has_column_privilege('authenticated', 'public.profiles', 'gender', 'INSERT'));
  perform t.check('players can still create their profile',
    has_column_privilege('authenticated', 'public.profiles', 'username', 'INSERT')
    and has_column_privilege('authenticated', 'public.profiles', 'play_times', 'INSERT'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'grant tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'grant tests failed: % of %', v_failed, v_total;
  end if;
end $$;
