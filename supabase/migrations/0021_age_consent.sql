-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0021 – minimum age 13, parental consent for 13–17 (India DPDP Act 2023), teen safety.
--   (docs/SECURITY.md "Age and parental consent")
--
--   1. Data        – private profile columns (birth month only, never the day), parent_link_codes,
--                    parental_consents, attempt / deletion / audit tables.
--   2. Helpers     – effective age band, the social gate, the teen ↔ adult contact rule.
--   3. Age step    – complete_age_and_terms, get_my_consent, moderator RPCs.
--   4. Parents     – create_parent_link_code, approve_child_with_code, list_my_children,
--                    revoke_child_consent, request_child_deletion.
--   5. Deletion    – gg_delete_account, storage deletion queue, purge_incomplete_signups.
--   6. Gates       – BEFORE triggers on every write that creates social content or contact;
--                    contact RPCs; scrims and tournaments.
--   7. Visibility  – teens and adults are separate communities (RLS + the read RPCs).
--   8. Notifications and telemetry.
--
-- Functions copied from earlier migrations are unchanged except for the lines marked "0021".
--
-- Errors raised here: SQLSTATE P0001, message = hint = the code ('age_required', 'consent_required',
-- 'age_band_mismatch', 'under_13', …), detail = a sentence that can be shown to the player.
--
-- Requires 0001–0020. Idempotent: safe to run again. Drops no data.
-- If any earlier migration is ever re-run, run this file again: it replaces functions from 0003, 0006,
-- 0008, 0011, 0012, 0014, 0016, 0017, 0019 and 0020.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Data
-- ═════════════════════════════════════════════════════════════════════════════

-- All five are PRIVATE: they are deliberately NOT added to the column grants of 0009 / 0020, so players
-- can neither read nor write them. The owner sees them through get_my_profile() / get_my_consent().
-- Existing players: birth_month and age_band stay null = "must complete the age step".
alter table public.profiles add column if not exists birth_month date
  check (birth_month is null or extract(day from birth_month) = 1);
alter table public.profiles add column if not exists age_band text
  check (age_band is null or age_band in ('adult','teen'));
alter table public.profiles add column if not exists consent_status text
  check (consent_status is null or consent_status in ('not_required','pending','granted','revoked'));
alter table public.profiles add column if not exists terms_version text
  check (terms_version is null or char_length(terms_version) between 1 and 40);
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
-- Set when a parent withdraws approval: only that parent can approve again (no foreign key on purpose,
-- so the lock survives the parent's account; a moderator can release it).
alter table public.profiles add column if not exists consent_locked_by uuid;

-- One-time codes a teen shows their parent. Only the SHA-256 of a code is stored.
create table if not exists public.parent_link_codes (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references public.profiles (id) on delete cascade,
  code_hash   text not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '48 hours'),
  used_at     timestamptz
);
-- one unused code per teen
create unique index if not exists parent_link_codes_one_active_key
  on public.parent_link_codes (child_id) where used_at is null;

create table if not exists public.parental_consents (
  id             uuid primary key default gen_random_uuid(),
  child_id       uuid not null references public.profiles (id) on delete cascade,
  parent_id      uuid not null references public.profiles (id) on delete cascade,
  granted_at     timestamptz not null default clock_timestamp(),
  method         text not null default 'parent_account_code' check (method in ('parent_account_code')),
  terms_version  text,
  parent_account_age_days  integer not null,   -- age of the approving account at approval
  revoked_at     timestamptz,
  revoked_reason text check (revoked_reason is null or revoked_reason in ('parent_revoked','turned_18')),
  constraint parental_consents_not_self check (child_id <> parent_id)
);
-- one active consent per child
create unique index if not exists parental_consents_one_active_key
  on public.parental_consents (child_id) where revoked_at is null;
create index if not exists parental_consents_parent_idx on public.parental_consents (parent_id);
create index if not exists parental_consents_child_idx  on public.parental_consents (child_id, granted_at desc);

-- Every approve_child_with_code attempt, for the limit across all accounts.
create table if not exists public.gg_code_attempts (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now()
);
create index if not exists gg_code_attempts_created_idx on public.gg_code_attempts (created_at);

-- Storage files of deleted accounts. SQL cannot delete storage objects on Supabase, so a service-role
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

-- Audit trail for moderator changes to age / consent data.
create table if not exists public.gg_moderation_actions (
  id            uuid primary key default gen_random_uuid(),
  moderator_id  uuid not null,
  target_id     uuid not null,
  action        text not null check (action in ('set_birth_month','release_consent_lock')),
  reason        text not null check (char_length(reason) between 3 and 500),
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

-- When the age gate went live (first run of this file). purge_incomplete_signups never touches a
-- profile that existed before it.
create table if not exists public.gg_age_gate_settings (
  only_row    boolean primary key default true check (only_row),
  enabled_at  timestamptz not null default now()
);
insert into public.gg_age_gate_settings (only_row) values (true) on conflict (only_row) do nothing;

-- No client access at all: everything goes through the RPCs below.
do $$
declare
  t text;
begin
  foreach t in array array['parent_link_codes','parental_consents','gg_code_attempts',
                           'pending_storage_deletions','gg_moderation_actions','gg_age_gate_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Helpers (internal)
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

-- Today in the last time zone on Earth (UTC−12), so a birthday is never counted early anywhere.
create or replace function public.gg_today()
returns date
language sql
stable
set search_path = public
as $$
  select (now() at time zone 'Etc/GMT+12')::date;
$$;

-- Whole years, assuming the latest possible birthday: the birthday only counts once the whole birth
-- month has passed. Someone whose 13th birth month is the current month is still 12.
create or replace function public.gg_age_years(p_birth_month date)
returns integer
language sql
stable
set search_path = public
as $$
  select extract(year from age(public.gg_today()::timestamp,
                               (p_birth_month + interval '1 month')::timestamp))::integer;
$$;

-- Effective band: 'adult' | 'teen' | null (age step not completed). A teen becomes an adult as soon as
-- the birth month says so, without waiting for any job to update the column.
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

-- Age step done and, for a teen, a parent has approved. (Ignores bans.)
create or replace function public.gg_age_ok(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.gg_age_band(p.id) = 'adult'
           or (public.gg_age_band(p.id) = 'teen' and p.consent_status = 'granted')
    from public.profiles p where p.id = p_uid), false);
$$;

create or replace function public.gg_can_socialise(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.gg_age_ok(p_uid)
     and not exists (select 1 from public.profiles p where p.id = p_uid and p.banned_until > now());
$$;

-- Raises 'age_required' / 'consent_required'. Bans keep their own existing checks and messages.
create or replace function public.gg_require_social(p_uid uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_band text := public.gg_age_band(p_uid);
begin
  if v_band is null then
    raise exception 'age_required' using errcode = 'P0001', hint = 'age_required',
      detail = 'Tell us your birth month to use this.';
  end if;
  if not public.gg_age_ok(p_uid) then
    raise exception 'consent_required' using errcode = 'P0001', hint = 'consent_required',
      detail = 'A parent needs to approve your account first.';
  end if;
end;
$$;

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

-- One neutral error for every "you can't contact this player": it must not say whether the other
-- player is a teen, waiting for a parent, or has not done the age step.
create or replace function public.gg_mismatch()
returns void
language plpgsql
volatile
set search_path = public
as $$
begin
  raise exception 'age_band_mismatch' using errcode = 'P0001', hint = 'age_band_mismatch',
    detail = 'You can''t contact this player.';
end;
$$;

-- New contact from p_me to p_other (friend request, new DM, invite, join request).
--   * p_me must pass the gate;
--   * a teen without consent can never be contacted;
--   * otherwise: existing friends, or both in the same age band.
create or replace function public.gg_require_contact(p_me uuid, p_other uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_other text := public.gg_age_band(p_other);
begin
  perform public.gg_require_social(p_me);
  -- blocked, unknown player, unapproved teen, other band: all the same answer
  if public.gg_blocked_pair(p_me, p_other) or (v_other = 'teen' and not public.gg_age_ok(p_other)) then
    perform public.gg_mismatch();
  end if;
  if public.gg_are_friends(p_me, p_other) then
    return;
  end if;
  if v_other is distinct from public.gg_age_band(p_me) then
    perform public.gg_mismatch();
  end if;
end;
$$;

-- True when nobody in p_a would be put next to a non-friend of another (or unknown) age band in p_b,
-- and no teen on either side is without a parent's approval.
create or replace function public.gg_group_compatible(p_a uuid[], p_b uuid[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
      select 1 from unnest(p_a) x, unnest(p_b) y
      where x <> y
        and public.gg_age_band(x) is distinct from public.gg_age_band(y)
        and not public.gg_are_friends(x, y))
    and not exists (
      select 1 from unnest(p_a || p_b) u
      where public.gg_age_band(u) = 'teen' and not public.gg_age_ok(u));
$$;

-- Stricter, for competitive matches (scrims, tournaments): everyone in p_ids is approved and in p_band.
create or replace function public.gg_same_band_all(p_ids uuid[], p_band text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_band is not null and not exists (
    select 1 from unnest(p_ids) u
    where public.gg_age_band(u) is distinct from p_band or not public.gg_age_ok(u));
$$;

-- Used when a teen becomes (or stays) unapproved: leave everything shared with other players.
-- DMs are kept (they are read-only for an unapproved teen).
create or replace function public.gg_social_lockdown(p_uid uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  delete from public.friendships where status = 'pending' and p_uid in (requester_id, addressee_id);
  update public.lfg_posts set status = 'closed' where author_id = p_uid and status in ('open','full');
  delete from public.lfg_requests where requester_id = p_uid;
  perform public.gg_party_leave(p_uid);
  update public.party_invites set status = 'cancelled' where status = 'pending' and p_uid in (from_id, to_id);
  update public.team_invites set status = 'cancelled' where status = 'pending' and p_uid in (profile_id, invited_by);
  delete from public.tournament_rosters r using public.tournaments t
   where r.tournament_id = t.id and r.profile_id = p_uid and t.status in ('registration','live');
  delete from public.team_members where profile_id = p_uid;   -- captaincy hand-over is a trigger (0014)
  -- every group chat: lobby squads, scrims, tournament matches
  delete from public.conversation_members cm using public.conversations c
   where c.id = cm.conversation_id and c.is_group and cm.profile_id = p_uid;
end;
$$;

revoke all on function public.gg_fail(text, text)                  from public, anon, authenticated;
revoke all on function public.gg_today()                           from public, anon, authenticated;
revoke all on function public.gg_age_years(date)                   from public, anon, authenticated;
revoke all on function public.gg_age_band(uuid)                    from public, anon, authenticated;
revoke all on function public.gg_age_ok(uuid)                      from public, anon, authenticated;
revoke all on function public.gg_can_socialise(uuid)               from public, anon, authenticated;
revoke all on function public.gg_require_social(uuid)              from public, anon, authenticated;
revoke all on function public.gg_are_friends(uuid, uuid)           from public, anon, authenticated;
revoke all on function public.gg_mismatch()                        from public, anon, authenticated;
revoke all on function public.gg_require_contact(uuid, uuid)       from public, anon, authenticated;
revoke all on function public.gg_group_compatible(uuid[], uuid[])  from public, anon, authenticated;
revoke all on function public.gg_same_band_all(uuid[], text)       from public, anon, authenticated;
revoke all on function public.gg_social_lockdown(uuid)             from public, anon, authenticated;
grant execute on function public.gg_age_band(uuid), public.gg_can_socialise(uuid) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Age step
-- ═════════════════════════════════════════════════════════════════════════════

-- Validates and normalises to the first day of the month.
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

-- At 18 the parent's approval and rights end.
create or replace function public.gg_close_consent_adult(p_uid uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  update public.parental_consents set revoked_at = now(), revoked_reason = 'turned_18'
   where child_id = p_uid and revoked_at is null;
  delete from public.parent_link_codes where child_id = p_uid and used_at is null;
  update public.profiles set consent_locked_by = null where id = p_uid;
end;
$$;
revoke all on function public.gg_close_consent_adult(uuid) from public, anon, authenticated;

-- Writes birth month + band + consent status for an existing profile (age already checked: ≥ 13).
create or replace function public.gg_apply_birth_month(p_uid uuid, p_month date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_band    text := case when public.gg_age_years(p_month) >= 18 then 'adult' else 'teen' end;
  v_status  text;
begin
  select case
           when v_band = 'adult' then 'not_required'
           when exists (select 1 from public.parental_consents c
                        where c.child_id = p_uid and c.revoked_at is null) then 'granted'
           when p.consent_status = 'revoked' or p.consent_locked_by is not null then 'revoked'
           else 'pending'
         end
    into v_status
  from public.profiles p where p.id = p_uid;

  update public.profiles set birth_month = p_month, age_band = v_band, consent_status = v_status
   where id = p_uid;

  if v_band = 'adult' then
    perform public.gg_close_consent_adult(p_uid);
  else
    -- no tracking of children: drop what was recorded before we knew
    delete from public.app_events where profile_id = p_uid;
    update public.app_errors set profile_id = null where profile_id = p_uid;
    if v_status <> 'granted' then
      perform public.gg_social_lockdown(p_uid);
    end if;
  end if;
  return jsonb_build_object('age_band', v_band, 'consent_status', v_status, 'saved', true);
end;
$$;

-- complete_age_and_terms(p_birth_year, p_birth_month, p_terms_version) → {age_band, consent_status, saved}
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
  v_prof   public.profiles%rowtype;
  v_has    boolean;
  v_band   text;
  v_res    jsonb;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if char_length(v_terms) not between 1 and 40 then
    raise exception 'invalid_terms_version' using errcode = '22023', hint = 'invalid_terms_version';
  end if;
  v_month := public.gg_birth_month(p_birth_year, p_birth_month);

  select * into v_prof from public.profiles where id = me for update;
  v_has := found;
  -- Checked before the age, so a second attempt can never turn into "under_13, delete the account".
  if v_has and v_prof.birth_month is not null and v_prof.birth_month <> v_month then
    perform public.gg_fail('birth_month_locked', 'Your birth month is already set. Contact support to correct it.');
  end if;
  if public.gg_age_years(v_month) < 13 then
    perform public.gg_fail('under_13', 'You need to be at least 13 to use Vinq.');
  end if;

  if not v_has then
    v_band := case when public.gg_age_years(v_month) >= 18 then 'adult' else 'teen' end;
    if v_band = 'teen' then
      delete from public.app_events where profile_id = me;
      update public.app_errors set profile_id = null where profile_id = me;
    end if;
    return jsonb_build_object('age_band', v_band,
      'consent_status', case when v_band = 'adult' then 'not_required' else 'pending' end, 'saved', false);
  end if;

  perform public.gg_rate_check(me, 'age_step', 10, 3600);
  v_res := public.gg_apply_birth_month(me, v_month);
  update public.profiles set terms_version = v_terms, terms_accepted_at = now() where id = me;
  return v_res;
end;
$$;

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

drop function if exists public.moderator_set_birth_month(uuid, integer, integer);
-- moderator_set_birth_month(p_profile_id, p_birth_year, p_birth_month, p_reason) → {age_band, consent_status, saved}
-- Support corrections only, never your own. Audited. Under 13 is refused: delete that account instead.
-- A correction to adult closes any parental consent ('turned_18'); a teen keeps an existing one.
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

-- moderator_release_consent_lock(p_child_id, p_reason) → void. After a withdrawal only the same parent can
-- approve again; this lets another parent or guardian do it (support has checked who they are). The child
-- still needs an approval. Audited.
create or replace function public.moderator_release_consent_lock(p_child_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := public.gg_require_moderator();
begin
  if p_child_id = me then
    perform public.gg_fail('cannot_change_own', 'Ask another moderator.');
  end if;
  perform 1 from public.profiles where id = p_child_id and consent_locked_by is not null for update;
  if not found then
    raise exception 'No locked account found' using errcode = 'P0002';
  end if;
  perform public.gg_audit(me, p_child_id, 'release_consent_lock', p_reason);
  update public.profiles set consent_locked_by = null where id = p_child_id;
end;
$$;

-- get_my_consent() → {age_band, consent_status, parent: {display_name}|null, code_expires_at, terms_version}
-- age_band null = the age step is still to be done. Also moves a teen who has turned 18 to 'adult'.
create or replace function public.get_my_consent()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me        uuid := auth.uid();
  v_prof    public.profiles%rowtype;
  v_parent  jsonb;
  v_expires timestamptz;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  update public.profiles set age_band = 'adult', consent_status = 'not_required'
   where id = me and age_band = 'teen' and public.gg_age_band(me) = 'adult';
  if found then
    perform public.gg_close_consent_adult(me);
  end if;
  select * into v_prof from public.profiles where id = me;

  if v_prof.age_band = 'teen' then
    select jsonb_build_object('display_name', p.display_name) into v_parent
    from public.parental_consents c join public.profiles p on p.id = c.parent_id
    where c.child_id = me and c.revoked_at is null;
    select c.expires_at into v_expires
    from public.parent_link_codes c
    where c.child_id = me and c.used_at is null and c.expires_at > now();
  end if;

  return jsonb_build_object(
    'age_band', v_prof.age_band,
    'consent_status', v_prof.consent_status,
    'parent', v_parent,
    'code_expires_at', v_expires,
    'terms_version', v_prof.terms_version);
end;
$$;

revoke all on function public.gg_birth_month(integer, integer)     from public, anon, authenticated;
revoke all on function public.gg_apply_birth_month(uuid, date)     from public, anon, authenticated;
revoke all on function public.complete_age_and_terms(integer, integer, text)        from public, anon;
revoke all on function public.moderator_set_birth_month(uuid, integer, integer, text) from public, anon;
revoke all on function public.moderator_release_consent_lock(uuid, text)            from public, anon;
revoke all on function public.get_my_consent()                                      from public, anon;
grant execute on function public.complete_age_and_terms(integer, integer, text)     to authenticated;
grant execute on function public.moderator_set_birth_month(uuid, integer, integer, text) to authenticated;
grant execute on function public.moderator_release_consent_lock(uuid, text)         to authenticated;
grant execute on function public.get_my_consent()                                   to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Parents
-- Code: 10 characters from 31 symbols (no 0, O, 1, I, L) = 31^10 ≈ 8.2 × 10^14 possibilities, valid 48 h.
-- Attempts: 10 an hour per parent account and 300 an hour across all accounts (14,400 in a code's life).
-- With 10,000 codes open at once that is less than a 1 in 5 million chance of anyone hitting any of them.
-- A wrong code is RETURNED ({ok:false}), not raised: an exception would roll back the attempt count.
--
-- The approving account must be at least 7 days old with a confirmed email. This slows a child who makes a
-- second "adult" account; it is NOT verifiable parental consent (DPDP Rule 10). See docs/SECURITY.md.
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function public.gg_code_hash(p_code text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
$$;

-- Uniform over the alphabet: random bytes from gen_random_uuid() (bytes 6 and 8 carry fixed bits and are
-- skipped), values ≥ 248 (= 31 × 8) are thrown away.
create or replace function public.gg_new_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  c_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_bytes  bytea;
  v_byte   integer;
  v_code   text := '';
  i        integer;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    foreach i in array array[0,1,2,3,4,5,10,11,12,13,14,15] loop
      v_byte := get_byte(v_bytes, i);
      if v_byte < 248 then
        v_code := v_code || substr(c_alphabet, (v_byte % 31) + 1, 1);
        if char_length(v_code) = 10 then
          return v_code;
        end if;
      end if;
    end loop;
  end loop;
end;
$$;

-- create_parent_link_code() → {code, expires_at}. Teens only. Replaces any earlier code. 5 per hour.
create or replace function public.create_parent_link_code()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me        uuid := public.gg_scrim_actor(true);
  v_band    text := public.gg_age_band(me);
  v_code    text;
  v_expires timestamptz;
begin
  if v_band is null then
    perform public.gg_fail('age_required', 'Tell us your birth month to use this.');
  end if;
  if v_band <> 'teen' then
    perform public.gg_fail('not_a_teen', 'Only players aged 13–17 need a parent''s approval.');
  end if;
  if public.gg_age_ok(me) then
    perform public.gg_fail('already_approved', 'A parent has already approved your account.');
  end if;
  perform public.gg_rate_check(me, 'parent_code_create', 5, 3600);

  delete from public.parent_link_codes where child_id = me and used_at is null;
  v_code := public.gg_new_code();
  insert into public.parent_link_codes (child_id, code_hash)
  values (me, public.gg_code_hash(v_code))
  returning expires_at into v_expires;
  return jsonb_build_object('code', v_code, 'expires_at', v_expires);
end;
$$;

-- The limit across all accounts (same error shape as gg_rate_check).
create or replace function public.gg_code_attempt_global()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('gg_code_global', 0));
  if (select count(*) from public.gg_code_attempts where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'rate_limited' using errcode = 'P0001', hint = 'rate_limited',
      detail = 'Too many attempts right now. Try again in an hour.';
  end if;
  insert into public.gg_code_attempts default values;
  if random() < 0.01 then
    delete from public.gg_code_attempts where created_at < now() - interval '2 days';
  end if;
end;
$$;

-- approve_child_with_code(p_code) → {ok:true, child_id, username, display_name, granted_at}
--                                 | {ok:false, error:'invalid_code'}
-- invalid_code = wrong, expired, already used, or another parent withdrew approval for this child.
create or replace function public.approve_child_with_code(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me         uuid := public.gg_scrim_actor();
  v_band     text := public.gg_age_band(me);
  v_link     public.parent_link_codes%rowtype;
  v_child    public.profiles%rowtype;
  v_created  timestamptz;
  v_email_ok timestamptz;
  v_at       timestamptz;
begin
  if v_band is null then
    perform public.gg_fail('age_required', 'Tell us your birth month to use this.');
  end if;
  if v_band <> 'adult' then
    perform public.gg_fail('adult_required', 'Only an adult can approve an account.');
  end if;
  select u.created_at, u.email_confirmed_at into v_created, v_email_ok from auth.users u where u.id = me;
  if v_email_ok is null then
    perform public.gg_fail('email_not_confirmed', 'Confirm your email address first.');
  end if;
  if v_created is null or v_created > now() - interval '7 days' then
    perform public.gg_fail('parent_account_too_new', 'Your account needs to be at least 7 days old to approve a child.');
  end if;
  perform public.gg_rate_check(me, 'parent_code_attempt', 10, 3600);
  perform public.gg_code_attempt_global();

  select * into v_link from public.parent_link_codes
   where code_hash = public.gg_code_hash(p_code) and used_at is null and expires_at > now()
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  if v_link.child_id = me then
    perform public.gg_fail('cannot_approve_self', 'You can''t approve your own account.');
  end if;
  select * into v_child from public.profiles where id = v_link.child_id for update;
  if public.gg_age_band(v_child.id) is distinct from 'teen' or v_child.consent_status = 'granted'
     or v_child.consent_locked_by <> me then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  -- the hourly attempt check above holds a per-parent lock, so this count cannot race
  if (select count(*) from public.parental_consents c
      where c.parent_id = me and c.revoked_at is null and public.gg_age_band(c.child_id) = 'teen') >= 4 then
    perform public.gg_fail('child_limit', 'You can approve up to 4 children.');
  end if;

  update public.parent_link_codes set used_at = now() where id = v_link.id;
  insert into public.parental_consents (child_id, parent_id, terms_version, parent_account_age_days)
  values (v_child.id, me, v_child.terms_version, floor(extract(epoch from (now() - v_created)) / 86400)::integer)
  returning granted_at into v_at;
  update public.profiles set consent_status = 'granted', consent_locked_by = null where id = v_child.id;

  perform public.gg_notify(
    v_child.id, 'moderation', 'Your parent approved your account',
    'You can now post, chat and find teammates.',
    public.gg_route('/notifications'), me,
    jsonb_build_object('action', 'consent_granted'),
    p_show_actor => false, p_respect_blocks => false);

  return jsonb_build_object('ok', true, 'child_id', v_child.id, 'username', v_child.username,
                            'display_name', v_child.display_name, 'granted_at', v_at);
end;
$$;

-- Who may act as this teen's parent: the parent of the single active consent; after a withdrawal, the
-- parent who withdrew. Never an older record. Nobody once the player is 18.
create or replace function public.gg_parent_of(p_child uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when public.gg_age_band(p_child) = 'teen' then coalesce(
    (select c.parent_id from public.parental_consents c where c.child_id = p_child and c.revoked_at is null),
    (select p.consent_locked_by from public.profiles p where p.id = p_child)) end;
$$;

create or replace function public.gg_require_parent(p_parent uuid, p_child uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform 1 from public.profiles where id = p_child for update;
  if public.gg_parent_of(p_child) is distinct from p_parent then
    raise exception 'child_not_found' using errcode = 'P0002', hint = 'child_not_found';
  end if;
end;
$$;

-- list_my_children() → rows (child_id, username, display_name, avatar_url, granted_at, consent_status)
-- consent_status 'granted' | 'revoked' (a child you withdrew stays listed so you can still delete them).
create or replace function public.list_my_children()
returns table (
  child_id        uuid,
  username        text,
  display_name    text,
  avatar_url      text,
  granted_at      timestamptz,
  consent_status  text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public.gg_scrim_actor(true);
begin
  return query
  select p.id, p.username, p.display_name, p.avatar_url,
         (select max(c.granted_at) from public.parental_consents c where c.child_id = p.id and c.parent_id = me),
         case when exists (select 1 from public.parental_consents c
                           where c.child_id = p.id and c.parent_id = me and c.revoked_at is null)
              then 'granted' else 'revoked' end
  from public.profiles p
  where p.id in (select c.child_id from public.parental_consents c where c.parent_id = me)
    and public.gg_parent_of(p.id) = me
  order by 5, p.id;
end;
$$;

create or replace function public.revoke_child_consent(p_child_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me  uuid := public.gg_scrim_actor(true);
begin
  perform public.gg_require_parent(me, p_child_id);
  update public.parental_consents set revoked_at = now(), revoked_reason = 'parent_revoked'
   where child_id = p_child_id and parent_id = me and revoked_at is null;
  if not found then
    return;  -- already withdrawn
  end if;
  update public.profiles set consent_status = 'revoked', consent_locked_by = me where id = p_child_id;
  delete from public.parent_link_codes where child_id = p_child_id and used_at is null;
  perform public.gg_social_lockdown(p_child_id);
  perform public.gg_notify(
    p_child_id, 'moderation', 'Your parent withdrew their approval',
    'Posting, chat and finding teammates are switched off.',
    public.gg_route('/notifications'), me,
    jsonb_build_object('action', 'consent_revoked'),
    p_show_actor => false, p_respect_blocks => false);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Deletion
-- ═════════════════════════════════════════════════════════════════════════════

-- The body of delete_my_account (0003), for any account. Internal.
-- Storage files are queued, not deleted here: Supabase refuses SQL deletes on storage.objects.
-- DMs are still removed for both people, as the privacy policy and delete-account page promise.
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

create or replace function public.request_child_deletion(p_child_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me  uuid := public.gg_scrim_actor(true);
begin
  perform public.gg_require_parent(me, p_child_id);
  raise log 'child_account_deleted parent=% child=%', me, p_child_id;
  perform public.gg_delete_account(p_child_id);
end;
$$;

-- purge_incomplete_signups(p_days) → number of accounts deleted. SERVICE ROLE ONLY; run it daily.
-- Deletes sign-ups older than p_days that never made a player card, or made one after the age gate went
-- live and never did the age step (this is how abandoned and under-13 sign-ups leave the server).
-- Players who had a card before 0021 are never touched. At most 500 per call.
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

-- A consent record disappears with the parent's account. Nobody could withdraw it any more, so the child
-- goes back to "needs approval".
create or replace function public.handle_consent_removed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.revoked_at is null
     and exists (select 1 from public.profiles p where p.id = old.child_id)
     and public.gg_age_band(old.child_id) = 'teen' then
    update public.profiles set consent_status = 'revoked' where id = old.child_id;
    perform public.gg_social_lockdown(old.child_id);
  end if;
  return null;
end;
$$;
drop trigger if exists parental_consents_after_delete on public.parental_consents;
create trigger parental_consents_after_delete
  after delete on public.parental_consents
  for each row execute function public.handle_consent_removed();

revoke all on function public.gg_code_hash(text)                 from public, anon, authenticated;
revoke all on function public.gg_new_code()                      from public, anon, authenticated;
revoke all on function public.gg_code_attempt_global()           from public, anon, authenticated;
revoke all on function public.gg_parent_of(uuid)                 from public, anon, authenticated;
revoke all on function public.gg_require_parent(uuid, uuid)      from public, anon, authenticated;
revoke all on function public.gg_delete_account(uuid)            from public, anon, authenticated;
revoke all on function public.handle_consent_removed()           from public, anon, authenticated;
revoke all on function public.create_parent_link_code()          from public, anon;
revoke all on function public.approve_child_with_code(text)      from public, anon;
revoke all on function public.list_my_children()                 from public, anon;
revoke all on function public.revoke_child_consent(uuid)         from public, anon;
revoke all on function public.request_child_deletion(uuid)       from public, anon;
revoke all on function public.delete_my_account()                from public, anon;
grant execute on function public.create_parent_link_code()       to authenticated;
grant execute on function public.approve_child_with_code(text)   to authenticated;
grant execute on function public.list_my_children()              to authenticated;
grant execute on function public.revoke_child_consent(uuid)      to authenticated;
grant execute on function public.request_child_deletion(uuid)    to authenticated;
grant execute on function public.delete_my_account()             to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Gates on writes
-- Triggers judge the signed-in caller (auth.uid()); server code without a player JWT is not gated.
-- Named "<table>_a0_…" so they run before the rate limit and the text filters.
-- Not gated on purpose: blocks, reports, feedback (safety), deletes, declines, closing a lobby,
-- the player card itself (onboarding needs it).
-- ═════════════════════════════════════════════════════════════════════════════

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

-- Arguments: the two columns that name the players.
create or replace function public.handle_contact_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  a  uuid := nullif(to_jsonb(new) ->> tg_argv[0], '')::uuid;
  b  uuid := nullif(to_jsonb(new) ->> tg_argv[1], '')::uuid;
begin
  if me is not null then
    perform public.gg_require_contact(me, case when a = me then b else a end);
  end if;
  return new;
end;
$$;

-- Joining something with a shared chat or roster: party, team, squad chat, scrim.
create or replace function public.handle_group_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me        uuid := auth.uid();
  v_row     jsonb := to_jsonb(new);
  v_joiners uuid[];
  v_members uuid[];
  v_post    public.lfg_posts%rowtype;
begin
  if me is null then
    return new;
  end if;
  perform public.gg_require_social(me);

  if tg_table_name = 'party_members' then
    v_joiners := array[(v_row ->> 'profile_id')::uuid];
    select coalesce(array_agg(profile_id), '{}') into v_members
    from public.party_members where party_id = (v_row ->> 'party_id')::uuid;
  elsif tg_table_name = 'team_members' then
    v_joiners := array[(v_row ->> 'profile_id')::uuid];
    select coalesce(array_agg(profile_id), '{}') into v_members
    from public.team_members where team_id = (v_row ->> 'team_id')::uuid;
  elsif tg_table_name = 'lfg_requests' then
    select * into v_post from public.lfg_posts where id = (v_row ->> 'post_id')::uuid;
    v_joiners := array[(v_row ->> 'requester_id')::uuid];
    if tg_op = 'INSERT' then
      -- Triggers run before RLS: never answer about someone else's age status. RLS refuses the row.
      if v_joiners[1] is distinct from me then
        return new;
      end if;
      perform public.gg_require_contact(v_joiners[1], v_post.author_id);
      return new;
    end if;
    select array_agg(x) into v_members from (
      select v_post.author_id as x
      union
      select profile_id from public.conversation_members where conversation_id = v_post.conversation_id
    ) s;
  else  -- scrim_requests: the two rosters end up in one group chat → everyone in the captain's band
    select coalesce(array_agg(profile_id), '{}') into v_members
    from public.team_members
    where team_id = (v_row ->> 'team_id')::uuid
       or team_id = (select s.host_team_id from public.scrims s where s.id = (v_row ->> 'scrim_id')::uuid);
    if not public.gg_same_band_all(v_members, public.gg_age_band(me)) then
      perform public.gg_mismatch();
    end if;
    return new;
  end if;

  if not public.gg_group_compatible(v_joiners, v_members) then
    perform public.gg_mismatch();
  end if;
  return new;
end;
$$;

-- Messages: group chats only need the sender to pass the gate. In a DM, a teen without consent cannot be
-- written to, and a teen and an adult can only talk if they are friends. A partner who has not done the
-- age step yet does not freeze an existing thread.
create or replace function public.gg_require_dm(p_me uuid, p_conversation uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_other uuid;
  v_band  text;
begin
  perform public.gg_require_social(p_me);
  select cm.profile_id into v_other
  from public.conversations c
  join public.conversation_members cm on cm.conversation_id = c.id
  where c.id = p_conversation and not c.is_group and cm.profile_id <> p_me
    -- only for the caller's own threads (triggers run before RLS, which refuses everyone else)
    and exists (select 1 from public.conversation_members mine
                where mine.conversation_id = c.id and mine.profile_id = p_me)
  limit 1;
  if v_other is null then
    return;
  end if;
  v_band := public.gg_age_band(v_other);
  if public.gg_blocked_pair(p_me, v_other) or (v_band = 'teen' and not public.gg_age_ok(v_other)) then
    perform public.gg_mismatch();
  end if;
  if v_band <> public.gg_age_band(p_me) and not public.gg_are_friends(p_me, v_other) then
    perform public.gg_mismatch();
  end if;
end;
$$;

create or replace function public.handle_message_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    perform public.gg_require_dm(auth.uid(), new.conversation_id);
  end if;
  return new;
end;
$$;

revoke all on function public.handle_age_gate()          from public, anon, authenticated;
revoke all on function public.handle_contact_gate()      from public, anon, authenticated;
revoke all on function public.handle_group_gate()        from public, anon, authenticated;
revoke all on function public.gg_require_dm(uuid, uuid)  from public, anon, authenticated;
revoke all on function public.handle_message_gate()      from public, anon, authenticated;

-- get_or_create_dm: 0003 + the gate. Opening an existing thread follows the message rule.
-- "Player not found" and the block refusal are folded into the neutral error.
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
  -- 0021: unknown player, blocked, other band … all answer 'age_band_mismatch' (gg_require_contact / _dm).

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
    perform public.gg_require_contact(me, other_id);
    insert into public.conversations (is_group) values (false) returning id into cid;
    insert into public.conversation_members (conversation_id, profile_id)
    values (cid, me), (cid, other_id);
  else
    perform public.gg_require_dm(me, cid);
  end if;

  return cid;
end;
$$;
revoke all on function public.get_or_create_dm(uuid) from public, anon;
grant execute on function public.get_or_create_dm(uuid) to authenticated;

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
      ('messages',               'a0_age_gate',       'insert',                        'handle_message_gate()',                            null),
      ('lfg_posts',              'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('lfg_posts',              'a0_age_gate_edit',  'update',                        'handle_age_gate()',
         'new.title is distinct from old.title or new.description is distinct from old.description '
         || 'or new.expires_at > old.expires_at or (new.status = ''open'' and old.status <> ''open'')'),
      ('lfg_requests',           'a0_age_gate',       'insert',                        'handle_group_gate()',                              null),
      ('lfg_requests',           'a0_age_gate_edit',  'update of status',              'handle_group_gate()',
         'new.status = ''accepted'' and old.status is distinct from ''accepted'''),
      ('friendships',            'a0_age_gate',       'insert',                        'handle_contact_gate(''requester_id'', ''addressee_id'')', null),
      ('friendships',            'a0_age_gate_edit',  'update of status',              'handle_contact_gate(''requester_id'', ''addressee_id'')',
         'new.status = ''accepted'' and old.status is distinct from ''accepted'''),
      ('party_invites',          'a0_age_gate',       'insert',                        'handle_contact_gate(''from_id'', ''to_id'')',      null),
      ('party_members',          'a0_age_gate',       'insert',                        'handle_group_gate()',                              null),
      ('parties',                'a0_age_gate_edit',  'update of voice_link',          'handle_age_gate()',
         'new.voice_link is not null and new.voice_link is distinct from old.voice_link'),
      ('teams',                  'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('team_invites',           'a0_age_gate',       'insert',                        'handle_contact_gate(''invited_by'', ''profile_id'')', null),
      ('team_members',           'a0_age_gate',       'insert',                        'handle_group_gate()',                              null),
      ('scrims',                 'a0_age_gate',       'insert',                        'handle_age_gate()',                                null),
      ('scrims',                 'a0_age_gate_edit',  'update of stream_url',          'handle_age_gate()',
         'new.stream_url is not null and new.stream_url is distinct from old.stream_url'),
      ('scrim_requests',         'a0_age_gate',       'insert',                        'handle_group_gate()',                              null),
      ('scrim_requests',         'a0_age_gate_edit',  'update of status',              'handle_group_gate()',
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


-- ── Public content: you can only comment on / react to your own age band ────────────────────────────
-- Content of the other band is invisible (section 7), so the refusal is exactly the "not found" one.
create or replace function public.gg_require_audience(p_me uuid, p_target uuid, p_missing text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_target = p_me then
    return;
  end if;
  if p_target is null or public.gg_blocked_pair(p_me, p_target) or not public.gg_age_ok(p_target)
     or public.gg_age_band(p_target) is distinct from public.gg_age_band(p_me) then
    raise exception '%', p_missing using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.handle_audience_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_row  jsonb := to_jsonb(new);
  a      uuid;
  b      uuid;
begin
  if me is null then
    return new;
  end if;
  if tg_table_name in ('community_replies', 'community_post_ggs') then
    select author_id into a from public.community_posts where id = (v_row ->> 'post_id')::uuid;
    perform public.gg_require_audience(me, a, 'Post not found');
  elsif tg_table_name = 'community_reply_ggs' then
    select r.author_id, p.author_id into a, b
    from public.community_replies r join public.community_posts p on p.id = r.post_id
    where r.id = (v_row ->> 'reply_id')::uuid;
    perform public.gg_require_audience(me, a, 'Reply not found');
    perform public.gg_require_audience(me, b, 'Reply not found');
  elsif tg_table_name in ('clip_comments', 'clip_ggs') then
    select author_id into a from public.clips where id = (v_row ->> 'clip_id')::uuid;
    perform public.gg_require_audience(me, a, 'Clip not found');
  elsif tg_table_name = 'community_posts' then   -- marking a solution notifies the reply's author
    select author_id into a from public.community_replies where id = (v_row ->> 'solved_reply_id')::uuid;
    perform public.gg_require_audience(me, a, 'Reply not found');
  else  -- teammate_ratings: it notifies the player rated
    a := (v_row ->> 'ratee_id')::uuid;
    if not public.gg_are_friends(me, a)
       and public.gg_age_band(a) is distinct from public.gg_age_band(me) then
      perform public.gg_mismatch();
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.gg_require_audience(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.handle_audience_gate()                from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['community_replies','community_post_ggs','community_reply_ggs',
                           'clip_comments','clip_ggs','teammate_ratings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_a0_audience', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.handle_audience_gate()',
                   t || '_a0_audience', t);
  end loop;
end;
$$;
drop trigger if exists community_posts_a0_audience on public.community_posts;
create trigger community_posts_a0_audience before update of solved_reply_id on public.community_posts
  for each row when (new.solved_reply_id is not null and new.solved_reply_id is distinct from old.solved_reply_id)
  execute function public.handle_audience_gate();

-- ── Contact RPCs: one neutral refusal, checked before anything else about the target ──────────────
create or replace function public.invite_to_party(p_profile_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_party  public.parties%rowtype;
  v_id     uuid;
  v_me     text;
begin
  if p_profile_id is null or p_profile_id = me then
    raise exception 'You can''t invite yourself' using errcode = '22023';
  end if;
  -- 0021: unknown, blocked, unapproved, other band → the same 'age_band_mismatch'
  perform public.gg_require_contact(me, p_profile_id);

  -- My party (locked), or a new one with me as leader.
  select p.* into v_party
  from public.parties p join public.party_members pm on pm.party_id = p.id
  where pm.profile_id = me
  for update of p;
  if not found then
    begin
      insert into public.parties (leader_id) values (me) returning * into v_party;
      insert into public.party_members (party_id, profile_id) values (v_party.id, me);
    exception when unique_violation then
      raise exception 'Your party changed. Try again.' using errcode = '40001';
    end;
  end if;
  if v_party.leader_id <> me then
    raise exception 'Only the party leader can invite players' using errcode = '42501';
  end if;
  if exists (select 1 from public.party_members where party_id = v_party.id and profile_id = p_profile_id) then
    raise exception 'This player is already in your party' using errcode = '22023';
  end if;

  update public.party_invites set status = 'expired'
   where party_id = v_party.id and status = 'pending' and expires_at <= now();

  select id into v_id from public.party_invites
   where party_id = v_party.id and to_id = p_profile_id and status = 'pending';
  if v_id is not null then
    return v_id; -- already invited
  end if;

  if (select count(*) from public.party_members where party_id = v_party.id)
     + (select count(*) from public.party_invites where party_id = v_party.id and status = 'pending') >= 5 then
    raise exception 'Your party is full (5 players, including pending invites)' using errcode = '22023';
  end if;

  insert into public.party_invites (party_id, from_id, to_id)
  values (v_party.id, me, p_profile_id)
  returning id into v_id;

  select display_name into v_me from public.profiles where id = me;
  perform public.gg_notify(
    p_profile_id, 'party_invite',
    left(coalesce(v_me, 'A player') || ' invited you to their party', 80),
    'Join the squad in the Lobby. The invite expires in 1 hour.',
    public.gg_route('/lobby'), me,
    jsonb_build_object('party_id', v_party.id, 'invite_id', v_id));
  return v_id;
end;
$$;
revoke all on function public.invite_to_party(uuid) from public, anon;
grant execute on function public.invite_to_party(uuid) to authenticated;

create or replace function public.invite_to_team(p_team_id uuid, p_profile_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me      uuid := public.gg_scrim_actor();
  v_team  public.teams%rowtype;
  v_game  text;
  v_me    text;
  v_id    uuid;
begin
  select * into v_team from public.teams where id = p_team_id for update;
  if not found then
    raise exception 'Team not found' using errcode = 'P0002';
  end if;
  if v_team.captain_id is distinct from me then
    raise exception 'Only the team captain can invite players' using errcode = '42501';
  end if;
  if p_profile_id is null or p_profile_id = me then
    raise exception 'You can''t invite yourself' using errcode = '22023';
  end if;
  -- 0021: unknown, blocked, unapproved, other band → the same 'age_band_mismatch'
  perform public.gg_require_contact(me, p_profile_id);
  select name into v_game from public.games where id = v_team.game_id;
  if exists (select 1 from public.team_members where profile_id = p_profile_id and game_id = v_team.game_id) then
    raise exception 'This player is already on a team for %', v_game using errcode = '22023';
  end if;
  if (select count(*) from public.team_members where team_id = p_team_id) >= 7 then
    raise exception 'Your team is full (7 players max)' using errcode = '22023';
  end if;

  select id into v_id from public.team_invites
   where team_id = p_team_id and profile_id = p_profile_id and status = 'pending';
  if v_id is not null then
    return v_id; -- already invited
  end if;

  insert into public.team_invites (team_id, profile_id, invited_by)
  values (p_team_id, p_profile_id, me)
  returning id into v_id;

  select display_name into v_me from public.profiles where id = me;
  perform public.gg_notify(
    p_profile_id, 'team_invite',
    coalesce(v_me, 'A captain') || ' invited you to ' || v_team.name,
    '[' || v_team.tag || '] · ' || coalesce(v_game, 'Scrims') || ' team',
    public.gg_route('/teams/[id]', p_team_id), me,
    jsonb_build_object('team_id', p_team_id, 'invite_id', v_id));
  return v_id;
end;
$$;
revoke all on function public.invite_to_team(uuid, uuid) from public, anon;
grant execute on function public.invite_to_team(uuid, uuid) to authenticated;

-- ── Tournaments: a cup belongs to its organiser's age band ───────────────────────────────────────────
-- Every player of a registering team must be approved and in the organiser's band.
create or replace function public.handle_tournament_band()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org     uuid;
  v_team    uuid[];
  v_others  uuid[];
begin
  if auth.uid() is null then
    return new;
  end if;
  select organiser_id into v_org from public.tournaments where id = new.tournament_id;
  select coalesce(array_agg(profile_id), '{}') into v_team
  from public.team_members where team_id = new.team_id;
  select coalesce(array_agg(tm.profile_id), '{}') into v_others
  from public.tournament_teams tt join public.team_members tm on tm.team_id = tt.team_id
  where tt.tournament_id = new.tournament_id and tt.team_id <> new.team_id and tt.status <> 'withdrawn';
  if not public.gg_same_band_all(v_team, public.gg_age_band(v_org))
     or not public.gg_group_compatible(v_team, v_others) then
    perform public.gg_mismatch();
  end if;
  return new;
end;
$$;
revoke all on function public.handle_tournament_band() from public, anon, authenticated;

drop trigger if exists tournament_teams_a0_band on public.tournament_teams;
create trigger tournament_teams_a0_band before insert on public.tournament_teams
  for each row execute function public.handle_tournament_band();
drop trigger if exists tournament_teams_a0_band_edit on public.tournament_teams;
create trigger tournament_teams_a0_band_edit before update of status on public.tournament_teams
  for each row when (new.status = 'registered' and old.status is distinct from 'registered')
  execute function public.handle_tournament_band();

-- gg_tournament_ready_match: checked again when the match chat is made (rosters can change).
create or replace function public.gg_tournament_ready_match(p_match_id uuid, p_actor uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_m    public.tournament_matches%rowtype;
  v_t    public.tournaments%rowtype;
  v_cid  uuid;
  v_lbl  text;
  v_rnd  text;
  v_last integer;
  v_band text;   -- 0021
begin
  select * into v_m from public.tournament_matches where id = p_match_id for update;
  select * into v_t from public.tournaments where id = v_m.tournament_id;
  if v_m.team_a_id is null or v_m.team_b_id is null or v_m.status <> 'pending' then
    return;
  end if;
  v_lbl := public.gg_team_label(v_m.team_a_id) || ' vs ' || public.gg_team_label(v_m.team_b_id);
  select max(round) into v_last from public.tournament_matches where tournament_id = v_t.id;
  v_rnd := case when v_m.round = v_last then 'Final'
                when v_m.round = v_last - 1 then 'Semi-final'
                else 'Round ' || v_m.round end;

  -- 0021: the match chat only ever holds one age band (the organiser's) of approved players
  v_band := coalesce(public.gg_age_band(v_t.organiser_id),
                     (select public.gg_age_band(captain_id) from public.teams where id = v_m.team_a_id));

  insert into public.conversations (is_group, title)
  values (true, left(v_lbl || ' · ' || v_t.name, 120))
  returning id into v_cid;
  insert into public.conversation_members (conversation_id, profile_id)
  select v_cid, r.profile_id from public.tournament_rosters r
  where r.tournament_id = v_t.id and r.team_id in (v_m.team_a_id, v_m.team_b_id)
    and public.gg_age_band(r.profile_id) = v_band and public.gg_age_ok(r.profile_id)   -- 0021
  union
  select v_cid, v_t.organiser_id where v_t.organiser_id is not null
                                   and exists (select 1 from public.profiles where id = v_t.organiser_id)
                                   and public.gg_age_band(v_t.organiser_id) = v_band   -- 0021
                                   and public.gg_age_ok(v_t.organiser_id)
  on conflict (conversation_id, profile_id) do nothing;

  update public.tournament_matches
     set status = 'ready', conversation_id = v_cid, started_at = now()
   where id = p_match_id;

  perform public.gg_notify_team(
    v_m.team_a_id, 'tournament_update', left(v_rnd || ' ready: ' || v_lbl, 80), v_t.name,
    public.gg_route('/tournaments/match/[id]', p_match_id), p_actor,
    jsonb_build_object('tournament_id', v_t.id, 'match_id', p_match_id, 'conversation_id', v_cid));
  perform public.gg_notify_team(
    v_m.team_b_id, 'tournament_update', left(v_rnd || ' ready: ' || v_lbl, 80), v_t.name,
    public.gg_route('/tournaments/match/[id]', p_match_id), p_actor,
    jsonb_build_object('tournament_id', v_t.id, 'match_id', p_match_id, 'conversation_id', v_cid));
end;
$$;
revoke all on function public.gg_tournament_ready_match(uuid, uuid) from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Visibility: teens and adults are separate communities
-- The predicates live in schema gg_private, which the API does not expose: RLS can use them, but nobody
-- can call them through /rest/v1/rpc to probe whether some player is a minor.
--   content (posts, replies, clips, comments): own, or same band and approved, or moderator
--   player  (card, games, rosters)           : the above, or an accepted friend, or the player's parent
-- A player who has not done the age step sees only their own things and their friends' cards, and is
-- not shown to others.
-- ═════════════════════════════════════════════════════════════════════════════

create schema if not exists gg_private;
revoke all on schema gg_private from public;
grant usage on schema gg_private to authenticated, service_role;

create or replace function gg_private.can_view_content(p_author uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    p_author = auth.uid()
    or coalesce(public.gg_age_band(auth.uid()) = public.gg_age_band(p_author) and public.gg_age_ok(p_author), false)
    or public.is_moderator(auth.uid()));
$$;

create or replace function gg_private.can_view_player(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select gg_private.can_view_content(p_other)
      or public.gg_are_friends(auth.uid(), p_other)
      or coalesce(public.gg_parent_of(p_other) = auth.uid(), false);
$$;

create or replace function gg_private.can_view_team(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.gg_is_team_member(p_team)
      or public.is_moderator(auth.uid())
      or exists (select 1 from public.teams t where t.id = p_team and gg_private.can_view_player(t.captain_id))
      or exists (select 1 from public.team_invites i
                 where i.team_id = p_team and i.profile_id = auth.uid() and i.status = 'pending');
$$;

create or replace function gg_private.can_view_tournament(p_tournament uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.tournaments t
                 where t.id = p_tournament and gg_private.can_view_content(t.organiser_id))
      or public.is_moderator(auth.uid())
      or exists (select 1 from public.tournament_teams tt
                 where tt.tournament_id = p_tournament and public.gg_is_team_member(tt.team_id))
      or exists (select 1 from public.tournament_rosters r
                 where r.tournament_id = p_tournament and r.profile_id = auth.uid());
$$;

-- A notification names its actor. No actor, or an actor whose account is gone, hides nothing.
create or replace function gg_private.can_view_actor(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_actor is null
      or not exists (select 1 from public.profiles p where p.id = p_actor)
      or gg_private.can_view_player(p_actor);
$$;

-- Direct reads of chat messages: nobody outside the teen community reads what a teen wrote (friends, the
-- parent and moderators excepted). A teen can still read what an adult sent them, so they can report it.
create or replace function gg_private.can_read_message_from(p_sender uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.gg_age_band(p_sender), '') <> 'teen'
      or coalesce(public.gg_age_band(auth.uid()) = 'teen', false)
      or public.gg_are_friends(auth.uid(), p_sender)
      or coalesce(public.gg_parent_of(p_sender) = auth.uid(), false)
      or public.is_moderator(auth.uid());
$$;

do $$
declare
  f text;
begin
  foreach f in array array['can_view_content(uuid)','can_view_player(uuid)','can_view_team(uuid)',
                           'can_view_tournament(uuid)','can_view_actor(uuid)','can_read_message_from(uuid)'] loop
    execute format('revoke all on function gg_private.%s from public, anon', f);
    execute format('grant execute on function gg_private.%s to authenticated, service_role', f);
  end loop;
end;
$$;

-- Restrictive = ANDed with the existing policies (blocks, ownership, removed clips …).
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('profiles',           'id = auth.uid() or gg_private.can_view_player(id)'),
      ('profile_games',      'profile_id = auth.uid() or gg_private.can_view_player(profile_id)'),
      ('clips',              'author_id = auth.uid() or gg_private.can_view_content(author_id)'),
      ('clip_comments',      'gg_private.can_view_content(author_id) '
                             || 'and exists (select 1 from public.clips c where c.id = clip_id)'),
      ('community_posts',    'author_id = auth.uid() or gg_private.can_view_content(author_id)'),
      ('community_replies',  'gg_private.can_view_content(author_id)'),
      ('lfg_posts',          'author_id = auth.uid() or gg_private.can_view_player(author_id)'),
      ('lfg_requests',       'requester_id = auth.uid() or gg_private.can_view_player(requester_id)'),
      ('teams',              'gg_private.can_view_team(id)'),
      ('team_members',       'profile_id = auth.uid() or gg_private.can_view_player(profile_id)'),
      ('scrims',             'public.gg_is_team_member(host_team_id) or public.gg_is_team_member(opponent_team_id) '
                             || 'or public.is_moderator(auth.uid()) '
                             || 'or ((host_team_id is null or gg_private.can_view_team(host_team_id)) '
                             || 'and (opponent_team_id is null or gg_private.can_view_team(opponent_team_id)))'),
      ('tournaments',        'organiser_id = auth.uid() or gg_private.can_view_tournament(id)'),
      ('tournament_teams',   'gg_private.can_view_tournament(tournament_id)'),
      ('tournament_matches', 'gg_private.can_view_tournament(tournament_id)'),
      ('tournament_rosters', 'profile_id = auth.uid() or (gg_private.can_view_tournament(tournament_id) '
                             || 'and gg_private.can_view_player(profile_id))'),
      ('organisers',         'profile_id = auth.uid() or gg_private.can_view_player(profile_id)'),
      ('messages',           'sender_id = auth.uid() or gg_private.can_read_message_from(sender_id)'),
      ('notifications',      'type = ''moderation'' or gg_private.can_view_actor((data ->> ''actor_id'')::uuid)')
    ) as v (tbl, cond)
  loop
    execute format('drop policy if exists %I on public.%I', r.tbl || '_select_age_band', r.tbl);
    execute format('create policy %I on public.%I as restrictive for select to authenticated using (%s)',
                   r.tbl || '_select_age_band', r.tbl, r.cond);
  end loop;
end;
$$;

-- In-game IDs and Steam (0010 / 0011): a shared chat only reveals them inside one band.
create or replace function public.gg_can_see_game_ids(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_target is not null and (
    p_target = auth.uid()
    or (
      not exists (
        select 1 from public.blocks b
        where (b.blocker_id = auth.uid() and b.blocked_id = p_target)
           or (b.blocker_id = p_target and b.blocked_id = auth.uid())
      )
      and (
        exists (
          select 1 from public.friendships f
          where f.status = 'accepted'
            and ((f.requester_id = auth.uid() and f.addressee_id = p_target)
              or (f.requester_id = p_target and f.addressee_id = auth.uid()))
        )
        -- 0021: sharing a chat only counts inside one age band (friends above keep working)
        or public.gg_age_band(auth.uid()) = public.gg_age_band(p_target) and public.gg_age_ok(p_target)
        and exists (
          select 1
          from public.conversation_members a
          join public.conversation_members b
            on b.conversation_id = a.conversation_id and b.profile_id = p_target
          join public.conversations c on c.id = a.conversation_id
          where a.profile_id = auth.uid()
            and (
              c.is_group
              or exists (select 1 from public.messages m
                         where m.conversation_id = c.id and m.sender_id = p_target)
            )
        )
      )
    )
  );
$$;
revoke all on function public.gg_can_see_game_ids(uuid) from public, anon;
grant execute on function public.gg_can_see_game_ids(uuid) to authenticated;

-- ── Read RPCs (SECURITY DEFINER skips RLS, so they filter themselves) ───────────────────────────────
-- find_squadmates: 0019 + caller must pass the gate ('age_required' / 'consent_required'), candidates are
-- approved players of the caller's band, and the private age columns never leave the database.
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
  v_band text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);
  v_band := public.gg_age_band(me);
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
      and public.gg_age_band(pr.id) = v_band
      and public.gg_age_ok(pr.id)
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = me and b.blocked_id = pr.id)
           or (b.blocker_id = pr.id and b.blocked_id = me)
      )
  )
  select jsonb_build_object(
           'profile', to_jsonb(c.pr) - array['banned_until','birth_month','age_band','consent_status',
                                             'terms_version','terms_accepted_at',
                                             'consent_locked_by'],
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
    and gg_private.can_view_content(c.author_id)   -- 0021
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
        and gg_private.can_view_content(c.author_id)   -- 0021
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
    and gg_private.can_view_content(p.author_id)   -- 0021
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
        and gg_private.can_view_content(p.author_id)   -- 0021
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
    and gg_private.can_view_content(p.author_id)   -- 0021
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
  if not found or not gg_private.can_view_content(v_post.author_id) then   -- 0021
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
    and gg_private.can_view_content(r.author_id)   -- 0021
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

create or replace function public.list_rateable_teammates(p_lfg_post_id uuid)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_post public.lfg_posts%rowtype;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select * into v_post from public.lfg_posts where id = p_lfg_post_id;
  if not found
     or v_post.conversation_id is null
     or now() > v_post.created_at + interval '7 days'
     or not public.gg_in_squad(v_post, me) then
    return;
  end if;

  return query
  select jsonb_build_object(
           'profile', jsonb_build_object('id', p.id, 'username', p.username,
                                         'display_name', p.display_name, 'avatar_url', p.avatar_url),
           'already_rated', r.id is not null,
           'my_tags', to_jsonb(coalesce(r.tags, '{}'::text[]))
         )
  from public.conversation_members cm
  join public.profiles p on p.id = cm.profile_id
  left join public.teammate_ratings r
    on r.rater_id = me and r.ratee_id = p.id and r.lfg_post_id = v_post.id
  where cm.conversation_id = v_post.conversation_id
    and cm.profile_id <> me
    and gg_private.can_view_player(cm.profile_id)   -- 0021
  order by lower(p.display_name), p.id;
end;
$$;
revoke all on function public.list_rateable_teammates(uuid) from public, anon;
grant execute on function public.list_rateable_teammates(uuid) to authenticated;

create or replace function public.get_player_stats(p_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_profile_id is null then
    raise exception 'Player not found' using errcode = 'P0002';
  end if;
  -- 0021: a player you may not see looks exactly like one with no history
  return public.gg_player_stats_json(case when gg_private.can_view_player(p_profile_id) then p_profile_id end)
         || jsonb_build_object('profile_id', p_profile_id);
end;
$$;
revoke all on function public.get_player_stats(uuid) from public, anon;
grant execute on function public.get_player_stats(uuid) to authenticated;

-- Chats: a partner you may not see is just "Player", with no picture, id, preview or unread badge.
create or replace function public.list_my_conversations()
returns table (
  conversation_id   uuid,
  is_group          boolean,
  title             text,
  avatar_url        text,
  other_profile_id  uuid,
  last_message      text,
  last_message_at   timestamptz,
  unread_count      integer
)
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
  select
    c.id,
    c.is_group,
    case when c.is_group then coalesce(c.title, 'Squad chat')
         when op.id is null then 'Deleted player'
         when op.visible then op.display_name
         else 'Player' end,                                                         -- 0021
    case when op.visible then op.avatar_url end,                                    -- 0021
    case when op.visible then op.id end,                                            -- 0021
    case when op.visible is false then null                                         -- 0021
         when lm.sender_id = me or gg_private.can_view_player(lm.sender_id) then lm.body end,
    c.last_message_at,
    coalesce((
      select count(*)::integer from public.messages m
      where m.conversation_id = c.id
        and m.sender_id <> me
        and m.created_at > mine.last_read_at
        and op.visible is not false and gg_private.can_view_player(m.sender_id)   -- 0021
    ), 0)
  from public.conversation_members mine
  join public.conversations c on c.id = mine.conversation_id
  left join lateral (
    select p.id, p.display_name, p.avatar_url, gg_private.can_view_player(p.id) as visible   -- 0021
    from public.conversation_members om
    join public.profiles p on p.id = om.profile_id
    where om.conversation_id = c.id and om.profile_id <> me
    limit 1
  ) op on not c.is_group
  left join lateral (
    select m.body, m.sender_id from public.messages m
    where m.conversation_id = c.id
    order by m.created_at desc
    limit 1
  ) lm on true
  where mine.profile_id = me
  order by c.last_message_at desc;
end;
$$;
revoke all on function public.list_my_conversations() from public, anon;
grant execute on function public.list_my_conversations() to authenticated;

create or replace function public.count_unread_notifications()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return (select count(*)::integer from public.notifications n
          where n.recipient_id = auth.uid() and n.read_at is null
            and (n.type = 'moderation'
                 or gg_private.can_view_actor((n.data ->> 'actor_id')::uuid)));   -- 0021
end;
$$;
revoke all on function public.count_unread_notifications() from public, anon;
grant execute on function public.count_unread_notifications() to authenticated;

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
                'profile_id', pm.profile_id, 'username', case when gg_private.can_view_player(pr.id) then pr.username end,   -- 0021
                'display_name', case when gg_private.can_view_player(pr.id) then pr.display_name end,
                'avatar_url', case when gg_private.can_view_player(pr.id) then pr.avatar_url end, 'ready', pm.ready, 'joined_at', pm.joined_at)
              order by pm.joined_at, pm.profile_id)
       from public.party_members pm join public.profiles pr on pr.id = pm.profile_id
       where pm.party_id = v_party.id), '[]'::jsonb),
    'invites', coalesce((
       select jsonb_agg(jsonb_build_object(
                'id', i.id, 'to_id', i.to_id, 'username', case when gg_private.can_view_player(pr.id) then pr.username end,   -- 0021
                'display_name', case when gg_private.can_view_player(pr.id) then pr.display_name end,
                'avatar_url', case when gg_private.can_view_player(pr.id) then pr.avatar_url end, 'created_at', i.created_at, 'expires_at', i.expires_at)
              order by i.created_at, i.id)
       from public.party_invites i join public.profiles pr on pr.id = i.to_id
       where i.party_id = v_party.id and i.status = 'pending' and i.expires_at > now()), '[]'::jsonb));
end;
$$;
revoke all on function public.get_my_party() from public, anon;
grant execute on function public.get_my_party() to authenticated;

create or replace function public.get_team_stats(p_team_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_played  integer;
  v_wins    integer;
  v_noshow  integer;
  v_late    integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.teams where id = p_team_id)
     or not gg_private.can_view_team(p_team_id) then   -- 0021
    raise exception 'Team not found' using errcode = 'P0002';
  end if;

  select count(*)::integer,
         count(*) filter (where (s.host_team_id = p_team_id and s.host_score > s.opp_score)
                             or (s.opponent_team_id = p_team_id and s.opp_score > s.host_score))::integer
    into v_played, v_wins
  from public.scrims s
  where s.status = 'completed'
    and (s.host_team_id = p_team_id or s.opponent_team_id = p_team_id);

  select count(*)::integer into v_noshow
  from public.scrims s where s.status = 'no_show' and s.no_show_team_id = p_team_id;

  select count(*)::integer into v_late
  from public.scrims s
  where s.status = 'cancelled' and s.late_cancel and s.cancelled_by_team_id = p_team_id;

  return jsonb_build_object(
    'played', v_played,
    'wins', v_wins,
    'losses', v_played - v_wins,
    'no_shows', v_noshow,
    'late_cancels', v_late,
    'reliability', case when v_played + v_noshow + v_late = 0 then null
                        else round(100.0 * v_played / (v_played + v_noshow + v_late))::integer end);
end;
$$;
revoke all on function public.get_team_stats(uuid) from public, anon;
grant execute on function public.get_team_stats(uuid) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8a. Notifications
-- ═════════════════════════════════════════════════════════════════════════════

-- True when exactly one of the two is a teen and they are not friends: a teen is not told what an adult
-- (or someone of unknown age) did, and nobody outside the teen community is told (or pushed) what a teen
-- did. Moderators are the exception: their decisions must arrive.
create or replace function public.gg_hide_from_teen(p_recipient uuid, p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_actor is not null and p_actor <> p_recipient
     and coalesce(public.gg_age_band(p_recipient) = 'teen', false)
         <> coalesce(public.gg_age_band(p_actor) = 'teen', false)
     and not public.gg_are_friends(p_recipient, p_actor)
     and not exists (select 1 from public.moderators m where m.profile_id = p_actor);
$$;
revoke all on function public.gg_hide_from_teen(uuid, uuid) from public, anon, authenticated;

create or replace function public.gg_notify(
  p_recipient       uuid,
  p_type            text,
  p_title           text,
  p_body            text,
  p_route           jsonb,
  p_actor           uuid    default null,
  p_extra           jsonb   default '{}'::jsonb,
  p_show_actor      boolean default true,
  p_respect_blocks  boolean default true
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id   uuid;
  v_data jsonb;
begin
  if p_recipient is null or p_recipient = p_actor then
    return null;
  end if;
  if p_respect_blocks and p_actor is not null and exists (
       select 1 from public.blocks b
       where (b.blocker_id = p_recipient and b.blocked_id = p_actor)
          or (b.blocker_id = p_actor and b.blocked_id = p_recipient)) then
    return null;
  end if;

  -- 0021: no notification crosses between teens and adults who are not friends
  if p_type is distinct from 'moderation' and public.gg_hide_from_teen(p_recipient, p_actor) then
    return null;
  end if;

  v_data := coalesce(p_extra, '{}'::jsonb) || jsonb_build_object('route', p_route);
  if p_show_actor and p_actor is not null then
    v_data := v_data || jsonb_build_object('actor_id', p_actor);
  end if;

  begin
    insert into public.notifications (recipient_id, type, title, body, data)
    select p_recipient, p_type,
           left(coalesce(nullif(btrim(p_title), ''), 'Vinq'), 80),
           nullif(left(btrim(coalesce(p_body, '')), 160), ''),
           v_data
    where exists (select 1 from public.profiles where id = p_recipient)
    returning id into v_id;
  exception when others then
    raise log 'gg_notify skipped (%): %', p_type, sqlerrm;
    return null;
  end;
  return v_id;
end;
$$;
revoke all on function public.gg_notify(uuid, text, text, text, jsonb, uuid, jsonb, boolean, boolean) from public, anon, authenticated;

create or replace function public.gg_notify_message(
  p_recipient  uuid,
  p_message    public.messages,
  p_title      text,
  p_preview    text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id    uuid;
  v_data  jsonb;
  v_last  timestamptz;
  v_route jsonb := public.gg_route('/chat/[id]', p_message.conversation_id);
begin
  if public.gg_hide_from_teen(p_recipient, p_message.sender_id) then   -- 0021
    return;
  end if;
  begin
    select n.id, n.data into v_id, v_data
    from public.notifications n
    where n.recipient_id = p_recipient
      and n.type = 'message'
      and n.read_at is null
      and n.data ->> 'conversation_id' = p_message.conversation_id::text
    order by n.created_at desc
    limit 1
    for update;

    if v_id is not null then
      update public.notifications
         set title = left(p_title, 80),
             body = p_preview,
             data = v_data || jsonb_build_object(
                      'actor_id', p_message.sender_id,
                      'message_id', p_message.id,
                      'count', coalesce((v_data ->> 'count')::integer, 1) + 1),
             created_at = now()
       where id = v_id;
    else
      v_id := public.gg_notify(
        p_recipient, 'message', p_title, p_preview, v_route, p_message.sender_id,
        jsonb_build_object('conversation_id', p_message.conversation_id,
                           'message_id', p_message.id, 'count', 1));
      if v_id is null then
        return;
      end if;
    end if;

    select t.last_push_at into v_last
    from public.notification_push_throttle t
    where t.recipient_id = p_recipient and t.conversation_id = p_message.conversation_id
    for update;

    if v_last is null or v_last <= now() - interval '60 seconds' then
      insert into public.notification_push_throttle (recipient_id, conversation_id, last_push_at)
      values (p_recipient, p_message.conversation_id, now())
      on conflict (recipient_id, conversation_id) do update set last_push_at = excluded.last_push_at;
      perform public.gg_dispatch_push(v_id);
    end if;
  exception when others then
    raise log 'gg_notify_message skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function public.gg_notify_message(uuid, public.messages, text, text) from public, anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. Notifications and telemetry
-- Product events of under-18s are dropped silently (returning null), so the app never sees an error.
-- Crash reports are still stored, without the account id.
-- ═════════════════════════════════════════════════════════════════════════════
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
