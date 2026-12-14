-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0019 – hardening: rate limits, hard toxicity filter, clip availability,
-- feed indexes, security sweep, keep-alive ping.   (docs/SECURITY.md)
--
--   1. Rate limits   – gg_rate_events + gg_rate_check(); BEFORE INSERT triggers on every write
--                      path that had no limit (message exactly 'rate_limited', SQLSTATE P0001).
--   2. Toxicity      – gg_blocked_terms (moderators only), gg_text_norm / gg_is_toxic /
--                      gg_text_check. Severe terms are REJECTED ('blocked_content', HTTP 422);
--                      'flag' terms are allowed but queued in content_flags for moderators.
--                      gg_clean_text() (0009) now runs the check first, so every RPC and trigger that
--                      masked text before now also rejects severe text.
--   3. Clips         – clips.available / checked_at, get_clip_feed hides unavailable clips,
--                      mark_clip_availability() (service role only, called by the check-clips function).
--   4. Indexes       – only the ones that were missing.
--   5. Security      – RLS everywhere, search_path everywhere, EXECUTE revoked from anon and from
--                      internal helpers, security_invoker views, telemetry flood guard.
--   6. ping()        – public read-only keep-alive for the scheduled GitHub Action.
--   7. App requests  – party voice link, wider product-event names, positive_ratings in the squad finder.
--
-- Requires 0001–0018. Idempotent: safe to run again. Drops no data (it drops two triggers' old
-- definitions and one superseded index, all re-created here).
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Rate limits
-- One generic helper: per player, per action, rolling window. The limit is checked and the
-- event recorded in the same transaction, so a rejected or failed write is never counted.
-- Error: message exactly 'rate_limited', SQLSTATE P0001, HINT 'rate_limited',
--        DETAIL = a sentence that can be shown to the player ("Try again in about 5 minutes.").
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.gg_rate_events (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  action      text not null check (char_length(action) between 1 and 60),
  created_at  timestamptz not null default now()
);
create index if not exists gg_rate_events_lookup_idx  on public.gg_rate_events (profile_id, action, created_at desc);
create index if not exists gg_rate_events_created_idx on public.gg_rate_events (created_at);

alter table public.gg_rate_events enable row level security;
revoke all on table public.gg_rate_events from public, anon, authenticated;
revoke all on sequence public.gg_rate_events_id_seq from public, anon, authenticated;
grant all on table public.gg_rate_events to service_role;
-- No policies: nobody but the server (definer functions, service role) can read or write it.

create or replace function public.gg_rate_check(
  p_profile         uuid,
  p_action          text,
  p_limit           integer,
  p_window_seconds  integer
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_count   integer;
  v_oldest  timestamptz;
  v_wait    integer;
  v_human   text;
begin
  if p_profile is null then
    return; -- server-side rows with no owner are not rate limited
  end if;

  -- Serialise this player's checks for this action so two parallel requests cannot both pass.
  perform pg_advisory_xact_lock(hashtextextended('gg_rate:' || p_profile::text || ':' || p_action, 0));

  select count(*), min(created_at) into v_count, v_oldest
  from public.gg_rate_events
  where profile_id = p_profile
    and action = p_action
    and created_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    v_wait := greatest(1, ceil(extract(epoch from
                (v_oldest + make_interval(secs => p_window_seconds) - now())))::integer);
    v_human := case when v_wait < 60   then v_wait || ' seconds'
                    when v_wait < 3600 then ceil(v_wait / 60.0)::integer || ' minutes'
                    else ceil(v_wait / 3600.0)::integer || ' hours' end;
    raise exception 'rate_limited'
      using errcode = 'P0001',
            detail  = 'You''re doing that too often. Try again in about ' || v_human || '.',
            hint    = 'rate_limited';
  end if;

  insert into public.gg_rate_events (profile_id, action) values (p_profile, p_action);

  -- Housekeeping: windows are at most one day, so two days of history is plenty.
  if random() < 0.01 then
    delete from public.gg_rate_events where created_at < now() - interval '2 days';
  end if;
end;
$$;
revoke all on function public.gg_rate_check(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.gg_rate_check(uuid, text, integer, integer) to service_role;

-- Trigger glue. Arguments: action, limit, window in seconds, name of the column that holds the player.
create or replace function public.handle_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.gg_rate_check(
    nullif(to_jsonb(new) ->> tg_argv[3], '')::uuid,
    tg_argv[0], tg_argv[1]::integer, tg_argv[2]::integer);
  return new;
end;
$$;
revoke all on function public.handle_rate_limit() from public, anon, authenticated;

-- The limits (the one place to change them; edit and re-run this file).
-- Clips (10/day) and clip comments (30/hour) already have stricter limits inside post_clip /
-- add_clip_comment (0017); the burst limits below also cover writes that bypass those RPCs.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- table                action               limit  window_s  player column
      ('scrims',               'post_scrim',           6,    3600, 'created_by'),
      ('scrim_requests',       'request_scrim',       20,    3600, 'created_by'),
      ('teams',                'create_team',          5,   86400, 'captain_id'),
      ('team_invites',         'invite_to_team',      30,    3600, 'invited_by'),
      ('tournaments',          'create_tournament',    3,   86400, 'organiser_id'),
      ('tournament_teams',     'register_team',       10,    3600, 'registered_by'),
      ('party_invites',        'invite_to_party',     20,    3600, 'from_id'),
      ('organiser_applications','apply_to_organise',   3,   86400, 'profile_id'),
      ('clips',                'post_clip',           10,    3600, 'author_id'),
      ('clip_comments',        'clip_comment',        30,     600, 'author_id'),
      ('community_posts',      'community_post',      10,    3600, 'author_id'),
      ('community_replies',    'community_reply',     30,     600, 'author_id'),
      ('messages',             'chat_message',        60,      60, 'sender_id'),
      ('lfg_posts',            'lfg_post',            10,    3600, 'author_id'),
      ('lfg_requests',         'lfg_request',         30,    3600, 'requester_id'),
      ('friendships',          'friend_request',      30,    3600, 'requester_id'),
      ('reports',              'report',              20,    3600, 'reporter_id')
    ) as v (tbl, action, lim, win, col)
  loop
    -- "a1_" sorts before the masking triggers from 0009, so a rejected write costs nothing else.
    execute format('drop trigger if exists %I on public.%I', r.tbl || '_a1_rate_limit', r.tbl);
    execute format(
      'create trigger %I before insert on public.%I for each row execute function public.handle_rate_limit(%L, %L, %L, %L)',
      r.tbl || '_a1_rate_limit', r.tbl, r.action, r.lim::text, r.win::text, r.col);
  end loop;
end;
$$;

-- Re-registering a withdrawn team is an UPDATE, so it needs its own trigger.
drop trigger if exists tournament_teams_a1_rate_limit_rereg on public.tournament_teams;
create trigger tournament_teams_a1_rate_limit_rereg
  before update of status on public.tournament_teams
  for each row
  when (new.status = 'registered' and old.status is distinct from 'registered')
  execute function public.handle_rate_limit('register_team', '10', '3600', 'registered_by');

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Toxicity filter
-- gg_text_norm("N 1 g g 3 r") = "nigger": lowercase, accents / zero-width characters removed,
-- look-alike Cyrillic letters, leetspeak (0 1 3 4 5 7 @ $ and "!" inside a word), single letters
-- separated by spaces/dots/dashes joined ("n.i.g.g.e.r"). Terms match as WHOLE WORDS (or whole
-- phrases) with stretched letters allowed ("niiigger"), so "class", "assassin" and "Scunthorpe"
-- are never touched. Digits only translate inside tokens that contain a letter ("455" stays "455").
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.gg_blocked_terms (
  term        text primary key check (term ~ '^[a-z0-9]+( [a-z0-9]+)*$' and char_length(term) between 2 and 60),
  pattern     text not null,
  severity    text not null default 'block' check (severity in ('block', 'flag')),
  category    text not null default 'slur' check (category ~ '^[a-z_]{2,30}$'),
  created_at  timestamptz not null default now()
);

create or replace function public.gg_text_norm(p_text text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v       text;
  toks    text[];
  tok     text;
  run     text := '';
  run_n   integer := 0;
  k       integer;
  out_t   text[] := '{}';
begin
  if p_text is null or p_text = '' then
    return '';
  end if;
  v := lower(normalize(left(p_text, 20000), NFKD));
  -- combining accents, soft hyphen, zero-width and bidi control characters
  v := regexp_replace(v, '[\u0300-\u036f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]', '', 'g');
  -- Cyrillic look-alikes: а е о р с х у і → a e o p c x y i
  v := translate(v, chr(1072) || chr(1077) || chr(1086) || chr(1088) || chr(1089) || chr(1093) || chr(1091) || chr(1110),
                    'aeopcxyi');
  v := regexp_replace(v, '(?<=[a-z])!(?=[a-z])', 'i', 'g');
  toks := regexp_split_to_array(v, '[^a-z0-9@$]+');

  -- The trailing NULL flushes the last run of single characters.
  foreach tok in array array_append(toks, null) loop
    if tok is not null and char_length(tok) = 1 then
      run := run || tok;
      run_n := run_n + 1;
      continue;
    end if;
    if run_n > 0 then
      if run_n >= 3 and run ~ '[a-z]' then
        -- "n i g g e r" → "nigger"; also every suffix, so "u r a n i g g e r" still finds "nigger".
        for k in 0 .. least(run_n - 3, 40) loop
          out_t := out_t || translate(substr(run, k + 1), '@$013457', 'asoieast');
        end loop;
      else
        out_t := out_t || string_to_array(run, null);
      end if;
      run := '';
      run_n := 0;
    end if;
    if tok is not null and tok <> '' then
      out_t := out_t || case when tok ~ '[a-z]' then translate(tok, '@$013457', 'asoieast') else tok end;
    end if;
  end loop;
  return array_to_string(out_t, ' ');
end;
$$;

-- Keep the stored pattern in sync with the term. Moderators only type (term, severity, category).
create or replace function public.handle_blocked_term_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.term := public.gg_text_norm(new.term);
  -- every letter may be repeated; an optional plural "s"; whole words only (single spaces around)
  new.pattern := ' ' || regexp_replace(new.term, '([a-z0-9])', '\1+', 'g') || 's? ';
  return new;
end;
$$;
revoke all on function public.handle_blocked_term_write() from public, anon, authenticated;

drop trigger if exists gg_blocked_terms_before_write on public.gg_blocked_terms;
create trigger gg_blocked_terms_before_write
  before insert or update of term on public.gg_blocked_terms
  for each row execute function public.handle_blocked_term_write();

-- Moderation queue for 'flag' matches (text is allowed, but moderators see repeat offenders).
-- Why not log the rejected ('block') attempts too? The rejection is an exception, so the whole
-- transaction (including any log row) is rolled back; those are written to the Postgres log instead
-- (look for "blocked_content user=…" in Dashboard → Logs → Postgres).
create table if not exists public.content_flags (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  source      text not null check (char_length(source) <= 80),
  category    text not null,
  excerpt     text check (excerpt is null or char_length(excerpt) <= 200),
  status      text not null default 'open' check (status in ('open', 'reviewed')),
  created_at  timestamptz not null default now()
);
create index if not exists content_flags_profile_created_idx on public.content_flags (profile_id, created_at desc);
create index if not exists content_flags_status_created_idx  on public.content_flags (status, created_at desc);

-- ── Seed list: severe terms only (slurs, hate phrases, threats, the worst Hinglish abuse) ─────────────
-- Everyday swearing ("shit", "fuck", "chut" …) is NOT here: gg_blocked_words (0009) keeps masking it.
-- Add / remove terms as a moderator:  insert into public.gg_blocked_terms (term, category) values ('word', 'slur');
-- (plain lowercase; leetspeak, stretched letters and a plural "s" are handled automatically).
insert into public.gg_blocked_terms (term, severity, category)
select t.term, t.severity, t.category
from (values
  -- slurs (English)
  ('nigger', 'block', 'slur'), ('nigga', 'block', 'slur'), ('niggaz', 'block', 'slur'),
  ('sand nigger', 'block', 'slur'), ('sandnigger', 'block', 'slur'), ('porch monkey', 'block', 'slur'),
  ('faggot', 'block', 'slur'), ('fagot', 'block', 'slur'),
  ('kike', 'block', 'slur'), ('wetback', 'block', 'slur'), ('gook', 'block', 'slur'),
  ('ching chong', 'block', 'slur'), ('towelhead', 'block', 'slur'), ('raghead', 'block', 'slur'),
  ('paki', 'block', 'slur'), ('cunt', 'block', 'slur'),
  -- hate / extremism / threats
  ('heil hitler', 'block', 'hate'), ('sieg heil', 'block', 'hate'), ('white power', 'block', 'hate'),
  ('gas the jews', 'block', 'hate'), ('kill all jews', 'block', 'hate'), ('hitler was right', 'block', 'hate'),
  ('rape you', 'block', 'threat'), ('rape u', 'block', 'threat'), ('raping you', 'block', 'threat'),
  ('i will rape', 'block', 'threat'), ('i ll rape', 'block', 'threat'),
  -- Hindi / Hinglish (romanised) severe abuse
  ('madarchod', 'block', 'abuse_hi'), ('maderchod', 'block', 'abuse_hi'), ('madharchod', 'block', 'abuse_hi'),
  ('behenchod', 'block', 'abuse_hi'), ('behanchod', 'block', 'abuse_hi'), ('bhenchod', 'block', 'abuse_hi'),
  ('behnchod', 'block', 'abuse_hi'), ('bhanchod', 'block', 'abuse_hi'), ('benchod', 'block', 'abuse_hi'),
  ('betichod', 'block', 'abuse_hi'),
  ('bhosdike', 'block', 'abuse_hi'), ('bhosadike', 'block', 'abuse_hi'), ('bhosdiwale', 'block', 'abuse_hi'),
  ('bhosdika', 'block', 'abuse_hi'), ('bsdk', 'block', 'abuse_hi'), ('mkc', 'block', 'abuse_hi'),
  ('chutiya', 'block', 'abuse_hi'), ('chutiye', 'block', 'abuse_hi'), ('chootiya', 'block', 'abuse_hi'),
  ('chutia', 'block', 'abuse_hi'), ('chutiyapa', 'block', 'abuse_hi'),
  ('gandu', 'block', 'abuse_hi'), ('gaandu', 'block', 'abuse_hi'),
  ('lavde', 'block', 'abuse_hi'), ('lawde', 'block', 'abuse_hi'),
  ('maa ki chut', 'block', 'abuse_hi'), ('maa ka bhosda', 'block', 'abuse_hi'),
  ('behen ke lode', 'block', 'abuse_hi'), ('bhen ke lode', 'block', 'abuse_hi'),
  -- flag only (allowed, but moderators see who keeps doing it)
  ('kys', 'flag', 'self_harm'), ('kill yourself', 'flag', 'self_harm'), ('kill urself', 'flag', 'self_harm'),
  ('hang yourself', 'flag', 'self_harm'), ('go die', 'flag', 'self_harm'),
  ('teri maa ki', 'flag', 'abuse_hi')
) as t (term, severity, category)
on conflict (term) do nothing;

-- ── The checks ──────────────────────────────────────────────────────────────────────────────────────
-- 'block' | 'flag' | null. Internal.
create or replace function public.gg_text_severity(p_text text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with n as (select ' ' || public.gg_text_norm(p_text) || ' ' as s)
  select t.severity
  from n
  join public.gg_blocked_terms t on n.s ~ t.pattern
  order by (t.severity = 'block') desc
  limit 1;
$$;

-- True when the text contains a severe ('block') term.
create or replace function public.gg_is_toxic(p_text text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.gg_text_severity(p_text) = 'block', false);
$$;

-- Reject severe text; queue 'flag' matches for moderators. p_source is "table.column" for the log.
create or replace function public.gg_text_check(p_user uuid, p_source text, p_text text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_norm  text;
  v_sev   text;
  v_cat   text;
begin
  if p_text is null or btrim(p_text) = '' then
    return;
  end if;
  v_norm := ' ' || public.gg_text_norm(p_text) || ' ';
  select t.severity, t.category into v_sev, v_cat
  from public.gg_blocked_terms t
  where v_norm ~ t.pattern
  order by (t.severity = 'block') desc
  limit 1;
  if v_sev is null then
    return;
  end if;

  if v_sev = 'block' then
    raise log 'blocked_content user=% source=% category=%', p_user, p_source, v_cat;
    raise exception 'blocked_content'
      using errcode = 'P0001',
            detail  = 'That contains language that isn''t allowed on Vinq. Please rephrase it.',
            hint    = 'blocked_content';
  end if;

  insert into public.content_flags (profile_id, source, category, excerpt)
  select p_user, left(coalesce(p_source, 'text'), 80), v_cat, left(p_text, 200)
  where p_user is not null and exists (select 1 from public.profiles p where p.id = p_user);
end;
$$;

-- gg_clean_text (0009) was "mask abuse". It still masks, but severe text is now rejected first. Every
-- RPC and masking trigger that already called it (messages, LFG, community, profiles, clips, comments,
-- teams, scrims, tournaments, organiser applications) is covered without touching their bodies.
-- The previous masking-only body lives on as gg_mask_text (used for Steam display names, which come
-- from Steam and must never make linking fail).
create or replace function public.gg_mask_text(p_text text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when p_text is null or p_text = '' then p_text else (
    -- Split into alternating word / non-word chunks; joining them gives the original back.
    with tok as (
      select t.m[1] as w, t.m[2] as sep, t.ord,
             translate(lower(normalize(t.m[1], NFC)), '@4$5013', 'aassoie') as n
      from regexp_matches(p_text, '([[:alnum:]@$\u0900-\u097f]+)|([^[:alnum:]@$\u0900-\u097f]+)', 'g')
           with ordinality as t (m, ord)
    )
    select string_agg(
      case when tok.w is null then tok.sep
           when char_length(tok.w) >= 2 and tok.w !~ '^[0-9]+$' and exists (
             select 1 from public.gg_blocked_words b
             where b.word = any (array[
               tok.n,
               regexp_replace(tok.n, '(.)\1{2,}', '\1', 'g'),
               regexp_replace(tok.n, '(.)\1{2,}', '\1\1', 'g'),
               case when char_length(tok.n) > 3 and tok.n like '%s'  then left(tok.n, -1) end,
               case when char_length(tok.n) > 4 and tok.n like '%es' then left(tok.n, -2) end]))
             then left(tok.w, 1) || repeat('*', char_length(tok.w) - 1)
           else tok.w end,
      '' order by tok.ord)
    from tok) end;
$$;

create or replace function public.gg_clean_text(p_text text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.gg_text_check(auth.uid(), 'user_text', p_text);
  return public.gg_mask_text(p_text);
end;
$$;

create or replace function public.handle_steam_persona_mask()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.persona_name := public.gg_mask_text(new.persona_name);
  return new;
end;
$$;

revoke all on function public.gg_text_norm(text)                      from public, anon, authenticated;
revoke all on function public.gg_text_severity(text)                  from public, anon, authenticated;
revoke all on function public.gg_is_toxic(text)                       from public, anon, authenticated;
revoke all on function public.gg_text_check(uuid, text, text)         from public, anon, authenticated;
revoke all on function public.gg_mask_text(text)                      from public, anon, authenticated;
revoke all on function public.gg_clean_text(text)                     from public, anon, authenticated;
revoke all on function public.handle_steam_persona_mask()             from public, anon, authenticated;
grant execute on function public.gg_text_norm(text), public.gg_text_severity(text), public.gg_is_toxic(text),
                          public.gg_text_check(uuid, text, text)      to service_role;

-- Guard triggers for text that is not already masked (and so not already checked) by 0009:
-- username, team names, clip / scrim / tournament / organiser text, theme names.
-- Arguments: the column that holds the player, then the text columns. On UPDATE only changed columns are checked.
create or replace function public.handle_text_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := nullif(to_jsonb(new) ->> tg_argv[0], '')::uuid;
  v_new   text;
  i       integer;
begin
  for i in 1 .. tg_nargs - 1 loop
    v_new := to_jsonb(new) ->> tg_argv[i];
    if v_new is null then
      continue;
    end if;
    if tg_op = 'UPDATE' and v_new is not distinct from (to_jsonb(old) ->> tg_argv[i]) then
      continue;
    end if;
    perform public.gg_text_check(v_user, tg_table_name || '.' || tg_argv[i], v_new);
  end loop;
  return new;
end;
$$;
revoke all on function public.handle_text_guard() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- table                  player column  text columns
      ('profiles',               'id',            array['username']),
      ('clips',                  'author_id',     array['title', 'caption']),
      ('clip_comments',          'author_id',     array['body']),
      ('teams',                  'captain_id',    array['name']),
      ('scrims',                 'created_by',    array['notes']),
      ('scrim_requests',         'created_by',    array['message']),
      ('tournaments',            'organiser_id',  array['name', 'description', 'prize']),
      ('organiser_applications', 'profile_id',    array['org_name', 'about']),
      ('custom_themes',          'owner_id',      array['name'])
    ) as v (tbl, usercol, cols)
  loop
    execute format('drop trigger if exists %I on public.%I', r.tbl || '_a2_text_guard', r.tbl);
    -- custom_themes rows are inserted by the service role (AI-generated names): only user edits are checked.
    execute format(
      'create trigger %I before %s on public.%I for each row execute function public.handle_text_guard(%s)',
      r.tbl || '_a2_text_guard',
      case when r.tbl = 'custom_themes' then 'update of name' else 'insert or update of ' || array_to_string(r.cols, ', ') end,
      r.tbl,
      (select string_agg(quote_literal(x), ', ') from unnest(array[r.usercol] || r.cols) as x));
  end loop;
end;
$$;

-- ── Who can see / edit what ─────────────────────────────────────────────────────────────────────────
alter table public.gg_blocked_terms enable row level security;
alter table public.content_flags    enable row level security;
revoke all on table public.gg_blocked_terms, public.content_flags from public, anon, authenticated;
grant all on table public.gg_blocked_terms, public.content_flags to service_role;
grant select, delete                           on public.gg_blocked_terms to authenticated;
grant insert (term, severity, category)        on public.gg_blocked_terms to authenticated;
grant update (term, severity, category)        on public.gg_blocked_terms to authenticated;
grant select                                   on public.content_flags    to authenticated;
grant update (status)                          on public.content_flags    to authenticated;

drop policy if exists gg_blocked_terms_mod_select on public.gg_blocked_terms;
create policy gg_blocked_terms_mod_select on public.gg_blocked_terms
  for select to authenticated using (public.is_moderator(auth.uid()));
drop policy if exists gg_blocked_terms_mod_insert on public.gg_blocked_terms;
create policy gg_blocked_terms_mod_insert on public.gg_blocked_terms
  for insert to authenticated with check (public.is_moderator(auth.uid()));
drop policy if exists gg_blocked_terms_mod_update on public.gg_blocked_terms;
create policy gg_blocked_terms_mod_update on public.gg_blocked_terms
  for update to authenticated using (public.is_moderator(auth.uid())) with check (public.is_moderator(auth.uid()));
drop policy if exists gg_blocked_terms_mod_delete on public.gg_blocked_terms;
create policy gg_blocked_terms_mod_delete on public.gg_blocked_terms
  for delete to authenticated using (public.is_moderator(auth.uid()));

drop policy if exists content_flags_mod_select on public.content_flags;
create policy content_flags_mod_select on public.content_flags
  for select to authenticated using (public.is_moderator(auth.uid()));
drop policy if exists content_flags_mod_update on public.content_flags;
create policy content_flags_mod_update on public.content_flags
  for update to authenticated using (public.is_moderator(auth.uid())) with check (public.is_moderator(auth.uid()));

-- Repeat offenders. security_invoker: the view obeys content_flags' policy, so only moderators get rows.
create or replace view public.content_flag_offenders
with (security_invoker = true) as
select f.profile_id,
       count(*)                                              as flags_total,
       count(*) filter (where f.created_at > now() - interval '30 days') as flags_30d,
       count(*) filter (where f.status = 'open')             as flags_open,
       max(f.created_at)                                     as last_flag_at
from public.content_flags f
group by f.profile_id;
revoke all on public.content_flag_offenders from public, anon, authenticated;
grant select on public.content_flag_offenders to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Clip availability (checked by the check-clips Edge Function)
-- ═════════════════════════════════════════════════════════════════════════════

alter table public.clips add column if not exists available  boolean not null default true;
alter table public.clips add column if not exists checked_at timestamptz;

-- "Clips needing a check": never checked first, then the longest ago.
create index if not exists clips_check_idx
  on public.clips (checked_at asc nulls first, created_at)
  where removed_at is null;

-- Everyone sees available clips; the author still sees (and can delete) their own unavailable clip.
drop policy if exists clips_select on public.clips;
create policy clips_select on public.clips
  for select to authenticated
  using (removed_at is null
         and (available or author_id = auth.uid())
         and not public.is_blocked_between(auth.uid(), author_id));

-- Same as 0017 (signature, snapshot logic, shape, order) + unavailable clips are hidden.
create or replace function public.get_clip_feed(
  p_feed     text,
  p_game_id  text,
  p_limit    integer default 20,
  p_offset   integer default 0,
  p_as_of    timestamptz default now()
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor(true);
  v_game  text := nullif(btrim(coalesce(p_game_id, '')), '');
  v_lim   integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_off   integer := greatest(coalesce(p_offset, 0), 0);
  v_as_of timestamptz := coalesce(p_as_of, now());
begin
  if p_feed is null or p_feed not in ('for_you','squad','cups') then
    raise exception 'Unknown feed: %', coalesce(p_feed, 'null') using errcode = '22023';
  end if;

  return query
  select public.gg_clip_json(c, me)
  from public.clips c
  where c.removed_at is null
    and c.available
    and c.created_at <= v_as_of
    and (v_game is null or c.game_id = v_game)
    and not exists (select 1 from public.blocks b
                    where (b.blocker_id = me and b.blocked_id = c.author_id)
                       or (b.blocker_id = c.author_id and b.blocked_id = me))
    and case p_feed
          when 'for_you' then c.created_at > v_as_of - interval '30 days'
          when 'cups'    then c.tournament_id is not null
          when 'squad'   then c.author_id <> me and (
                 exists (select 1 from public.friendships f
                         where f.status = 'accepted'
                           and ((f.requester_id = me and f.addressee_id = c.author_id)
                             or (f.addressee_id = me and f.requester_id = c.author_id)))
              or exists (select 1 from public.team_members a
                         join public.team_members t on t.team_id = a.team_id
                         where a.profile_id = me and t.profile_id = c.author_id))
        end
  order by
    case when p_feed = 'for_you' then
      (c.gg_count + 2 * c.comment_count + 1)::double precision
        / power(greatest(extract(epoch from (v_as_of - c.created_at)), 0) / 3600.0 + 2, 1.5)
    end desc nulls last,
    c.created_at desc, c.id
  limit v_lim offset v_off;
end;
$$;
revoke all on function public.get_clip_feed(text, text, integer, integer, timestamptz) from public, anon;
grant execute on function public.get_clip_feed(text, text, integer, integer, timestamptz) to authenticated;

-- mark_clip_availability(clip, available) → boolean (true when the clip exists).
-- SERVICE ROLE ONLY (the check-clips Edge Function). EXECUTE is granted to service_role alone; the
-- body also refuses anyone who arrives with a signed-in or anonymous JWT.
create or replace function public.mark_clip_availability(p_clip_id uuid, p_available boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'Service role only' using errcode = '42501';
  end if;
  if p_clip_id is null or p_available is null then
    raise exception 'clip id and availability are required' using errcode = '22023';
  end if;
  update public.clips
     set available = p_available, checked_at = now()
   where id = p_clip_id;
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;
revoke all on function public.mark_clip_availability(uuid, boolean) from public, anon, authenticated;
grant execute on function public.mark_clip_availability(uuid, boolean) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Indexes for the hot queries (existing ones were checked first; only the missing ones are added)
-- ═════════════════════════════════════════════════════════════════════════════

-- Clip feed: "created_at desc, id" is the tie-break order of get_clip_feed (squad / cups / pages).
create index if not exists clips_feed_idx
  on public.clips (created_at desc, id) where removed_at is null and available;
create index if not exists clips_game_feed_idx
  on public.clips (game_id, created_at desc, id) where removed_at is null and available;

-- Community feed: "new" order + tie-break, kind / game filters, and the "unanswered" tab.
create index if not exists community_posts_new_idx
  on public.community_posts (created_at desc, id desc);
create index if not exists community_posts_game_kind_created_idx
  on public.community_posts (game_id, kind, created_at desc);
create index if not exists community_posts_unanswered_idx
  on public.community_posts (created_at desc, id desc) where kind = 'question' and reply_count = 0;

-- Notifications: the inbox lists unread ones newest first. This one also serves the unread count, so the
-- old (recipient_id) partial index from 0008 is redundant.
create index if not exists notifications_recipient_unread_created_idx
  on public.notifications (recipient_id, created_at desc) where read_at is null;
drop index if exists public.notifications_recipient_unread_idx;

-- Lobby / party: invites I sent (RLS policy + cancel), LFG board by game.
create index if not exists party_invites_from_idx
  on public.party_invites (from_id, created_at desc);
create index if not exists lfg_posts_game_status_created_idx
  on public.lfg_posts (game_id, status, created_at desc);

-- Scrim / tournament lists by status + time (with and without a game filter).
create index if not exists scrims_status_scheduled_idx
  on public.scrims (status, scheduled_at);
create index if not exists tournaments_game_status_starts_idx
  on public.tournaments (game_id, status, starts_at);

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Requests from the app
-- ═════════════════════════════════════════════════════════════════════════════

-- 7a. Party voice channel: a Discord invite the leader pastes; members see it in get_my_party().
alter table public.parties
  add column if not exists voice_link text
  check (voice_link is null
         or voice_link ~ '^https://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]{2,32}$');

-- set_party_voice_link(p_party_id, p_url) → void. Leader only. null / '' clears it. 10 changes per hour.
create or replace function public.set_party_voice_link(p_party_id uuid, p_url text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_party  public.parties%rowtype;
  v_url    text := nullif(btrim(coalesce(p_url, '')), '');
begin
  select * into v_party from public.parties where id = p_party_id for update;
  if not found or not exists (select 1 from public.party_members
                              where party_id = p_party_id and profile_id = me) then
    raise exception 'Party not found' using errcode = 'P0002';
  end if;
  if v_party.leader_id <> me then
    raise exception 'Only the party leader can set the voice link' using errcode = '42501';
  end if;
  if v_url is not null and v_url !~ '^https://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]{2,32}$' then
    raise exception 'Paste a Discord invite link (https://discord.gg/…)' using errcode = '22023';
  end if;
  perform public.gg_rate_check(me, 'party_voice_link', 10, 3600);
  update public.parties set voice_link = v_url where id = p_party_id;
end;
$$;
revoke all on function public.set_party_voice_link(uuid, text) from public, anon;
grant execute on function public.set_party_voice_link(uuid, text) to authenticated;

-- get_my_party(): same as 0017 + voice_link.
create or replace function public.get_my_party()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor(true);
  v_party  public.parties%rowtype;
begin
  select p.* into v_party
  from public.parties p join public.party_members pm on pm.party_id = p.id
  where pm.profile_id = me;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'party_id', v_party.id,
    'leader_id', v_party.leader_id,
    'voice_link', v_party.voice_link,
    'members', coalesce((
       select jsonb_agg(jsonb_build_object(
                'profile_id', pm.profile_id, 'username', pr.username, 'display_name', pr.display_name,
                'avatar_url', pr.avatar_url, 'ready', pm.ready, 'joined_at', pm.joined_at)
              order by pm.joined_at, pm.profile_id)
       from public.party_members pm join public.profiles pr on pr.id = pm.profile_id
       where pm.party_id = v_party.id), '[]'::jsonb),
    'invites', coalesce((
       select jsonb_agg(jsonb_build_object(
                'id', i.id, 'to_id', i.to_id, 'username', pr.username, 'display_name', pr.display_name,
                'avatar_url', pr.avatar_url, 'created_at', i.created_at, 'expires_at', i.expires_at)
              order by i.created_at, i.id)
       from public.party_invites i join public.profiles pr on pr.id = i.to_id
       where i.party_id = v_party.id and i.status = 'pending' and i.expires_at > now()), '[]'::jsonb));
end;
$$;
revoke all on function public.get_my_party() from public, anon;
grant execute on function public.get_my_party() to authenticated;

-- 7b. Product events: more names (the existing ones stay). The constraint lists every allowed name,
-- the insert policy lists the ones a signed-in client may send itself (the rest are logged by the server).
do $$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.app_events'::regclass and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%app_open%'
  loop
    execute format('alter table public.app_events drop constraint %I', c.conname);
  end loop;
  alter table public.app_events add constraint app_events_name_check check (name in (
    'app_open','theme_changed','onboarding_completed',
    'signup','lobby_created','join_requested','squad_formed','message_sent',
    'community_post','community_reply','rating_given',
    'sign_up_completed','first_duo_queue','first_clip_posted','first_scrim_joined',
    'party_created','start_here_action_tapped'));
end;
$$;

drop policy if exists app_events_insert_own on public.app_events;
create policy app_events_insert_own on public.app_events
  for insert to authenticated
  with check (profile_id = auth.uid()
              and name in ('app_open','theme_changed','onboarding_completed',
                           'sign_up_completed','first_duo_queue','first_clip_posted','first_scrim_joined',
                           'party_created','start_here_action_tapped'));

-- 7c. Squad finder: same as 0011 + reputation.positive_ratings.
create or replace function public.find_squadmates(
  p_game_id     text,
  p_region      text,
  p_language    text,
  p_play_style  text,
  p_limit       integer default 30
)
returns setof jsonb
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
  if p_game_id is null then
    raise exception 'Choose a game' using errcode = '22023';
  end if;
  -- 0011: single-player story games have nobody to squad with.
  if not exists (select 1 from public.games g where g.id = p_game_id and g.squadable) then
    return;
  end if;

  return query
  with caller as (
    select p.region, p.languages, p.play_style, p.has_mic, p.play_times
    from public.profiles p where p.id = me
  ),
  candidates as (
    select pr, pg,
      coalesce(ps.xp, 0)               as xp,
      coalesce(ps.ratings_received, 0) as ratings_received,
      coalesce(ps.positive_ratings, 0) as positive_ratings,
      public.gg_top_tags(ps.good_comms, ps.chill, ps.clutch, ps.shotcaller) as top_tags,
      coalesce(array(
        select l from unnest(pr.languages) l
        where l = any (coalesce((select c.languages from caller c), '{}'::text[]))
        order by l
      ), '{}'::text[]) as shared,
      (
        case when pr.region = (select c.region from caller c) then 30 else 0 end
        + least(15 * cardinality(array(
            select l from unnest(pr.languages) l
            where l = any (coalesce((select c.languages from caller c), '{}'::text[])))), 30)
        + case when pr.play_style = (select c.play_style from caller c)
                 or 'both' in (pr.play_style, (select c.play_style from caller c))
               then 20 else 0 end
        + 5 * cardinality(array(
            select t from unnest(pr.play_times) t
            where t = any (coalesce((select c.play_times from caller c), '{}'::text[]))))
        + case when pr.has_mic and coalesce((select c.has_mic from caller c), false) then 10 else 0 end
        + least(15, coalesce(ps.positive_ratings, 0) * 2)
      ) as raw_score
    from public.profile_games pg
    join public.profiles pr on pr.id = pg.profile_id
    left join public.player_stats ps on ps.profile_id = pr.id
    where pg.game_id = p_game_id
      and pr.id <> me
      and (p_region is null or pr.region = p_region)
      and (p_language is null or p_language = any (pr.languages))
      and (p_play_style is null or pr.play_style = p_play_style or pr.play_style = 'both')
      and (pr.banned_until is null or pr.banned_until <= now())   -- 0009: hide paused players
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = pr.id)
           or (b.blocker_id = pr.id and b.blocked_id = me)
      )
  )
  select jsonb_build_object(
           'profile', to_jsonb(c.pr) - 'banned_until',
           'game', to_jsonb(c.pg),
           'match_score', least(c.raw_score, 100),
           'shared_languages', to_jsonb(c.shared),
           'reputation', jsonb_build_object(
             'level', public.gg_level(c.xp),
             'ratings_received', c.ratings_received,
             'positive_ratings', c.positive_ratings,
             'top_tags', c.top_tags)
         )
  from candidates c
  order by least(c.raw_score, 100) desc, (c.pr).created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$$;
revoke all on function public.find_squadmates(text, text, text, text, integer) from public, anon;
grant execute on function public.find_squadmates(text, text, text, text, integer) to authenticated;

-- 7d. Steam linking: the app scheme is vinq:// (steam-link already accepts it), but the table's check from
-- 0010 only allowed gg:// / exp:// / exps://, so every link attempt from a vinq:// build would be refused.
do $$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.steam_link_requests'::regclass and con.contype = 'c'
      and pg_get_constraintdef(con.oid) like '%redirect_to%'
  loop
    execute format('alter table public.steam_link_requests drop constraint %I', c.conname);
  end loop;
  alter table public.steam_link_requests add constraint steam_link_requests_redirect_to_check
    check (redirect_to ~ '^(vinq|gg|exp|exps)://' and char_length(redirect_to) <= 500);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Security sweep (findings and reasoning: docs/SECURITY.md)
-- ═════════════════════════════════════════════════════════════════════════════

-- 5a. Created in the dashboard, not by a migration: SECURITY DEFINER and callable through /rest/v1/rpc.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;

-- 5b. Every table in public has RLS on (no policy = no client access). Views obey the caller's RLS.
do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as rel, c.relkind
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    begin
      if r.relkind = 'v' then
        execute format('alter view %s set (security_invoker = true)', r.rel);
      elsif not (select relrowsecurity from pg_class where oid = r.rel) then
        execute format('alter table %s enable row level security', r.rel);
      end if;
    exception when others then
      raise warning 'could not harden % (%)', r.rel, sqlerrm;   -- e.g. owned by another role
    end;
  end loop;
end;
$$;

-- 5c. The anonymous role gets nothing in public except inserting crash reports (app_errors, column-limited
-- by 0009 so signed-out crashes are still reported). It also loses every sequence.
do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as rel
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
      and c.relname <> 'app_errors'
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    begin
      execute format('revoke all on table %s from anon', r.rel);
    exception when others then
      raise warning 'could not revoke anon on % (%)', r.rel, sqlerrm;
    end;
  end loop;
end;
$$;
revoke all on all sequences in schema public from anon, authenticated;

-- 5d. Function privileges.
--   • nothing in public is executable by PUBLIC / anon (ping() is granted back below),
--   • trigger functions and the internal gg_* helpers are not executable by signed-in players either
--     (helpers referenced by RLS policies, constraints, defaults or indexes keep EXECUTE: Postgres
--     evaluates those as the caller),
--   • every function pins search_path.
-- New functions created later get no automatic EXECUTE for anon / authenticated (see 5e).
do $$
declare
  r record;
begin
  for r in
    select p.oid, p.oid::regprocedure as sig, p.proname, p.prorettype = 'trigger'::regtype as is_trigger,
           exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') as has_path,
           exists (select 1 from pg_depend d
                   where d.refobjid = p.oid and d.deptype = 'n'
                     and d.classid in ('pg_policy'::regclass, 'pg_constraint'::regclass,
                                       'pg_attrdef'::regclass, 'pg_class'::regclass)) as used_by_policy
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    begin
      execute format('revoke execute on function %s from public, anon', r.sig);
      if r.is_trigger or (r.proname like 'gg\_%' and not r.used_by_policy) then
        execute format('revoke execute on function %s from authenticated', r.sig);
      end if;
      if not r.has_path then
        execute format('alter function %s set search_path = public', r.sig);
      end if;
    exception when others then
      raise warning 'could not harden function % (%)', r.sig, sqlerrm;   -- e.g. owned by another role
    end;
  end loop;
end;
$$;

-- 5e. Future functions: no automatic EXECUTE for anon / authenticated (schema-level default of the migration role).
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- 5f. Vault secrets (push URL / secret): never readable by API roles. Ignored where not permitted.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    begin
      revoke all on all tables in schema vault from anon, authenticated;
      revoke all on all functions in schema vault from anon, authenticated;
      revoke usage on schema vault from anon, authenticated;
    exception when others then
      raise notice 'vault privileges left as they are (%)', sqlerrm;
    end;
  end if;
end;
$$;

-- 5g. Telemetry flood guard. app_errors accepts inserts from signed-out devices, so one script could fill
-- the table. Beyond the cap the row is silently dropped (a crash report must never fail loudly).
create or replace function public.handle_telemetry_throttle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if tg_table_name = 'app_errors' then
    -- global: at most 120 crash reports per minute
    select count(*) into v_n from (
      select 1 from public.app_errors where created_at > now() - interval '1 minute' limit 120) s;
    if v_n >= 120 then
      return null;
    end if;
  elsif new.profile_id is not null then
    -- per player: at most 300 client events per hour
    select count(*) into v_n from (
      select 1 from public.app_events
      where profile_id = new.profile_id and created_at > now() - interval '1 hour' limit 300) s;
    if v_n >= 300 then
      return null;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_telemetry_throttle() from public, anon, authenticated;

drop trigger if exists app_errors_a1_throttle on public.app_errors;
create trigger app_errors_a1_throttle before insert on public.app_errors
  for each row execute function public.handle_telemetry_throttle();
drop trigger if exists app_events_a1_throttle on public.app_events;
create trigger app_events_a1_throttle before insert on public.app_events
  for each row execute function public.handle_telemetry_throttle();

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. ping() – keep-alive (a scheduled GitHub Action calls it so the free project does not pause)
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.ping()
returns timestamptz
language sql
stable
set search_path = public
as $$
  select now();
$$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated, service_role;
