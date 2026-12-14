// Number of live party invites waiting for me, for the badge on the Play tab.
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { useParty } from '../party/api';
import { activeIncomingInvites, withoutExpiredInvites } from '../party/logic';

export function usePendingPartyInvites(): number {
  const myId = useUserId();
  const now = useNow(30_000);
  const { party, incoming, unavailable } = useParty(myId);
  if (unavailable) return 0;
  return activeIncomingInvites(incoming, withoutExpiredInvites(party, now)?.party_id ?? null, now).length;
}
