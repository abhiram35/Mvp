-- Tests for 0028_db_speedups.sql. Every other suite runs with 0028 applied, so they show the
-- policies still allow and refuse exactly what they did; this file checks the rewrite itself.

\ir helpers.sql

do $$
declare
  v_bare  integer;
  v_unidx integer;
  v_list  text;
begin
  select count(*), string_agg(tablename || '.' || policyname, ', ') into v_bare, v_list
  from pg_policies
  where schemaname = 'public'
    and (coalesce(qual, '') ~ '(?<!SELECT )auth\.(uid|role|jwt)\(\)'
         or coalesce(with_check, '') ~ '(?<!SELECT )auth\.(uid|role|jwt)\(\)');
  perform t.check('no public policy calls auth.*() per row', v_bare = 0, v_list);

  perform t.check('policies were rewritten, not dropped',
    (select count(*) from pg_policies where schemaname = 'public'
       and (coalesce(qual, '') like '%SELECT auth.uid()%' or coalesce(with_check, '') like '%SELECT auth.uid()%')) >= 75);

  select count(*), string_agg(c.conrelid::regclass || '.' || c.conname, ', ') into v_unidx, v_list
  from pg_constraint c
  where c.contype = 'f'
    and c.connamespace = 'public'::regnamespace
    and not exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]);
  perform t.check('every public foreign key has an index on its first column', v_unidx = 0, v_list);

  -- A spot check that a rewritten rule still works both ways.
  perform t.check('friendship rule keeps both checks',
    (select with_check from pg_policies where tablename = 'friendships' and policyname = 'friendships_insert')
      like '%requester_id = ( SELECT auth.uid() AS uid)%is_blocked_between(( SELECT auth.uid() AS uid), addressee_id)%');
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'speed-up tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'speed-up tests failed: % of %', v_failed, v_total;
  end if;
end $$;
