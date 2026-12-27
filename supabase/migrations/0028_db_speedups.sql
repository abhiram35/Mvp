-- ─────────────────────────────────────────────────────────────────────────────
-- Vinq 0028 – database speed-ups flagged by Supabase's performance advisor.
--
-- 1. Row-level security: 75 policies called auth.uid() (or auth.role() / auth.jwt()) bare, so
--    Postgres re-evaluated it for every row a query looks at. Each one is rewritten in place with
--    ALTER POLICY to `(select auth.uid())`, which Postgres evaluates once per query (an "initplan").
--    The rule itself is unchanged: same table, command, roles and condition.
-- 2. 23 foreign keys had no index on their column, which makes joins on them and deletes of the
--    rows they point to scan the whole table. Each gets a plain b-tree index.
--
-- The "unused index" notices are left alone: with a handful of players nothing has been used much
-- yet. Requires 0001–0027. Idempotent (a second run changes nothing).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Evaluate auth.*() once per query in every public policy ──────────────
do $$
declare
  r         record;
  v_qual    text;
  v_check   text;
  v_clauses text;
begin
  for r in
    select c.relname as tablename, p.polname as policyname,
           pg_get_expr(p.polqual, p.polrelid) as qual,
           pg_get_expr(p.polwithcheck, p.polrelid) as with_check
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
  loop
    -- Already-wrapped calls print as "( SELECT auth.uid() AS uid)", so skip those after "SELECT ".
    v_qual  := regexp_replace(r.qual,       '(?<!SELECT )auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'g');
    v_check := regexp_replace(r.with_check, '(?<!SELECT )auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'g');
    if v_qual is distinct from r.qual or v_check is distinct from r.with_check then
      v_clauses := concat_ws(' ',
        case when v_qual  is not null then format('using (%s)', v_qual) end,
        case when v_check is not null then format('with check (%s)', v_check) end);
      execute format('alter policy %I on public.%I %s', r.policyname, r.tablename, v_clauses);
    end if;
  end loop;
end;
$$;

-- ── 2. Indexes for foreign keys ─────────────────────────────────────────────
create index if not exists app_errors_profile_id_idx                 on public.app_errors (profile_id);
create index if not exists content_flags_resolved_by_idx             on public.content_flags (resolved_by);
create index if not exists notification_push_throttle_conversation_idx on public.notification_push_throttle (conversation_id);
create index if not exists organiser_applications_reviewed_by_idx    on public.organiser_applications (reviewed_by);
create index if not exists organisers_granted_by_idx                 on public.organisers (granted_by);
create index if not exists reports_reporter_id_idx                   on public.reports (reporter_id);
create index if not exists scrim_lobby_updated_by_idx                on public.scrim_lobby (updated_by);
create index if not exists scrim_reports_reported_by_idx             on public.scrim_reports (reported_by);
create index if not exists scrim_requests_created_by_idx             on public.scrim_requests (created_by);
create index if not exists scrims_cancelled_by_team_idx              on public.scrims (cancelled_by_team_id);
create index if not exists scrims_conversation_id_idx                on public.scrims (conversation_id);
create index if not exists scrims_created_by_idx                     on public.scrims (created_by);
create index if not exists scrims_no_show_team_idx                   on public.scrims (no_show_team_id);
create index if not exists team_invites_invited_by_idx               on public.team_invites (invited_by);
create index if not exists team_members_game_id_idx                  on public.team_members (game_id);
create index if not exists tournament_match_reports_reported_by_idx  on public.tournament_match_reports (reported_by);
create index if not exists tournament_match_reports_team_id_idx      on public.tournament_match_reports (team_id);
create index if not exists tournament_matches_conversation_id_idx    on public.tournament_matches (conversation_id);
create index if not exists tournament_matches_winner_team_idx        on public.tournament_matches (winner_team_id);
create index if not exists tournament_rosters_team_id_idx            on public.tournament_rosters (team_id);
create index if not exists tournament_teams_registered_by_idx        on public.tournament_teams (registered_by);
create index if not exists tournaments_featured_match_idx            on public.tournaments (featured_match_id);
create index if not exists tournaments_winner_team_idx               on public.tournaments (winner_team_id);
