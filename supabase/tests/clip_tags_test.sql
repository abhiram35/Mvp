-- Tests for 0036_clip_game_tags.sql. Own fixtures: ids …13NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1300 + n)::text
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@tags.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;

do $$
begin
  perform t.mk(1, 'tag_one');
  perform t.mk(2, 'tag_two');
  delete from public.gg_rate_events;
end $$;

do $$
declare
  me text := t.u(1);
  v_other uuid;
  v_val uuid;
  v jsonb;
begin
  perform t.check('the "Other game" row exists and is never squadable',
    exists (select 1 from public.games where id = 'other' and not squadable and not scrims_enabled));

  v_other := t.val(me, $q$select public.post_clip('https://youtu.be/hhhhhhhhhhh', 'other', 'Swing through Harlem', null, null)$q$)::uuid;
  perform t.check('a clip can be posted with the "other" game', v_other is not null);
  perform t.expect_ok('the author tags the game by name', me,
    format($q$select public.set_clip_game_label(%L, '  Spider-Man   Remastered ')$q$, v_other));
  perform t.check('the name is saved, spaces tidied',
    (select game_label = 'Spider-Man Remastered' from public.clips where id = v_other));
  perform t.expect_fail('someone else can''t tag it', t.u(2),
    format($q$select public.set_clip_game_label(%L, 'Fake')$q$, v_other), '42501');
  perform t.expect_fail('a name over 40 characters is refused', me,
    format($q$select public.set_clip_game_label(%L, %L)$q$, v_other, repeat('x', 41)), '22023');
  perform t.expect_fail('abusive names are refused', me,
    format($q$select public.set_clip_game_label(%L, 'i will rape')$q$, v_other), 'P0001', 'blocked_content');

  v_val := t.val(me, $q$select public.post_clip('https://youtu.be/iiiiiiiiiii', 'valorant', 'Ace', null, null)$q$)::uuid;
  perform t.expect_fail('a clip with a catalogue game can''t get a typed name', me,
    format($q$select public.set_clip_game_label(%L, 'Something')$q$, v_val), '22023');

  perform t.exec(me, $q$create temp table if not exists tag_feed as select public.get_clip_feed_page('for_you', null, 50, null) as j$q$);
  select x into v from tag_feed, jsonb_array_elements(tag_feed.j -> 'items') x where x ->> 'id' = v_other::text;
  perform t.check('the feed returns the typed game name', v ->> 'game_label' = 'Spider-Man Remastered', coalesce(v::text, 'not in feed'));
  drop table tag_feed;

  perform t.expect_ok('the author can clear the name', me, format('select public.set_clip_game_label(%L, null)', v_other));
  perform t.check('cleared', (select game_label is null from public.clips where id = v_other));
  perform t.check('players can tag, visitors can''t',
    has_function_privilege('authenticated', 'public.set_clip_game_label(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.set_clip_game_label(uuid, text)', 'execute'));
  perform t.check('players can''t write the column directly',
    not has_column_privilege('authenticated', 'public.clips', 'game_label', 'update')
    and not has_column_privilege('authenticated', 'public.clips', 'game_label', 'insert'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'clip tag tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'clip tag tests failed: % of %', v_failed, v_total;
  end if;
end $$;
