-- ─────────────────────────────────────────────────────────────────────────────
-- 0036 – Tag any game on a clip. Contract: docs/CLIPS_AND_PARTY.md.
--
-- Clips are "tagged" with a game instead of picking from a long list, and the game doesn't
-- have to be in Vinq's catalogue:
--   • games row 'other' ("Other game"): the clip's game when it's untagged or the game isn't
--     listed. The app hides it from every game picker and filter.
--   • clips.game_label: the game's name as the player typed it (only with game 'other').
--   • set_clip_game_label(p_clip_id, p_label): the author sets / clears it right after posting
--     (works for post_clip and post_upload_clip). Same toxicity check as titles.
--
-- Additive (one row, one column, one function). Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- 'story' + not co-op = not squadable, so it never appears in Squad Finder / LFG on the server.
insert into public.games (id, name, platforms, emoji, category, is_coop)
values ('other', 'Other game', array['pc','mobile','console'], '🎮', 'story', false)
on conflict (id) do nothing;

alter table public.clips
  add column if not exists game_label text
    check (game_label is null or (char_length(btrim(game_label)) between 2 and 40 and char_length(game_label) <= 40));

-- ── set_clip_game_label(p_clip_id, p_label) → void ──────────────────────────
create or replace function public.set_clip_game_label(p_clip_id uuid, p_label text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me       uuid := public.gg_scrim_actor();
  v_clip   public.clips%rowtype;
  v_label  text := nullif(regexp_replace(btrim(coalesce(p_label, '')), '\s+', ' ', 'g'), '');
begin
  select * into v_clip from public.clips where id = p_clip_id for update;
  if not found or v_clip.removed_at is not null then
    raise exception 'Clip not found' using errcode = 'P0002';
  end if;
  if v_clip.author_id is distinct from me then
    raise exception 'Only the person who posted the clip can tag its game' using errcode = '42501';
  end if;
  if v_clip.game_id <> 'other' then
    raise exception 'This clip is already tagged with a Vinq game' using errcode = '22023';
  end if;
  if v_label is not null and char_length(v_label) not between 2 and 40 then
    raise exception 'Game name must be 2–40 characters' using errcode = '22023';
  end if;
  perform public.gg_text_check(me, 'clips.game_label', v_label);
  if public.gg_clean_text(v_label) is distinct from v_label then
    raise exception 'Pick a different game name' using errcode = '22023';
  end if;
  update public.clips set game_label = v_label where id = p_clip_id;
end;
$$;

revoke all on function public.set_clip_game_label(uuid, text) from public, anon;
grant execute on function public.set_clip_game_label(uuid, text) to authenticated;
