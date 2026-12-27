// Encryption state for one chat (DMs only in v1): my key, their key, whether their key changed
// since I last accepted it, verification, and encrypt / decrypt helpers for the screen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decryptMessage, encryptMessage, parseEnvelope, safetyNumber, toBase64, type DecryptResult, type EncEnvelope } from './crypto';
import { acceptKey, fetchPeerKey, lastSeenKey, setVerified, useMyKeys, verifiedKeyFor, type PeerKey } from './keys';

export type E2EEMode =
  /** Group chat: not end-to-end encrypted yet (v1 is DMs only). */
  | 'group'
  /** Still loading keys. */
  | 'loading'
  /** They haven't opened an app version with encryption yet: messages go unencrypted. */
  | 'peer_missing'
  /** This phone couldn't set up its key (offline / older database): messages go unencrypted. */
  | 'mine_missing'
  | 'on';

export interface ChatE2EE {
  mode: E2EEMode;
  /** Encrypts for the other person, or null when the chat isn't encrypted. */
  encrypt: (text: string) => EncEnvelope | null;
  /** Decrypts a stored envelope (cached per message id). */
  decrypt: (messageId: string, enc: unknown) => DecryptResult;
  /** Their key changed since I last accepted it (new phone / reinstall, or something worse). */
  keyChanged: boolean;
  acceptChange: () => void;
  verified: boolean;
  setVerifiedNow: (yes: boolean) => void;
  /** 60-digit safety number to compare with them, once both keys are known. */
  safety: string | null;
  refreshPeer: () => void;
}

export function useChatE2EE(myId: string, peerId: string | null, isGroup: boolean): ChatE2EE {
  const { keys: myKeys, status: myStatus } = useMyKeys(myId);
  const [peer, setPeer] = useState<{ id: string | null; key: PeerKey | null; loaded: boolean }>({ id: peerId, key: null, loaded: false });
  const [seen, setSeen] = useState<{ id: string | null; key: string | null; loaded: boolean }>({ id: peerId, key: null, loaded: false });
  const [verifiedKey, setVerifiedKey] = useState<{ id: string | null; key: string | null }>({ id: peerId, key: null });
  const cache = useRef(new Map<string, DecryptResult>());

  const refreshPeer = useCallback(() => {
    if (!peerId || isGroup) return;
    void fetchPeerKey(peerId).then((key) => setPeer({ id: peerId, key, loaded: true }));
  }, [peerId, isGroup]);

  useEffect(() => {
    if (!peerId || isGroup) return;
    let live = true;
    void fetchPeerKey(peerId).then((key) => {
      if (live) setPeer({ id: peerId, key, loaded: true });
    });
    void lastSeenKey(myId, peerId).then((key) => {
      if (live) setSeen({ id: peerId, key, loaded: true });
    });
    void verifiedKeyFor(myId, peerId).then((key) => {
      if (live) setVerifiedKey({ id: peerId, key });
    });
    return () => {
      live = false;
    };
  }, [myId, peerId, isGroup]);

  const peerKey = peer.id === peerId ? peer.key : null;
  const seenKey = seen.id === peerId ? seen.key : null;
  const seenLoaded = seen.id === peerId && seen.loaded;

  // Trust on first use: the first key I see for someone is accepted quietly.
  useEffect(() => {
    if (!peerId || !peerKey || !seenLoaded || seenKey) return;
    void acceptKey(myId, peerId, peerKey.publicKey).then(() => setSeen({ id: peerId, key: peerKey.publicKey, loaded: true }));
  }, [myId, peerId, peerKey, seenKey, seenLoaded]);

  // Never 'on'-less while still setting up: the screen waits instead of sending unencrypted.
  const mode: E2EEMode = isGroup
    ? 'group'
    : myStatus === 'loading' || !peer.loaded || peer.id !== peerId
      ? 'loading'
      : !myKeys
        ? 'mine_missing'
        : !peerKey
          ? 'peer_missing'
          : 'on';

  const encrypt = useCallback(
    (text: string) => (mode === 'on' && myKeys && peerKey ? encryptMessage(text, myKeys, peerKey.publicKey) : null),
    [mode, myKeys, peerKey],
  );

  const myPublic = myKeys ? toBase64(myKeys.publicKey) : null;
  // A new key on this phone makes old results stale.
  useEffect(() => {
    cache.current = new Map();
  }, [myPublic]);

  const decrypt = useCallback(
    (messageId: string, enc: unknown): DecryptResult => {
      const hit = cache.current.get(messageId);
      if (hit) return hit;
      const env = parseEnvelope(enc);
      if (!env) return { ok: false, reason: 'tampered' };
      if (!myKeys) return { ok: false, reason: 'other_device' };
      const res = decryptMessage(env, myKeys);
      cache.current.set(messageId, res);
      return res;
    },
    [myKeys],
  );

  const keyChanged = !!peerKey && !!seenKey && seenKey !== peerKey.publicKey;
  const acceptChange = useCallback(() => {
    if (!peerId || !peerKey) return;
    void acceptKey(myId, peerId, peerKey.publicKey).then(() => setSeen({ id: peerId, key: peerKey.publicKey, loaded: true }));
    // A changed key is no longer verified.
    void setVerified(myId, peerId, null).then(() => setVerifiedKey({ id: peerId, key: null }));
  }, [myId, peerId, peerKey]);

  const verified = !!peerKey && verifiedKey.id === peerId && verifiedKey.key === peerKey.publicKey;
  const setVerifiedNow = useCallback(
    (yes: boolean) => {
      if (!peerId || !peerKey) return;
      const value = yes ? peerKey.publicKey : null;
      void setVerified(myId, peerId, value).then(() => setVerifiedKey({ id: peerId, key: value }));
    },
    [myId, peerId, peerKey],
  );

  const safety = useMemo(
    () => (myPublic && peerKey && peerId ? safetyNumber({ userId: myId, publicKey: myPublic }, { userId: peerId, publicKey: peerKey.publicKey }) : null),
    [myId, myPublic, peerId, peerKey],
  );

  return { mode, encrypt, decrypt, keyChanged, acceptChange, verified, setVerifiedNow, safety, refreshPeer };
}
