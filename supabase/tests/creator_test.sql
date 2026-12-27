-- Tests for 0039_clip_shares.sql, 0040_creator.sql and 0042_private_views.sql. Own fixtures: ids …16NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1600 + n)::text
$$;
-- p_years: age (25 = adult, 15 = teen).
create function t.mk(n integer, p_name text, p_years integer default 25) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => p_years))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@cre.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;
create function t.refused(p_name text, p_who text, p_stmt text, p_code text) returns void language sql as $$
  select t.expect_fail(p_name, p_who, p_stmt, 'P0001', p_code)
$$;
create function t.clip(k integer) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0002-0000000016' || lpad(k::text, 2, '0'))::uuid
$$;

-- 1 creator, 2–4 adults, 5 teen, 6 blocked by the creator, 7 friends-only adult.
do $$
begin
  perform t.mk(1, 'cre_creator');
  perform t.mk(2, 'cre_fan');
  perform t.mk(3, 'cre_fan2');
  perform t.mk(4, 'cre_fan3');
  perform t.mk(5, 'cre_teen', 15);
  perform t.mk(6, 'cre_blocked');
  perform t.mk(7, 'cre_private');
  insert into public.blocks (blocker_id, blocked_id) values (t.u(1)::uuid, t.u(6)::uuid);
  insert into public.user_safety_prefs (profile_id, dm_policy) values (t.u(7)::uuid, 'friends')
  on conflict (profile_id) do update set dm_policy = 'friends';
  alter table public.clips disable trigger clips_a1_rate_limit;
  insert into public.clips (id, author_id, game_id, url, platform, video_id, title, created_at)
  values (t.clip(1), t.u(1)::uuid, 'valorant', 'https://www.youtube.com/watch?v=cre1', 'youtube', 'cre1', 'Creator ace', now() - interval '2 days'),
         (t.clip(2), t.u(1)::uuid, 'valorant', 'https://www.youtube.com/watch?v=cre2', 'youtube', 'cre2', 'Creator clutch', now() - interval '20 days'),
         (t.clip(3), t.u(2)::uuid, 'valorant', 'https://www.youtube.com/watch?v=cre3', 'youtube', 'cre3', 'Fan clip', now());
  alter table public.clips enable trigger clips_a1_rate_limit;
  delete from public.gg_rate_events;
end $$;

-- ── Follows ─────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v jsonb;
begin
  v := t.val(t.u(2), format('select public.follow_profile(%L)', t.u(1)))::jsonb;
  perform t.check('a fan follows the creator', (v ->> 'i_follow')::boolean and (v ->> 'followers')::int = 1, v::text);
  perform t.check('the creator is told once', (select count(*) = 1 from public.notifications
    where recipient_id = t.u(1)::uuid and type = 'follow' and title = 'Cre_Fan started following you'));
  perform t.exec(t.u(2), format('select public.unfollow_profile(%L)', t.u(1)));
  perform t.exec(t.u(2), format('select public.follow_profile(%L)', t.u(1)));
  perform t.check('following again within a week is quiet', (select count(*) = 1 from public.notifications
    where recipient_id = t.u(1)::uuid and type = 'follow'));
  perform t.expect_ok('following twice is fine', t.u(2), format('select public.follow_profile(%L)', t.u(1)));
  perform t.exec(t.u(3), format('select public.follow_profile(%L)', t.u(1)));

  v := t.val(t.u(4), format('select public.get_follow_summary(%L)', t.u(1)))::jsonb;
  perform t.check('anyone sees the follower count', (v ->> 'followers')::int = 2 and not (v ->> 'i_follow')::boolean
    and (v ->> 'can_follow')::boolean, v::text);
  v := t.val(t.u(1), format('select public.get_follow_summary(%L)', t.u(2)))::jsonb;
  perform t.check('follows_me and following', (v ->> 'follows_me')::boolean and (v ->> 'following')::int = 1, v::text);

  perform t.refused('you can''t follow yourself', t.u(1), format('select public.follow_profile(%L)', t.u(1)), 'cannot_follow_self');
  perform t.refused('a blocked player can''t follow', t.u(6), format('select public.follow_profile(%L)', t.u(1)), 'blocked');
  perform t.refused('an adult can''t follow a teen who isn''t a friend', t.u(2), format('select public.follow_profile(%L)', t.u(5)), 'not_allowed_for_teens');
  v := t.val(t.u(2), format('select public.get_follow_summary(%L)', t.u(5)))::jsonb;
  perform t.check('…and the button says so', not (v ->> 'can_follow')::boolean, v::text);
  insert into public.friendships (requester_id, addressee_id, status) values (t.u(2)::uuid, t.u(5)::uuid, 'accepted');
  perform t.expect_ok('a friend can follow a teen', t.u(2), format('select public.follow_profile(%L)', t.u(5)));
  perform t.expect_ok('a teen can follow a creator', t.u(5), format('select public.follow_profile(%L)', t.u(1)));

  -- Hidden count
  perform t.exec(t.u(1), 'select public.set_hide_follower_count(true)');
  v := t.val(t.u(4), format('select public.get_follow_summary(%L)', t.u(1)))::jsonb;
  perform t.check('a hidden count is null for others', v -> 'followers' = 'null'::jsonb and (v ->> 'hidden')::boolean, v::text);
  v := t.val(t.u(1), format('select public.get_follow_summary(%L)', t.u(1)))::jsonb;
  perform t.check('…but not for yourself', (v ->> 'followers')::int = 3, v::text);
  perform t.exec(t.u(1), 'select public.set_hide_follower_count(false)');

  -- Lists and rows
  -- (all follows here share one transaction time, so compare as a set)
  perform t.check('my followers, with mutual',
    t.val(t.u(1), $q$select string_agg(profile ->> 'username' || ':' || mutual, ',' order by profile ->> 'username') from public.list_follows('followers')$q$)
      = 'cre_fan:false,cre_fan2:false,cre_teen:false');
  perform t.exec(t.u(1), format('select public.follow_profile(%L)', t.u(2)));
  perform t.check('mutual when I follow back',
    t.val(t.u(1), format($q$select mutual from public.list_follows('followers') where profile ->> 'id' = %L$q$, t.u(2)))::boolean
    and t.val(t.u(1), $q$select count(*) from public.list_follows('following')$q$)::int = 1);
  perform t.exec(t.u(1), format('select public.unfollow_profile(%L)', t.u(2)));
  perform t.check('players read only their own follow rows',
    t.val(t.u(4), 'select count(*) from public.follows')::int = 0
    and t.val(t.u(2), 'select count(*) from public.follows')::int = 2);
  perform t.expect_fail('nobody writes follows directly', t.u(4),
    format('insert into public.follows (follower_id, followee_id) values (%L, %L)', t.u(4), t.u(1)), '42501');

  -- Removing and blocking
  perform t.check('the creator removes a follower', t.val(t.u(1), format('select public.remove_follower(%L)', t.u(3)))::boolean);
  insert into public.blocks (blocker_id, blocked_id) values (t.u(1)::uuid, t.u(5)::uuid);
  perform t.check('blocking ends follows both ways',
    not exists (select 1 from public.follows where (follower_id, followee_id) in ((t.u(5)::uuid, t.u(1)::uuid), (t.u(1)::uuid, t.u(5)::uuid))));
  delete from public.blocks where blocker_id = t.u(1)::uuid and blocked_id = t.u(5)::uuid;
  perform t.check('follow is a valid notification type', 'follow' = any (public.gg_notification_types()));
end $$;

-- ── Clip views ──────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  perform t.check('a fan''s view counts', t.val(t.u(2), format('select public.record_clip_view(%L)', t.clip(1)))::boolean);
  perform t.check('…once a day', not t.val(t.u(2), format('select public.record_clip_view(%L)', t.clip(1)))::boolean);
  perform t.check('the creator''s own view doesn''t count', not t.val(t.u(1), format('select public.record_clip_view(%L)', t.clip(1)))::boolean);
  perform t.check('a blocked player''s view doesn''t count', not t.val(t.u(6), format('select public.record_clip_view(%L)', t.clip(1)))::boolean);
  perform t.exec(t.u(3), format('select public.record_clip_view(%L)', t.clip(1)));
  perform t.exec(t.u(3), format('select public.record_clip_view(%L)', t.clip(2)));
  -- 0042: totals live in clip_view_totals (author only); clips.view_count stays 0 for everyone.
  perform t.check('view totals follow', (select views from public.clip_view_totals where clip_id = t.clip(1)) = 2
    and (select views from public.clip_view_totals where clip_id = t.clip(2)) = 1);
  perform t.check('clips.view_count is no longer public', (select max(view_count) from public.clips) = 0);
  perform t.check('the author reads their totals',
    t.val(t.u(1), format('select views from public.clip_view_totals where clip_id = %L', t.clip(1)))::int = 2);
  perform t.check('nobody else can',
    t.val(t.u(2), 'select count(*) from public.clip_view_totals')::int = 0
    and t.val(t.u(3), format('select count(*) from public.clip_view_totals where clip_id = %L', t.clip(1)))::int = 0);
  perform t.expect_fail('players can''t write totals', t.u(1),
    format('update public.clip_view_totals set views = 999 where clip_id = %L', t.clip(1)), '42501');
  -- yesterday's view of clip 2 (still in the 7-day window) and an old one (outside it)
  insert into public.clip_views (clip_id, viewer_id, day) values
    (t.clip(2), t.u(4)::uuid, (now() at time zone 'utc')::date - 1),
    (t.clip(2), t.u(2)::uuid, (now() at time zone 'utc')::date - 10);
  update public.clip_view_totals set views = views + 2 where clip_id = t.clip(2);
  perform t.expect_fail('players can''t read view rows', t.u(1), 'select count(*) from public.clip_views', '42501');
end $$;

-- ── Sharing a clip in chat ──────────────────────────────────────────────────────────────────────────
do $$
declare
  v jsonb;
begin
  v := t.val(t.u(2), format('select public.share_clip(%L, array[%L, %L, %L]::uuid[], %L)',
                            t.clip(1), t.u(3), t.u(7), t.u(2), 'look at this'))::jsonb;
  perform t.check('sent to a player, refused by a friends-only player, yourself skipped',
    jsonb_array_length(v) = 2
    and (select (e ->> 'ok')::boolean from jsonb_array_elements(v) e where e ->> 'recipient_id' = t.u(3))
    and (select not (e ->> 'ok')::boolean and e ->> 'code' = 'dm_not_allowed' from jsonb_array_elements(v) e where e ->> 'recipient_id' = t.u(7)),
    v::text);
  perform t.check('the message carries the clip and the note',
    exists (select 1 from public.messages m where m.sender_id = t.u(2)::uuid and m.clip_id = t.clip(1) and m.body = 'look at this'));
  perform t.check('the recipient can read it',
    t.val(t.u(3), format('select count(*) from public.messages where clip_id = %L', t.clip(1)))::int = 1);
  v := t.val(t.u(3), format('select public.share_clip(%L, array[%L]::uuid[])', t.clip(1), t.u(4)))::jsonb;
  perform t.check('without a note the body says what it is',
    exists (select 1 from public.messages m where m.sender_id = t.u(3)::uuid and m.clip_id = t.clip(1) and m.body = 'Shared a clip'), v::text);
  perform t.refused('a blocked player can''t share the creator''s clip', t.u(6),
    format('select public.share_clip(%L, array[%L]::uuid[])', t.clip(1), t.u(2)), 'clip_unavailable');
  perform t.refused('nobody to send to', t.u(2), format('select public.share_clip(%L, array[]::uuid[])', t.clip(1)), 'no_recipients');
  perform t.refused('at most 15 at once', t.u(2),
    format('select public.share_clip(%L, (select array_agg(gen_random_uuid()) from generate_series(1, 16)))', t.clip(1)), 'too_many_recipients');
  perform t.expect_fail('players can''t set clip_id themselves', t.u(2),
    format('insert into public.messages (conversation_id, sender_id, body, clip_id) select conversation_id, %L, %L, %L from public.conversation_members where profile_id = %L limit 1',
           t.u(2), 'x', t.clip(2), t.u(2)), '42501');
  update public.clips set removed_at = now() where id = t.clip(3);
  perform t.refused('a removed clip can''t be shared', t.u(4),
    format('select public.share_clip(%L, array[%L]::uuid[])', t.clip(3), t.u(2)), 'clip_unavailable');
end $$;

-- ── Creator stats ───────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v jsonb;
begin
  insert into public.clip_ggs (clip_id, profile_id) values (t.clip(1), t.u(2)::uuid), (t.clip(1), t.u(3)::uuid);
  update public.clips set gg_count = 2 where id = t.clip(1);
  v := t.val(t.u(1), 'select public.get_creator_stats(7)')::jsonb;
  perform t.check('totals', (v ->> 'clips')::int = 2 and (v ->> 'views')::int = 5 and (v ->> 'ggs')::int = 2, v::text);
  perform t.check('the period: views from the last 7 days only, new clips in it',
    (v ->> 'views_period')::int = 4 and (v ->> 'clips_period')::int = 1 and (v ->> 'ggs_period')::int = 2, v::text);
  perform t.check('shares of my clips by others', (v ->> 'shares_period')::int = 2, v::text);
  -- fan follows; fan2 was removed and the teen's follow ended with the block
  perform t.check('followers and new followers', (v ->> 'followers')::int = 1 and (v ->> 'followers_period')::int = 1, v::text);
  perform t.check('one day per row, oldest first, adding up',
    jsonb_array_length(v -> 'daily') = 7
    and (select sum((d ->> 'views')::int) from jsonb_array_elements(v -> 'daily') d) = 4
    and (v -> 'daily' -> 6 ->> 'views')::int = 3, v::text);
  perform t.check('top clip: most viewed in the period, ties by total views',
    v -> 'top_clips' -> 0 ->> 'id' = t.clip(2)::text and (v -> 'top_clips' -> 0 ->> 'views_period')::int = 2
    and v -> 'top_clips' -> 1 ->> 'id' = t.clip(1)::text
    and jsonb_array_length(v -> 'top_clips') = 2, v::text);
  v := t.val(t.u(1), 'select public.get_creator_stats(30)')::jsonb;
  perform t.check('30 days includes the older view and clip', (v ->> 'views_period')::int = 5 and (v ->> 'clips_period')::int = 2, v::text);
  perform t.check('stats are only ever your own', (t.val(t.u(4), 'select public.get_creator_stats(7)')::jsonb ->> 'clips')::int = 0);
  perform t.expect_fail('signed out: refused', 'anon', 'select public.get_creator_stats(7)', '42501');
  perform t.check('signed-in players can run the creator RPCs',
    has_function_privilege('authenticated', 'public.get_creator_stats(integer)', 'execute')
    and has_function_privilege('authenticated', 'public.record_clip_view(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.share_clip(uuid, uuid[], text)', 'execute')
    and not has_function_privilege('anon', 'public.follow_profile(uuid)', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'creator tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'creator tests failed: % of %', v_failed, v_total;
  end if;
end $$;
