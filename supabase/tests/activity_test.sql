-- Tests for 0037_activity_ggs.sql. Own fixtures: ids …14NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1400 + n)::text
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@act.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;

do $$
begin
  perform t.mk(1, 'act_author');
  perform t.mk(2, 'act_kira');
  perform t.mk(3, 'act_zen');
  perform t.mk(4, 'act_blocked');
  perform t.mk(5, 'act_other');
  delete from public.gg_rate_events;
end $$;

do $$
declare
  me text := t.u(1);
  v_clip uuid;
  v_old uuid;
  v_post uuid;
  v_theirs uuid;
begin
  v_clip := t.val(me, $q$select public.post_clip('https://youtu.be/jjjjjjjjjjj', 'valorant', 'Ace on Ascent', null, null)$q$)::uuid;
  v_old := t.val(me, $q$select public.post_clip('https://youtu.be/kkkkkkkkkkk', 'valorant', 'Old clip', null, null)$q$)::uuid;
  v_theirs := t.val(t.u(5), $q$select public.post_clip('https://youtu.be/lllllllllll', 'valorant', 'Not mine', null, null)$q$)::uuid;
  insert into public.community_posts (id, author_id, kind, title, body, images)
  values (gen_random_uuid(), me::uuid, 'take', 'Best agent for Lotus?', 'Thoughts?', array[me || '/00000000-0000-4000-8000-000000000001.jpg'])
  returning id into v_post;

  insert into public.blocks (blocker_id, blocked_id) values (me::uuid, t.u(4)::uuid);
  insert into public.clip_ggs (clip_id, profile_id, created_at) values
    (v_clip, t.u(2)::uuid, now() - interval '2 hours'),
    (v_clip, t.u(3)::uuid, now() - interval '1 hour'),
    (v_clip, t.u(4)::uuid, now() - interval '30 minutes'),   -- blocked: hidden
    (v_clip, me::uuid,     now() - interval '10 minutes'),   -- my own GG: hidden
    (v_old,  t.u(2)::uuid, now() - interval '40 days'),      -- outside 30 days
    (v_theirs, t.u(2)::uuid, now());                         -- someone else's clip
  insert into public.community_post_ggs (post_id, profile_id, created_at) values (v_post, t.u(3)::uuid, now() - interval '5 minutes');

  perform t.exec(me, $q$create temp table if not exists act_out as select * from public.get_activity_ggs()$q$);
  perform t.check('two items: the post (newest) then the clip',
    (select string_agg(kind, ',' order by last_at desc) from act_out) = 'post,clip');
  perform t.check('the clip counts 2 GGs: blocked players and my own GG are left out',
    (select gg_count from act_out where item_id = v_clip) = 2);
  perform t.check('likers are newest first with name and avatar',
    (select likers -> 0 ->> 'username' = 'act_zen' and likers -> 1 ->> 'username' = 'act_kira' and jsonb_array_length(likers) = 2
     from act_out where item_id = v_clip));
  perform t.check('titles and thumbnails come along',
    (select title = 'Ace on Ascent' and platform = 'youtube' and video_id = 'jjjjjjjjjjj' from act_out where item_id = v_clip)
    and (select title = 'Best agent for Lotus?' and thumb like '%.jpg' from act_out where item_id = v_post));
  perform t.check('GGs older than the window and on other people''s content are not shown',
    not exists (select 1 from act_out where item_id in (v_old, v_theirs)));
  drop table act_out;

  perform t.check('a longer window includes the old clip',
    t.val(me, format($q$select count(*) from public.get_activity_ggs(60) where item_id = %L$q$, v_old))::int = 1);
  perform t.expect_fail('signed-out visitors can''t read it', 'anon', $q$select * from public.get_activity_ggs()$q$, '42501');
  perform t.check('someone else sees only their own GGs',
    t.val(t.u(5), $q$select string_agg(title, ',') from public.get_activity_ggs()$q$) = 'Not mine');
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'activity tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'activity tests failed: % of %', v_failed, v_total;
  end if;
end $$;
