-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0033 – upload clips from the phone (no YouTube link needed).
--
-- The app shrinks the video on the phone (at most 1080p, about 4.5 Mbit/s, at most 60 seconds,
-- location metadata removed), uploads it and a poster frame to the public "clip-videos" bucket under the
-- player's own folder, then calls post_upload_clip. The clip plays inside the app.
--
--   • Storage bucket 'clip-videos': public, 50 MB per file (the Free plan's maximum), mp4 + jpeg.
--     Upload/delete only inside your own folder (<your id>/...); signed-in players can read.
--   • clips: platform 'upload' allowed; columns video_path, thumb_path, duration_s, width, height,
--     checked by the table (paths must be in the author's folder).
--   • post_upload_clip(...) → uuid: the same checks as post_clip (age step and pause via
--     gg_scrim_actor, game, title 3–80, caption ≤ 300, tournament rules, 10 clips a day), plus:
--     the video must already be uploaded.
--   • Removing or deleting an uploaded clip queues its files in pending_storage_deletions.
--
-- Free-plan budget: 1 GB storage (about 100 one-minute clips) and 5 GB + 5 GB cached egress a
-- month. Move videos to Cloudflare R2 (10 GB free, no egress fees) when that gets tight.
-- Requires 0001–0032. Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Storage ───────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clip-videos', 'clip-videos', true, 52428800, array['video/mp4', 'image/jpeg'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "clip_videos_read_authenticated" on storage.objects;
create policy "clip_videos_read_authenticated" on storage.objects
  for select to authenticated
  using (bucket_id = 'clip-videos');

drop policy if exists "clip_videos_insert_own_folder" on storage.objects;
create policy "clip_videos_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'clip-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "clip_videos_delete_own_folder" on storage.objects;
create policy "clip_videos_delete_own_folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'clip-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── Clips table ───────────────────────────────────────────────────────────────
alter table public.clips add column if not exists video_path text;
alter table public.clips add column if not exists thumb_path text;
alter table public.clips add column if not exists duration_s numeric(5, 1);
alter table public.clips add column if not exists width integer;
alter table public.clips add column if not exists height integer;

do $$
begin
  alter table public.clips drop constraint if exists clips_platform_check;
  alter table public.clips add constraint clips_platform_check
    check (platform in ('youtube', 'twitch', 'medal', 'upload'));

  alter table public.clips drop constraint if exists clips_upload_media_check;
  alter table public.clips add constraint clips_upload_media_check check (
    case when platform = 'upload' then
      video_path is not null
      and video_path ~ ('^' || author_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$')
      and (thumb_path is null
           or thumb_path ~ ('^' || author_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'))
      and duration_s between 1 and 61
      and (width is null or width between 16 and 4096)
      and (height is null or height between 16 and 4096)
    else
      video_path is null and thumb_path is null
    end);
end;
$$;

-- ── post_upload_clip ──────────────────────────────────────────────────────────
create or replace function public.post_upload_clip(
  p_video_path     text,
  p_thumb_path     text,
  p_duration_s     numeric,
  p_width          integer,
  p_height         integer,
  p_game_id        text,
  p_title          text,
  p_caption        text,
  p_tournament_id  uuid default null,
  p_is_sensitive   boolean default false
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me         uuid := public.gg_scrim_actor();
  v_title    text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_caption  text := nullif(btrim(coalesce(p_caption, '')), '');
  v_video_id text;
  v_id       uuid;
begin
  perform public.gg_require_social(me);   -- age step done
  if p_video_path is null or (storage.foldername(p_video_path))[1] is distinct from me::text then
    raise exception 'Upload your video first' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'clip-videos' and o.name = p_video_path) then
    raise exception 'Your video didn''t finish uploading. Try again.' using errcode = '22023';
  end if;
  if p_thumb_path is not null
     and not exists (select 1 from storage.objects o where o.bucket_id = 'clip-videos' and o.name = p_thumb_path) then
    raise exception 'Your video didn''t finish uploading. Try again.' using errcode = '22023';
  end if;
  if p_duration_s is null or p_duration_s not between 1 and 61 then
    raise exception 'Clips can be up to 60 seconds' using errcode = '22023';
  end if;
  if p_game_id is null or not exists (select 1 from public.games where id = p_game_id) then
    raise exception 'Choose a game' using errcode = '22023';
  end if;
  if char_length(v_title) not between 3 and 80 then
    raise exception 'Title must be 3–80 characters' using errcode = '22023';
  end if;
  if char_length(v_caption) > 300 then
    raise exception 'Caption can be at most 300 characters' using errcode = '22023';
  end if;
  if p_tournament_id is not null and not exists (select 1 from public.tournaments where id = p_tournament_id) then
    raise exception 'Tournament not found' using errcode = 'P0002';
  end if;
  -- Cup clips: only the organiser, or a player on a team entered in that tournament (as post_clip).
  if p_tournament_id is not null
     and not exists (select 1 from public.tournaments t
                     where t.id = p_tournament_id and t.organiser_id = me)
     and not exists (select 1 from public.tournament_teams tt
                     join public.team_members tm on tm.team_id = tt.team_id
                     where tt.tournament_id = p_tournament_id and tt.status <> 'withdrawn'
                       and tm.profile_id = me)
     and not exists (select 1 from public.tournament_rosters r
                     join public.tournament_teams tt on tt.tournament_id = r.tournament_id and tt.team_id = r.team_id
                     where r.tournament_id = p_tournament_id and tt.status <> 'withdrawn'
                       and r.profile_id = me) then
    raise exception 'You can only link a tournament your team entered' using errcode = '42501';
  end if;

  -- The same daily limit as link clips (shared count).
  perform pg_advisory_xact_lock(hashtextextended('gg_post_clip:' || me::text, 0));
  if (select count(*) from public.clips
      where author_id = me and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You''ve shared 10 clips today. Try again tomorrow.' using errcode = 'P0001';
  end if;

  v_video_id := regexp_replace(split_part(p_video_path, '/', 2), '\.mp4$', '');
  insert into public.clips (author_id, game_id, url, platform, video_id, title, caption, tournament_id, is_sensitive,
                            video_path, thumb_path, duration_s, width, height)
  values (me, p_game_id,
          -- For reference only: the app builds the address from video_path.
          'https://swjjkryldavijgohiphy.supabase.co/storage/v1/object/public/clip-videos/' || p_video_path,
          'upload', v_video_id,
          public.gg_clean_text(v_title), public.gg_clean_text(v_caption), p_tournament_id, coalesce(p_is_sensitive, false),
          p_video_path, p_thumb_path, round(p_duration_s, 1), p_width, p_height)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.post_upload_clip(text, text, numeric, integer, integer, text, text, text, uuid, boolean) from public, anon;
grant execute on function public.post_upload_clip(text, text, numeric, integer, integer, text, text, text, uuid, boolean) to authenticated;

-- ── Clean-up: removed or deleted uploads free their files ──────────────────────
create or replace function public.handle_clip_media_removed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.platform = 'upload'
     and (tg_op = 'DELETE' or (old.removed_at is null and new.removed_at is not null)) then
    begin
      insert into public.pending_storage_deletions (bucket_id, path)
      select 'clip-videos', p from unnest(array[old.video_path, old.thumb_path]) p where p is not null
      on conflict (bucket_id, path) do update set processed_at = null, created_at = now();
    exception when others then
      raise warning 'could not queue clip files of % (%)', old.id, sqlerrm; -- never block the change
    end;
  end if;
  return null;
end;
$$;
revoke all on function public.handle_clip_media_removed() from public, anon, authenticated;

drop trigger if exists clips_after_media_removed on public.clips;
create trigger clips_after_media_removed
  after update of removed_at or delete on public.clips
  for each row execute function public.handle_clip_media_removed();
