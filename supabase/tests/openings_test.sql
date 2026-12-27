-- Tests for 0044_team_openings.sql (recruiting). Own fixtures: ids …44NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (4400 + n)::text
$$;
create function t.mk(n integer, p_name text, p_teen boolean default false) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => case when p_teen then 15 else 25 end))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@openings.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;
create function t.team(k integer) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0002-0000000044' || lpad(k::text, 2, '0'))::uuid
$$;
-- Team k: captain is player 10k+1, members 10k+2 … 10k+size.
create function t.mkteam(k integer, p_game text, p_name text, p_tag text, p_size integer) returns void language plpgsql as $$
begin
  for i in 1..p_size loop
    perform t.mk(10 * k + i, lower(p_tag) || '_p' || i);
  end loop;
  insert into public.teams (id, game_id, name, tag, region, captain_id, servers)
  values (t.team(k), p_game, p_name, p_tag, 'india_south', t.u(10 * k + 1)::uuid,
          case when p_game = 'cs2' then array['mumbai','chennai'] else array['mumbai','singapore'] end);
  insert into public.team_members (team_id, profile_id, game_id, role, joined_at)
  select t.team(k), t.u(10 * k + i)::uuid, p_game, case when i = 1 then 'captain' else 'player' end,
         now() - make_interval(mins => 10 - i)
  from generate_series(1, p_size) i;
end $$;
create function t.cap(k integer) returns text language sql immutable as $$ select t.u(10 * k + 1) $$;
create function t.opening(k integer, p_role text) returns uuid language sql stable as $$
  select id from public.team_openings where team_id = t.team(k) and role = p_role order by created_at desc limit 1
$$;
create function t.app(p_who integer, k integer) returns uuid language sql stable as $$
  select id from public.team_applications where profile_id = t.u(p_who)::uuid and team_id = t.team(k)
  order by created_at desc limit 1
$$;
create function t.status(p_who integer, k integer) returns text language sql stable as $$
  select status from public.team_applications where profile_id = t.u(p_who)::uuid and team_id = t.team(k)
  order by created_at desc limit 1
$$;
create function t.listed(p_who text, p_stmt text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform t.set_who(p_who);
  execute p_stmt into v;
  perform t.set_who('super');
  return v;
end $$;

do $$
begin
  perform t.mk(1, 'aria');
  perform t.mk(2, 'ben');
  perform t.mk(3, 'cleo', true);   -- under 18
  perform t.mk(4, 'dex');          -- blocked by Apex's captain
  perform t.mk(5, 'eli');
  perform t.mk(6, 'fay');
  perform t.mk(7, 'gus', true);    -- under 18
  perform t.mk(8, 'hal');          -- Cleo's friend
  perform t.mkteam(1, 'valorant', 'Apex Unit', 'AXU', 3);
  perform t.mkteam(2, 'valorant', 'Bolt Squad', 'BLS', 5);
  perform t.mkteam(3, 'cs2', 'Crest Five', 'CRF', 5);
  perform t.mkteam(4, 'valorant', 'Dune Riders', 'DNR', 1);
  perform t.mkteam(5, 'valorant', 'Ember Gang', 'EMG', 1);
  perform t.mkteam(6, 'valorant', 'Flint Crew', 'FLC', 1);
  perform t.mkteam(7, 'valorant', 'Grove Six', 'GRS', 6);
  perform t.mkteam(8, 'valorant', 'Haze Five', 'HZF', 5);
  insert into public.blocks (blocker_id, blocked_id) values (t.cap(1)::uuid, t.u(4)::uuid);
  insert into public.friendships (requester_id, addressee_id, status) values (t.u(3)::uuid, t.u(8)::uuid, 'accepted');
  delete from public.gg_rate_events;
end $$;

-- ═══ Posting openings ═══════════════════════════════════════════════════════
do $$
declare
  cap text := t.cap(1);
begin
  perform t.expect_fail('a player who isn''t captain can''t post an opening', t.u(12),
    format($q$select public.post_team_opening(%L, 'duelist', 1, false, null)$q$, t.team(1)), '42501');
  perform t.expect_fail('a role from another game is refused', cap,
    format($q$select public.post_team_opening(%L, 'awper', 1, false, null)$q$, t.team(1)), '22023', 'Pick a role%');
  perform t.expect_fail('0 spots is refused', cap,
    format($q$select public.post_team_opening(%L, 'duelist', 0, false, null)$q$, t.team(1)), '22023');
  perform t.expect_ok('the captain posts 2 duelist spots', cap,
    format($q$select public.post_team_opening(%L, 'duelist', 2, true, '  Need   entry players,  Immortal+  ')$q$, t.team(1)));
  perform t.check('the opening is saved (spaces squeezed, mic on)',
    (select note = 'Need entry players, Immortal+' and mic and spots = 2 and status = 'open' and filled = 0
       and expires_at > now() + interval '13 days'
     from public.team_openings where id = t.opening(1, 'duelist')));
  perform t.expect_fail('more spots than the roster has room for is refused (3 + 2 listed, room 4)', cap,
    format($q$select public.post_team_opening(%L, 'any', 3, false, null)$q$, t.team(1)), '22023', 'You only have room for 2 more');
  perform t.expect_ok('a sub spot', cap, format($q$select public.post_team_opening(%L, 'sub', 1, false, null)$q$, t.team(1)));
  perform t.expect_ok('an any-role spot', cap, format($q$select public.post_team_opening(%L, 'any', 1, false, null)$q$, t.team(1)));
  perform t.expect_fail('a 4th open listing is refused', cap,
    format($q$select public.post_team_opening(%L, 'flex', 1, false, null)$q$, t.team(1)), '22023', 'You can have 3 open listings%');
  perform t.expect_fail('a note over 200 characters is refused', t.cap(4),
    format($q$select public.post_team_opening(%L, 'any', 1, false, %L)$q$, t.team(4), repeat('x', 201)), '22023');
  perform t.expect_ok('Dune posts an opening', t.cap(4), format($q$select public.post_team_opening(%L, 'controller', 1, false, null)$q$, t.team(4)));
  perform t.expect_ok('Ember posts an opening', t.cap(5), format($q$select public.post_team_opening(%L, 'any', 2, false, null)$q$, t.team(5)));
  perform t.expect_ok('Flint posts an opening', t.cap(6), format($q$select public.post_team_opening(%L, 'sentinel', 1, false, null)$q$, t.team(6)));
  perform t.expect_ok('Grove (6 players) posts its last spot', t.cap(7), format($q$select public.post_team_opening(%L, 'flex', 1, false, null)$q$, t.team(7)));
  perform t.expect_ok('Crest (CS2) posts an AWPer spot', t.cap(3), format($q$select public.post_team_opening(%L, 'awper', 1, false, null)$q$, t.team(3)));
  perform t.check('players can''t write openings directly',
    not has_table_privilege('authenticated', 'public.team_openings', 'insert')
    and not has_table_privilege('authenticated', 'public.team_applications', 'update')
    and not has_table_privilege('authenticated', 'public.free_agents', 'insert'));
end $$;

-- ═══ The board ══════════════════════════════════════════════════════════════
do $$
declare
  v jsonb;
begin
  v := t.listed(t.u(1), $q$select public.list_team_openings('valorant', null, null, 50)$q$);
  perform t.check('the VALORANT board lists the 7 live VALORANT openings (not the CS2 one)',
    jsonb_array_length(v) = 7 and not exists (select 1 from jsonb_array_elements(v) e where e -> 'team' ->> 'game_id' <> 'valorant'), v::text);
  perform t.check('each row has the team, members and spots left',
    exists (select 1 from jsonb_array_elements(v) e
            where e ->> 'id' = t.opening(1, 'duelist')::text and (e ->> 'members')::int = 3
              and (e ->> 'spots_left')::int = 2 and e -> 'team' ->> 'tag' = 'AXU' and e ->> 'my_status' is null));
  v := t.listed(t.u(1), $q$select public.list_team_openings('valorant', 'duelist', null, 50)$q$);
  perform t.check('the role filter keeps that role and any-role spots',
    (select count(*) from jsonb_array_elements(v) e where e ->> 'role' in ('duelist','any')) = jsonb_array_length(v)
    and jsonb_array_length(v) = 3, v::text);
  v := t.listed(t.u(4), $q$select public.list_team_openings('valorant', null, null, 50)$q$);
  perform t.check('a player blocked by the captain doesn''t see that team''s openings',
    not exists (select 1 from jsonb_array_elements(v) e where e -> 'team' ->> 'tag' = 'AXU') and jsonb_array_length(v) = 4);
  v := t.listed(t.u(1), $q$select public.list_team_openings('cs2', null, 'chennai', 50)$q$);
  perform t.check('the server filter matches the team''s servers', jsonb_array_length(v) = 1);
  v := t.listed(t.u(1), $q$select public.list_team_openings('cs2', null, 'frankfurt', 50)$q$);
  perform t.check('… and leaves out teams that don''t play there', jsonb_array_length(v) = 0);
  perform t.expect_fail('anon can''t read the board', 'anon', $q$select public.list_team_openings(null, null, null, 50)$q$, '42501');
end $$;

-- ═══ Applying ═══════════════════════════════════════════════════════════════
do $$
declare
  v_id text;
  v jsonb;
begin
  perform t.expect_ok('Aria applies for the duelist spot', t.u(1),
    format($q$select public.apply_to_opening(%L, 'Ascendant duelist, mic on, evenings')$q$, t.opening(1, 'duelist')));
  perform t.check('the captain gets a notification',
    exists (select 1 from public.notifications where recipient_id = t.cap(1)::uuid and type = 'team_invite'
              and title = 'Aria applied to Apex Unit' and body like 'For Duelist: "Ascendant duelist%'));
  v_id := t.val(t.u(1), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'any')));
  perform t.check('applying again to the same team returns the same application', v_id = t.app(1, 1)::text
    and (select count(*) from public.team_applications where profile_id = t.u(1)::uuid and team_id = t.team(1)) = 1);
  perform t.expect_fail('a Bolt player (VALORANT team) can''t apply to another VALORANT team', t.u(22),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'duelist')), '22023', 'You''re on [BLS] for VALORANT. Leave that team to apply.');
  perform t.expect_ok('a Crest player (CS2 team) can still apply to a VALORANT team', t.u(32),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'any')));
  perform t.expect_fail('a team member can''t apply to their own team', t.u(12),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'duelist')), '22023', 'You''re already on this team');
  perform t.expect_fail('a player the captain blocked can''t apply', t.u(4),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'duelist')), '42501');
  perform t.expect_ok('Ben applies to Apex', t.u(2), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'sub')));
  perform t.expect_ok('Eli applies to Apex', t.u(5), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'duelist')));
  perform t.expect_ok('Eli applies to Dune', t.u(5), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(4, 'controller')));
  perform t.expect_ok('Eli applies to Ember', t.u(5), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(5, 'any')));
  perform t.expect_fail('a 4th open application for the same game is refused', t.u(5),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(6, 'sentinel')), '22023', 'You have 3 applications open for VALORANT%');
  perform t.expect_ok('Aria also applies to Dune', t.u(1), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(4, 'controller')));

  v := t.listed(t.u(1), $q$select public.list_team_openings('valorant', null, null, 50)$q$);
  perform t.check('the board shows my application and the applicant count',
    exists (select 1 from jsonb_array_elements(v) e
            where e ->> 'id' = t.opening(1, 'duelist')::text and e ->> 'my_status' = 'pending' and (e ->> 'applicants')::int = 2));

  perform t.check('players see only their own applications',
    t.val(t.u(2), 'select count(*) from public.team_applications')::int = 1
    and t.val(t.u(12), 'select count(*) from public.team_applications')::int = 0);
  perform t.check('the captain sees the applications to their team',
    t.val(t.cap(1), 'select count(*) from public.team_applications')::int = 4);
  v := t.listed(t.cap(1), format($q$select public.list_team_applications(%L)$q$, t.team(1)));
  perform t.check('list_team_applications: 4 open, oldest first, with the role and the player',
    jsonb_array_length(v) = 4 and v -> 0 -> 'profile' ->> 'username' = 'aria' and v -> 0 ->> 'role' = 'duelist'
    and v -> 0 ->> 'message' like 'Ascendant%', v::text);
  perform t.expect_fail('a team member who isn''t captain can''t list applications', t.u(12),
    format($q$select public.list_team_applications(%L)$q$, t.team(1)), '42501');

  perform t.expect_fail('someone else can''t withdraw Ben''s application', t.u(1),
    format($q$select public.withdraw_team_application(%L)$q$, t.app(2, 1)), 'P0002');
end $$;

-- ═══ Answering ══════════════════════════════════════════════════════════════
do $$
declare
  cap text := t.cap(1);
begin
  perform t.expect_fail('only the captain answers', t.u(12),
    format($q$select public.respond_team_application(%L, true)$q$, t.app(1, 1)), '42501');
  perform t.expect_ok('the captain declines Eli', cap,
    format($q$select public.respond_team_application(%L, false)$q$, t.app(5, 1)));
  perform t.check('Eli''s application is declined and Eli is told',
    t.status(5, 1) = 'declined'
    and exists (select 1 from public.notifications where recipient_id = t.u(5)::uuid and title = 'Apex Unit went with other players this time'));
  perform t.expect_fail('Eli can''t apply for the same spot again', t.u(5),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(1, 'duelist')), '22023', 'Apex Unit already answered%');
  perform t.check('Eli''s board marks that listing declined, and Apex''s other listings open to him',
    exists (select 1 from jsonb_array_elements(t.listed(t.u(5), $q$select public.list_team_openings('valorant', null, null, 50)$q$)) e
            where e ->> 'id' = t.opening(1, 'duelist')::text and e ->> 'my_status' = 'declined')
    and exists (select 1 from jsonb_array_elements(t.listed(t.u(5), $q$select public.list_team_openings('valorant', null, null, 50)$q$)) e
            where e ->> 'id' = t.opening(1, 'any')::text and e ->> 'my_status' is null));

  -- Aria is invited by Flint, has a "Looking for a team" post, and applied to Apex and Dune.
  perform t.exec(t.cap(6), format($q$select public.invite_to_team(%L, %L)$q$, t.team(6), t.u(1)));
  perform t.exec(t.u(1), $q$select public.post_free_agent('valorant', array['duelist','flex'], array['mumbai'], true, 'Ascendant, evenings')$q$);
  perform t.expect_ok('the captain accepts Aria', cap, format($q$select public.respond_team_application(%L, true)$q$, t.app(1, 1)));
  perform t.check('Aria is on Apex as a player',
    (select role from public.team_members where team_id = t.team(1) and profile_id = t.u(1)::uuid) = 'player');
  perform t.check('the duelist spot counts 1 of 2 and stays open',
    (select filled = 1 and status = 'open' from public.team_openings where id = t.opening(1, 'duelist')));
  perform t.check('Aria''s other application (Dune) is cancelled', t.status(1, 4) = 'cancelled');
  perform t.check('Aria''s invite from Flint is cancelled',
    (select status from public.team_invites where team_id = t.team(6) and profile_id = t.u(1)::uuid) = 'cancelled');
  perform t.check('Aria''s "Looking for a team" post is closed',
    (select status from public.free_agents where profile_id = t.u(1)::uuid and game_id = 'valorant') = 'closed');
  perform t.check('Aria is told she''s in',
    exists (select 1 from public.notifications where recipient_id = t.u(1)::uuid and title = 'You''re in! Welcome to Apex Unit'));
  perform t.expect_ok('accepting twice is harmless', cap, format($q$select public.respond_team_application(%L, true)$q$, t.app(1, 1)));
  perform t.expect_fail('now on a team, Aria can''t apply to another VALORANT team', t.u(1),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(6, 'sentinel')), '22023', 'You''re on [AXU] for VALORANT%');
  perform t.expect_fail('… nor list herself for VALORANT', t.u(1),
    $q$select public.post_free_agent('valorant', array['duelist'], null, false, null)$q$, '22023', 'You''re on [AXU] for VALORANT%');

  perform t.expect_ok('the captain accepts Ben for the sub spot', cap, format($q$select public.respond_team_application(%L, true)$q$, t.app(2, 1)));
  perform t.check('Ben joins as a sub and the sub listing is filled',
    (select role from public.team_members where team_id = t.team(1) and profile_id = t.u(2)::uuid) = 'sub'
    and (select status = 'filled' and filled = 1 from public.team_openings where id = t.opening(1, 'sub')));

  -- The Crest (CS2) player applied for the any-role spot: CS2 team doesn't stop a VALORANT join.
  perform t.expect_ok('the captain accepts the Crest player for VALORANT', cap,
    format($q$select public.respond_team_application(%L, true)$q$, t.app(32, 1)));
  perform t.check('… who is now on a CS2 team and a VALORANT team',
    (select count(*) from public.team_members where profile_id = t.u(32)::uuid) = 2);
  perform t.check('Apex has 6 players and the any-role listing is filled',
    (select count(*) from public.team_members where team_id = t.team(1)) = 6
    and (select status from public.team_openings where id = t.opening(1, 'any')) = 'filled');
end $$;

-- ═══ Withdraw, close, bump, expiry ══════════════════════════════════════════
do $$
begin
  perform t.expect_ok('Eli withdraws from Ember', t.u(5), format($q$select public.withdraw_team_application(%L)$q$, t.app(5, 5)));
  perform t.check('… withdrawn', t.status(5, 5) = 'withdrawn');
  perform t.expect_ok('Eli applies to Flint now that a slot is free', t.u(5),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(6, 'sentinel')));

  perform t.expect_ok('Dune''s captain closes the listing', t.cap(4), format($q$select public.close_team_opening(%L)$q$, t.opening(4, 'controller')));
  perform t.check('the listing is closed and Eli''s application to it is cancelled and Eli is told',
    (select status from public.team_openings where id = t.opening(4, 'controller')) = 'closed'
    and t.status(5, 4) = 'cancelled'
    and exists (select 1 from public.notifications where recipient_id = t.u(5)::uuid and title = 'Dune Riders closed the listing you applied to'));
  perform t.expect_fail('a closed listing takes no applications', t.u(6),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(4, 'controller')), '22023', 'This listing has closed');

  perform t.expect_fail('bumping right after posting is refused', t.cap(6),
    format($q$select public.bump_team_opening(%L)$q$, t.opening(6, 'sentinel')), '22023', 'You can bump this again in 2_ hours');
  update public.team_openings set bumped_at = now() - interval '2 days' where id = t.opening(6, 'sentinel');
  perform t.expect_ok('a day later the captain bumps it', t.cap(6), format($q$select public.bump_team_opening(%L)$q$, t.opening(6, 'sentinel')));
  perform t.check('… back on top, 14 more days',
    (select bumped_at > now() - interval '1 minute' and expires_at > now() + interval '13 days' from public.team_openings where id = t.opening(6, 'sentinel')));

  update public.team_openings set expires_at = now() - interval '1 minute' where id = t.opening(5, 'any');
  perform t.check('an expired listing leaves the board',
    not exists (select 1 from jsonb_array_elements(t.listed(t.u(6), $q$select public.list_team_openings('valorant', null, null, 50)$q$)) e
                where e ->> 'id' = t.opening(5, 'any')::text));
  perform t.expect_fail('… and takes no applications', t.u(6),
    format($q$select public.apply_to_opening(%L, null)$q$, t.opening(5, 'any')), '22023', 'This listing has closed');
  perform t.expect_ok('… but the captain can bump it back', t.cap(5), format($q$select public.bump_team_opening(%L)$q$, t.opening(5, 'any')));
end $$;

-- ═══ A full roster ends listings ════════════════════════════════════════════
do $$
begin
  perform t.expect_ok('Fay applies to Grove', t.u(6), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(7, 'flex')));
  perform t.expect_ok('Hal applies to Grove too', t.u(8), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(7, 'flex')));
  perform t.exec(t.cap(7), format($q$select public.invite_to_team(%L, %L)$q$, t.team(7), t.u(6)));
  perform t.exec(t.u(6), format($q$select public.respond_team_invite(id, true) from public.team_invites where team_id = %L and profile_id = %L and status = 'pending'$q$, t.team(7), t.u(6)));
  perform t.check('Fay joined Grove by invite: Grove has 7',
    (select count(*) from public.team_members where team_id = t.team(7)) = 7);
  perform t.check('Grove''s listing is filled and Hal''s application cancelled, Hal told',
    (select status from public.team_openings where id = t.opening(7, 'flex')) = 'filled'
    and t.status(8, 7) = 'cancelled'
    and exists (select 1 from public.notifications where recipient_id = t.u(8)::uuid and title = 'Grove Six is full now'));
  perform t.check('Fay''s own application to Grove ended too', t.status(6, 7) = 'cancelled');
  perform t.expect_fail('a full team can''t post openings', t.cap(7),
    format($q$select public.post_team_opening(%L, 'any', 1, false, null)$q$, t.team(7)), '22023', 'Your roster is full%');
end $$;

-- ═══ Looking for a team ═════════════════════════════════════════════════════
do $$
declare
  v jsonb;
begin
  perform t.expect_fail('roles from another game are refused', t.u(5),
    $q$select public.post_free_agent('valorant', array['awper'], null, false, null)$q$, '22023', 'Pick roles%');
  perform t.expect_fail('4 roles are refused', t.u(5),
    $q$select public.post_free_agent('valorant', array['duelist','flex','sentinel','controller'], null, false, null)$q$, '22023', 'Pick 1 to 3 roles');
  perform t.expect_fail('servers from another game are refused', t.u(5),
    $q$select public.post_free_agent('valorant', array['flex'], array['chennai'], false, null)$q$, '22023', 'Pick servers%');
  perform t.expect_ok('Eli lists himself (duplicates dropped)', t.u(5),
    $q$select public.post_free_agent('valorant', array['Flex','duelist','flex'], array['mumbai','mumbai','singapore'], true, 'Diamond 2, mic')$q$);
  perform t.check('… roles and servers saved in order without repeats',
    (select roles = array['flex','duelist'] and servers = array['mumbai','singapore'] and status = 'open' and mic
     from public.free_agents where profile_id = t.u(5)::uuid and game_id = 'valorant'));
  perform t.expect_fail('a team member can''t list themselves for that game', t.u(22),
    $q$select public.post_free_agent('valorant', array['flex'], null, false, null)$q$, '22023', 'You''re on [BLS]%');
  perform t.expect_ok('Cleo (under 18) lists herself', t.u(3),
    $q$select public.post_free_agent('valorant', array['any'], null, false, null)$q$);

  v := t.listed(t.cap(2), $q$select public.list_free_agents('valorant', null, null, 50)$q$);
  perform t.check('an adult captain sees Eli but not Cleo (under 18, not friends)',
    exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'eli' and not (e ->> 'invited')::boolean)
    and not exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'cleo'), v::text);
  v := t.listed(t.u(8), $q$select public.list_free_agents('valorant', null, null, 50)$q$);
  perform t.check('Cleo''s friend sees her post', exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'cleo'));
  v := t.listed(t.u(7), $q$select public.list_free_agents('valorant', null, null, 50)$q$);
  perform t.check('another under-18 player sees her post', exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'cleo'));
  v := t.listed(t.u(3), $q$select public.list_free_agents('valorant', null, null, 50)$q$);
  perform t.check('Cleo sees her own post, marked as hers',
    exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'cleo' and (e ->> 'is_me')::boolean));
  v := t.listed(t.cap(2), $q$select public.list_free_agents('valorant', 'sentinel', null, 50)$q$);
  perform t.check('the role filter leaves out Eli (flex, duelist)', not exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'eli'));
  perform t.check('players can only read their own post directly',
    t.val(t.cap(2), 'select count(*) from public.free_agents')::int = 0
    and t.val(t.u(5), 'select count(*) from public.free_agents')::int = 1);

  perform t.exec(t.cap(5), format($q$select public.invite_to_team(%L, %L)$q$, t.team(5), t.u(5)));
  v := t.listed(t.cap(5), $q$select public.list_free_agents('valorant', null, null, 50)$q$);
  perform t.check('the inviting captain sees Eli as invited',
    exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'eli' and (e ->> 'invited')::boolean));
  perform t.exec(t.u(5), format($q$select public.respond_team_invite(id, true) from public.team_invites where team_id = %L and profile_id = %L and status = 'pending'$q$, t.team(5), t.u(5)));
  perform t.check('joining by invite closes Eli''s post and his Flint application',
    (select status from public.free_agents where profile_id = t.u(5)::uuid and game_id = 'valorant') = 'closed'
    and t.status(5, 6) = 'cancelled');
  v := t.listed(t.cap(2), $q$select public.list_free_agents('valorant', null, null, 50)$q$);
  perform t.check('… and he''s off the list', not exists (select 1 from jsonb_array_elements(v) e where e -> 'profile' ->> 'username' = 'eli'));

  perform t.expect_ok('Cleo closes her post', t.u(3), $q$select public.close_free_agent('valorant')$q$);
  perform t.check('… closed', (select status from public.free_agents where profile_id = t.u(3)::uuid) = 'closed');
  perform t.expect_ok('posting again reopens it', t.u(3), $q$select public.post_free_agent('valorant', array['sentinel'], null, false, null)$q$);
  perform t.check('… open, new role', (select status = 'open' and roles = array['sentinel'] from public.free_agents where profile_id = t.u(3)::uuid));
end $$;

-- ═══ Changing game ends listings ════════════════════════════════════════════
do $$
begin
  perform t.expect_ok('Hal applies to Flint', t.u(8), format($q$select public.apply_to_opening(%L, null)$q$, t.opening(6, 'sentinel')));
  perform t.expect_ok('Flint moves to CS2', t.cap(6), format($q$select public.change_team_game(%L, 'cs2')$q$, t.team(6)));
  perform t.check('Flint''s VALORANT listing closes and Hal''s application is cancelled',
    (select status from public.team_openings where id = t.opening(6, 'sentinel')) = 'closed' and t.status(8, 6) = 'cancelled');
end $$;

-- ═══ Challenges need 5 on both sides ════════════════════════════════════════
do $$
begin
  perform t.expect_fail('Bolt can''t challenge Dune (1 player)', t.cap(2),
    format($q$select public.challenge_team(%L, %L, now() + interval '1 day', 'bo1', null)$q$, t.team(2), t.team(4)),
    '22023', 'Dune Riders needs 5 players before it can take challenges');
  perform t.expect_ok('Bolt can challenge Haze (5 players)', t.cap(2),
    format($q$select public.challenge_team(%L, %L, now() + interval '1 day', 'bo1', null)$q$, t.team(2), t.team(8)));
  perform t.expect_fail('Dune (1 player) still can''t post a scrim', t.cap(4),
    format($q$select public.post_scrim(%L, now() + interval '1 day', 'bo1', null, null, null)$q$, t.team(4)), '22023', '%at least 5 players%');
end $$;

-- ═══ Grants ═════════════════════════════════════════════════════════════════
do $$
begin
  perform t.check('the recruiting helpers are closed to players',
    not has_function_privilege('authenticated', 'public.gg_game_roles(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.gg_recruit_note(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.handle_team_member_joined()', 'execute'));
  perform t.check('players can run the recruiting functions',
    has_function_privilege('authenticated', 'public.apply_to_opening(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'public.list_free_agents(text, text, text, integer)', 'execute')
    and not has_function_privilege('anon', 'public.apply_to_opening(uuid, text)', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'openings tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'openings tests failed: % of %', v_failed, v_total;
  end if;
end $$;
