-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0024 – friend count on player cards ("Friends" replaces "Solutions" in the stat strip).
--
--   get_friend_count(p_profile_id) → integer: how many accepted friendships the player has.
--   Players can only read their own friendship rows, so other players' counts come from here.
--   Signed-in players only. Returns a number, never who the friends are.
--
-- Requires 0001–0023. Idempotent: safe to run again. Drops no data.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.get_friend_count(p_profile_id uuid)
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
  return (
    select count(*)::integer from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = p_profile_id or f.addressee_id = p_profile_id));
end;
$$;
revoke all on function public.get_friend_count(uuid) from public, anon;
grant execute on function public.get_friend_count(uuid) to authenticated;
