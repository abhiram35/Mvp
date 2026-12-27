-- ─────────────────────────────────────────────────────────────────────────────
-- 0043 – Read receipts and end-to-end encrypted DMs (v1). Contract: docs/E2EE.md.
--
-- Read receipts: conversation_members.last_read_at already exists and members can read each
--   other's rows; adding the table to realtime lets "Seen" update live.
--
-- E2EE v1 (DMs): each device makes an X25519 key pair; the private key never leaves the phone
--   (Android Keystore via expo-secure-store). e2ee_keys holds the public keys (readable by any
--   signed-in player; written only through publish_e2ee_key, which bumps key_version when the
--   key changes so chats can warn "security code changed").
--   messages.enc = {v, n, c, sk, rk}: TweetNaCl box (X25519 + XSalsa20-Poly1305), base64 nonce,
--   ciphertext and the sender's / recipient's public keys. body is a fixed '🔒 Encrypted message'
--   so notifications, chat lists and older app versions never see the text, and the server's
--   filters run on that constant (the app checks the real text on the phone before sending).
--   Encrypted messages are allowed only in DMs.
--
-- get_blocked_terms(): the severe ('block') terms, so the app can refuse them on the phone before
--   encrypting (the server can't read encrypted text).
-- reports.evidence: when you report an encrypted message, your app adds that message and the few
--   before it, decrypted on your phone (WhatsApp-style), so moderators can act on it.
--
-- Additive. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Read receipts: live updates of last_read_at
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_members'
  ) then
    alter publication supabase_realtime add table public.conversation_members;
  end if;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Public keys
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.e2ee_keys (
  profile_id   uuid primary key references public.profiles (id) on delete cascade,
  public_key   text not null check (public_key ~ '^[A-Za-z0-9+/]{43}=$'),   -- 32 bytes, base64
  key_version  integer not null default 1 check (key_version >= 1),
  updated_at   timestamptz not null default now()
);

alter table public.e2ee_keys enable row level security;
revoke all on table public.e2ee_keys from anon, authenticated;
grant select on table public.e2ee_keys to authenticated;
grant all on table public.e2ee_keys to service_role;
drop policy if exists e2ee_keys_select on public.e2ee_keys;
create policy e2ee_keys_select on public.e2ee_keys
  for select to authenticated using (true);

-- Publishes this device's public key → its key_version (unchanged when the key is the same).
create or replace function public.publish_e2ee_key(p_public_key text)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := auth.uid();
  v_out  integer;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_public_key is null or p_public_key !~ '^[A-Za-z0-9+/]{43}=$' then
    raise exception 'Invalid public key' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = me) then
    raise exception 'Create your profile first' using errcode = 'P0002';
  end if;
  perform public.gg_rate_check(me, 'e2ee_key', 20, 86400);
  insert into public.e2ee_keys (profile_id, public_key) values (me, p_public_key)
  on conflict (profile_id) do update
    set public_key  = excluded.public_key,
        key_version = public.e2ee_keys.key_version + 1,
        updated_at  = now()
    where public.e2ee_keys.public_key <> excluded.public_key
  returning key_version into v_out;
  if v_out is null then
    select key_version into v_out from public.e2ee_keys where profile_id = me;
  end if;
  return v_out;
end;
$$;
revoke all on function public.publish_e2ee_key(text) from public, anon;
grant execute on function public.publish_e2ee_key(text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Encrypted messages
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.messages add column if not exists is_encrypted boolean not null default false;
alter table public.messages add column if not exists enc jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.messages'::regclass and conname = 'messages_enc_check') then
    alter table public.messages add constraint messages_enc_check check (
      (not is_encrypted and enc is null)
      or (is_encrypted and enc is not null and body = '🔒 Encrypted message')
    );
  end if;
end;
$$;

-- Players may write the two new columns (the insert policy still checks membership and sender).
grant insert (is_encrypted, enc) on public.messages to authenticated;

-- Envelope shape and DM-only rule.
create or replace function public.handle_message_enc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key_re constant text := '^[A-Za-z0-9+/]{43}=$';
begin
  if not new.is_encrypted then
    return new;
  end if;
  if jsonb_typeof(new.enc) <> 'object'
     or (new.enc ->> 'v') is distinct from '1'
     or coalesce(new.enc ->> 'n', '') !~ '^[A-Za-z0-9+/]{32}$'                  -- 24-byte nonce
     or coalesce(new.enc ->> 'c', '') !~ '^[A-Za-z0-9+/]+={0,2}$'
     or char_length(new.enc ->> 'c') > 11000                                    -- ~8 KB of ciphertext
     or coalesce(new.enc ->> 'sk', '') !~ v_key_re
     or coalesce(new.enc ->> 'rk', '') !~ v_key_re
     or (select count(*) from jsonb_object_keys(new.enc)) <> 5 then
    raise exception 'Invalid encrypted message' using errcode = '22023';
  end if;
  if exists (select 1 from public.conversations c where c.id = new.conversation_id and c.is_group) then
    raise exception 'Encrypted messages are only for direct messages for now' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.handle_message_enc() from public, anon, authenticated;
drop trigger if exists messages_a0_enc on public.messages;
create trigger messages_a0_enc before insert on public.messages
  for each row execute function public.handle_message_enc();

-- Severe terms for the on-phone check of encrypted messages.
create or replace function public.get_blocked_terms()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null then '{}'::text[]
              else coalesce(array_agg(t.term order by t.term), '{}'::text[]) end
  from public.gg_blocked_terms t
  where t.severity = 'block';
$$;
revoke all on function public.get_blocked_terms() from public, anon;
grant execute on function public.get_blocked_terms() to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Reports: decrypted evidence from the reporter
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.reports add column if not exists evidence text;
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.reports'::regclass and conname = 'reports_evidence_check') then
    alter table public.reports add constraint reports_evidence_check
      check (evidence is null or char_length(evidence) <= 4000);
  end if;
end;
$$;
grant insert (evidence) on public.reports to authenticated;
