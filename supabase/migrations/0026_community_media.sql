-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0026 – Community posts with images, an "event" kind and a linked tournament.
--
--   storage bucket 'community'  public URLs, JPEG/PNG/WebP up to 4 MB, files at community/<author id>/<uuid>.<ext>;
--                               a player can add and delete files only in their own folder.
--   community_posts.images      up to 4 paths in that bucket, all in the author's folder (checked here).
--   community_posts.kind        adds 'event' (tournaments, scrims, meetups).
--   community_posts.tournament_id  optional tournament the post invites people to.
--   Deleting a post (or the account, which cascades) queues its images in pending_storage_deletions.
--   list_community_posts / list_community_posts_page: 0021 versions, now accepting p_kind = 'event'.
--
-- Images and the tournament are set when posting; editing a post keeps them. Requires 0001–0025.
-- Idempotent: safe to run again. Drops no data.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Storage ─────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community', 'community', true, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "community_read_authenticated" on storage.objects;
create policy "community_read_authenticated" on storage.objects
  for select to authenticated
  using (bucket_id = 'community');

drop policy if exists "community_insert_own_folder" on storage.objects;
create policy "community_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'community' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "community_delete_own_folder" on storage.objects;
create policy "community_delete_own_folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'community' and (storage.foldername(name))[1] = auth.uid()::text);

-- ── Posts ───────────────────────────────────────────────────────────────────
alter table public.community_posts add column if not exists images text[] not null default '{}';
alter table public.community_posts add column if not exists tournament_id uuid references public.tournaments (id) on delete set null;
create index if not exists community_posts_tournament_idx on public.community_posts (tournament_id) where tournament_id is not null;

do $$
begin
  -- At most 4 paths, each <author id>/<uuid>.(jpg|png|webp): one pattern over the joined list (a check
  -- can't loop, and a helper function would have to be executable by players).
  alter table public.community_posts drop constraint if exists community_posts_images_check;
  alter table public.community_posts add constraint community_posts_images_check
    check (cardinality(images) <= 4
           and array_position(images, null) is null
           and (cardinality(images) = 0
                or ('|' || array_to_string(images, '|')) ~ ('^(\|' || author_id::text
                   || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp))+$')));
  -- 0006 created the kind check inline (named community_posts_kind_check); widen it to 'event'.
  alter table public.community_posts drop constraint if exists community_posts_kind_check;
  alter table public.community_posts add constraint community_posts_kind_check
    check (kind in ('take', 'question', 'event'));
end;
$$;

grant insert (images, tournament_id) on public.community_posts to authenticated;

-- Deleting a post (or its author's account) queues its images for the maintenance job.
create or replace function public.handle_community_post_images_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if cardinality(old.images) > 0 then
    begin
      insert into public.pending_storage_deletions (bucket_id, path)
      select 'community', i from unnest(old.images) i
      on conflict (bucket_id, path) do update set processed_at = null, created_at = now();
    exception when others then
      raise warning 'could not queue community images of post % (%)', old.id, sqlerrm; -- never block a delete
    end;
  end if;
  return null;
end;
$$;
revoke all on function public.handle_community_post_images_deleted() from public, anon, authenticated;

drop trigger if exists community_posts_after_delete_images on public.community_posts;
create trigger community_posts_after_delete_images
  after delete on public.community_posts
  for each row execute function public.handle_community_post_images_deleted();

-- ── Feeds: 0021 + 'event' accepted as a kind filter ────────────────────────
create or replace function public.list_community_posts(
  p_sort     text,
  p_kind     text,
  p_game_id  text,
  p_search   text,
  p_limit    integer default 20,
  p_offset   integer default 0
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_sort   text := coalesce(p_sort, 'hot');
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like   text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if v_sort not in ('hot','new','unanswered') then
    raise exception 'Unknown sort: %', v_sort using errcode = '22023';
  end if;
  if p_kind is not null and p_kind not in ('take','question','event') then
    raise exception 'Unknown post kind: %', p_kind using errcode = '22023';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(left(v_search, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select jsonb_build_object(
           'post', to_jsonb(p),
           'author', jsonb_build_object('id', a.id, 'username', a.username,
                                        'display_name', a.display_name, 'avatar_url', a.avatar_url),
           'has_gg', exists (select 1 from public.community_post_ggs g
                             where g.post_id = p.id and g.profile_id = me),
           'is_solved', (p.kind = 'question' and p.solved_reply_id is not null)
         )
  from public.community_posts p
  join public.profiles a on a.id = p.author_id
  where (p_kind is null or p.kind = p_kind)
    and (not p.is_sensitive or p.author_id = me or not public.gg_hides_sensitive())   -- 0021
    and (p_game_id is null or p.game_id = p_game_id)
    and (v_sort <> 'unanswered' or (p.kind = 'question' and p.reply_count = 0))
    -- 0011: a spoiler post's body is hidden, so search only matches its title.
    and (v_like is null or p.title ilike v_like or (not p.is_spoiler and p.body ilike v_like))
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me and b.blocked_id = p.author_id)
         or (b.blocker_id = p.author_id and b.blocked_id = me)
    )
  order by
    case when v_sort = 'hot' then
      (p.gg_count + 2 * p.reply_count + 1)::double precision
      / power(greatest(extract(epoch from (now() - p.created_at))::double precision, 0) / 3600.0 + 2, 1.5)
    end desc nulls last,
    p.created_at desc,
    p.id desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.list_community_posts(text, text, text, text, integer, integer) from public, anon;
grant execute on function public.list_community_posts(text, text, text, text, integer, integer) to authenticated;

create or replace function public.list_community_posts_page(
  p_sort     text    default 'hot',
  p_kind     text    default null,
  p_game_id  text    default null,
  p_search   text    default null,
  p_limit    integer default 20,
  p_cursor   jsonb   default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_sort   text := coalesce(p_sort, 'hot');
  v_hot    boolean := (coalesce(p_sort, 'hot') = 'hot');
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like   text;
  v_lim    integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_has    boolean := (p_cursor is not null and jsonb_typeof(p_cursor) <> 'null');
  v_as_of  timestamptz;
  v_score  numeric;
  v_cat    timestamptz;
  v_cid    uuid;
  r        record;
  v_items  jsonb := '[]'::jsonb;
  v_n      integer := 0;
  v_more   boolean := false;
  v_next   jsonb := null;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if v_sort not in ('hot','new','unanswered') then
    raise exception 'Unknown sort: %', v_sort using errcode = '22023';
  end if;
  if p_kind is not null and p_kind not in ('take','question','event') then
    raise exception 'Unknown post kind: %', p_kind using errcode = '22023';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(left(v_search, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if v_has then
    begin
      if jsonb_typeof(p_cursor) <> 'object' then
        raise exception 'bad cursor';
      end if;
      v_cat := (p_cursor ->> 'created_at')::timestamptz;
      v_cid := (p_cursor ->> 'id')::uuid;
      if v_hot then
        v_as_of := (p_cursor ->> 'as_of')::timestamptz;
        v_score := (p_cursor ->> 'score')::numeric;
      end if;
    exception when others then
      raise exception 'Invalid cursor' using errcode = '22023';
    end;
    if v_cat is null or v_cid is null or (v_hot and (v_as_of is null or v_score is null)) then
      raise exception 'Invalid cursor' using errcode = '22023';
    end if;
  elsif v_hot then
    v_as_of := now();
  end if;

  for r in
    select s.id, s.cat, s.score,
           jsonb_build_object(
             'post', to_jsonb(p2),
             'author', jsonb_build_object('id', a.id, 'username', a.username,
                                          'display_name', a.display_name, 'avatar_url', a.avatar_url),
             'has_gg', exists (select 1 from public.community_post_ggs g
                               where g.post_id = p2.id and g.profile_id = me),
             'is_solved', (p2.kind = 'question' and p2.solved_reply_id is not null)) as j
    from (
      select p.id, p.created_at as cat, sc.score
      from public.community_posts p
      cross join lateral (
        select case when v_hot then
                 round((p.gg_count + 2 * p.reply_count + 1)::numeric
                       / power(greatest(extract(epoch from (v_as_of - p.created_at)), 0)::numeric / 3600 + 2, 1.5), 9)
               else 0::numeric end as score) sc
      where (p_kind is null or p.kind = p_kind)
        and (not p.is_sensitive or p.author_id = me or not public.gg_hides_sensitive())   -- 0021
        and (p_game_id is null or p.game_id = p_game_id)
        and (not v_hot or p.created_at <= v_as_of)
        and (v_sort <> 'unanswered' or (p.kind = 'question' and p.reply_count = 0))
        -- a spoiler post's body is hidden, so search only matches its title (0011)
        and (v_like is null or p.title ilike v_like or (not p.is_spoiler and p.body ilike v_like))
        and not exists (select 1 from public.blocks b
                        where (b.blocker_id = me and b.blocked_id = p.author_id)
                           or (b.blocker_id = p.author_id and b.blocked_id = me))
        and (not v_has
             or (v_hot and (sc.score < v_score
                            or (sc.score = v_score and (p.created_at < v_cat
                                                        or (p.created_at = v_cat and p.id < v_cid)))))
             or (not v_hot and (p.created_at < v_cat or (p.created_at = v_cat and p.id < v_cid))))
      order by sc.score desc, p.created_at desc, p.id desc
      limit v_lim + 1
    ) s
    join public.community_posts p2 on p2.id = s.id
    join public.profiles a on a.id = p2.author_id
    order by s.score desc, s.cat desc, s.id desc
  loop
    v_n := v_n + 1;
    if v_n <= v_lim then
      v_items := v_items || jsonb_build_array(r.j);
      v_next := case when v_hot
                  then jsonb_build_object('as_of', v_as_of, 'score', r.score, 'created_at', r.cat, 'id', r.id)
                  else jsonb_build_object('created_at', r.cat, 'id', r.id) end;
    else
      v_more := true;
    end if;
  end loop;

  return jsonb_build_object('items', v_items, 'next_cursor', case when v_more then v_next end);
end;
$$;
revoke all on function public.list_community_posts_page(text, text, text, text, integer, jsonb) from public, anon;
grant execute on function public.list_community_posts_page(text, text, text, text, integer, jsonb) to authenticated;

