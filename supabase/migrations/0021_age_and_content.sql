-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0021 – minimum age 13 (self-declared) and light-touch content and safety settings.
--   (docs/SECURITY.md "Age and content settings")
--
--   1. Data        – private profile columns (birth month only, never the day), safety preferences,
--                    sensitive flags, deletion queue, moderator audit.
--   2. Age step    – complete_age_and_terms, moderator_set_birth_month, the 'age_required' gate.
--   3. Settings    – get_safety_prefs / set_safety_prefs, friends-only DMs.
--   4. Words       – only severe language is blocked or masked; the app masks mild words on screen.
--   5. Sensitive   – is_sensitive on clips, posts and replies; hidden from under-18s.
--   6. Deletion    – gg_delete_account, storage deletion queue, purge_incomplete_signups.
--   7. Telemetry   – no account ids for under-18s.
--
-- Teens (13–17) and adults share one community. Functions copied from earlier migrations are unchanged
-- except for the lines marked "0021" (and the private columns find_squadmates strips).
--
-- Errors raised here: SQLSTATE P0001, message = hint = the code ('age_required', 'under_13', 'dm_not_allowed',
-- 'not_allowed_for_teens', …), detail = a sentence that can be shown to the player.
--
-- Requires 0001–0020. Idempotent: safe to run again. Drops no data.
-- If any earlier migration is ever re-run, run this file again: it replaces functions from 0003, 0006,
-- 0009, 0011, 0017, 0019 and 0020.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Data
-- ═════════════════════════════════════════════════════════════════════════════

-- PRIVATE: deliberately NOT added to the column grants of 0009 / 0020, so players can neither read nor write
-- them. The owner sees them through get_my_profile() / get_safety_prefs().
-- Existing players: birth_month and age_band stay null = "must complete the age step".
alter table public.profiles add column if not exists birth_month date
  check (birth_month is null or extract(day from birth_month) = 1);
alter table public.profiles add column if not exists age_band text
  check (age_band is null or age_band in ('adult','teen'));
alter table public.profiles add column if not exists terms_version text
  check (terms_version is null or char_length(terms_version) between 1 and 40);
alter table public.profiles add column if not exists terms_accepted_at timestamptz;

-- One row per player who changed a setting; no row = the defaults. Written only by set_safety_prefs().
-- dm_policy null = follow the age default (teen: friends, otherwise everyone).
create table if not exists public.user_safety_prefs (
  profile_id       uuid primary key references public.profiles (id) on delete cascade,
  filter_language  boolean not null default true,
  show_sensitive   boolean not null default false,
  dm_policy        text check (dm_policy in ('everyone','friends')),
  updated_at       timestamptz not null default now()
);
alter table public.user_safety_prefs enable row level security;
revoke all on table public.user_safety_prefs from public, anon, authenticated;
grant select on table public.user_safety_prefs to authenticated;
grant all on table public.user_safety_prefs to service_role;
drop policy if exists user_safety_prefs_select_own on public.user_safety_prefs;
create policy user_safety_prefs_select_own on public.user_safety_prefs
  for select to authenticated using (profile_id = auth.uid());

-- is_sensitive is set by the author when posting; sensitive_locked = a moderator set it, the author can't
-- take it off.
alter table public.clips             add column if not exists is_sensitive     boolean not null default false;
alter table public.clips             add column if not exists sensitive_locked boolean not null default false;
alter table public.community_posts   add column if not exists is_sensitive     boolean not null default false;
alter table public.community_posts   add column if not exists sensitive_locked boolean not null default false;
alter table public.community_replies add column if not exists is_sensitive     boolean not null default false;
alter table public.community_replies add column if not exists sensitive_locked boolean not null default false;
grant insert (is_sensitive), update (is_sensitive) on public.community_posts   to authenticated;
grant insert (is_sensitive), update (is_sensitive) on public.community_replies to authenticated;

alter table public.reports drop constraint if exists reports_reason_check;
alter table public.reports add constraint reports_reason_check
  check (reason in ('harassment','hate','cheating','spam','scam','inappropriate','nsfw','other'));

-- Storage files of deleted accounts. SQL cannot delete storage objects on Supabase, so the `maintenance`
-- Edge Function drains this through the Storage API and sets processed_at.
create table if not exists public.pending_storage_deletions (
  id            uuid primary key default gen_random_uuid(),
  bucket_id     text not null,
  path          text not null,
  created_at    timestamptz not null default now(),
  processed_at  timestamptz,
  constraint pending_storage_deletions_object_key unique (bucket_id, path)
);
create index if not exists pending_storage_deletions_open_idx
  on public.pending_storage_deletions (created_at) where processed_at is null;

-- Audit trail for moderator changes (birth months, sensitive flags). moderator_id null = SQL Editor.
create table if not exists public.gg_moderation_actions (
  id            uuid primary key default gen_random_uuid(),
  moderator_id  uuid,
  target_id     uuid not null,
  action        text not null check (action in ('set_birth_month','set_sensitive')),
  reason        text not null check (char_length(reason) between 3 and 500),
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

-- When the age step went live (first run of this file). purge_incomplete_signups never touches a
-- profile that existed before it.
create table if not exists public.gg_age_gate_settings (
  only_row    boolean primary key default true check (only_row),
  enabled_at  timestamptz not null default now()
);
insert into public.gg_age_gate_settings (only_row) values (true) on conflict (only_row) do nothing;

do $$
declare
  t text;
begin
  foreach t in array array['pending_storage_deletions','gg_moderation_actions','gg_age_gate_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. The age step
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function public.gg_fail(p_code text, p_detail text)
returns void
language plpgsql
volatile
set search_path = public
as $$
begin
  raise exception '%', p_code using errcode = 'P0001', hint = p_code, detail = p_detail;
end;
$$;
revoke all on function public.gg_fail(text, text) from public, anon, authenticated;

-- "Today" for age math: the last time zone to reach a new day (UTC-12), so nobody is counted older early.
create or replace function public.gg_today()
returns date
language sql
stable
set search_path = public
as $$
  select (now() at time zone 'Etc/GMT+12')::date;
$$;
revoke all on function public.gg_today() from public, anon, authenticated;

-- A birthday counts only after the whole birth month has passed.
create or replace function public.gg_age_years(p_birth_month date)
returns integer
language sql
stable
set search_path = public
as $$
  select extract(year from age(public.gg_today()::timestamp,
                               (p_birth_month + interval '1 month')::timestamp))::integer;
$$;
revoke all on function public.gg_age_years(date) from public, anon, authenticated;

-- Effective band: 'adult' | 'teen' | null (age step not done). A teen becomes an adult as soon as the birth
-- month says so, without waiting for any job to update the column.
create or replace function public.gg_age_band(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
           when p.age_band is null then null
           when p.birth_month is not null and public.gg_age_years(p.birth_month) >= 18 then 'adult'
           else p.age_band
         end
  from public.profiles p where p.id = p_uid;
$$;
revoke all on function public.gg_age_band(uuid) from public, anon, authenticated;
grant execute on function public.gg_age_band(uuid) to service_role;

create or replace function public.gg_require_social(p_uid uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.gg_age_band(p_uid) is null then
    perform public.gg_fail('age_required', 'Tell us your birth month to use this.');
  end if;
end;
$$;
revoke all on function public.gg_require_social(uuid) from public, anon, authenticated;

create or replace function public.gg_birth_month(p_year integer, p_month integer)
returns date
language plpgsql
stable
set search_path = public
as $$
declare
  v date;
begin
  if p_year is null or p_month is null or p_month not between 1 and 12 or p_year not between 1900 and 9999 then
    raise exception 'invalid_birth_date' using errcode = '22023', hint = 'invalid_birth_date';
  end if;
  v := make_date(p_year, p_month, 1);
  if v > public.gg_today() then
    raise exception 'invalid_birth_date' using errcode = '22023', hint = 'invalid_birth_date';
  end if;
  return v;
end;
$$;
revoke all on function public.gg_birth_month(integer, integer) from public, anon, authenticated;

create or replace function public.gg_apply_birth_month(p_uid uuid, p_month date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_band text := case when public.gg_age_years(p_month) >= 18 then 'adult' else 'teen' end;
begin
  update public.profiles set birth_month = p_month, age_band = v_band where id = p_uid;
  if v_band = 'teen' then
    -- no tracking of under-18s: drop what was recorded before we knew
    delete from public.app_events where profile_id = p_uid;
    update public.app_errors set profile_id = null where profile_id = p_uid;
  end if;
  return jsonb_build_object('age_band', v_band, 'saved', true);
end;
$$;
revoke all on function public.gg_apply_birth_month(uuid, date) from public, anon, authenticated;

-- complete_age_and_terms(p_birth_year, p_birth_month, p_terms_version) → {age_band, saved}
--   Under 13 → 'under_13', nothing is recorded (the app then calls delete_my_account).
--   Before the profile row exists it only checks the age (saved = false, nothing stored), so the app can
--   turn away under-13s before collecting a player card; call it again after creating the profile.
--   The birth month is set once ('birth_month_locked' afterwards). Calling again with the same month
--   records a newer terms version.
create or replace function public.complete_age_and_terms(
  p_birth_year     integer,
  p_birth_month    integer,
  p_terms_version  text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_terms  text := btrim(coalesce(p_terms_version, ''));
  v_month  date;
  v_old    date;
  v_has    boolean;
  v_res    jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if char_length(v_terms) not between 1 and 40 then
    raise exception 'invalid_terms_version' using errcode = '22023', hint = 'invalid_terms_version';
  end if;
  v_month := public.gg_birth_month(p_birth_year, p_birth_month);

  select birth_month into v_old from public.profiles where id = me for update;
  v_has := found;
  -- Checked before the age, so a second attempt can never turn into "under_13, delete the account".
  if v_old is not null and v_old <> v_month then
    perform public.gg_fail('birth_month_locked', 'Your birth month is already set. Contact support to correct it.');
  end if;
  if public.gg_age_years(v_month) < 13 then
    perform public.gg_fail('under_13', 'You need to be at least 13 to use Vinq.');
  end if;

  if not v_has then
    return jsonb_build_object('age_band',
      case when public.gg_age_years(v_month) >= 18 then 'adult' else 'teen' end, 'saved', false);
  end if;

  perform public.gg_rate_check(me, 'age_step', 10, 3600);
  v_res := public.gg_apply_birth_month(me, v_month);
  update public.profiles set terms_version = v_terms, terms_accepted_at = now() where id = me;
  return v_res;
end;
$$;
revoke all on function public.complete_age_and_terms(integer, integer, text) from public, anon;
grant execute on function public.complete_age_and_terms(integer, integer, text) to authenticated;

create or replace function public.gg_audit(
  p_moderator uuid, p_target uuid, p_action text, p_reason text, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'reason_required' using errcode = '22023', hint = 'reason_required',
      detail = 'Give a reason (3–500 characters).';
  end if;
  insert into public.gg_moderation_actions (moderator_id, target_id, action, reason, details)
  values (p_moderator, p_target, p_action, btrim(p_reason), coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function public.gg_audit(uuid, uuid, text, text, jsonb) from public, anon, authenticated;

-- moderator_set_birth_month(p_profile_id, p_birth_year, p_birth_month, p_reason) → {age_band, saved}
-- Support corrections only, never your own. Audited. Under 13 is refused: delete that account instead.
create or replace function public.moderator_set_birth_month(
  p_profile_id   uuid,
  p_birth_year   integer,
  p_birth_month  integer,
  p_reason       text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_require_moderator();
  v_month  date := public.gg_birth_month(p_birth_year, p_birth_month);
  v_old    date;
begin
  if p_profile_id = me then
    perform public.gg_fail('cannot_change_own', 'Ask another moderator to correct your own birth month.');
  end if;
  select birth_month into v_old from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'Player not found' using errcode = 'P0002';
  end if;
  if public.gg_age_years(v_month) < 13 then
    perform public.gg_fail('under_13', 'That is under 13. Delete the account instead.');
  end if;
  perform public.gg_audit(me, p_profile_id, 'set_birth_month', p_reason,
                          jsonb_build_object('from', v_old, 'to', v_month));
  return public.gg_apply_birth_month(p_profile_id, v_month);
end;
$$;
revoke all on function public.moderator_set_birth_month(uuid, integer, integer, text) from public, anon;
grant execute on function public.moderator_set_birth_month(uuid, integer, integer, text) to authenticated;

-- Social writes need the age step ('age_required'). Triggers judge the signed-in caller only; server code
-- without a player JWT is not gated. Not gated: blocks, reports, feedback (safety), deletes, declines,
-- closing a lobby, the player card itself (onboarding needs it).
create or replace function public.handle_age_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    perform public.gg_require_social(auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function public.handle_age_gate() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- table                   trigger suffix       timing                           function and arguments                              when
      ('clips',                  'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('clip_comments',          'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('clip_ggs',               'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('community_posts',        'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('community_posts',        'a0_age_gate_edit',  'update of title, body, solved_reply_id', 'handle_age_gate()',
         'new.title is distinct from old.title or new.body is distinct from old.body '
         || 'or (new.solved_reply_id is not null and new.solved_reply_id is distinct from old.solved_reply_id)'),
      ('community_replies',      'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('community_replies',      'a0_age_gate_edit',  'update of body',                'handle_age_gate()',  'new.body is distinct from old.body'),
      ('community_post_ggs',     'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('community_reply_ggs',    'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('messages',               'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('lfg_posts',              'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('lfg_posts',              'a0_age_gate_edit',  'update',                        'handle_age_gate()',
         'new.title is distinct from old.title or new.description is distinct from old.description '
         || 'or new.expires_at > old.expires_at or (new.status = ''open'' and old.status <> ''open'')'),
      ('lfg_requests',           'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('lfg_requests',           'a0_age_gate_edit',  'update of status',              'handle_age_gate()',
         'new.status = ''accepted'' and old.status is distinct from ''accepted'''),
      ('friendships',            'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('friendships',            'a0_age_gate_edit',  'update of status',              'handle_age_gate()',
         'new.status = ''accepted'' and old.status is distinct from ''accepted'''),
      ('party_invites',          'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('party_members',          'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('parties',                'a0_age_gate_edit',  'update of voice_link',          'handle_age_gate()',
         'new.voice_link is not null and new.voice_link is distinct from old.voice_link'),
      ('teams',                  'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('team_invites',           'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('team_members',           'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('scrims',                 'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('scrims',                 'a0_age_gate_edit',  'update of stream_url',          'handle_age_gate()',
         'new.stream_url is not null and new.stream_url is distinct from old.stream_url'),
      ('scrim_requests',         'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('scrim_requests',         'a0_age_gate_edit',  'update of status',              'handle_age_gate()',
         'new.status in (''pending'', ''accepted'') and old.status is distinct from new.status'),
      ('scrim_lobby',            'a0_age_gate',       'insert',                        'handle_age_gate()',                 'new.info is not null'),
      ('scrim_lobby',            'a0_age_gate_edit',  'update of info',                'handle_age_gate()',
         'new.info is not null and new.info is distinct from old.info'),
      ('tournaments',            'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('tournaments',            'a0_age_gate_edit',  'update of name, description, prize, stream_url', 'handle_age_gate()',
         '(new.name, new.description, new.prize, new.stream_url) is distinct from (old.name, old.description, old.prize, old.stream_url)'),
      ('tournament_teams',       'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('tournament_teams',       'a0_age_gate_edit',  'update of status',              'handle_age_gate()',
         'new.status = ''registered'' and old.status is distinct from ''registered'''),
      ('tournament_matches',     'a0_age_gate_edit',  'update of lobby_info',          'handle_age_gate()',
         'new.lobby_info is not null and new.lobby_info is distinct from old.lobby_info'),
      ('organiser_applications', 'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('teammate_ratings',       'a0_age_gate',       'insert or update of tags',      'handle_age_gate()',                                null)
    ) as v (tbl, suffix, timing, fn, cond)
  loop
    execute format('drop trigger if exists %I on public.%I', r.tbl || '_' || r.suffix, r.tbl);
    execute format('create trigger %I before %s on public.%I for each row %s execute function public.%s',
      r.tbl || '_' || r.suffix, r.timing, r.tbl,
      case when r.cond is null then '' else 'when (' || r.cond || ')' end, r.fn);
  end loop;
end;
$$;

-- find_squadmates: 0019 + the age step + the private columns are stripped from the returned profile.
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
  me     uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);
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
           'profile', to_jsonb(c.pr) - array['banned_until','birth_month','age_band',
                                             'terms_version','terms_accepted_at'],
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

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Safety settings and who can message you
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function public.gg_are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b) or (f.requester_id = b and f.addressee_id = a)));
$$;
revoke all on function public.gg_are_friends(uuid, uuid) from public, anon, authenticated;

create or replace function public.gg_dm_policy(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.dm_policy from public.user_safety_prefs s where s.profile_id = p_uid),
    case when public.gg_age_band(p_uid) = 'teen' then 'friends' else 'everyone' end);
$$;
revoke all on function public.gg_dm_policy(uuid) from public, anon, authenticated;

-- Friends can always write. Otherwise a friends-only player can be written to only in a thread they have
-- written in themselves (so they can start a chat and get an answer). Blocks end any thread.
create or replace function public.gg_dm_allowed(p_sender uuid, p_recipient uuid, p_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.gg_are_friends(p_sender, p_recipient)
      or public.gg_dm_policy(p_recipient) = 'everyone'
      or exists (select 1 from public.messages m
                 where m.conversation_id = p_conversation and m.sender_id = p_recipient);
$$;
revoke all on function public.gg_dm_allowed(uuid, uuid, uuid) from public, anon, authenticated;

-- DMs only: group chats from lobbies, scrims and teams are not affected.
create or replace function public.handle_dm_policy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me      uuid := auth.uid();
  v_other uuid;
begin
  -- Triggers run before RLS: only judge the caller's own threads; RLS refuses anything else.
  if me is null or new.sender_id is distinct from me or not public.is_conversation_member(new.conversation_id) then
    return new;
  end if;
  select cm.profile_id into v_other
  from public.conversations c
  join public.conversation_members cm on cm.conversation_id = c.id and cm.profile_id <> me
  where c.id = new.conversation_id and not c.is_group
  limit 1;
  if v_other is not null and not public.gg_dm_allowed(me, v_other, new.conversation_id) then
    perform public.gg_fail('dm_not_allowed', 'This player only accepts messages from friends.');
  end if;
  return new;
end;
$$;
revoke all on function public.handle_dm_policy() from public, anon, authenticated;
drop trigger if exists messages_a0_dm_policy on public.messages;
create trigger messages_a0_dm_policy before insert on public.messages
  for each row execute function public.handle_dm_policy();

-- get_or_create_dm: 0003 + the age step + friends-only players.
create or replace function public.get_or_create_dm(other_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me  uuid := auth.uid();
  cid uuid;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if other_id is null or other_id = me then
    raise exception 'You cannot message yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = me) then
    raise exception 'Finish setting up your profile first' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = other_id) then
    raise exception 'Player not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.blocks
             where (blocker_id = me and blocked_id = other_id)
                or (blocker_id = other_id and blocked_id = me)) then
    raise exception 'You cannot message this player' using errcode = '42501';
  end if;

  perform public.gg_require_social(me);   -- 0021

  -- Serialise concurrent calls for the same pair so only one DM is created.
  perform pg_advisory_xact_lock(
    hashtextextended(least(me, other_id)::text || ':' || greatest(me, other_id)::text, 0));

  select c.id into cid
  from public.conversations c
  join public.conversation_members a on a.conversation_id = c.id and a.profile_id = me
  join public.conversation_members b on b.conversation_id = c.id and b.profile_id = other_id
  where c.is_group = false
  order by c.created_at
  limit 1;

  if cid is null then
    -- 0021: a friends-only player can't be approached by anyone else
    if not public.gg_dm_allowed(me, other_id, null) then
      perform public.gg_fail('dm_not_allowed', 'This player only accepts messages from friends.');
    end if;
    insert into public.conversations (is_group) values (false) returning id into cid;
    insert into public.conversation_members (conversation_id, profile_id)
    values (cid, me), (cid, other_id);
  end if;

  return cid;
end;
$$;
revoke all on function public.get_or_create_dm(uuid) from public, anon;
grant execute on function public.get_or_create_dm(uuid) to authenticated;

-- get_safety_prefs() → {filter_language, show_sensitive, dm_policy, age_band}: the values in force.
-- age_band null = the age step is not done. show_sensitive is always false unless the band is 'adult'.
create or replace function public.get_safety_prefs()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_band text;
  v      public.user_safety_prefs%rowtype;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  v_band := public.gg_age_band(me);
  select * into v from public.user_safety_prefs where profile_id = me;
  return jsonb_build_object(
    'filter_language', coalesce(v.filter_language, true),
    'show_sensitive',  coalesce(v.show_sensitive and v_band = 'adult', false),
    'dm_policy',       public.gg_dm_policy(me),
    'age_band',        v_band);
end;
$$;
revoke all on function public.get_safety_prefs() from public, anon;
grant execute on function public.get_safety_prefs() to authenticated;

-- set_safety_prefs(p_filter_language, p_show_sensitive, p_dm_policy) → same shape. null = leave unchanged.
create or replace function public.set_safety_prefs(
  p_filter_language  boolean default null,
  p_show_sensitive   boolean default null,
  p_dm_policy        text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := public.gg_scrim_actor(true);
  v_band text := public.gg_age_band(me);
begin
  if p_dm_policy is not null and p_dm_policy not in ('everyone','friends') then
    raise exception 'invalid_dm_policy' using errcode = '22023', hint = 'invalid_dm_policy';
  end if;
  if p_show_sensitive and v_band is distinct from 'adult' then
    if v_band is null then
      perform public.gg_require_social(me);
    end if;
    perform public.gg_fail('not_allowed_for_teens', 'Sensitive content stays hidden for players under 18.');
  end if;
  insert into public.user_safety_prefs as s (profile_id, filter_language, show_sensitive, dm_policy)
  values (me, coalesce(p_filter_language, true), coalesce(p_show_sensitive, false), p_dm_policy)
  on conflict (profile_id) do update
    set filter_language = coalesce(p_filter_language, s.filter_language),
        show_sensitive  = coalesce(p_show_sensitive, s.show_sensitive),
        dm_policy       = coalesce(p_dm_policy, s.dm_policy),
        updated_at      = now();
  return public.get_safety_prefs();
end;
$$;
revoke all on function public.set_safety_prefs(boolean, boolean, text) from public, anon;
grant execute on function public.set_safety_prefs(boolean, boolean, text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Words: severe language is blocked for everyone, mild words are the reader's choice
-- ═════════════════════════════════════════════════════════════════════════════

-- 0019's blocked terms (slurs, hate, threats, the worst abuse) still reject the text. The 0009 list used to
-- mask every word on write. Now only its severe entries are still masked (they include slurs and Devanagari
-- abuse that the term list cannot express); the mild ones are stored as typed and the app masks them on
-- screen when filter_language is on. Words a moderator adds later count as mild unless is_mild = false.
alter table public.gg_blocked_words add column if not exists is_mild boolean not null default true;
update public.gg_blocked_words set is_mild = false where is_mild and word in (
  'nigger','nigga','faggot','fag','tranny','chink','gook','kike','spic','wetback','paki','dyke','coon',
  'chamar','bhangi','katua','katwa','chinki','cunt','retard','retarded','kys',
  'madarchod','maderchod','madarchodd','behenchod','behanchod','bhenchod','benchod','bhanchod','betichod',
  'bhosdike','bhosdi','bhosdiwale','bhosda','bhosadi','bhosadike','bsdk','mkc','tmkc',
  'chutiya','chutiye','chutiyapa','chootiya','chutia','gandu','gaandu','lavde','lawde',
  'मादरचोद','भेनचोद','बहनचोद','चूतिया','चुतिया','भोसड़ीके','भोसडीके','भोसड़ी','गांडू','गाँडू');

create or replace function public.gg_mask_severe(p_text text)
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
             where not b.is_mild and b.word = any (array[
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
revoke all on function public.gg_mask_severe(text) from public, anon, authenticated;

-- gg_clean_text (0019): check, then mask only the severe entries.
create or replace function public.gg_clean_text(p_text text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.gg_text_check(auth.uid(), 'user_text', p_text);
  return public.gg_mask_severe(p_text);   -- 0021: mild words are stored as typed
end;
$$;
revoke all on function public.gg_clean_text(text) from public, anon, authenticated;

-- get_filter_words() → text[]: the mild words the app masks on screen.
create or replace function public.get_filter_words()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(word order by word), '{}'::text[]) from public.gg_blocked_words where is_mild;
$$;
revoke all on function public.get_filter_words() from public, anon;
grant execute on function public.get_filter_words() to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Sensitive (mature) content
-- ═════════════════════════════════════════════════════════════════════════════

-- Under-18s (and players who have not done the age step) don't get sensitive items; moderators do. Adults
-- get them with is_sensitive = true and the app blurs them unless show_sensitive is on.
-- Tells the caller only about themselves.
create or replace function public.gg_hides_sensitive()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and public.gg_age_band(auth.uid()) is distinct from 'adult'
     and not public.is_moderator(auth.uid());
$$;
revoke all on function public.gg_hides_sensitive() from public, anon;
grant execute on function public.gg_hides_sensitive() to authenticated;

-- Direct table reads (restrictive = ANDed with the existing policies).
drop policy if exists clips_select_sensitive on public.clips;
create policy clips_select_sensitive on public.clips as restrictive for select to authenticated
  using (not is_sensitive or author_id = auth.uid() or not (select public.gg_hides_sensitive()));
drop policy if exists community_posts_select_sensitive on public.community_posts;
create policy community_posts_select_sensitive on public.community_posts as restrictive for select to authenticated
  using (not is_sensitive or author_id = auth.uid() or not (select public.gg_hides_sensitive()));
drop policy if exists community_replies_select_sensitive on public.community_replies;
create policy community_replies_select_sensitive on public.community_replies as restrictive for select to authenticated
  using (author_id = auth.uid() or not (select public.gg_hides_sensitive())
         or (not is_sensitive and exists (select 1 from public.community_posts p where p.id = post_id)));
drop policy if exists clip_comments_select_sensitive on public.clip_comments;
create policy clip_comments_select_sensitive on public.clip_comments as restrictive for select to authenticated
  using (not (select public.gg_hides_sensitive()) or exists (select 1 from public.clips c where c.id = clip_id));

-- A flag a moderator set stays: an author's edit can't remove it.
create or replace function public.handle_sensitive_lock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.is_sensitive := true;
  return new;
end;
$$;
revoke all on function public.handle_sensitive_lock() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['clips','community_posts','community_replies'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_sensitive_lock', t);
    execute format('create trigger %I before update of is_sensitive on public.%I for each row '
                || 'when (old.sensitive_locked and old.is_sensitive and not new.is_sensitive '
                || 'and current_user in (''anon'', ''authenticated'')) execute function public.handle_sensitive_lock()',
                   t || '_sensitive_lock', t);
  end loop;
end;
$$;

-- set_content_sensitive(p_kind 'clip' | 'post' | 'reply', p_id, p_sensitive, p_reason) → void. Moderators.
create or replace function public.set_content_sensitive(
  p_kind       text,
  p_id         uuid,
  p_sensitive  boolean,
  p_reason     text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := public.gg_require_moderator();
begin
  if p_kind is null or p_kind not in ('clip','post','reply') or p_sensitive is null then
    raise exception 'Unknown content' using errcode = '22023';
  end if;
  if p_kind = 'clip' then
    update public.clips set is_sensitive = p_sensitive, sensitive_locked = p_sensitive where id = p_id;
  elsif p_kind = 'post' then
    update public.community_posts set is_sensitive = p_sensitive, sensitive_locked = p_sensitive where id = p_id;
  else
    update public.community_replies set is_sensitive = p_sensitive, sensitive_locked = p_sensitive where id = p_id;
  end if;
  if not found then
    raise exception 'Content not found' using errcode = 'P0002';
  end if;
  perform public.gg_audit(me, p_id, 'set_sensitive', p_reason,
                          jsonb_build_object('kind', p_kind, 'is_sensitive', p_sensitive));
end;
$$;
revoke all on function public.set_content_sensitive(text, uuid, boolean, text) from public, anon;
grant execute on function public.set_content_sensitive(text, uuid, boolean, text) to authenticated;

-- Report reason 'nsfw'.
create or replace function public.gg_reason_label(p_reason text)
returns text
language sql
immutable
set search_path = public
as $$
  select case p_reason
    when 'harassment'    then 'Harassment or bullying'
    when 'hate'          then 'Hate speech'
    when 'cheating'      then 'Cheating or selling hacks'
    when 'spam'          then 'Spam'
    when 'scam'          then 'Scam or fraud'
    when 'inappropriate' then 'Sexual or inappropriate content'
    when 'nsfw'          then 'Sexual or NSFW content'   -- 0021
    else 'Something else' end;
$$;

-- post_clip: 0017 + p_is_sensitive (the old five-argument form is replaced, five-argument calls still work).
drop function if exists public.post_clip(text, text, text, text, uuid);
create or replace function public.post_clip(
  p_url            text,
  p_game_id        text,
  p_title          text,
  p_caption        text,
  p_tournament_id  uuid,
  p_is_sensitive   boolean default false   -- 0021
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me         uuid := public.gg_scrim_actor();
  v_url      text := btrim(coalesce(p_url, ''));
  v_title    text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_caption  text := nullif(btrim(coalesce(p_caption, '')), '');
  v_parsed   record;
  v_id       uuid;
begin
  if v_url = '' then
    raise exception 'Paste a link to your clip' using errcode = '22023';
  end if;
  if v_url ~* '^http://' then
    raise exception 'Use a secure link (https://)' using errcode = '22023';
  end if;
  if char_length(v_url) > 500 then
    raise exception 'That link is too long' using errcode = '22023';
  end if;
  select * into v_parsed from public.gg_parse_clip_url(v_url);
  if v_parsed.platform is null then
    raise exception 'Paste a YouTube, Twitch or Medal clip link' using errcode = '22023';
  end if;
  if p_game_id is null or not exists (select 1 from public.games where id = p_game_id) then
    raise exception 'Choose a game' using errcode = '22023';
  end if;
  if char_length(v_title) not between 3 and 80 then
    raise exception 'Title must be 3–80 characters' using errcode = '22023';
  end if;
  if char_length(v_caption) > 300 then
    raise exception 'Caption can be at most 300 characters' using errcode = '22023';
  end if;
  if p_tournament_id is not null and not exists (select 1 from public.tournaments where id = p_tournament_id) then
    raise exception 'Tournament not found' using errcode = 'P0002';
  end if;
  -- Cup clips: only the organiser, or a player on a team entered in that tournament (a current
  -- team member, or on the roster snapshot taken at the start), may tag it.
  if p_tournament_id is not null
     and not exists (select 1 from public.tournaments t
                     where t.id = p_tournament_id and t.organiser_id = me)
     and not exists (select 1 from public.tournament_teams tt
                     join public.team_members tm on tm.team_id = tt.team_id
                     where tt.tournament_id = p_tournament_id and tt.status <> 'withdrawn'
                       and tm.profile_id = me)
     and not exists (select 1 from public.tournament_rosters r
                     join public.tournament_teams tt on tt.tournament_id = r.tournament_id and tt.team_id = r.team_id
                     where r.tournament_id = p_tournament_id and tt.status <> 'withdrawn'
                       and r.profile_id = me) then
    raise exception 'You can only link a tournament your team entered' using errcode = '42501';
  end if;

  -- Serialise this player's posts so the daily limit and duplicate check hold.
  perform pg_advisory_xact_lock(hashtextextended('gg_post_clip:' || me::text, 0));
  if (select count(*) from public.clips
      where author_id = me and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You''ve shared 10 clips today. Try again tomorrow.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.clips
             where author_id = me and platform = v_parsed.platform and video_id = v_parsed.video_id
               and removed_at is null) then
    raise exception 'You''ve already shared this clip' using errcode = '22023';
  end if;

  insert into public.clips (author_id, game_id, url, platform, video_id, title, caption, tournament_id, is_sensitive)
  values (me, p_game_id, v_url, v_parsed.platform, v_parsed.video_id,
          public.gg_clean_text(v_title), public.gg_clean_text(v_caption), p_tournament_id,
          coalesce(p_is_sensitive, false))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.post_clip(text, text, text, text, uuid, boolean) from public, anon;
grant execute on function public.post_clip(text, text, text, text, uuid, boolean) to authenticated;

-- Read RPCs (SECURITY DEFINER skips RLS). Rows come from to_jsonb, so they carry is_sensitive already.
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
    and (not c.is_sensitive or c.author_id = me or not public.gg_hides_sensitive())   -- 0021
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

create or replace function public.get_clip_feed_page(
  p_feed     text,
  p_game_id  text    default null,
  p_limit    integer default 20,
  p_cursor   jsonb   default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor(true);
  v_game   text := nullif(btrim(coalesce(p_game_id, '')), '');
  v_lim    integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_hot    boolean := (p_feed = 'for_you');
  v_has    boolean := (p_cursor is not null and jsonb_typeof(p_cursor) <> 'null');
  v_as_of  timestamptz;
  v_score  numeric;
  v_cat    timestamptz;
  v_cid    uuid;
  r        record;
  v_items  jsonb := '[]'::jsonb;
  v_n      integer := 0;
  v_more   boolean := false;
  v_next   jsonb := null;
begin
  if p_feed is null or p_feed not in ('for_you','squad','cups') then
    raise exception 'Unknown feed: %', coalesce(p_feed, 'null') using errcode = '22023';
  end if;

  if v_has then
    begin
      if jsonb_typeof(p_cursor) <> 'object' then
        raise exception 'bad cursor';
      end if;
      v_cat := (p_cursor ->> 'created_at')::timestamptz;
      v_cid := (p_cursor ->> 'id')::uuid;
      if v_hot then
        v_as_of := (p_cursor ->> 'as_of')::timestamptz;
        v_score := (p_cursor ->> 'score')::numeric;
      end if;
    exception when others then
      raise exception 'Invalid cursor' using errcode = '22023';
    end;
    if v_cat is null or v_cid is null or (v_hot and (v_as_of is null or v_score is null)) then
      raise exception 'Invalid cursor' using errcode = '22023';
    end if;
  elsif v_hot then
    v_as_of := now();
  end if;

  for r in
    select p.id, p.cat, p.score, public.gg_clip_json(c2, me) as j
    from (
      select c.id, c.created_at as cat, sc.score
      from public.clips c
      cross join lateral (
        select case when v_hot then
                 round((c.gg_count + 2 * c.comment_count + 1)::numeric
                       / power(greatest(extract(epoch from (v_as_of - c.created_at)), 0)::numeric / 3600 + 2, 1.5), 9)
               else 0::numeric end as score) sc
      where c.removed_at is null
        and c.available
        and (not c.is_sensitive or c.author_id = me or not public.gg_hides_sensitive())   -- 0021
        and (not v_hot or c.created_at <= v_as_of)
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
        and (not v_has
             or (v_hot and (sc.score < v_score
                            or (sc.score = v_score and (c.created_at < v_cat
                                                        or (c.created_at = v_cat and c.id > v_cid)))))
             or (not v_hot and (c.created_at < v_cat or (c.created_at = v_cat and c.id > v_cid))))
      order by sc.score desc, c.created_at desc, c.id
      limit v_lim + 1
    ) p
    join public.clips c2 on c2.id = p.id
    order by p.score desc, p.cat desc, p.id
  loop
    v_n := v_n + 1;
    if v_n <= v_lim then
      v_items := v_items || jsonb_build_array(r.j);
      v_next := case when v_hot
                  then jsonb_build_object('as_of', v_as_of, 'score', r.score, 'created_at', r.cat, 'id', r.id)
                  else jsonb_build_object('created_at', r.cat, 'id', r.id) end;
    else
      v_more := true;
    end if;
  end loop;

  return jsonb_build_object('items', v_items, 'next_cursor', case when v_more then v_next end);
end;
$$;
revoke all on function public.get_clip_feed_page(text, text, integer, jsonb) from public, anon;
grant execute on function public.get_clip_feed_page(text, text, integer, jsonb) to authenticated;

create or replace function public.list_community_posts(
  p_sort     text,
  p_kind     text,
  p_game_id  text,
  p_search   text,
  p_limit    integer default 20,
  p_offset   integer default 0
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_sort   text := coalesce(p_sort, 'hot');
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like   text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if v_sort not in ('hot','new','unanswered') then
    raise exception 'Unknown sort: %', v_sort using errcode = '22023';
  end if;
  if p_kind is not null and p_kind not in ('take','question') then
    raise exception 'Unknown post kind: %', p_kind using errcode = '22023';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(left(v_search, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select jsonb_build_object(
           'post', to_jsonb(p),
           'author', jsonb_build_object('id', a.id, 'username', a.username,
                                        'display_name', a.display_name, 'avatar_url', a.avatar_url),
           'has_gg', exists (select 1 from public.community_post_ggs g
                             where g.post_id = p.id and g.profile_id = me),
           'is_solved', (p.kind = 'question' and p.solved_reply_id is not null)
         )
  from public.community_posts p
  join public.profiles a on a.id = p.author_id
  where (p_kind is null or p.kind = p_kind)
    and (not p.is_sensitive or p.author_id = me or not public.gg_hides_sensitive())   -- 0021
    and (p_game_id is null or p.game_id = p_game_id)
    and (v_sort <> 'unanswered' or (p.kind = 'question' and p.reply_count = 0))
    -- 0011: a spoiler post's body is hidden, so search only matches its title.
    and (v_like is null or p.title ilike v_like or (not p.is_spoiler and p.body ilike v_like))
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me and b.blocked_id = p.author_id)
         or (b.blocker_id = p.author_id and b.blocked_id = me)
    )
  order by
    case when v_sort = 'hot' then
      (p.gg_count + 2 * p.reply_count + 1)::double precision
      / power(greatest(extract(epoch from (now() - p.created_at))::double precision, 0) / 3600.0 + 2, 1.5)
    end desc nulls last,
    p.created_at desc,
    p.id desc
  limit greatest(1, least(coalesce(p_limit, 20), 50))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.list_community_posts(text, text, text, text, integer, integer) from public, anon;
grant execute on function public.list_community_posts(text, text, text, text, integer, integer) to authenticated;

create or replace function public.list_community_posts_page(
  p_sort     text    default 'hot',
  p_kind     text    default null,
  p_game_id  text    default null,
  p_search   text    default null,
  p_limit    integer default 20,
  p_cursor   jsonb   default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me       uuid := auth.uid();
  v_sort   text := coalesce(p_sort, 'hot');
  v_hot    boolean := (coalesce(p_sort, 'hot') = 'hot');
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like   text;
  v_lim    integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_has    boolean := (p_cursor is not null and jsonb_typeof(p_cursor) <> 'null');
  v_as_of  timestamptz;
  v_score  numeric;
  v_cat    timestamptz;
  v_cid    uuid;
  r        record;
  v_items  jsonb := '[]'::jsonb;
  v_n      integer := 0;
  v_more   boolean := false;
  v_next   jsonb := null;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if v_sort not in ('hot','new','unanswered') then
    raise exception 'Unknown sort: %', v_sort using errcode = '22023';
  end if;
  if p_kind is not null and p_kind not in ('take','question') then
    raise exception 'Unknown post kind: %', p_kind using errcode = '22023';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(left(v_search, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if v_has then
    begin
      if jsonb_typeof(p_cursor) <> 'object' then
        raise exception 'bad cursor';
      end if;
      v_cat := (p_cursor ->> 'created_at')::timestamptz;
      v_cid := (p_cursor ->> 'id')::uuid;
      if v_hot then
        v_as_of := (p_cursor ->> 'as_of')::timestamptz;
        v_score := (p_cursor ->> 'score')::numeric;
      end if;
    exception when others then
      raise exception 'Invalid cursor' using errcode = '22023';
    end;
    if v_cat is null or v_cid is null or (v_hot and (v_as_of is null or v_score is null)) then
      raise exception 'Invalid cursor' using errcode = '22023';
    end if;
  elsif v_hot then
    v_as_of := now();
  end if;

  for r in
    select s.id, s.cat, s.score,
           jsonb_build_object(
             'post', to_jsonb(p2),
             'author', jsonb_build_object('id', a.id, 'username', a.username,
                                          'display_name', a.display_name, 'avatar_url', a.avatar_url),
             'has_gg', exists (select 1 from public.community_post_ggs g
                               where g.post_id = p2.id and g.profile_id = me),
             'is_solved', (p2.kind = 'question' and p2.solved_reply_id is not null)) as j
    from (
      select p.id, p.created_at as cat, sc.score
      from public.community_posts p
      cross join lateral (
        select case when v_hot then
                 round((p.gg_count + 2 * p.reply_count + 1)::numeric
                       / power(greatest(extract(epoch from (v_as_of - p.created_at)), 0)::numeric / 3600 + 2, 1.5), 9)
               else 0::numeric end as score) sc
      where (p_kind is null or p.kind = p_kind)
        and (not p.is_sensitive or p.author_id = me or not public.gg_hides_sensitive())   -- 0021
        and (p_game_id is null or p.game_id = p_game_id)
        and (not v_hot or p.created_at <= v_as_of)
        and (v_sort <> 'unanswered' or (p.kind = 'question' and p.reply_count = 0))
        -- a spoiler post's body is hidden, so search only matches its title (0011)
        and (v_like is null or p.title ilike v_like or (not p.is_spoiler and p.body ilike v_like))
        and not exists (select 1 from public.blocks b
                        where (b.blocker_id = me and b.blocked_id = p.author_id)
                           or (b.blocker_id = p.author_id and b.blocked_id = me))
        and (not v_has
             or (v_hot and (sc.score < v_score
                            or (sc.score = v_score and (p.created_at < v_cat
                                                        or (p.created_at = v_cat and p.id < v_cid)))))
             or (not v_hot and (p.created_at < v_cat or (p.created_at = v_cat and p.id < v_cid))))
      order by sc.score desc, p.created_at desc, p.id desc
      limit v_lim + 1
    ) s
    join public.community_posts p2 on p2.id = s.id
    join public.profiles a on a.id = p2.author_id
    order by s.score desc, s.cat desc, s.id desc
  loop
    v_n := v_n + 1;
    if v_n <= v_lim then
      v_items := v_items || jsonb_build_array(r.j);
      v_next := case when v_hot
                  then jsonb_build_object('as_of', v_as_of, 'score', r.score, 'created_at', r.cat, 'id', r.id)
                  else jsonb_build_object('created_at', r.cat, 'id', r.id) end;
    else
      v_more := true;
    end if;
  end loop;

  return jsonb_build_object('items', v_items, 'next_cursor', case when v_more then v_next end);
end;
$$;
revoke all on function public.list_community_posts_page(text, text, text, text, integer, jsonb) from public, anon;
grant execute on function public.list_community_posts_page(text, text, text, text, integer, jsonb) to authenticated;

create or replace function public.get_community_post(p_post_id uuid)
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

  return query
  select jsonb_build_object(
           'post', to_jsonb(p),
           'author', jsonb_build_object('id', a.id, 'username', a.username,
                                        'display_name', a.display_name, 'avatar_url', a.avatar_url),
           'has_gg', exists (select 1 from public.community_post_ggs g
                             where g.post_id = p.id and g.profile_id = me),
           'is_solved', (p.kind = 'question' and p.solved_reply_id is not null)
         )
  from public.community_posts p
  join public.profiles a on a.id = p.author_id
  where p.id = p_post_id
    and (not p.is_sensitive or p.author_id = me or not public.gg_hides_sensitive())   -- 0021
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me and b.blocked_id = p.author_id)
         or (b.blocker_id = p.author_id and b.blocked_id = me)
    );
end;
$$;
revoke all on function public.get_community_post(uuid) from public, anon;
grant execute on function public.get_community_post(uuid) to authenticated;

create or replace function public.list_community_replies(
  p_post_id  uuid,
  p_limit    integer default 50,
  p_offset   integer default 0
)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_post public.community_posts%rowtype;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into v_post from public.community_posts where id = p_post_id;
  if not found or (v_post.is_sensitive and v_post.author_id <> me and public.gg_hides_sensitive()) then   -- 0021
    return;
  end if;
  if exists (select 1 from public.blocks b
             where (b.blocker_id = me and b.blocked_id = v_post.author_id)
                or (b.blocker_id = v_post.author_id and b.blocked_id = me)) then
    return;
  end if;

  return query
  select jsonb_build_object(
           'reply', to_jsonb(r),
           'author', jsonb_build_object('id', a.id, 'username', a.username,
                                        'display_name', a.display_name, 'avatar_url', a.avatar_url),
           'has_gg', exists (select 1 from public.community_reply_ggs g
                             where g.reply_id = r.id and g.profile_id = me),
           'is_solution', coalesce(r.id = v_post.solved_reply_id, false)
         )
  from public.community_replies r
  join public.profiles a on a.id = r.author_id
  where r.post_id = p_post_id
    and (not r.is_sensitive or r.author_id = me or not public.gg_hides_sensitive())   -- 0021
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me and b.blocked_id = r.author_id)
         or (b.blocker_id = r.author_id and b.blocked_id = me)
    )
  order by coalesce(r.id = v_post.solved_reply_id, false) desc, r.created_at asc, r.id asc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.list_community_replies(uuid, integer, integer) from public, anon;
grant execute on function public.list_community_replies(uuid, integer, integer) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Deletion
-- ═════════════════════════════════════════════════════════════════════════════

-- The body of delete_my_account (0003), shared with the purge. DMs are removed for both sides.
create or replace function public.gg_delete_account(p_uid uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_uid is null then
    return;
  end if;

  -- DMs the user was in: remove the whole conversation (other side loses the thread too).
  delete from public.conversations c
  where c.is_group = false
    and exists (select 1 from public.conversation_members cm
                where cm.conversation_id = c.id and cm.profile_id = p_uid);

  begin
    insert into public.pending_storage_deletions (bucket_id, path)
    select o.bucket_id, o.name from storage.objects o
    where o.bucket_id = 'avatars' and (storage.foldername(o.name))[1] = p_uid::text
    on conflict (bucket_id, path) do update set processed_at = null, created_at = now();
  exception when others then
    raise warning 'could not queue storage deletion for % (%)', p_uid, sqlerrm; -- never block deletion
  end;

  delete from auth.users where id = p_uid;
end;
$$;
revoke all on function public.gg_delete_account(uuid) from public, anon, authenticated;

create or replace function public.delete_my_account()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_delete_account(me);
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- purge_incomplete_signups(p_days default 7) → number removed. Service role only (the maintenance job).
-- Removes sign-ups older than p_days with no profile, or with no age step if created after this file first
-- ran. Never removes older profiles or moderators.
create or replace function public.purge_incomplete_signups(p_days integer default 7)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_days  integer := coalesce(p_days, 7);
  v_n     integer := 0;
  r       record;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'Service role only' using errcode = '42501';
  end if;
  if v_days < 1 then
    raise exception 'p_days must be at least 1' using errcode = '22023';
  end if;
  for r in
    select u.id
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.created_at < now() - make_interval(days => v_days)
      and (p.id is null
           or (p.age_band is null
               and u.created_at >= (select s.enabled_at from public.gg_age_gate_settings s)))
      and not exists (select 1 from public.moderators m where m.profile_id = u.id)
    order by u.created_at
    limit 500
  loop
    perform public.gg_delete_account(r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.purge_incomplete_signups(integer) from public, anon, authenticated;
grant execute on function public.purge_incomplete_signups(integer) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. No account ids in telemetry for under-18s
-- ═════════════════════════════════════════════════════════════════════════════

-- Product events are dropped silently; crash reports are stored without the account id.
create or replace function public.handle_teen_telemetry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.gg_age_band(new.profile_id) = 'teen' or public.gg_age_band(auth.uid()) = 'teen' then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_teen_telemetry() from public, anon, authenticated;

-- The WHEN clauses matter: these triggers run before RLS, so a player who forges someone else's
-- profile_id must get the ordinary RLS refusal, not a silent result that tells whether that player is a
-- minor. (current_user is anon/authenticated only for a direct API insert, not inside our own functions.)
drop trigger if exists app_events_a0_teen on public.app_events;
create trigger app_events_a0_teen before insert on public.app_events
  for each row when (current_user not in ('anon', 'authenticated') or new.profile_id is not distinct from auth.uid())
  execute function public.handle_teen_telemetry();

create or replace function public.handle_teen_error_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.gg_age_band(new.profile_id) = 'teen' or public.gg_age_band(auth.uid()) = 'teen' then
    new.profile_id := null;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_teen_error_report() from public, anon, authenticated;

drop trigger if exists app_errors_a0_teen on public.app_errors;
create trigger app_errors_a0_teen before insert on public.app_errors
  for each row when (current_user not in ('anon', 'authenticated') or new.profile_id is null
                     or new.profile_id is not distinct from auth.uid())
  execute function public.handle_teen_error_report();
