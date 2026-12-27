-- Tests for 0029_play_now.sql and 0030_rating_prompts.sql. Own fixtures: ids …10NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1000 + n)::text
$$;
create function t.mk(n integer, p_name text, p_aged boolean default true) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@pn.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  if p_aged then
    perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                  extract(year from born)::int, extract(month from born)::int, 'v1'));
  end if;
end $$;

do $$
begin
  perform t.mk(1, 'pn_me');
  perform t.mk(2, 'pn_friend');
  perform t.mk(3, 'pn_stranger');
  perform t.mk(4, 'pn_blocked');
  perform t.mk(5, 'pn_paused');
  perform t.mk(6, 'pn_noage', false);
  insert into public.profile_games (profile_id, game_id) values (t.u(1)::uuid, 'valorant');
  insert into public.friendships (requester_id, addressee_id, status) values (t.u(1)::uuid, t.u(2)::uuid, 'accepted');
  insert into public.blocks (blocker_id, blocked_id) values (t.u(4)::uuid, t.u(1)::uuid);
  delete from public.gg_rate_events;
end $$;

do $$
declare
  me text := t.u(1);
  v jsonb;
  names text;
begin
  perform t.expect_fail('anon cannot go live', 'anon', $q$select public.set_play_now('valorant')$q$, '42501');
  perform t.expect_fail('players without the age step are asked for it', t.u(6), $q$select public.set_play_now('valorant')$q$, 'P0001', 'age_required');
  perform t.expect_fail('unknown games are refused', me, $q$select public.set_play_now('nope')$q$, '22023');
  perform t.expect_fail('under 15 minutes is refused', me, $q$select public.set_play_now('valorant', 5)$q$, '22023');
  perform t.expect_fail('over 4 hours is refused', me, $q$select public.set_play_now('valorant', 600)$q$, '22023');
  perform t.expect_fail('long notes are refused', me, format('select public.set_play_now(%L, 60, %L)', 'valorant', repeat('x', 81)), '22023');

  v := t.val(me, $q$select public.set_play_now('valorant', 60, '  need a duelist  ')$q$)::jsonb;
  perform t.check('going live returns the game, end time and trimmed note',
    v ->> 'game_id' = 'valorant' and v ->> 'note' = 'need a duelist'
    and (v ->> 'until')::timestamptz between now() + interval '59 minutes' and now() + interval '61 minutes', v::text);
  perform t.check('get_my_play_now shows it', (t.val(me, 'select public.get_my_play_now()')::jsonb) ->> 'game_id' = 'valorant');
  perform t.expect_ok('going live again replaces it', me, $q$select public.set_play_now('cs2', 30)$q$);
  perform t.check('only one entry per player', (select count(*) from public.play_now where profile_id = me::uuid) = 1
    and (select game_id from public.play_now where profile_id = me::uuid) = 'cs2');

  -- Others go live (the paused player was live before being paused).
  perform t.exec(t.u(2), $q$select public.set_play_now('valorant', 60)$q$);
  perform t.exec(t.u(3), $q$select public.set_play_now('bgmi', 60)$q$);
  perform t.exec(t.u(4), $q$select public.set_play_now('valorant', 60)$q$);
  perform t.exec(t.u(5), $q$select public.set_play_now('valorant', 60)$q$);
  update public.profiles set banned_until = now() + interval '1 day' where id = t.u(5)::uuid;
  perform t.expect_fail('paused players cannot go live', t.u(5), $q$select public.set_play_now('valorant')$q$, '42501');

  select string_agg(j -> 'profile' ->> 'username', ',') into names
  from jsonb_array_elements(t.val(me, $q$select coalesce(jsonb_agg(j), '[]') from public.list_play_now() j$q$)::jsonb) j;
  perform t.check('friends first, then other players; not me, blocked or paused players', names = 'pn_friend,pn_stranger', names);
  v := t.val(me, $q$select j from public.list_play_now() j limit 1$q$)::jsonb;
  perform t.check('rows say who is a friend and plays my game',
    (v ->> 'is_friend')::boolean and (v ->> 'plays_my_game')::boolean, v::text);
  perform t.check('only public profile columns',
    not ((v -> 'profile') ?| array['banned_until','birth_month','age_band','gender','duo_with']));
  perform t.check('filter by game', t.val(me, $q$select count(*) from public.list_play_now('bgmi') j$q$)::int = 1);

  update public.play_now set until = now() - interval '1 minute' where profile_id = t.u(3)::uuid;
  perform t.check('expired entries disappear', t.val(me, $q$select count(*) from public.list_play_now() j$q$)::int = 1);

  perform t.expect_ok('clear_play_now ends it', me, 'select public.clear_play_now()');
  perform t.check('and get_my_play_now is null again', t.val(me, 'select public.get_my_play_now()') is null);
  perform t.check('the table is closed to the API',
    not has_table_privilege('authenticated', 'public.play_now', 'select')
    and not has_table_privilege('anon', 'public.play_now', 'select'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'play now tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'play now tests failed: % of %', v_failed, v_total;
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 0030: list_lobbies_to_rate
-- ═════════════════════════════════════════════════════════════════════════════
create function t.lobby(p_title text, p_age interval, p_members text[]) returns uuid language plpgsql as $$
declare
  v_conv uuid;
  v_post uuid;
begin
  insert into public.conversations (is_group) values (true) returning id into v_conv;
  insert into public.conversation_members (conversation_id, profile_id) select v_conv, m::uuid from unnest(p_members) m;
  insert into public.lfg_posts (author_id, game_id, title, region, language)
  values (p_members[1]::uuid, 'valorant', p_title, 'india_south', 'en') returning id into v_post;
  update public.lfg_posts set conversation_id = v_conv, created_at = now() - p_age, expires_at = now() - p_age + interval '2 hours' where id = v_post;
  return v_post;
end $$;

do $$
declare
  me text := t.u(1);
  v_done uuid;
  v jsonb;
  titles text;
begin
  v_done := t.lobby('Two hours ago', interval '2 hours', array[me, t.u(2), t.u(3)]);
  perform t.lobby('Still playing', interval '10 minutes', array[me, t.u(2)]);
  perform t.lobby('Too old', interval '8 days', array[me, t.u(2)]);
  perform t.lobby('Not mine', interval '2 hours', array[t.u(2), t.u(3)]);
  delete from public.gg_rate_events;

  perform t.expect_fail('anon gets nothing', 'anon', 'select * from public.list_lobbies_to_rate()', '42501');
  select string_agg(j ->> 'title', ','), max((j ->> 'unrated')::int) into titles, v
  from (select j from jsonb_array_elements(t.val(me, $q$select coalesce(jsonb_agg(j), '[]') from public.list_lobbies_to_rate() j$q$)::jsonb) j) s;
  perform t.check('only finished lobbies I was in, within 7 days', titles = 'Two hours ago', titles);

  perform t.exec(me, format($q$select public.rate_teammate(%L, %L, array['good_comms'])$q$, v_done, t.u(2)));
  v := t.val(me, $q$select j from public.list_lobbies_to_rate() j limit 1$q$)::jsonb;
  perform t.check('rating one squadmate leaves one to rate', (v ->> 'unrated')::int = 1, coalesce(v::text, 'null'));
  perform t.exec(me, format($q$select public.rate_teammate(%L, %L, array['chill'])$q$, v_done, t.u(3)));
  perform t.check('rating everyone clears the reminder', t.val(me, 'select count(*) from public.list_lobbies_to_rate() j')::int = 0);
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'play now + rating reminder tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'rating reminder tests failed: % of %', v_failed, v_total;
  end if;
end $$;
