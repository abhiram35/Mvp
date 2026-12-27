-- ─────────────────────────────────────────────────────────────────────────────
-- 0045 – Vinq News: gaming news posted into the Community feed. Contract: docs/NEWS.md.
--
-- The `news-bot` Edge Function reads official and trusted feeds (Steam announcements, esports
-- news feeds), tags each story with a game, writes a short summary (an AI summary when an
-- ANTHROPIC_API_KEY secret is set, otherwise the feed's own short excerpt) and posts it here as
-- the "Vinq News" account. News posts are ordinary community posts of kind 'news', so players can
-- GG, reply, share and report them, and they show up in that game's space.
--
--   • community_posts.link_url / source_name – the story's link (https only) and where it's from.
--   • kind 'news' – only the bot can post it (players' inserts are refused).
--   • news_items – what was posted (dedupe by the feed's id and by link).
--   • gg_post_news(...) – service role only: posts one story unless it's a duplicate or a cap is
--     hit (3 per game and 12 in all per 24 hours), so news never buries players' posts.
--   • gg_news_run_gate(seconds) – service role only: at most one run per 20 minutes, so anyone
--     calling the function's open URL can't make it fetch or summarise more often.
--   • The Vinq News account (username vinqnews) – created here, can't be signed in to.
--   • A pg_cron job calls the function every hour (only where pg_cron and the send_push_url Vault
--     secret exist; elsewhere it's skipped with a notice).
--
-- Apply after 0026 (its kind check is replaced here with take/question/event/news). Requires
-- 0001–0044. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Posts: link + source, the 'news' kind
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.community_posts add column if not exists link_url text;
alter table public.community_posts add column if not exists source_name text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.community_posts'::regclass
                 and conname = 'community_posts_link_url_check') then
    alter table public.community_posts add constraint community_posts_link_url_check
      check (link_url is null or (link_url ~ '^https://[^\s]+$' and char_length(link_url) <= 1000));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.community_posts'::regclass
                 and conname = 'community_posts_source_name_check') then
    alter table public.community_posts add constraint community_posts_source_name_check
      check (source_name is null or char_length(btrim(source_name)) between 1 and 60);
  end if;
  alter table public.community_posts drop constraint if exists community_posts_kind_check;
  alter table public.community_posts add constraint community_posts_kind_check
    check (kind in ('take', 'question', 'event', 'news'));
end;
$$;

-- profiles-style column grants: players read the new columns; only the bot (service role) writes them.
grant select (link_url, source_name) on public.community_posts to authenticated;

-- Players can't post news (the bot posts with the service role, where auth.uid() is null).
create or replace function public.handle_news_kind_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'news' and auth.uid() is not null
     and (tg_op = 'INSERT' or old.kind is distinct from 'news') then
    raise exception 'News posts come from Vinq News only' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.handle_news_kind_guard() from public, anon, authenticated;

drop trigger if exists community_posts_a0_news_guard on public.community_posts;
create trigger community_posts_a0_news_guard
  before insert or update of kind on public.community_posts
  for each row execute function public.handle_news_kind_guard();

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. What the bot posted, and when it last ran (server only)
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.news_items (
  external_id  text primary key check (char_length(external_id) between 1 and 300),
  link_url     text not null unique check (link_url ~ '^https://' and char_length(link_url) <= 1000),
  game_id      text references public.games (id) on delete cascade,
  source_name  text,
  post_id      uuid references public.community_posts (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists news_items_game_created_idx on public.news_items (game_id, created_at desc);
create index if not exists news_items_post_idx on public.news_items (post_id);
create index if not exists news_items_created_idx on public.news_items (created_at desc);

create table if not exists public.news_runs (
  id           smallint primary key default 1 check (id = 1),
  last_run_at  timestamptz not null default 'epoch'
);
insert into public.news_runs (id) values (1) on conflict (id) do nothing;

alter table public.news_items enable row level security;
alter table public.news_runs  enable row level security;
revoke all on table public.news_items, public.news_runs from public, anon, authenticated;
grant all on table public.news_items, public.news_runs to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. The Vinq News account
-- ═════════════════════════════════════════════════════════════════════════════
-- A sign-in with no password and an undeliverable address (.invalid is reserved and never
-- receives mail), so nobody can sign in as it or reset its password. It counts as an adult
-- account that finished sign-up, so purge_incomplete_signups never removes it.
do $$
declare
  v_id uuid := (select id from public.profiles where username = 'vinqnews');
  v_full boolean := exists (select 1 from information_schema.columns
                            where table_schema = 'auth' and table_name = 'users' and column_name = 'confirmation_token');
begin
  if v_id is not null then
    return;
  end if;
  v_id := (select id from auth.users where email = 'news-bot@vinq.invalid');
  if v_id is null then
    v_id := gen_random_uuid();
    if v_full then
      execute $q$
        insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                                raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                                confirmation_token, recovery_token, email_change_token_new, email_change)
        values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated',
                'news-bot@vinq.invalid', '', now(),
                '{"provider": "email", "providers": ["email"]}'::jsonb, '{"bot": true}'::jsonb, now(), now(),
                '', '', '', '')$q$ using v_id;
    else
      insert into auth.users (id, email) values (v_id, 'news-bot@vinq.invalid');
    end if;
  end if;
  insert into public.profiles (id, username, display_name, bio, region, birth_month, age_band,
                               terms_version, terms_accepted_at)
  values (v_id, 'vinqnews', 'Vinq News',
          'Gaming news from official and trusted sources, posted automatically. Open a story to read it at the source.',
          'other', date '1990-01-01', 'adult', 'vinq-news-bot', now());
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Bot functions (service role only)
-- ═════════════════════════════════════════════════════════════════════════════

-- true = run now (and note the time); false = the last run was less than p_min_gap_seconds ago.
create or replace function public.gg_news_run_gate(p_min_gap_seconds integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  update public.news_runs set last_run_at = now()
   where id = 1 and last_run_at < now() - make_interval(secs => greatest(coalesce(p_min_gap_seconds, 1200), 60))
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;

-- Posts one story as the Vinq News account → the post id, or null when it was already posted or a
-- cap is reached. Title 5–120 characters (cut with "…"), body ≤ 600.
create or replace function public.gg_post_news(
  p_external_id  text,
  p_game_id      text,
  p_title        text,
  p_body         text,
  p_link_url     text,
  p_source_name  text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_bot    uuid := (select id from public.profiles where username = 'vinqnews');
  v_title  text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_body   text := btrim(coalesce(p_body, ''));
  v_link   text := btrim(coalesce(p_link_url, ''));
  v_id     uuid;
begin
  if v_bot is null then
    raise exception 'The vinqnews profile is missing' using errcode = 'P0002';
  end if;
  if p_external_id is null or btrim(p_external_id) = '' or v_link !~ '^https://[^\s]+$' then
    raise exception 'A story needs an id and an https link' using errcode = '22023';
  end if;
  if p_game_id is not null and not exists (select 1 from public.games where id = p_game_id) then
    raise exception 'Unknown game' using errcode = '22023';
  end if;
  if exists (select 1 from public.news_items where external_id = p_external_id or link_url = v_link) then
    return null; -- already posted
  end if;
  -- Caps (rolling 24 hours): 3 per game, 12 in all.
  if (select count(*) from public.news_items where created_at > now() - interval '24 hours') >= 12
     or (p_game_id is not null and (select count(*) from public.news_items
                                    where game_id = p_game_id and created_at > now() - interval '24 hours') >= 3) then
    return null;
  end if;

  if char_length(v_title) > 120 then
    v_title := btrim(left(v_title, 118)) || '…';
  end if;
  if char_length(v_title) < 5 then
    raise exception 'Headline too short' using errcode = '22023';
  end if;
  if v_body = '' then
    v_body := v_title;
  elsif char_length(v_body) > 600 then
    v_body := btrim(left(v_body, 598)) || '…';
  end if;

  -- The bot has its own caps (above); the players' 10-posts-an-hour limit doesn't apply to it.
  delete from public.gg_rate_events where profile_id = v_bot and action = 'community_post';
  insert into public.community_posts (author_id, kind, game_id, title, body, link_url, source_name)
  values (v_bot, 'news', p_game_id, v_title, v_body, v_link, nullif(btrim(left(coalesce(p_source_name, ''), 60)), ''))
  returning id into v_id;
  insert into public.news_items (external_id, link_url, game_id, source_name, post_id)
  values (p_external_id, v_link, p_game_id, p_source_name, v_id);
  return v_id;
end;
$$;

revoke all on function public.gg_news_run_gate(integer) from public, anon, authenticated;
revoke all on function public.gg_post_news(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.gg_news_run_gate(integer) to service_role;
grant execute on function public.gg_post_news(text, text, text, text, text, text) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Schedule: every hour at :17 (Supabase Cron → news-bot)
-- ═════════════════════════════════════════════════════════════════════════════
-- The function's address comes from the send_push_url Vault secret (same functions host), read at
-- run time. The function itself refuses to run twice within 20 minutes (gg_news_run_gate).
do $outer$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron not available, Vinq News is not scheduled (%)', sqlerrm;
    return;
  end;
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from vault.decrypted_secrets where name = 'send_push_url') then
    raise notice 'send_push_url Vault secret missing, Vinq News is not scheduled';
    return;
  end if;
  perform cron.schedule(
    'vinq-news-bot',
    '17 * * * *',
    $job$
      select net.http_post(
        url := (select regexp_replace(decrypted_secret, '/send-push$', '/news-bot')
                  from vault.decrypted_secrets where name = 'send_push_url' limit 1),
        headers := '{"Content-Type": "application/json"}'::jsonb,
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      );
    $job$
  );
exception when others then
  raise notice 'Could not schedule Vinq News (%)', sqlerrm;
end;
$outer$;
