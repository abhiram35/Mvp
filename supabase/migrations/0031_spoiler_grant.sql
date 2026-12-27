-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0031 – let players set "contains spoilers" when they post or edit.
--
-- 0010 granted INSERT/UPDATE (is_spoiler) on community_posts, but the live database was missing
-- that grant (found 27 Dec 2026: "permission denied for table community_posts"), so every new
-- post failed, with or without photos. This restores it. Additive and idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

grant insert (is_spoiler), update (is_spoiler) on public.community_posts to authenticated;
