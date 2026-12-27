// This phone's encryption key and the public keys of the people I chat with (E2EE v1).
// The secret key is stored with expo-secure-store (Android Keystore / iOS Keychain) and never
// leaves the phone. Contract: docs/E2EE.md.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import nacl from 'tweetnacl';
import { supabase } from '../../../lib/supabase';
import { fromBase64, isPublicKey, toBase64, type KeyPair } from './crypto';

// Cryptographically secure randomness for TweetNaCl (nonces, key pairs).
nacl.setPRNG((out, n) => {
  for (let i = 0; i < n; i += 1024) {
    const len = Math.min(1024, n - i);
    out.set(Crypto.getRandomBytes(len), i);
  }
});

const secretKeyName = (uid: string) => `vinq_e2ee_sk_${uid.replace(/[^A-Za-z0-9]/g, '')}`;

let mine: { uid: string; promise: Promise<KeyPair | null> } | null = null;
const myListeners = new Set<() => void>();
let myKeys: { uid: string; keys: KeyPair } | null = null;
/** Set when setting up the key failed for this account (offline, older database). */
let myFailed: string | null = null;

async function loadOrCreate(uid: string): Promise<KeyPair | null> {
  try {
    const stored = await SecureStore.getItemAsync(secretKeyName(uid));
    const secret = stored ? fromBase64(stored) : null;
    let pair: KeyPair;
    if (secret && secret.length === nacl.box.secretKeyLength) {
      pair = nacl.box.keyPair.fromSecretKey(secret);
    } else {
      pair = nacl.box.keyPair();
      await SecureStore.setItemAsync(secretKeyName(uid), toBase64(pair.secretKey), {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
    }
    // Publish (a no-op on the server when it's already this key).
    const { error } = await supabase.rpc('publish_e2ee_key', { p_public_key: toBase64(pair.publicKey) });
    if (error) {
      // Older database or offline: keep the key; chats fall back to unencrypted until it's published.
      myFailed = uid;
      myListeners.forEach((l) => l());
      return null;
    }
    myKeys = { uid, keys: pair };
    myFailed = null;
    myListeners.forEach((l) => l());
    return pair;
  } catch {
    myFailed = uid;
    myListeners.forEach((l) => l());
    return null;
  }
}

/** Makes sure this phone has a key for `uid` and the server knows its public half. */
export function ensureMyKeys(uid: string): Promise<KeyPair | null> {
  if (mine && mine.uid === uid) return mine.promise;
  mine = { uid, promise: loadOrCreate(uid) };
  // Retry later if it failed (offline, older database).
  void mine.promise.then((k) => {
    if (!k && mine?.uid === uid) mine = null;
  });
  return mine.promise;
}

export type MyKeyStatus = 'loading' | 'ready' | 'failed';

/** My key pair once ready, and whether it's still being set up or failed. */
export function useMyKeys(uid: string | null | undefined): { keys: KeyPair | null; status: MyKeyStatus } {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    myListeners.add(l);
    if (uid) void ensureMyKeys(uid);
    return () => {
      myListeners.delete(l);
    };
  }, [uid]);
  if (uid && myKeys?.uid === uid) return { keys: myKeys.keys, status: 'ready' };
  return { keys: null, status: uid && myFailed === uid ? 'failed' : 'loading' };
}

// ── Peer keys ───────────────────────────────────────────────────────────────
export interface PeerKey {
  publicKey: string;
  version: number;
}

export async function fetchPeerKey(profileId: string): Promise<PeerKey | null> {
  const { data, error } = await supabase.from('e2ee_keys').select('public_key, key_version').eq('profile_id', profileId).maybeSingle();
  if (error || !data) return null;
  const row = data as { public_key: unknown; key_version: unknown };
  return isPublicKey(row.public_key) ? { publicKey: row.public_key, version: Number(row.key_version) || 1 } : null;
}

// ── What I've seen and verified, per person (on this phone) ─────────────────
const seenKey = (uid: string) => `vinq.e2ee.seen.v1.${uid}`;
const verifiedKey = (uid: string) => `vinq.e2ee.verified.v1.${uid}`;

async function readMap(key: string): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function writeEntry(key: string, peerId: string, value: string | null): Promise<void> {
  const map = await readMap(key);
  if (value === null) delete map[peerId];
  else map[peerId] = value;
  await AsyncStorage.setItem(key, JSON.stringify(map)).catch(() => undefined);
}

/** The key I last accepted for this person, or null the first time we chat. */
export async function lastSeenKey(me: string, peerId: string): Promise<string | null> {
  return (await readMap(seenKey(me)))[peerId] ?? null;
}
export function acceptKey(me: string, peerId: string, publicKey: string): Promise<void> {
  return writeEntry(seenKey(me), peerId, publicKey);
}
export async function verifiedKeyFor(me: string, peerId: string): Promise<string | null> {
  return (await readMap(verifiedKey(me)))[peerId] ?? null;
}
export function setVerified(me: string, peerId: string, publicKey: string | null): Promise<void> {
  return writeEntry(verifiedKey(me), peerId, publicKey);
}
