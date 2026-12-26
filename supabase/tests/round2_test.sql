-- Tests for 0020_round2.sql: keyset pagination, profile privacy, notification preferences, moderator flag tools.
-- Runs after hardening_test.sql in the same scratch database (own fixtures: players r01..r13, ids 0000…02NN).
-- Plain SQL; every check is recorded in t.results, the final DO block fails if a single check failed.

\ir helpers.sql

-- ── Fixtures ────────────────────────────────────────────────────────────────────────────────────────
-- r01..r12 have profiles; r13 is an auth user without a profile (mid-onboarding). r03 is a moderator.
do $$
declare
  i integer;
  v uuid;
begin
  for i in 1 .. 13 loop
    v := ('00000000-0000-0000-0000-0000000002' || lpad(i::text, 2, '0'))::uuid;
    insert into auth.users (id, email) values (v, 'r' || i || '@test.invalid');
    if i <= 12 then
      insert into public.profiles (id, username, display_name, region)
      values (v, 'rtwo' || lpad(i::text, 2, '0'), 'Round2 ' || i, 'india_north');
    end if;
  end loop;
  -- 0021: these fixtures are adults who finished the age step (the gate itself is tested in age_content_test.sql)
  update public.profiles set birth_month = '1995-01-01', age_band = 'adult';
  insert into public.moderators (profile_id) values ('00000000-0000-0000-0000-000000000203');
  delete from public.gg_rate_events;
end $$;

-- Stub for pg_net (not installed in the scratch database): records what would have been sent to send-push.
create schema if not exists net;
create table t.push_calls (n serial primary key, notification_id uuid);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{}', timeout_milliseconds integer default 5000)
returns bigint language plpgsql as $$
begin
  insert into t.push_calls (notification_id) values ((body ->> 'notification_id')::uuid);
  return 1;
end $$;
insert into vault.secrets (name, secret) values ('send_push_url', 'https://example.invalid/send-push'),
                                               ('send_push_secret', 'test-secret');

-- Collects every page of a feed / post list: {ids: [...], pages: n, dupes: n, last_cursor_null: bool}
create function t.collect(p_who text, p_kind text, p_a text, p_b text, p_limit integer) returns jsonb
language plpgsql as $$
declare
  v_cur   jsonb := null;
  v_res   jsonb;
  v_ids   text[] := '{}';
  v_page  text[];
  v_pages integer := 0;
begin
  loop
    if p_kind = 'clips' then   -- p_a = feed, p_b = game
      v_res := t.val(p_who, format('select public.get_clip_feed_page(%L, %L, %s, %L)', p_a, p_b, p_limit, v_cur))::jsonb;
      select coalesce(array_agg(x ->> 'id' order by o), '{}') into v_page
        from jsonb_array_elements(v_res -> 'items') with ordinality as e(x, o);
    else                       -- posts: p_a = sort, p_b = search
      v_res := t.val(p_who, format('select public.list_community_posts_page(%L, null, null, %L, %s, %L)', p_a, p_b, p_limit, v_cur))::jsonb;
      select coalesce(array_agg(x -> 'post' ->> 'id' order by o), '{}') into v_page
        from jsonb_array_elements(v_res -> 'items') with ordinality as e(x, o);
    end if;
    v_pages := v_pages + 1;
    v_ids := v_ids || v_page;
    v_cur := nullif(v_res -> 'next_cursor', 'null'::jsonb);
    exit when v_cur is null or v_pages >= 60;
  end loop;
  return jsonb_build_object('ids', to_jsonb(v_ids), 'pages', v_pages,
                            'dupes', cardinality(v_ids) - (select count(distinct x) from unnest(v_ids) x),
                            'finished', v_cur is null);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Profile privacy
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r1  text := '00000000-0000-0000-0000-000000000201';
  r2  text := '00000000-0000-0000-0000-000000000202';
  r13 text := '00000000-0000-0000-0000-000000000213';
  v   jsonb;
begin
  update public.profiles set banned_until = now() + interval '3 days' where id = r2::uuid;

  perform t.expect_ok('profiles: safe columns of another player are readable', r1,
    format($q$select id, username, display_name, avatar_url, bio, region, languages, play_style, has_mic, play_times, created_at
              from public.profiles where id = %L$q$, r2));
  perform t.expect_fail('profiles: banned_until of another player is NOT readable', r1,
    format('select banned_until from public.profiles where id = %L', r2), '42501');
  perform t.expect_fail('profiles: select * is refused (app must name columns)', r1,
    'select * from public.profiles', '42501');
  perform t.expect_fail('profiles: even your own banned_until is not readable directly', r2,
    format('select banned_until from public.profiles where id = %L', r2), '42501');
  perform t.expect_fail('profiles: banned_until cannot be probed through a filter', r1,
    'select id from public.profiles where banned_until is not null', '42501');
  perform t.check('profiles: other players are still listed (RLS select policy unchanged)',
    t.val(r1, 'select count(*) from public.profiles')::int >= 12, null);
  perform t.expect_ok('profiles: owner can still update their bio', r1,
    format($q$update public.profiles set bio = 'Round two bio' where id = %L$q$, r1));
  perform t.expect_fail('profiles: nobody can set banned_until themselves', r1,
    format($q$update public.profiles set banned_until = null where id = %L$q$, r1), '42501');
  perform t.expect_fail('profiles: anon cannot read profiles', 'anon', 'select id from public.profiles', '42501');

  -- onboarding: a player with no profile yet inserts one and gets it back
  v := t.val(r13, 'select public.get_my_profile()')::jsonb;
  perform t.check('get_my_profile: null before the profile exists', v is null or v = 'null'::jsonb);
  perform t.expect_ok('profiles: insert during onboarding still works', r13,
    format($q$insert into public.profiles (id, username, display_name, region) values (%L, 'rtwo13', 'Round2 13', 'india_north')$q$, r13));
  perform t.expect_ok('profiles: insert + explicit-column read-back works', r13,
    format('select id, username from public.profiles where id = %L', r13));

  v := t.val(r2, 'select public.get_my_profile()')::jsonb;
  perform t.check('get_my_profile: owner gets every column incl. banned_until',
    v ? 'banned_until' and (v ->> 'banned_until') is not null and v ->> 'id' = r2 and v ? 'play_times' and v ? 'created_at', v::text);
  v := t.val(r1, 'select public.get_my_profile()')::jsonb;
  perform t.check('get_my_profile: unbanned owner: banned_until is null, other columns present',
    v ? 'banned_until' and v -> 'banned_until' = 'null'::jsonb and v ->> 'bio' = 'Round two bio', v::text);
  perform t.check('get_my_profile: returns only the caller''s own row', v ->> 'id' = r1);
  perform t.expect_fail('get_my_profile: anon refused', 'anon', 'select public.get_my_profile()', '42501');

  -- everything that used to read profiles as the invoker's data still works
  perform t.expect_ok('profile reads inside definer functions: list_community_posts', r1,
    $q$select count(*) from public.list_community_posts('new', null, null, null, 5, 0)$q$);
  perform t.expect_ok('profile reads inside definer functions: get_clip_feed', r1,
    $q$select count(*) from public.get_clip_feed('for_you', null, 5, 0, now())$q$);
  perform t.expect_ok('profile reads inside definer functions: get_my_status', r2, 'select public.get_my_status()');
  perform t.check('get_my_status still reports the ban', (t.val(r2, 'select public.get_my_status()')::jsonb ->> 'banned_until') is not null);
  perform t.expect_ok('profile reads inside definer functions: find_squadmates', r1,
    $q$select count(*) from public.find_squadmates('valorant', null, null, null, 10)$q$);
  perform t.expect_ok('embedded profile select (clips author join) works', r1,
    $q$select c.id, p.username from public.clips c join public.profiles p on p.id = c.author_id limit 1$q$);
  update public.profiles set banned_until = null where id = r2::uuid;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Pagination fixtures
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r1  uuid := '00000000-0000-0000-0000-000000000201';
  r9  uuid := '00000000-0000-0000-0000-000000000209';
  r10 uuid := '00000000-0000-0000-0000-000000000210';
  r11 uuid := '00000000-0000-0000-0000-000000000211';
  v_tour uuid;
begin
  alter table public.clips            disable trigger clips_a1_rate_limit;
  alter table public.community_posts  disable trigger community_posts_a1_rate_limit;

  -- r09: 30 clips, groups of 3 share the same created_at (tie-break), varied counts. r10: 15 clips.
  insert into public.clips (author_id, game_id, url, platform, video_id, title, created_at, gg_count, comment_count)
  select r9, 'valorant', 'https://www.youtube.com/watch?v=r9v' || i, 'youtube', 'r9v' || i, 'Nine clip ' || i,
         date_trunc('minute', now()) - make_interval(mins => i / 3), i % 4, i % 3
  from generate_series(1, 30) i;
  insert into public.clips (author_id, game_id, url, platform, video_id, title, created_at, gg_count, comment_count)
  select r10, case when i % 2 = 0 then 'valorant' else 'cs2' end, 'https://www.youtube.com/watch?v=r10v' || i, 'youtube',
         'r10v' || i, 'Ten clip ' || i, date_trunc('minute', now()) - make_interval(mins => i * 2), i % 5, 0
  from generate_series(1, 15) i;
  -- an old clip (outside the 30-day for_you window) and one clip that is unavailable
  insert into public.clips (author_id, game_id, url, platform, video_id, title, created_at)
  values (r9, 'valorant', 'https://www.youtube.com/watch?v=r9old', 'youtube', 'r9old', 'Nine old clip', now() - interval '40 days');
  update public.clips set available = false where author_id = r10 and video_id = 'r10v1';

  -- squad: r01 is friends with r09 only
  insert into public.friendships (requester_id, addressee_id, status) values (r1, r9, 'accepted');

  -- cups: 7 clips belong to a tournament
  insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
  values (r11, 'valorant', 'Round two cup', 8, now() + interval '2 days', now() + interval '3 days', 'https://www.twitch.tv/vinq')
  returning id into v_tour;
  update public.clips set tournament_id = v_tour where author_id = r9 and video_id in ('r9v1','r9v2','r9v3','r9v4','r9v5','r9v6','r9v7');
  update public.clips set tournament_id = v_tour where author_id = r10 and video_id in ('r10v2','r10v3');

  -- community posts: 25 by r09 / r10 / r11, ties on created_at, mixed kinds, some with reply_count > 0
  insert into public.community_posts (author_id, kind, title, body, created_at, gg_count, reply_count)
  select (array[r9, r10, r11])[1 + i % 3],
         case when i % 2 = 0 then 'question' else 'take' end,
         case when i % 5 = 0 then 'Zebra post number ' || i else 'Round two post number ' || i end,
         'A perfectly normal body text ' || i,
         date_trunc('minute', now()) - make_interval(mins => i / 2), i % 6,
         case when i % 2 = 0 and i % 4 = 0 then 2 else 0 end
  from generate_series(1, 25) i;

  alter table public.clips            enable trigger clips_a1_rate_limit;
  alter table public.community_posts  enable trigger community_posts_a1_rate_limit;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Clip feed pages
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r1  text := '00000000-0000-0000-0000-000000000201';
  r2  text := '00000000-0000-0000-0000-000000000202';
  r9  uuid := '00000000-0000-0000-0000-000000000209';
  r10 uuid := '00000000-0000-0000-0000-000000000210';
  c   jsonb;
  v   jsonb;
  v_exp text[];
  v_first jsonb;
  v_as_of text;
  v_old text[];
  v_new uuid;
  v_ids text[];
begin
  -- squad: only r09's clips, ordered (created_at desc, id), complete, no duplicates
  c := t.collect(r1, 'clips', 'squad', null, 7);
  select array_agg(id::text order by created_at desc, id) into v_exp
    from public.clips where author_id = r9 and removed_at is null and available;
  perform t.check('squad pages: exact order (created_at desc, id) and complete', c -> 'ids' = to_jsonb(v_exp), c::text);
  perform t.check('squad pages: no duplicates, ended with null cursor, 5 pages of 7 (31 clips incl. the 40-day-old one)',
    (c ->> 'dupes')::int = 0 and (c ->> 'finished')::boolean and (c ->> 'pages')::int = 5 and cardinality(v_exp) = 31);

  -- exactly a full page: no phantom next page
  v := t.val(r1, $q$select public.get_clip_feed_page('squad', null, 31, null)$q$)::jsonb;
  perform t.check('squad: limit = total rows -> next_cursor is null', jsonb_array_length(v -> 'items') = 31 and v -> 'next_cursor' = 'null'::jsonb, (v -> 'next_cursor')::text);
  v := t.val(r1, $q$select public.get_clip_feed_page('squad', null, 5, null)$q$)::jsonb;
  perform t.check('squad: cursor has created_at + id only', (v -> 'next_cursor') ? 'created_at' and (v -> 'next_cursor') ? 'id' and not ((v -> 'next_cursor') ? 'as_of'));
  perform t.check('squad: items have the feed row shape (author, my_gg)',
    (v -> 'items' -> 0) ? 'author' and (v -> 'items' -> 0) ? 'my_gg' and (v -> 'items' -> 0) ? 'id');

  -- cups
  c := t.collect(r1, 'clips', 'cups', null, 4);
  select array_agg(id::text order by created_at desc, id) into v_exp
    from public.clips where tournament_id is not null and removed_at is null and available;
  perform t.check('cups pages: exact order and complete', c -> 'ids' = to_jsonb(v_exp), c::text);

  -- for_you: same order as the offset RPC at the same as_of, complete, no duplicates
  v_first := t.val(r1, $q$select public.get_clip_feed_page('for_you', null, 10, null)$q$)::jsonb;
  v_as_of := v_first -> 'next_cursor' ->> 'as_of';
  perform t.check('for_you: cursor carries as_of, score, created_at, id',
    (v_first -> 'next_cursor') ?& array['as_of', 'score', 'created_at', 'id']);
  c := t.collect(r1, 'clips', 'for_you', null, 10);
  select array_agg(j ->> 'id' order by o) into v_old
    from jsonb_array_elements(t.val(r1, format($q$select jsonb_agg(j) from public.get_clip_feed('for_you', null, 50, 0, %L) j$q$, v_as_of))::jsonb)
         with ordinality as e(j, o);
  perform t.check('for_you pages: no duplicates, finished', (c ->> 'dupes')::int = 0 and (c ->> 'finished')::boolean, c::text);
  perform t.check('for_you pages: same set as the offset RPC (old clip excluded, unavailable excluded)',
    (select array_agg(x order by x) from jsonb_array_elements_text(c -> 'ids') x) = (select array_agg(x order by x) from unnest(v_old) x)
    and jsonb_array_length(c -> 'ids') = (select count(*) from public.clips
                                           where removed_at is null and available and created_at > now() - interval '30 days'),
    jsonb_array_length(c -> 'ids')::text);
  perform t.check('for_you pages: same ORDER as get_clip_feed at the same as_of', c -> 'ids' = to_jsonb(v_old), c ->> 'pages');

  -- stability: a clip posted between two page requests does not appear mid-scroll and does not shift the pages
  v_first := t.val(r1, $q$select public.get_clip_feed_page('for_you', null, 5, null)$q$)::jsonb;
  insert into public.clips (author_id, game_id, url, platform, video_id, title, gg_count, comment_count)
  values (r9, 'valorant', 'https://www.youtube.com/watch?v=r9fresh', 'youtube', 'r9fresh', 'Fresh hot clip', 50, 50) returning id into v_new;
  v := t.val(r1, format('select public.get_clip_feed_page(%L, null, 5, %L)', 'for_you', v_first -> 'next_cursor'))::jsonb;
  perform t.check('for_you: clip posted mid-scroll is not in page 2 (fixed as_of)',
    not exists (select 1 from jsonb_array_elements(v -> 'items') j where j ->> 'id' = v_new::text));
  perform t.check('for_you: page 2 does not repeat page 1',
    not exists (select 1 from jsonb_array_elements(v -> 'items') a join jsonb_array_elements(v_first -> 'items') b on a ->> 'id' = b ->> 'id'));
  perform t.check('for_you: a fresh first page does show the new clip',
    exists (select 1 from jsonb_array_elements(t.val(r1, $q$select public.get_clip_feed_page('for_you', null, 5, null)$q$)::jsonb -> 'items') j where j ->> 'id' = v_new::text));
  delete from public.clips where id = v_new;

  -- game filter
  c := t.collect(r1, 'clips', 'for_you', 'cs2', 20);
  perform t.check('game filter: only that game, all of them',
    not exists (select 1 from jsonb_array_elements_text(c -> 'ids') x(id_) join public.clips k on k.id = x.id_::uuid where k.game_id <> 'cs2')
    and jsonb_array_length(c -> 'ids') = (select count(*) from public.clips
                                           where game_id = 'cs2' and removed_at is null and available and created_at > now() - interval '30 days')
    and jsonb_array_length(c -> 'ids') >= 7, c::text);

  -- blocks (either direction) and availability
  insert into public.blocks (blocker_id, blocked_id) values (r1::uuid, r10);
  c := t.collect(r1, 'clips', 'for_you', null, 10);
  perform t.check('blocked author hidden from pages',
    not exists (select 1 from jsonb_array_elements_text(c -> 'ids') x(id_) join public.clips k on k.id = x.id_::uuid where k.author_id = r10)
    and jsonb_array_length(c -> 'ids') = (select count(*) from public.clips
                                           where removed_at is null and available and created_at > now() - interval '30 days' and author_id <> r10),
    jsonb_array_length(c -> 'ids')::text);
  delete from public.blocks where blocker_id = r1::uuid and blocked_id = r10;
  -- the other direction: r10 blocks r9, so r9 does not see r10's clips and r10 does not see r9's
  insert into public.blocks (blocker_id, blocked_id) values (r10, r9);
  c := t.collect(r9::text, 'clips', 'for_you', null, 10);
  perform t.check('blocked by an author: their clips are hidden from me too',
    not exists (select 1 from jsonb_array_elements_text(c -> 'ids') x(id_) join public.clips k on k.id = x.id_::uuid where k.author_id = r10)
    and exists (select 1 from jsonb_array_elements_text(c -> 'ids') x(id_) join public.clips k on k.id = x.id_::uuid where k.author_id = r9), c::text);
  c := t.collect(r10::text, 'clips', 'for_you', null, 10);
  perform t.check('the blocker does not see the blocked player''s clips',
    not exists (select 1 from jsonb_array_elements_text(c -> 'ids') x(id_) join public.clips k on k.id = x.id_::uuid where k.author_id = r9), c::text);
  delete from public.blocks where blocker_id = r10 and blocked_id = r9;

  -- validation
  perform t.expect_fail('unknown feed -> 22023', r1, $q$select public.get_clip_feed_page('nope', null, 5, null)$q$, '22023');
  perform t.expect_fail('garbage cursor -> 22023', r1, $q$select public.get_clip_feed_page('squad', null, 5, '{"x":1}'::jsonb)$q$, '22023', 'Invalid cursor');
  perform t.expect_fail('cursor of the wrong shape (for_you needs as_of/score) -> 22023', r1,
    $q$select public.get_clip_feed_page('for_you', null, 5, '{"created_at":"2026-01-01T00:00:00Z","id":"00000000-0000-0000-0000-000000000001"}'::jsonb)$q$, '22023');
  perform t.expect_fail('non-object cursor -> 22023', r1, $q$select public.get_clip_feed_page('squad', null, 5, '[1]'::jsonb)$q$, '22023');
  perform t.check('JSON null cursor = first page', jsonb_array_length(t.val(r1, $q$select public.get_clip_feed_page('squad', null, 5, 'null'::jsonb)$q$)::jsonb -> 'items') = 5);
  perform t.check('limit is clamped to 50 (never more than 50 items per page)',
    jsonb_array_length(t.val(r1, $q$select public.get_clip_feed_page('for_you', null, 1000, null)$q$)::jsonb -> 'items')
      = least(50, (select count(*) from public.clips where removed_at is null and available and created_at > now() - interval '30 days')));
  perform t.check('limit 0 is clamped to 1', jsonb_array_length(t.val(r1, $q$select public.get_clip_feed_page('for_you', null, 0, null)$q$)::jsonb -> 'items') = 1);
  perform t.expect_fail('anon cannot page the feed', 'anon', $q$select public.get_clip_feed_page('for_you', null, 5, null)$q$, '42501');
  perform t.expect_ok('a paused (banned) player can still read the feed', r2, $q$select public.get_clip_feed_page('for_you', null, 5, null)$q$);
  perform t.expect_ok('old offset RPC still works (older app builds)', r1, $q$select count(*) from public.get_clip_feed('squad', null, 5, 0, now())$q$);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Community post pages
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r1  text := '00000000-0000-0000-0000-000000000201';
  r10 uuid := '00000000-0000-0000-0000-000000000210';
  c   jsonb;
  v   jsonb;
  v_exp text[];
  v_first jsonb;
  v_new uuid;
begin
  c := t.collect(r1, 'posts', 'new', null, 6);
  select array_agg(id::text order by created_at desc, id desc) into v_exp from public.community_posts;
  perform t.check('new pages: exact order (created_at desc, id desc) and complete', c -> 'ids' = to_jsonb(v_exp), c::text);
  perform t.check('new pages: no duplicates, finished, several pages', (c ->> 'dupes')::int = 0 and (c ->> 'finished')::boolean and (c ->> 'pages')::int > 3);

  c := t.collect(r1, 'posts', 'unanswered', null, 3);
  select array_agg(id::text order by created_at desc, id desc) into v_exp
    from public.community_posts where kind = 'question' and reply_count = 0;
  perform t.check('unanswered pages: exact order and complete', c -> 'ids' = to_jsonb(v_exp) and jsonb_array_length(c -> 'ids') > 0, c::text);

  c := t.collect(r1, 'posts', 'new', 'zebra', 2);
  select array_agg(id::text order by created_at desc, id desc) into v_exp from public.community_posts where title ilike '%zebra%';
  perform t.check('search is applied across pages', c -> 'ids' = to_jsonb(v_exp) and jsonb_array_length(c -> 'ids') = 5, c::text);

  -- hot: stable score order at a fixed as_of, complete, no duplicates, same set as the offset RPC
  v_first := t.val(r1, $q$select public.list_community_posts_page('hot', null, null, null, 6, null)$q$)::jsonb;
  perform t.check('hot: cursor carries as_of, score, created_at, id', (v_first -> 'next_cursor') ?& array['as_of', 'score', 'created_at', 'id']);
  c := t.collect(r1, 'posts', 'hot', null, 6);
  perform t.check('hot pages: no duplicates, complete', (c ->> 'dupes')::int = 0 and (c ->> 'finished')::boolean
                  and jsonb_array_length(c -> 'ids') = (select count(*) from public.community_posts), c::text);
  perform t.check('hot pages: same set and same order as list_community_posts',
    (select array_agg(j -> 'post' ->> 'id' order by o)
       from jsonb_array_elements(t.val(r1, $q$select jsonb_agg(j) from public.list_community_posts('hot', null, null, null, 50, 0) j$q$)::jsonb)
            with ordinality as e(j, o)) = (select array_agg(x order by o) from jsonb_array_elements_text(c -> 'ids') with ordinality as e2(x, o)));
  -- a post created mid-scroll does not disturb the next page
  insert into public.community_posts (author_id, kind, title, body, gg_count) values (r10, 'take', 'Brand new hot take', 'A perfectly normal body text', 40)
    returning id into v_new;
  v := t.val(r1, format('select public.list_community_posts_page(%L, null, null, null, 6, %L)', 'hot', v_first -> 'next_cursor'))::jsonb;
  perform t.check('hot: post created mid-scroll is not in page 2',
    not exists (select 1 from jsonb_array_elements(v -> 'items') j where j -> 'post' ->> 'id' = v_new::text));
  perform t.check('item shape: post, author, has_gg, is_solved',
    (v -> 'items' -> 0) ?& array['post', 'author', 'has_gg', 'is_solved']);
  delete from public.community_posts where id = v_new;

  -- blocks and validation
  insert into public.blocks (blocker_id, blocked_id) values (r1::uuid, r10);
  c := t.collect(r1, 'posts', 'new', null, 10);
  perform t.check('blocked author''s posts hidden from pages',
    not exists (select 1 from jsonb_array_elements_text(c -> 'ids') x(id_) join public.community_posts p on p.id = x.id_::uuid where p.author_id = r10)
    and jsonb_array_length(c -> 'ids') = (select count(*) from public.community_posts where author_id <> r10), c::text);
  delete from public.blocks where blocker_id = r1::uuid and blocked_id = r10;

  v := t.val(r1, $q$select public.list_community_posts_page('new', null, null, null, 50, null)$q$)::jsonb;
  perform t.check('limit >= total rows -> next_cursor is null',
    jsonb_array_length(v -> 'items') = (select count(*) from public.community_posts) and v -> 'next_cursor' = 'null'::jsonb);
  perform t.expect_fail('unknown sort -> 22023', r1, $q$select public.list_community_posts_page('top', null, null, null, 5, null)$q$, '22023');
  perform t.expect_fail('unknown kind -> 22023', r1, $q$select public.list_community_posts_page('new', 'poll', null, null, 5, null)$q$, '22023');
  perform t.expect_fail('garbage cursor -> 22023', r1, $q$select public.list_community_posts_page('new', null, null, null, 5, '{"id":"x"}'::jsonb)$q$, '22023', 'Invalid cursor');
  perform t.expect_fail('anon refused', 'anon', $q$select public.list_community_posts_page('new', null, null, null, 5, null)$q$, '42501');
  perform t.expect_ok('defaults work: list_community_posts_page() with no arguments', r1, 'select public.list_community_posts_page()');
  perform t.expect_ok('old offset RPC still works', r1, $q$select count(*) from public.list_community_posts('hot', null, null, null, 5, 0)$q$);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Notification preferences
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r1  text := '00000000-0000-0000-0000-000000000201';
  r2  text := '00000000-0000-0000-0000-000000000202';
  r4  text := '00000000-0000-0000-0000-000000000204';
  r5  text := '00000000-0000-0000-0000-000000000205';
  r6  text := '00000000-0000-0000-0000-000000000206';
  r7  text := '00000000-0000-0000-0000-000000000207';
  r8  text := '00000000-0000-0000-0000-000000000208';
  v   jsonb;
  v_types text[];
  v_con   text;
  v_nid   uuid;
  v_loc   time;
begin
  -- the type list must match the CHECK constraint on notifications.type
  select pg_get_constraintdef(con.oid) into v_con
  from pg_constraint con join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
  where con.conrelid = 'public.notifications'::regclass and con.contype = 'c' and a.attname = 'type';
  select array_agg(m[1] order by m[1]) into v_types from regexp_matches(v_con, '''([a-z_]+)''', 'g') as m;
  perform t.check('gg_notification_types() matches the notifications.type CHECK constraint',
    v_types = (select array_agg(x order by x) from unnest(public.gg_notification_types()) x), v_con);

  -- defaults
  v := t.val(r1, 'select public.get_notification_prefs()')::jsonb;
  perform t.check('get_notification_prefs: defaults when never saved',
    v -> 'muted_types' = '[]'::jsonb and v -> 'quiet_start' = 'null'::jsonb and v ->> 'timezone' = 'Asia/Kolkata'
    and (v ->> 'push_enabled')::boolean, v::text);
  perform t.expect_fail('get_notification_prefs: anon refused', 'anon', 'select public.get_notification_prefs()', '42501');
  perform t.expect_fail('set_notification_prefs: anon refused', 'anon',
    $q$select public.set_notification_prefs('{}', null, null, 'Asia/Kolkata', true)$q$, '42501');

  -- save / read back
  v := t.val(r1, $q$select public.set_notification_prefs(array['message','message','friend_request'], '22:00', '07:00', 'Asia/Kolkata', true)$q$)::jsonb;
  perform t.check('set_notification_prefs: returns the saved prefs (deduplicated, HH:MM times)',
    v -> 'muted_types' = '["friend_request","message"]'::jsonb and v ->> 'quiet_start' = '22:00' and v ->> 'quiet_end' = '07:00', v::text);
  v := t.val(r1, 'select public.get_notification_prefs()')::jsonb;
  perform t.check('get_notification_prefs: reads back what was saved', v ->> 'quiet_end' = '07:00' and (v ->> 'push_enabled')::boolean and v ->> 'updated_at' is not null, v::text);
  v := t.val(r1, $q$select public.set_notification_prefs(null, null, null, null, null)$q$)::jsonb;
  perform t.check('set_notification_prefs: nulls = defaults (nothing muted, no quiet hours, Asia/Kolkata, push on)',
    v -> 'muted_types' = '[]'::jsonb and v -> 'quiet_start' = 'null'::jsonb and v ->> 'timezone' = 'Asia/Kolkata' and (v ->> 'push_enabled')::boolean, v::text);

  -- validation
  perform t.expect_fail('prefs: unknown notification type -> 22023', r1,
    $q$select public.set_notification_prefs(array['bogus'], null, null, 'Asia/Kolkata', true)$q$, '22023', 'Unknown notification type');
  perform t.expect_fail('prefs: null element in muted_types -> 22023', r1,
    $q$select public.set_notification_prefs(array['message', null], null, null, 'Asia/Kolkata', true)$q$, '22023');
  perform t.expect_fail('prefs: unknown time zone -> 22023', r1,
    $q$select public.set_notification_prefs('{}', null, null, 'Mars/Olympus', true)$q$, '22023', 'Unknown time zone');
  perform t.expect_ok('prefs: another valid IANA zone is accepted', r1,
    $q$select public.set_notification_prefs('{}', null, null, 'America/New_York', true)$q$);
  perform t.expect_fail('prefs: only quiet_start -> 22023', r1,
    $q$select public.set_notification_prefs('{}', '22:00', null, 'Asia/Kolkata', true)$q$, '22023');
  perform t.expect_fail('prefs: only quiet_end -> 22023', r1,
    $q$select public.set_notification_prefs('{}', null, '07:00', 'Asia/Kolkata', true)$q$, '22023');
  perform t.expect_fail('prefs: quiet_start = quiet_end -> 22023', r1,
    $q$select public.set_notification_prefs('{}', '08:00', '08:00', 'Asia/Kolkata', true)$q$, '22023');
  perform t.expect_fail('prefs: a user without a profile is refused', '00000000-0000-0000-0000-0000000002ff',
    $q$select public.set_notification_prefs('{}', null, null, 'Asia/Kolkata', true)$q$, '42501');

  -- owner-only
  perform t.exec(r4, $q$select public.set_notification_prefs(array['message'], null, null, 'Asia/Kolkata', false)$q$);
  perform t.check('prefs: owner sees their own row through the table', t.val(r4, 'select count(*) from public.notification_prefs')::int = 1);
  perform t.check('prefs: other players'' rows are invisible (RLS)', t.val(r1, format('select count(*) from public.notification_prefs where profile_id = %L', r4))::int = 0);
  perform t.check('prefs: get_notification_prefs returns only my data', (t.val(r1, 'select public.get_notification_prefs()')::jsonb ->> 'push_enabled')::boolean);
  perform t.expect_fail('prefs: direct insert refused (RPC only)', r1,
    format($q$insert into public.notification_prefs (profile_id) values (%L)$q$, r1), '42501');
  perform t.expect_fail('prefs: direct update refused (RPC only)', r4,
    format($q$update public.notification_prefs set push_enabled = true where profile_id = %L$q$, r4), '42501');
  perform t.expect_fail('prefs: anon cannot read the table', 'anon', 'select * from public.notification_prefs', '42501');

  -- ── gg_should_push ───────────────────────────────────────────────────────────────────────────────
  perform t.check('should_push: no prefs row -> true', public.gg_should_push(r2::uuid, 'message'));
  -- r4 has push_enabled = false
  perform t.check('should_push: push_enabled = false -> false for every type',
    not public.gg_should_push(r4::uuid, 'friend_request') and not public.gg_should_push(r4::uuid, 'moderation'));
  -- r5: muted types
  perform t.exec(r5, $q$select public.set_notification_prefs(array['friend_request','message'], null, null, 'Asia/Kolkata', true)$q$);
  perform t.check('should_push: muted type -> false', not public.gg_should_push(r5::uuid, 'friend_request') and not public.gg_should_push(r5::uuid, 'message'));
  perform t.check('should_push: other types are still pushed', public.gg_should_push(r5::uuid, 'community_reply') and public.gg_should_push(r5::uuid, 'lfg_request'));
  -- r6: quiet hours crossing midnight, 22:00 -> 07:00 India time
  perform t.exec(r6, $q$select public.set_notification_prefs('{}', '22:00', '07:00', 'Asia/Kolkata', true)$q$);
  perform t.check('quiet 22-07 IST: 23:00 is quiet',  not public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 23:00+05:30'));
  perform t.check('quiet 22-07 IST: 03:00 is quiet (after midnight)', not public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 03:00+05:30'));
  perform t.check('quiet 22-07 IST: 22:00 (start) is quiet', not public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 22:00+05:30'));
  perform t.check('quiet 22-07 IST: 06:59 is quiet', not public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 06:59+05:30'));
  perform t.check('quiet 22-07 IST: 07:00 (end) is allowed', public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 07:00+05:30'));
  perform t.check('quiet 22-07 IST: 12:00 is allowed', public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 12:00+05:30'));
  perform t.check('quiet 22-07 IST: 21:59 is allowed', public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 21:59+05:30'));
  perform t.check('quiet hours use the recipient''s zone, not UTC (17:30 UTC = 23:00 IST)',
    not public.gg_should_push(r6::uuid, 'message', timestamptz '2026-03-10 17:30+00'));
  -- r7: a window inside one day, 13:00 -> 15:00
  perform t.exec(r7, $q$select public.set_notification_prefs('{}', '13:00', '15:00', 'Asia/Kolkata', true)$q$);
  perform t.check('quiet 13-15: 14:00 is quiet', not public.gg_should_push(r7::uuid, 'message', timestamptz '2026-03-10 14:00+05:30'));
  perform t.check('quiet 13-15: 12:59 allowed, 15:00 allowed',
    public.gg_should_push(r7::uuid, 'message', timestamptz '2026-03-10 12:59+05:30') and public.gg_should_push(r7::uuid, 'message', timestamptz '2026-03-10 15:00+05:30'));
  perform t.check('quiet 13-15: 23:00 allowed (not mistaken for a midnight window)', public.gg_should_push(r7::uuid, 'message', timestamptz '2026-03-10 23:00+05:30'));
  -- other time zone: 22:00-07:00 in New York
  perform t.exec(r8, $q$select public.set_notification_prefs('{}', '22:00', '07:00', 'America/New_York', true)$q$);
  perform t.check('quiet in New York: 03:00 UTC = 22:00 EST -> quiet', not public.gg_should_push(r8::uuid, 'message', timestamptz '2026-01-10 03:00+00'));
  perform t.check('quiet in New York: 12:00 UTC = 07:00 EST -> allowed', public.gg_should_push(r8::uuid, 'message', timestamptz '2026-01-10 12:00+00'));
  perform t.check('quiet in New York: 03:00 UTC in summer = 23:00 EDT -> quiet', not public.gg_should_push(r8::uuid, 'message', timestamptz '2026-07-10 03:00+00'));
  -- direct data oddities fail open
  insert into public.notification_prefs (profile_id, quiet_start, quiet_end) values ('00000000-0000-0000-0000-000000000209', '08:00', '08:00');
  perform t.check('should_push: start = end (bad row) means no quiet hours', public.gg_should_push('00000000-0000-0000-0000-000000000209', 'message', timestamptz '2026-03-10 08:00+05:30'));
  update public.notification_prefs set quiet_start = '00:00', quiet_end = '23:59', timezone = 'Not/AZone' where profile_id = '00000000-0000-0000-0000-000000000209';
  perform t.check('should_push: unknown time zone in a row fails open', public.gg_should_push('00000000-0000-0000-0000-000000000209', 'message'));
  delete from public.notification_prefs where profile_id = '00000000-0000-0000-0000-000000000209';

  perform t.expect_fail('players cannot call gg_should_push', r1, $q$select public.gg_should_push(null, 'message')$q$, '42501');
  perform t.expect_fail('players cannot call gg_dispatch_push', r1, $q$select public.gg_dispatch_push(gen_random_uuid())$q$, '42501');
end $$;

-- ── The push path: the inbox row is always created, only the push is skipped ────────────────────────
do $$
declare
  r1  uuid := '00000000-0000-0000-0000-000000000201';
  r4  uuid := '00000000-0000-0000-0000-000000000204';   -- push off
  r5  uuid := '00000000-0000-0000-0000-000000000205';   -- friend_request + message muted
  r6  uuid := '00000000-0000-0000-0000-000000000206';   -- quiet 22-07 IST
  r7  uuid := '00000000-0000-0000-0000-000000000207';
  r11 uuid := '00000000-0000-0000-0000-000000000211';   -- no prefs
  r12 uuid := '00000000-0000-0000-0000-000000000212';
  v_id uuid;
  n0   integer;
  v_start time;
  v_end   time;
  v_tz text := 'Asia/Kolkata';
begin
  delete from t.push_calls;

  v_id := public.gg_notify(r11, 'friend_request', 'Someone wants to be friends', null, public.gg_route('/friends'), r1);
  perform t.check('push path: no prefs -> inbox row created and push sent',
    exists (select 1 from public.notifications where id = v_id) and exists (select 1 from t.push_calls where notification_id = v_id));

  v_id := public.gg_notify(r4, 'friend_request', 'Someone wants to be friends', null, public.gg_route('/friends'), r1);
  perform t.check('push path: push_enabled=false -> inbox row still created, NO push',
    exists (select 1 from public.notifications where id = v_id) and not exists (select 1 from t.push_calls where notification_id = v_id));

  v_id := public.gg_notify(r5, 'friend_request', 'Someone wants to be friends', null, public.gg_route('/friends'), r1);
  perform t.check('push path: muted type -> inbox row still created, NO push',
    exists (select 1 from public.notifications where id = v_id) and not exists (select 1 from t.push_calls where notification_id = v_id));
  v_id := public.gg_notify(r5, 'community_reply', 'Someone replied', null, public.gg_route('/community'), r1);
  perform t.check('push path: a type that is not muted is still pushed',
    exists (select 1 from t.push_calls where notification_id = v_id));

  -- message notifications bypass the trigger and call gg_dispatch_push themselves
  insert into public.notifications (recipient_id, type, title) values (r5, 'message', 'New message') returning id into v_id;
  perform public.gg_dispatch_push(v_id);
  perform t.check('push path: muted message type -> no push through gg_dispatch_push', not exists (select 1 from t.push_calls where notification_id = v_id));
  insert into public.notifications (recipient_id, type, title) values (r11, 'message', 'New message') returning id into v_id;
  perform public.gg_dispatch_push(v_id);
  perform t.check('push path: message type with no prefs is pushed through gg_dispatch_push', exists (select 1 from t.push_calls where notification_id = v_id));

  -- quiet hours around "now" in the recipient's zone (a window that always contains the current time, even across midnight)
  v_start := (now() at time zone v_tz)::time - interval '1 hour';
  v_end   := (now() at time zone v_tz)::time + interval '1 hour';
  insert into public.notification_prefs (profile_id, quiet_start, quiet_end, timezone) values (r12, v_start, v_end, v_tz);
  v_id := public.gg_notify(r12, 'friend_request', 'Someone wants to be friends', null, public.gg_route('/friends'), r1);
  perform t.check('push path: inside quiet hours -> inbox row still created, NO push',
    exists (select 1 from public.notifications where id = v_id) and not exists (select 1 from t.push_calls where notification_id = v_id));
  update public.notification_prefs set quiet_start = v_start + interval '3 hours', quiet_end = v_end + interval '4 hours' where profile_id = r12;
  v_id := public.gg_notify(r12, 'friend_request', 'Someone wants to be friends', null, public.gg_route('/friends'), r1);
  perform t.check('push path: outside quiet hours -> pushed', exists (select 1 from t.push_calls where notification_id = v_id));

  -- a notification that no longer exists (service-role style call) still dispatches, as before
  select count(*) into n0 from t.push_calls;
  perform public.gg_dispatch_push(gen_random_uuid());
  perform t.check('push path: unknown notification id still dispatches (unchanged behaviour)', (select count(*) from t.push_calls) = n0 + 1);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Moderator tools
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r1  text := '00000000-0000-0000-0000-000000000201';
  r3  text := '00000000-0000-0000-0000-000000000203';   -- moderator
  r11 uuid := '00000000-0000-0000-0000-000000000211';
  r12 uuid := '00000000-0000-0000-0000-000000000212';
  r9  uuid := '00000000-0000-0000-0000-000000000209';
  v   jsonb;
  f1 uuid; f2 uuid; f3 uuid; f4 uuid; f5 uuid; f6 uuid; f7 uuid; fself uuid;
begin
  insert into public.content_flags (profile_id, source, category, excerpt, created_at) values
    (r11, 'community_posts.body', 'self_harm', 'kys noob', now() - interval '40 days') returning id into f1;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r11, 'messages.body', 'self_harm', 'kys') returning id into f2;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r11, 'messages.body', 'abuse_hi', 'teri maa ki') returning id into f3;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r12, 'clips.title', 'self_harm', 'go die') returning id into f4;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r12, 'clips.caption', 'self_harm', 'kill yourself') returning id into f5;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r9, 'clips.caption', 'self_harm', 'kys') returning id into f6;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r9, 'clips.caption', 'self_harm', 'kys') returning id into f7;
  insert into public.content_flags (profile_id, source, category, excerpt) values (r3::uuid, 'clips.caption', 'self_harm', 'kys') returning id into fself;

  -- list
  v := t.val(r3, $q$select jsonb_agg(j) from public.list_content_flags('open', 100, 0) j$q$)::jsonb;
  perform t.check('list_content_flags: moderator sees the open queue with player + offender counts',
    (select count(*) from jsonb_array_elements(v) j where j -> 'profile' ->> 'username' = 'rtwo11') = 3
    and (select bool_and((j -> 'offender' ->> 'flags_total')::int = 3 and (j -> 'offender' ->> 'flags_open')::int = 3
                         and (j -> 'offender' ->> 'flags_30d')::int = 2)
         from jsonb_array_elements(v) j where j -> 'profile' ->> 'username' = 'rtwo11')
    and (select count(*) from jsonb_array_elements(v) j where j -> 'profile' ->> 'username' = 'rtwo12') = 2
    and (v -> 0 -> 'flag') ?& array['id', 'source', 'category', 'excerpt', 'status', 'created_at']
    and (v -> 0 -> 'profile') ?& array['id', 'username', 'display_name', 'avatar_url', 'banned_until'], left(v::text, 300));
  perform t.check('list_content_flags: newest first',
    (select array_agg(j -> 'flag' ->> 'created_at' order by o) = array_agg(j -> 'flag' ->> 'created_at' order by (j -> 'flag' ->> 'created_at')::timestamptz desc)
       from jsonb_array_elements(v) with ordinality as e(j, o)));
  perform t.check('list_content_flags: limit / offset', jsonb_array_length(t.val(r3, $q$select jsonb_agg(j) from public.list_content_flags('open', 2, 1) j$q$)::jsonb) = 2);
  perform t.expect_fail('list_content_flags: a normal player is refused', r1, $q$select * from public.list_content_flags()$q$, '42501', 'Moderators only');
  perform t.expect_fail('list_content_flags: anon refused', 'anon', $q$select * from public.list_content_flags()$q$, '42501');
  perform t.expect_fail('list_content_flags: unknown status -> 22023', r3, $q$select * from public.list_content_flags('bogus')$q$, '22023');

  -- resolve
  perform t.exec(r3, format('select public.resolve_content_flag(%L, %L)', f1, 'dismiss'));
  perform t.check('dismiss: flag reviewed, audit columns set, nobody notified',
    (select status = 'reviewed' and resolved_by = r3::uuid and resolved_at is not null and resolution = 'dismiss' from public.content_flags where id = f1)
    and not exists (select 1 from public.notifications where recipient_id = r11 and type = 'moderation'));

  perform t.exec(r3, format('select public.resolve_content_flag(%L, %L)', f2, 'warn'));
  perform t.check('warn: flag reviewed + the player gets a moderation notification (no ban)',
    (select status = 'reviewed' and resolution = 'warn' from public.content_flags where id = f2)
    and exists (select 1 from public.notifications where recipient_id = r11 and type = 'moderation' and title = 'A moderator sent you a warning'
                and data ->> 'action' = 'warn' and not (data ? 'actor_id'))
    and (select banned_until is null from public.profiles where id = r11));

  perform t.exec(r3, format('select public.resolve_content_flag(%L, %L)', f3, 'ban_1d'));
  perform t.check('ban_1d: banned for 1 day + notification',
    (select banned_until between now() + interval '23 hours 59 minutes' and now() + interval '1 day 1 minute' from public.profiles where id = r11)
    and exists (select 1 from public.notifications where recipient_id = r11 and type = 'moderation' and data ->> 'action' = 'ban_user')
    and (select status = 'reviewed' and resolution = 'ban_1d' from public.content_flags where id = f3));
  perform t.check('ban_1d: the player''s own get_my_status reports it',
    (t.val(r11::text, 'select public.get_my_status()')::jsonb ->> 'banned_until') is not null);
  perform t.expect_fail('a banned player cannot post (existing 0009 restriction)', r11::text,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Banned player post', 'A perfectly normal body text')$q$, r11), '42501');

  perform t.exec(r3, format('select public.resolve_content_flag(%L, %L)', f4, 'ban_7d'));
  perform t.check('ban_7d: banned for 7 days',
    (select banned_until between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute' from public.profiles where id = r12));
  perform t.exec(r3, format('select public.resolve_content_flag(%L, %L)', f5, 'ban_1d'));
  perform t.check('a shorter ban never shortens a longer existing one',
    (select banned_until > now() + interval '6 days' from public.profiles where id = r12));

  perform t.exec(r3, format('select public.resolve_content_flag(%L, %L)', f6, 'warn'));
  perform t.expect_fail('resolving twice -> 22023 (no double warnings)', r3,
    format('select public.resolve_content_flag(%L, %L)', f6, 'ban_7d'), '22023', '%already been reviewed%');
  perform t.check('the refused second resolve changed nothing', (select banned_until is null from public.profiles where id = r9));
  perform t.expect_fail('unknown action -> 22023', r3, format('select public.resolve_content_flag(%L, %L)', f7, 'ban_30d'), '22023');
  perform t.check('flag stays open after a refused action', (select status = 'open' from public.content_flags where id = f7));
  perform t.expect_fail('unknown flag -> P0002', r3, $q$select public.resolve_content_flag(gen_random_uuid(), 'dismiss')$q$, 'P0002');
  perform t.expect_fail('resolve: a normal player is refused', r1, format('select public.resolve_content_flag(%L, %L)', f7, 'dismiss'), '42501', 'Moderators only');
  perform t.expect_fail('resolve: anon refused', 'anon', format('select public.resolve_content_flag(%L, %L)', f7, 'dismiss'), '42501');
  perform t.expect_fail('a moderator cannot ban themselves through a flag', r3, format('select public.resolve_content_flag(%L, %L)', fself, 'ban_1d'), '22023');
  perform t.check('self-ban refused: still open and not banned',
    (select status = 'open' from public.content_flags where id = fself) and (select banned_until is null from public.profiles where id = r3::uuid));
  perform t.expect_fail('moderators cannot write the audit columns directly', r3,
    format($q$update public.content_flags set resolution = 'dismiss' where id = %L$q$, f7), '42501');

  v := t.val(r3, $q$select jsonb_agg(j) from public.list_content_flags('reviewed', 100, 0) j$q$)::jsonb;
  perform t.check('list_content_flags: reviewed list shows resolutions and the active ban',
    exists (select 1 from jsonb_array_elements(v) j where j -> 'flag' ->> 'id' = f3::text and j -> 'flag' ->> 'resolution' = 'ban_1d'
            and j -> 'profile' ->> 'banned_until' is not null)
    and not exists (select 1 from jsonb_array_elements(v) j where j -> 'flag' ->> 'id' = f7::text));
  perform t.check('resolved flags no longer in the open queue',
    not exists (select 1 from jsonb_array_elements(t.val(r3, $q$select jsonb_agg(j) from public.list_content_flags('open', 100, 0) j$q$)::jsonb) j
                where j -> 'flag' ->> 'id' = f1::text));

  -- blocked terms: moderators use the table directly (RLS from 0019)
  perform t.expect_ok('blocked terms: moderator can add', r3, $q$insert into public.gg_blocked_terms (term, severity, category) values ('roundtwo test', 'flag', 'slur')$q$);
  perform t.check('blocked terms: moderator can list', t.val(r3, $q$select count(*) from public.gg_blocked_terms where term = 'roundtwo test'$q$)::int = 1);
  perform t.expect_ok('blocked terms: moderator can remove', r3, $q$delete from public.gg_blocked_terms where term = 'roundtwo test'$q$);
  perform t.check('blocked terms: a normal player sees none', t.val(r1, 'select count(*) from public.gg_blocked_terms')::int = 0);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Privileges of the new objects
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.get_clip_feed_page(text, text, integer, jsonb)',
    'public.list_community_posts_page(text, text, text, text, integer, jsonb)',
    'public.get_my_profile()',
    'public.get_notification_prefs()',
    'public.set_notification_prefs(text[], time, time, text, boolean)',
    'public.list_content_flags(text, integer, integer)',
    'public.resolve_content_flag(uuid, text)'] loop
    perform t.check('app RPC executable by signed-in players, not anon / public: ' || f,
      has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
      and not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      where p.oid = f::regprocedure and a.grantee = 0));
  end loop;
  foreach f in array array[
    'public.gg_should_push(uuid, text, timestamptz)',
    'public.gg_dispatch_push(uuid)',
    'public.gg_notification_types()'] loop
    perform t.check('internal function closed to anon and signed-in players: ' || f,
      not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'));
  end loop;
  perform t.check('notification_prefs: RLS enabled', (select relrowsecurity from pg_class where oid = 'public.notification_prefs'::regclass));
  perform t.check('notification_prefs: anon has no table privileges', not has_table_privilege('anon', 'public.notification_prefs', 'select'));
  perform t.check('profiles: authenticated has no table-wide SELECT', not has_table_privilege('authenticated', 'public.profiles', 'select'));
  perform t.check('profiles: banned_until is not column-readable by authenticated', not has_column_privilege('authenticated', 'public.profiles', 'banned_until', 'select'));
  perform t.check('profiles: every other column is readable',
    (select bool_and(has_column_privilege('authenticated', 'public.profiles', a.attname, 'select'))
       from pg_attribute a where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
        and a.attname not in ('banned_until', 'birth_month', 'age_band', 'terms_version',
                              'terms_accepted_at',       -- private since 0021
                              'gender', 'duo_with')));   -- private since 0025
end $$;

-- ── Summary ─────────────────────────────────────────────────────────────────────────────────────────
select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

-- Security review: flags change only through resolve_content_flag (audit trail), never by direct UPDATE.
do $$
begin
  perform t.expect_fail('content_flags: moderator cannot UPDATE status directly', '00000000-0000-0000-0000-000000000203',
    $q$update public.content_flags set status = 'open'$q$, '42501');
  perform t.check('content_flags: authenticated has no UPDATE privilege',
    not has_table_privilege('authenticated', 'public.content_flags', 'update'));
end $$;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'round2 tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'round2 tests failed: % of %', v_failed, v_total;
  end if;
end $$;
