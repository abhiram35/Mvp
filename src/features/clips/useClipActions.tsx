// Shared actions for clip pages (feed + single clip): play, GG, share, squad up, delete.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from '../../lib/dialog';
import { useLatestRef } from '../../lib/hooks';
import { PAUSED_MESSAGE } from '../../lib/supabase';
import { useMyStatus } from '../moderation/useMyStatus';
import { fetchMyParty } from '../party/api';
import { logPartyCreated } from '../telemetry';
import { nextSentExpiry, reconcileSentInvites } from '../party/logic';
import { INVITE_TTL_MS } from '../party/types';
import { isHiddenPlayer } from '../../lib/players';
import { usePlayerName } from '../../lib/safety';
import { useTheme } from '../../theme';
import { clipErrorMessage, deleteClip, inviteToParty, toggleClipGg } from './api';
import { ShareClipSheet } from './ShareClipSheet';
import { firstName, PLATFORM_LABELS } from './logic';
import type { ToastMessage } from './Toast';
import type { Clip } from './types';
import { safeOpenUrl } from '../../lib/links';

const CLIP_HOSTS = ['youtube.com', 'youtu.be', 'twitch.tv', 'medal.tv'];

export type SquadUpState = 'sending' | 'sent';

export function useClipActions(toast: (m: ToastMessage) => void, opts: { onDeleted?: (clip: Clip) => void } = {}) {
  const t = useTheme();
  const playerLabel = usePlayerName();
  const { banned } = useMyStatus();
  /** Invites in flight, per author id. */
  const [sending, setSending] = useState<ReadonlySet<string>>(() => new Set());
  /** Sent invites: author id → expiry (ms). "Invite sent" shows until then, or until it's gone. */
  const [sent, setSent] = useState<Readonly<Record<string, number>>>({});
  /** Invite state per author id (so every clip by the same player shows "Invite sent"). */
  const squad = useMemo(() => {
    const out: Record<string, SquadUpState> = {};
    for (const id of Object.keys(sent)) out[id] = 'sent';
    for (const id of sending) out[id] = 'sending';
    return out;
  }, [sent, sending]);
  const squadRef = useLatestRef(squad);
  const { onDeleted } = opts;

  // Clear "Invite sent" when the invite expires (1 h after sending).
  const nextExpiry = nextSentExpiry(sent);
  useEffect(() => {
    if (nextExpiry == null) return;
    const timer = setTimeout(() => setSent((s) => reconcileSentInvites(s, undefined, Date.now())), Math.max(0, nextExpiry - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [nextExpiry]);

  // …or when it no longer appears in my party (accepted, declined, cancelled): check on focus.
  const hasSent = nextExpiry != null;
  useFocusEffect(
    useCallback(() => {
      if (!hasSent) return;
      let live = true;
      fetchMyParty().then(
        (party) => {
          if (live) setSent((s) => reconcileSentInvites(s, party, Date.now()));
        },
        () => {
          // Offline: keep the badges until they expire.
        },
      );
      return () => {
        live = false;
      };
    }, [hasSent]),
  );

  const play = useCallback(
    async (clip: Clip) => {
      const opened = await safeOpenUrl(clip.url, { hosts: CLIP_HOSTS });
      if (!opened) {
        toast({ text: `Couldn't open ${PLATFORM_LABELS[clip.platform]}. Check that the link still works.`, tone: 'error' });
      }
    },
    [toast],
  );

  const gg = useCallback(
    async (clip: Clip) => {
      if (banned) {
        toast({ text: PAUSED_MESSAGE, tone: 'error' });
        return;
      }
      try {
        await toggleClipGg(clip);
      } catch (e) {
        toast({ text: `Couldn't update ${t.words.gg}: ${clipErrorMessage(e)}`, tone: 'error' });
      }
    },
    [banned, toast, t.words.gg],
  );

  // Share opens the "Send to" sheet (friends and chats first, other apps one tap away).
  const [shareFor, setShareFor] = useState<Clip | null>(null);
  const share = useCallback((clip: Clip) => setShareFor(clip), []);
  const closeShare = useCallback(() => setShareFor(null), []);
  const shareSheet = <ShareClipSheet clip={shareFor} onClose={closeShare} toast={toast} />;

  const squadUp = useCallback(
    async (clip: Clip) => {
      const authorId = clip.author_id;
      if (squadRef.current[authorId]) return;
      if (banned) {
        toast({ text: PAUSED_MESSAGE, tone: 'error' });
        return;
      }
      const setSendingFor = (on: boolean) =>
        setSending((prev) => {
          const next = new Set(prev);
          if (on) next.add(authorId);
          else next.delete(authorId);
          return next;
        });
      setSendingFor(true);
      try {
        // Inviting while solo creates my party: that is the funnel's party_created moment.
        const creating = await fetchMyParty().then(
          (party) => party === null,
          () => false,
        );
        await inviteToParty(authorId);
        if (creating) logPartyCreated();
        setSent((s) => ({ ...s, [authorId]: Date.now() + INVITE_TTL_MS }));
        setSendingFor(false);
        toast({ text: `Invite sent to ${firstName(playerLabel(clip.author), 24)}. They'll find it in their Lobby.`, icon: 'people' });
      } catch (e) {
        setSendingFor(false);
        toast({ text: clipErrorMessage(e), tone: 'error' });
      }
    },
    [squadRef, banned, toast, playerLabel],
  );

  const more = useCallback(
    (clip: Clip) => {
      Alert.alert('Delete this clip?', 'It disappears from every feed. Comments and GGs go with it.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteClip(clip.id).then(
              () => {
                toast({ text: 'Clip deleted', icon: 'trash-outline' });
                onDeleted?.(clip);
              },
              (e: unknown) => toast({ text: clipErrorMessage(e), tone: 'error' }),
            );
          },
        },
      ]);
    },
    [toast, onDeleted],
  );

  const openAuthor = useCallback((clip: Clip) => {
    if (!isHiddenPlayer(clip.author)) router.push({ pathname: '/user/[id]', params: { id: clip.author_id } });
  }, []);

  return { play, gg, share, squadUp, more, openAuthor, squad, banned, shareSheet };
}
