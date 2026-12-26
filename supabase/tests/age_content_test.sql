-- Tests for 0021_age_and_content.sql: age step, safety settings, friends-only DMs, words, sensitive content,
-- telemetry, deletion and privileges.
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
create function t.prefs(p_who text) returns jsonb language sql as $$
  select t.val(p_who, 'select public.get_safety_prefs()')::jsonb
$$;
create function t.sees(p_who text, p_query text) returns integer language sql as $$
  select t.val(p_who, 'select count(*) from (' || p_query || ') q')::integer
$$;
-- Is this id anywhere in what a read RPC returns to the player?
create function t.has(p_who text, p_rpc text, p_id uuid) returns boolean language sql as $$
  select position(p_id::text in coalesce(t.val(p_who, 'select jsonb_agg(j)::text from ' || p_rpc || ' j'), '')) > 0
$$;
-- The same for the paged RPCs, which return one jsonb document.
create function t.paged(p_who text, p_call text, p_id uuid) returns boolean language sql as $$
  select position(p_id::text in coalesce(t.val(p_who, 'select (' || p_call || ')::text'), '')) > 0
$$;
create function t.msg(p_conv uuid, p_sender text, p_body text default 'hi') returns text language sql immutable as $$
  select format('insert into public.messages (conversation_id, sender_id, body) values (%L, %L, %L)', p_conv, p_sender, p_body)
$$;

-- ── Fixtures ────────────────────────────────────────────────────────────────────────────────────────
-- 1–3 adults (3 is a moderator), 11–13 teens, 30–31 players who have not done the age step,
-- 40 under-13, 41 auth user without a profile.
do $$
declare
  i integer;
begin
  for i in 1 .. 3 loop perform t.mk(i, 'adult' || i); end loop;
  for i in 11 .. 13 loop perform t.mk(i, 'teen' || i); end loop;
  perform t.mk(30, 'legacy30');
  perform t.mk(31, 'legacy31');
  perform t.mk(40, 'kid40');
  insert into auth.users (id, email) values (t.u(41)::uuid, 'nopro@age.invalid');
  insert into public.moderators (profile_id) values (t.u(3)::uuid);
  delete from public.gg_rate_events;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Before the age step
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  n30 text := t.u(30);
  n31 text := t.u(31);
  a text := 'age_required';
  v jsonb;
begin
  v := t.prefs(n30);
  perform t.check('no age: prefs say the step is missing, safe defaults',
    v = '{"filter_language": true, "show_sensitive": false, "dm_policy": "everyone", "age_band": null}'::jsonb, v::text);
  perform t.refused('no age: community post', n30,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Hello', 'A normal body')$q$, n30), a);
  perform t.refused('no age: DM', n30, format('select public.get_or_create_dm(%L)', n31), a);
  perform t.refused('no age: squad finder', n30, $q$select * from public.find_squadmates('valorant', null, null, null, 30)$q$, a);
  perform t.refused('no age: LFG post', n30,
    format($q$insert into public.lfg_posts (author_id, game_id, title, region, language) values (%L, 'valorant', 'Need one', 'india_north', 'en')$q$, n30), a);
  perform t.refused('no age: friend request', n30,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', n30, n31), a);
  perform t.refused('no age: clip', n30,
    $q$select public.post_clip('https://www.youtube.com/watch?v=aaaaaaaaaaa', 'valorant', 'My clip', null, null)$q$, a);
  perform t.refused('no age: party invite', n30, format('select public.invite_to_party(%L)', n31), a);
  perform t.refused('no age: create team', n30, $q$select public.create_team('valorant', 'Legacy Team', 'LGC', 'india_north')$q$, a);
  perform t.refused('no age: cannot switch on sensitive content', n30, 'select public.set_safety_prefs(p_show_sensitive => true)', a);
  perform t.expect_ok('no age: can read the community', n30, $q$select public.list_community_posts_page('new')$q$);
  perform t.expect_ok('no age: blocking works', n30,
    format('insert into public.blocks (blocker_id, blocked_id) values (%L, %L)', n30, t.u(2)));
  perform t.expect_ok('no age: reporting works, with the nsfw reason', n30,
    format($q$insert into public.reports (reporter_id, target_type, target_id, reason) values (%L, 'profile', %L, 'nsfw')$q$, n30, t.u(2)));
  perform t.expect_fail('unknown report reasons are still refused', n30,
    format($q$insert into public.reports (reporter_id, target_type, target_id, reason) values (%L, 'profile', %L, 'boring')$q$, n30, t.u(2)), '23514');
  perform t.check('nsfw has a label', public.gg_reason_label('nsfw') = 'Sexual or NSFW content');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. The age step
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  t11 text := t.u(11);
  kid text := t.u(40);
  nop text := t.u(41);
  n30 text := t.u(30);
  md text := t.u(3);
  i integer;
  v jsonb;
begin
  -- month-based edges: a birthday counts only once the whole birth month has passed
  perform t.refused('13th birth month is this month: still 12', kid, t.age_sql(t.born(13)), 'under_13');
  perform t.refused('12 years old', kid, t.age_sql(t.born(12)), 'under_13');
  perform t.refused('born this month', kid, t.age_sql(t.born(0)), 'under_13');
  perform t.check('under_13: nothing stored',
    (select birth_month is null and age_band is null and terms_version is null and terms_accepted_at is null
       from public.profiles where id = kid::uuid)
    and not exists (select 1 from public.gg_rate_events where profile_id = kid::uuid));
  v := t.val(a1, t.age_sql(t.born(18, 1)))::jsonb;
  perform t.check('18 years + 1 month → adult', v = '{"age_band": "adult", "saved": true}'::jsonb, v::text);
  v := t.val(t11, t.age_sql(t.born(13, 1)))::jsonb;
  perform t.check('13 years + 1 month → teen', v = '{"age_band": "teen", "saved": true}'::jsonb, v::text);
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
  perform t.refused('a locked account typing an under-13 date gets "locked"', a1, t.age_sql(t.born(5)), 'birth_month_locked');
  perform t.expect_ok('same month again records newer terms', a1, t.age_sql(t.born(18, 1), 'v2'));
  perform t.check('terms version updated', (select terms_version = 'v2' from public.profiles where id = a1::uuid));
  delete from public.gg_rate_events;
  for i in 1 .. 10 loop perform t.exec(a1, t.age_sql(t.born(18, 1), 'v2')); end loop;
  perform t.refused('the age step is rate limited', a1, t.age_sql(t.born(18, 1), 'v2'), 'rate_limited');

  -- before the profile row exists: check only
  v := t.val(nop, t.age_sql(t.born(15)))::jsonb;
  perform t.check('no profile yet: checked, not saved', v = '{"age_band": "teen", "saved": false}'::jsonb, v::text);
  perform t.refused('no profile yet: under 13 refused', nop, t.age_sql(t.born(11)), 'under_13');
  perform t.check('no profile yet: no row created', not exists (select 1 from public.profiles where id = nop::uuid));

  -- private and server-written
  perform t.expect_fail('players cannot read age_band', a1, format('select age_band from public.profiles where id = %L', t11), '42501');
  perform t.expect_fail('players cannot read birth_month', a1, format('select birth_month from public.profiles where id = %L', t11), '42501');
  perform t.expect_fail('players cannot set their own age_band', t11,
    format($q$update public.profiles set age_band = 'adult' where id = %L$q$, t11), '42501');
  perform t.expect_fail('players cannot insert a profile with an age_band', nop,
    format($q$insert into public.profiles (id, username, display_name, region, age_band) values (%L, 'sneaky', 'S', 'india_north', 'adult')$q$, nop), '42501');
  perform t.check('the owner sees their own band', t.val(t11, 'select public.get_my_profile()')::jsonb ->> 'age_band' = 'teen');

  delete from public.gg_rate_events;
  perform t.exec(t.u(2), t.age_sql(t.born(30)));
  perform t.exec(md, t.age_sql(t.born(30)));
  perform t.exec(t.u(13), t.age_sql(t.born(15)));

  -- a teen who has had a birthday is an adult without any job
  update public.profiles set birth_month = t.born(18, 1) where id = t.u(13)::uuid;
  perform t.check('turning 18 takes effect on read', t.prefs(t.u(13)) ->> 'age_band' = 'adult');
  update public.profiles set birth_month = t.born(15) where id = t.u(13)::uuid;

  -- moderator correction
  perform t.expect_fail('players cannot correct birth months', a1,
    format($q$select public.moderator_set_birth_month(%L, 2000, 1, 'ID checked')$q$, t11), '42501');
  perform t.expect_fail('a correction needs a reason', md,
    format($q$select public.moderator_set_birth_month(%L, 1990, 1, ' ')$q$, t.u(13)), '22023', 'reason_required');
  perform t.refused('a moderator cannot change their own', md,
    $q$select public.moderator_set_birth_month('00000000-0000-0000-0000-000000000303', 1980, 1, 'typo')$q$, 'cannot_change_own');
  perform t.refused('a correction cannot record under 13', md,
    format($q$select public.moderator_set_birth_month(%L, %s, 1, 'ID checked')$q$, t.u(13), extract(year from t.born(10))::int), 'under_13');
  v := t.val(md, format($q$select public.moderator_set_birth_month(%L, 1990, 5, 'ID checked by support')$q$, t.u(13)))::jsonb;
  perform t.check('moderator corrects a teen to an adult', v = '{"age_band": "adult", "saved": true}'::jsonb
    and (select birth_month = '1990-05-01' from public.profiles where id = t.u(13)::uuid), v::text);
  perform t.check('the correction is audited', exists (select 1 from public.gg_moderation_actions
    where moderator_id = md::uuid and target_id = t.u(13)::uuid and action = 'set_birth_month' and reason = 'ID checked by support'));
  perform t.expect_ok('back to teen', md,
    format($q$select public.moderator_set_birth_month(%L, %s, 1, 'undo')$q$, t.u(13), extract(year from t.born(15))::int));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. One community: teens and adults see and reach each other
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  t11 text := t.u(11);
  v_post uuid;
  i integer;
  v jsonb;
begin
  delete from public.gg_rate_events;
  perform t.check('players see each other''s cards', t.sees(a1, format('select id from public.profiles where id = %L', t11)) = 1);
  insert into public.community_posts (author_id, kind, title, body) values (t11::uuid, 'take', 'Teen post', 'Body') returning id into v_post;
  perform t.check('adults see teens'' posts', t.has(a1, 'public.list_community_posts(''new'', null, null, null)', v_post));
  perform t.expect_ok('adults can reply', a1,
    format($q$insert into public.community_replies (post_id, author_id, body) values (%L, %L, 'nice')$q$, v_post, a1));
  perform t.expect_ok('friend requests cross ages', a1,
    format('insert into public.friendships (requester_id, addressee_id) values (%L, %L)', a1, t.u(13)));
  foreach i in array array[1, 11, 30] loop
    insert into public.profile_games (profile_id, game_id) values (t.u(i)::uuid, 'cs2') on conflict do nothing;
  end loop;
  v := t.val(t11, $q$select coalesce(jsonb_agg(j), '[]'::jsonb) from public.find_squadmates('cs2', null, null, null, 100) j$q$)::jsonb;
  -- 0025: players who haven't done the age step are hidden (they can't accept an invite yet).
  perform t.check('squad finder returns every age, but not players who have not done the step',
    (select count(*) from jsonb_array_elements(v) x where x -> 'profile' ->> 'id' = a1) = 1
    and (select count(*) from jsonb_array_elements(v) x where x -> 'profile' ->> 'id' = t.u(30)) = 0);
  perform t.check('squad finder never returns the private columns',
    not ((v -> 0 -> 'profile') ?| array['birth_month','age_band','terms_version','terms_accepted_at','banned_until']));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Safety settings and friends-only DMs
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  a2 text := t.u(2);
  t11 text := t.u(11);
  t12 text := t.u(12);
  t13 text := t.u(13);
  d text := 'dm_not_allowed';
  v jsonb;
  v_conv uuid;
  v_conv2 uuid;
  v_group uuid;
begin
  v := t.prefs(a1);
  perform t.check('adult defaults', v = '{"filter_language": true, "show_sensitive": false, "dm_policy": "everyone", "age_band": "adult"}'::jsonb, v::text);
  v := t.prefs(t11);
  perform t.check('teen defaults', v = '{"filter_language": true, "show_sensitive": false, "dm_policy": "friends", "age_band": "teen"}'::jsonb, v::text);
  perform t.refused('a teen cannot switch on sensitive content', t11,
    'select public.set_safety_prefs(false, true, ''everyone'')', 'not_allowed_for_teens');
  perform t.check('and nothing else changed with that call', t.prefs(t11) ->> 'filter_language' = 'true'
    and t.prefs(t11) ->> 'dm_policy' = 'friends');
  v := t.val(t12, 'select public.set_safety_prefs(p_filter_language => false)')::jsonb;
  perform t.check('a teen can switch the filter off; the DM default stays', v ->> 'filter_language' = 'false'
    and v ->> 'dm_policy' = 'friends' and v ->> 'show_sensitive' = 'false', v::text);
  v := t.val(t12, 'select public.set_safety_prefs(p_show_sensitive => false, p_dm_policy => ''everyone'')')::jsonb;
  perform t.check('a teen can open their DMs; unchanged values are kept', v ->> 'dm_policy' = 'everyone'
    and v ->> 'filter_language' = 'false', v::text);
  v := t.val(a2, 'select public.set_safety_prefs(true, true, ''friends'')')::jsonb;
  perform t.check('an adult can show sensitive content and limit DMs', v ->> 'show_sensitive' = 'true' and v ->> 'dm_policy' = 'friends', v::text);
  update public.profiles set birth_month = t.born(15), age_band = 'teen' where id = a2::uuid;
  perform t.check('a band corrected to teen forces sensitive content off', t.prefs(a2) ->> 'show_sensitive' = 'false');
  update public.profiles set birth_month = t.born(30), age_band = 'adult' where id = a2::uuid;
  perform t.expect_fail('unknown DM policy refused', a1, 'select public.set_safety_prefs(p_dm_policy => ''nobody'')', '22023', 'invalid_dm_policy');
  perform t.check('players read only their own settings row',
    t.sees(t11, 'select * from public.user_safety_prefs') = 0 and t.sees(t12, 'select * from public.user_safety_prefs') = 1);
  perform t.expect_fail('players cannot write settings directly', t11,
    format('insert into public.user_safety_prefs (profile_id, show_sensitive) values (%L, true)', t11), '42501');
  perform t.expect_fail('nor update them', t12, 'update public.user_safety_prefs set show_sensitive = true', '42501');

  -- friends-only
  delete from public.gg_rate_events;
  perform t.refused('a stranger cannot open a DM with a teen', a1, format('select public.get_or_create_dm(%L)', t11), d);
  perform t.refused('a teen stranger neither', t13, format('select public.get_or_create_dm(%L)', t11), d);
  perform t.refused('same answer for an adult who chose friends-only', a1, format('select public.get_or_create_dm(%L)', a2), d);
  perform t.check('no empty thread is left behind', not exists (select 1 from public.conversation_members a
    join public.conversation_members b using (conversation_id) where a.profile_id = a1::uuid and b.profile_id = t11::uuid));
  perform t.expect_ok('a stranger can DM a teen who allows everyone', a1, format('select public.get_or_create_dm(%L)', t12));

  -- the friends-only player starts the chat: the other side can answer
  v_conv := t.val(t11, format('select public.get_or_create_dm(%L)', a1))::uuid;
  perform t.refused('before the teen writes, the other side cannot', a1, t.msg(v_conv, a1), d);
  perform t.expect_ok('the teen writes first', t11, t.msg(v_conv, t11));
  perform t.expect_ok('then the other side can answer', a1, t.msg(v_conv, a1));

  -- friends
  insert into public.friendships (requester_id, addressee_id, status) values (a1::uuid, a2::uuid, 'accepted');
  v_conv2 := t.val(a1, format('select public.get_or_create_dm(%L)', a2))::uuid;
  perform t.expect_ok('friends can message a friends-only player', a1, t.msg(v_conv2, a1));

  -- switching to friends-only stops a stranger who was never answered
  v_conv := t.val(a1, format('select public.get_or_create_dm(%L)', t12))::uuid;
  perform t.expect_ok('while the teen allows everyone, a stranger can write', a1, t.msg(v_conv, a1));
  perform t.exec(t12, 'select public.set_safety_prefs(p_dm_policy => ''friends'')');
  perform t.refused('after switching to friends-only, they cannot', a1, t.msg(v_conv, a1), d);
  perform t.expect_fail('a message into someone else''s thread gets the plain RLS refusal', t13, t.msg(v_conv, t13), '42501');

  -- group chats are unaffected
  insert into public.conversations (is_group, title) values (true, 'Squad') returning id into v_group;
  insert into public.conversation_members (conversation_id, profile_id) values (v_group, a1::uuid), (v_group, t11::uuid);
  perform t.expect_ok('group chat with a friends-only teen', a1, t.msg(v_group, a1));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Words
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  t11 text := t.u(11);
  v_words text[];
begin
  delete from public.gg_rate_events;
  perform t.expect_ok('mild words are accepted', a1,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Damn that shit', 'what the fuck, bhai')$q$, a1));
  perform t.check('and stored as typed', exists (select 1 from public.community_posts
    where author_id = a1::uuid and title = 'Damn that shit' and body = 'what the fuck, bhai'));
  perform t.refused('severe slurs are still blocked for adults', a1,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'Hello', 'you n1gg3r')$q$, a1), 'blocked_content');
  perform t.refused('and for teens, in a DM or anywhere', t11,
    format($q$insert into public.community_posts (author_id, kind, title, body) values (%L, 'take', 'madarchod', 'x')$q$, t11), 'blocked_content');
  perform t.refused('threats are blocked in clip titles', a1,
    $q$select public.post_clip('https://youtu.be/fffffffffff', 'valorant', 'i will rape', null, null)$q$, 'blocked_content');
  perform t.check('severe words the term list does not cover are still masked',
    public.gg_clean_text('that chamar मादरचोद said shit') = 'that c***** म****** said shit',
    public.gg_clean_text('that chamar मादरचोद said shit'));
  v_words := array(select jsonb_array_elements_text(t.val(t11, 'select to_jsonb(public.get_filter_words())')::jsonb));
  perform t.check('get_filter_words: the mild words', array['shit','fuck','ass','lund'] <@ v_words, array_length(v_words, 1)::text);
  perform t.check('get_filter_words: no slurs or severe entries',
    not (v_words && array['nigger','faggot','chamar','madarchod','chutiya','kys','मादरचोद']));
  perform t.expect_fail('players still cannot read the word table', a1, 'select * from public.gg_blocked_words', '42501');
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Sensitive content
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  a2 text := t.u(2);
  md text := t.u(3);
  t11 text := t.u(11);
  n30 text := t.u(30);
  v_clip uuid;
  v_clip2 uuid;
  v_post uuid;
  v_post2 uuid;
  v_reply uuid;
  v_who text;
  v jsonb;
begin
  delete from public.gg_rate_events;
  v_clip := t.val(a1, $q$select public.post_clip('https://youtu.be/ggggggggggg', 'cs2', 'Gory clip', null, null, true)$q$)::uuid;
  v_clip2 := t.val(a1, $q$select public.post_clip(p_url => 'https://youtu.be/hhhhhhhhhhh', p_game_id => 'cs2',
    p_title => 'Plain clip', p_caption => null, p_tournament_id => null)$q$)::uuid;
  perform t.check('post_clip: flag set by the author, false by default',
    (select is_sensitive from public.clips where id = v_clip) and not (select is_sensitive from public.clips where id = v_clip2));
  perform t.expect_ok('a post can be flagged when created', a1,
    format($q$insert into public.community_posts (author_id, kind, title, body, is_sensitive) values (%L, 'take', 'Mature talk', 'Body', true)$q$, a1));
  select id into v_post from public.community_posts where title = 'Mature talk';
  insert into public.community_posts (author_id, kind, title, body) values (a1::uuid, 'take', 'Plain talk', 'Body') returning id into v_post2;
  perform t.expect_ok('a reply can be flagged', a1,
    format($q$insert into public.community_replies (post_id, author_id, body, is_sensitive) values (%L, %L, 'mature reply', true)$q$, v_post2, a1));
  select id into v_reply from public.community_replies where body = 'mature reply';
  insert into public.clip_comments (clip_id, author_id, body) values (v_clip, a1::uuid, 'wow');

  foreach v_who in array array[t11, n30] loop
    perform t.check('hidden (feeds, lists, single reads): ' || v_who,
      not t.has(v_who, 'public.get_clip_feed(''for_you'', ''cs2'')', v_clip)
      and t.has(v_who, 'public.get_clip_feed(''for_you'', ''cs2'')', v_clip2)
      and not t.paged(v_who, 'public.get_clip_feed_page(''for_you'', ''cs2'')', v_clip)
      and t.paged(v_who, 'public.get_clip_feed_page(''for_you'', ''cs2'')', v_clip2)
      and not t.has(v_who, 'public.list_community_posts(''new'', null, null, null)', v_post)
      and t.has(v_who, 'public.list_community_posts(''new'', null, null, null)', v_post2)
      and not t.paged(v_who, 'public.list_community_posts_page(''new'')', v_post)
      and t.sees(v_who, format('select * from public.get_community_post(%L)', v_post)) = 0
      and not t.has(v_who, format('public.list_community_replies(%L)', v_post2), v_reply));
    perform t.check('hidden (direct table reads): ' || v_who,
      t.sees(v_who, format('select 1 from public.clips where id = %L', v_clip)) = 0
      and t.sees(v_who, format('select 1 from public.clip_comments where clip_id = %L', v_clip)) = 0
      and t.sees(v_who, format('select 1 from public.community_posts where id = %L', v_post)) = 0
      and t.sees(v_who, format('select 1 from public.community_replies where id = %L', v_reply)) = 0
      and t.sees(v_who, format('select 1 from public.clips where id = %L', v_clip2)) = 1);
  end loop;

  foreach v_who in array array[a2, md] loop
    perform t.check('adults and moderators get them: ' || v_who,
      t.has(v_who, 'public.get_clip_feed(''for_you'', ''cs2'')', v_clip)
      and t.paged(v_who, 'public.list_community_posts_page(''new'')', v_post)
      and t.sees(v_who, format('select * from public.get_community_post(%L)', v_post)) = 1
      and t.sees(v_who, format('select 1 from public.clips where id = %L', v_clip)) = 1
      and t.sees(v_who, format('select 1 from public.community_replies where id = %L', v_reply)) = 1);
  end loop;
  v := t.val(a2, format('select public.get_community_post(%L)', v_post))::jsonb;
  perform t.check('the flag comes back so the app can blur', v -> 'post' ->> 'is_sensitive' = 'true', v::text);
  perform t.check('clip items carry it too', (select (j ->> 'is_sensitive')::boolean from jsonb_array_elements(
      t.val(a2, 'select public.get_clip_feed_page(''for_you'', ''cs2'')')::jsonb -> 'items') j where j ->> 'id' = v_clip::text));
  perform t.check('reply items carry it', t.val(a2, format(
    $q$select j -> 'reply' ->> 'is_sensitive' from public.list_community_replies(%L) j where j -> 'reply' ->> 'id' = %L$q$, v_post2, v_reply)) = 'true');

  -- author edits, moderator overrides
  perform t.expect_ok('the author can unflag their own post', a1,
    format('update public.community_posts set is_sensitive = false where id = %L', v_post));
  perform t.check('unflagged → visible to teens', t.sees(t11, format('select * from public.get_community_post(%L)', v_post)) = 1);
  perform t.expect_fail('players cannot use the moderator RPC', a1,
    format($q$select public.set_content_sensitive('clip', %L, false, 'mine')$q$, v_clip), '42501');
  perform t.expect_fail('it needs a reason', md,
    format($q$select public.set_content_sensitive('post', %L, true, '')$q$, v_post), '22023', 'reason_required');
  perform t.expect_fail('unknown kind refused', md,
    format($q$select public.set_content_sensitive('story', %L, true, 'why not')$q$, v_post), '22023');
  perform t.expect_fail('unknown id', md, $q$select public.set_content_sensitive('clip', gen_random_uuid(), true, 'why not')$q$, 'P0002');
  perform t.expect_ok('a moderator flags a post', md,
    format($q$select public.set_content_sensitive('post', %L, true, 'graphic')$q$, v_post));
  perform t.expect_ok('a moderator flags a clip', md,
    format($q$select public.set_content_sensitive('clip', %L, true, 'graphic')$q$, v_clip2));
  perform t.expect_ok('a moderator flags a reply', md,
    format($q$select public.set_content_sensitive('reply', %L, true, 'graphic')$q$, v_reply));
  perform t.expect_ok('the author''s edit still goes through', a1,
    format($q$update public.community_posts set body = 'edited', is_sensitive = false where id = %L$q$, v_post));
  perform t.check('but the moderator''s flag stays', (select is_sensitive and body = 'edited' from public.community_posts where id = v_post));
  perform t.check('the clip is now hidden from teens', t.sees(t11, format('select 1 from public.clips where id = %L', v_clip2)) = 0);
  perform t.expect_fail('authors cannot touch the lock', a1,
    format('update public.community_posts set sensitive_locked = false where id = %L', v_post), '42501');
  perform t.expect_ok('a moderator unflags', md,
    format($q$select public.set_content_sensitive('clip', %L, false, 'appeal upheld')$q$, v_clip2));
  perform t.check('visible again', t.sees(t11, format('select 1 from public.clips where id = %L', v_clip2)) = 1);
  perform t.check('moderator actions are audited', (select count(*) from public.gg_moderation_actions
    where moderator_id = md::uuid and action = 'set_sensitive') = 4);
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
  perform t.check('no events are stored for teens',
    not exists (select 1 from public.app_events where profile_id in (select id from public.profiles where age_band = 'teen')));
  perform t.expect_ok('adult event insert', a1,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, a1));
  perform t.check('adult events are stored', exists (select 1 from public.app_events where profile_id = a1::uuid and name = 'app_open'));
  perform t.expect_fail('a forged id gets the plain RLS refusal', a1,
    format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, t11), '42501');

  delete from public.app_errors;   -- (the earlier suite fills the 120-a-minute flood guard)
  perform t.expect_ok('a teen''s crash report is accepted', t11,
    format($q$insert into public.app_errors (profile_id, message, platform) values (%L, 'teen crash', 'android')$q$, t11));
  perform t.check('without the account id', (select count(*) = 1 and bool_and(profile_id is null) from public.app_errors));
  perform t.expect_fail('a forged crash report is refused', 'anon',
    format($q$insert into public.app_errors (profile_id, message, platform) values (%L, 'boom', 'web')$q$, t11), '42501');

  perform t.exec(n31, format($q$insert into public.app_events (profile_id, name) values (%L, 'app_open')$q$, n31));
  delete from public.gg_rate_events;
  perform t.exec(n31, t.age_sql(t.born(14)));
  perform t.check('earlier events are deleted when the player turns out to be a teen',
    not exists (select 1 from public.app_events where profile_id = n31::uuid));
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. Deletion, purge, privileges
-- ═════════════════════════════════════════════════════════════════════════════
do $$
declare
  a1 text := t.u(1);
  a2 text := t.u(2);
  v_dm uuid;
  v_n integer;
  f text;
begin
  select c.id into v_dm from public.conversations c
  join public.conversation_members m1 on m1.conversation_id = c.id and m1.profile_id = a1::uuid
  join public.conversation_members m2 on m2.conversation_id = c.id and m2.profile_id = a2::uuid
  where not c.is_group;
  insert into storage.objects (bucket_id, name) values ('avatars', a2 || '/me.png');
  perform t.expect_ok('delete_my_account', a2, 'select public.delete_my_account()');
  perform t.check('user, profile, DM and settings are gone',
    not exists (select 1 from auth.users where id = a2::uuid) and not exists (select 1 from public.profiles where id = a2::uuid)
    and v_dm is not null and not exists (select 1 from public.conversations where id = v_dm)
    and not exists (select 1 from public.user_safety_prefs where profile_id = a2::uuid));
  perform t.check('the avatar file is queued', exists (select 1 from public.pending_storage_deletions
    where bucket_id = 'avatars' and path = a2 || '/me.png' and processed_at is null));
  perform t.expect_ok('the maintenance job can drain the queue', 'service',
    'update public.pending_storage_deletions set processed_at = now()');
  perform t.expect_fail('players cannot call gg_delete_account', a1, format('select public.gg_delete_account(%L)', t.u(11)), '42501');

  update public.gg_age_gate_settings set enabled_at = now() - interval '100 days';
  insert into auth.users (id, email, created_at) values
    (t.u(90)::uuid, 'p90@age.invalid', now() - interval '10 days'),   -- no profile, old      → purged
    (t.u(91)::uuid, 'p91@age.invalid', now() - interval '1 day');     -- no profile, recent   → kept
  perform t.mk(92, 'nostep92');     -- no age step, created after the gate   → purged
  perform t.mk(93, 'legacy93');     -- no age step, from before the gate     → kept
  perform t.mk(94, 'finished94');   -- finished the age step                 → kept
  update auth.users set created_at = now() - interval '10 days' where id in (t.u(92)::uuid, t.u(94)::uuid);
  update auth.users set created_at = now() - interval '200 days' where id = t.u(93)::uuid;
  update public.profiles set birth_month = t.born(15), age_band = 'teen' where id = t.u(94)::uuid;
  perform t.expect_fail('players cannot purge', a1, 'select public.purge_incomplete_signups()', '42501');
  perform t.expect_fail('p_days below 1 is refused', 'service', 'select public.purge_incomplete_signups(0)', '22023');
  v_n := t.val('service', 'select public.purge_incomplete_signups()')::integer;
  perform t.check('the two abandoned sign-ups are removed', v_n = 2
    and not exists (select 1 from auth.users where id in (t.u(90)::uuid, t.u(92)::uuid)), v_n::text);
  perform t.check('recent, pre-gate and finished accounts stay',
    (select count(*) = 3 from auth.users where id in (t.u(91)::uuid, t.u(93)::uuid, t.u(94)::uuid)));

  foreach f in array array[
    $q$select public.complete_age_and_terms(2000, 1, 'v1')$q$,
    'select public.get_safety_prefs()',
    'select public.set_safety_prefs(false)',
    'select public.get_filter_words()',
    'select public.gg_hides_sensitive()',
    $q$select public.set_content_sensitive('clip', gen_random_uuid(), true, 'why')$q$,
    format($q$select public.moderator_set_birth_month(%L, 2000, 1, 'why')$q$, a1),
    'select public.purge_incomplete_signups()',
    format('select public.get_or_create_dm(%L)', a1),
    $q$select public.post_clip('https://youtu.be/iiiiiiiiiii', 'valorant', 'x', null, null)$q$,
    $q$select * from public.find_squadmates('cs2', null, null, null, 30)$q$,
    $q$select public.get_clip_feed_page('for_you')$q$,
    $q$select public.list_community_posts_page('new')$q$,
    format('select public.get_community_post(%L)', a1),
    'select public.delete_my_account()',
    'select * from public.user_safety_prefs',
    'select * from public.pending_storage_deletions',
    'select * from public.gg_moderation_actions',
    'select * from public.gg_age_gate_settings'
  ] loop
    perform t.expect_fail('anon refused: ' || f, 'anon', f, '42501');
  end loop;

  foreach f in array array[
    'public.gg_age_band(uuid)', 'public.gg_dm_policy(uuid)', 'public.gg_dm_allowed(uuid, uuid, uuid)',
    'public.gg_apply_birth_month(uuid, date)', 'public.gg_clean_text(text)', 'public.gg_mask_severe(text)',
    'public.gg_audit(uuid, uuid, text, text, jsonb)', 'public.gg_require_social(uuid)'] loop
    perform t.check('internal function closed to players: ' || f,
      not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'));
  end loop;
  perform t.check('new tables have RLS', (select count(*) = 4 and bool_and(relrowsecurity) from pg_class
    where oid in ('public.user_safety_prefs'::regclass, 'public.pending_storage_deletions'::regclass,
                  'public.gg_moderation_actions'::regclass, 'public.gg_age_gate_settings'::regclass)));
  perform t.check('the SECURITY DEFINER functions added or replaced here pin search_path',
    not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
                and coalesce(array_to_string(proconfig, ','), '') not like '%search_path%'
                and proname in ('gg_age_band','gg_require_social','complete_age_and_terms','set_safety_prefs',
                                'get_safety_prefs','get_filter_words','set_content_sensitive','get_or_create_dm',
                                'handle_dm_policy','post_clip','gg_hides_sensitive')));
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
  raise notice 'age + content tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'age + content tests failed: % of %', v_failed, v_total;
  end if;
end $$;
