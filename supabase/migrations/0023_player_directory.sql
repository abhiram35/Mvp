-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0023 – player directory: "Find players" on the Friends screen.
--
--   list_players(p_query, p_limit, p_offset) → setof jsonb, one row per player:
--     { profile:      the public profile columns (the same allow-list as the 0020 column grant),
--       friendship:   null, or { id, status: 'pending', requester_id } for a request either way,
--       games:        up to 3 game ids, the ones I play too first,
--       shared_games: how many of my games they play }
--
--   Lists everyone I could send a friend request to: not me, not already a friend, not paused
--   (banned_until), no block either way, and the age step done (players who haven't done it can't
--   answer a request yet). Pending requests stay in the list so the app can show Requested / Accept.
--   Order: exact / prefix username matches first when searching, then players who share the most
--   games with me, then my region, then newest.
--
-- Reads only what signed-in players could already read (profiles' public columns, profile_games,
-- their own friendships). Requires 0001–0022. Idempotent: safe to run again. Drops no data.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.list_players(
  p_query  text    default null,
  p_limit  integer default 30,
  p_offset integer default 0
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me      uuid := auth.uid();
  q       text := lower(left(nullif(btrim(ltrim(btrim(coalesce(p_query, '')), '@')), ''), 40));
  esc     text;
  pattern text;
  prefix  text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);

  if q is not null then
    -- LIKE treats % and _ as wildcards: escape them (and the escape character) so they match literally.
    esc := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
    pattern := '%' || esc || '%';
    prefix := esc || '%';
  end if;

  return query
  with mine as (
    select pg.game_id from public.profile_games pg where pg.profile_id = me
  ),
  candidates as (
    select pr,
      f.id           as f_id,
      f.status       as f_status,
      f.requester_id as f_requester,
      (select count(*) from public.profile_games pg
        where pg.profile_id = pr.id and pg.game_id in (select m.game_id from mine m))::integer as shared
    from public.profiles pr
    left join public.friendships f
      on least(f.requester_id, f.addressee_id) = least(me, pr.id)
     and greatest(f.requester_id, f.addressee_id) = greatest(me, pr.id)
    where pr.id <> me
      and pr.age_band is not null                                   -- age step done
      and (pr.banned_until is null or pr.banned_until <= now())     -- hide paused players
      and (f.id is null or f.status <> 'accepted')                  -- friends are on the Friends tab
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = pr.id)
           or (b.blocker_id = pr.id and b.blocked_id = me))
      and (pattern is null or lower(pr.username) like pattern or lower(pr.display_name) like pattern)
  )
  select jsonb_build_object(
           'profile', jsonb_build_object(
             'id', (c.pr).id, 'username', (c.pr).username, 'display_name', (c.pr).display_name,
             'avatar_url', (c.pr).avatar_url, 'bio', (c.pr).bio, 'region', (c.pr).region,
             'languages', to_jsonb(coalesce((c.pr).languages, '{}'::text[])), 'play_style', (c.pr).play_style,
             'has_mic', (c.pr).has_mic, 'play_times', to_jsonb(coalesce((c.pr).play_times, '{}'::text[])),
             'created_at', (c.pr).created_at),
           'friendship', case when c.f_id is null then null
                              else jsonb_build_object('id', c.f_id, 'status', c.f_status, 'requester_id', c.f_requester) end,
           'games', to_jsonb(array(
             select pg.game_id from public.profile_games pg
             where pg.profile_id = (c.pr).id
             order by (pg.game_id in (select m.game_id from mine m)) desc, pg.game_id
             limit 3)),
           'shared_games', c.shared
         )
  from candidates c
  order by
    case when prefix is null then 2
         when lower((c.pr).username) = q then 0
         when lower((c.pr).username) like prefix or lower((c.pr).display_name) like prefix then 1
         else 2 end,
    c.shared desc,
    ((c.pr).region = (select p.region from public.profiles p where p.id = me)) desc,
    (c.pr).created_at desc,
    (c.pr).id
  limit greatest(1, least(coalesce(p_limit, 30), 50))
  offset greatest(0, least(coalesce(p_offset, 0), 5000));
end;
$$;
revoke all on function public.list_players(text, integer, integer) from public, anon;
grant execute on function public.list_players(text, integer, integer) to authenticated;
