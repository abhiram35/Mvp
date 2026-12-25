-- Tests for 0021_age_consent.sql: age step, parental consent, teen safety, discovery, telemetry, deletion.
-- Runs after round2_test.sql in the same scratch database (own fixtures: ids 0000…03NN).
-- Plain SQL; every check is recorded in t.results, the final DO block fails if a single check failed.

\ir helpers.sql

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────────────
create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-000000000' || (300 + n)::text
$$;
-- First day of the month "years" and "months" before the current one (on the app's clock).
create function t.born(p_years integer, p_months integer default 0) returns date language sql stable as $$
  select (date_trunc('month', public.gg_today()) - make_interval(years => p_years, months => p_months))::date
$$;
create function t.age_sql(p_born date, p_terms text default 'v1') returns text language sql immutable as $$
  select format('select public.complete_age_and_terms(%s, %s, %L)',
                extract(year from p_born)::int, extract(month from p_born)::int, p_terms)
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@age.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_north');
end $$;
-- Expect one of the app error codes (P0001, message = code).
create function t.refused(p_name text, p_who text, p_stmt text, p_code text) returns void language sql as $$
  select t.expect_fail(p_name, p_who, p_stmt, 'P0001', p_code)
$$;
-- For tables players cannot write directly (RPC only): act as server code carrying the player's JWT,
-- so only the triggers are exercised.
create function t.trigger_as(p_name text, p_uid text, p_stmt text, p_code text default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  begin
    execute p_stmt;
    perform set_config('request.jwt.claim.sub', '', true);
    perform t.record(p_name, p_code is null, case when p_code is not null then 'expected ' || p_code end);
  exception when others then
    perform set_config('request.jwt.claim.sub', '', true);
    perform t.record(p_name, p_code is not null and sqlerrm = p_code, sqlstate || ': ' || sqlerrm);
  end;
end $$;
create function t.code(p_teen text) returns text language sql as $$
  select t.val(p_teen, 'select public.create_parent_link_code()')::jsonb ->> 'code'
$$;
create function t.approve(p_parent text, p_code text) returns jsonb language sql as $$
  select t.val(p_parent, format('select public.approve_child_with_code(%L)', p_code))::jsonb
$$;
create function t.consent(p_uid text) returns text language sql stable as $$
  select consent_status from public.profiles where id = p_uid::uuid
$$;

-- ── Fixtures ────────────────────────────────────────────────────────────────────────────────────────
-- 1–6 adults (4 is a moderator), 11–20 teens, 30–31 players who have not done the age step,
-- 40 under-13, 41 auth user without a profile.
do $$
declare
  i integer;
begin
  for i in 1 .. 6 loop perform t.mk(i, 'adult' || i); end loop;
  update auth.users set created_at = now() - interval '30 days', email_confirmed_at = now() - interval '30 days'
  where id in (select t.u(g)::uuid from generate_series(1, 6) g);
  for i in 11 .. 20 loop perform t.mk(i, 'teen' || i); end loop;
  perform t.mk(30, 'legacy30');
  perform t.mk(31, 'legacy31');
  perform t.mk(40, 'kid40');
  insert into auth.users (id, email) values (t.u(41)::uuid, 'nopro@age.invalid');
  insert into public.moderators (profile_id) values (t.u(4)::uuid);
  delete from public.gg_rate_events;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Players who have not done the age step (all existing accounts)
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  n30 text := t.u(30);
  n31 text := t.u(31);
  v   jsonb;
begin
  v := t.val(n30, 'select public.get_my_consent()')::jsonb;
  perform t.check('existing player: age_band and consent_status are null',
    v -> 'age_band' = 'null'::jsonb and v -> 'consent_status' = 'null'::jsonb);
  perform t.refused('no age: community post', n30,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Hello', 'A normal body')$q$, n30), 'age_required');
  perform t.refused('no age: DM', n30, format('select public.get_or_create_dm(%L)', n31), 'age_required');
  perform t.refused('no age: squad finder', n30, $q$select * from public.find_squadmates('valorant', null, null, null, 30)$q$, 'age_required');
  perform t.refused('no age: LFG post', n30,
    format($q$insert into public.lfg_posts (author_id, game_id, title, region, language) values (%L, 'valorant', 'Need one', 'india_north', 'en')$q$, n30), 'age_required');
  perform t.refused('no age: friend request', n30,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', n30, n31), 'age_required');
  perform t.refused('no age: clip', n30,
    $q$select public.post_clip('https://www.youtube.com/watch?v=aaaaaaaaaaa', 'valorant', 'My clip', null, null)$q$, 'age_required');
  perform t.refused('no age: party invite', n30, format('select public.invite_to_party(%L)', n31), 'age_required');
  perform t.refused('no age: create team', n30, $q$select public.create_team('valorant', 'Legacy Team', 'LGC', 'india_north')$q$, 'age_required');
  perform t.refused('no age: create a parent code', n30, 'select public.create_parent_link_code()', 'age_required');
  perform t.refused('no age: approve a child', n30, $q$select public.approve_child_with_code('ABCDEFGH')$q$, 'age_required');
  perform t.expect_ok('no age: blocking still works (safety)', n30,
    format('insert into public.blocks (blocker_id, blocked_id) values (%L, %L)', n30, t.u(6)));
  perform t.expect_ok('no age: reporting still works (safety)', n30,
    format($q$insert into public.reports (reporter_id, target_type, target_id, reason) values (%L, 'profile', %L, 'spam')$q$, n30, t.u(6)));
  perform t.check('no age: nothing was created', not exists (select 1 from public.community_posts where author_id = n30::uuid)
    and not exists (select 1 from public.parties where leader_id = n30::uuid));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. The age step: edges, under 13, lock, privacy
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  t11 text := t.u(11);
  kid text := t.u(40);
  nop text := t.u(41);
  n30 text := t.u(30);
  i integer;
  v jsonb;
begin
  -- month-based edges: a birthday counts only once the whole birth month has passed
  perform t.refused('13th birth month is this month: still 12 → under_13', kid, t.age_sql(t.born(13)), 'under_13');
  perform t.refused('12 years old → under_13', kid, t.age_sql(t.born(12)), 'under_13');
  perform t.refused('born this month → under_13', kid, t.age_sql(t.born(0)), 'under_13');
  perform t.check('under_13: nothing stored on the profile',
    (select birth_month is null and age_band is null and consent_status is null and terms_version is null
            and terms_accepted_at is null from public.profiles where id = kid::uuid));
  perform t.check('under_13: no rate-limit row either', not exists (select 1 from public.gg_rate_events where profile_id = kid::uuid));
  v := t.val(a1, t.age_sql(t.born(18, 1)))::jsonb;
  perform t.check('18 years + 1 month → adult / not_required',
    v ->> 'age_band' = 'adult' and v ->> 'consent_status' = 'not_required' and (v ->> 'saved')::boolean, v::text);
  v := t.val(t11, t.age_sql(t.born(13, 1)))::jsonb;
  perform t.check('13 years + 1 month → teen / pending',
    v ->> 'age_band' = 'teen' and v ->> 'consent_status' = 'pending' and (v ->> 'saved')::boolean, v::text);
  v := t.val(t.u(12), t.age_sql(t.born(18)))::jsonb;
  perform t.check('18th birth month is this month: still 17 → teen', v ->> 'age_band' = 'teen', v::text);
  perform t.check('only the first day of the birth month is stored, with the terms',
    (select birth_month = t.born(13, 1) and extract(day from birth_month) = 1 and terms_version = 'v1'
            and terms_accepted_at is not null from public.profiles where id = t11::uuid));

  perform t.expect_fail('future month refused', n30, t.age_sql((t.born(0) + interval '1 month')::date), '22023', 'invalid_birth_date');
  perform t.expect_fail('month 13 refused', n30, $q$select public.complete_age_and_terms(2000, 13, 'v1')$q$, '22023', 'invalid_birth_date');
  perform t.expect_fail('year 1800 refused', n30, $q$select public.complete_age_and_terms(1800, 1, 'v1')$q$, '22023', 'invalid_birth_date');
  perform t.expect_fail('null month refused', n30, $q$select public.complete_age_and_terms(2000, null, 'v1')$q$, '22023', 'invalid_birth_date');
  perform t.expect_fail('empty terms version refused', n30, t.age_sql(t.born(25), '  '), '22023', 'invalid_terms_version');

  -- set once
  perform t.refused('birth month cannot be changed', t11, t.age_sql(t.born(25)), 'birth_month_locked');
  perform t.refused('a locked account typing an under-13 date gets "locked", not "under_13"', a1, t.age_sql(t.born(5)), 'birth_month_locked');
  perform t.expect_ok('same month again records newer terms', a1, t.age_sql(t.born(18, 1), 'v2'));
  perform t.check('terms version updated', (select terms_version = 'v2' from public.profiles where id = a1::uuid));
  delete from public.gg_rate_events;
  for i in 1 .. 10 loop perform t.exec(a1, t.age_sql(t.born(18, 1), 'v2')); end loop;
  perform t.refused('the age step is rate limited', a1, t.age_sql(t.born(18, 1), 'v2'), 'rate_limited');

  -- before the profile row exists: check only
  v := t.val(nop, t.age_sql(t.born(15)))::jsonb;
  perform t.check('no profile yet: age is checked but not saved', v ->> 'age_band' = 'teen' and not (v ->> 'saved')::boolean, v::text);
  perform t.refused('no profile yet: under 13 is refused', nop, t.age_sql(t.born(11)), 'under_13');
  perform t.check('no profile yet: no row was created', not exists (select 1 from public.profiles where id = nop::uuid));

  -- the new columns are private and server-written
  perform t.expect_fail('players cannot read age_band', a1, format('select age_band from public.profiles where id = %L', t11), '42501');
  perform t.expect_fail('players cannot read birth_month', a1, format('select birth_month from public.profiles where id = %L', t11), '42501');
  perform t.expect_fail('players cannot read consent_status', a1, 'select consent_status from public.profiles', '42501');
  perform t.expect_fail('players cannot set their own age_band', t11,
    format($q$update public.profiles set age_band = 'adult' where id = %L$q$, t11), '42501');
  perform t.expect_fail('players cannot set their own consent_status', t11,
    format($q$update public.profiles set consent_status = 'granted' where id = %L$q$, t11), '42501');
  perform t.expect_fail('players cannot insert a profile with an age_band', nop,
    format($q$insert into public.profiles (id, username, display_name, region, age_band) values (%L, 'sneaky', 'S', 'india_north', 'adult')$q$, nop), '42501');
  v := t.val(t11, 'select public.get_my_profile()')::jsonb;
  perform t.check('the owner sees their own age fields', v ->> 'age_band' = 'teen' and v ->> 'consent_status' = 'pending');

  -- the other fixtures finish the step
  delete from public.gg_rate_events;
  for i in 2 .. 6 loop perform t.exec(t.u(i), t.age_sql(t.born(30))); end loop;
  for i in 13 .. 20 loop perform t.exec(t.u(i), t.age_sql(t.born(15))); end loop;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. A teen without consent is locked out of everything social
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  t11 text := t.u(11);
  t12 text := t.u(12);
  v_post uuid;
  v_clip uuid;
  v_lfg uuid;
  v_conv uuid;
  c text := 'consent_required';
begin
  insert into public.community_posts (author_id, kind, title, body) values (a1::uuid, 'take', 'Adult post', 'Body') returning id into v_post;
  insert into public.clips (author_id, game_id, url, platform, video_id, title)
  values (a1::uuid, 'valorant', 'https://youtu.be/bbbbbbbbbbb', 'youtube', 'bbbbbbbbbbb', 'Adult clip') returning id into v_clip;
  insert into public.lfg_posts (author_id, game_id, title, region, language)
  values (a1::uuid, 'valorant', 'Adult lobby', 'india_north', 'en') returning id into v_lfg;

  perform t.refused('pending teen: community post', t11,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Hello', 'A normal body')$q$, t11), c);
  perform t.refused('pending teen: reply', t11,
    format($q$insert into public.community_replies (post_id, author_id, body) values (%L, %L, 'nice')$q$, v_post, t11), c);
  perform t.refused('pending teen: GG a post', t11, format('select public.toggle_post_gg(%L)', v_post), c);
  perform t.refused('pending teen: clip', t11,
    $q$select public.post_clip('https://www.youtube.com/watch?v=ccccccccccc', 'valorant', 'My clip', null, null)$q$, c);
  perform t.refused('pending teen: clip comment', t11, format($q$select public.add_clip_comment(%L, 'nice')$q$, v_clip), c);
  perform t.refused('pending teen: GG a clip', t11, format('select public.toggle_clip_gg(%L)', v_clip), c);
  perform t.refused('pending teen: DM', t11, format('select public.get_or_create_dm(%L)', t12), c);
  perform t.refused('pending teen: LFG post', t11,
    format($q$insert into public.lfg_posts (author_id, game_id, title, region, language) values (%L, 'valorant', 'Need one', 'india_north', 'en')$q$, t11), c);
  perform t.refused('pending teen: LFG join request', t11,
    format('insert into public.lfg_requests (post_id, requester_id) values (%L, %L)', v_lfg, t11), c);
  perform t.refused('pending teen: friend request', t11,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', t11, t12), c);
  perform t.refused('pending teen: party invite', t11, format('select public.invite_to_party(%L)', t12), c);
  perform t.refused('pending teen: create team', t11, $q$select public.create_team('valorant', 'Teen Team', 'TNT', 'india_north')$q$, c);
  perform t.trigger_as('pending teen: organiser application', t11,
    format($q$insert into public.organiser_applications (profile_id, org_name, about) values (%L, 'Teen Org', 'We run small weekend events')$q$, t11), c);
  perform t.trigger_as('pending teen: tournament creation', t11,
    format($q$insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
              values (%L, 'valorant', 'Teen cup', 8, now() + interval '2 days', now() + interval '3 days', 'https://www.twitch.tv/vinq')$q$, t11), c);
  perform t.trigger_as('pending teen: teammate rating', t11,
    format($q$insert into public.teammate_ratings (rater_id, ratee_id, lfg_post_id, tags) values (%L, %L, %L, '{chill}')$q$, t11, a1, v_lfg), c);
  perform t.refused('pending teen: squad finder (would profile them)', t11,
    $q$select * from public.find_squadmates('valorant', null, null, null, 30)$q$, c);
  perform t.expect_ok('pending teen: can still read the community', t11, $q$select public.list_community_posts_page('new')$q$);
  perform t.expect_ok('pending teen: can still report', t11,
    format($q$insert into public.reports (reporter_id, target_type, target_id, reason) values (%L, 'profile', %L, 'spam')$q$, t11, a1));
  perform t.refused('adult cannot DM a pending teen', a1, format('select public.get_or_create_dm(%L)', t11), 'age_band_mismatch');
  delete from public.community_posts where id = v_post;
  delete from public.clips where id = v_clip;
  delete from public.lfg_posts where id = v_lfg;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Parent linking
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  a2 text := t.u(2);
  a3 text := t.u(3);
  t11 text := t.u(11);
  t12 text := t.u(12);
  v jsonb;
  v_old text;
  v_code text;
  i integer;
  n integer;
begin
  delete from public.gg_rate_events;
  perform t.refused('an adult has no use for a parent code', a1, 'select public.create_parent_link_code()', 'not_a_teen');

  v := t.val(t11, 'select public.create_parent_link_code()')::jsonb;
  v_old := v ->> 'code';
  perform t.check('code is 10 characters from the unambiguous alphabet', v_old ~ '^[2-9A-HJKMNP-Z]{10}$', v_old);
  perform t.check('code expires in 48 hours', (v ->> 'expires_at')::timestamptz = now() + interval '48 hours');
  perform t.check('code is stored only as a SHA-256 hash',
    (select code_hash = encode(sha256(convert_to(v_old, 'UTF8')), 'hex') and code_hash <> v_old
       from public.parent_link_codes where child_id = t11::uuid and used_at is null));
  perform t.check('codes differ and stay inside the alphabet',
    (select count(distinct c) = 500 and bool_and(c ~ '^[2-9A-HJKMNP-Z]{10}$')
       from (select public.gg_new_code() as c from generate_series(1, 500)) s));
  perform t.check('get_my_consent shows the code expiry and no parent',
    t.val(t11, 'select public.get_my_consent()')::jsonb ->> 'code_expires_at' is not null
    and t.val(t11, 'select public.get_my_consent()')::jsonb -> 'parent' = 'null'::jsonb);
  v_code := t.code(t11);
  select count(*) into n from public.parent_link_codes where child_id = t11::uuid and used_at is null;
  perform t.check('one active code per teen', n = 1);
  perform t.check('the replaced code no longer works', t.approve(a1, v_old) ->> 'error' = 'invalid_code');

  perform t.refused('a teen cannot be a parent', t12, format('select public.approve_child_with_code(%L)', v_code), 'adult_required');
  perform t.refused('a teen cannot approve themselves', t11, format('select public.approve_child_with_code(%L)', v_code), 'adult_required');
  insert into public.parent_link_codes (child_id, code_hash) values (a3::uuid, public.gg_code_hash('SELFSELF22'));
  perform t.refused('nobody can approve their own code', a3, $q$select public.approve_child_with_code('SELFSELF22')$q$, 'cannot_approve_self');
  update public.profiles set banned_until = now() + interval '1 day' where id = a2::uuid;
  perform t.expect_fail('a paused adult cannot approve', a2, format('select public.approve_child_with_code(%L)', v_code), '42501');
  update public.profiles set banned_until = null where id = a2::uuid;

  v := t.approve(a1, 'ZZZZZZZZ');
  perform t.check('wrong code is returned as invalid_code, not raised', not (v ->> 'ok')::boolean and v ->> 'error' = 'invalid_code');
  update public.parent_link_codes set expires_at = now() - interval '1 second' where child_id = t11::uuid and used_at is null;
  perform t.check('expired code refused', t.approve(a1, v_code) ->> 'error' = 'invalid_code');
  perform t.check('expired code: no consent', t.consent(t11) = 'pending'
    and not exists (select 1 from public.parental_consents where child_id = t11::uuid));

  -- brute force: failed attempts are counted
  delete from public.gg_rate_events;
  for i in 1 .. 10 loop perform t.approve(a2, 'WRONG' || i); end loop;
  perform t.check('failed attempts are recorded',
    (select count(*) from public.gg_rate_events where profile_id = a2::uuid and action = 'parent_code_attempt') = 10);
  v_code := t.code(t11);
  perform t.refused('11th attempt in an hour is rate limited, even with the right code', a2,
    format('select public.approve_child_with_code(%L)', v_code), 'rate_limited');

  -- approval (lower case and a dash are accepted)
  v := t.approve(a1, lower(substr(v_code, 1, 4) || '-' || substr(v_code, 5)));
  perform t.check('approval returns the child', (v ->> 'ok')::boolean and v ->> 'child_id' = t11
    and v ->> 'username' = 'teen11' and v ? 'display_name' and v ? 'granted_at', v::text);
  perform t.check('consent granted', t.consent(t11) = 'granted');
  perform t.check('consent record: parent, method, terms, not revoked',
    exists (select 1 from public.parental_consents where child_id = t11::uuid and parent_id = a1::uuid
            and method = 'parent_account_code' and terms_version = 'v1' and granted_at is not null and revoked_at is null));
  perform t.check('the child is notified', exists (select 1 from public.notifications
    where recipient_id = t11::uuid and type = 'moderation' and data ->> 'action' = 'consent_granted' and not data ? 'actor_id'));
  perform t.check('a code works once', t.approve(a3, v_code) ->> 'error' = 'invalid_code');
  v := t.val(t11, 'select public.get_my_consent()')::jsonb;
  perform t.check('get_my_consent shows the parent', v ->> 'consent_status' = 'granted'
    and v -> 'parent' ->> 'display_name' = 'Adult1' and v -> 'code_expires_at' = 'null'::jsonb, v::text);
  perform t.refused('an approved teen needs no new code', t11, 'select public.create_parent_link_code()', 'already_approved');
  perform t.expect_ok('approved teen can post', t11,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Hello', 'A normal body')$q$, t11));

  -- at most 4 children
  delete from public.gg_rate_events;
  for i in 13 .. 15 loop perform t.approve(a1, t.code(t.u(i))); end loop;
  perform t.check('four children approved',
    (select count(*) from public.parental_consents where parent_id = a1::uuid and revoked_at is null) = 4);
  v_code := t.code(t.u(16));
  perform t.refused('a 5th child is refused', a1, format('select public.approve_child_with_code(%L)', v_code), 'child_limit');
  perform t.check('the refused code is still usable by another adult', (t.approve(a3, v_code) ->> 'ok')::boolean);

  -- code creation is rate limited
  delete from public.gg_rate_events;
  for i in 1 .. 5 loop perform t.code(t12); end loop;
  perform t.refused('6th code in an hour is rate limited', t12, 'select public.create_parent_link_code()', 'rate_limited');
  delete from public.gg_rate_events;
  perform t.approve(a2, t.code(t12));
  perform t.check('second parent account approved teen12', t.consent(t12) = 'granted');

  perform t.expect_fail('players cannot read codes', a1, 'select * from public.parent_link_codes', '42501');
  perform t.expect_fail('players cannot read consent records', a1, 'select * from public.parental_consents', '42501');
  perform t.expect_fail('players cannot write consent records', t.u(17),
    format('insert into public.parental_consents (child_id, parent_id) values (%L, %L)', t.u(17), a1), '42501');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Teen ↔ adult (approved teens: 11–16; adults: 1–6; teen17 is still pending)
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  a2 text := t.u(2);
  a5 text := t.u(5);
  a6 text := t.u(6);
  t11 text := t.u(11);
  t12 text := t.u(12);
  t13 text := t.u(13);
  t14 text := t.u(14);
  t15 text := t.u(15);
  m text := 'age_band_mismatch';
  v_conv uuid;
  v_old_dm uuid;
  v_post uuid;
  v_teen_post uuid;
  v_req uuid;
  v_inv uuid;
  v_team uuid;
  v_team2 uuid;
  v_scrim uuid;
begin
  delete from public.gg_rate_events;
  perform t.refused('adult → teen DM', a5, format('select public.get_or_create_dm(%L)', t11), m);
  perform t.refused('teen → adult DM', t11, format('select public.get_or_create_dm(%L)', a5), m);
  perform t.refused('adult → teen friend request', a5,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', a5, t11), m);
  perform t.refused('teen → adult friend request', t11,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', t11, a5), m);
  perform t.refused('adult → teen party invite', a5, format('select public.invite_to_party(%L)', t11), m);
  perform t.refused('teen → adult party invite', t11, format('select public.invite_to_party(%L)', a5), m);
  perform t.check('refused invites leave no party behind', not exists (select 1 from public.parties where leader_id in (a5::uuid, t11::uuid)));
  perform t.refused('an adult cannot reach a player without an age', a5, format('select public.get_or_create_dm(%L)', t.u(31)), m);

  -- teen ↔ teen works
  perform t.expect_ok('teen → teen friend request', t11,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', t11, t12));
  perform t.expect_ok('teen accepts teen', t12,
    format($q$update public.friendships set status = 'accepted' where requester_id = %L and addressee_id = %L$q$, t11, t12));
  v_conv := t.val(t11, format('select public.get_or_create_dm(%L)', t13))::uuid;
  perform t.expect_ok('teen → teen message', t11,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'hi')$q$, v_conv, t11));

  -- an old pending cross-band request cannot be accepted
  insert into public.friendships (requester_id, addressee_id) values (a5::uuid, t14::uuid);
  perform t.refused('old cross-band friend request cannot be accepted', t14,
    format($q$update public.friendships set status = 'accepted' where requester_id = %L and addressee_id = %L$q$, a5, t14), m);

  -- an old DM without friendship: read-only across bands
  insert into public.conversations (is_group) values (false) returning id into v_old_dm;
  insert into public.conversation_members (conversation_id, profile_id) values (v_old_dm, a5::uuid), (v_old_dm, t15::uuid);
  insert into public.messages (conversation_id, sender_id, body) values (v_old_dm, a5::uuid, 'from before');
  perform t.refused('old cross-band DM: adult cannot send', a5,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'hi')$q$, v_old_dm, a5), m);
  perform t.refused('old cross-band DM: teen cannot send', t15,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'hi')$q$, v_old_dm, t15), m);
  perform t.refused('old cross-band DM: cannot be reopened', a5, format('select public.get_or_create_dm(%L)', t15), m);

  -- the gates must not reveal another player's status to someone who is not allowed to write the row
  perform t.expect_fail('a forged requester_id gets the plain RLS refusal', a5,
    format('insert into public.lfg_requests (post_id, requester_id) values (gen_random_uuid(), %L)', t.u(17)), '42501');
  perform t.expect_fail('a message into someone else''s thread gets the plain RLS refusal', a5,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'hi')$q$, v_conv, a5), '42501');

  -- friendships from before keep working
  insert into public.friendships (requester_id, addressee_id, status) values (a6::uuid, t11::uuid, 'accepted');
  v_conv := t.val(a6, format('select public.get_or_create_dm(%L)', t11))::uuid;
  perform t.check('existing friends across bands can open a DM', v_conv is not null);
  perform t.expect_ok('and message', t11,
    format($q$insert into public.messages (conversation_id, sender_id, body) values (%L, %L, 'hi')$q$, v_conv, t11));

  -- joining a party that holds a stranger of the other band
  v_inv := t.val(a6, format('select public.invite_to_party(%L)', a2))::uuid;
  perform t.exec(a2, format('select public.respond_party_invite(%L, true)', v_inv));
  v_inv := t.val(a6, format('select public.invite_to_party(%L)', t11))::uuid;
  perform t.refused('teen friend cannot join a party with an adult stranger', t11,
    format('select public.respond_party_invite(%L, true)', v_inv), m);
  perform t.expect_ok('teen can still decline', t11, format('select public.respond_party_invite(%L, false)', v_inv));
  perform t.exec(a2, 'select public.leave_party()');
  v_inv := t.val(a6, format('select public.invite_to_party(%L)', t11))::uuid;
  perform t.expect_ok('teen can join the friend''s party when nobody else is in it', t11,
    format('select public.respond_party_invite(%L, true)', v_inv));
  perform t.exec(t11, 'select public.leave_party()');

  -- LFG
  insert into public.lfg_posts (author_id, game_id, title, region, language)
  values (a5::uuid, 'valorant', 'Adults lobby', 'india_north', 'en') returning id into v_post;
  insert into public.lfg_posts (author_id, game_id, title, region, language, slots_needed)
  values (t13::uuid, 'valorant', 'Teen lobby', 'india_north', 'en', 3) returning id into v_teen_post;
  perform t.check('LFG board: teens do not see adult strangers'' posts',
    t.val(t13, format('select count(*) from public.lfg_posts where id = %L', v_post))::int = 0);
  perform t.check('LFG board: adults do not see teen posts',
    t.val(a5, format('select count(*) from public.lfg_posts where id = %L', v_teen_post))::int = 0);
  perform t.check('LFG board: teens see teen posts',
    t.val(t14, format('select count(*) from public.lfg_posts where id = %L', v_teen_post))::int = 1);
  perform t.check('LFG board: adults see adult posts',
    t.val(a2, format('select count(*) from public.lfg_posts where id = %L', v_post))::int = 1);
  perform t.check('LFG board: players without an age see only their own',
    t.val(t.u(31), 'select count(*) from public.lfg_posts')::int = 0);
  perform t.refused('adult cannot ask to join a teen lobby', a5,
    format('insert into public.lfg_requests (post_id, requester_id) values (%L, %L)', v_teen_post, a5), m);
  perform t.refused('teen cannot ask to join an adult lobby', t13,
    format('insert into public.lfg_requests (post_id, requester_id) values (%L, %L)', v_post, t13), m);
  perform t.expect_ok('teen can ask to join a teen lobby', t14,
    format('insert into public.lfg_requests (post_id, requester_id) values (%L, %L)', v_teen_post, t14));
  select id into v_req from public.lfg_requests where post_id = v_teen_post and requester_id = t14::uuid;
  perform t.expect_ok('teen host accepts a teen', t13, format('select public.accept_lfg_request(%L)', v_req));
  insert into public.lfg_requests (post_id, requester_id) values (v_teen_post, a5::uuid) returning id into v_req;
  perform t.refused('an old adult request on a teen lobby cannot be accepted', t13,
    format('select public.accept_lfg_request(%L)', v_req), m);

  -- teams and scrims
  delete from public.gg_rate_events;
  v_team := t.val(t12, $q$select public.create_team('valorant', 'Young Guns', 'YNG', 'india_north')$q$)::uuid;
  perform t.refused('teen captain cannot invite an adult', t12, format('select public.invite_to_team(%L, %L)', v_team, a5), m);
  v_inv := t.val(t12, format('select public.invite_to_team(%L, %L)', v_team, t13))::uuid;
  perform t.expect_ok('teen joins a teen team', t13, format('select public.respond_team_invite(%L, true)', v_inv));
  v_team2 := t.val(a5, $q$select public.create_team('valorant', 'Old Guard', 'OLD', 'india_north')$q$)::uuid;
  insert into public.team_invites (team_id, profile_id, invited_by) values (v_team2, t15::uuid, a5::uuid) returning id into v_inv;
  perform t.refused('an old invite cannot put a teen on an adult team', t15,
    format('select public.respond_team_invite(%L, true)', v_inv), m);
  insert into public.scrims (game_id, host_team_id, region, scheduled_at, format, created_by)
  values ('valorant', v_team, 'india_north', now() + interval '1 day', 'bo1', t12::uuid) returning id into v_scrim;
  perform t.check('open teen scrim is hidden from adults',
    t.val(a5, format('select count(*) from public.scrims where id = %L', v_scrim))::int = 0);
  perform t.check('open teen scrim is visible to teens',
    t.val(t14, format('select count(*) from public.scrims where id = %L', v_scrim))::int = 1);
  perform t.trigger_as('adult team cannot request a teen scrim', a5,
    format('insert into public.scrim_requests (scrim_id, team_id, created_by) values (%L, %L, %L)', v_scrim, v_team2, a5), m);
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Squad finder
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_ids text[];
  v jsonb;
  q text := $q$select coalesce(jsonb_agg(j), '[]'::jsonb) from public.find_squadmates('cs2', null, null, null, 100) j$q$;
  i integer;
begin
  foreach i in array array[1, 2, 11, 12, 17, 30] loop
    insert into public.profile_games (profile_id, game_id) values (t.u(i)::uuid, 'cs2') on conflict do nothing;
  end loop;

  v := t.val(t.u(11), q)::jsonb;
  select array_agg(x -> 'profile' ->> 'id' order by x -> 'profile' ->> 'id') into v_ids from jsonb_array_elements(v) x;
  perform t.check('squad finder: a teen gets approved teens only (no adults, pending or unknown)',
    v_ids = array[t.u(12)], array_to_string(v_ids, ','));
  perform t.check('squad finder never returns the private age columns',
    not ((v -> 0 -> 'profile') ?| array['birth_month','age_band','consent_status','terms_version','terms_accepted_at','banned_until']));

  v := t.val(t.u(1), q)::jsonb;
  select array_agg(x -> 'profile' ->> 'id' order by x -> 'profile' ->> 'id') into v_ids from jsonb_array_elements(v) x;
  -- (the earlier suites left more adults in this database, so check by band rather than by exact list)
  perform t.check('squad finder: an adult gets adults only',
    t.u(2) = any (v_ids) and not exists (select 1 from public.profiles p
      where p.id::text = any (v_ids) and p.age_band is distinct from 'adult'), array_to_string(v_ids, ','));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Telemetry
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  t11 text := t.u(11);
  n31 text := t.u(31);
begin
  perform t.expect_ok('teen event insert does not error', t11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, t11));
  perform t.expect_ok('teen event with a server-only name is dropped quietly too', t11,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'squad_formed')$q$, t11));
  perform t.check('no events are stored for teens (client or server)',
    not exists (select 1 from public.app_events where profile_id in (select id from public.profiles where age_band = 'teen')));
  perform t.expect_ok('adult event insert', a1,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, a1));
  perform t.check('adult events are stored', exists (select 1 from public.app_events where profile_id = a1::uuid and name = 'app_open'));

  -- events recorded before we knew are removed
  perform t.exec(n31, format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, n31));
  perform t.check('unknown-age events exist', exists (select 1 from public.app_events where profile_id = n31::uuid));
  delete from public.gg_rate_events;
  perform t.exec(n31, t.age_sql(t.born(14)));
  perform t.check('they are deleted when the player turns out to be a teen',
    not exists (select 1 from public.app_events where profile_id = n31::uuid));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. Revoke, turning 18, parent leaving, child deletion, moderator correction
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  a2 text := t.u(2);
  a3 text := t.u(3);
  a4 text := t.u(4);
  t11 text := t.u(11);
  t12 text := t.u(12);
  t13 text := t.u(13);
  t14 text := t.u(14);
  t16 text := t.u(16);
  v jsonb;
  v_code text;
  v_dm uuid;
  n integer;
begin
  delete from public.gg_rate_events;
  select count(*) into n from jsonb_array_elements(
    t.val(a1, 'select jsonb_agg(to_jsonb(c)) from public.list_my_children() c')::jsonb);
  perform t.check('list_my_children lists my four children', n = 4);
  v := t.val(a1, format('select to_jsonb(c) from public.list_my_children() c where child_id = %L', t11))::jsonb;
  perform t.check('list_my_children row shape', v ?& array['child_id','username','display_name','avatar_url','granted_at','consent_status']
    and v ->> 'consent_status' = 'granted', v::text);
  perform t.check('someone else''s list is empty', t.val(a4, 'select count(*) from public.list_my_children()')::int = 0);
  perform t.expect_fail('a stranger cannot revoke', a2, format('select public.revoke_child_consent(%L)', t11), 'P0002', 'child_not_found');
  perform t.expect_fail('a stranger cannot delete', a2, format('select public.request_child_deletion(%L)', t11), 'P0002', 'child_not_found');
  perform t.expect_fail('the child cannot use the parent RPCs on themselves', t11,
    format('select public.request_child_deletion(%L)', t11), 'P0002', 'child_not_found');

  -- revoke: locked out again, and no longer findable through open things
  perform t.exec(t11, format($q$insert into public.lfg_posts (author_id, game_id, title, region, language) values (%L, 'valorant', 'Open lobby', 'india_north', 'en')$q$, t11));
  perform t.exec(t11, format('select public.invite_to_party(%L)', t12));
  perform t.expect_ok('parent revokes', a1, format('select public.revoke_child_consent(%L)', t11));
  perform t.check('consent revoked', t.consent(t11) = 'revoked');
  perform t.refused('revoked teen cannot post', t11,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Again', 'A normal body')$q$, t11), 'consent_required');
  insert into public.community_posts (author_id, kind, title, body) values (t11::uuid, 'question', 'Which agent?', 'Help me pick');
  insert into public.community_replies (post_id, author_id, body)
    select id, a1::uuid, 'Sage' from public.community_posts where author_id = t11::uuid and kind = 'question';
  perform t.refused('revoked teen cannot mark a solution', t11,
    (select format('select public.set_solution(%L, %L)', p.id, r.id) from public.community_posts p
       join public.community_replies r on r.post_id = p.id where p.author_id = t11::uuid and p.kind = 'question'), 'consent_required');
  perform t.refused('revoked teen cannot edit an old post', t11,
    format($q$update public.community_posts set body = 'edited' where author_id = %L$q$, t11), 'consent_required');
  perform t.refused('friends cannot DM a revoked teen', t.u(6), format('select public.get_or_create_dm(%L)', t11), 'age_band_mismatch');
  perform t.check('their open lobbies are closed',
    not exists (select 1 from public.lfg_posts where author_id = t11::uuid and status <> 'closed'));
  perform t.check('they left their party', not exists (select 1 from public.party_members where profile_id = t11::uuid));
  perform t.check('the child is told', exists (select 1 from public.notifications
    where recipient_id = t11::uuid and data ->> 'action' = 'consent_revoked'));
  perform t.check('a revoked child stays in the parent''s list',
    t.val(a1, format('select consent_status from public.list_my_children() where child_id = %L', t11)) = 'revoked');
  perform t.expect_ok('revoking twice is harmless', a1, format('select public.revoke_child_consent(%L)', t11));
  perform t.expect_ok('repeating the age step does not restore access', t11, t.age_sql(t.born(13, 1)));
  perform t.check('still revoked', t.consent(t11) = 'revoked');

  -- after a revoke only the same parent can approve again (more in section 10)
  v_code := t.code(t11);
  perform t.check('another adult cannot approve a revoked child', t.approve(a2, v_code) ->> 'error' = 'invalid_code');
  v := t.approve(a1, v_code);
  perform t.check('the same parent can approve again', (v ->> 'ok')::boolean, v::text);
  perform t.check('consent is granted again', t.consent(t11) = 'granted');

  -- turning 18: no consent needed, parent rights end
  update public.profiles set birth_month = t.born(18, 1) where id = t13::uuid;
  perform t.expect_fail('parent cannot delete a child who turned 18', a1,
    format('select public.request_child_deletion(%L)', t13), 'P0002', 'child_not_found');
  perform t.check('not listed any more', t.val(a1, format('select count(*) from public.list_my_children() where child_id = %L', t13))::int = 0);
  v := t.val(t13, 'select public.get_my_consent()')::jsonb;
  perform t.check('get_my_consent promotes to adult', v ->> 'age_band' = 'adult' and v ->> 'consent_status' = 'not_required', v::text);
  perform t.check('the column is updated', (select age_band = 'adult' from public.profiles where id = t13::uuid));

  -- the parent deletes their own account: the child needs a new approval
  perform t.expect_ok('parent deletes their own account', a3, 'select public.delete_my_account()');
  perform t.check('their child goes back to needing approval', t.consent(t16) = 'revoked');
  perform t.refused('and is locked', t16, $q$select public.create_team('cs2', 'Orphans', 'ORP', 'india_north')$q$, 'consent_required');

  -- parent deletes the child
  v_dm := t.val(t14, format('select public.get_or_create_dm(%L)', t12))::uuid;
  perform t.expect_ok('parent deletes their child''s account', a1, format('select public.request_child_deletion(%L)', t14));
  perform t.check('auth user and profile are gone', not exists (select 1 from auth.users where id = t14::uuid)
    and not exists (select 1 from public.profiles where id = t14::uuid));
  perform t.check('their DMs are gone', not exists (select 1 from public.conversations where id = v_dm));
  perform t.check('consent and code rows are gone', not exists (select 1 from public.parental_consents where child_id = t14::uuid)
    and not exists (select 1 from public.parent_link_codes where child_id = t14::uuid));
  perform t.check('the parent account is untouched', exists (select 1 from public.profiles where id = a1::uuid));

  -- moderator correction
  perform t.expect_fail('players cannot correct birth months', a1,
    format($q$select public.moderator_set_birth_month(%L, 2000, 1, 'ID checked')$q$, t.u(17)), '42501');
  perform t.refused('a correction cannot record under 13', a4,
    format($q$select public.moderator_set_birth_month(%L, %s, %s, 'ID checked')$q$, t.u(17),
           extract(year from t.born(10))::int, extract(month from t.born(10))::int), 'under_13');
  perform t.expect_ok('moderator corrects a teen to an adult', a4, format($q$select public.moderator_set_birth_month(%L, 1990, 5, 'ID checked by support')$q$, t.u(17)));
  perform t.check('correction applied', (select age_band = 'adult' and consent_status = 'not_required' and birth_month = '1990-05-01'
                                         from public.profiles where id = t.u(17)::uuid));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 9. delete_my_account is unchanged; anonymous and internal access
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a5 text := t.u(5);
  a6 text := t.u(6);
  v_dm uuid;
  v_group uuid;
  f text;
begin
  v_dm := t.val(a5, format('select public.get_or_create_dm(%L)', a6))::uuid;
  insert into public.conversations (is_group, title) values (true, 'Squad') returning id into v_group;
  insert into public.conversation_members (conversation_id, profile_id) values (v_group, a5::uuid), (v_group, a6::uuid);
  insert into storage.objects (bucket_id, name) values ('avatars', a5 || '/me.png');
  perform t.expect_ok('delete_my_account', a5, 'select public.delete_my_account()');
  perform t.check('own user, profile and DM are removed',
    not exists (select 1 from auth.users where id = a5::uuid) and not exists (select 1 from public.profiles where id = a5::uuid)
    and not exists (select 1 from public.conversations where id = v_dm));
  perform t.check('the avatar file is queued for the storage job',
    exists (select 1 from public.pending_storage_deletions
            where bucket_id = 'avatars' and path = a5 || '/me.png' and processed_at is null));
  perform t.check('the group chat survives for the others', exists (select 1 from public.conversation_members where conversation_id = v_group and profile_id = a6::uuid));
  perform t.expect_ok('an under-13 (nothing recorded) can be deleted', t.u(40), 'select public.delete_my_account()');
  perform t.expect_fail('delete_my_account needs a signed-in caller', 'super', 'select public.delete_my_account()', '42501');
  perform t.expect_fail('players cannot call gg_delete_account', a6, format('select public.gg_delete_account(%L)', t.u(1)), '42501');

  foreach f in array array[
    $q$select public.complete_age_and_terms(2000, 1, 'v1')$q$,
    'select public.get_my_consent()',
    'select public.create_parent_link_code()',
    $q$select public.approve_child_with_code('ABCDEFGH')$q$,
    'select * from public.list_my_children()',
    format('select public.revoke_child_consent(%L)', t.u(12)),
    format('select public.request_child_deletion(%L)', t.u(12)),
    format($q$select public.moderator_set_birth_month(%L, 2000, 1, 'why')$q$, t.u(12)),
    format($q$select public.moderator_release_consent_lock(%L, 'why')$q$, t.u(12)),
    'select public.purge_incomplete_signups()',
    format('select gg_private.can_view_player(%L)', t.u(12)),
    'select * from public.pending_storage_deletions',
    'select * from public.gg_moderation_actions',
    format('select public.get_or_create_dm(%L)', t.u(12)),
    $q$select * from public.find_squadmates('cs2', null, null, null, 30)$q$,
    'select public.delete_my_account()',
    'select * from public.parental_consents',
    'select * from public.parent_link_codes'
  ] loop
    perform t.expect_fail('anon refused: ' || f, 'anon', f, '42501');
  end loop;
  perform t.check('both new tables have RLS',
    (select bool_and(relrowsecurity) from pg_class where oid in ('public.parental_consents'::regclass, 'public.parent_link_codes'::regclass)));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 10. Child-safety review fixes
-- Own fixtures (50–99). Bands are set directly here; the age step itself is covered above.
-- ═════════════════════════════════════════════════════════════════════════════
create function t.adult(n integer, p_name text) returns void language plpgsql as $$
begin
  perform t.mk(n, p_name);
  update public.profiles set birth_month = t.born(30), age_band = 'adult', consent_status = 'not_required'
   where id = t.u(n)::uuid;
  update auth.users set created_at = now() - interval '30 days', email_confirmed_at = now() - interval '30 days'
   where id = t.u(n)::uuid;
end $$;
create function t.teen(n integer, p_name text, p_consent text default 'granted') returns void language plpgsql as $$
begin
  perform t.mk(n, p_name);
  update public.profiles set birth_month = t.born(15), age_band = 'teen', consent_status = p_consent
   where id = t.u(n)::uuid;
end $$;
create function t.friends(a integer, b integer) returns void language sql as $$
  insert into public.friendships (requester_id, addressee_id, status)
  values (t.u(a)::uuid, t.u(b)::uuid, 'accepted')
$$;
create function t.team(p_captain integer, p_members integer[], p_name text, p_tag text, p_game text default 'valorant')
returns uuid language plpgsql as $$
declare
  v uuid;
  i integer;
begin
  insert into public.teams (game_id, name, tag, region, captain_id)
  values (p_game, p_name, p_tag, 'india_north', t.u(p_captain)::uuid) returning id into v;
  foreach i in array p_members loop
    insert into public.team_members (team_id, profile_id, game_id, role)
    values (v, t.u(i)::uuid, p_game, case when i = p_captain then 'captain' else 'player' end);
  end loop;
  return v;
end $$;
create function t.cup(p_organiser integer, p_name text) returns uuid language sql as $$
  insert into public.tournaments (organiser_id, game_id, name, max_teams, registration_closes_at, starts_at, stream_url)
  values (t.u(p_organiser)::uuid, 'valorant', p_name, 8, now() + interval '2 days', now() + interval '3 days',
          'https://www.twitch.tv/vinq')
  returning id
$$;
-- How many rows of a query (run as super to build it) a player can see.
create function t.sees(p_who text, p_query text) returns integer language sql as $$
  select t.val(p_who, 'select count(*) from (' || p_query || ') q')::integer
$$;

do $$
declare
  i integer;
begin
  perform t.adult(50, 'parentp');
  perform t.adult(51, 'parentq');
  perform t.adult(52, 'freshacct');
  perform t.adult(53, 'unconfirmed');
  perform t.adult(54, 'stranger');
  perform t.adult(55, 'oldfriend');
  perform t.adult(56, 'organiser56');
  update auth.users set created_at = now() - interval '6 days' where id = t.u(52)::uuid;
  update auth.users set email_confirmed_at = null where id = t.u(53)::uuid;
  for i in 60 .. 70 loop perform t.teen(i, 'kid' || i); end loop;
  for i in 80 .. 84 loop perform t.adult(i, 'grown' || i); end loop;
  perform t.teen(85, 'locked85', 'pending');
  perform t.teen(86, 'waiting86', 'pending');
  perform t.friends(55, 61);
  delete from public.gg_rate_events;
  delete from public.gg_code_attempts;
end $$;

-- ── 2. parent account age + confirmed email · 7. global limit ───────────────
do $$
declare
  p50 text := t.u(50);
  p52 text := t.u(52);
  p53 text := t.u(53);
  t86 text := t.u(86);
  v_code text;
  v jsonb;
  n integer;
begin
  v_code := t.code(t86);
  perform t.refused('F2 a 6-day-old account cannot approve', p52,
    format('select public.approve_child_with_code(%L)', v_code), 'parent_account_too_new');
  perform t.refused('F2 an unconfirmed email cannot approve', p53,
    format('select public.approve_child_with_code(%L)', v_code), 'email_not_confirmed');
  perform t.check('F2 the child stays pending', t.consent(t86) = 'pending');

  insert into public.gg_code_attempts (created_at) select now() - interval '2 hours' from generate_series(1, 400);
  insert into public.gg_code_attempts (created_at) select now() from generate_series(1, 299);
  perform t.check('F7 the 300th attempt of the hour is still served', t.approve(p50, 'WRONGCODE2') ->> 'error' = 'invalid_code');
  perform t.refused('F7 attempt 301 is refused for everyone, even with the right code', p50,
    format('select public.approve_child_with_code(%L)', v_code), 'rate_limited');
  select count(*) into n from public.gg_code_attempts where created_at > now() - interval '1 hour';
  perform t.check('F7 the global counter holds 300', n = 300, n::text);
  delete from public.gg_code_attempts;
  delete from public.gg_rate_events;

  v := t.approve(p50, v_code);
  perform t.check('F2 an old, confirmed adult account can approve', (v ->> 'ok')::boolean, v::text);
  perform t.check('F2 the approver''s account age is recorded',
    (select parent_account_age_days = 30 from public.parental_consents where child_id = t86::uuid));
end $$;

-- ── 3 + 12. a withdrawal locks the teen to that parent ──────────────────────
do $$
declare
  p text := t.u(50);
  q text := t.u(51);
  c text := t.u(85);
  md text := t.u(4);
  v_code text;
  v_conv uuid;
  v_lfg uuid;
  v_team uuid;
begin
  delete from public.gg_rate_events;
  perform t.approve(p, t.code(c));

  -- 6. something shared to be removed from
  insert into public.conversations (is_group, title) values (true, 'Lobby squad') returning id into v_conv;
  insert into public.conversation_members (conversation_id, profile_id) values (v_conv, c::uuid), (v_conv, t.u(60)::uuid);
  insert into public.lfg_posts (author_id, game_id, title, region, language, slots_needed)
  values (t.u(60)::uuid, 'valorant', 'Kids lobby', 'india_north', 'en', 3) returning id into v_lfg;
  insert into public.lfg_requests (post_id, requester_id) values (v_lfg, c::uuid);
  v_team := t.team(60, array[60, 85], 'Locked Lads', 'LKD', 'cs2');

  perform t.exec(p, format('select public.revoke_child_consent(%L)', c));
  perform t.check('F6 revoking removes the teen from group chats, lobby requests and teams',
    not exists (select 1 from public.conversation_members where conversation_id = v_conv and profile_id = c::uuid)
    and not exists (select 1 from public.lfg_requests where requester_id = c::uuid)
    and not exists (select 1 from public.team_members where profile_id = c::uuid)
    and exists (select 1 from public.conversation_members where conversation_id = v_conv and profile_id = t.u(60)::uuid));
  perform t.check('F6 an unapproved teen is never group compatible',
    not public.gg_group_compatible(array[c::uuid], array[t.u(60)::uuid])
    and not public.gg_group_compatible(array[t.u(60)::uuid], array[c::uuid])
    and public.gg_group_compatible(array[t.u(61)::uuid], array[t.u(60)::uuid]));

  v_code := t.code(c);
  perform t.check('F3 another adult cannot approve after a withdrawal', t.approve(q, v_code) ->> 'error' = 'invalid_code'
    and t.consent(c) = 'revoked');
  perform t.check('F3 the parent who withdrew can approve again', (t.approve(p, v_code) ->> 'ok')::boolean);
  perform t.check('F3 and consent is granted again', t.consent(c) = 'granted');

  perform t.exec(p, format('select public.revoke_child_consent(%L)', c));
  perform t.expect_fail('F3 players cannot release the lock', p,
    format($q$select public.moderator_release_consent_lock(%L, 'let me')$q$, c), '42501');
  perform t.expect_fail('F3 releasing needs a reason', md,
    format($q$select public.moderator_release_consent_lock(%L, ' ')$q$, c), '22023', 'reason_required');
  perform t.expect_ok('F3 a moderator releases the lock', md,
    format($q$select public.moderator_release_consent_lock(%L, 'Guardianship changed, ID checked')$q$, c));
  perform t.check('F3 the release is audited', exists (select 1 from public.gg_moderation_actions
    where moderator_id = md::uuid and target_id = c::uuid and action = 'release_consent_lock'));
  perform t.check('F3 the child still needs an approval', t.consent(c) = 'revoked');
  delete from public.gg_rate_events;
  perform t.check('F3 then another parent can approve', (t.approve(q, t.code(c)) ->> 'ok')::boolean);

  perform t.expect_fail('F12 the older parent has no control (revoke)', p,
    format('select public.revoke_child_consent(%L)', c), 'P0002', 'child_not_found');
  perform t.check('F12 the older parent does not list the child',
    t.sees(p, format('select 1 from public.list_my_children() where child_id = %L', c)) = 0);
  delete from public.profiles where id = q::uuid;   -- the approving parent's account goes
  perform t.check('F12 child needs approval again', t.consent(c) = 'revoked');
  perform t.expect_fail('F12 the older parent still cannot delete the child', p,
    format('select public.request_child_deletion(%L)', c), 'P0002', 'child_not_found');
  perform t.expect_fail('F12 nor revoke', p,
    format('select public.revoke_child_consent(%L)', c), 'P0002', 'child_not_found');

  -- a lock survives the locking parent's account
  delete from public.gg_rate_events;
  perform t.approve(p, t.code(c));
  perform t.exec(p, format('select public.revoke_child_consent(%L)', c));
  delete from public.profiles where id = p::uuid;
  delete from public.gg_rate_events;
  perform t.check('F3 the lock survives the parent leaving', t.approve(t.u(54), t.code(c)) ->> 'error' = 'invalid_code');
end $$;

-- ── 1. tournaments and scrims hold one band ─────────────────────────────────
do $$
declare
  org text := t.u(56);
  m text := 'age_band_mismatch';
  v_teen_a uuid;
  v_teen_b uuid;
  v_adult uuid;
  v_cup uuid;
  v_kids uuid;
  v_match uuid;
  v_conv uuid;
  v_scrim uuid;
  v_req uuid;
  v_dm uuid;
  i integer;
begin
  delete from public.gg_rate_events;
  v_teen_a := t.team(60, array[60,61,62,63,64], 'Teen Alpha', 'TAL');
  v_teen_b := t.team(65, array[65,66,67,68,69], 'Teen Bravo', 'TBR');
  v_adult := t.team(80, array[80,81,82,83,84], 'Grown Ups', 'GRN');
  v_cup := t.cup(56, 'Adult Cup');
  v_kids := t.cup(70, 'Teen Cup');

  perform t.refused('F1 a teen team cannot enter an adult organiser''s cup', t.u(60),
    format('select public.register_team(%L, %L)', v_cup, v_teen_a), m);
  perform t.expect_ok('F1 an adult team can', t.u(80), format('select public.register_team(%L, %L)', v_cup, v_adult));
  perform t.refused('F1 an adult team cannot enter a teen organiser''s cup', t.u(80),
    format('select public.register_team(%L, %L)', v_kids, v_adult), m);
  perform t.expect_ok('F1 a teen team can', t.u(60), format('select public.register_team(%L, %L)', v_kids, v_teen_a));

  -- one adult friend on a teen roster
  perform t.friends(80, 65);
  delete from public.team_members where team_id = v_adult and profile_id = t.u(84)::uuid;
  insert into public.team_members (team_id, profile_id, game_id) values (v_teen_b, t.u(84)::uuid, 'valorant');
  perform t.refused('F1 a teen team with an adult on it is refused', t.u(65),
    format('select public.register_team(%L, %L)', v_kids, v_teen_b), m);
  delete from public.team_members where profile_id = t.u(84)::uuid;
  update public.profiles set consent_status = 'revoked' where id = t.u(69)::uuid;
  perform t.refused('F1 a team with an unapproved teen is refused', t.u(65),
    format('select public.register_team(%L, %L)', v_kids, v_teen_b), m);
  update public.profiles set consent_status = 'granted' where id = t.u(69)::uuid;
  perform t.expect_ok('F1 the fixed team can', t.u(65), format('select public.register_team(%L, %L)', v_kids, v_teen_b));

  -- rosters change after registration: the match chat is filtered again
  insert into public.tournament_rosters (tournament_id, team_id, profile_id)
  select v_kids, tm.team_id, tm.profile_id from public.team_members tm where tm.team_id in (v_teen_a, v_teen_b);
  insert into public.tournament_rosters (tournament_id, team_id, profile_id) values (v_kids, v_teen_b, t.u(84)::uuid);
  insert into public.tournament_matches (tournament_id, round, slot, team_a_id, team_b_id, format)
  values (v_kids, 1, 0, v_teen_a, v_teen_b, 'bo1') returning id into v_match;
  perform public.gg_tournament_ready_match(v_match, t.u(70)::uuid);
  select conversation_id into v_conv from public.tournament_matches where id = v_match;
  perform t.check('F1 the match chat has the teens and the teen organiser, not the adult',
    (select count(*) = 11 and bool_and(public.gg_age_band(profile_id) = 'teen')
       from public.conversation_members where conversation_id = v_conv));

  -- in-game ids: a shared chat does not cross bands
  insert into public.conversation_members (conversation_id, profile_id) values (v_conv, t.u(54)::uuid);
  perform t.check('F1 game ids: a chat does not show a teen''s ids to an adult',
    t.val(t.u(54), format('select public.gg_can_see_game_ids(%L)', t.u(61))) = 'false');
  perform t.check('F1 game ids: nor an adult''s to a teen',
    t.val(t.u(61), format('select public.gg_can_see_game_ids(%L)', t.u(54))) = 'false');
  perform t.check('F1 game ids: teammates in the chat still see each other',
    t.val(t.u(61), format('select public.gg_can_see_game_ids(%L)', t.u(66))) = 'true');

  -- scrim: the roster changes between request and accept
  insert into public.scrims (game_id, host_team_id, region, scheduled_at, format, created_by)
  values ('valorant', v_teen_a, 'india_north', now() + interval '1 day', 'bo1', t.u(60)::uuid) returning id into v_scrim;
  insert into public.scrim_requests (scrim_id, team_id, created_by) values (v_scrim, v_teen_b, t.u(65)::uuid)
  returning id into v_req;
  insert into public.team_members (team_id, profile_id, game_id) values (v_teen_b, t.u(84)::uuid, 'valorant');
  perform t.refused('F1 accepting a scrim re-checks both rosters', t.u(60),
    format('select public.respond_scrim_request(%L, true)', v_req), m);
  delete from public.team_members where profile_id = t.u(84)::uuid;
  perform t.expect_ok('F1 and works once the adult has left', t.u(60),
    format('select public.respond_scrim_request(%L, true)', v_req));

  -- 4. reads of teams and rosters
  perform t.check('F4 an adult stranger sees no teen team, members or rosters',
    t.sees(t.u(54), format('select 1 from public.teams where id in (%L, %L)', v_teen_a, v_teen_b)) = 0
    and t.sees(t.u(54), format('select 1 from public.team_members where team_id = %L', v_teen_a)) = 0
    and t.sees(t.u(54), format('select 1 from public.tournament_rosters where tournament_id = %L', v_kids)) = 0
    and t.sees(t.u(54), format('select 1 from public.tournaments where id = %L', v_kids)) = 0);
  perform t.check('F4 a teen stranger sees the teen team, members and rosters, not the adults''',
    t.sees(t.u(70), format('select 1 from public.teams where id = %L', v_teen_a)) = 1
    and t.sees(t.u(70), format('select 1 from public.team_members where team_id = %L', v_teen_a)) = 5
    and t.sees(t.u(70), format('select 1 from public.tournament_rosters where tournament_id = %L and team_id = %L', v_kids, v_teen_a)) = 5
    and t.sees(t.u(70), format('select 1 from public.teams where id = %L', v_adult)) = 0);
end $$;

-- ── 4. two communities ──────────────────────────────────────────────────────
do $$
declare
  kid text := t.u(61);
  kid2 text := t.u(62);
  big text := t.u(54);
  fr text := t.u(55);
  md text := t.u(4);
  old text := t.u(30);
  v_post uuid;
  v_big_post uuid;
  v_reply uuid;
  v_clip uuid;
  v_big_clip uuid;
  v_dm uuid;
  n integer;
begin
  delete from public.gg_rate_events;
  insert into public.community_posts (author_id, kind, title, body) values (kid::uuid, 'question', 'Teen question', 'Body')
  returning id into v_post;
  insert into public.community_posts (author_id, kind, title, body) values (big::uuid, 'take', 'Grown post', 'Body')
  returning id into v_big_post;
  insert into public.community_replies (post_id, author_id, body) values (v_post, kid2::uuid, 'teen reply')
  returning id into v_reply;
  insert into public.clips (author_id, game_id, url, platform, video_id, title)
  values (kid::uuid, 'valorant', 'https://youtu.be/ddddddddddd', 'youtube', 'ddddddddddd', 'Teen clip') returning id into v_clip;
  insert into public.clips (author_id, game_id, url, platform, video_id, title)
  values (big::uuid, 'valorant', 'https://youtu.be/eeeeeeeeeee', 'youtube', 'eeeeeeeeeee', 'Grown clip') returning id into v_big_clip;
  insert into public.clip_comments (clip_id, author_id, body) values (v_clip, kid2::uuid, 'sick');

  perform t.check('F4 an adult cannot read a teen''s profile', t.sees(big, format('select id from public.profiles where id = %L', kid)) = 0);
  perform t.check('F4 a teen cannot read an adult''s profile', t.sees(kid, format('select id from public.profiles where id = %L', big)) = 0);
  perform t.check('F4 teen reads teen', t.sees(kid2, format('select id from public.profiles where id = %L', kid)) = 1);
  perform t.check('F4 a friend from before still sees the card', t.sees(fr, format('select id from public.profiles where id = %L', kid)) = 1);
  perform t.check('F4 a moderator sees it', t.sees(md, format('select id from public.profiles where id = %L', kid)) = 1);
  perform t.check('F4 no age step: only yourself', t.sees(old, 'select id from public.profiles') = 1);
  perform t.check('F4 posts, replies, clips and comments of teens are hidden from adults (tables)',
    t.sees(big, format('select 1 from public.community_posts where id = %L', v_post)) = 0
    and t.sees(big, format('select 1 from public.community_replies where id = %L', v_reply)) = 0
    and t.sees(big, format('select 1 from public.clips where id = %L', v_clip)) = 0
    and t.sees(big, format('select 1 from public.clip_comments where clip_id = %L', v_clip)) = 0);
  perform t.check('F4 even a friend from before is in the other community',
    t.sees(fr, format('select 1 from public.community_posts where id = %L', v_post)) = 0);
  perform t.check('F4 teens see teen content',
    t.sees(kid2, format('select 1 from public.community_posts where id = %L', v_post)) = 1
    and t.sees(kid2, format('select 1 from public.clips where id = %L', v_clip)) = 1
    and t.sees(kid, format('select 1 from public.clip_comments where clip_id = %L', v_clip)) = 1);
  perform t.check('F4 RPCs: adult gets no teen post, replies, feed or list entry',
    t.sees(big, format('select * from public.get_community_post(%L)', v_post)) = 0
    and t.sees(big, format('select * from public.list_community_replies(%L, 50, 0)', v_post)) = 0
    and position(v_post::text in t.val(big, $q$select public.list_community_posts_page('new')::text$q$)) = 0
    and position(v_clip::text in t.val(big, $q$select public.get_clip_feed_page('for_you')::text$q$)) = 0
    and t.sees(big, format($q$select j from public.list_community_posts('new', null, null, null) j where j::text like %L$q$,
                           '%' || v_post || '%')) = 0
    and t.sees(big, format($q$select j from public.get_clip_feed('for_you', null) j where j::text like %L$q$,
                           '%' || v_clip || '%')) = 0);
  perform t.check('F4 RPCs: teen gets teen content and no adult content',
    t.sees(kid2, format('select * from public.get_community_post(%L)', v_post)) = 1
    and t.sees(kid2, format('select * from public.list_community_replies(%L, 50, 0)', v_post)) = 1
    and position(v_post::text in t.val(kid2, $q$select public.list_community_posts_page('new')::text$q$)) > 0
    and position(v_clip::text in t.val(kid2, $q$select public.get_clip_feed_page('for_you')::text$q$)) > 0
    and position(v_big_post::text in t.val(kid2, $q$select public.list_community_posts_page('new')::text$q$)) = 0
    and position(v_big_clip::text in t.val(kid2, $q$select public.get_clip_feed_page('for_you')::text$q$)) = 0);

  perform t.expect_fail('F4 adult reply to a teen post', big,
    format($q$insert into public.community_replies (post_id, author_id, body) values (%L, %L, 'hi')$q$, v_post, big), 'P0002', 'Post not found');
  perform t.expect_fail('F4 adult GG on a teen post', big, format('select public.toggle_post_gg(%L)', v_post), 'P0002', 'Post not found');
  perform t.expect_fail('F4 adult GG on a teen reply', big, format('select public.toggle_reply_gg(%L)', v_reply), 'P0002', 'Reply not found');
  perform t.expect_fail('F4 adult comment on a teen clip', big, format($q$select public.add_clip_comment(%L, 'hi')$q$, v_clip), 'P0002', 'Clip not found');
  perform t.expect_fail('F4 adult GG on a teen clip', big, format('select public.toggle_clip_gg(%L)', v_clip), 'P0002', 'Clip not found');
  perform t.expect_fail('F4 teen comment on an adult clip', kid, format($q$select public.add_clip_comment(%L, 'hi')$q$, v_big_clip), 'P0002', 'Clip not found');
  perform t.expect_fail('F4 teen reply to an adult post', kid,
    format($q$insert into public.community_replies (post_id, author_id, body) values (%L, %L, 'hi')$q$, v_big_post, kid), 'P0002', 'Post not found');
  perform t.expect_ok('F4 teen comments on a teen clip', kid2, format($q$select public.add_clip_comment(%L, 'gg')$q$, v_clip));
  perform t.expect_ok('F4 teen GGs a teen post', kid2, format('select public.toggle_post_gg(%L)', v_post));
  perform t.trigger_as('F4 adult rating of a teen stranger', big,
    format($q$insert into public.teammate_ratings (rater_id, ratee_id, lfg_post_id, tags) values (%L, %L, gen_random_uuid(), '{chill}')$q$, big, kid),
    'age_band_mismatch');
  perform t.check('F4 player stats of a hidden player look like an empty history',
    (t.val(big, format('select public.get_player_stats(%L)', kid))::jsonb - 'profile_id')
    = (t.val(big, format('select public.get_player_stats(%L)', gen_random_uuid()))::jsonb - 'profile_id'));

  -- no notification about an adult ever reaches a teen
  delete from public.notifications where recipient_id in (kid::uuid, kid2::uuid);
  perform public.gg_notify(kid::uuid, 'team_invite', 'x', 'y', public.gg_route('/notifications'), big::uuid);
  perform t.check('F4 no teen notification about an adult', not exists (select 1 from public.notifications where recipient_id = kid::uuid));
  insert into public.conversations (is_group) values (false) returning id into v_dm;
  insert into public.conversation_members (conversation_id, profile_id) values (v_dm, big::uuid), (v_dm, kid::uuid);
  insert into public.messages (conversation_id, sender_id, body) values (v_dm, big::uuid, 'hello');
  perform t.check('F4 nor a message notification', not exists (select 1 from public.notifications where recipient_id = kid::uuid));
  perform public.gg_notify(kid::uuid, 'team_invite', 'x', 'y', public.gg_route('/notifications'), kid2::uuid);
  perform public.gg_notify(kid::uuid, 'team_invite', 'x', 'y', public.gg_route('/notifications'), fr::uuid, '{"k":1}');
  perform public.gg_notify(kid::uuid, 'moderation', 'x', 'y', public.gg_route('/notifications'), big::uuid,
                           p_show_actor => false, p_respect_blocks => false);
  select count(*) into n from public.notifications where recipient_id = kid::uuid;
  perform t.check('F4 teens, friends and moderation notices still arrive', n = 3, n::text);
end $$;

-- ── 5. no minor-status oracle ───────────────────────────────────────────────
do $$
declare
  big text := t.u(54);
  m text := 'age_band_mismatch';
  v_target text;
  v_team uuid;
  v_kind text;
begin
  perform t.check('F5 the discovery helpers are not in the exposed schema',
    to_regprocedure('public.can_discover_player(uuid)') is null
    and to_regprocedure('public.can_see_lfg_post(uuid, uuid, uuid)') is null
    and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'can\_%'));
  delete from public.gg_rate_events;
  v_team := t.team(54, array[54], 'Solo Stranger', 'SOL', 'cs2');
  insert into public.blocks (blocker_id, blocked_id) values (t.u(81)::uuid, big::uuid);
  foreach v_kind in array array['teen','pending teen','no age step','blocker','unknown id'] loop
    v_target := case v_kind when 'teen' then t.u(61) when 'pending teen' then t.u(17) when 'no age step' then t.u(30)
                            when 'blocker' then t.u(81) else gen_random_uuid()::text end;
    if v_kind = 'pending teen' then
      update public.profiles set birth_month = t.born(15), age_band = 'teen', consent_status = 'pending' where id = v_target::uuid;
    end if;
    perform t.refused('F5 same answer for a DM: ' || v_kind, big, format('select public.get_or_create_dm(%L)', v_target), m);
    perform t.refused('F5 same answer for a party invite: ' || v_kind, big, format('select public.invite_to_party(%L)', v_target), m);
    perform t.refused('F5 same answer for a team invite: ' || v_kind, big,
      format('select public.invite_to_team(%L, %L)', v_team, v_target), m);
  end loop;
  -- forged ids on telemetry get the plain RLS refusal whatever the target's age
  delete from public.app_errors;   -- (the earlier suite filled the 120-a-minute flood guard)
  perform t.expect_fail('F5 forged event for a teen', big,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, t.u(61)), '42501');
  perform t.expect_fail('F5 forged crash report for a teen', big,
    format($q$insert into public.app_errors (profile_id, message, platform) values (%L, 'boom', 'web')$q$, t.u(61)), '42501');
  perform t.expect_fail('F5 forged crash report for a teen, signed out', 'anon',
    format($q$insert into public.app_errors (profile_id, message, platform) values (%L, 'boom', 'web')$q$, t.u(61)), '42501');
end $$;

-- ── 8. storage queue · 11. moderator correction · 13. crash reports ─────────
do $$
declare
  md text := t.u(4);
  kid text := t.u(86);
  big text := t.u(54);
  n integer;
begin
  perform t.expect_fail('F8 players cannot read the deletion queue', big, 'select * from public.pending_storage_deletions', '42501');
  perform t.expect_ok('F8 the service role can drain it', 'service', 'update public.pending_storage_deletions set processed_at = now()');

  perform t.expect_fail('F11 a reason is required', md,
    format($q$select public.moderator_set_birth_month(%L, 1990, 1, '  ')$q$, kid), '22023', 'reason_required');
  perform t.check('F11 nothing changed without a reason', (select age_band = 'teen' from public.profiles where id = kid::uuid));
  perform t.refused('F11 a moderator cannot change their own birth month', md,
    format($q$select public.moderator_set_birth_month(%L, 1980, 1, 'typo')$q$, md), 'cannot_change_own');
  -- kid86 was approved by parentp, whose account was removed above: approve again to have an open consent
  delete from public.gg_rate_events;
  perform t.approve(t.u(55), t.code(kid));
  perform t.expect_ok('F11 teen → teen correction', md, format('select public.moderator_set_birth_month(%L, %s, 1, %L)',
    kid, extract(year from t.born(16))::int, 'ID checked'));
  perform t.check('F11 an existing consent is kept', t.consent(kid) = 'granted'
    and exists (select 1 from public.parental_consents where child_id = kid::uuid and revoked_at is null));
  perform t.expect_ok('F11 teen → adult correction', md,
    format($q$select public.moderator_set_birth_month(%L, 1990, 1, 'ID checked')$q$, kid));
  perform t.check('F11 open consents are closed as turned_18',
    exists (select 1 from public.parental_consents where child_id = kid::uuid and revoked_reason = 'turned_18')
    and not exists (select 1 from public.parental_consents where child_id = kid::uuid and revoked_at is null));
  select count(*) into n from public.gg_moderation_actions
   where moderator_id = md::uuid and target_id = kid::uuid and action = 'set_birth_month' and reason = 'ID checked';
  perform t.check('F11 both corrections are audited', n = 2, n::text);
  perform t.expect_fail('F11 players cannot read the audit log', big, 'select * from public.gg_moderation_actions', '42501');

  delete from public.app_errors;
  perform t.expect_ok('F13 a teen''s crash report is accepted', t.u(61),
    $q$insert into public.app_errors (message, platform) values ('teen crash', 'android')$q$);
  perform t.expect_ok('F13 also with their id filled in', t.u(61),
    format($q$insert into public.app_errors (profile_id, message, platform) values (%L, 'teen crash 2', 'android')$q$, t.u(61)));
  insert into public.app_errors (profile_id, message, platform) values (t.u(61)::uuid, 'server side', 'web');
  perform t.check('F13 no account id is stored for a teen',
    (select count(*) = 3 and bool_and(profile_id is null) from public.app_errors));
  perform t.expect_ok('F13 adult crash report', big, $q$insert into public.app_errors (message, platform) values ('adult crash', 'ios')$q$);
  perform t.check('F13 adults keep it', (select profile_id = big::uuid from public.app_errors where message = 'adult crash'));
end $$;

-- ── 9. purge incomplete sign-ups ────────────────────────────────────────────
do $$
declare
  v_n integer;
begin
  update public.gg_age_gate_settings set enabled_at = now() - interval '100 days';
  delete from auth.users where id in (t.u(50)::uuid, t.u(51)::uuid);   -- profiles removed in section 10
  insert into auth.users (id, email, created_at) values
    (t.u(90)::uuid, 'p90@age.invalid', now() - interval '10 days'),   -- no profile, old        → purged
    (t.u(91)::uuid, 'p91@age.invalid', now() - interval '1 day');     -- no profile, recent     → kept
  perform t.mk(92, 'nostep92');     -- profile without the age step, created after the gate      → purged
  perform t.mk(93, 'legacy93');     -- profile without the age step, from before the gate        → kept
  perform t.mk(94, 'finished94');   -- finished the age step                                     → kept
  update auth.users set created_at = now() - interval '10 days' where id in (t.u(92)::uuid, t.u(94)::uuid);
  update auth.users set created_at = now() - interval '200 days' where id = t.u(93)::uuid;
  update public.profiles set birth_month = t.born(15), age_band = 'teen', consent_status = 'pending' where id = t.u(94)::uuid;

  perform t.expect_fail('F9 players cannot purge', t.u(54), 'select public.purge_incomplete_signups()', '42501');
  perform t.expect_fail('F9 p_days below 1 is refused', 'service', 'select public.purge_incomplete_signups(0)', '22023');
  v_n := t.val('service', 'select public.purge_incomplete_signups()')::integer;
  perform t.check('F9 the two abandoned sign-ups are removed', v_n = 2
    and not exists (select 1 from auth.users where id in (t.u(90)::uuid, t.u(92)::uuid))
    and not exists (select 1 from public.profiles where id = t.u(92)::uuid), v_n::text);
  perform t.check('F9 recent, pre-gate and finished accounts stay',
    (select count(*) = 3 from auth.users where id in (t.u(91)::uuid, t.u(93)::uuid, t.u(94)::uuid)));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 11. Chats, party, team stats and notifications across bands
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  big text := t.u(100);
  kid text := t.u(101);
  kid2 text := t.u(102);
  fr text := t.u(103);
  v_old uuid;
  v_kids uuid;
  v_friend uuid;
  v_group uuid;
  v_party uuid;
  v_team uuid;
  v jsonb;
  q text := 'select to_jsonb(c) from public.list_my_conversations() c where conversation_id = %L';
  msg text := 'select 1 from public.messages where conversation_id = %L';
begin
  perform t.adult(100, 'big100');
  perform t.teen(101, 'kid101');
  perform t.teen(102, 'kid102');
  perform t.adult(103, 'friend103');
  update public.profiles set avatar_url = 'https://example.invalid/a.png' where id in (big::uuid, kid::uuid, kid2::uuid, fr::uuid);
  perform t.friends(103, 101);

  insert into public.conversations (is_group) values (false) returning id into v_old;
  insert into public.conversations (is_group) values (false) returning id into v_kids;
  insert into public.conversations (is_group) values (false) returning id into v_friend;
  insert into public.conversations (is_group, title) values (true, 'Mixed squad') returning id into v_group;
  insert into public.conversation_members (conversation_id, profile_id) values
    (v_old, big::uuid), (v_old, kid::uuid), (v_kids, kid::uuid), (v_kids, kid2::uuid),
    (v_friend, fr::uuid), (v_friend, kid::uuid), (v_group, big::uuid), (v_group, kid::uuid), (v_group, kid2::uuid);
  update public.conversation_members set last_read_at = now() - interval '1 hour'
   where conversation_id in (v_old, v_kids, v_friend, v_group);
  insert into public.messages (conversation_id, sender_id, body, created_at) values
    (v_old, big::uuid, 'from the adult', now() - interval '2 minutes'), (v_old, kid::uuid, 'from the teen', now()),
    (v_kids, kid2::uuid, 'teen to teen', now()), (v_friend, kid::uuid, 'to my friend', now()),
    (v_group, kid2::uuid, 'teen in a group', now());

  v := t.val(big, format(q, v_old))::jsonb;
  perform t.check('chat list: an adult gets nothing about a teen partner', v ->> 'title' = 'Player'
    and v -> 'avatar_url' = 'null'::jsonb and v -> 'other_profile_id' = 'null'::jsonb
    and v -> 'last_message' = 'null'::jsonb and (v ->> 'unread_count')::int = 0, v::text);
  v := t.val(kid, format(q, v_old))::jsonb;
  perform t.check('chat list: nor the teen about the adult', v ->> 'title' = 'Player'
    and v -> 'avatar_url' = 'null'::jsonb and v -> 'other_profile_id' = 'null'::jsonb
    and v -> 'last_message' = 'null'::jsonb and (v ->> 'unread_count')::int = 0, v::text);
  v := t.val(kid, format(q, v_kids))::jsonb;
  perform t.check('chat list: same band is unchanged', v ->> 'title' = 'Kid102' and v ->> 'other_profile_id' = kid2
    and v ->> 'avatar_url' is not null and v ->> 'last_message' = 'teen to teen' and (v ->> 'unread_count')::int = 1, v::text);
  v := t.val(fr, format(q, v_friend))::jsonb;
  perform t.check('chat list: friends across bands are unchanged', v ->> 'title' = 'Kid101' and v ->> 'other_profile_id' = kid
    and v ->> 'last_message' = 'to my friend', v::text);
  v := t.val(big, format(q, v_group))::jsonb;
  perform t.check('chat list: no group preview of a teen for an adult', v ->> 'title' = 'Mixed squad'
    and v -> 'last_message' = 'null'::jsonb and (v ->> 'unread_count')::int = 0, v::text);
  perform t.check('chat list: teens keep the group preview',
    t.val(kid, format(q, v_group))::jsonb ->> 'last_message' = 'teen in a group');

  perform t.check('messages: an adult reads only their own side of an old thread with a teen',
    t.sees(big, format(msg, v_old)) = 1 and t.sees(big, format(msg, v_group)) = 0);
  perform t.check('messages: the teen keeps both sides, to be able to report', t.sees(kid, format(msg, v_old)) = 2);
  perform t.check('messages: friends read everything', t.sees(fr, format(msg, v_friend)) = 1);

  -- party
  insert into public.parties (leader_id) values (big::uuid) returning id into v_party;
  insert into public.party_members (party_id, profile_id) values (v_party, big::uuid), (v_party, kid::uuid);
  insert into public.party_invites (party_id, from_id, to_id) values (v_party, big::uuid, kid2::uuid);
  v := t.val(big, 'select public.get_my_party()')::jsonb;
  perform t.check('party: a teen member and invitee are nameless to an adult',
    (select bool_and(x -> 'username' = 'null'::jsonb and x -> 'display_name' = 'null'::jsonb and x -> 'avatar_url' = 'null'::jsonb)
       from (select m as x from jsonb_array_elements(v -> 'members') m where m ->> 'profile_id' = kid
             union all select i from jsonb_array_elements(v -> 'invites') i) z)
    and jsonb_array_length(v -> 'invites') = 1
    and exists (select 1 from jsonb_array_elements(v -> 'members') m where m ->> 'username' = 'big100'), v::text);

  -- team stats
  select id into v_team from public.teams where tag = 'TAL';
  perform t.expect_fail('team stats: a teen team does not exist for an adult', big,
    format('select public.get_team_stats(%L)', v_team), 'P0002', 'Team not found');
  perform t.expect_ok('team stats: teens can read it', kid, format('select public.get_team_stats(%L)', v_team));

  -- notifications stored from before, and new ones
  delete from public.notifications where recipient_id in (big::uuid, fr::uuid);
  insert into public.notifications (recipient_id, type, title, data) values
    (big::uuid, 'team_invite', 'Kid101 did something', jsonb_build_object('actor_id', kid)),
    (big::uuid, 'moderation', 'From moderation', '{}'),
    (fr::uuid, 'team_invite', 'Kid101 did something', jsonb_build_object('actor_id', kid));
  perform t.check('notifications: a teen actor is hidden from an adult, moderation is not',
    t.sees(big, 'select title from public.notifications') = 1
    and t.val(big, 'select public.count_unread_notifications()')::int = 1);
  perform t.check('notifications: a friend still sees it', t.sees(fr, 'select title from public.notifications') = 1);
  delete from public.notifications where recipient_id = big::uuid;
  perform public.gg_notify(big::uuid, 'team_invite', 'x', 'y', public.gg_route('/notifications'), kid::uuid);
  perform t.check('notifications: none is created for an adult about a teen stranger',
    not exists (select 1 from public.notifications where recipient_id = big::uuid));
end $$;

-- ── Summary ─────────────────────────────────────────────────────────────────────────────────────────
select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'age consent tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'age consent tests failed: % of %', v_failed, v_total;
  end if;
end $$;
