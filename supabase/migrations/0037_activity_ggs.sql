-- ─────────────────────────────────────────────────────────────────────────────
-- 0037 – GGs (likes) for the Activity screen. Contract: docs/ACTIVITY.md.
--
-- get_activity_ggs(p_days, p_limit): GGs other players gave my clips and community posts,
-- grouped per item ("kira and 4 others GG'd your clip"), newest first. Read from the GG
-- tables directly, so no new notification type (and no notifications rule change) is needed.
--
-- Additive (one function). Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.get_activity_ggs(p_days integer default 30, p_limit integer default 30)
returns table (
  kind      text,         -- 'clip' | 'post'
  item_id   uuid,
  title     text,
  platform  text,         -- clips only
  video_id  text,         -- clips only (YouTube thumbnail)
  thumb     text,         -- clip poster path (clip-videos) or first post image path (community)
  gg_count  integer,      -- GGs from other players in the window
  last_at   timestamptz,
  likers    jsonb         -- up to 3 most recent: [{id, username, display_name, avatar_url}]
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me      uuid := auth.uid();
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 90)));
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  return query
  with gg as (
    select 'clip'::text as kind, g.clip_id as item_id, g.profile_id, g.created_at
    from public.clip_ggs g
    join public.clips c on c.id = g.clip_id
    where c.author_id = me and c.removed_at is null and g.created_at >= v_since
    union all
    select 'post', g.post_id, g.profile_id, g.created_at
    from public.community_post_ggs g
    join public.community_posts p on p.id = g.post_id
    where p.author_id = me and g.created_at >= v_since
  ),
  visible as (
    select gg.* from gg
    where gg.profile_id <> me
      and not exists (select 1 from public.blocks b
                      where (b.blocker_id = me and b.blocked_id = gg.profile_id)
                         or (b.blocker_id = gg.profile_id and b.blocked_id = me))
  ),
  grouped as (
    select v.kind, v.item_id, count(*)::integer as gg_count, max(v.created_at) as last_at
    from visible v group by v.kind, v.item_id
  )
  select gr.kind, gr.item_id,
         coalesce(c.title, p.title) as title,
         c.platform, c.video_id,
         -- to_jsonb: clips.thumb_path only exists once 0033 (uploads) is applied.
         coalesce(to_jsonb(c) ->> 'thumb_path', p.images[1]) as thumb,
         gr.gg_count, gr.last_at,
         (select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb)
          from (select jsonb_build_object('id', pr.id, 'username', pr.username,
                                          'display_name', pr.display_name, 'avatar_url', pr.avatar_url) as j,
                       v.created_at
                from visible v join public.profiles pr on pr.id = v.profile_id
                where v.kind = gr.kind and v.item_id = gr.item_id
                order by v.created_at desc
                limit 3) x) as likers
  from grouped gr
  left join public.clips c on gr.kind = 'clip' and c.id = gr.item_id
  left join public.community_posts p on gr.kind = 'post' and p.id = gr.item_id
  order by gr.last_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$$;

revoke all on function public.get_activity_ggs(integer, integer) from public, anon;
grant execute on function public.get_activity_ggs(integer, integer) to authenticated;
