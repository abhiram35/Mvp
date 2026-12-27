-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0029 – "Play now": one tap says "I'm on VALORANT for the next hour", and you show up at
-- the top of the Play tab for players who want a squad right now. It ends by itself.
--
--   set_play_now(p_game_id, p_minutes = 60, p_note = null) → jsonb { game_id, until, note }
--     15–240 minutes; the note (≤ 80 chars) goes through gg_clean_text like every other text.
--     Needs the age step (gg_require_social); paused players can't; 12 changes an hour.
--   clear_play_now() → void
--   get_my_play_now() → jsonb or null (null once it has run out)
--   list_play_now(p_game_id = null, p_limit = 20) → setof jsonb, friends first:
--     { profile (public columns only), game_id, note, until, is_friend, plays_my_game }
--     Leaves out: me, blocks either way, paused players, players without the age step.
--
-- The table is closed to the API (no grants, no policies): only these functions touch it.
-- Friend alerts ("Kira is on VALORANT now") come later: they need a new notification type.
-- Requires 0001–0028. Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.play_now (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  game_id    text not null references public.games (id) on delete cascade,
  note       text check (note is null or char_length(note) between 1 and 80),
  until      timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists play_now_until_idx on public.play_now (until);
create index if not exists play_now_game_idx on public.play_now (game_id);
alter table public.play_now enable row level security;
revoke all on table public.play_now from public, anon, authenticated;
grant all on table public.play_now to service_role;

create or replace function public.set_play_now(p_game_id text, p_minutes integer default 60, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me     uuid := (select auth.uid());
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row  public.play_now;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);
  if public.is_banned(me) then
    raise exception 'Your account is paused, so you can''t do that right now.' using errcode = '42501';
  end if;
  if p_game_id is null or not exists (select 1 from public.games g where g.id = p_game_id) then
    raise exception 'Pick a game' using errcode = '22023';
  end if;
  if p_minutes is null or p_minutes not between 15 and 240 then
    raise exception 'Pick 15 minutes to 4 hours' using errcode = '22023';
  end if;
  if v_note is not null then
    if char_length(v_note) > 80 then
      raise exception 'Keep the note under 80 characters' using errcode = '22023';
    end if;
    v_note := public.gg_clean_text(v_note);
  end if;
  perform public.gg_rate_check(me, 'set_play_now', 12, 3600);

  insert into public.play_now (profile_id, game_id, note, until, created_at)
  values (me, p_game_id, v_note, now() + make_interval(mins => p_minutes), now())
  on conflict (profile_id) do update
    set game_id = excluded.game_id, note = excluded.note, until = excluded.until, created_at = excluded.created_at
  returning * into v_row;

  return jsonb_build_object('game_id', v_row.game_id, 'until', v_row.until, 'note', v_row.note);
end;
$$;
revoke all on function public.set_play_now(text, integer, text) from public, anon;
grant execute on function public.set_play_now(text, integer, text) to authenticated;

create or replace function public.clear_play_now()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from public.play_now where profile_id = (select auth.uid());
end;
$$;
revoke all on function public.clear_play_now() from public, anon;
grant execute on function public.clear_play_now() to authenticated;

create or replace function public.get_my_play_now()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('game_id', pn.game_id, 'until', pn.until, 'note', pn.note)
  from public.play_now pn
  where pn.profile_id = (select auth.uid()) and pn.until > now()
$$;
revoke all on function public.get_my_play_now() from public, anon;
grant execute on function public.get_my_play_now() to authenticated;

create or replace function public.list_play_now(p_game_id text default null, p_limit integer default 20)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);

  return query
  with mine as (
    select pg.game_id from public.profile_games pg where pg.profile_id = me
  )
  select jsonb_build_object(
           'profile', jsonb_build_object(
             'id', pr.id, 'username', pr.username, 'display_name', pr.display_name,
             'avatar_url', pr.avatar_url, 'bio', pr.bio, 'region', pr.region,
             'languages', to_jsonb(coalesce(pr.languages, '{}'::text[])), 'play_style', pr.play_style,
             'has_mic', pr.has_mic, 'play_times', to_jsonb(coalesce(pr.play_times, '{}'::text[])),
             'created_at', pr.created_at),
           'game_id', pn.game_id,
           'note', pn.note,
           'until', pn.until,
           'is_friend', exists (
             select 1 from public.friendships f
             where f.status = 'accepted'
               and least(f.requester_id, f.addressee_id) = least(me, pr.id)
               and greatest(f.requester_id, f.addressee_id) = greatest(me, pr.id)),
           'plays_my_game', pn.game_id in (select m.game_id from mine m))
  from public.play_now pn
  join public.profiles pr on pr.id = pn.profile_id
  where pn.until > now()
    and pr.id <> me
    and (p_game_id is null or pn.game_id = p_game_id)
    and pr.age_band is not null                                   -- age step done
    and (pr.banned_until is null or pr.banned_until <= now())     -- hide paused players
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me and b.blocked_id = pr.id)
         or (b.blocker_id = pr.id and b.blocked_id = me))
  order by
    exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and least(f.requester_id, f.addressee_id) = least(me, pr.id)
        and greatest(f.requester_id, f.addressee_id) = greatest(me, pr.id)) desc,
    (pn.game_id in (select m.game_id from mine m)) desc,
    pn.created_at desc,
    pr.id
  limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;
revoke all on function public.list_play_now(text, integer) from public, anon;
grant execute on function public.list_play_now(text, integer) to authenticated;
