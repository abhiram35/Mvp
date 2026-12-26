-- Tests for 0024_friend_count.sql: get_friend_count. Runs after directory_test.sql (own fixtures: ids …06NN).

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-000000000' || (600 + n)::text
$$;

do $$
declare
  i integer;
begin
  for i in 1 .. 5 loop
    insert into auth.users (id, email) values (t.u(i)::uuid, 'fc' || i || '@count.invalid');
    insert into public.profiles (id, username, display_name, region) values (t.u(i)::uuid, 'fc_player' || i, 'Player ' || i, 'india_north');
  end loop;
  insert into public.friendships (requester_id, addressee_id, status) values
    (t.u(1)::uuid, t.u(2)::uuid, 'accepted'),
    (t.u(3)::uuid, t.u(1)::uuid, 'accepted'),
    (t.u(1)::uuid, t.u(4)::uuid, 'pending');
end $$;

do $$
begin
  perform t.check('counts accepted friendships both ways, not pending ones',
    t.val(t.u(5), format('select public.get_friend_count(%L)', t.u(1)))::int = 2);
  perform t.check('works for my own profile', t.val(t.u(1), format('select public.get_friend_count(%L)', t.u(1)))::int = 2);
  perform t.check('a player with no friends has 0', t.val(t.u(5), format('select public.get_friend_count(%L)', t.u(5)))::int = 0);
  perform t.check('the other side of a friendship counts it too', t.val(t.u(1), format('select public.get_friend_count(%L)', t.u(2)))::int = 1);
  perform t.check('an unknown id has 0', t.val(t.u(1), $q$select public.get_friend_count('00000000-0000-0000-0000-000000000999')$q$)::int = 0);
  perform t.expect_fail('anon cannot call it', 'anon', format('select public.get_friend_count(%L)', t.u(1)), '42501');
  perform t.check('SECURITY DEFINER with a pinned search_path',
    exists (select 1 from pg_proc where proname = 'get_friend_count' and prosecdef
            and array_to_string(proconfig, ',') like '%search_path%'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'friend count tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'friend count tests failed: % of %', v_failed, v_total;
  end if;
end $$;
