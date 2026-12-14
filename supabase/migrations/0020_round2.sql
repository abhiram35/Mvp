-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0020 – round 2: keyset pagination, profile privacy, notification preferences,
-- moderator tools for content flags.   (docs/SECURITY.md)
--
--   1. Pagination   – get_clip_feed_page / list_community_posts_page: cursor (keyset) pages with a stable
--                     "hot" order. The old offset RPCs stay (older app builds keep working).
--                     Notifications are a plain table select, so no RPC: the client pages on (created_at, id).
--   2. Profile privacy – column-level SELECT on profiles (banned_until is no longer readable by other
--                     players) + get_my_profile() for the owner's full row.
--   3. Notification preferences – notification_prefs, get/set RPCs, gg_should_push(), and the push
--                     dispatcher honours them. The inbox row is ALWAYS created; only the push is skipped.
--   4. Moderator tools – list_content_flags / resolve_content_flag (blocked terms: direct table access).
--
-- Requires 0001–0019. Idempotent: safe to run again. Drops no data.
-- Every new function: EXECUTE revoked from public/anon; granted to authenticated only where the app calls it.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Keyset pagination
-- Cursor = jsonb the client gets back as next_cursor and passes in unchanged (null = first page).
--   squad / cups clips, new / unanswered posts : {created_at, id}
--   for_you clips, hot posts                   : {as_of, score, created_at, id}
--     "as_of" is fixed on the first page, so the hot score of every row is computed at the same instant and
--     the order is stable while the player scrolls. Likes / comments that arrive meanwhile can still move
--     a row, so the client must de-duplicate by id.
-- Result: {items: [...], next_cursor: {...} | null}. Items have the same shape as the offset RPCs.
-- ═════════════════════════════════════════════════════════════════════════════

-- get_clip_feed_page(p_feed, p_game_id, p_limit, p_cursor) → {items, next_cursor}
-- Same filters / blocks / availability as get_clip_feed (0019); limit 1–50 (default 20).
create or replace function public.get_clip_feed_page(
  p_feed     text,
  p_game_id  text    default null,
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
  me       uuid := public.gg_scrim_actor(true);
  v_game   text := nullif(btrim(coalesce(p_game_id, '')), '');
  v_lim    integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_hot    boolean := (p_feed = 'for_you');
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
  if p_feed is null or p_feed not in ('for_you','squad','cups') then
    raise exception 'Unknown feed: %', coalesce(p_feed, 'null') using errcode = '22023';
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
    select p.id, p.cat, p.score, public.gg_clip_json(c2, me) as j
    from (
      select c.id, c.created_at as cat, sc.score
      from public.clips c
      cross join lateral (
        select case when v_hot then
                 round((c.gg_count + 2 * c.comment_count + 1)::numeric
                       / power(greatest(extract(epoch from (v_as_of - c.created_at)), 0)::numeric / 3600 + 2, 1.5), 9)
               else 0::numeric end as score) sc
      where c.removed_at is null
        and c.available
        and (not v_hot or c.created_at <= v_as_of)
        and (v_game is null or c.game_id = v_game)
        and not exists (select 1 from public.blocks b
                        where (b.blocker_id = me and b.blocked_id = c.author_id)
                           or (b.blocker_id = c.author_id and b.blocked_id = me))
        and case p_feed
              when 'for_you' then c.created_at > v_as_of - interval '30 days'
              when 'cups'    then c.tournament_id is not null
              when 'squad'   then c.author_id <> me and (
                     exists (select 1 from public.friendships f
                             where f.status = 'accepted'
                               and ((f.requester_id = me and f.addressee_id = c.author_id)
                                 or (f.addressee_id = me and f.requester_id = c.author_id)))
                  or exists (select 1 from public.team_members a
                             join public.team_members t on t.team_id = a.team_id
                             where a.profile_id = me and t.profile_id = c.author_id))
            end
        and (not v_has
             or (v_hot and (sc.score < v_score
                            or (sc.score = v_score and (c.created_at < v_cat
                                                        or (c.created_at = v_cat and c.id > v_cid)))))
             or (not v_hot and (c.created_at < v_cat or (c.created_at = v_cat and c.id > v_cid))))
      order by sc.score desc, c.created_at desc, c.id
      limit v_lim + 1
    ) p
    join public.clips c2 on c2.id = p.id
    order by p.score desc, p.cat desc, p.id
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
revoke all on function public.get_clip_feed_page(text, text, integer, jsonb) from public, anon;
grant execute on function public.get_clip_feed_page(text, text, integer, jsonb) to authenticated;

-- list_community_posts_page(p_sort, p_kind, p_game_id, p_search, p_limit, p_cursor) → {items, next_cursor}
-- Same filters / blocks / search / item shape as list_community_posts (0011). Sorts: hot | new | unanswered.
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
  if p_kind is not null and p_kind not in ('take','question') then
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Profile privacy
-- Signed-in players could `select *` any profile, including banned_until (who is paused, until when).
-- SELECT is now granted per column. The owner reads their full row through get_my_profile().
-- SAFE columns (readable for every player):
--   id, username, display_name, avatar_url, bio, region, languages, play_style, has_mic, play_times, created_at
-- NOT readable directly: banned_until, and every column added in the future (allow-list: add it to the grant
-- below once it is known to be public).
-- Checked: no SECURITY INVOKER function, view or policy reads profiles; every definer function runs as the owner.
-- ═════════════════════════════════════════════════════════════════════════════

revoke select on public.profiles from authenticated;
grant select (id, username, display_name, avatar_url, bio, region, languages, play_style, has_mic, play_times,
              created_at)
  on public.profiles to authenticated;

-- get_my_profile() → jsonb (every column of the caller's own row, banned_until included) or null when
-- the caller has no profile yet (mid-onboarding).
create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return (select to_jsonb(p) from public.profiles p where p.id = me);
end;
$$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Notification preferences
-- The inbox row is always created (gg_notify is untouched). Only the PUSH is skipped, by gg_dispatch_push
-- (the single path for trigger pushes and message pushes) asking gg_should_push().
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.notification_prefs (
  profile_id    uuid primary key references public.profiles (id) on delete cascade,
  muted_types   text[] not null default '{}' check (cardinality(muted_types) <= 40),
  quiet_start   time,
  quiet_end     time,
  timezone      text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 64),
  push_enabled  boolean not null default true,
  updated_at    timestamptz not null default now(),
  constraint notification_prefs_quiet_pair check ((quiet_start is null) = (quiet_end is null))
);

alter table public.notification_prefs enable row level security;
revoke all on table public.notification_prefs from public, anon, authenticated;
grant all on table public.notification_prefs to service_role;
-- Reads only (owner). Writes go through set_notification_prefs, which validates.
grant select on public.notification_prefs to authenticated;
drop policy if exists notification_prefs_select_own on public.notification_prefs;
create policy notification_prefs_select_own on public.notification_prefs
  for select to authenticated using (profile_id = auth.uid());

-- Valid notification types = the CHECK on notifications.type (0017). Add new types here too.
create or replace function public.gg_notification_types()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['lfg_request','lfg_accepted','message','friend_request','friend_accepted',
               'community_reply','community_solution','rating_received','moderation',
               'team_invite','scrim_request','scrim_update',
               'tournament_update','organiser_application',
               'clip_comment','party_invite']::text[];
$$;
revoke all on function public.gg_notification_types() from public, anon, authenticated;

-- gg_should_push(recipient, type [, at]) → boolean. Internal.
--   no row → true; push_enabled = false → false; type muted → false;
--   inside quiet hours in the recipient's timezone → false (a window may cross midnight: 22:00–07:00).
--   quiet_start = quiet_end is treated as "no quiet hours". An unknown timezone fails open.
create or replace function public.gg_should_push(
  p_recipient  uuid,
  p_type       text,
  p_at         timestamptz default now()
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v      public.notification_prefs%rowtype;
  v_loc  time;
begin
  select * into v from public.notification_prefs where profile_id = p_recipient;
  if not found then
    return true;
  end if;
  if not v.push_enabled then
    return false;
  end if;
  if p_type is not null and p_type = any (v.muted_types) then
    return false;
  end if;
  if v.quiet_start is not null and v.quiet_end is not null and v.quiet_start <> v.quiet_end then
    begin
      v_loc := (p_at at time zone v.timezone)::time;
    exception when others then
      return true;
    end;
    if v.quiet_start < v.quiet_end then
      if v_loc >= v.quiet_start and v_loc < v.quiet_end then
        return false;
      end if;
    elsif v_loc >= v.quiet_start or v_loc < v.quiet_end then
      return false;
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.gg_should_push(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.gg_should_push(uuid, text, timestamptz) to service_role;

-- Same as 0008 + the preference check. A missing notification row (service-role calls) still dispatches.
create or replace function public.gg_dispatch_push(p_notification_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_url    text;
  v_secret text;
  v_rec    uuid;
  v_type   text;
begin
  begin
    select n.recipient_id, n.type into v_rec, v_type
    from public.notifications n where n.id = p_notification_id;
    if found and not public.gg_should_push(v_rec, v_type) then
      return;   -- muted / push off / quiet hours: the inbox row stays, only the push is skipped
    end if;

    select s.decrypted_secret into v_url
    from vault.decrypted_secrets s where s.name = 'send_push_url' limit 1;
    select s.decrypted_secret into v_secret
    from vault.decrypted_secrets s where s.name = 'send_push_secret' limit 1;
    if coalesce(btrim(v_url), '') = '' or coalesce(v_secret, '') = '' then
      return;
    end if;
    perform net.http_post(
      url                  := btrim(v_url),
      body                 := jsonb_build_object('notification_id', p_notification_id),
      headers              := jsonb_build_object('Content-Type', 'application/json',
                                                 'x-gg-push-secret', v_secret),
      timeout_milliseconds := 5000
    );
  exception when others then
    raise log 'gg_dispatch_push skipped: %', sqlstate; -- never break the original insert
  end;
end;
$$;
revoke all on function public.gg_dispatch_push(uuid) from public, anon, authenticated;

-- get_notification_prefs() → {muted_types, quiet_start 'HH24:MI'|null, quiet_end, timezone, push_enabled, updated_at}
-- Defaults (nothing muted, no quiet hours, Asia/Kolkata, push on) when the player never saved any.
create or replace function public.get_notification_prefs()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  v  public.notification_prefs%rowtype;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select * into v from public.notification_prefs where profile_id = me;
  if not found then
    return jsonb_build_object('muted_types', '[]'::jsonb, 'quiet_start', null, 'quiet_end', null,
                              'timezone', 'Asia/Kolkata', 'push_enabled', true, 'updated_at', null);
  end if;
  return jsonb_build_object(
    'muted_types',  to_jsonb(v.muted_types),
    'quiet_start',  to_char(v.quiet_start, 'HH24:MI'),
    'quiet_end',    to_char(v.quiet_end, 'HH24:MI'),
    'timezone',     v.timezone,
    'push_enabled', v.push_enabled,
    'updated_at',   v.updated_at);
end;
$$;
revoke all on function public.get_notification_prefs() from public, anon;
grant execute on function public.get_notification_prefs() to authenticated;

-- set_notification_prefs(...) → jsonb (the saved prefs, same shape as get_notification_prefs). Replaces all fields.
--   p_muted_types : notification types to silence (null = none); unknown type → 22023
--   p_quiet_start / p_quiet_end : both null (no quiet hours) or both set and different
--   p_timezone    : IANA name from pg_timezone_names (null = Asia/Kolkata)
--   p_push_enabled: null = true
create or replace function public.set_notification_prefs(
  p_muted_types   text[],
  p_quiet_start   time,
  p_quiet_end     time,
  p_timezone      text,
  p_push_enabled  boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_types  text[];
  v_tz     text := coalesce(nullif(btrim(coalesce(p_timezone, '')), ''), 'Asia/Kolkata');
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = me) then
    raise exception 'Finish setting up your profile first' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct t order by t), '{}') into v_types
  from unnest(coalesce(p_muted_types, '{}')) as t;
  if exists (select 1 from unnest(v_types) t where t is null or t <> all (public.gg_notification_types())) then
    raise exception 'Unknown notification type' using errcode = '22023';
  end if;

  if (p_quiet_start is null) <> (p_quiet_end is null) then
    raise exception 'Set both quiet hours times, or neither' using errcode = '22023';
  end if;
  if p_quiet_start is not null and p_quiet_start = p_quiet_end then
    raise exception 'Quiet hours must start and end at different times' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_timezone_names z where z.name = v_tz) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;

  perform public.gg_rate_check(me, 'set_notification_prefs', 30, 3600);

  insert into public.notification_prefs (profile_id, muted_types, quiet_start, quiet_end, timezone, push_enabled, updated_at)
  values (me, v_types, p_quiet_start, p_quiet_end, v_tz, coalesce(p_push_enabled, true), now())
  on conflict (profile_id) do update
    set muted_types  = excluded.muted_types,
        quiet_start  = excluded.quiet_start,
        quiet_end    = excluded.quiet_end,
        timezone     = excluded.timezone,
        push_enabled = excluded.push_enabled,
        updated_at   = now();

  return public.get_notification_prefs();
end;
$$;
revoke all on function public.set_notification_prefs(text[], time, time, text, boolean) from public, anon;
grant execute on function public.set_notification_prefs(text[], time, time, text, boolean) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Moderator tools: content flags (queued by the toxicity filter, 0019)
-- Blocked terms need no RPC: 0019 already gives moderators select / insert / update / delete on
-- gg_blocked_terms through RLS (is_moderator(auth.uid())), and the trigger normalises the term.
-- ═════════════════════════════════════════════════════════════════════════════

-- Audit columns (server-written only: authenticated keeps just "update (status)" from 0019).
alter table public.content_flags add column if not exists resolved_by uuid references public.profiles (id) on delete set null;
alter table public.content_flags add column if not exists resolved_at timestamptz;
alter table public.content_flags add column if not exists resolution  text
  check (resolution is null or resolution in ('dismiss','warn','ban_1d','ban_7d'));

-- list_content_flags(p_status 'open'|'reviewed', p_limit 1–100, p_offset) → setof jsonb
--   {flag: {id, source, category, excerpt, status, created_at, resolved_at, resolution},
--    profile: {id, username, display_name, avatar_url, banned_until},
--    offender: {flags_total, flags_30d, flags_open, last_flag_at}}      newest first. Moderators only.
create or replace function public.list_content_flags(
  p_status  text    default 'open',
  p_limit   integer default 50,
  p_offset  integer default 0
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text := coalesce(p_status, 'open');
begin
  perform public.gg_require_moderator();
  if v_status not in ('open','reviewed') then
    raise exception 'Unknown status: %', v_status using errcode = '22023';
  end if;

  return query
  select jsonb_build_object(
           'flag', jsonb_build_object(
              'id', f.id, 'source', f.source, 'category', f.category, 'excerpt', f.excerpt,
              'status', f.status, 'created_at', f.created_at,
              'resolved_at', f.resolved_at, 'resolution', f.resolution),
           'profile', jsonb_build_object(
              'id', p.id, 'username', p.username, 'display_name', p.display_name,
              'avatar_url', p.avatar_url,
              'banned_until', case when p.banned_until > now() then p.banned_until end),
           'offender', jsonb_build_object(
              'flags_total', coalesce(o.flags_total, 0),
              'flags_30d',   coalesce(o.flags_30d, 0),
              'flags_open',  coalesce(o.flags_open, 0),
              'last_flag_at', o.last_flag_at))
  from public.content_flags f
  join public.profiles p on p.id = f.profile_id
  left join public.content_flag_offenders o on o.profile_id = f.profile_id
  where f.status = v_status
  order by f.created_at desc, f.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.list_content_flags(text, integer, integer) from public, anon;
grant execute on function public.list_content_flags(text, integer, integer) to authenticated;

-- resolve_content_flag(p_flag_id, p_action) → void. Moderators only.
--   dismiss → flag 'reviewed'
--   warn    → 'reviewed' + moderation notification to the player (same channel as resolve_report)
--   ban_1d / ban_7d → 'reviewed' + banned_until = now() + 1 / 7 days (a longer existing pause is kept),
--                     moderation notification. You cannot ban yourself.
-- A flag that is already reviewed is refused (no double warnings / bans).
create or replace function public.resolve_content_flag(p_flag_id uuid, p_action text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_require_moderator();
  v_flag   public.content_flags%rowtype;
  v_days   integer;
  v_until  timestamptz;
begin
  if p_action is null or p_action not in ('dismiss','warn','ban_1d','ban_7d') then
    raise exception 'Unknown action: %', coalesce(p_action, 'null') using errcode = '22023';
  end if;
  select * into v_flag from public.content_flags where id = p_flag_id for update;
  if not found then
    raise exception 'Flag not found' using errcode = 'P0002';
  end if;
  if v_flag.status <> 'open' then
    raise exception 'This flag has already been reviewed' using errcode = '22023';
  end if;

  if p_action in ('ban_1d','ban_7d') then
    v_days := case p_action when 'ban_1d' then 1 else 7 end;
    if v_flag.profile_id = me then
      raise exception 'You cannot ban yourself' using errcode = '22023';
    end if;
    v_until := now() + make_interval(days => v_days);
    update public.profiles
       set banned_until = greatest(v_until, coalesce(banned_until, v_until))
     where id = v_flag.profile_id
    returning banned_until into v_until;
    if not found then
      raise exception 'Player not found' using errcode = 'P0002';
    end if;
    perform public.gg_notify(
      v_flag.profile_id, 'moderation',
      'Your account is paused until ' || to_char(v_until at time zone 'Asia/Kolkata', 'FMDD Mon'),
      'You can still read and browse. Reason: language that isn''t allowed on Vinq.',
      public.gg_route('/notifications'), me,
      jsonb_build_object('action', 'ban_user', 'banned_until', v_until),
      p_show_actor => false, p_respect_blocks => false);
  elsif p_action = 'warn' then
    perform public.gg_notify(
      v_flag.profile_id, 'moderation',
      'A moderator sent you a warning',
      'Some of your text went against the Vinq rules. Please keep Vinq friendly.',
      public.gg_route('/notifications'), me,
      jsonb_build_object('action', 'warn'),
      p_show_actor => false, p_respect_blocks => false);
  end if;

  update public.content_flags
     set status = 'reviewed', resolved_by = me, resolved_at = now(), resolution = p_action
   where id = v_flag.id;
end;
$$;
revoke all on function public.resolve_content_flag(uuid, text) from public, anon;
grant execute on function public.resolve_content_flag(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Security review (round 2): flags change status only through resolve_content_flag(), which records
-- who/when/what. 0019 let moderators UPDATE status directly, which could reopen a reviewed flag and
-- resolve it again (a second ban / warning) or close it without an audit trail.
-- ─────────────────────────────────────────────────────────────────────────────
revoke update on public.content_flags from authenticated;
drop policy if exists content_flags_mod_update on public.content_flags;
