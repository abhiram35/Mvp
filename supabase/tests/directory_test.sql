-- Tests for 0023_player_directory.sql: list_players (Find players on the Friends screen).
-- Runs after age_content_test.sql in the same scratch database (own fixtures: ids 0000…05NN).
-- Plain SQL; every check is recorded in t.results, the final DO block fails if a single check failed.

\ir helpers.sql

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────────────
create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-000000000' || (500 + n)::text
$$;
-- A player who has done the age step (adult unless p_teen), with these games.
create function t.mk(n integer, p_name text, p_display text, p_games text[], p_region text default 'india_north',
                     p_aged boolean default true, p_teen boolean default false) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => case when p_teen then 15 else 25 end))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@dir.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, p_display, p_region);
  insert into public.profile_games (profile_id, game_id) select t.u(n)::uuid, g from unnest(p_games) g;
  if p_aged then
    perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                  extract(year from born)::int, extract(month from born)::int, 'v1'));
  end if;
end $$;
-- The usernames list_players returns, in order.
create function t.names(p_who text, p_call text) returns text[] language sql as $$
  select coalesce(t.val(p_who, 'select array_agg(j -> ''profile'' ->> ''username'') from ' || p_call || ' j'), '{}')::text[]
$$;

-- ── Fixtures ────────────────────────────────────────────────────────────────────────────────────────
-- 1 me (valorant, cs2; india_north). Others: see the names.
do $$
begin
  perform t.mk(1,  'dir_me',        'Me',            array['valorant','cs2']);
  perform t.mk(2,  'dir_two_games', 'Two Games',     array['valorant','cs2','bgmi'], 'europe');
  perform t.mk(3,  'dir_one_game',  'One Game',      array['cs2'], 'europe');
  perform t.mk(4,  'dir_region',    'Same Region',   array['bgmi']);
  perform t.mk(5,  'dir_far',       'Far Away',      array['bgmi'], 'europe');
  perform t.mk(6,  'dir_noage',     'No Age Step',   array['valorant'], 'india_north', false);
  perform t.mk(7,  'dir_paused',    'Paused',        array['valorant']);
  perform t.mk(8,  'dir_blocked',   'I Blocked',     array['valorant']);
  perform t.mk(9,  'dir_blocker',   'Blocked Me',    array['valorant']);
  perform t.mk(10, 'dir_friend',    'Already Friend', array['valorant']);
  perform t.mk(11, 'dir_sent',      'Sent To',       array['bgmi'], 'europe');
  perform t.mk(12, 'dir_incoming',  'Wants Me',      array['bgmi'], 'europe');
  perform t.mk(13, 'dir_teen',      'Teen Player',   array['bgmi'], 'europe', true, true);
  perform t.mk(14, 'dir_xpct',      'Percent%Name',  array['bgmi'], 'europe');
  perform t.mk(15, 'dirxunder',     'No Underscore', array['bgmi'], 'europe');
  perform t.mk(16, 'dir_two',       'Exact Name',    array['bgmi'], 'europe');
  perform t.mk(17, 'dir_safari',    'Safari',        array['valorant','cs2']);

  update public.profiles set banned_until = now() + interval '3 days' where id = t.u(7)::uuid;
  insert into public.blocks (blocker_id, blocked_id) values (t.u(1)::uuid, t.u(8)::uuid), (t.u(9)::uuid, t.u(1)::uuid);
  insert into public.friendships (requester_id, addressee_id, status) values
    (t.u(1)::uuid, t.u(10)::uuid, 'accepted'),
    (t.u(1)::uuid, t.u(11)::uuid, 'pending'),
    (t.u(12)::uuid, t.u(1)::uuid, 'pending');
  delete from public.gg_rate_events;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Who can call it
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  perform t.expect_fail('anon cannot list players', 'anon', 'select * from public.list_players()', '42501');
  perform t.expect_fail('players without the age step are asked for it', t.u(6),
    'select * from public.list_players()', 'P0001', 'age_required');
  perform t.expect_ok('a signed-in player can list players', t.u(1), 'select * from public.list_players()');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Who is listed
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  me text := t.u(1);
  n text[];
begin
  -- Everyone else in the scratch DB matches "dir_" too, so look only at this file's players.
  n := t.names(me, 'public.list_players(''dir'', 50)');
  perform t.check('lists players I can add', n @> array['dir_two_games','dir_one_game','dir_region','dir_far','dir_teen'], n::text);
  perform t.check('never lists me', not ('dir_me' = any (n)));
  perform t.check('hides players who have not done the age step', not ('dir_noage' = any (n)));
  perform t.check('hides paused players', not ('dir_paused' = any (n)));
  perform t.check('hides players I blocked', not ('dir_blocked' = any (n)));
  perform t.check('hides players who blocked me', not ('dir_blocker' = any (n)));
  perform t.check('hides friends (they are on the Friends tab)', not ('dir_friend' = any (n)));
  perform t.check('keeps pending requests both ways', n @> array['dir_sent','dir_incoming'], n::text);

  n := t.names(t.u(9), 'public.list_players(''dir_me'')');
  perform t.check('the blocker does not see me either', not ('dir_me' = any (n)), n::text);
  n := t.names(t.u(2), 'public.list_players(''dir_paused'')');
  perform t.check('nobody sees paused players', cardinality(n) = 0, n::text);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. What a row holds
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  me text := t.u(1);
  v jsonb;
begin
  v := t.val(me, $q$select j from public.list_players('dir_two_games') j limit 1$q$)::jsonb;
  perform t.check('profile has only the public columns',
    (select array_agg(k order by k) from jsonb_object_keys(v -> 'profile') k)
      = array['avatar_url','bio','created_at','display_name','has_mic','id','languages','play_style','play_times','region','username'],
    (v -> 'profile')::text);
  perform t.check('no friendship → null', v -> 'friendship' = 'null'::jsonb, v::text);
  perform t.check('games: shared ones first, at most 3', v -> 'games' = '["cs2","valorant","bgmi"]'::jsonb, (v -> 'games')::text);
  perform t.check('shared_games counts my games they play', (v ->> 'shared_games')::int = 2, v::text);

  v := t.val(me, $q$select j from public.list_players('dir_sent') j limit 1$q$)::jsonb;
  perform t.check('sent request: pending, requested by me',
    v -> 'friendship' ->> 'status' = 'pending' and v -> 'friendship' ->> 'requester_id' = me
    and (v -> 'friendship' ->> 'id') is not null, v::text);
  v := t.val(me, $q$select j from public.list_players('dir_incoming') j limit 1$q$)::jsonb;
  perform t.check('incoming request: pending, requested by them',
    v -> 'friendship' ->> 'requester_id' = t.u(12), v::text);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Order, search and paging
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  me text := t.u(1);
  n text[];
begin
  n := t.names(me, 'public.list_players(''dir_'', 50)');
  perform t.check('most shared games first, then my region, then the rest',
    array_position(n, 'dir_two_games') < array_position(n, 'dir_one_game')
    and array_position(n, 'dir_one_game') < array_position(n, 'dir_region')
    and array_position(n, 'dir_region') < array_position(n, 'dir_far'), n::text);

  n := t.names(me, 'public.list_players(''  @Dir_One_Game  '')');
  perform t.check('search ignores case, spaces and a leading @', n = array['dir_one_game'], n::text);
  n := t.names(me, 'public.list_players(''same reg'')');
  perform t.check('search matches the display name', n = array['dir_region'], n::text);
  n := t.names(me, 'public.list_players(''dir_two'', 50)');
  perform t.check('an exact username comes first, before better matches', n = array['dir_two','dir_two_games'], n::text);
  -- "Far Away" starts with "far"; dir_safari only contains it, though it shares more games with me.
  n := t.names(me, 'public.list_players(''far'', 50)');
  perform t.check('a name that starts with the search comes before one that only contains it',
    n = array['dir_far','dir_safari'], n::text);
  n := t.names(me, 'public.list_players(''%'', 50)');
  perform t.check('% is matched literally', n = array['dir_xpct'], n::text);
  n := t.names(me, 'public.list_players(''dirx_'', 50)');
  perform t.check('_ is matched literally', cardinality(n) = 0, n::text);
  n := t.names(me, 'public.list_players(''dirx'', 50)');
  perform t.check('substring search still works without wildcards', n = array['dirxunder'], n::text);
  n := t.names(me, 'public.list_players(''nobody-has-this-name'')');
  perform t.check('no match → no rows', cardinality(n) = 0, n::text);

  perform t.check('paging: limit and offset walk the same order',
    t.names(me, 'public.list_players(''dir_'', 2, 0)') || t.names(me, 'public.list_players(''dir_'', 2, 2)')
      = (t.names(me, 'public.list_players(''dir_'', 4)')));
  perform t.check('limit is capped at 50', (t.val(me, 'select count(*) from public.list_players(null, 1000)'))::int <= 50);
  perform t.check('a blank search lists everyone', (t.val(me, $q$select count(*) from public.list_players('   ')$q$))::int > 0);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Privileges
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  perform t.check('list_players is SECURITY DEFINER with a pinned search_path',
    exists (select 1 from pg_proc where proname = 'list_players' and prosecdef
            and array_to_string(proconfig, ',') like '%search_path%'));
  perform t.check('anon has no execute on list_players',
    not has_function_privilege('anon', 'public.list_players(text, integer, integer)', 'execute'));
  perform t.check('authenticated can execute list_players',
    has_function_privilege('authenticated', 'public.list_players(text, integer, integer)', 'execute'));
end $$;

-- ── Summary ─────────────────────────────────────────────────────────────────────────────────────────
select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'player directory tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'player directory tests failed: % of %', v_failed, v_total;
  end if;
end $$;
