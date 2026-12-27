-- Tests for 0043_e2ee_receipts.sql. Own fixtures: ids …17NN.

\ir helpers.sql

create function t.u(n integer) returns text language sql immutable as $$
  select '00000000-0000-0000-0000-00000000' || (1700 + n)::text
$$;
create function t.mk(n integer, p_name text) returns void language plpgsql as $$
declare
  born date := (date_trunc('month', public.gg_today()) - make_interval(years => 25))::date;
begin
  insert into auth.users (id, email) values (t.u(n)::uuid, p_name || '@e2e.invalid');
  insert into public.profiles (id, username, display_name, region) values (t.u(n)::uuid, p_name, initcap(p_name), 'india_south');
  perform t.exec(t.u(n), format('select public.complete_age_and_terms(%s, %s, %L)',
                                extract(year from born)::int, extract(month from born)::int, 'v1'));
end $$;
-- A valid-looking envelope (the server checks shape only; it can't and doesn't decrypt).
create function t.env(sk text default repeat('A', 43) || '=', rk text default repeat('B', 43) || '=') returns jsonb language sql immutable as $$
  select jsonb_build_object('v', 1, 'n', repeat('C', 32), 'c', 'Q2lwaGVydGV4dA==', 'sk', sk, 'rk', rk)
$$;

do $$
begin
  perform t.mk(1, 'e2e_alice');
  perform t.mk(2, 'e2e_bob');
  perform t.mk(3, 'e2e_carol');
  delete from public.gg_rate_events;
end $$;

do $$
declare
  v_dm   uuid;
  v_grp  uuid;
  v_key  text := 'k' || repeat('A', 42) || '=';
  v_key2 text := 'z' || repeat('B', 42) || '=';
begin
  -- Keys
  perform t.check('publishing a key → version 1', t.val(t.u(1), format('select public.publish_e2ee_key(%L)', v_key))::int = 1);
  perform t.check('the same key again keeps the version', t.val(t.u(1), format('select public.publish_e2ee_key(%L)', v_key))::int = 1);
  perform t.check('a new key bumps the version', t.val(t.u(1), format('select public.publish_e2ee_key(%L)', v_key2))::int = 2);
  perform t.expect_fail('a malformed key is refused', t.u(1), $q$select public.publish_e2ee_key('not-a-key')$q$, '22023');
  perform t.check('anyone signed in can read public keys',
    t.val(t.u(2), format('select public_key from public.e2ee_keys where profile_id = %L', t.u(1))) = v_key2);
  perform t.expect_fail('nobody writes keys directly', t.u(2),
    format('insert into public.e2ee_keys (profile_id, public_key) values (%L, %L)', t.u(2), v_key), '42501');
  perform t.expect_fail('signed out: refused', 'anon', format('select public.publish_e2ee_key(%L)', v_key), '42501');

  -- Encrypted messages in a DM
  v_dm := t.val(t.u(1), format('select public.get_or_create_dm(%L)', t.u(2)))::uuid;
  perform t.expect_ok('an encrypted DM message is stored', t.u(1),
    format($q$insert into public.messages (conversation_id, sender_id, body, is_encrypted, enc) values (%L, %L, '🔒 Encrypted message', true, %L)$q$,
           v_dm, t.u(1), t.env()));
  perform t.check('the recipient reads the envelope, never the text',
    t.val(t.u(2), format('select body from public.messages where conversation_id = %L and is_encrypted', v_dm)) = '🔒 Encrypted message'
    and t.val(t.u(2), format($q$select enc ->> 'c' from public.messages where conversation_id = %L and is_encrypted$q$, v_dm)) = 'Q2lwaGVydGV4dA==');
  perform t.expect_fail('the body must be the placeholder', t.u(1),
    format($q$insert into public.messages (conversation_id, sender_id, body, is_encrypted, enc) values (%L, %L, 'leaked text', true, %L)$q$, v_dm, t.u(1), t.env()),
    '23514');
  perform t.expect_fail('an envelope on a plain message is refused', t.u(1),
    format($q$insert into public.messages (conversation_id, sender_id, body, enc) values (%L, %L, 'hi', %L)$q$, v_dm, t.u(1), t.env()), '23514');
  perform t.expect_fail('a malformed envelope is refused', t.u(1),
    format($q$insert into public.messages (conversation_id, sender_id, body, is_encrypted, enc) values (%L, %L, '🔒 Encrypted message', true, %L)$q$,
           v_dm, t.u(1), t.env() - 'rk'), '22023');
  perform t.expect_fail('an outsider can''t post into the DM', t.u(3),
    format($q$insert into public.messages (conversation_id, sender_id, body, is_encrypted, enc) values (%L, %L, '🔒 Encrypted message', true, %L)$q$,
           v_dm, t.u(3), t.env()), '42501');

  -- Groups stay unencrypted in v1
  insert into public.conversations (is_group, title) values (true, 'E2E squad') returning id into v_grp;
  insert into public.conversation_members (conversation_id, profile_id) values (v_grp, t.u(1)::uuid), (v_grp, t.u(2)::uuid);
  perform t.expect_fail('encrypted messages are DM-only for now', t.u(1),
    format($q$insert into public.messages (conversation_id, sender_id, body, is_encrypted, enc) values (%L, %L, '🔒 Encrypted message', true, %L)$q$,
           v_grp, t.u(1), t.env()), '22023');

  -- Read receipts: members see each other's last_read_at, and the table is in realtime
  perform t.exec(t.u(2), format('select public.mark_conversation_read(%L)', v_dm));
  perform t.check('Alice sees when Bob read the chat',
    t.val(t.u(1), format('select (last_read_at is not null)::text from public.conversation_members where conversation_id = %L and profile_id = %L', v_dm, t.u(2))) = 'true');
  perform t.check('outsiders don''t',
    t.val(t.u(3), format('select count(*) from public.conversation_members where conversation_id = %L', v_dm))::int = 0);
  perform t.check('conversation_members is in the realtime publication',
    exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'conversation_members'));

  -- On-phone check list
  insert into public.gg_blocked_terms (term, pattern, severity) values ('e2etestslur', '\me2etestslur\M', 'block') on conflict do nothing;
  perform t.check('signed-in players get the severe terms',
    t.val(t.u(1), 'select (''e2etestslur'' = any (public.get_blocked_terms()))::text') = 'true');
  perform t.expect_fail('signed out: no list', 'anon', 'select public.get_blocked_terms()', '42501');

  -- Report evidence
  perform t.expect_ok('a report carries the decrypted evidence', t.u(2),
    format($q$insert into public.reports (reporter_id, target_type, target_id, reason, evidence) values (%L, 'message', (select id from public.messages where conversation_id = %L and is_encrypted limit 1), 'harassment', 'e2e_alice: you are trash')$q$,
           t.u(2), v_dm));
  perform t.expect_fail('evidence is capped at 4000 characters', t.u(2),
    format($q$insert into public.reports (reporter_id, target_type, target_id, reason, evidence) values (%L, 'profile', %L, 'spam', repeat('x', 4001))$q$,
           t.u(2), t.u(1)), '23514');
end $$;

select case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(info, '') as info
from t.results where not ok order by n;

do $$
declare
  v_total integer;
  v_failed integer;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_failed from t.results;
  raise notice 'e2ee tests: % checks, % passed, % failed', v_total, v_total - v_failed, v_failed;
  if v_failed > 0 then
    raise exception 'e2ee tests failed: % of %', v_failed, v_total;
  end if;
end $$;
