-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0022 – Counter-Strike lifetime stats on the linked Steam account.
--
-- Written only by the steam-link Edge Function (service role) when it syncs a player who owns
-- Counter-Strike: { kills, deaths, headshots, mvps, rounds, rounds_won, matches_played, matches_won,
-- shots_fired, shots_hit, hours }. null = no stats (doesn't own it, or the stats are private on Steam).
-- Visibility is the row's: the same people who can see the Steam card (0010 / 0011 policies).
--
-- Requires 0001–0021. Idempotent. Drops no data.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.steam_accounts add column if not exists cs2_stats jsonb
  check (cs2_stats is null or jsonb_typeof(cs2_stats) = 'object');

comment on column public.steam_accounts.cs2_stats is
  'Lifetime Counter-Strike totals from Steam (may include CS:GO). Written by steam-link only.';
