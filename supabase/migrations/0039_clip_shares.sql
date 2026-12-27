-- ─────────────────────────────────────────────────────────────────────────────
-- 0039 – Share clips in chat, like reels. Contract: docs/CLIPS_AND_PARTY.md ("Sharing a clip").
--
-- messages.clip_id: a chat message can carry one clip. Only share_clip() sets it (clients keep
-- their column grant on messages without clip_id), so a shared clip is always one the sender
-- could see. The message keeps a body ("Shared a clip" or the sender's note), so chat lists,
-- notifications and older app versions still show something sensible.
--
-- share_clip(p_clip_id, p_recipient_ids, p_note) → jsonb [{recipient_id, ok, conversation_id, error}]
--   Sends the clip to up to 15 players, each in your DM with them (created if needed). Every
--   recipient is tried on its own: the usual chat rules (blocks, friends-only players, age step,
--   rate limits, text filters) apply per recipient and one failure doesn't stop the rest.
--
-- Additive. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.messages add column if not exists clip_id uuid references public.clips (id) on delete set null;
create index if not exists messages_clip_idx on public.messages (clip_id) where clip_id is not null;

create or replace function public.share_clip(p_clip_id uuid, p_recipient_ids uuid[], p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me        uuid := auth.uid();
  v_author  uuid;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_ids     uuid[];
  v_id      uuid;
  v_conv    uuid;
  v_out     jsonb := '[]'::jsonb;
  v_err     text;
  v_hint    text;
  v_detail  text;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform public.gg_require_social(me);

  select c.author_id into v_author
  from public.clips c
  where c.id = p_clip_id and c.removed_at is null;
  if v_author is null or public.gg_blocked_pair(me, v_author) then
    perform public.gg_fail('clip_unavailable', 'This clip is no longer available.');
  end if;

  if v_note is not null and char_length(v_note) > 500 then
    perform public.gg_fail('note_too_long', 'Keep the note under 500 characters.');
  end if;

  select coalesce(array_agg(distinct r), '{}') into v_ids
  from unnest(coalesce(p_recipient_ids, '{}'::uuid[])) r
  where r is not null and r <> me;
  if cardinality(v_ids) = 0 then
    perform public.gg_fail('no_recipients', 'Pick who to send it to.');
  end if;
  if cardinality(v_ids) > 15 then
    perform public.gg_fail('too_many_recipients', 'You can send a clip to up to 15 people at once.');
  end if;

  foreach v_id in array v_ids loop
    begin
      v_conv := public.get_or_create_dm(v_id);
      insert into public.messages (conversation_id, sender_id, body, clip_id)
      values (v_conv, me, coalesce(v_note, 'Shared a clip'), p_clip_id);
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'recipient_id', v_id, 'ok', true, 'conversation_id', v_conv, 'error', null));
    exception when others then
      get stacked diagnostics v_err = message_text, v_hint = pg_exception_hint, v_detail = pg_exception_detail;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'recipient_id', v_id, 'ok', false, 'conversation_id', null,
        'error', coalesce(nullif(v_detail, ''), nullif(v_err, ''), 'Could not send'),
        'code', nullif(v_hint, '')));
    end;
  end loop;

  return v_out;
end;
$$;
revoke all on function public.share_clip(uuid, uuid[], text) from public, anon;
grant execute on function public.share_clip(uuid, uuid[], text) to authenticated;
