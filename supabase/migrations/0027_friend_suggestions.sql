-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0027 – friend suggestions: "Suggested for you" on the Friends screen.
--
--   suggest_friends(p_limit) → setof jsonb, best first, one row per player:
--     { profile:        the public profile columns (the same allow-list as list_players),
--       games:          up to 3 game ids, the ones I play too first,
--       mutual_friends: how many of my friends are their friends too,
--       shared_games:   how many of my games they play,
--       teammate:       we're on the same team,
--       chatted:        we share a conversation,
--       same_region:    same region as me,
--       same_language:  we share a language }
--
--   Candidates come from where people actually meet: friends of my friends, people I've chatted
--   with, my teammates, and players of my games or in my region (newest first, capped). Excluded:
--   me, my friends, anyone with a request pending either way (those show as requests), blocks
--   either way, paused players, and players who haven't done the age step.
--   Score: mutual friends ×3 (up to 5 counted), teammate +4, chatted +3, shared games ×2,
--   same region +1, shared language +1; ties go to the newest player.
--
-- Only counts are returned about anyone's friends; no names. Requires 0001–0026. Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.suggest_friends(p_limit integer default 12)
returns setof jsonb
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
  perform public.gg_require_social(me);

  return query
  with me_row as (
    select p.region, coalesce(p.languages, '{}'::text[]) as languages from public.profiles p where p.id = me
  ),
  my_games as (
    select pg.game_id from public.profile_games pg where pg.profile_id = me
  ),
  my_friends as (
    select case when f.requester_id = me then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and (f.requester_id = me or f.addressee_id = me)
  ),
  fof as (
    select case when f.requester_id = mf.id then f.addressee_id else f.requester_id end as id, count(*)::integer as n
    from my_friends mf
    join public.friendships f
      on f.status = 'accepted' and (f.requester_id = mf.id or f.addressee_id = mf.id)
    group by 1
  ),
  chat as (
    select distinct cm2.profile_id as id
    from public.conversation_members cm1
    join public.conversation_members cm2 on cm2.conversation_id = cm1.conversation_id and cm2.profile_id <> me
    where cm1.profile_id = me
  ),
  team as (
    select distinct tm2.profile_id as id
    from public.team_members tm1
    join public.team_members tm2 on tm2.team_id = tm1.team_id and tm2.profile_id <> me
    where tm1.profile_id = me
  ),
  game_pool as (
    select x.id from (
      select distinct on (pg.profile_id) pg.profile_id as id, pr.created_at
      from public.profile_games pg
      join public.profiles pr on pr.id = pg.profile_id
      where pg.game_id in (select g.game_id from my_games g)
      order by pg.profile_id
    ) x
    order by x.created_at desc
    limit 400
  ),
  region_pool as (
    select pr.id from public.profiles pr, me_row m
    where m.region is not null and pr.region = m.region
    order by pr.created_at desc
    limit 200
  ),
  newest_pool as (
    select pr.id from public.profiles pr order by pr.created_at desc limit 100
  ),
  pool as (
    select id from fof union select id from chat union select id from team
    union select id from game_pool union select id from region_pool union select id from newest_pool
  ),
  scored as (
    select pr,
      least(coalesce((select ff.n from fof ff where ff.id = pr.id), 0), 99) as mutual,
      (select count(*) from public.profile_games pg
        where pg.profile_id = pr.id and pg.game_id in (select g.game_id from my_games g))::integer as shared,
      exists (select 1 from team t where t.id = pr.id) as teammate,
      exists (select 1 from chat c where c.id = pr.id) as chatted,
      coalesce(pr.region = (select m.region from me_row m), false) as same_region,
      coalesce(pr.languages && (select m.languages from me_row m), false) as same_language
    from public.profiles pr
    where pr.id in (select id from pool)
      and pr.id <> me
      and pr.age_band is not null                                   -- age step done
      and (pr.banned_until is null or pr.banned_until <= now())     -- hide paused players
      and not exists (                                              -- friends and pending requests
        select 1 from public.friendships f
        where least(f.requester_id, f.addressee_id) = least(me, pr.id)
          and greatest(f.requester_id, f.addressee_id) = greatest(me, pr.id))
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = pr.id)
           or (b.blocker_id = pr.id and b.blocked_id = me))
  )
  select jsonb_build_object(
           'profile', jsonb_build_object(
             'id', (s.pr).id, 'username', (s.pr).username, 'display_name', (s.pr).display_name,
             'avatar_url', (s.pr).avatar_url, 'bio', (s.pr).bio, 'region', (s.pr).region,
             'languages', to_jsonb(coalesce((s.pr).languages, '{}'::text[])), 'play_style', (s.pr).play_style,
             'has_mic', (s.pr).has_mic, 'play_times', to_jsonb(coalesce((s.pr).play_times, '{}'::text[])),
             'created_at', (s.pr).created_at),
           'games', to_jsonb(array(
             select pg.game_id from public.profile_games pg
             where pg.profile_id = (s.pr).id
             order by (pg.game_id in (select g.game_id from my_games g)) desc, pg.game_id
             limit 3)),
           'mutual_friends', s.mutual,
           'shared_games', s.shared,
           'teammate', s.teammate,
           'chatted', s.chatted,
           'same_region', s.same_region,
           'same_language', s.same_language
         )
  from scored s
  order by
    least(s.mutual, 5) * 3 + (case when s.teammate then 4 else 0 end) + (case when s.chatted then 3 else 0 end)
      + s.shared * 2 + (case when s.same_region then 1 else 0 end) + (case when s.same_language then 1 else 0 end) desc,
    (s.pr).created_at desc,
    (s.pr).id
  limit greatest(1, least(coalesce(p_limit, 12), 30));
end;
$$;
revoke all on function public.suggest_friends(integer) from public, anon;
grant execute on function public.suggest_friends(integer) to authenticated;
