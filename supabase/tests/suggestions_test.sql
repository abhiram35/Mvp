-- Tests for 0027_friend_suggestions.sql: suggest_friends ("Suggested for you" on the Friends screen).
-- Runs after community_media_test.sql (own fixtures: ids …09NN). Earlier suites' players are still in
-- the scratch database, so checks look at these fixtures, not at the whole list.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-000000000' || (900 + n)::text
$$;
create function t.mk(n integer, p_name text, p_games text[] default '{}', p_region text default 'europe',
                     p_aged boolean default true) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@sugg.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), p_region);
  insert into public.profile_games (profile_id, game_id) select t.u(n)::uuid, g from unnest(p_games) g;
  if p_aged then
    perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                  extract(year from born)::int, extract(month from born)::int, 'v1'));
  end if;
end $$;
-- suggest_friends rows for this player, keyed by username.
create function t.sugg(p_who text) returns jsonb language sql as $$
  select coalesce(t.val(p_who, $q$select jsonb_object_agg(j -> 'profile' ->> 'username', j) from public.suggest_friends(30) j$q$), '{}')::jsonb
$$;

do $$
declare
  v_conv uuid;
  v_team uuid;
begin
  perform t.mk(1,  'sg_me',       array['rdr2','witcher_3'], 'southeast_asia');
  perform t.mk(2,  'sg_friend_a');
  perform t.mk(3,  'sg_friend_b');
  perform t.mk(4,  'sg_fof');                                   -- friends with A and B
  perform t.mk(5,  'sg_chatted');
  perform t.mk(6,  'sg_teammate');
  perform t.mk(7,  'sg_gamer',    array['rdr2','witcher_3']);
  perform t.mk(8,  'sg_neighbour', '{}', 'southeast_asia');
  perform t.mk(9,  'sg_sent',     array['rdr2']);
  perform t.mk(10, 'sg_blocked',  array['rdr2']);
  perform t.mk(11, 'sg_noage',    '{}', 'europe', false);       -- friend of A
  perform t.mk(12, 'sg_paused');                                 -- friend of A
  perform t.mk(13, 'sg_blocker');                                -- friend of A, blocked me
  perform t.mk(14, 'sg_speaker');

  update public.profiles set languages = array['tamil','english'] where id = t.u(1)::uuid;
  update public.profiles set languages = array['tamil'] where id = t.u(14)::uuid;
  update public.profiles set banned_until = now() + interval '3 days' where id = t.u(12)::uuid;
  insert into public.friendships (requester_id, addressee_id, status) values
    (t.u(1)::uuid, t.u(2)::uuid, 'accepted'),
    (t.u(3)::uuid, t.u(1)::uuid, 'accepted'),
    (t.u(2)::uuid, t.u(4)::uuid, 'accepted'),
    (t.u(4)::uuid, t.u(3)::uuid, 'accepted'),
    (t.u(2)::uuid, t.u(11)::uuid, 'accepted'),
    (t.u(2)::uuid, t.u(12)::uuid, 'accepted'),
    (t.u(2)::uuid, t.u(13)::uuid, 'accepted'),
    (t.u(1)::uuid, t.u(9)::uuid, 'pending');
  insert into public.blocks (blocker_id, blocked_id) values (t.u(1)::uuid, t.u(10)::uuid), (t.u(13)::uuid, t.u(1)::uuid);

  insert into public.conversations (is_group) values (false) returning id into v_conv;
  insert into public.conversation_members (conversation_id, profile_id) values (v_conv, t.u(1)::uuid), (v_conv, t.u(5)::uuid);

  insert into public.teams (game_id, name, tag, region, captain_id)
  values ('valorant', 'Suggest Squad', 'SGS', 'southeast_asia', t.u(1)::uuid) returning id into v_team;
  insert into public.team_members (team_id, profile_id, game_id, role)
  values (v_team, t.u(1)::uuid, 'valorant', 'captain'), (v_team, t.u(6)::uuid, 'valorant', 'player')
  on conflict do nothing;
  delete from public.gg_rate_events;
end $$;

do $$
declare
  me text := t.u(1);
  s jsonb := t.sugg(t.u(1));
  first_name text;
begin
  perform t.expect_fail('anon cannot ask for suggestions', 'anon', 'select * from public.suggest_friends()', '42501');
  perform t.expect_fail('players without the age step are asked for it', t.u(11),
    'select * from public.suggest_friends()', 'P0001', 'age_required');

  first_name := t.val(me, $q$select j -> 'profile' ->> 'username' from public.suggest_friends(30) j limit 1$q$);
  perform t.check('two mutual friends rank first', first_name = 'sg_fof', first_name);
  perform t.check('mutual friends are counted', (s -> 'sg_fof' ->> 'mutual_friends')::int = 2, s ->> 'sg_fof');
  perform t.check('people I chatted with are suggested', (s -> 'sg_chatted' ->> 'chatted')::boolean, s ->> 'sg_chatted');
  perform t.check('teammates are suggested', (s -> 'sg_teammate' ->> 'teammate')::boolean, s ->> 'sg_teammate');
  perform t.check('players of my games are suggested', (s -> 'sg_gamer' ->> 'shared_games')::int = 2
    and s -> 'sg_gamer' -> 'games' = '["rdr2", "witcher_3"]'::jsonb, s ->> 'sg_gamer');
  perform t.check('players in my region are suggested', (s -> 'sg_neighbour' ->> 'same_region')::boolean, s ->> 'sg_neighbour');
  perform t.check('a shared language is flagged', (s -> 'sg_speaker' ->> 'same_language')::boolean, s ->> 'sg_speaker');

  perform t.check('me, friends and pending requests are left out',
    not (s ? 'sg_me' or s ? 'sg_friend_a' or s ? 'sg_friend_b' or s ? 'sg_sent'), (select string_agg(k, ',') from jsonb_object_keys(s) k));
  perform t.check('blocks either way are left out', not (s ? 'sg_blocked' or s ? 'sg_blocker'));
  perform t.check('paused players and players without the age step are left out', not (s ? 'sg_paused' or s ? 'sg_noage'));
  perform t.check('only public profile columns are returned',
    (select bool_and((j -> 'profile') ?| array['banned_until','birth_month','age_band','gender','duo_with','terms_version'] = false)
       from public.suggest_friends(30) j where false) is null
    and not ((s -> 'sg_fof' -> 'profile') ?| array['banned_until','birth_month','age_band','gender','duo_with']));
  perform t.check('the limit is capped at 30',
    t.val(me, 'select count(*) from public.suggest_friends(500)')::int <= 30);
  perform t.check('the blocked player sees no suggestion of me',
    not (t.sugg(t.u(13)) ? 'sg_me'));
  perform t.check('anon has no execute', not has_function_privilege('anon', 'public.suggest_friends(integer)', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'friend suggestion tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'friend suggestion tests failed: % of %', v_failed, v_total;
  end if;
end $$;
