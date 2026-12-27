-- ─────────────────────────────────────────────────────────────────────────────
-- 0038 – Scrims by game server. Contract: docs/SCRIMS.md.
--
-- Teams pick scrims by where the match is played, not by country: Indian VALORANT teams can play
-- on Mumbai or Singapore, for example.
--   • gg_game_servers(game) – the servers a game's scrims can use (internal). VALORANT (Riot's
--     Asia-Pacific list + Bahrain); CS2 (Valve's India and nearby locations).
--   • scrims.server – where this scrim is played (null = not set yet).
--   • teams.servers – servers the team can play on (the board shows those first).
--   • set_scrim_server / set_team_servers – host captain / team captain.
--   • change_team_game keeps only the servers the new game also has.
--
-- Additive (two columns, new functions, a new body for change_team_game). Safe to run twice.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.gg_game_servers(p_game_id text)
returns text[]
language sql
immutable
set search_path = public
as $$
  select case p_game_id
    when 'valorant' then array['mumbai','singapore','hong_kong','tokyo','sydney','bahrain']
    when 'cs2'      then array['mumbai','chennai','singapore','dubai','hong_kong','tokyo','sydney','frankfurt']
    else array[]::text[] end;
$$;

alter table public.scrims
  add column if not exists server text check (server is null or server ~ '^[a-z_]{2,20}$');
alter table public.teams
  add column if not exists servers text[] not null default '{}' check (cardinality(servers) <= 8);

-- ── set_team_servers(p_team_id, p_servers) → void ───────────────────────────
create or replace function public.set_team_servers(p_team_id uuid, p_servers text[])
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor(true);
  v_team  public.teams%rowtype;
  v_list  text[];
  v_bad   text;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can choose servers' using errcode = '42501';
  end if;
  select x into v_bad from unnest(coalesce(p_servers, '{}')) as x
   where not (x = any(public.gg_game_servers(v_team.game_id))) limit 1;
  if v_bad is not null then
    raise exception 'Pick servers from the list' using errcode = '22023';
  end if;
  -- Keep the order the captain chose, without repeats.
  select coalesce(array_agg(x order by pos), '{}') into v_list
  from (select x, min(pos) as pos from unnest(coalesce(p_servers, '{}')) with ordinality as u(x, pos) group by x) d;
  if cardinality(v_list) > 8 then
    raise exception 'Pick at most 8 servers' using errcode = '22023';
  end if;
  update public.teams set servers = v_list where id = p_team_id;
end;
$$;

-- ── set_scrim_server(p_scrim_id, p_server) → void ───────────────────────────
-- Host captain, before the start. Changing it on a booked scrim tells the other team.
create or replace function public.set_scrim_server(p_scrim_id uuid, p_server text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_scrim  public.scrims%rowtype;
  v_host   public.teams%rowtype;
  v_server text := nullif(btrim(coalesce(p_server, '')), '');
begin
  select * into v_scrim from public.scrims where id = p_scrim_id for update;
  if not found then
    raise exception 'Scrim not found' using errcode = 'P0002';
  end if;
  select * into v_host from public.teams where id = v_scrim.host_team_id;
  if v_host.id is null or v_host.captain_id is distinct from me then
    raise exception 'Only the host captain can choose the server' using errcode = '42501';
  end if;
  if v_scrim.status not in ('open','booked') or v_scrim.scheduled_at <= now() then
    raise exception 'The server can only be changed before the scrim starts' using errcode = '22023';
  end if;
  if v_server is not null and not (v_server = any(public.gg_game_servers(v_scrim.game_id))) then
    raise exception 'Pick a server from the list' using errcode = '22023';
  end if;
  if v_server is not distinct from v_scrim.server then
    return;
  end if;
  update public.scrims set server = v_server where id = p_scrim_id;
  if v_scrim.status = 'booked' and v_scrim.opponent_team_id is not null then
    perform public.gg_notify_team(
      v_scrim.opponent_team_id, 'scrim_update',
      left(v_host.tag || ' changed the server' || coalesce(' to ' || initcap(replace(v_server, '_', ' ')), ''), 80),
      public.gg_scrim_when(v_scrim.scheduled_at, v_scrim.region),
      public.gg_route('/scrims/[id]', v_scrim.id), me,
      jsonb_build_object('scrim_id', v_scrim.id), true);
  end if;
end;
$$;

-- ── change_team_game: as 0034, servers filtered to the new game ─────────────
create or replace function public.change_team_game(p_team_id uuid, p_game_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_team   public.teams%rowtype;
  v_game   public.games%rowtype;
  v_tourn  text;
  v_names  text;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can change the game' using errcode = '42501';
  end if;
  select * into v_game from public.games where id = p_game_id;
  if not found then
    raise exception 'Game not found' using errcode = 'P0002';
  end if;
  if v_game.id = v_team.game_id then
    return;
  end if;
  if not v_game.scrims_enabled then
    raise exception 'Scrims aren''t available for % yet', v_game.name using errcode = '22023';
  end if;
  if exists (select 1 from public.scrims s
             where (s.host_team_id = p_team_id or s.opponent_team_id = p_team_id or s.challenged_team_id = p_team_id)
               and (s.status = 'disputed' or (s.status in ('open','booked') and s.scheduled_at > now() - interval '4 hours'))) then
    raise exception 'Finish, cancel or answer your team''s scrims and challenges first' using errcode = '22023';
  end if;
  v_tourn := public.gg_team_active_tournament(p_team_id);
  if v_tourn is not null then
    raise exception 'Withdraw from % first', v_tourn using errcode = '22023';
  end if;
  select string_agg('@' || p.username, ', ' order by p.username) into v_names
  from public.team_members tm
  join public.profiles p on p.id = tm.profile_id
  where tm.team_id = p_team_id
    and exists (select 1 from public.team_members o where o.profile_id = tm.profile_id and o.game_id = p_game_id);
  if v_names is not null then
    raise exception '% already on a % team', v_names, v_game.name using errcode = '22023';
  end if;
  if exists (select 1 from public.teams where game_id = p_game_id and lower(name) = lower(v_team.name)) then
    raise exception 'A % team already uses the name %. Rename your team first.', v_game.name, v_team.name using errcode = '22023';
  end if;
  if exists (select 1 from public.teams where game_id = p_game_id and upper(tag) = upper(v_team.tag)) then
    raise exception 'A % team already uses the tag %. Change your tag first.', v_game.name, v_team.tag using errcode = '22023';
  end if;

  begin
    update public.team_members set game_id = p_game_id where team_id = p_team_id;
    -- 0038: keep only the servers the new game also has.
    update public.teams
       set game_id = p_game_id,
           servers = coalesce(array(select x from unnest(servers) as x where x = any(public.gg_game_servers(p_game_id))), '{}')
     where id = p_team_id;
  exception when unique_violation then
    raise exception 'Someone on the team just joined a % team, or the name or tag was taken. Try again.', v_game.name
      using errcode = '22023';
  end;
  -- Invites and requests made for the old game no longer make sense.
  update public.team_invites set status = 'cancelled' where team_id = p_team_id and status = 'pending';
  update public.scrim_requests set status = 'withdrawn' where team_id = p_team_id and status = 'pending';

  perform public.gg_notify_team(
    p_team_id, 'team_invite', v_team.name || ' now plays ' || v_game.name, null,
    public.gg_route('/teams/[id]', p_team_id), me,
    jsonb_build_object('team_id', p_team_id), false);
end;
$$;


revoke all on function public.gg_game_servers(text) from public, anon, authenticated;
revoke all on function public.set_team_servers(uuid, text[])  from public, anon;
revoke all on function public.set_scrim_server(uuid, text)    from public, anon;
revoke all on function public.change_team_game(uuid, text)    from public, anon;
grant execute on function public.set_team_servers(uuid, text[]) to authenticated;
grant execute on function public.set_scrim_server(uuid, text)   to authenticated;
grant execute on function public.change_team_game(uuid, text)   to authenticated;
