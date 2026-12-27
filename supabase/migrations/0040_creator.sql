-- ─────────────────────────────────────────────────────────────────────────────
-- 0040 – Creator v1: follows, clip views and creator stats. Contract: docs/CREATOR.md.
--
-- follows: one-way, separate from friends. Written only through follow_profile /
--   unfollow_profile / remove_follower. Each side can read its own rows. Blocking removes
--   follows both ways. Players under 18 can only be followed by their friends.
-- profiles.hide_follower_count: others see no follower number (set_hide_follower_count).
-- clips.view_count + clip_views: record_clip_view() counts one view per player per clip per
--   UTC day, never the author's own, at most 1000 counted views per player per day.
-- get_creator_stats(p_days): my clips, views, GGs, comments, shares and followers, in total
--   and for the last 7 / 30 / 90 days, plus views per day and my top clips.
-- Notifications: new type 'follow' ("X started following you"), at most one per follower
--   per week, mutable in notification settings.
--
-- Note for later migrations: the notifications type rule below must keep 'follow'.
-- Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Tables
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.follows (
  follower_id  uuid not null references public.profiles (id) on delete cascade,
  followee_id  uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint follows_no_self check (follower_id <> followee_id)
);
create index if not exists follows_followee_created_idx on public.follows (followee_id, created_at desc);

alter table public.follows enable row level security;
revoke all on table public.follows from anon, authenticated;
grant select on table public.follows to authenticated;
grant all on table public.follows to service_role;
drop policy if exists follows_select_own on public.follows;
create policy follows_select_own on public.follows
  for select to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));

alter table public.profiles add column if not exists hide_follower_count boolean not null default false;
-- profiles is readable column by column (0021): new public columns need their own grant.
grant select (hide_follower_count) on public.profiles to authenticated;

alter table public.clips add column if not exists view_count integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.clips'::regclass and conname = 'clips_view_count_check') then
    alter table public.clips add constraint clips_view_count_check check (view_count >= 0);
  end if;
end;
$$;

create table if not exists public.clip_views (
  clip_id     uuid not null references public.clips (id) on delete cascade,
  viewer_id   uuid not null references public.profiles (id) on delete cascade,
  day         date not null default ((now() at time zone 'utc')::date),
  created_at  timestamptz not null default now(),
  primary key (clip_id, viewer_id, day)
);
create index if not exists clip_views_clip_day_idx   on public.clip_views (clip_id, day);
create index if not exists clip_views_viewer_day_idx on public.clip_views (viewer_id, day);
-- Written and read only by the functions below.
alter table public.clip_views enable row level security;
revoke all on table public.clip_views from anon, authenticated;
grant all on table public.clip_views to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Notifications: new type 'follow'
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
    where con.conrelid = 'public.notifications'::regclass
      and con.contype = 'c'
      and a.attname = 'type'
  loop
    execute format('alter table public.notifications drop constraint %I', c.conname);
  end loop;
  alter table public.notifications add constraint notifications_type_check check (type in (
    'lfg_request','lfg_accepted','message','friend_request','friend_accepted',
    'community_reply','community_solution','rating_received','moderation',
    'team_invite','scrim_request','scrim_update',
    'tournament_update','organiser_application',
    'clip_comment','party_invite','follow'));
end;
$$;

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
               'clip_comment','party_invite','follow']::text[];
$$;
revoke all on function public.gg_notification_types() from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Follows
-- ═════════════════════════════════════════════════════════════════════════════

-- Follow numbers and my relation to a player.
--   followers: null when the player hides it (except for themselves).
--   can_follow: false for yourself, a blocked pair, or a player under 18 who isn't your friend.
create or replace function public.get_follow_summary(p_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me        uuid := auth.uid();
  v_hidden  boolean;
  v_blocked boolean;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select p.hide_follower_count into v_hidden from public.profiles p where p.id = p_profile_id;
  if not found then
    return null;
  end if;
  v_blocked := public.gg_blocked_pair(me, p_profile_id);
  return jsonb_build_object(
    'followers', case when v_blocked or (v_hidden and p_profile_id <> me) then null
                      else (select count(*) from public.follows f where f.followee_id = p_profile_id)::integer end,
    'following', case when v_blocked then 0
                      else (select count(*) from public.follows f where f.follower_id = p_profile_id)::integer end,
    'hidden', v_hidden,
    'i_follow', exists (select 1 from public.follows f where f.follower_id = me and f.followee_id = p_profile_id),
    'follows_me', exists (select 1 from public.follows f where f.follower_id = p_profile_id and f.followee_id = me),
    'can_follow', p_profile_id <> me and not v_blocked
                  and (public.gg_age_band(p_profile_id) is distinct from 'teen' or public.gg_are_friends(me, p_profile_id)));
end;
$$;
revoke all on function public.get_follow_summary(uuid) from public, anon;
grant execute on function public.get_follow_summary(uuid) to authenticated;

create or replace function public.follow_profile(p_profile_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := auth.uid();
  v_rows  integer;
  v_name  text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);
  if p_profile_id is null or p_profile_id = me then
    perform public.gg_fail('cannot_follow_self', 'You can''t follow yourself.');
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    perform public.gg_fail('not_found', 'Player not found.');
  end if;
  if public.gg_blocked_pair(me, p_profile_id) then
    perform public.gg_fail('blocked', 'You can''t follow this player.');
  end if;
  if public.gg_age_band(p_profile_id) = 'teen' and not public.gg_are_friends(me, p_profile_id) then
    perform public.gg_fail('not_allowed_for_teens', 'Players under 18 can only be followed by their friends.');
  end if;
  if exists (select 1 from public.follows where follower_id = me and followee_id = p_profile_id) then
    return public.get_follow_summary(p_profile_id);
  end if;

  perform public.gg_rate_check(me, 'follow', 60, 3600);
  insert into public.follows (follower_id, followee_id) values (me, p_profile_id)
  on conflict do nothing;
  get diagnostics v_rows = row_count;

  -- One "started following you" per follower per week (following again after an unfollow is quiet).
  if v_rows > 0 and not exists (
       select 1 from public.notifications n
       where n.recipient_id = p_profile_id and n.type = 'follow'
         and n.data ->> 'actor_id' = me::text
         and n.created_at > now() - interval '7 days') then
    select display_name into v_name from public.profiles where id = me;
    perform public.gg_notify(
      p_profile_id, 'follow',
      coalesce(v_name, 'A player') || ' started following you', null,
      public.gg_route('/user/[id]', me), me);
  end if;
  return public.get_follow_summary(p_profile_id);
end;
$$;
revoke all on function public.follow_profile(uuid) from public, anon;
grant execute on function public.follow_profile(uuid) to authenticated;

create or replace function public.unfollow_profile(p_profile_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from public.follows where follower_id = me and followee_id = p_profile_id;
  return public.get_follow_summary(p_profile_id);
end;
$$;
revoke all on function public.unfollow_profile(uuid) from public, anon;
grant execute on function public.unfollow_profile(uuid) to authenticated;

-- Stop a player following you (they aren't told).
create or replace function public.remove_follower(p_profile_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_rows integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from public.follows where follower_id = p_profile_id and followee_id = me;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;
revoke all on function public.remove_follower(uuid) from public, anon;
grant execute on function public.remove_follower(uuid) to authenticated;

-- My followers or the players I follow, newest first (my own lists only). Blocked players left out.
create or replace function public.list_follows(
  p_kind    text,
  p_limit   integer default 30,
  p_before  timestamptz default null
)
returns table (profile jsonb, followed_at timestamptz, mutual boolean)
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
  if p_kind not in ('followers', 'following') then
    raise exception 'p_kind must be followers or following' using errcode = '22023';
  end if;

  return query
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
                            'avatar_url', p.avatar_url),
         f.created_at,
         exists (select 1 from public.follows back
                 where back.follower_id = case when p_kind = 'followers' then me else f.followee_id end
                   and back.followee_id = case when p_kind = 'followers' then f.follower_id else me end)
  from public.follows f
  join public.profiles p on p.id = case when p_kind = 'followers' then f.follower_id else f.followee_id end
  where (case when p_kind = 'followers' then f.followee_id else f.follower_id end) = me
    and (p_before is null or f.created_at < p_before)
    and not public.gg_blocked_pair(me, p.id)
  order by f.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$$;
revoke all on function public.list_follows(text, integer, timestamptz) from public, anon;
grant execute on function public.list_follows(text, integer, timestamptz) to authenticated;

create or replace function public.set_hide_follower_count(p_hide boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  update public.profiles set hide_follower_count = coalesce(p_hide, false) where id = me;
  return coalesce(p_hide, false);
end;
$$;
revoke all on function public.set_hide_follower_count(boolean) from public, anon;
grant execute on function public.set_hide_follower_count(boolean) to authenticated;

-- Blocking ends follows both ways.
create or replace function public.handle_block_follows()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return null;
end;
$$;
revoke all on function public.handle_block_follows() from public, anon, authenticated;
drop trigger if exists blocks_after_insert_follows on public.blocks;
create trigger blocks_after_insert_follows after insert on public.blocks
  for each row execute function public.handle_block_follows();

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Clip views
-- ═════════════════════════════════════════════════════════════════════════════

-- Counts a view of someone else's clip (the app calls it after ~3 s on screen).
-- true = counted now; false = not counted (own clip, already counted today, hidden, daily cap).
create or replace function public.record_clip_view(p_clip_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me        uuid := auth.uid();
  v_author  uuid;
  v_today   date := (now() at time zone 'utc')::date;
  v_rows    integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select c.author_id into v_author from public.clips c where c.id = p_clip_id and c.removed_at is null;
  if v_author is null or v_author = me or public.gg_blocked_pair(me, v_author) then
    return false;
  end if;
  if (select count(*) from public.clip_views v where v.viewer_id = me and v.day = v_today) >= 1000 then
    return false;
  end if;

  insert into public.clip_views (clip_id, viewer_id, day) values (p_clip_id, me, v_today)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return false;
  end if;
  update public.clips set view_count = view_count + 1 where id = p_clip_id;

  -- Day rows are only needed for the 90-day stats: tidy older ones now and then.
  if random() < 0.01 then
    delete from public.clip_views where day < v_today - 120;
  end if;
  return true;
end;
$$;
revoke all on function public.record_clip_view(uuid) from public, anon;
grant execute on function public.record_clip_view(uuid) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Creator stats (my own)
-- ═════════════════════════════════════════════════════════════════════════════
--   { days, since,
--     clips, clips_period, views, views_period, ggs, ggs_period, comments, comments_period,
--     shares_period, followers, followers_period,
--     daily: [{day, views}]  (one per day, oldest first),
--     top_clips: [{id, title, platform, video_id, thumb, created_at, view_count, gg_count,
--                  comment_count, views_period}]  (up to 3, most viewed in the period) }
-- GGs, comments and shares from other players only; blocked players' activity left out of
-- the period numbers. p_days is 7, 30 or 90 (others are clamped to 1..90).
create or replace function public.get_creator_stats(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_days   integer := greatest(1, least(coalesce(p_days, 7), 90));
  v_today  date := (now() at time zone 'utc')::date;
  v_first  date;
  v_since  timestamptz;
  v_out    jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  v_first := v_today - (v_days - 1);
  v_since := v_first::timestamp at time zone 'utc';

  with mine as (
    select c.* from public.clips c where c.author_id = me and c.removed_at is null
  ),
  blocked as (
    select case when b.blocker_id = me then b.blocked_id else b.blocker_id end as id
    from public.blocks b where b.blocker_id = me or b.blocked_id = me
  ),
  views_by_clip as (
    select v.clip_id, count(*)::integer as n
    from public.clip_views v join mine m on m.id = v.clip_id
    where v.day >= v_first and v.viewer_id not in (select id from blocked)
    group by v.clip_id
  ),
  daily as (
    select d::date as day,
           coalesce((select count(*) from public.clip_views v join mine m on m.id = v.clip_id
                     where v.day = d::date and v.viewer_id not in (select id from blocked)), 0)::integer as views
    from generate_series(v_first, v_today, interval '1 day') d
  )
  select jsonb_build_object(
    'days', v_days,
    'since', v_first,
    'clips', (select count(*) from mine)::integer,
    'clips_period', (select count(*) from mine where created_at >= v_since)::integer,
    'views', coalesce((select sum(view_count) from mine), 0)::integer,
    'views_period', coalesce((select sum(n) from views_by_clip), 0)::integer,
    'ggs', coalesce((select sum(gg_count) from mine), 0)::integer,
    'ggs_period', (select count(*) from public.clip_ggs g join mine m on m.id = g.clip_id
                   where g.created_at >= v_since and g.profile_id <> me
                     and g.profile_id not in (select id from blocked))::integer,
    'comments', coalesce((select sum(comment_count) from mine), 0)::integer,
    'comments_period', (select count(*) from public.clip_comments cc join mine m on m.id = cc.clip_id
                        where cc.created_at >= v_since and cc.removed_at is null and cc.author_id <> me
                          and cc.author_id not in (select id from blocked))::integer,
    'shares_period', (select count(*) from public.messages msg join mine m on m.id = msg.clip_id
                      where msg.created_at >= v_since and msg.sender_id <> me
                        and msg.sender_id not in (select id from blocked))::integer,
    'followers', (select count(*) from public.follows f where f.followee_id = me)::integer,
    'followers_period', (select count(*) from public.follows f
                         where f.followee_id = me and f.created_at >= v_since)::integer,
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'views', d.views) order by d.day) from daily d), '[]'::jsonb),
    'top_clips', coalesce((
      select jsonb_agg(t.j order by t.vp desc, t.vc desc, t.created_at desc)
      from (
        select m.created_at, coalesce(vb.n, 0) as vp, m.view_count as vc,
               jsonb_build_object('id', m.id, 'title', m.title, 'platform', m.platform, 'video_id', m.video_id,
                                  'thumb', to_jsonb(m) ->> 'thumb_path', 'created_at', m.created_at,
                                  'view_count', m.view_count, 'gg_count', m.gg_count,
                                  'comment_count', m.comment_count, 'views_period', coalesce(vb.n, 0)) as j
        from mine m left join views_by_clip vb on vb.clip_id = m.id
        order by coalesce(vb.n, 0) desc, m.view_count desc, m.created_at desc
        limit 3
      ) t), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;
revoke all on function public.get_creator_stats(integer) from public, anon;
grant execute on function public.get_creator_stats(integer) to authenticated;
