// "Squad up" outside the clips feed (duo reveal, duo results): invite a player to my party (the server
// creates the party when I'm solo) and remember who I invited, so the button shows "Invited" until
// the invite expires (1 h) or is answered. Errors are shown in an alert with a friendly message.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { Alert } from '../../lib/dialog';
import { logPartyCreated } from '../telemetry';
import { fetchMyParty, inviteToParty } from './api';
import { nextSentExpiry, partyErrorMessage, reconcileSentInvites } from './logic';
import { INVITE_TTL_MS } from './types';

export type SquadInviteState = 'sending' | 'sent';

export function useSquadInvites() {
  const [sending, setSending] = useState<ReadonlySet<string>>(() => new Set());
  /** Player id → when the invite expires (ms). */
  const [sent, setSent] = useState<Readonly<Record<string, number>>>({});
  const busy = useRef(new Set<string>());

  const states = useMemo(() => {
    const out: Record<string, SquadInviteState> = {};
    for (const id of Object.keys(sent)) out[id] = 'sent';
    for (const id of sending) out[id] = 'sending';
    return out;
  }, [sent, sending]);

  // Clear "Invited" when the invite expires…
  const nextExpiry = nextSentExpiry(sent);
  useEffect(() => {
    if (nextExpiry == null) return;
    const timer = setTimeout(() => setSent((s) => reconcileSentInvites(s, undefined, Date.now())), Math.max(0, nextExpiry - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [nextExpiry]);

  // …or when it's no longer pending in my party (accepted, declined, cancelled): checked on focus.
  const hasSent = nextExpiry != null;
  useFocusEffect(
    useCallback(() => {
      if (!hasSent) return;
      let live = true;
      fetchMyParty().then(
        (party) => {
          if (live) setSent((s) => reconcileSentInvites(s, party, Date.now()));
        },
        () => undefined, // offline: keep the state until it expires
      );
      return () => {
        live = false;
      };
    }, [hasSent]),
  );

  const invite = useCallback(async (playerId: string, name: string) => {
    if (busy.current.has(playerId)) return;
    busy.current.add(playerId);
    const mark = (on: boolean) =>
      setSending((prev) => {
        const next = new Set(prev);
        if (on) next.add(playerId);
        else next.delete(playerId);
        return next;
      });
    mark(true);
    try {
      // Inviting while solo creates my party: the funnel's party_created moment.
      const creating = await fetchMyParty().then(
        (party) => party === null,
        () => false,
      );
      await inviteToParty(playerId);
      if (creating) logPartyCreated();
      setSent((s) => ({ ...s, [playerId]: Date.now() + INVITE_TTL_MS }));
      AccessibilityInfo.announceForAccessibility(`Invite sent to ${name}. They'll find it in their Lobby.`);
    } catch (e) {
      Alert.alert("Couldn't send the invite", partyErrorMessage(e));
    } finally {
      mark(false);
      busy.current.delete(playerId);
    }
  }, []);

  return { states, invite };
}
