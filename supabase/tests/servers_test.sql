-- Tests for 0038_scrim_servers.sql. Own fixtures: ids …15NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1500 + n)::text
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@srv.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;
create function t.team(k integer) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0001-0000000015' || lpad(k::text, 2, '0'))::uuid
$$;
create function t.mkteam(k integer, p_name text, p_tag text) returns void language plpgsql as $$
begin
  for i in 1..5 loop
    perform t.mk(10 * k + i, lower(p_tag) || '_s' || i);
  end loop;
  insert into public.teams (id, game_id, name, tag, region, captain_id)
  values (t.team(k), 'valorant', p_name, p_tag, 'india_south', t.u(10 * k + 1)::uuid);
  insert into public.team_members (team_id, profile_id, game_id, role)
  select t.team(k), t.u(10 * k + i)::uuid, 'valorant', case when i = 1 then 'captain' else 'player' end
  from generate_series(1, 5) i;
end $$;
create function t.cap(k integer) returns text language sql immutable as $$ select t.u(10 * k + 1) $$;

do $$
begin
  perform t.mkteam(1, 'Server Owls', 'SOWL');
  perform t.mkteam(2, 'Server Kings', 'SKNG');
  delete from public.gg_rate_events;
end $$;

do $$
declare
  v_open uuid;
  v_chal uuid;
begin
  -- Team servers
  perform t.expect_ok('the captain picks servers', t.cap(1),
    format($q$select public.set_team_servers(%L, array['singapore','mumbai','singapore'])$q$, t.team(1)));
  perform t.check('saved in the chosen order, without repeats',
    (select servers = array['singapore','mumbai'] from public.teams where id = t.team(1)));
  perform t.expect_fail('a server the game doesn''t have is refused', t.cap(1),
    format($q$select public.set_team_servers(%L, array['dubai'])$q$, t.team(1)), '22023');
  perform t.expect_fail('a player can''t change them', t.u(12),
    format($q$select public.set_team_servers(%L, array['mumbai'])$q$, t.team(1)), '42501');

  -- Scrim server
  v_open := t.val(t.cap(1), $q$select public.post_scrim('00000000-0000-0000-0001-000000001501', now() + interval '1 day', 'bo1', null, null, null)$q$)::uuid;
  perform t.expect_ok('the host sets the server', t.cap(1), format($q$select public.set_scrim_server(%L, 'mumbai')$q$, v_open));
  perform t.check('saved', (select server = 'mumbai' from public.scrims where id = v_open));
  perform t.expect_fail('an unknown server is refused', t.cap(1), format($q$select public.set_scrim_server(%L, 'mars')$q$, v_open), '22023');
  perform t.expect_fail('another captain can''t set it', t.cap(2), format($q$select public.set_scrim_server(%L, 'tokyo')$q$, v_open), '42501');
  perform t.expect_ok('the host can clear it', t.cap(1), format('select public.set_scrim_server(%L, null)', v_open));

  -- Booked: changing it tells the other team
  v_chal := t.val(t.cap(1), format($q$select public.challenge_team(%L, %L, now() + interval '2 days', 'bo3', null)$q$, t.team(1), t.team(2)))::uuid;
  perform t.exec(t.cap(2), format('select public.respond_challenge(%L, true)', v_chal));
  delete from public.notifications where recipient_id = t.cap(2)::uuid;
  perform t.exec(t.cap(1), format($q$select public.set_scrim_server(%L, 'singapore')$q$, v_chal));
  perform t.check('changing the server of a booked scrim notifies the other captain',
    exists (select 1 from public.notifications where recipient_id = t.cap(2)::uuid and title = 'SOWL changed the server to Singapore'));
  perform t.exec(t.cap(1), format('select public.cancel_scrim(%L)', v_chal));
  perform t.exec(t.cap(1), format('select public.cancel_scrim(%L)', v_open));

  -- Moving game keeps only the servers the new game has
  perform t.exec(t.cap(1), format($q$select public.set_team_servers(%L, array['mumbai','bahrain'])$q$, t.team(1)));
  perform t.expect_ok('the team moves to CS2', t.cap(1), format($q$select public.change_team_game(%L, 'cs2')$q$, t.team(1)));
  perform t.check('servers CS2 doesn''t have are dropped', (select servers = array['mumbai'] from public.teams where id = t.team(1)));

  perform t.check('the server list helper is closed to players',
    not has_function_privilege('authenticated', 'public.gg_game_servers(text)', 'execute'));
  perform t.check('players can run the setters',
    has_function_privilege('authenticated', 'public.set_team_servers(uuid, text[])', 'execute')
    and has_function_privilege('authenticated', 'public.set_scrim_server(uuid, text)', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'server tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'server tests failed: % of %', v_failed, v_total;
  end if;
end $$;
