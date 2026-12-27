-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0032 – players may only fill in their public columns when they create their profile.
--
-- 0009 replaced the table-wide INSERT grant on profiles with a column list, so nobody can set
-- banned_until, age_band, birth_month, terms_* or the private duo fields directly (those are set
-- by complete_age_and_terms, set_duo_identity and moderators). The live database still had the
-- table-wide grant (found 27 Dec 2026). This repeats 0009's fix. Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

revoke insert on public.profiles from authenticated;
grant insert (id, username, display_name, avatar_url, bio, region, languages, play_style,
              has_mic, play_times) on public.profiles to authenticated;
