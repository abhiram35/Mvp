-- ─────────────────────────────────────────────────────────────────────────────
-- 0044 – Recruiting: team openings, applications and "Looking for a team". Contract: docs/SCRIMS.md.
--
-- One team per game stays the rule (team_members_profile_game_key, 0014): a player on a team for a
-- game can't apply to, be invited to or list themselves for another team in that game until they
-- leave. Scrims still need 5 players (post / request / accept, 0014 and 0034).
--
--   • team_openings – the captain lists open spots: role, how many, mic, a note. At most 3 open per
--     team and never more spots than the roster has room for (7). An opening ends when its spots
--     are filled, the roster is full, the team changes game, the captain closes it, or 14 days pass
--     (bump_team_opening renews it, once a day).
--   • team_applications – a player applies to an opening (optional message); the captain accepts
--     (the player joins the team) or declines. At most 3 open applications per player per game.
--   • free_agents – "Looking for a team": one post per player per game (roles, servers, mic, a
--     note). Captains reach them with the existing invite_to_team. Posts by players under 18 are
--     listed only for their friends and other under-18 players.
--   • Joining a team (invite, application or creating one) closes that player's post for the game
--     and cancels their other applications and invites for it (trigger on team_members).
--   • challenge_team (0034) also refuses a target team with fewer than 5 players, which could
--     never accept.
--
-- Notifications reuse the 'team_invite' type, so the notification type rule is unchanged.
-- Additive: new tables and functions, a new body for challenge_team (same signature), two new
-- triggers. Requires 0001–0043. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Tables
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.team_openings (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  role        text not null default 'any' check (role ~ '^[a-z_]{2,20}$'),
  spots       smallint not null default 1 check (spots between 1 and 6),
  filled      smallint not null default 0 check (filled >= 0),
  mic         boolean not null default false,
  note        text check (note is null or char_length(note) <= 200),
  status      text not null default 'open' check (status in ('open','filled','closed')),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  bumped_at   timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  constraint team_openings_filled_le_spots check (filled <= spots)
);
create index if not exists team_openings_team_status_idx on public.team_openings (team_id, status);
create index if not exists team_openings_status_bumped_idx on public.team_openings (status, bumped_at desc);
create index if not exists team_openings_created_by_idx on public.team_openings (created_by);

create table if not exists public.team_applications (
  id          uuid primary key default gen_random_uuid(),
  opening_id  uuid not null references public.team_openings (id) on delete cascade,
  team_id     uuid not null references public.teams (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  message     text check (message is null or char_length(message) <= 200),
  status      text not null default 'pending'
                check (status in ('pending','accepted','declined','withdrawn','cancelled')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references public.profiles (id) on delete set null
);
-- One open application per player per team.
create unique index if not exists team_applications_one_pending_key
  on public.team_applications (team_id, profile_id) where status = 'pending';
create index if not exists team_applications_team_status_idx    on public.team_applications (team_id, status);
create index if not exists team_applications_opening_status_idx on public.team_applications (opening_id, status);
create index if not exists team_applications_profile_status_idx on public.team_applications (profile_id, status);
create index if not exists team_applications_decided_by_idx     on public.team_applications (decided_by);

create table if not exists public.free_agents (
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  game_id     text not null references public.games (id) on delete cascade,
  roles       text[] not null check (cardinality(roles) between 1 and 3),
  servers     text[] not null default '{}' check (cardinality(servers) <= 8),
  mic         boolean not null default false,
  note        text check (note is null or char_length(note) <= 200),
  status      text not null default 'open' check (status in ('open','closed')),
  created_at  timestamptz not null default now(),
  bumped_at   timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  primary key (profile_id, game_id)
);
create index if not exists free_agents_game_status_bumped_idx on public.free_agents (game_id, status, bumped_at desc);

-- Written only by the functions below. Lists come from list_team_openings / list_free_agents /
-- list_team_applications; direct reads: openings (public, like teams), your own applications and
-- the ones to teams you captain, your own "Looking for a team" posts.
alter table public.team_openings     enable row level security;
alter table public.team_applications enable row level security;
alter table public.free_agents       enable row level security;
revoke all on table public.team_openings, public.team_applications, public.free_agents from anon, authenticated;
grant select on table public.team_openings, public.team_applications, public.free_agents to authenticated;
grant all on table public.team_openings, public.team_applications, public.free_agents to service_role;

drop policy if exists team_openings_select on public.team_openings;
create policy team_openings_select on public.team_openings
  for select to authenticated using (true);

drop policy if exists team_applications_select on public.team_applications;
create policy team_applications_select on public.team_applications
  for select to authenticated
  using (
    profile_id = (select auth.uid())
    or exists (select 1 from public.teams t where t.id = team_applications.team_id and t.captain_id = (select auth.uid()))
  );

drop policy if exists free_agents_select_own on public.free_agents;
create policy free_agents_select_own on public.free_agents
  for select to authenticated using (profile_id = (select auth.uid()));

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Helpers (internal)
-- ═════════════════════════════════════════════════════════════════════════════

-- In-game roles a game's openings and posts can name (mirrors GAME_ROLES in the app). 'any' and
-- 'sub' are allowed for every game on top of these.
create or replace function public.gg_game_roles(p_game_id text)
returns text[]
language sql
immutable
set search_path = public
as $$
  select case p_game_id
    when 'valorant' then array['duelist','initiator','controller','sentinel','flex']
    when 'cs2'      then array['entry','awper','rifler','support','lurker','igl']
    else array[]::text[] end;
$$;

create or replace function public.gg_role_label(p_role text)
returns text
language sql
immutable
set search_path = public
as $$
  select case p_role
    when 'any' then 'any role' when 'sub' then 'a sub' when 'awper' then 'AWPer' when 'igl' then 'IGL'
    else initcap(replace(p_role, '_', ' ')) end;
$$;

-- Trim, squeeze spaces, cap at 200 characters (refused above), severe words masked. Null when empty.
create or replace function public.gg_recruit_note(p_text text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v text := nullif(btrim(regexp_replace(coalesce(p_text, ''), '[ \t]+', ' ', 'g')), '');
begin
  if v is null then
    return null;
  end if;
  if char_length(v) > 200 then
    raise exception 'Keep it to 200 characters' using errcode = '22023';
  end if;
  return public.gg_clean_text(v);
end;
$$;

-- An opening is live while open and not expired.
create or replace function public.gg_opening_live(p_status text, p_expires_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_status = 'open' and p_expires_at > now();
$$;

revoke all on function public.gg_game_roles(text)                    from public, anon, authenticated;
revoke all on function public.gg_role_label(text)                    from public, anon, authenticated;
revoke all on function public.gg_recruit_note(text)                  from public, anon, authenticated;
revoke all on function public.gg_opening_live(text, timestamptz)     from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Team openings (captain)
-- ═════════════════════════════════════════════════════════════════════════════

-- ── post_team_opening(team, role, spots, mic, note) → uuid ──────────────────
create or replace function public.post_team_opening(
  p_team_id  uuid,
  p_role     text,
  p_spots    integer,
  p_mic      boolean,
  p_note     text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_team   public.teams%rowtype;
  v_role   text := lower(btrim(coalesce(p_role, 'any')));
  v_room   integer;
  v_open   integer;
  v_listed integer;
  v_note   text;
  v_id     uuid;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can post openings' using errcode = '42501';
  end if;
  if not (v_role in ('any','sub') or v_role = any(public.gg_game_roles(v_team.game_id))) then
    raise exception 'Pick a role from the list' using errcode = '22023';
  end if;
  if p_spots is null or p_spots not between 1 and 6 then
    raise exception 'Choose 1 to 6 spots' using errcode = '22023';
  end if;
  v_room := 7 - (select count(*) from public.team_members where team_id = p_team_id)::integer;
  if v_room <= 0 then
    raise exception 'Your roster is full (7 players)' using errcode = '22023';
  end if;
  select count(*), coalesce(sum(spots - filled), 0) into v_open, v_listed
  from public.team_openings
  where team_id = p_team_id and public.gg_opening_live(status, expires_at);
  if v_open >= 3 then
    raise exception 'You can have 3 open listings. Close one first.' using errcode = '22023';
  end if;
  if v_listed + p_spots > v_room then
    raise exception '%', case when v_room - v_listed <= 0
                              then 'Your open listings already cover every free spot'
                              else format('You only have room for %s more', v_room - v_listed) end
      using errcode = '22023';
  end if;
  v_note := public.gg_recruit_note(p_note);
  perform public.gg_rate_check(me, 'team_opening', 10, 86400);

  insert into public.team_openings (team_id, role, spots, mic, note, created_by)
  values (p_team_id, v_role, p_spots, coalesce(p_mic, false), v_note, me)
  returning id into v_id;
  return v_id;
end;
$$;

-- ── close_team_opening(opening) → void ──────────────────────────────────────
-- Pending applications to it are cancelled and the players are told.
create or replace function public.close_team_opening(p_opening_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := public.gg_scrim_actor(true);
  v_op   public.team_openings%rowtype;
  v_team public.teams%rowtype;
  r      record;
begin
  select * into v_op from public.team_openings where id = p_opening_id;
  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  select * into v_team from public.teams where id = v_op.team_id for update;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can close listings' using errcode = '42501';
  end if;
  select * into v_op from public.team_openings where id = p_opening_id for update;
  if v_op.status <> 'open' then
    return; -- already ended
  end if;
  update public.team_openings set status = 'closed' where id = v_op.id;
  for r in
    update public.team_applications set status = 'cancelled', decided_at = now(), decided_by = me
     where opening_id = v_op.id and status = 'pending'
    returning profile_id
  loop
    perform public.gg_notify(
      r.profile_id, 'team_invite', v_team.name || ' closed the listing you applied to',
      'Other teams are still recruiting.', public.gg_route('/scrims', null), me,
      jsonb_build_object('team_id', v_team.id), false);
  end loop;
end;
$$;

-- ── bump_team_opening(opening) → void ───────────────────────────────────────
-- Back to the top of the board and another 14 days; once a day. Also reopens an expired one.
create or replace function public.bump_team_opening(p_opening_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := public.gg_scrim_actor();
  v_op   public.team_openings%rowtype;
  v_team public.teams%rowtype;
  v_wait integer;
begin
  select * into v_op from public.team_openings where id = p_opening_id;
  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  select * into v_team from public.teams where id = v_op.team_id for update;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can bump listings' using errcode = '42501';
  end if;
  select * into v_op from public.team_openings where id = p_opening_id for update;
  if v_op.status <> 'open' then
    raise exception 'This listing has ended. Post a new one.' using errcode = '22023';
  end if;
  if v_op.bumped_at > now() - interval '24 hours' and v_op.expires_at > now() then
    v_wait := greatest(1, ceil(extract(epoch from (v_op.bumped_at + interval '24 hours' - now())) / 3600))::integer;
    raise exception 'You can bump this again in % hour%', v_wait, case when v_wait = 1 then '' else 's' end
      using errcode = '22023';
  end if;
  update public.team_openings set bumped_at = now(), expires_at = now() + interval '14 days' where id = v_op.id;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Applications
-- ═════════════════════════════════════════════════════════════════════════════

-- ── apply_to_opening(opening, message) → uuid ───────────────────────────────
create or replace function public.apply_to_opening(p_opening_id uuid, p_message text)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor();
  v_op    public.team_openings%rowtype;
  v_team  public.teams%rowtype;
  v_game  text;
  v_on    text;
  v_msg   text;
  v_me    text;
  v_id    uuid;
begin
  select * into v_op from public.team_openings where id = p_opening_id;
  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  select * into v_team from public.teams where id = v_op.team_id for update;
  select * into v_op from public.team_openings where id = p_opening_id;
  select name into v_game from public.games where id = v_team.game_id;
  if not public.gg_opening_live(v_op.status, v_op.expires_at) then
    raise exception 'This listing has closed' using errcode = '22023';
  end if;
  if exists (select 1 from public.team_members where team_id = v_team.id and profile_id = me) then
    raise exception 'You''re already on this team' using errcode = '22023';
  end if;
  -- One team per game: leave the current one first.
  select t.tag into v_on from public.team_members tm join public.teams t on t.id = tm.team_id
   where tm.profile_id = me and tm.game_id = v_team.game_id;
  if v_on is not null then
    raise exception 'You''re on [%] for %. Leave that team to apply.', v_on, v_game using errcode = '22023';
  end if;
  if v_team.captain_id is not null and exists (
       select 1 from public.blocks
       where (blocker_id = me and blocked_id = v_team.captain_id)
          or (blocker_id = v_team.captain_id and blocked_id = me)) then
    raise exception 'You can''t apply to this team' using errcode = '42501';
  end if;
  if (select count(*) from public.team_members where team_id = v_team.id) >= 7 then
    raise exception 'This team is full' using errcode = '22023';
  end if;

  select id into v_id from public.team_applications
   where team_id = v_team.id and profile_id = me and status = 'pending';
  if v_id is not null then
    return v_id; -- already applied to this team
  end if;
  if exists (select 1 from public.team_applications
             where opening_id = v_op.id and profile_id = me and status = 'declined') then
    raise exception '% already answered your application for this spot', v_team.name using errcode = '22023';
  end if;
  if (select count(*) from public.team_applications a join public.teams t on t.id = a.team_id
      where a.profile_id = me and a.status = 'pending' and t.game_id = v_team.game_id) >= 3 then
    raise exception 'You have 3 applications open for %. Withdraw one first.', v_game using errcode = '22023';
  end if;
  v_msg := public.gg_recruit_note(p_message);
  perform public.gg_rate_check(me, 'team_apply', 20, 86400);

  begin
    insert into public.team_applications (opening_id, team_id, profile_id, message)
    values (v_op.id, v_team.id, me, v_msg)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.team_applications
     where team_id = v_team.id and profile_id = me and status = 'pending';
    return v_id;
  end;

  select display_name into v_me from public.profiles where id = me;
  perform public.gg_notify(
    v_team.captain_id, 'team_invite',
    coalesce(v_me, 'A player') || ' applied to ' || v_team.name,
    'For ' || public.gg_role_label(v_op.role) || coalesce(': "' || left(v_msg, 100) || '"', ''),
    public.gg_route('/teams/[id]', v_team.id), me,
    jsonb_build_object('team_id', v_team.id, 'application_id', v_id));
  return v_id;
end;
$$;

-- ── withdraw_team_application(application) → void ───────────────────────────
create or replace function public.withdraw_team_application(p_application_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := public.gg_scrim_actor(true);
  v_app  public.team_applications%rowtype;
begin
  select * into v_app from public.team_applications where id = p_application_id for update;
  if not found or v_app.profile_id <> me then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if v_app.status <> 'pending' then
    return; -- already answered or withdrawn
  end if;
  update public.team_applications set status = 'withdrawn', decided_at = now() where id = v_app.id;
end;
$$;

-- ── respond_team_application(application, accept) → void ───────────────────
-- Captain. Accept = the player joins the team (as a sub when the listing was for a sub).
create or replace function public.respond_team_application(p_application_id uuid, p_accept boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor(not coalesce(p_accept, false));
  v_app   public.team_applications%rowtype;
  v_team  public.teams%rowtype;
  v_op    public.team_openings%rowtype;
  v_game  text;
  v_name  text;
  r       record;
begin
  select * into v_app from public.team_applications where id = p_application_id;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  -- Lock the team first: accepts that fill the roster are serialised here.
  select * into v_team from public.teams where id = v_app.team_id for update;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can answer applications' using errcode = '42501';
  end if;
  select * into v_app from public.team_applications where id = p_application_id for update;
  if v_app.status = 'accepted' and coalesce(p_accept, false) then
    return; -- idempotent
  end if;
  if v_app.status <> 'pending' then
    raise exception 'This application is no longer open' using errcode = '22023';
  end if;
  select * into v_op from public.team_openings where id = v_app.opening_id for update;
  select name into v_game from public.games where id = v_team.game_id;

  if not coalesce(p_accept, false) then
    update public.team_applications set status = 'declined', decided_at = now(), decided_by = me where id = v_app.id;
    perform public.gg_notify(
      v_app.profile_id, 'team_invite', v_team.name || ' went with other players this time',
      'Plenty of teams are recruiting: keep looking.', public.gg_route('/scrims', null), me,
      jsonb_build_object('team_id', v_team.id), false);
    return;
  end if;

  select coalesce(display_name, 'This player') into v_name from public.profiles where id = v_app.profile_id;
  if exists (select 1 from public.team_members where profile_id = v_app.profile_id and game_id = v_team.game_id) then
    raise exception '% is already on a % team', v_name, v_game using errcode = '22023';
  end if;
  if (select count(*) from public.team_members where team_id = v_team.id) >= 7 then
    raise exception 'Your roster is full (7 players)' using errcode = '22023';
  end if;
  if exists (select 1 from public.blocks
             where (blocker_id = me and blocked_id = v_app.profile_id)
                or (blocker_id = v_app.profile_id and blocked_id = me)) then
    raise exception 'You can''t add this player' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles where id = v_app.profile_id and banned_until > now()) then
    raise exception '%''s account is paused right now', v_name using errcode = '22023';
  end if;

  -- Mark it accepted before the insert, so the join trigger leaves it alone.
  update public.team_applications set status = 'accepted', decided_at = now(), decided_by = me where id = v_app.id;
  begin
    insert into public.team_members (team_id, profile_id, game_id, role)
    values (v_team.id, v_app.profile_id, v_team.game_id, case when v_op.role = 'sub' then 'sub' else 'player' end);
  exception when unique_violation then
    raise exception '% is already on a % team', v_name, v_game using errcode = '22023';
  end;

  -- Count the spot; a fully filled listing ends and its other applicants are told.
  if v_op.status = 'open' then
    update public.team_openings
       set filled = least(spots, filled + 1),
           status = case when filled + 1 >= spots then 'filled' else status end
     where id = v_op.id
    returning * into v_op;
    if v_op.status = 'filled' then
      for r in
        update public.team_applications set status = 'cancelled', decided_at = now(), decided_by = me
         where opening_id = v_op.id and status = 'pending'
        returning profile_id
      loop
        perform public.gg_notify(
          r.profile_id, 'team_invite', v_team.name || ' filled the spot you applied for',
          'Other teams are still recruiting.', public.gg_route('/scrims', null), me,
          jsonb_build_object('team_id', v_team.id), false);
      end loop;
    end if;
  end if;

  perform public.gg_notify(
    v_app.profile_id, 'team_invite', 'You''re in! Welcome to ' || v_team.name,
    '[' || v_team.tag || '] · ' || coalesce(v_game, 'Scrims') || ' team',
    public.gg_route('/teams/[id]', v_team.id), me,
    jsonb_build_object('team_id', v_team.id));
  perform public.gg_notify_team(
    v_team.id, 'team_invite', v_name || ' joined ' || v_team.name, null,
    public.gg_route('/teams/[id]', v_team.id), v_app.profile_id,
    jsonb_build_object('team_id', v_team.id), false);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Looking for a team (free agents)
-- ═════════════════════════════════════════════════════════════════════════════

-- ── post_free_agent(game, roles, servers, mic, note) → void ─────────────────
-- One post per player per game; posting again edits it and moves it back to the top.
create or replace function public.post_free_agent(
  p_game_id  text,
  p_roles    text[],
  p_servers  text[],
  p_mic      boolean,
  p_note     text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_game   public.games%rowtype;
  v_on     text;
  v_roles  text[];
  v_srv    text[];
  v_bad    text;
  v_note   text;
begin
  select * into v_game from public.games where id = p_game_id;
  if not found then
    raise exception 'Game not found' using errcode = 'P0002';
  end if;
  if not v_game.scrims_enabled then
    raise exception 'Scrims aren''t available for % yet', v_game.name using errcode = '22023';
  end if;
  select t.tag into v_on from public.team_members tm join public.teams t on t.id = tm.team_id
   where tm.profile_id = me and tm.game_id = p_game_id;
  if v_on is not null then
    raise exception 'You''re on [%] for %. Leave that team to list yourself.', v_on, v_game.name using errcode = '22023';
  end if;

  select coalesce(array_agg(x order by pos), '{}') into v_roles
  from (select distinct on (lower(btrim(x))) lower(btrim(x)) as x, pos
        from unnest(coalesce(p_roles, '{}')) with ordinality as u(x, pos)
        order by lower(btrim(x)), pos) d;
  if cardinality(v_roles) not between 1 and 3 then
    raise exception 'Pick 1 to 3 roles' using errcode = '22023';
  end if;
  select x into v_bad from unnest(v_roles) x
   where not (x = 'any' or x = any(public.gg_game_roles(p_game_id))) limit 1;
  if v_bad is not null then
    raise exception 'Pick roles from the list' using errcode = '22023';
  end if;

  select coalesce(array_agg(x order by pos), '{}') into v_srv
  from (select distinct on (x) x, pos from unnest(coalesce(p_servers, '{}')) with ordinality as u(x, pos) order by x, pos) d;
  select x into v_bad from unnest(v_srv) x where not (x = any(public.gg_game_servers(p_game_id))) limit 1;
  if v_bad is not null or cardinality(v_srv) > 8 then
    raise exception 'Pick servers from the list' using errcode = '22023';
  end if;
  v_note := public.gg_recruit_note(p_note);
  perform public.gg_rate_check(me, 'free_agent', 10, 86400);

  insert into public.free_agents (profile_id, game_id, roles, servers, mic, note)
  values (me, p_game_id, v_roles, v_srv, coalesce(p_mic, false), v_note)
  on conflict (profile_id, game_id) do update
     set roles = excluded.roles, servers = excluded.servers, mic = excluded.mic, note = excluded.note,
         status = 'open', bumped_at = now(), expires_at = now() + interval '14 days';
end;
$$;

-- ── close_free_agent(game) → void ───────────────────────────────────────────
create or replace function public.close_free_agent(p_game_id text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := public.gg_scrim_actor(true);
begin
  update public.free_agents set status = 'closed' where profile_id = me and game_id = p_game_id;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Lists
-- ═════════════════════════════════════════════════════════════════════════════

-- ── list_team_openings(game?, role?, server?, limit) → jsonb array ──────────
-- Live openings, newest bump first, without teams whose captain and I have blocked each other.
-- spots_left never exceeds the room left on the roster. my_status: 'pending' (I applied to that team)
-- or 'declined' (the captain declined me for this listing), else null.
create or replace function public.list_team_openings(
  p_game_id  text    default null,
  p_role     text    default null,
  p_server   text    default null,
  p_limit    integer default 50
)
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
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.bumped_at desc)
    from (
      select o.id, o.role, o.spots, o.filled, o.mic, o.note, o.created_at, o.bumped_at, o.expires_at,
             least(o.spots - o.filled, 7 - m.n) as spots_left,
             m.n as members,
             jsonb_build_object('id', t.id, 'game_id', t.game_id, 'name', t.name, 'tag', t.tag,
                                'region', t.region, 'servers', t.servers, 'captain_id', t.captain_id) as team,
             (select count(*) from public.team_applications a where a.opening_id = o.id and a.status = 'pending') as applicants,
             coalesce(
               (select 'pending' from public.team_applications a
                 where a.team_id = t.id and a.profile_id = me and a.status = 'pending' limit 1),
               (select 'declined' from public.team_applications a
                 where a.opening_id = o.id and a.profile_id = me and a.status = 'declined' limit 1)) as my_status
      from public.team_openings o
      join public.teams t on t.id = o.team_id
      cross join lateral (select count(*)::integer as n from public.team_members tm where tm.team_id = t.id) m
      where public.gg_opening_live(o.status, o.expires_at)
        and m.n < 7
        and (p_game_id is null or t.game_id = p_game_id)
        and (p_role is null or o.role = p_role or o.role = 'any')
        and (p_server is null or cardinality(t.servers) = 0 or p_server = any(t.servers))
        and not exists (select 1 from public.blocks b
                        where (b.blocker_id = me and b.blocked_id = t.captain_id)
                           or (b.blocker_id = t.captain_id and b.blocked_id = me))
      order by o.bumped_at desc
      limit greatest(1, least(coalesce(p_limit, 50), 100))
    ) x), '[]'::jsonb);
end;
$$;

-- ── list_free_agents(game?, role?, server?, limit) → jsonb array ────────────
-- Open posts, newest first. Skips players I've blocked or who blocked me, paused accounts and
-- anyone already on a team for that game. Under-18s' posts: only for their friends and other
-- under-18s. invited: a team I captain has a pending invite out to them.
create or replace function public.list_free_agents(
  p_game_id  text    default null,
  p_role     text    default null,
  p_server   text    default null,
  p_limit    integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_teen boolean;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  v_teen := public.gg_age_band(me) = 'teen';
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.bumped_at desc)
    from (
      select f.game_id, f.roles, f.servers, f.mic, f.note, f.created_at, f.bumped_at, f.expires_at,
             (f.profile_id = me) as is_me,
             jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
                                'avatar_url', p.avatar_url, 'region', p.region) as profile,
             exists (select 1 from public.team_invites i join public.teams t on t.id = i.team_id
                     where i.profile_id = f.profile_id and i.status = 'pending'
                       and t.captain_id = me and t.game_id = f.game_id) as invited
      from public.free_agents f
      join public.profiles p on p.id = f.profile_id
      where f.status = 'open' and f.expires_at > now()
        and (p_game_id is null or f.game_id = p_game_id)
        and (p_role is null or p_role = any(f.roles) or 'any' = any(f.roles))
        and (p_server is null or cardinality(f.servers) = 0 or p_server = any(f.servers))
        and (p.banned_until is null or p.banned_until <= now() or f.profile_id = me)
        and not exists (select 1 from public.team_members tm where tm.profile_id = f.profile_id and tm.game_id = f.game_id)
        and not exists (select 1 from public.blocks b
                        where (b.blocker_id = me and b.blocked_id = f.profile_id)
                           or (b.blocker_id = f.profile_id and b.blocked_id = me))
        and (f.profile_id = me
             or public.gg_age_band(f.profile_id) is distinct from 'teen'
             or v_teen
             or public.gg_are_friends(me, f.profile_id))
      order by f.bumped_at desc
      limit greatest(1, least(coalesce(p_limit, 50), 100))
    ) x), '[]'::jsonb);
end;
$$;

-- ── list_team_applications(team) → jsonb array ──────────────────────────────
-- Captain only: open applications, oldest first, with the player and the listing's role.
create or replace function public.list_team_applications(p_team_id uuid)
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
  if not exists (select 1 from public.teams where id = p_team_id and captain_id = me) then
    raise exception 'Only the team captain can see applications' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.created_at)
    from (
      select a.id, a.opening_id, a.team_id, a.profile_id, a.message, a.status, a.created_at, o.role,
             jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
                                'avatar_url', p.avatar_url, 'region', p.region) as profile
      from public.team_applications a
      join public.team_openings o on o.id = a.opening_id
      join public.profiles p on p.id = a.profile_id
      where a.team_id = p_team_id and a.status = 'pending'
        and not exists (select 1 from public.blocks b
                        where (b.blocker_id = me and b.blocked_id = a.profile_id)
                           or (b.blocker_id = a.profile_id and b.blocked_id = me))
      order by a.created_at
      limit 100
    ) x), '[]'::jsonb);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Triggers
-- ═════════════════════════════════════════════════════════════════════════════

-- After someone joins a team (any path): their post for that game closes, their other applications
-- and invites for that game are cancelled; a team that reaches 7 ends its listings.
create or replace function public.handle_team_member_joined()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_team public.teams%rowtype;
  r      record;
begin
  update public.free_agents set status = 'closed'
   where profile_id = new.profile_id and game_id = new.game_id and status = 'open';
  update public.team_applications a set status = 'cancelled', decided_at = now()
   where a.profile_id = new.profile_id and a.status = 'pending'
     and exists (select 1 from public.teams t where t.id = a.team_id and t.game_id = new.game_id);
  update public.team_invites i set status = 'cancelled'
   where i.profile_id = new.profile_id and i.status = 'pending' and i.team_id <> new.team_id
     and exists (select 1 from public.teams t where t.id = i.team_id and t.game_id = new.game_id);

  if (select count(*) from public.team_members where team_id = new.team_id) >= 7 then
    select * into v_team from public.teams where id = new.team_id;
    update public.team_openings set status = 'filled' where team_id = new.team_id and status = 'open';
    for r in
      update public.team_applications set status = 'cancelled', decided_at = now()
       where team_id = new.team_id and status = 'pending'
      returning profile_id
    loop
      perform public.gg_notify(
        r.profile_id, 'team_invite', v_team.name || ' is full now',
        'Other teams are still recruiting.', public.gg_route('/scrims', null), null,
        jsonb_build_object('team_id', v_team.id), false);
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function public.handle_team_member_joined() from public, anon, authenticated;

drop trigger if exists team_members_joined_recruiting on public.team_members;
create trigger team_members_joined_recruiting
  after insert on public.team_members
  for each row execute function public.handle_team_member_joined();

-- A team that switches game: its listings and their applications end (roles and players were for
-- the old game).
create or replace function public.handle_team_game_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.game_id is distinct from old.game_id then
    update public.team_openings set status = 'closed' where team_id = new.id and status = 'open';
    update public.team_applications set status = 'cancelled', decided_at = now()
     where team_id = new.id and status = 'pending';
  end if;
  return null;
end;
$$;
revoke all on function public.handle_team_game_changed() from public, anon, authenticated;

drop trigger if exists teams_game_changed_recruiting on public.teams;
create trigger teams_game_changed_recruiting
  after update of game_id on public.teams
  for each row execute function public.handle_team_game_changed();

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. challenge_team: as 0034, plus the target must have 5 players (marked 0044)
-- ═════════════════════════════════════════════════════════════════════════════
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
  -- 0044: a team with fewer than 5 players could never accept.
  if (select count(*) from public.team_members where team_id = v_target.id) < 5 then
    raise exception '% needs 5 players before it can take challenges', v_target.name using errcode = '22023';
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 9. Grants
-- ═════════════════════════════════════════════════════════════════════════════
revoke all on function public.post_team_opening(uuid, text, integer, boolean, text)  from public, anon;
revoke all on function public.close_team_opening(uuid)                               from public, anon;
revoke all on function public.bump_team_opening(uuid)                                from public, anon;
revoke all on function public.apply_to_opening(uuid, text)                           from public, anon;
revoke all on function public.withdraw_team_application(uuid)                        from public, anon;
revoke all on function public.respond_team_application(uuid, boolean)                from public, anon;
revoke all on function public.post_free_agent(text, text[], text[], boolean, text)   from public, anon;
revoke all on function public.close_free_agent(text)                                 from public, anon;
revoke all on function public.list_team_openings(text, text, text, integer)          from public, anon;
revoke all on function public.list_free_agents(text, text, text, integer)            from public, anon;
revoke all on function public.list_team_applications(uuid)                           from public, anon;
revoke all on function public.challenge_team(uuid, uuid, timestamptz, text, text)    from public, anon;

grant execute on function public.post_team_opening(uuid, text, integer, boolean, text)  to authenticated;
grant execute on function public.close_team_opening(uuid)                               to authenticated;
grant execute on function public.bump_team_opening(uuid)                                to authenticated;
grant execute on function public.apply_to_opening(uuid, text)                           to authenticated;
grant execute on function public.withdraw_team_application(uuid)                        to authenticated;
grant execute on function public.respond_team_application(uuid, boolean)                to authenticated;
grant execute on function public.post_free_agent(text, text[], text[], boolean, text)   to authenticated;
grant execute on function public.close_free_agent(text)                                 to authenticated;
grant execute on function public.list_team_openings(text, text, text, integer)          to authenticated;
grant execute on function public.list_free_agents(text, text, text, integer)            to authenticated;
grant execute on function public.list_team_applications(uuid)                           to authenticated;
grant execute on function public.challenge_team(uuid, uuid, timestamptz, text, text)    to authenticated;
