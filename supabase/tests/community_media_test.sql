-- Tests for 0026_community_media.sql: images on community posts, the event kind, a linked tournament,
-- the community storage bucket's folder rules and image clean-up. Runs after gender_duo_test.sql
-- (own fixtures: ids …08NN).

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-000000000' || (800 + n)::text
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@media.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;
-- A post insert by this player with these images (and kind / tournament).
create function t.post(p_who text, p_images text[], p_kind text default 'take', p_tournament uuid default null) returns text
language sql as $$
  select format($q$insert into public.community_posts (author_id, kind, title, body, images, tournament_id)
                   values (%L, %L, 'Media test title', 'Body text here', %L::text[], %L)$q$,
                p_who, p_kind, p_images, p_tournament)
$$;
create function t.img(p_who text, n integer) returns text language sql immutable as $$
  select p_who || '/00000000-0000-4000-8000-' || lpad(n::text, 12, '0') || '.jpg'
$$;

do $$
begin
  perform t.mk(1, 'media_one');
  perform t.mk(2, 'media_two');
  insert into public.tournaments (id, organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
  values ('00000000-0000-4000-8000-0000000008aa', t.u(1)::uuid, 'valorant', 'Media Cup', 8,
          now() + interval '2 days', now() + interval '3 days', 'https://www.twitch.tv/vinq');
  -- Supabase grants these on storage.objects; the scratch stubs don't.
  grant usage on schema storage to authenticated;
  grant select, insert, delete on storage.objects to authenticated;
  delete from public.gg_rate_events;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Images on posts
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a text := t.u(1);
  b text := t.u(2);
begin
  perform t.expect_ok('a post with 2 images in my folder', a, t.post(a, array[t.img(a, 1), t.img(a, 2)]));
  perform t.expect_ok('a post with no images (default)', a,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'No images here', 'Body')$q$, a));
  perform t.expect_fail('images in someone else''s folder are refused', a, t.post(a, array[t.img(b, 3)]), '23514');
  perform t.expect_fail('more than 4 images are refused', a,
    t.post(a, array[t.img(a, 4), t.img(a, 5), t.img(a, 6), t.img(a, 7), t.img(a, 8)]), '23514');
  perform t.expect_fail('odd file names are refused', a, t.post(a, array[a || '/../../avatars/x.jpg']), '23514');
  perform t.expect_fail('other file types are refused', a,
    t.post(a, array[a || '/00000000-0000-4000-8000-000000000009.gif']), '23514');
  delete from public.gg_rate_events;
  perform t.expect_fail('images can''t be changed after posting', a,
    format($q$update public.community_posts set images = '{}' where author_id = %L$q$, a), '42501');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Events and a linked tournament
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a text := t.u(1);
  v jsonb;
begin
  delete from public.gg_rate_events;
  perform t.expect_ok('an event post linking a tournament', a,
    t.post(a, array[t.img(a, 10)], 'event', '00000000-0000-4000-8000-0000000008aa'));
  perform t.expect_fail('unknown kinds are still refused', a, t.post(a, '{}', 'meme'), '23514');

  v := t.val(t.u(2), $q$select public.list_community_posts_page('new', 'event', null, null, 20, null)$q$)::jsonb;
  perform t.check('the feed filters events',
    jsonb_array_length(v -> 'items') >= 1
    and (select bool_and(x -> 'post' ->> 'kind' = 'event') from jsonb_array_elements(v -> 'items') x), v::text);
  perform t.check('feed rows carry images and the tournament',
    (select bool_or(x -> 'post' ->> 'tournament_id' = '00000000-0000-4000-8000-0000000008aa'
                    and jsonb_array_length(x -> 'post' -> 'images') = 1)
     from jsonb_array_elements(v -> 'items') x), v::text);
  perform t.expect_ok('the offset feed accepts event too', t.u(2),
    $q$select count(*) from public.list_community_posts('new', 'event', null, null, 20, 0)$q$);
  perform t.expect_fail('the feed still refuses unknown kinds', t.u(2),
    $q$select public.list_community_posts_page('new', 'meme', null, null, 20, null)$q$, '22023');

  delete from public.tournaments where id = '00000000-0000-4000-8000-0000000008aa';
  perform t.check('deleting the tournament keeps the post and clears the link',
    exists (select 1 from public.community_posts where author_id = a::uuid and kind = 'event' and tournament_id is null));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Storage folder rules and clean-up
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a text := t.u(1);
  b text := t.u(2);
begin
  perform t.check('the community bucket is public, images only, 4 MB',
    exists (select 1 from storage.buckets where id = 'community' and public and file_size_limit = 4194304
            and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']));
  perform t.expect_ok('upload into my own folder', a,
    format($q$insert into storage.objects (bucket_id, name) values ('community', %L)$q$, t.img(a, 20)));
  perform t.expect_fail('upload into someone else''s folder is refused', a,
    format($q$insert into storage.objects (bucket_id, name) values ('community', %L)$q$, t.img(b, 21)), '42501');
  perform t.check('I can''t delete someone else''s image',
    t.val(b, format($q$with d as (delete from storage.objects where bucket_id = 'community' and name = %L returning 1)
                      select count(*) from d$q$, t.img(a, 20)))::int = 0);

  delete from public.pending_storage_deletions where bucket_id = 'community';
  perform t.exec(a, format($q$delete from public.community_posts where author_id = %L and cardinality(images) = 2$q$, a));
  perform t.check('deleting a post queues its images for removal',
    (select count(*) from public.pending_storage_deletions where bucket_id = 'community'
       and path in (t.img(a, 1), t.img(a, 2)) and processed_at is null) = 2);
  perform t.check('the clean-up trigger function is closed to players',
    not has_function_privilege('authenticated', 'public.handle_community_post_images_deleted()', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'community media tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'community media tests failed: % of %', v_failed, v_total;
  end if;
end $$;
