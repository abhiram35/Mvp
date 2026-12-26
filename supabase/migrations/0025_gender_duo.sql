-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0025 – gender (optional, private) and "who I duo with" for the duo finder.
--
--   profiles.gender    'woman' | 'man' | 'non_binary' | 'prefer_not' | null (not answered). PRIVATE.
--   profiles.duo_with  genders this player wants to duo with; empty = anyone. PRIVATE.
--   Neither is in the 0020 column grant, so players can't read them; the owner sees them through
--   get_my_profile() and writes them with set_duo_identity().
--
--   find_squadmates: two players match only if each one's gender is in the other's duo_with (or that
--   list is empty). Someone whose gender isn't shared only meets players who duo with anyone. Also hides
--   players who haven't done the age step (they can't accept an invite yet), and returns the profile
--   as an allow-list of public columns instead of the whole row minus private ones.
--
-- Requires 0001–0024. Idempotent: safe to run again. Drops no data.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists duo_with text[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_gender_check') then
    alter table public.profiles add constraint profiles_gender_check
      check (gender is null or gender in ('woman', 'man', 'non_binary', 'prefer_not'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_duo_with_check') then
    alter table public.profiles add constraint profiles_duo_with_check
      check (duo_with <@ array['woman', 'man', 'non_binary']::text[] and cardinality(duo_with) <= 3);
  end if;
end;
$$;
comment on column public.profiles.gender is 'PRIVATE. Optional, self-described; used only for duo matching. Not in the public column grant.';
comment on column public.profiles.duo_with is 'PRIVATE. Genders this player wants to duo with; empty = anyone. Not in the public column grant.';

-- set_duo_identity(p_gender, p_duo_with) → jsonb { gender, duo_with }: the caller's own values.
-- p_gender null = not answered; p_duo_with null or empty = anyone. Duplicates are dropped.
create or replace function public.set_duo_identity(p_gender text, p_duo_with text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_with text[];
  v_out  jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_gender is not null and p_gender not in ('woman', 'man', 'non_binary', 'prefer_not') then
    raise exception 'Unknown gender' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct g order by g), '{}'::text[]) into v_with
  from unnest(coalesce(p_duo_with, '{}'::text[])) g;
  if not (v_with <@ array['woman', 'man', 'non_binary']::text[]) then
    raise exception 'Unknown duo preference' using errcode = '22023';
  end if;
  update public.profiles set gender = p_gender, duo_with = v_with where id = me
  returning jsonb_build_object('gender', gender, 'duo_with', to_jsonb(duo_with)) into v_out;
  if v_out is null then
    raise exception 'Create your profile first' using errcode = 'P0002';
  end if;
  return v_out;
end;
$$;
revoke all on function public.set_duo_identity(text, text[]) from public, anon;
grant execute on function public.set_duo_identity(text, text[]) to authenticated;

-- find_squadmates: 0021 + the lines marked 0025.
create or replace function public.find_squadmates(
  p_game_id     text,
  p_region      text,
  p_language    text,
  p_play_style  text,
  p_limit       integer default 30
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);
  if p_game_id is null then
    raise exception 'Choose a game' using errcode = '22023';
  end if;
  -- 0011: single-player story games have nobody to squad with.
  if not exists (select 1 from public.games g where g.id = p_game_id and g.squadable) then
    return;
  end if;

  return query
  with caller as (
    select p.region, p.languages, p.play_style, p.has_mic, p.play_times, p.gender, p.duo_with
    from public.profiles p where p.id = me
  ),
  candidates as (
    select pr, pg,
      coalesce(ps.xp, 0)               as xp,
      coalesce(ps.ratings_received, 0) as ratings_received,
      coalesce(ps.positive_ratings, 0) as positive_ratings,
      public.gg_top_tags(ps.good_comms, ps.chill, ps.clutch, ps.shotcaller) as top_tags,
      coalesce(array(
        select l from unnest(pr.languages) l
        where l = any (coalesce((select c.languages from caller c), '{}'::text[]))
        order by l
      ), '{}'::text[]) as shared,
      (
        case when pr.region = (select c.region from caller c) then 30 else 0 end
        + least(15 * cardinality(array(
            select l from unnest(pr.languages) l
            where l = any (coalesce((select c.languages from caller c), '{}'::text[])))), 30)
        + case when pr.play_style = (select c.play_style from caller c)
                 or 'both' in (pr.play_style, (select c.play_style from caller c))
               then 20 else 0 end
        + 5 * cardinality(array(
            select t from unnest(pr.play_times) t
            where t = any (coalesce((select c.play_times from caller c), '{}'::text[]))))
        + case when pr.has_mic and coalesce((select c.has_mic from caller c), false) then 10 else 0 end
        + least(15, coalesce(ps.positive_ratings, 0) * 2)
      ) as raw_score
    from public.profile_games pg
    join public.profiles pr on pr.id = pg.profile_id
    left join public.player_stats ps on ps.profile_id = pr.id
    where pg.game_id = p_game_id
      and pr.id <> me
      and (p_region is null or pr.region = p_region)
      and (p_language is null or p_language = any (pr.languages))
      and (p_play_style is null or pr.play_style = p_play_style or pr.play_style = 'both')
      and (pr.banned_until is null or pr.banned_until <= now())   -- 0009: hide paused players
      and pr.age_band is not null                                   -- 0025: age step done (can answer an invite)
      -- 0025: "who I duo with" must hold both ways. An empty list = anyone; a player who keeps their
      -- gender to themselves only meets players who duo with anyone.
      and (cardinality(coalesce((select c.duo_with from caller c), '{}'::text[])) = 0
           or pr.gender = any (coalesce((select c.duo_with from caller c), '{}'::text[])))
      and (cardinality(pr.duo_with) = 0 or (select c.gender from caller c) = any (pr.duo_with))
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = pr.id)
           or (b.blocker_id = pr.id and b.blocked_id = me)
      )
  )
  select jsonb_build_object(
           -- 0025: an allow-list of public columns, so private ones (gender, duo_with, …) never leak.
           'profile', jsonb_build_object(
             'id', (c.pr).id, 'username', (c.pr).username, 'display_name', (c.pr).display_name,
             'avatar_url', (c.pr).avatar_url, 'bio', (c.pr).bio, 'region', (c.pr).region,
             'languages', to_jsonb(coalesce((c.pr).languages, '{}'::text[])), 'play_style', (c.pr).play_style,
             'has_mic', (c.pr).has_mic, 'play_times', to_jsonb(coalesce((c.pr).play_times, '{}'::text[])),
             'created_at', (c.pr).created_at),
           'game', to_jsonb(c.pg),
           'match_score', least(c.raw_score, 100),
           'shared_languages', to_jsonb(c.shared),
           'reputation', jsonb_build_object(
             'level', public.gg_level(c.xp),
             'ratings_received', c.ratings_received,
             'positive_ratings', c.positive_ratings,
             'top_tags', c.top_tags)
         )
  from candidates c
  order by least(c.raw_score, 100) desc, (c.pr).created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$$;
revoke all on function public.find_squadmates(text, text, text, text, integer) from public, anon;
grant execute on function public.find_squadmates(text, text, text, text, integer) to authenticated;

