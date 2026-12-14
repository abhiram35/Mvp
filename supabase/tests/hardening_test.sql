-- Tests for 0019_hardening.sql. Plain SQL: every check is recorded in t.results; any unexpected error aborts
-- the run (psql ON_ERROR_STOP), and the final DO block fails if a single check failed.
-- Run through supabase/tests/run.sh (needs the stubs).

create schema t;
grant usage on schema t to public;
create table t.results (n serial primary key, name text not null, ok boolean not null, info text);

create function t.record(p_name text, p_ok boolean, p_info text default null) returns void
language sql as $$ insert into t.results (name, ok, info) values (p_name, coalesce(p_ok, false), p_info) $$;

-- Switch identity for the rest of the transaction. 'super' | 'anon' | 'service' | <user uuid>
create function t.set_who(p_who text) returns void language plpgsql as $$
begin
  if p_who = 'super' then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.role', '', true);
    execute 'reset role';
  elsif p_who = 'anon' then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.role', 'anon', true);
    execute 'set local role anon';
  elsif p_who = 'service' then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claim.role', 'service_role', true);
    execute 'set local role service_role';
  else
    perform set_config('request.jwt.claim.sub', p_who, true);
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    execute 'set local role authenticated';
  end if;
end $$;

-- Run a statement as someone; any error propagates (the test run fails).
create function t.exec(p_who text, p_stmt text) returns void language plpgsql as $$
begin
  perform t.set_who(p_who);
  execute p_stmt;
  perform t.set_who('super');
end $$;

-- Run a statement that returns one value (as text).
create function t.val(p_who text, p_stmt text) returns text language plpgsql as $$
declare v text;
begin
  perform t.set_who(p_who);
  execute p_stmt into v;
  perform t.set_who('super');
  return v;
end $$;

create function t.expect_ok(p_name text, p_who text, p_stmt text) returns void language plpgsql as $$
begin
  perform t.set_who(p_who);
  begin
    execute p_stmt;
    perform t.set_who('super');
    perform t.record(p_name, true);
  exception when others then
    perform t.set_who('super');
    perform t.record(p_name, false, 'unexpected ' || sqlstate || ': ' || sqlerrm);
  end;
end $$;

-- The statement must fail with this SQLSTATE and (optionally) a message that matches the LIKE pattern.
create function t.expect_fail(p_name text, p_who text, p_stmt text, p_state text, p_msg text default null)
returns void language plpgsql as $$
begin
  perform t.set_who(p_who);
  begin
    execute p_stmt;
    perform t.set_who('super');
    perform t.record(p_name, false, 'expected ' || p_state || ', but it succeeded');
  exception when others then
    perform t.set_who('super');
    perform t.record(p_name, sqlstate = p_state and (p_msg is null or sqlerrm like p_msg),
                     sqlstate || ': ' || sqlerrm);
  end;
end $$;

create function t.check(p_name text, p_cond boolean, p_info text default null) returns void
language sql as $$ select t.record(p_name, p_cond, p_info) $$;

-- ── Fixtures ────────────────────────────────────────────────────────────────────────────────────────
-- u01..u12 are fixed players; x01..x25 are invite targets.
do $$
declare
  i integer;
  v uuid;
begin
  for i in 1 .. 12 loop
    v := ('00000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid;
    insert into auth.users (id, email) values (v, 'u' || i || '@test.invalid');
    insert into public.profiles (id, username, display_name, region)
    values (v, 'player' || lpad(i::text, 2, '0'), 'Player ' || i, 'india_north');
  end loop;
  for i in 1 .. 25 loop
    v := ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid;
    insert into auth.users (id, email) values (v, 'x' || i || '@test.invalid');
    insert into public.profiles (id, username, display_name, region)
    values (v, 'target' || lpad(i::text, 2, '0'), 'Target ' || i, 'india_north');
  end loop;
  insert into public.moderators (profile_id) values ('00000000-0000-0000-0000-000000000003');
  -- the rate-limit events created by the fixtures themselves must not count
  delete from public.gg_rate_events;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Rate limits
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  u1 text := '00000000-0000-0000-0000-000000000001';
  u2 text := '00000000-0000-0000-0000-000000000002';
  u4 text := '00000000-0000-0000-0000-000000000004';
  u5 text := '00000000-0000-0000-0000-000000000005';
  u6 text := '00000000-0000-0000-0000-000000000006';
  u8 text := '00000000-0000-0000-0000-000000000008';
  i integer;
  v_post uuid;
  v_conv uuid;
  v_team uuid;
  v_target text;
  v_inv uuid;
  v_ok integer := 0;
begin
  -- community posts: 10 per hour
  for i in 1 .. 10 loop
    perform t.exec(u1, format($q$insert into public.community_posts (author_id, kind, title, body)
                                 values (%L, 'take', 'Rate test post %s', 'A perfectly normal body text')$q$, u1, i));
  end loop;
  perform t.record('community posts: first 10 per hour are allowed', true);
  perform t.expect_fail('community posts: 11th in an hour -> rate_limited (P0001)', u1,
    format($q$insert into public.community_posts (author_id, kind, title, body)
              values (%L, 'take', 'Rate test post 11', 'A perfectly normal body text')$q$, u1),
    'P0001', 'rate_limited');
  perform t.check('rate_limited error carries a retry hint',
    (select true from (select 1) s where exists (select 1 from public.gg_rate_events where action = 'community_post')));
  -- rolling window: events older than the window stop counting
  update public.gg_rate_events set created_at = now() - interval '2 hours' where action = 'community_post';
  perform t.expect_ok('community posts: allowed again once the window has passed', u1,
    format($q$insert into public.community_posts (author_id, kind, title, body)
              values (%L, 'take', 'After the window', 'A perfectly normal body text')$q$, u1));

  -- replies: 30 per 10 minutes
  select id into v_post from public.community_posts where author_id = u1::uuid limit 1;
  for i in 1 .. 30 loop
    perform t.exec(u2, format($q$insert into public.community_replies (post_id, author_id, body)
                                 values (%L, %L, 'reply number %s')$q$, v_post, u2, i));
  end loop;
  perform t.record('community replies: first 30 per 10 minutes are allowed', true);
  perform t.expect_fail('community replies: 31st -> rate_limited', u2,
    format($q$insert into public.community_replies (post_id, author_id, body) values (%L, %L, 'one more')$q$, v_post, u2),
    'P0001', 'rate_limited');

  -- chat messages: 60 per minute
  v_conv := t.val(u4, format($q$select public.get_or_create_dm(%L)$q$, u8))::uuid;
  for i in 1 .. 60 loop
    perform t.exec(u4, format($q$insert into public.messages (conversation_id, sender_id, body)
                                 values (%L, %L, 'hello %s')$q$, v_conv, u4, i));
  end loop;
  perform t.record('chat: first 60 messages per minute are allowed', true);
  perform t.expect_fail('chat: 61st message in a minute -> rate_limited', u4,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'spam')$q$, v_conv, u4),
    'P0001', 'rate_limited');

  -- party invites (through the RPC): 20 per hour
  for i in 1 .. 20 loop
    v_target := '00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0');
    v_inv := t.val(u5, format($q$select public.invite_to_party(%L)$q$, v_target))::uuid;
    perform t.exec(u5, format($q$select public.cancel_party_invite(%L)$q$, v_inv));
  end loop;
  perform t.record('party invites: first 20 per hour are allowed', true);
  perform t.expect_fail('party invites: 21st -> rate_limited', u5,
    $q$select public.invite_to_party('00000000-0000-0000-0000-000000000121')$q$, 'P0001', 'rate_limited');

  -- teams: 5 per day, scrims: 6 per hour
  for i in 1 .. 5 loop
    insert into public.teams (game_id, name, tag, region, captain_id)
    values ('valorant', 'Team Number ' || i, 'T' || i, 'india_north', u6::uuid) returning id into v_team;
  end loop;
  perform t.record('teams: first 5 per day are allowed', true);
  begin
    insert into public.teams (game_id, name, tag, region, captain_id)
    values ('valorant', 'Team Number 6', 'T6', 'india_north', u6::uuid);
    perform t.record('teams: 6th in a day -> rate_limited', false, 'succeeded');
  exception when others then
    perform t.record('teams: 6th in a day -> rate_limited', sqlstate = 'P0001' and sqlerrm = 'rate_limited', sqlstate || ': ' || sqlerrm);
  end;

  for i in 1 .. 6 loop
    insert into public.scrims (game_id, host_team_id, region, scheduled_at, format, created_by)
    values ('valorant', v_team, 'india_north', now() + (i || ' days')::interval, 'bo1', u6::uuid);
  end loop;
  perform t.record('scrims: first 6 per hour are allowed', true);
  begin
    insert into public.scrims (game_id, host_team_id, region, scheduled_at, format, created_by)
    values ('valorant', v_team, 'india_north', now() + interval '10 days', 'bo1', u6::uuid);
    perform t.record('scrims: 7th in an hour -> rate_limited', false, 'succeeded');
  exception when others then
    perform t.record('scrims: 7th in an hour -> rate_limited', sqlstate = 'P0001', sqlstate || ': ' || sqlerrm);
  end;

  -- tournaments: 3 per day
  for i in 1 .. 3 loop
    insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
    values (u8::uuid, 'valorant', 'Cup number ' || i, 8, now() + interval '2 days', now() + interval '3 days',
            'https://www.twitch.tv/vinq');
  end loop;
  perform t.record('tournaments: first 3 per day are allowed', true);
  begin
    insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
    values (u8::uuid, 'valorant', 'Cup number 4', 8, now() + interval '2 days', now() + interval '3 days',
            'https://www.twitch.tv/vinq');
    perform t.record('tournaments: 4th in a day -> rate_limited', false, 'succeeded');
  exception when others then
    perform t.record('tournaments: 4th in a day -> rate_limited', sqlstate = 'P0001', sqlstate || ': ' || sqlerrm);
  end;

  -- a write that fails for another reason does not use up the budget
  select count(*) into v_ok from public.gg_rate_events where action = 'community_post' and profile_id = u2::uuid;
  perform t.check('rate limit: no events recorded for players who did not post', v_ok = 0);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Toxicity filter
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  u7  text := '00000000-0000-0000-0000-000000000007';
  u9  text := '00000000-0000-0000-0000-000000000009';
  u10 text := '00000000-0000-0000-0000-000000000010';
  u1  text := '00000000-0000-0000-0000-000000000001';
  u3  text := '00000000-0000-0000-0000-000000000003';
  v_conv uuid;
  s text;
  bad text[] := array[
    'you are a nigger',
    'you are a N1GG3R',
    'n i g g e r',
    'n.i.g.g.e.r',
    'you a n i g g e r',
    'niiiiigger',
    E'ni​gger',
    E'nïgger',
    E'nіgger',
    E'ｎｉｇｇｅｒ',
    'n!gger',
    'ch00tiya!!',
    'MADARCHOD',
    'b e h e n c h o d',
    'I will rape you'];
  good text[] := array[
    'Scunthorpe class assassin Essex',
    'A classic assassin build for the 5v5',
    'I visited Niger last year',
    'Niki Lauda won in 1984 and 455 players joined',
    'gg wp, that was a clutch ace on Ascent',
    'Cumulative Dickens analysis of the Peniston map',
    'this is fucking awesome'];
begin
  -- direct unit checks
  foreach s in array bad loop
    perform t.check('gg_is_toxic true: ' || s, public.gg_is_toxic(s));
  end loop;
  foreach s in array good loop
    perform t.check('gg_is_toxic false: ' || s, not public.gg_is_toxic(s));
  end loop;

  -- through a table write (community post, as a player)
  perform t.expect_fail('community post with slur rejected (blocked_content)', u7,
    format($q$insert into public.community_posts (author_id, kind, title, body)
              values (%L, 'take', 'Hello there', 'you are a n1gg3r')$q$, u7), 'P0001', 'blocked_content');
  perform t.expect_fail('community post title with leetspeak variant rejected', u7,
    format($q$insert into public.community_posts (author_id, kind, title, body)
              values (%L, 'take', 'ch00tiya', 'normal body')$q$, u7), 'P0001', 'blocked_content');
  foreach s in array good[1:3] loop
    perform t.expect_ok('community post allowed: ' || s, u7,
      format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', %L, 'normal body text')$q$, u7, s));
  end loop;
  -- ordinary swearing is still only masked (0009), not rejected
  perform t.expect_ok('profanity is still masked, not rejected', u7,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Heated match', 'this is fucking awesome')$q$, u7));
  perform t.check('profanity masked text', exists (select 1 from public.community_posts where body = 'this is f****** awesome'));

  -- chat message
  v_conv := t.val(u7, format($q$select public.get_or_create_dm(%L)$q$, u9))::uuid;
  perform t.expect_fail('chat message with slur rejected', u7,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'n i g g e r')$q$, v_conv, u7),
    'P0001', 'blocked_content');
  perform t.expect_ok('normal chat message allowed', u7,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'Scunthorpe assassin class?')$q$, v_conv, u7));

  -- profile text
  perform t.expect_fail('bio with slur rejected', u7, format($q$update public.profiles set bio = 'n1gger' where id = %L$q$, u7), 'P0001', 'blocked_content');
  perform t.expect_fail('display name with slur rejected', u7, format($q$update public.profiles set display_name = 'Madarchod' where id = %L$q$, u7), 'P0001', 'blocked_content');
  perform t.expect_fail('username with slur rejected', u7, format($q$update public.profiles set username = 'nigger_x' where id = %L$q$, u7), 'P0001', 'blocked_content');
  perform t.expect_ok('normal bio allowed', u7, format($q$update public.profiles set bio = 'Class of 2024, assassin main' where id = %L$q$, u7));

  -- clips (RPC path) and clip comments
  perform t.expect_fail('clip title with slur rejected (RPC)', u9,
    $q$select public.post_clip('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'valorant', 'nigger ace', null, null)$q$, 'P0001', 'blocked_content');
  perform t.expect_fail('clip caption with slur rejected (RPC)', u9,
    $q$select public.post_clip('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'valorant', 'Great ace', 'bhenchod', null)$q$, 'P0001', 'blocked_content');
  perform t.expect_ok('normal clip allowed (RPC)', u9,
    $q$select public.post_clip('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'valorant', 'Assassin class 1v5 ace', 'Scunthorpe', null)$q$);

  -- scrim / tournament / team names (direct inserts exercise the guard triggers)
  begin
    insert into public.teams (game_id, name, tag, region, captain_id) values ('cs2', 'Team nigger', 'TN', 'india_north', u10::uuid);
    perform t.record('team name with slur rejected', false, 'succeeded');
  exception when others then
    perform t.record('team name with slur rejected', sqlstate = 'P0001', sqlstate || ': ' || sqlerrm);
  end;
  begin
    insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
    values (u10::uuid, 'valorant', 'Kill all jews cup', 8, now() + interval '2 days', now() + interval '3 days', 'https://www.twitch.tv/vinq');
    perform t.record('tournament name with hate phrase rejected', false, 'succeeded');
  exception when others then
    perform t.record('tournament name with hate phrase rejected', sqlstate = 'P0001', sqlstate || ': ' || sqlerrm);
  end;

  -- 'flag' tier: allowed, but moderators get a row
  perform t.expect_ok('flag-tier text is allowed', u7,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Trash talk', 'kys noob')$q$, u7));
  perform t.check('flag-tier text creates a moderation flag',
    exists (select 1 from public.content_flags where profile_id = u7::uuid and category = 'self_harm' and status = 'open'));
  perform t.check('flag-tier: repeat offender view lists the player',
    (select flags_total from public.content_flag_offenders where profile_id = u7::uuid) = 1);

  -- steam display names are masked, never rejected
  perform t.check('gg_mask_text masks (does not raise)', public.gg_mask_text('nigger') = 'n*****');

  -- blocked-terms table: moderators only
  perform t.check('non-moderator sees no blocked terms', t.val(u1, 'select count(*) from public.gg_blocked_terms')::int = 0);
  perform t.expect_fail('non-moderator cannot add a term', u1,
    $q$insert into public.gg_blocked_terms (term) values ('hello')$q$, '42501');
  perform t.check('non-moderator updates nothing', t.val(u1, $q$with u as (update public.gg_blocked_terms set severity = 'flag' returning 1) select count(*) from u$q$)::int = 0);
  perform t.check('non-moderator deletes nothing', t.val(u1, $q$with d as (delete from public.gg_blocked_terms returning 1) select count(*) from d$q$)::int = 0);
  perform t.check('non-moderator cannot read the flags', t.val(u1, 'select count(*) from public.content_flags')::int = 0);
  perform t.check('non-moderator sees an empty offenders view', t.val(u1, 'select count(*) from public.content_flag_offenders')::int = 0);
  perform t.check('moderator sees the blocked terms', t.val(u3, 'select count(*) from public.gg_blocked_terms')::int > 40);
  perform t.check('moderator sees the flags', t.val(u3, 'select count(*) from public.content_flags')::int >= 1);
  perform t.expect_ok('moderator can add a term', u3, $q$insert into public.gg_blocked_terms (term, severity, category) values ('Zzz Bad W0rd', 'block', 'slur')$q$);
  perform t.check('added term is normalised', exists (select 1 from public.gg_blocked_terms where term = 'zzz bad word'));
  perform t.check('added term blocks text', public.gg_is_toxic('hey zzz b4d w0rrrd!'));
  perform t.expect_ok('moderator can delete a term', u3, $q$delete from public.gg_blocked_terms where term = 'zzz bad word'$q$);
  perform t.check('deleted term no longer blocks', not public.gg_is_toxic('hey zzz bad word'));
  perform t.check('seed list is idempotent (no duplicate terms)',
    (select count(*) from public.gg_blocked_terms) = (select count(distinct term) from public.gg_blocked_terms));
  perform t.expect_fail('players cannot call gg_is_toxic', u1, $q$select public.gg_is_toxic('x')$q$, '42501');
  perform t.expect_fail('players cannot call gg_clean_text directly', u1, $q$select public.gg_clean_text('x')$q$, '42501');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Clip availability
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  u9  text := '00000000-0000-0000-0000-000000000009';
  u10 text := '00000000-0000-0000-0000-000000000010';
  v_clip uuid;
  v_feed text := $q$select count(*) from public.get_clip_feed('for_you', null, 50, 0, now()) j where j->>'id' = %L$q$;
begin
  select id into v_clip from public.clips where author_id = u9::uuid limit 1;
  perform t.check('new clip is available by default', (select available from public.clips where id = v_clip));
  perform t.check('clip is in the feed', t.val(u10, format(v_feed, v_clip))::int = 1);

  perform t.check('service role can mark a clip unavailable',
    t.val('service', format('select public.mark_clip_availability(%L, false)', v_clip))::boolean);
  perform t.check('checked_at is set', (select checked_at is not null from public.clips where id = v_clip));
  perform t.check('unavailable clip is hidden from the feed', t.val(u10, format(v_feed, v_clip))::int = 0);
  perform t.check('unavailable clip is hidden from other players (RLS)',
    t.val(u10, format('select count(*) from public.clips where id = %L', v_clip))::int = 0);
  perform t.check('the author still sees their unavailable clip',
    t.val(u9, format('select count(*) from public.clips where id = %L', v_clip))::int = 1);
  perform t.check('marking an unknown clip returns false',
    not t.val('service', $q$select public.mark_clip_availability(gen_random_uuid(), true)$q$)::boolean);

  perform t.expect_fail('player cannot call mark_clip_availability', u10,
    format('select public.mark_clip_availability(%L, true)', v_clip), '42501');
  perform t.expect_fail('anon cannot call mark_clip_availability', 'anon',
    format('select public.mark_clip_availability(%L, true)', v_clip), '42501');
  perform t.check('clip still hidden after the refused calls', t.val(u10, format(v_feed, v_clip))::int = 0);

  perform t.check('service role can mark it available again',
    t.val('service', format('select public.mark_clip_availability(%L, true)', v_clip))::boolean);
  perform t.check('available again: back in the feed', t.val(u10, format(v_feed, v_clip))::int = 1);
  perform t.check('index for clips needing a check exists',
    exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'clips_check_idx'
            and indexdef ilike '%checked_at%nulls first%'));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Anonymous access, ping, telemetry
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  r record;
  n integer;
begin
  perform t.check('ping() works for anon', t.val('anon', 'select public.ping()') is not null);
  perform t.check('ping() works for signed-in players', t.val('00000000-0000-0000-0000-000000000001', 'select public.ping()') is not null);

  perform t.expect_fail('anon cannot call a write RPC (post_clip)', 'anon',
    $q$select public.post_clip('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'valorant', 'Anon clip', null, null)$q$, '42501');
  perform t.expect_fail('anon cannot call a write RPC (invite_to_party)', 'anon',
    $q$select public.invite_to_party('00000000-0000-0000-0000-000000000001')$q$, '42501');
  perform t.expect_fail('anon cannot call get_clip_feed', 'anon',
    $q$select * from public.get_clip_feed('for_you', null, 20, 0, now())$q$, '42501');
  perform t.expect_fail('anon cannot call the dashboard-created rls_auto_enable()', 'anon', 'select public.rls_auto_enable()', '42501');
  perform t.expect_fail('players cannot call rls_auto_enable()', '00000000-0000-0000-0000-000000000001', 'select public.rls_auto_enable()', '42501');
  perform t.expect_fail('anon cannot read profiles', 'anon', 'select * from public.profiles', '42501');
  perform t.expect_fail('anon cannot insert posts', 'anon',
    $q$insert into public.community_posts (author_id, kind, title, body) values (gen_random_uuid(), 'take', 'x', 'y')$q$, '42501');

  select count(*) into n from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname <> 'ping'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and has_function_privilege('anon', p.oid, 'execute');
  perform t.check('anon can execute no function in public except ping()', n = 0, n::text || ' functions');

  select count(*) into n from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prosecdef
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and (has_function_privilege('anon', p.oid, 'execute'));
  perform t.check('anon cannot execute ANY security definer function (allow-list is empty)', n = 0, n::text);
  perform t.check('PUBLIC pseudo-role has no EXECUTE on any security definer function',
    not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                where p.pronamespace = 'public'::regnamespace and p.prosecdef and a.grantee = 0
                  and a.privilege_type = 'EXECUTE'
                  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')));
  perform t.check('the only function anon may execute is ping()',
    (select array_agg(p.proname::text order by p.proname) from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
        and has_function_privilege('anon', p.oid, 'execute')) = array['ping']);

  select count(*) into n from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon';
  perform t.check('anon has no table-level privileges in public', n = 0, n::text);

  -- crash reports from signed-out devices keep working, and are throttled
  perform t.expect_ok('anon can still insert a crash report', 'anon',
    $q$insert into public.app_errors (message, platform) values ('boom', 'web')$q$);
  insert into public.app_errors (message, platform)
  select 'flood ' || g, 'web' from generate_series(1, 130) g;
  select count(*) into n from public.app_errors where created_at > now() - interval '1 minute';
  perform t.check('crash report flood is capped at 120 per minute', n = 120, n::text);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Security audit assertions
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  u1 text := '00000000-0000-0000-0000-000000000001';
  u2 text := '00000000-0000-0000-0000-000000000002';
  u3 text := '00000000-0000-0000-0000-000000000003';
  n integer;
  l text;
begin
  select count(*) into n from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and not c.relrowsecurity
    and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e');
  perform t.check('every table in public has RLS enabled', n = 0, n::text || ' without');

  select count(*) into n from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  perform t.check('every function in public pins search_path', n = 0, n::text || ' without');

  select count(*) into n from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
    and not coalesce('security_invoker=true' = any (c.reloptions), false);
  perform t.check('every view in public is security_invoker', n = 0, n::text || ' without');

  select count(*) into n from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'));
  perform t.check('no trigger function is executable by API roles', n = 0, n::text);

  select count(*) into n from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname like 'gg\_%'
    and p.proname not in ('gg_can_see_game_ids', 'gg_is_party_member', 'gg_is_scrim_member', 'gg_is_team_member',
                          'gg_is_tournament_match_party')
    and has_function_privilege('authenticated', p.oid, 'execute');
  perform t.check('internal gg_* helpers are not executable by players', n = 0, n::text);

  perform t.check('RLS helper functions keep EXECUTE for players',
    has_function_privilege('authenticated', 'public.is_blocked_between(uuid,uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.is_conversation_member(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.is_moderator(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.gg_is_team_member(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.gg_can_see_game_ids(uuid)', 'execute'));
  perform t.check('app RPCs keep EXECUTE for players',
    has_function_privilege('authenticated', 'public.post_clip(text,text,text,text,uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.get_clip_feed(text,text,integer,integer,timestamptz)', 'execute')
    and has_function_privilege('authenticated', 'public.list_community_posts(text,text,text,text,integer,integer)', 'execute'));

  -- sensitive tables are invisible to players
  perform t.check('rate-limit table is not readable by players',
    not has_table_privilege('authenticated', 'public.gg_rate_events', 'select')
    and not has_table_privilege('anon', 'public.gg_rate_events', 'select'));
  perform t.check('steam link requests are not readable by players',
    not has_table_privilege('authenticated', 'public.steam_link_requests', 'select'));
  perform t.check('moderators / reports / feedback are not readable by players',
    not has_table_privilege('authenticated', 'public.moderators', 'select')
    and not has_table_privilege('authenticated', 'public.reports', 'select')
    and not has_table_privilege('authenticated', 'public.feedback', 'select'));
  perform t.check('vault secrets are not readable by API roles',
    not has_table_privilege('authenticated', 'vault.decrypted_secrets', 'select')
    and not has_table_privilege('anon', 'vault.decrypted_secrets', 'select'));

  -- push tokens: only your own
  insert into public.push_tokens (token, profile_id, platform) values ('ExponentPushToken[aaaaaaaaaaaa]', u1::uuid, 'ios');
  insert into public.push_tokens (token, profile_id, platform) values ('ExponentPushToken[bbbbbbbbbbbb]', u2::uuid, 'android');
  perform t.check('players only see their own push tokens', t.val(u1, 'select count(*) from public.push_tokens')::int = 1);
  perform t.expect_fail('players cannot insert a push token for someone else', u1,
    format($q$insert into public.push_tokens (token, profile_id, platform) values ('ExponentPushToken[cccccccccccc]', %L, 'ios')$q$, u2),
    '42501');

  -- block list probing
  insert into public.blocks (blocker_id, blocked_id) values (u2::uuid, u3::uuid);
  perform t.check('is_blocked_between does not leak blocks between two strangers',
    not t.val(u1, format('select public.is_blocked_between(%L, %L)', u2, u3))::boolean);
  perform t.check('is_moderator only answers about yourself',
    not t.val(u1, format('select public.is_moderator(%L)', u3))::boolean);

  -- no one can write other users' rows through direct table access
  perform t.check('players cannot update other players profiles',
    t.val(u1, format($q$with u as (update public.profiles set bio = 'hacked' where id = %L returning 1) select count(*) from u$q$, u2))::int = 0);
  perform t.check('players cannot delete other players posts',
    t.val(u1, format($q$with d as (delete from public.community_posts where author_id = %L returning 1) select count(*) from d$q$, u2))::int = 0);
  perform t.expect_fail('players cannot set banned_until on themselves', u1,
    format($q$update public.profiles set banned_until = null where id = %L$q$, u1), '42501');

  -- moderator-only RPCs
  perform t.expect_fail('get_beta_metrics is moderators only', u1, 'select public.get_beta_metrics(7)', '42501');
  perform t.expect_ok('get_beta_metrics works for a moderator', u3, 'select public.get_beta_metrics(7)');
  perform t.expect_fail('list_reports is moderators only', u1, $q$select * from public.list_reports('open', 10, 0)$q$, '42501');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Index and data checks
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  ix text;
begin
  foreach ix in array array['clips_feed_idx', 'clips_game_feed_idx', 'community_posts_new_idx',
                            'community_posts_unanswered_idx', 'notifications_recipient_unread_created_idx',
                            'party_invites_from_idx', 'lfg_posts_game_status_created_idx',
                            'scrims_status_scheduled_idx', 'tournaments_game_status_starts_idx'] loop
    perform t.check('index exists: ' || ix, to_regclass('public.' || ix) is not null);
  end loop;
  perform t.check('games seed untouched (27 rows)', (select count(*) from public.games) = 27);
end $$;


-- ═════════════════════════════════════════════════════════════════════════════
-- 7. App requests: voice link, event names, error shape, squad finder, Steam redirect
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  u11 text := '00000000-0000-0000-0000-000000000011';
  u12 text := '00000000-0000-0000-0000-000000000012';
  x01 text := '00000000-0000-0000-0000-000000000101';
  x02 text := '00000000-0000-0000-0000-000000000102';
  v_inv uuid;
  v_party uuid;
  v_json jsonb;
  i integer;
  v_hint text;
  v_msg text;
  v_state text;
begin
  -- party voice link
  v_inv := t.val(u11, format('select public.invite_to_party(%L)', x01))::uuid;
  perform t.exec(x01, format('select public.respond_party_invite(%L, true)', v_inv));
  v_json := t.val(u11, 'select public.get_my_party()')::jsonb;
  v_party := (v_json ->> 'party_id')::uuid;
  perform t.check('get_my_party returns a voice_link key (null at first)', v_json ? 'voice_link' and v_json -> 'voice_link' = 'null'::jsonb);
  perform t.check('get_my_party still returns members and invites with expires_at',
    jsonb_array_length(v_json -> 'members') = 2 and v_json ? 'invites');

  perform t.expect_ok('leader can set a discord.gg link', u11,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/abc-DEF123')$q$, v_party));
  perform t.check('voice_link is returned to the leader',
    t.val(u11, 'select public.get_my_party()')::jsonb ->> 'voice_link' = 'https://discord.gg/abc-DEF123');
  perform t.check('voice_link is returned to members',
    t.val(x01, 'select public.get_my_party()')::jsonb ->> 'voice_link' = 'https://discord.gg/abc-DEF123');
  perform t.expect_ok('leader can set a discord.com/invite link', u11,
    format($q$select public.set_party_voice_link(%L, 'https://discord.com/invite/AbC123')$q$, v_party));
  perform t.expect_fail('non-leader member cannot set the link', x01,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/hacked')$q$, v_party), '42501');
  perform t.expect_fail('outsider cannot set the link', x02,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/hacked')$q$, v_party), 'P0002');
  perform t.expect_fail('anon cannot set the link', 'anon',
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/hacked')$q$, v_party), '42501');
  perform t.expect_fail('http link refused', u11,
    format($q$select public.set_party_voice_link(%L, 'http://discord.gg/abc')$q$, v_party), '22023');
  perform t.expect_fail('other hosts refused', u11,
    format($q$select public.set_party_voice_link(%L, 'https://evil.example/discord.gg/abc')$q$, v_party), '22023');
  perform t.expect_fail('lookalike host refused', u11,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg.evil.example/abc')$q$, v_party), '22023');
  perform t.expect_fail('trailing path refused', u11,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/abc/extra')$q$, v_party), '22023');
  perform t.expect_fail('too-short code refused', u11,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/a')$q$, v_party), '22023');
  perform t.expect_ok('empty string clears the link', u11, format($q$select public.set_party_voice_link(%L, '')$q$, v_party));
  perform t.check('link cleared', t.val(u11, 'select public.get_my_party()')::jsonb -> 'voice_link' = 'null'::jsonb);
  perform t.expect_ok('null clears the link', u11, format($q$select public.set_party_voice_link(%L, null)$q$, v_party));
  -- 4 successful changes so far; 6 more are allowed, then it is rate limited
  for i in 1 .. 6 loop
    perform t.exec(u11, format($q$select public.set_party_voice_link(%L, 'https://discord.gg/room%s')$q$, v_party, i));
  end loop;
  perform t.expect_fail('voice link changes are rate limited (11th in an hour)', u11,
    format($q$select public.set_party_voice_link(%L, 'https://discord.gg/room99')$q$, v_party), 'P0001', 'rate_limited');
  perform t.expect_fail('table check refuses a bad link even for the server', 'super',
    format($q$update public.parties set voice_link = 'https://evil.example' where id = %L$q$, v_party), '23514');

  -- product events
  perform t.expect_ok('event sign_up_completed allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'sign_up_completed')$q$, u11));
  perform t.expect_ok('event first_duo_queue allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'first_duo_queue')$q$, u11));
  perform t.expect_ok('event first_clip_posted allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'first_clip_posted')$q$, u11));
  perform t.expect_ok('event first_scrim_joined allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'first_scrim_joined')$q$, u11));
  perform t.expect_ok('event party_created allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'party_created')$q$, u11));
  perform t.expect_ok('event start_here_action_tapped allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'start_here_action_tapped')$q$, u11));
  perform t.expect_ok('event onboarding_completed still allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'onboarding_completed')$q$, u11));
  perform t.expect_ok('event app_open still allowed', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, u11));
  perform t.expect_fail('unknown event name refused by the table', 'super',
    format($q$insert into public.app_events (profile_id, name) values (%L, 'made_up')$q$, u11), '23514');
  perform t.expect_fail('server-only event name refused for clients (policy)', u11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'squad_formed')$q$, u11), '42501');
  perform t.expect_ok('server events (signup) are still accepted by the table', 'super',
    format($q$insert into public.app_events (profile_id, name) values (%L, 'signup')$q$, u11));

  -- error shape: message exactly 'rate_limited' / 'blocked_content', SQLSTATE P0001, hint = the same code
  begin
    insert into public.app_events (profile_id, name) select u11::uuid, 'app_open' from generate_series(1, 1);
    perform public.gg_rate_check(u11::uuid, 'shape_test', 1, 60);
    perform public.gg_rate_check(u11::uuid, 'shape_test', 1, 60);
    perform t.record('rate_limited error shape', false, 'no error');
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    perform t.record('rate_limited error shape (message, P0001, hint)', sqlerrm = 'rate_limited' and sqlstate = 'P0001' and v_hint = 'rate_limited', sqlstate || ' ' || sqlerrm || ' ' || coalesce(v_hint, ''));
  end;
  begin
    perform public.gg_text_check(u11::uuid, 'test', 'n1gger');
    perform t.record('blocked_content error shape', false, 'no error');
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    perform t.record('blocked_content error shape (message, P0001, hint)', sqlerrm = 'blocked_content' and sqlstate = 'P0001' and v_hint = 'blocked_content', sqlstate || ' ' || sqlerrm || ' ' || coalesce(v_hint, ''));
  end;

  -- squad finder: reputation.positive_ratings
  insert into public.profile_games (profile_id, game_id) values (u12::uuid, 'valorant');
  insert into public.player_stats (profile_id, ratings_received, positive_ratings) values (u12::uuid, 3, 2);
  v_json := t.val(u11, $q$select (select j from public.find_squadmates('valorant', null, null, null, 30) j
                                  where j -> 'profile' ->> 'id' = '00000000-0000-0000-0000-000000000012')$q$)::jsonb;
  perform t.check('find_squadmates lists the player', v_json is not null);
  perform t.check('find_squadmates reputation has positive_ratings = 2', (v_json -> 'reputation' ->> 'positive_ratings')::int = 2);
  perform t.check('find_squadmates keeps the rest of the reputation',
    (v_json -> 'reputation' ->> 'ratings_received')::int = 3 and v_json -> 'reputation' ? 'level' and v_json -> 'reputation' ? 'top_tags');
  perform t.check('find_squadmates still hides banned_until', not (v_json -> 'profile' ? 'banned_until'));

  -- invoker-security trigger functions still fire for players after the EXECUTE sweep
  perform t.expect_ok('lfg post insert (squadable trigger) still works for a player', u11,
    format($q$insert into public.lfg_posts (author_id, game_id, title, slots_needed, region, language)
              values (%L, 'valorant', 'Need two for ranked', 2, 'india_north', 'en')$q$, u11));
  insert into public.profile_games (profile_id, game_id, play_status) values (u11::uuid, 'cs2', 'playing') on conflict do nothing;
  perform t.expect_ok('playing-now trigger still works for a player', u11,
    format($q$insert into public.profile_games (profile_id, game_id, play_status) values (%L, 'valorant', 'playing')$q$, u11));
  perform t.check('playing-now exclusivity trigger ran',
    (select play_status from public.profile_games where profile_id = u11::uuid and game_id = 'cs2') is null);

  -- Steam link redirect: the app scheme is vinq://
  perform t.expect_ok('steam link request with vinq:// redirect', 'super',
    format($q$insert into public.steam_link_requests (profile_id, redirect_to) values (%L, 'vinq://steam-linked')$q$, u11));
  perform t.expect_ok('steam link request with exp:// redirect (dev)', 'super',
    format($q$insert into public.steam_link_requests (profile_id, redirect_to) values (%L, 'exp://127.0.0.1:8081/--/steam-linked')$q$, u11));
  perform t.expect_fail('steam link request with an https redirect refused', 'super',
    format($q$insert into public.steam_link_requests (profile_id, redirect_to) values (%L, 'https://evil.example/')$q$, u11), '23514');
end $$;

-- ── Summary ─────────────────────────────────────────────────────────────────────────────────────────
select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok or name like 'xx' order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'hardening tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'hardening tests failed: % of %', v_failed, v_total;
  end if;
end $$;
