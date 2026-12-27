-- Tests for 0033_native_clips.sql. Own fixtures: ids …11NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1100 + n)::text
$$;
create function t.mk(n integer, p_name text, p_aged boolean default true) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@clip.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  if p_aged then
    perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                  extract(year from born)::int, extract(month from born)::int, 'v1'));
  end if;
end $$;
create function t.vid(p_who text, n integer, ext text default 'mp4') returns text language sql immutable as $$
  select p_who || '/00000000-0000-4000-8000-' || lpad(n::text, 12, '0') || '.' || ext
$$;
-- post_upload_clip call text for this player.
create function t.post(p_video text, p_thumb text, p_dur numeric default 20, p_title text default 'Ace on Ascent') returns text
language sql as $$
  select format($q$select public.post_upload_clip(%L, %L, %s, 720, 1280, 'valorant', %L, 'clean', null, false)$q$,
                p_video, p_thumb, p_dur, p_title)
$$;

do $$
begin
  perform t.mk(1, 'clip_one');
  perform t.mk(2, 'clip_two');
  perform t.mk(3, 'clip_noage', false);
  grant usage on schema storage to authenticated;
  grant select, insert, delete on storage.objects to authenticated;
  -- Files already uploaded (as the storage API would after a successful upload).
  insert into storage.objects (bucket_id, name) values
    ('clip-videos', t.vid(t.u(1), 1)), ('clip-videos', t.vid(t.u(1), 2, 'jpg')),
    ('clip-videos', t.vid(t.u(1), 3)), ('clip-videos', t.vid(t.u(2), 4));
  delete from public.gg_rate_events;
end $$;

do $$
declare
  me text := t.u(1);
  v_id uuid;
  v jsonb;
begin
  perform t.check('the clip-videos bucket is public, 50 MB, mp4 + jpeg',
    exists (select 1 from storage.buckets where id = 'clip-videos' and public and file_size_limit = 52428800
            and allowed_mime_types = array['video/mp4', 'image/jpeg']));
  perform t.expect_ok('upload into my own folder', me,
    format($q$insert into storage.objects (bucket_id, name) values ('clip-videos', %L)$q$, t.vid(me, 9)));
  perform t.expect_fail('upload into someone else''s folder is refused', me,
    format($q$insert into storage.objects (bucket_id, name) values ('clip-videos', %L)$q$, t.vid(t.u(2), 10)), '42501');

  perform t.expect_fail('players without the age step are asked for it', t.u(3), t.post(t.vid(t.u(3), 5), null), 'P0001', 'age_required');
  perform t.expect_fail('someone else''s video is refused', me, t.post(t.vid(t.u(2), 4), null), '22023');
  perform t.expect_fail('a video that was never uploaded is refused', me, t.post(t.vid(me, 77), null), '22023');
  perform t.expect_fail('over 60 seconds is refused', me, t.post(t.vid(me, 1), null, 75), '22023');
  perform t.expect_fail('a short title is refused', me, t.post(t.vid(me, 1), null, 20, 'gg'), '22023');

  v_id := t.val(me, t.post(t.vid(me, 1), t.vid(me, 2, 'jpg')))::uuid;
  perform t.check('an uploaded clip is posted', v_id is not null);
  v := t.val(t.u(2), format($q$select j from public.get_clip_feed_page('for_you', null, 50, null) x, jsonb_array_elements(x -> 'items') j
                              where j ->> 'id' = %L$q$, v_id))::jsonb;
  perform t.check('the feed carries the video, poster and length',
    v ->> 'platform' = 'upload' and v ->> 'video_path' = t.vid(me, 1) and v ->> 'thumb_path' = t.vid(me, 2, 'jpg')
    and (v ->> 'duration_s')::numeric = 20, coalesce(v::text, 'null'));

  perform t.expect_fail('link clips can''t carry a video path', me,
    format($q$update public.clips set video_path = %L where id = %L$q$, t.vid(me, 3), v_id), '42501');

  delete from public.pending_storage_deletions where bucket_id = 'clip-videos';
  perform t.exec(me, format('select public.delete_clip(%L)', v_id));
  perform t.check('deleting an uploaded clip queues its video and poster for removal',
    (select count(*) from public.pending_storage_deletions where bucket_id = 'clip-videos'
       and path in (t.vid(me, 1), t.vid(me, 2, 'jpg')) and processed_at is null) = 2);
  perform t.check('the clean-up trigger is closed to players',
    not has_function_privilege('authenticated', 'public.handle_clip_media_removed()', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'native clip tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'native clip tests failed: % of %', v_failed, v_total;
  end if;
end $$;
