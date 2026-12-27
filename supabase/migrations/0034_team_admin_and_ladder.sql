-- ─────────────────────────────────────────────────────────────────────────────
-- 0034 – Team admin, direct challenges and the scrim ladder. Contract: docs/SCRIMS.md.
--
--   • update_team / set_team_member_role / change_team_game / delete_team – captains manage
--     their team after creating it (name, tag, region, roles, captaincy, game, delete).
--   • scrims.challenged_team_id + challenge_team / respond_challenge – challenge one team
--     directly; only that team can take the slot (request_scrim refuses everyone else).
--   • get_scrim_ladder – points table per game (last 30 days by default): win 3, loss 1,
--     no-show −3, late cancel −1; only 2 results per opponent count, so two teams can't farm.
--   • tournaments.ladder_top + set_tournament_ladder_top – organisers can open registration
--     to the ladder's top 4 / 8 / 16 / 32 teams only; register_team enforces it.
--
-- Additive: new columns, new functions, and new bodies for request_scrim / register_team /
-- handle_team_deleted (same signatures). Error messages raised here are shown to players as-is.
-- Requires 0001–0021. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Columns
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.scrims
  add column if not exists challenged_team_id uuid references public.teams (id) on delete set null;
create index if not exists scrims_challenged_team_idx
  on public.scrims (challenged_team_id) where challenged_team_id is not null;

alter table public.tournaments
  add column if not exists ladder_top integer check (ladder_top is null or ladder_top in (4, 8, 16, 32));

-- Ladder reads: completed / no-show / cancelled scrims of one game in a time window.
create index if not exists scrims_game_status_time_idx on public.scrims (game_id, status, scheduled_at desc);

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Team admin (captain only)
-- ═════════════════════════════════════════════════════════════════════════════

-- ── update_team(p_team_id, p_name, p_tag, p_region) → void ──────────────────
create or replace function public.update_team(p_team_id uuid, p_name text, p_tag text, p_region text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor();
  v_team  public.teams%rowtype;
  v_name  text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_tag   text := upper(btrim(coalesce(p_tag, '')));
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can edit the team' using errcode = '42501';
  end if;
  if char_length(v_name) not between 3 and 32 then
    raise exception 'Team name must be 3–32 characters' using errcode = '22023';
  end if;
  if v_tag !~ '^[A-Z0-9]{2,5}$' then
    raise exception 'Tag must be 2–5 letters or numbers' using errcode = '22023';
  end if;
  if p_region is null or p_region not in ('india_north','india_south','india_east','india_west','south_asia',
                                          'middle_east','southeast_asia','europe','north_america','other') then
    raise exception 'Choose a region' using errcode = '22023';
  end if;
  if public.gg_clean_text(v_name) is distinct from v_name then
    raise exception 'Pick a different team name' using errcode = '22023';
  end if;
  if public.gg_clean_text(lower(v_tag)) is distinct from lower(v_tag) then
    raise exception 'Pick a different tag' using errcode = '22023';
  end if;
  if exists (select 1 from public.teams
             where game_id = v_team.game_id and id <> p_team_id and lower(name) = lower(v_name)) then
    raise exception 'That team name is taken' using errcode = '22023';
  end if;
  if exists (select 1 from public.teams
             where game_id = v_team.game_id and id <> p_team_id and upper(tag) = v_tag) then
    raise exception 'That tag is taken' using errcode = '22023';
  end if;
  if (v_name, v_tag, p_region) is not distinct from (v_team.name, v_team.tag, v_team.region) then
    return;
  end if;
  begin
    update public.teams set name = v_name, tag = v_tag, region = p_region where id = p_team_id;
  exception when unique_violation then
    raise exception 'That team name or tag is taken' using errcode = '22023';
  end;
end;
$$;

-- ── set_team_member_role(p_team_id, p_profile_id, p_role) → void ────────────
-- 'player' / 'sub' for anyone else on the team; 'captain' hands captaincy over (I become a player).
create or replace function public.set_team_member_role(p_team_id uuid, p_profile_id uuid, p_role text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor(true);
  v_team  public.teams%rowtype;
  v_old   text;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can change roles' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('captain','player','sub') then
    raise exception 'Choose captain, player or sub' using errcode = '22023';
  end if;
  if p_profile_id = me then
    raise exception 'Make someone else captain to change your own role' using errcode = '22023';
  end if;
  select role into v_old from public.team_members
   where team_id = p_team_id and profile_id = p_profile_id for update;
  if not found then
    raise exception 'That player isn''t on this team' using errcode = 'P0002';
  end if;
  if v_old = p_role then
    return;
  end if;

  if p_role = 'captain' then
    update public.team_members set role = 'player' where team_id = p_team_id and profile_id = me;
    update public.team_members set role = 'captain' where team_id = p_team_id and profile_id = p_profile_id;
    update public.teams set captain_id = p_profile_id where id = p_team_id;
    perform public.gg_notify(
      p_profile_id, 'team_invite', 'You''re now captain of ' || v_team.name,
      'You can post scrims, accept challenges and manage the roster.',
      public.gg_route('/teams/[id]', p_team_id), me,
      jsonb_build_object('team_id', p_team_id));
  else
    update public.team_members set role = p_role where team_id = p_team_id and profile_id = p_profile_id;
    perform public.gg_notify(
      p_profile_id, 'team_invite',
      case when p_role = 'sub' then 'You''re now a sub on ' else 'You''re now a player on ' end || v_team.name,
      null, public.gg_route('/teams/[id]', p_team_id), me,
      jsonb_build_object('team_id', p_team_id), false);
  end if;
end;
$$;

-- Active tournament entry of a team (registered / playing in a tournament that isn't over), or null.
create or replace function public.gg_team_active_tournament(p_team_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select t.name from public.tournament_teams tt
  join public.tournaments t on t.id = tt.tournament_id
  where tt.team_id = p_team_id
    and tt.status in ('registered','playing')
    and t.status in ('registration','live')
  order by t.starts_at
  limit 1;
$$;

-- ── change_team_game(p_team_id, p_game_id) → void ───────────────────────────
-- Moves the whole team to another scrims game. Past scrims stay in the old game's history
-- (the ladder only counts a team in the game it plays now).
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
    update public.teams set game_id = p_game_id where id = p_team_id;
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

-- ── delete_team(p_team_id) → void ───────────────────────────────────────────
-- Upcoming scrims are cancelled (teams_before_delete trigger tells the other team).
create or replace function public.delete_team(p_team_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor(true);
  v_team   public.teams%rowtype;
  v_tourn  text;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can delete the team' using errcode = '42501';
  end if;
  v_tourn := public.gg_team_active_tournament(p_team_id);
  if v_tourn is not null then
    raise exception 'Withdraw from % first', v_tourn using errcode = '22023';
  end if;
  perform public.gg_notify_team(
    p_team_id, 'team_invite', v_team.name || ' was deleted', 'The captain deleted the team.',
    public.gg_route('/teams'), me,
    jsonb_build_object('team_id', p_team_id), false);
  delete from public.teams where id = p_team_id;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Direct challenges
-- ═════════════════════════════════════════════════════════════════════════════

-- ── challenge_team(p_team_id, p_target_team_id, p_scheduled_at, p_format, p_notes) → uuid ─
-- A scrim hosted by my team that only the target team can take. post_scrim's rules apply
-- (captain, 5 players, time window, 5 upcoming scrims per team).
create or replace function public.challenge_team(
  p_team_id         uuid,
  p_target_team_id  uuid,
  p_scheduled_at    timestamptz,
  p_format          text,
  p_notes           text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me        uuid := public.gg_scrim_actor();
  v_team    public.teams%rowtype;
  v_target  public.teams%rowtype;
  v_id      uuid;
begin
  select * into v_team from public.teams where id = p_team_id;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can challenge other teams' using errcode = '42501';
  end if;
  select * into v_target from public.teams where id = p_target_team_id;
  if not found then
    raise exception 'That team no longer exists' using errcode = 'P0002';
  end if;
  if v_target.id = v_team.id then
    raise exception 'You can''t challenge your own team' using errcode = '22023';
  end if;
  if v_target.game_id <> v_team.game_id then
    raise exception 'That team plays a different game' using errcode = '22023';
  end if;
  if exists (select 1 from public.team_members tm
             join public.blocks b on (b.blocker_id = me and b.blocked_id = tm.profile_id)
                                  or (b.blocker_id = tm.profile_id and b.blocked_id = me)
             where tm.team_id = v_target.id and tm.role = 'captain') then
    raise exception 'You can''t challenge this team' using errcode = '42501';
  end if;
  if exists (select 1 from public.scrims s
             where s.host_team_id = p_team_id and s.challenged_team_id = p_target_team_id
               and s.status = 'open' and s.scheduled_at > now()) then
    raise exception 'You already challenged %. Wait for their answer.', v_target.tag using errcode = '22023';
  end if;

  v_id := public.post_scrim(p_team_id, p_scheduled_at, p_format, null, null, p_notes);
  update public.scrims set challenged_team_id = p_target_team_id where id = v_id;

  perform public.gg_notify_team(
    p_target_team_id, 'scrim_request',
    v_team.name || ' [' || v_team.tag || '] challenged you',
    public.gg_scrim_when(p_scheduled_at, v_team.region) || ' · ' || upper(p_format),
    public.gg_route('/scrims/[id]', v_id), me,
    jsonb_build_object('scrim_id', v_id, 'team_id', p_team_id), true);
  return v_id;
end;
$$;

-- ── respond_challenge(p_scrim_id, p_accept) → uuid (group chat id on accept) ─
-- Captain of the challenged team. Accept books the scrim exactly like respond_scrim_request.
create or replace function public.respond_challenge(p_scrim_id uuid, p_accept boolean)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor(not coalesce(p_accept, false));
  v_scrim  public.scrims%rowtype;
  v_host   public.teams%rowtype;
  v_opp    public.teams%rowtype;
  v_cid    uuid;
  v_when   text;
begin
  select * into v_scrim from public.scrims where id = p_scrim_id for update;
  if not found or v_scrim.challenged_team_id is null then
    raise exception 'Challenge not found' using errcode = 'P0002';
  end if;
  select * into v_opp from public.teams where id = v_scrim.challenged_team_id;
  if v_opp.captain_id is distinct from me then
    raise exception 'Only the challenged team''s captain can answer' using errcode = '42501';
  end if;
  if v_scrim.status = 'booked' and v_scrim.opponent_team_id = v_opp.id and coalesce(p_accept, false) then
    return v_scrim.conversation_id; -- idempotent
  end if;
  if v_scrim.status <> 'open' then
    raise exception 'This challenge is no longer open' using errcode = '22023';
  end if;
  select * into v_host from public.teams where id = v_scrim.host_team_id;
  if v_host.id is null then
    raise exception 'The challenging team no longer exists' using errcode = '22023';
  end if;
  v_when := public.gg_scrim_when(v_scrim.scheduled_at, v_scrim.region);

  if not coalesce(p_accept, false) then
    update public.scrims set status = 'cancelled', cancelled_by_team_id = v_opp.id, late_cancel = false
     where id = v_scrim.id;
    perform public.gg_notify_team(
      v_host.id, 'scrim_update', v_opp.tag || ' declined your challenge', v_when,
      public.gg_route('/scrims/[id]', v_scrim.id), me,
      jsonb_build_object('scrim_id', v_scrim.id), true);
    return null;
  end if;

  if v_scrim.scheduled_at <= now() then
    raise exception 'This challenge''s start time has passed' using errcode = '22023';
  end if;
  if (select count(*) from public.team_members where team_id = v_opp.id) < 5 then
    raise exception 'Your team needs at least 5 players to accept' using errcode = '22023';
  end if;
  if (select count(*) from public.team_members where team_id = v_host.id) < 5 then
    raise exception '% no longer has 5 players', v_host.name using errcode = '22023';
  end if;
  if (select count(*) from public.scrims s
      where (s.host_team_id = v_opp.id or s.opponent_team_id = v_opp.id)
        and s.status in ('open','booked') and s.scheduled_at > now()) >= 5 then
    raise exception 'Your team already has 5 upcoming scrims. Cancel one first.' using errcode = '22023';
  end if;
  if v_host.captain_id is not null and exists (
       select 1 from public.blocks
       where (blocker_id = me and blocked_id = v_host.captain_id)
          or (blocker_id = v_host.captain_id and blocked_id = me)) then
    raise exception 'You can''t accept this challenge' using errcode = '42501';
  end if;

  -- Same booking as respond_scrim_request: group chat for both rosters, lobby row, notifications.
  insert into public.conversations (is_group, title)
  values (true, left(v_host.tag || ' vs ' || v_opp.tag || ' · Scrim', 120))
  returning id into v_cid;
  insert into public.conversation_members (conversation_id, profile_id)
  select v_cid, tm.profile_id from public.team_members tm
  where tm.team_id in (v_host.id, v_opp.id)
  on conflict (conversation_id, profile_id) do nothing;

  insert into public.scrim_requests (scrim_id, team_id, message, status, created_by)
  values (v_scrim.id, v_opp.id, null, 'accepted', me)
  on conflict (scrim_id, team_id) do update set status = 'accepted', created_by = excluded.created_by;
  update public.scrims
     set status = 'booked', opponent_team_id = v_opp.id, conversation_id = v_cid
   where id = v_scrim.id;
  insert into public.scrim_lobby (scrim_id, updated_by) values (v_scrim.id, me)
  on conflict (scrim_id) do nothing;

  perform public.gg_notify_team(
    v_host.id, 'scrim_update', v_opp.tag || ' accepted your challenge', v_when,
    public.gg_route('/scrims/[id]', v_scrim.id), me,
    jsonb_build_object('scrim_id', v_scrim.id, 'conversation_id', v_cid));
  perform public.gg_notify_team(
    v_opp.id, 'scrim_update', 'Scrim booked: ' || v_host.tag || ' vs ' || v_opp.tag, v_when,
    public.gg_route('/scrims/[id]', v_scrim.id), me,
    jsonb_build_object('scrim_id', v_scrim.id, 'conversation_id', v_cid));
  return v_cid;
end;
$$;

-- ── request_scrim: same as 0014, plus "challenges are only for the challenged team" ─
create or replace function public.request_scrim(p_scrim_id uuid, p_team_id uuid, p_message text)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_scrim  public.scrims%rowtype;
  v_team   public.teams%rowtype;
  v_host   public.teams%rowtype;
  v_msg    text := nullif(btrim(coalesce(p_message, '')), '');
  v_req    public.scrim_requests%rowtype;
  v_id     uuid;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only your team captain can request scrims' using errcode = '42501';
  end if;
  select * into v_scrim from public.scrims where id = p_scrim_id for update;
  if not found then
    raise exception 'Scrim not found' using errcode = 'P0002';
  end if;
  if v_scrim.challenged_team_id is not null then
    if v_scrim.challenged_team_id = p_team_id then
      raise exception 'This is a challenge for your team: accept it instead' using errcode = '22023';
    end if;
    raise exception 'This scrim is a challenge for another team' using errcode = '22023';
  end if;
  if v_scrim.game_id <> v_team.game_id then
    raise exception 'Your team plays a different game' using errcode = '22023';
  end if;
  if v_scrim.host_team_id = p_team_id then
    raise exception 'You can''t request your own scrim' using errcode = '22023';
  end if;
  if v_scrim.status <> 'open' or v_scrim.scheduled_at <= now() then
    raise exception 'This scrim is no longer open' using errcode = '22023';
  end if;
  if (select count(*) from public.team_members where team_id = p_team_id) < 5 then
    raise exception 'Your team needs at least 5 players to request a scrim' using errcode = '22023';
  end if;
  select * into v_host from public.teams where id = v_scrim.host_team_id;
  if v_host.captain_id is not null and exists (
       select 1 from public.blocks
       where (blocker_id = me and blocked_id = v_host.captain_id)
          or (blocker_id = v_host.captain_id and blocked_id = me)) then
    raise exception 'You can''t request a scrim from this team' using errcode = '42501';
  end if;
  if char_length(v_msg) > 140 then
    raise exception 'Message can be at most 140 characters' using errcode = '22023';
  end if;
  v_msg := public.gg_clean_text(v_msg);

  select * into v_req from public.scrim_requests
   where scrim_id = p_scrim_id and team_id = p_team_id for update;
  if found then
    if v_req.status = 'pending' then
      return v_req.id; -- already requested
    elsif v_req.status = 'declined' then
      raise exception 'The host already declined your request for this scrim' using errcode = '22023';
    elsif v_req.status = 'accepted' then
      return v_req.id;
    end if;
    -- withdrawn → request again
    update public.scrim_requests
       set status = 'pending', message = v_msg, created_by = me, created_at = now()
     where id = v_req.id;
    v_id := v_req.id;
  else
    insert into public.scrim_requests (scrim_id, team_id, message, created_by)
    values (p_scrim_id, p_team_id, v_msg, me)
    returning id into v_id;
  end if;

  perform public.gg_notify(
    v_host.captain_id, 'scrim_request',
    v_team.name || ' [' || v_team.tag || '] wants your scrim',
    coalesce(public.gg_preview(v_msg, 158), public.gg_scrim_when(v_scrim.scheduled_at, v_scrim.region)),
    public.gg_route('/scrims/[id]', p_scrim_id), me,
    jsonb_build_object('scrim_id', p_scrim_id, 'request_id', v_id, 'team_id', p_team_id));
  return v_id;
end;
$$;

-- A team is being deleted: as in 0014 (cancel its upcoming open / booked scrims, tell the other
-- team), and also cancel open challenges sent to it (challenged_team_id is set null on delete,
-- which would otherwise turn them into public scrims).
create or replace function public.handle_team_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
  v_other uuid;
begin
  for s in
    select * from public.scrims
    where status in ('open','booked')
      and (host_team_id = old.id or opponent_team_id = old.id)
    for update
  loop
    v_other := case when s.host_team_id = old.id then s.opponent_team_id else s.host_team_id end;
    update public.scrims
       set status = 'cancelled',
           cancelled_by_team_id = old.id,
           late_cancel = (s.status = 'booked' and s.scheduled_at > now()
                          and s.scheduled_at < now() + interval '2 hours')
     where id = s.id;
    update public.scrim_requests set status = 'declined'
     where scrim_id = s.id and status = 'pending';
    if s.status = 'booked' and v_other is not null then
      perform public.gg_notify_team(
        v_other, 'scrim_update', 'Scrim cancelled: ' || old.tag || ' disbanded',
        public.gg_scrim_when(s.scheduled_at, s.region),
        public.gg_route('/scrims/[id]', s.id), null,
        jsonb_build_object('scrim_id', s.id), true);
    end if;
  end loop;
  for s in
    select * from public.scrims
    where status = 'open' and challenged_team_id = old.id
    for update
  loop
    update public.scrims set status = 'cancelled', cancelled_by_team_id = old.id, late_cancel = false
     where id = s.id;
    perform public.gg_notify_team(
      s.host_team_id, 'scrim_update', 'Challenge cancelled: ' || old.tag || ' disbanded',
      public.gg_scrim_when(s.scheduled_at, s.region),
      public.gg_route('/scrims/[id]', s.id), null,
      jsonb_build_object('scrim_id', s.id), true);
  end loop;
  return old;
end;
$$;
revoke all on function public.handle_team_deleted() from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Ladder
-- ═════════════════════════════════════════════════════════════════════════════

-- ── get_scrim_ladder(p_game_id, p_region, p_days, p_limit) ─────────────────
-- One row per team with at least one counted result in the window, best first.
-- p_days null = all time. qualified = in the top 8 of teams with 3+ counted matches
-- (eligible_rank is that position; null below 3 matches).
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
      and (p_region is null or t.region = p_region)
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Ladder-only tournaments
-- ═════════════════════════════════════════════════════════════════════════════

-- ── set_tournament_ladder_top(p_tournament_id, p_top) → void ────────────────
-- null = any team can register. Teams already registered stay in.
create or replace function public.set_tournament_ladder_top(p_tournament_id uuid, p_top integer)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me   uuid;
  v_t  public.tournaments%rowtype;
begin
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'Tournament not found' using errcode = 'P0002';
  end if;
  me := public.gg_tournament_staff(v_t.organiser_id, 'change who can register');
  if v_t.status <> 'registration' then
    raise exception 'Registration is closed' using errcode = '22023';
  end if;
  if p_top is not null and p_top not in (4, 8, 16, 32) then
    raise exception 'Pick top 4, 8, 16 or 32' using errcode = '22023';
  end if;
  update public.tournaments set ladder_top = p_top where id = p_tournament_id;
end;
$$;

-- ── register_team: same as 0016, plus the ladder rule ───────────────────────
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
  if v_t.region is not null and v_team.region <> v_t.region then
    raise exception 'This tournament is only for teams in its region' using errcode = '22023';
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Privileges
-- ═════════════════════════════════════════════════════════════════════════════
revoke all on function public.gg_team_active_tournament(uuid) from public, anon, authenticated;

revoke all on function public.update_team(uuid, text, text, text)                       from public, anon;
revoke all on function public.set_team_member_role(uuid, uuid, text)                    from public, anon;
revoke all on function public.change_team_game(uuid, text)                              from public, anon;
revoke all on function public.delete_team(uuid)                                         from public, anon;
revoke all on function public.challenge_team(uuid, uuid, timestamptz, text, text)       from public, anon;
revoke all on function public.respond_challenge(uuid, boolean)                          from public, anon;
revoke all on function public.request_scrim(uuid, uuid, text)                           from public, anon;
revoke all on function public.get_scrim_ladder(text, text, integer, integer)            from public, anon;
revoke all on function public.set_tournament_ladder_top(uuid, integer)                  from public, anon;
revoke all on function public.register_team(uuid, uuid)                                 from public, anon;

grant execute on function public.update_team(uuid, text, text, text)                    to authenticated;
grant execute on function public.set_team_member_role(uuid, uuid, text)                 to authenticated;
grant execute on function public.change_team_game(uuid, text)                           to authenticated;
grant execute on function public.delete_team(uuid)                                      to authenticated;
grant execute on function public.challenge_team(uuid, uuid, timestamptz, text, text)    to authenticated;
grant execute on function public.respond_challenge(uuid, boolean)                       to authenticated;
grant execute on function public.request_scrim(uuid, uuid, text)                        to authenticated;
grant execute on function public.get_scrim_ladder(text, text, integer, integer)         to authenticated;
grant execute on function public.set_tournament_ladder_top(uuid, integer)               to authenticated;
grant execute on function public.register_team(uuid, uuid)                              to authenticated;
