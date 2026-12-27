-- Tests for 0034_team_admin_and_ladder.sql. Own fixtures: ids …12NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1200 + n)::text
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@ladder.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;
-- Team k (1..6): captain is player 10k+1, members 10k+2 … 10k+5. Team id …12k0 style uuid.
create function t.team(k integer) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0001-0000000012' || lpad(k::text, 2, '0'))::uuid
$$;
create function t.mkteam(k integer, p_game text, p_name text, p_tag text, p_region text default 'india_south', p_size integer default 5)
returns void language plpgsql as $$
begin
  for i in 1..p_size loop
    perform t.mk(10 * k + i, lower(p_tag) || '_p' || i);
  end loop;
  insert into public.teams (id, game_id, name, tag, region, captain_id)
  values (t.team(k), p_game, p_name, p_tag, p_region, t.u(10 * k + 1)::uuid);
  insert into public.team_members (team_id, profile_id, game_id, role, joined_at)
  select t.team(k), t.u(10 * k + i)::uuid, p_game, case when i = 1 then 'captain' else 'player' end,
         now() - make_interval(mins => 10 - i)
  from generate_series(1, p_size) i;
end $$;
create function t.cap(k integer) returns text language sql immutable as $$ select t.u(10 * k + 1) $$;
-- A finished scrim (host k1 vs opp k2), days ago.
create function t.played(k1 integer, k2 integer, hs integer, os integer, p_days integer default 1, p_game text default 'valorant')
returns void language sql as $$
  insert into public.scrims (game_id, host_team_id, opponent_team_id, region, scheduled_at, format, status, host_score, opp_score)
  values (p_game, t.team(k1), t.team(k2), 'india_south', now() - make_interval(days => p_days), 'bo1', 'completed', hs, os)
$$;

do $$
begin
  perform t.mkteam(1, 'valorant', 'Alpha Wolves', 'ALP');
  perform t.mkteam(2, 'valorant', 'Bravo Kings', 'BRV');
  perform t.mkteam(3, 'valorant', 'Charlie Six', 'CHR');
  perform t.mkteam(4, 'valorant', 'Delta North', 'DLT', 'india_north');
  perform t.mkteam(5, 'cs2', 'Echo Smoke', 'ECO');
  perform t.mkteam(6, 'valorant', 'Foxtrot Two', 'FOX', 'india_south', 4);  -- only 4 players
  perform t.mkteam(7, 'valorant', 'Golf Club', 'GLF');
  delete from public.gg_rate_events;
end $$;

-- ═══ Team admin ═════════════════════════════════════════════════════════════
do $$
declare
  cap text := t.cap(1);
  v_id uuid;
begin
  perform t.expect_fail('a player can''t edit the team', t.u(12),
    format($q$select public.update_team(%L, 'New Name', 'NEW', 'india_south')$q$, t.team(1)), '42501');
  perform t.expect_ok('the captain renames the team and changes the tag', cap,
    format($q$select public.update_team(%L, 'Alpha Pack', 'apx', 'india_south')$q$, t.team(1)));
  perform t.check('name and tag are saved (tag upper-cased)',
    (select name = 'Alpha Pack' and tag = 'APX' from public.teams where id = t.team(1)));
  perform t.expect_fail('a tag another team uses is refused', cap,
    format($q$select public.update_team(%L, 'Alpha Pack', 'BRV', 'india_south')$q$, t.team(1)), '22023', 'That tag is taken');

  perform t.expect_ok('the captain makes a player a sub', cap,
    format($q$select public.set_team_member_role(%L, %L, 'sub')$q$, t.team(1), t.u(15)));
  perform t.check('the role is saved',
    (select role = 'sub' from public.team_members where team_id = t.team(1) and profile_id = t.u(15)::uuid));
  perform t.expect_fail('the captain can''t change their own role', cap,
    format($q$select public.set_team_member_role(%L, %L, 'player')$q$, t.team(1), cap), '22023');
  perform t.expect_ok('the captain hands captaincy over', cap,
    format($q$select public.set_team_member_role(%L, %L, 'captain')$q$, t.team(1), t.u(12)));
  perform t.check('the new captain is captain and the old one is a player',
    (select captain_id = t.u(12)::uuid from public.teams where id = t.team(1))
    and (select role from public.team_members where team_id = t.team(1) and profile_id = cap::uuid) = 'player'
    and (select role from public.team_members where team_id = t.team(1) and profile_id = t.u(12)::uuid) = 'captain');
  perform t.check('the new captain is told',
    exists (select 1 from public.notifications where recipient_id = t.u(12)::uuid and title like 'You''re now captain of Alpha Pack'));
  perform t.expect_fail('the old captain can''t edit any more', cap,
    format($q$select public.update_team(%L, 'Alpha Back', 'APX', 'india_south')$q$, t.team(1)), '42501');
  -- Back to the original captain for the rest of the file.
  perform t.exec(t.u(12), format($q$select public.set_team_member_role(%L, %L, 'captain')$q$, t.team(1), cap));

  -- Change game.
  v_id := t.val(t.cap(3), format($q$select public.post_scrim(%L, now() + interval '2 days', 'bo1', null, null, null)$q$, t.team(3)))::uuid;
  perform t.expect_fail('changing game with an upcoming scrim is refused', t.cap(3),
    format($q$select public.change_team_game(%L, 'cs2')$q$, t.team(3)), '22023', 'Finish, cancel or answer%');
  perform t.exec(t.cap(3), format('select public.cancel_scrim(%L)', v_id));
  insert into public.team_members (team_id, profile_id, game_id, role) values (t.team(5), t.u(33)::uuid, 'cs2', 'player');
  perform t.expect_fail('changing game when a member is on a team for that game names them', t.cap(3),
    format($q$select public.change_team_game(%L, 'cs2')$q$, t.team(3)), '22023', '@chr_p3 already on a Counter-Strike 2 team');
  delete from public.team_members where team_id = t.team(5) and profile_id = t.u(33)::uuid;
  perform t.expect_ok('the captain moves the team to another game', t.cap(3),
    format($q$select public.change_team_game(%L, 'cs2')$q$, t.team(3)));
  perform t.check('the team and every member now play the new game',
    (select game_id = 'cs2' from public.teams where id = t.team(3))
    and not exists (select 1 from public.team_members where team_id = t.team(3) and game_id <> 'cs2'));
  perform t.exec(t.cap(3), format($q$select public.change_team_game(%L, 'valorant')$q$, t.team(3)));
  perform t.expect_fail('moving to a game without scrims is refused', t.cap(3),
    format($q$select public.change_team_game(%L, (select id from public.games where not scrims_enabled limit 1))$q$, t.team(3)), '22023');
end $$;

-- ═══ Challenges ═════════════════════════════════════════════════════════════
do $$
declare
  v_id uuid;
  v_id2 uuid;
  v_cid uuid;
begin
  delete from public.gg_rate_events;
  perform t.expect_fail('a team can''t challenge itself', t.cap(1),
    format($q$select public.challenge_team(%L, %L, now() + interval '1 day', 'bo3', null)$q$, t.team(1), t.team(1)), '22023');
  perform t.expect_fail('a team can''t challenge a team in another game', t.cap(1),
    format($q$select public.challenge_team(%L, %L, now() + interval '1 day', 'bo3', null)$q$, t.team(1), t.team(5)), '22023');
  perform t.expect_fail('a team under 5 players can''t challenge', t.cap(6),
    format($q$select public.challenge_team(%L, %L, now() + interval '1 day', 'bo3', null)$q$, t.team(6), t.team(1)), '22023');
  v_id := t.val(t.cap(1), format($q$select public.challenge_team(%L, %L, now() + interval '1 day', 'bo3', 'gg?')$q$, t.team(1), t.team(2)))::uuid;
  perform t.check('the challenge is an open scrim only for the challenged team',
    (select status = 'open' and challenged_team_id = t.team(2) and host_team_id = t.team(1) from public.scrims where id = v_id));
  perform t.check('the challenged captain is told',
    exists (select 1 from public.notifications where recipient_id = t.cap(2)::uuid and title like 'Alpha Pack [APX] challenged you'));
  perform t.expect_fail('the same challenge twice is refused', t.cap(1),
    format($q$select public.challenge_team(%L, %L, now() + interval '2 days', 'bo1', null)$q$, t.team(1), t.team(2)), '22023', 'You already challenged%');
  perform t.expect_fail('another team can''t request a challenge', t.cap(3),
    format('select public.request_scrim(%L, %L, null)', v_id, t.team(3)), '22023', 'This scrim is a challenge for another team');
  perform t.expect_fail('the challenged team is pointed to Accept', t.cap(2),
    format('select public.request_scrim(%L, %L, null)', v_id, t.team(2)), '22023', '%accept it instead');
  perform t.expect_fail('only the challenged captain can answer', t.u(22),
    format('select public.respond_challenge(%L, true)', v_id), '42501');
  perform t.expect_fail('the host can''t accept their own challenge', t.cap(1),
    format('select public.respond_challenge(%L, true)', v_id), '42501');
  v_cid := t.val(t.cap(2), format('select public.respond_challenge(%L, true)', v_id))::uuid;
  perform t.check('accepting books the scrim with a group chat for both rosters',
    (select status = 'booked' and opponent_team_id = t.team(2) and conversation_id = v_cid from public.scrims where id = v_id)
    and (select count(*) from public.conversation_members where conversation_id = v_cid) = 10
    and exists (select 1 from public.scrim_lobby where scrim_id = v_id));
  perform t.check('accepting again returns the same chat',
    t.val(t.cap(2), format('select public.respond_challenge(%L, true)', v_id))::uuid = v_cid);

  v_id2 := t.val(t.cap(3), format($q$select public.challenge_team(%L, %L, now() + interval '3 days', 'bo1', null)$q$, t.team(3), t.team(2)))::uuid;
  perform t.expect_ok('the challenged team can decline', t.cap(2), format('select public.respond_challenge(%L, false)', v_id2));
  perform t.check('a declined challenge is cancelled and the challenger is told',
    (select status = 'cancelled' from public.scrims where id = v_id2)
    and exists (select 1 from public.notifications where recipient_id = t.cap(3)::uuid and title = 'BRV declined your challenge'));

  -- A challenge to a team that is then deleted is cancelled, not turned into a public scrim.
  v_id2 := t.val(t.cap(3), format($q$select public.challenge_team(%L, %L, now() + interval '3 days', 'bo1', null)$q$, t.team(3), t.team(7)))::uuid;
  perform t.exec(t.cap(7), format('select public.delete_team(%L)', t.team(7)));
  perform t.check('deleting the challenged team cancels the challenge (it doesn''t become a public scrim)',
    (select status = 'cancelled' and challenged_team_id is null from public.scrims where id = v_id2)
    and exists (select 1 from public.notifications where recipient_id = t.cap(3)::uuid and title = 'Challenge cancelled: GLF disbanded'));
end $$;

-- ═══ Delete team ════════════════════════════════════════════════════════════
do $$
declare
  v_id uuid;
begin
  perform t.expect_fail('a player can''t delete the team', t.u(22), format('select public.delete_team(%L)', t.team(2)), '42501');
  -- Team 6 hosts an open scrim (inserted directly: it has only 4 players).
  insert into public.scrims (game_id, host_team_id, region, scheduled_at, format)
  values ('valorant', t.team(6), 'india_south', now() + interval '1 day', 'bo1') returning id into v_id;
  perform t.expect_ok('the captain deletes the team', t.cap(6), format('select public.delete_team(%L)', t.team(6)));
  perform t.check('the team and its roster are gone',
    not exists (select 1 from public.teams where id = t.team(6))
    and not exists (select 1 from public.team_members where team_id = t.team(6)));
  perform t.check('its open scrim is cancelled', (select status = 'cancelled' from public.scrims where id = v_id));
  perform t.check('members are told', exists (select 1 from public.notifications where recipient_id = t.u(62)::uuid and title = 'Foxtrot Two was deleted'));
end $$;

-- ═══ Ladder ═════════════════════════════════════════════════════════════════
do $$
begin
  delete from public.scrims where status = 'completed';
  -- ALP beats BRV 3 times (only 2 count) and CHR once; CHR beats BRV; BRV beats DLT; DLT no-shows once.
  perform t.played(1, 2, 1, 0, 1);
  perform t.played(2, 1, 0, 1, 2);
  perform t.played(1, 2, 1, 0, 3);
  perform t.played(1, 3, 1, 0, 4);
  perform t.played(3, 2, 1, 0, 5);
  perform t.played(2, 4, 1, 0, 6);
  perform t.played(1, 4, 1, 0, 40);            -- outside 30 days
  insert into public.scrims (game_id, host_team_id, opponent_team_id, region, scheduled_at, format, status, no_show_team_id)
  values ('valorant', t.team(3), t.team(4), 'india_south', now() - interval '2 days', 'bo1', 'no_show', t.team(4));

  perform t.expect_fail('the ladder needs a signed-in player', 'anon', $q$select * from public.get_scrim_ladder('valorant')$q$, '42501');
  perform t.exec(t.u(12), $q$create temp table if not exists ladder_out as select * from public.get_scrim_ladder('valorant')$q$);
  perform t.check('ALP is first: 3 counted wins (the 3rd win over BRV doesn''t count) = 9 points',
    (select team_id = t.team(1) and played = 3 and wins = 3 and points = 9 and eligible_rank = 1 and qualified
     from ladder_out where rank = 1));
  perform t.check('BRV: 1 win, 3 losses = 6 points, 4 counted',
    (select played = 4 and wins = 1 and losses = 3 and points = 6 from ladder_out where team_id = t.team(2)));
  perform t.check('CHR: 1 win 1 loss = 4 points; fewer than 3 matches is not eligible',
    (select points = 4 and eligible_rank is null and not qualified from ladder_out where team_id = t.team(3)));
  perform t.check('DLT: 1 loss, 1 no-show = 1 − 3 = −2 points, last',
    (select points = -2 and rank = 4 from ladder_out where team_id = t.team(4)));
  perform t.check('a game the team doesn''t play shows nobody from it',
    not exists (select 1 from ladder_out where team_id = t.team(5)));
  drop table ladder_out;

  perform t.check('the region filter works by area: any India region shows every India team (0035)',
    t.val(t.u(12), $q$select string_agg(tag, ',' order by rank) from public.get_scrim_ladder('valorant', 'india_north')$q$) = 'APX,BRV,CHR,DLT');
  perform t.check('another area shows none of them',
    t.val(t.u(12), $q$select count(*) from public.get_scrim_ladder('valorant', 'europe')$q$)::int = 0);
  perform t.check('all time includes the old result',
    t.val(t.u(12), $q$select played from public.get_scrim_ladder('valorant', null, null) where tag = 'APX'$q$)::int = 4);
end $$;

-- ═══ Ladder-only tournaments ════════════════════════════════════════════════
do $$
declare
  v_t uuid;
  org text := t.u(99);
begin
  delete from public.gg_rate_events;
  perform t.mk(99, 'ladder_org');
  insert into public.organisers (profile_id, org_name) values (org::uuid, 'Ladder Org');
  insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
  values (org::uuid, 'valorant', 'Ladder Cup', 4, now() + interval '2 days', now() + interval '3 days', 'https://twitch.tv/ladder')
  returning id into v_t;
  perform t.expect_fail('only the organiser can change who registers', t.cap(1),
    format('select public.set_tournament_ladder_top(%L, 4)', v_t), '42501');
  perform t.expect_fail('only top 4/8/16/32', org, format('select public.set_tournament_ladder_top(%L, 5)', v_t), '22023');
  perform t.expect_ok('the organiser limits registration to the top 4', org, format('select public.set_tournament_ladder_top(%L, 4)', v_t));
  perform t.expect_fail('a team outside the top 4 eligible teams can''t register', t.cap(3),
    format('select public.register_team(%L, %L)', v_t, t.team(3)), '22023', 'Only the top 4 teams%');
  perform t.expect_ok('a qualified team registers', t.cap(1), format('select public.register_team(%L, %L)', v_t, t.team(1)));
  -- (its booked challenge would block the next two checks first)
  perform t.exec(t.cap(1), format('select public.cancel_scrim(%L)',
    (select id from public.scrims where host_team_id = t.team(1) and status = 'booked' limit 1)));
  perform t.expect_fail('a registered team can''t change game', t.cap(1),
    format($q$select public.change_team_game(%L, 'cs2')$q$, t.team(1)), '22023', 'Withdraw from Ladder Cup first');
  perform t.expect_fail('a registered team can''t be deleted', t.cap(1),
    format('select public.delete_team(%L)', t.team(1)), '22023', 'Withdraw from Ladder Cup first');
  perform t.expect_ok('the organiser opens it to everyone again', org, format('select public.set_tournament_ladder_top(%L, null)', v_t));
  perform t.expect_ok('then any team can register', t.cap(3), format('select public.register_team(%L, %L)', v_t, t.team(3)));
end $$;

-- ═══ Areas (0035): India regions are one area ═══════════════════════════════
do $$
declare
  v_t uuid;
begin
  delete from public.gg_rate_events;
  insert into public.tournaments (organiser_id, game_id, name, region, max_teams, registration_closes_at, starts_at, stream_url)
  values (t.u(99)::uuid, 'valorant', 'India Cup', 'india_north', 8, now() + interval '2 days', now() + interval '3 days', 'https://twitch.tv/india')
  returning id into v_t;
  perform t.expect_ok('an India – South team can enter an India – North tournament', t.cap(2),
    format('select public.register_team(%L, %L)', v_t, t.team(2)));
  update public.teams set region = 'europe' where id = t.team(3);
  perform t.expect_fail('a team from another area can''t', t.cap(3),
    format('select public.register_team(%L, %L)', v_t, t.team(3)), '22023', 'This tournament is only for teams from India');
  perform t.check('gg_region_area groups India and leaves others alone',
    public.gg_region_area('india_west') = 'india' and public.gg_region_area('europe') = 'europe' and public.gg_region_area(null) is null);
end $$;

do $$
begin
  perform t.check('players can run the new functions',
    has_function_privilege('authenticated', 'public.get_scrim_ladder(text, text, integer, integer)', 'execute')
    and has_function_privilege('authenticated', 'public.challenge_team(uuid, uuid, timestamptz, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.delete_team(uuid)', 'execute'));
  perform t.check('signed-out visitors can''t',
    not has_function_privilege('anon', 'public.get_scrim_ladder(text, text, integer, integer)', 'execute')
    and not has_function_privilege('anon', 'public.delete_team(uuid)', 'execute'));
  perform t.check('the tournament and area helpers are closed to players',
    not has_function_privilege('authenticated', 'public.gg_team_active_tournament(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.gg_region_area(text)', 'execute'));
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'ladder tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'ladder tests failed: % of %', v_failed, v_total;
  end if;
end $$;
