-- ─────────────────────────────────────────────────────────────────────────────
-- 0035 – Country-level areas for scrims, teams and tournaments. Contract: docs/SCRIMS.md.
--
-- Inside India everyone plays on the same game servers, so the four India regions
-- (india_north / south / east / west) count as one area, "India". Rows keep their detailed
-- region; only comparisons change:
--   • gg_region_area(region) → 'india' for india_*, the region itself otherwise
--   • register_team: a regional tournament accepts teams from the same area
--   • get_scrim_ladder: the region filter compares areas
--
-- Additive: one new function, new bodies (same signatures) for register_team and
-- get_scrim_ladder. Requires 0034. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.gg_region_area(p_region text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when p_region like 'india\_%' then 'india' else p_region end;
$$;

create or replace function public.gg_region_area_label(p_region text)
returns text
language sql
immutable
set search_path = public
as $$
  select case public.gg_region_area(p_region)
    when 'india' then 'India'
    when 'south_asia' then 'South Asia'
    when 'middle_east' then 'the Middle East'
    when 'southeast_asia' then 'Southeast Asia'
    when 'europe' then 'Europe'
    when 'north_america' then 'North America'
    else 'its region' end;
$$;

-- ── get_scrim_ladder: as 0034, region filter by area ────────────────────────
create or replace function public.get_scrim_ladder(
  p_game_id  text,
  p_region   text    default null,
  p_days     integer default 30,
  p_limit    integer default 50
)
returns table (
  rank           integer,
  team_id        uuid,
  name           text,
  tag            text,
  region         text,
  played         integer,
  wins           integer,
  losses         integer,
  no_shows       integer,
  late_cancels   integer,
  points         integer,
  eligible_rank  integer,
  qualified      boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 365) then
    raise exception 'Pick 1–365 days' using errcode = '22023';
  end if;
  v_since := case when p_days is null then '-infinity'::timestamptz else now() - make_interval(days => p_days) end;

  return query
  with results as (
    -- Each completed scrim twice: once per side.
    select s.host_team_id as team, s.opponent_team_id as opp, s.host_score > s.opp_score as won, s.scheduled_at as at
    from public.scrims s
    where s.game_id = p_game_id and s.status = 'completed' and s.scheduled_at >= v_since
      and s.host_team_id is not null and s.opponent_team_id is not null
      and s.host_score is not null and s.opp_score is not null
    union all
    select s.opponent_team_id, s.host_team_id, s.opp_score > s.host_score, s.scheduled_at
    from public.scrims s
    where s.game_id = p_game_id and s.status = 'completed' and s.scheduled_at >= v_since
      and s.host_team_id is not null and s.opponent_team_id is not null
      and s.host_score is not null and s.opp_score is not null
  ),
  counted as (
    -- Only the first 2 results against the same opponent count (no farming one team).
    select r.team, r.won
    from (select r.*, row_number() over (partition by r.team, r.opp order by r.at) as n from results r) r
    where r.n <= 2
  ),
  agg as (
    select c.team,
           count(*)::integer as played,
           count(*) filter (where c.won)::integer as wins
    from counted c group by c.team
  ),
  pen as (
    select x.team, sum(x.ns)::integer as no_shows, sum(x.lc)::integer as late_cancels
    from (
      select s.no_show_team_id as team, 1 as ns, 0 as lc
      from public.scrims s
      where s.game_id = p_game_id and s.status = 'no_show' and s.scheduled_at >= v_since and s.no_show_team_id is not null
      union all
      select s.cancelled_by_team_id, 0, 1
      from public.scrims s
      where s.game_id = p_game_id and s.status = 'cancelled' and s.late_cancel and s.scheduled_at >= v_since
        and s.cancelled_by_team_id is not null
    ) x group by x.team
  ),
  board as (
    select t.id, t.name, t.tag, t.region,
           coalesce(a.played, 0) as played,
           coalesce(a.wins, 0) as wins,
           coalesce(a.played, 0) - coalesce(a.wins, 0) as losses,
           coalesce(p.no_shows, 0) as no_shows,
           coalesce(p.late_cancels, 0) as late_cancels,
           (3 * coalesce(a.wins, 0) + (coalesce(a.played, 0) - coalesce(a.wins, 0))
              - 3 * coalesce(p.no_shows, 0) - coalesce(p.late_cancels, 0)) as points
    from agg a
    full join pen p on p.team = a.team
    join public.teams t on t.id = coalesce(a.team, p.team)
    where t.game_id = p_game_id              -- a team that moved games leaves the old ladder
      and (p_region is null or public.gg_region_area(t.region) = public.gg_region_area(p_region))
      and coalesce(a.played, 0) > 0
  ),
  ranked as (
    select b.*,
           row_number() over (order by b.points desc, b.wins desc, b.played desc, b.no_shows, lower(b.name)) as pos
    from board b
  ),
  eligible as (
    select r.id, row_number() over (order by r.pos) as epos
    from ranked r where r.played >= 3
  )
  select r.pos::integer, r.id, r.name, r.tag, r.region, r.played, r.wins, r.losses,
         r.no_shows, r.late_cancels, r.points, e.epos::integer, coalesce(e.epos <= 8, false)
  from ranked r
  left join eligible e on e.id = r.id
  order by r.pos
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;


-- ── register_team: as 0034, region check by area ────────────────────────────
create or replace function public.register_team(p_tournament_id uuid, p_team_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor();
  v_t     public.tournaments%rowtype;
  v_team  public.teams%rowtype;
  v_row   public.tournament_teams%rowtype;
begin
  -- Lock the tournament: serialises the capacity check.
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'Tournament not found' using errcode = 'P0002';
  end if;
  select * into v_team from public.teams where id = p_team_id;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can register the team' using errcode = '42501';
  end if;
  if v_t.status <> 'registration' or now() >= v_t.registration_closes_at then
    raise exception 'Registration is closed' using errcode = '22023';
  end if;
  if v_team.game_id <> v_t.game_id then
    raise exception 'Your team plays a different game' using errcode = '22023';
  end if;
  if v_t.region is not null and public.gg_region_area(v_team.region) <> public.gg_region_area(v_t.region) then
    raise exception 'This tournament is only for teams from %', public.gg_region_area_label(v_t.region) using errcode = '22023';
  end if;
  if (select count(*) from public.team_members where team_id = p_team_id) < 5 then
    raise exception 'Your team needs at least 5 players to register' using errcode = '22023';
  end if;
  if v_t.ladder_top is not null and not exists (
       select 1 from public.get_scrim_ladder(v_t.game_id, v_t.region, 30, 200) l
       where l.team_id = p_team_id and l.eligible_rank <= v_t.ladder_top) then
    raise exception 'Only the top % teams on the scrim ladder (last 30 days, 3+ scrims) can register', v_t.ladder_top
      using errcode = '22023';
  end if;

  select * into v_row from public.tournament_teams
   where tournament_id = p_tournament_id and team_id = p_team_id for update;
  if found and v_row.status <> 'withdrawn' then
    raise exception 'Your team is already registered' using errcode = '22023';
  end if;
  if (select count(*) from public.tournament_teams
      where tournament_id = p_tournament_id and status = 'registered') >= v_t.max_teams then
    raise exception 'This tournament is full' using errcode = '22023';
  end if;

  if found then
    update public.tournament_teams
       set status = 'registered', registered_by = me, registered_at = now(), checked_in_at = null, seed = null
     where tournament_id = p_tournament_id and team_id = p_team_id;
  else
    insert into public.tournament_teams (tournament_id, team_id, registered_by)
    values (p_tournament_id, p_team_id, me);
  end if;

  perform public.gg_notify_team(
    p_team_id, 'tournament_update', left('Registered: ' || v_t.name, 80),
    'Check in from ' || public.gg_scrim_when(v_t.starts_at - interval '30 minutes', coalesce(v_t.region, v_team.region)),
    public.gg_route('/tournaments/[id]', p_tournament_id), me,
    jsonb_build_object('tournament_id', p_tournament_id));
end;
$$;


-- Internal helpers (called inside security definer functions only).
revoke all on function public.gg_region_area(text)       from public, anon, authenticated;
revoke all on function public.gg_region_area_label(text) from public, anon, authenticated;
revoke all on function public.get_scrim_ladder(text, text, integer, integer) from public, anon;
revoke all on function public.register_team(uuid, uuid)                      from public, anon;
grant execute on function public.get_scrim_ladder(text, text, integer, integer) to authenticated;
grant execute on function public.register_team(uuid, uuid)                      to authenticated;
