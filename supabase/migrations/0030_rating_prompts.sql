-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0030 – "Rate your squad" reminders on the Play tab.
--
--   list_lobbies_to_rate() → setof jsonb, newest first, at most 3:
--     { lfg_post_id, title, game_id, created_at, unrated }
--   Lobbies (LFG posts with a squad chat) that I was in (gg_in_squad), started 45 minutes to 7
--   days ago (ratings close after 7 days, see rate_teammate), where at least one squadmate is not
--   rated by me yet. The app opens the existing RateSquadSheet for one.
--
-- Read-only, additive. Requires 0008 (ratings) and 0001–0029. Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.list_lobbies_to_rate()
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

  return query
  select jsonb_build_object(
           'lfg_post_id', x.id, 'title', x.title, 'game_id', x.game_id,
           'created_at', x.created_at, 'unrated', x.unrated)
  from (
    select p.id, p.title, p.game_id, p.created_at,
           (select count(*)
              from public.conversation_members cm
             where cm.conversation_id = p.conversation_id
               and cm.profile_id <> me
               and not exists (
                 select 1 from public.teammate_ratings r
                  where r.rater_id = me and r.ratee_id = cm.profile_id and r.lfg_post_id = p.id))::integer as unrated
    from public.lfg_posts p
    where p.conversation_id is not null
      and p.created_at > now() - interval '7 days'
      and p.created_at < now() - interval '45 minutes'
      and public.gg_in_squad(p, me)
  ) x
  where x.unrated > 0
  order by x.created_at desc, x.id
  limit 3;
end;
$$;
revoke all on function public.list_lobbies_to_rate() from public, anon;
grant execute on function public.list_lobbies_to_rate() to authenticated;
