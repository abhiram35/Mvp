-- Tests for 0025_gender_duo.sql: private gender + "who I duo with", matched both ways in find_squadmates.
-- Runs after friend_count_test.sql in the same scratch database (own fixtures: ids …07NN).

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-000000000' || (700 + n)::text
$$;
-- A player who plays valorant, has done the age step (unless p_aged is false) and set gender + duo_with.
create function t.mk(n integer, p_name text, p_gender text, p_with text[], p_aged boolean default true) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@duo.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  insert into public.profile_games (profile_id, game_id) values (t.u(n)::uuid, 'valorant');
  if p_aged then
    perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                  extract(year from born)::int, extract(month from born)::int, 'v1'));
  end if;
  perform t.exec(t.u(n), format('select public.set_duo_identity(%L, %L::text[])', p_gender, p_with));
end $$;
-- Usernames find_squadmates shows this player (only this file's players: their names start with gd_).
create function t.sees(p_who text) returns text[] language sql as $$
  select coalesce(t.val(p_who,
    $q$select array_agg(j -> 'profile' ->> 'username' order by j -> 'profile' ->> 'username')
       from public.find_squadmates('valorant', null, null, null, 100) j
       where j -> 'profile' ->> 'username' like 'gd\_%'$q$), '{}')::text[]
$$;

do $$
begin
  perform t.mk(1, 'gd_w_only_women', 'woman', '{woman}');
  perform t.mk(2, 'gd_w_anyone', 'woman', '{}');
  perform t.mk(3, 'gd_m_anyone', 'man', '{}');
  perform t.mk(4, 'gd_nb_women_nb', 'non_binary', '{woman,non_binary}');
  perform t.mk(5, 'gd_unsaid', null, '{}');
  perform t.mk(6, 'gd_private', 'prefer_not', '{}');
  perform t.mk(7, 'gd_no_age', 'man', '{}', false);
  delete from public.gg_rate_events;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Matching holds both ways
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  n text[];
begin
  n := t.sees(t.u(3));
  perform t.check('a man who duos with anyone sees women who duo with anyone and players who keep it private',
    n = array['gd_private','gd_unsaid','gd_w_anyone'], n::text);
  perform t.check('a woman who only duos with women never appears to a man', not ('gd_w_only_women' = any (n)));

  n := t.sees(t.u(1));
  perform t.check('a woman who only duos with women sees only women open to her', n = array['gd_w_anyone'], n::text);

  n := t.sees(t.u(4));
  perform t.check('women + non-binary: sees the woman open to anyone, not the women-only one', n = array['gd_w_anyone'], n::text);

  n := t.sees(t.u(2));
  perform t.check('a woman open to anyone sees everyone open to her',
    n = array['gd_m_anyone','gd_nb_women_nb','gd_private','gd_unsaid','gd_w_only_women'], n::text);

  n := t.sees(t.u(5));
  perform t.check('a player who did not answer meets only players who duo with anyone',
    n = array['gd_m_anyone','gd_private','gd_w_anyone'], n::text);
  n := t.sees(t.u(6));
  perform t.check('prefer not to say: same as not answering',
    n = array['gd_m_anyone','gd_unsaid','gd_w_anyone'], n::text);

  perform t.check('players without the age step are never listed', not ('gd_no_age' = any (t.sees(t.u(2)))));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Privacy
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v jsonb;
begin
  perform t.expect_fail('players cannot read anyone''s gender', t.u(3),
    format('select gender from public.profiles where id = %L', t.u(2)), '42501');
  perform t.expect_fail('players cannot read anyone''s duo preference', t.u(3),
    format('select duo_with from public.profiles where id = %L', t.u(2)), '42501');
  perform t.expect_fail('players cannot write gender directly', t.u(3),
    format($q$update public.profiles set gender = 'woman' where id = %L$q$, t.u(3)), '42501');

  v := t.val(t.u(2), $q$select j from public.find_squadmates('valorant', null, null, null, 100) j limit 1$q$)::jsonb;
  perform t.check('find_squadmates returns only public profile columns',
    (select array_agg(k order by k) from jsonb_object_keys(v -> 'profile') k)
      = array['avatar_url','bio','created_at','display_name','has_mic','id','languages','play_style','play_times','region','username'],
    (v -> 'profile')::text);

  v := t.val(t.u(4), 'select public.get_my_profile()')::jsonb;
  perform t.check('the owner reads their own gender and duo preference',
    v ->> 'gender' = 'non_binary' and v -> 'duo_with' = '["non_binary","woman"]'::jsonb, v::text);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. set_duo_identity
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v jsonb;
begin
  v := t.val(t.u(3), $q$select public.set_duo_identity('man', array['woman','woman','non_binary'])$q$)::jsonb;
  perform t.check('duplicates dropped and sorted', v = '{"gender":"man","duo_with":["non_binary","woman"]}'::jsonb, v::text);
  v := t.val(t.u(3), 'select public.set_duo_identity(null, null)')::jsonb;
  perform t.check('null clears gender, null preference = anyone', v = '{"gender":null,"duo_with":[]}'::jsonb, v::text);
  perform t.expect_fail('unknown gender refused', t.u(3), $q$select public.set_duo_identity('robot', '{}')$q$, '22023');
  perform t.expect_fail('unknown preference refused', t.u(3), $q$select public.set_duo_identity('man', array['prefer_not'])$q$, '22023');
  perform t.expect_fail('anon refused', 'anon', $q$select public.set_duo_identity('man', '{}')$q$, '42501');
  perform t.check('SECURITY DEFINER with a pinned search_path',
    exists (select 1 from pg_proc where proname = 'set_duo_identity' and prosecdef
            and array_to_string(proconfig, ',') like '%search_path%'));
  perform t.check('anon has no execute on set_duo_identity',
    not has_function_privilege('anon', 'public.set_duo_identity(text, text[])', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'gender + duo tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'gender + duo tests failed: % of %', v_failed, v_total;
  end if;
end $$;
