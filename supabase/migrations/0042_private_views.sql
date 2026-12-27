-- ─────────────────────────────────────────────────────────────────────────────
-- 0042 – Clip views are private to the creator. Contract: docs/CREATOR.md.
--
-- 0040 kept the running view total in clips.view_count, which every player can read.
-- Views are creator stats, so they move to clip_view_totals, readable only by the clip's
-- author (RLS). record_clip_view and get_creator_stats use it; clips.view_count is zeroed and
-- no longer written (the column stays so older app versions keep working).
--
-- Additive (one table, two functions replaced, one data reset). Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.clip_view_totals (
  clip_id    uuid primary key references public.clips (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade,
  views      integer not null default 0 check (views >= 0)
);
create index if not exists clip_view_totals_author_idx on public.clip_view_totals (author_id);

alter table public.clip_view_totals enable row level security;
revoke all on table public.clip_view_totals from anon, authenticated;
grant select on table public.clip_view_totals to authenticated;
grant all on table public.clip_view_totals to service_role;
drop policy if exists clip_view_totals_select_author on public.clip_view_totals;
create policy clip_view_totals_select_author on public.clip_view_totals
  for select to authenticated
  using (author_id = (select auth.uid()));

-- Move any totals counted so far, then stop exposing them.
insert into public.clip_view_totals (clip_id, author_id, views)
select c.id, c.author_id, c.view_count from public.clips c where c.view_count > 0
on conflict (clip_id) do update set views = greatest(public.clip_view_totals.views, excluded.views);
update public.clips set view_count = 0 where view_count <> 0;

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
  insert into public.clip_view_totals (clip_id, author_id, views) values (p_clip_id, v_author, 1)
  on conflict (clip_id) do update set views = public.clip_view_totals.views + 1;

  -- Day rows are only needed for the 90-day stats: tidy older ones now and then.
  if random() < 0.01 then
    delete from public.clip_views where day < v_today - 120;
  end if;
  return true;
end;
$$;
revoke all on function public.record_clip_view(uuid) from public, anon;
grant execute on function public.record_clip_view(uuid) to authenticated;

-- Same contract as 0040; totals now come from clip_view_totals.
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
    select c.*, coalesce(t.views, 0) as total_views
    from public.clips c
    left join public.clip_view_totals t on t.clip_id = c.id
    where c.author_id = me and c.removed_at is null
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
    'views', coalesce((select sum(total_views) from mine), 0)::integer,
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
        select m.created_at, coalesce(vb.n, 0) as vp, m.total_views as vc,
               jsonb_build_object('id', m.id, 'title', m.title, 'platform', m.platform, 'video_id', m.video_id,
                                  'thumb', to_jsonb(m) ->> 'thumb_path', 'created_at', m.created_at,
                                  'view_count', m.total_views, 'gg_count', m.gg_count,
                                  'comment_count', m.comment_count, 'views_period', coalesce(vb.n, 0)) as j
        from mine m left join views_by_clip vb on vb.clip_id = m.id
        order by coalesce(vb.n, 0) desc, m.total_views desc, m.created_at desc
        limit 3
      ) t), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;
revoke all on function public.get_creator_stats(integer) from public, anon;
grant execute on function public.get_creator_stats(integer) to authenticated;
