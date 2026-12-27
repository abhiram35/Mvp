import { useEffect } from 'react';
import { useAuth } from '../../../providers/AuthProvider';
import { ensureMyKeys } from './keys';

/**
 * Sets up this phone's encryption key as soon as a player with a profile is signed in, so
 * friends can send them encrypted messages before they ever open a chat. Renders nothing.
 */
export function E2EEKeeper() {
  const { session, profile } = useAuth();
  const uid = session?.user?.id ?? null;
  const ready = !!uid && !!profile;
  useEffect(() => {
    if (ready && uid) void ensureMyKeys(uid);
  }, [ready, uid]);
  return null;
}
