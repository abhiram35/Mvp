// Sending a text into a DM outside the chat screen (e.g. the note with a shared clip):
// end-to-end encrypted when both people have keys, otherwise a normal message.
import { supabase } from '../../../lib/supabase';
import { ENC_BODY, encryptMessage } from './crypto';
import { ensureMyKeys, fetchPeerKey } from './keys';

export async function sendDmText(conversationId: string, myId: string, peerId: string, text: string): Promise<void> {
  const body = text.trim();
  if (!body) return;
  const [mine, peer] = await Promise.all([ensureMyKeys(myId), fetchPeerKey(peerId)]);
  const row: Record<string, unknown> =
    mine && peer
      ? { conversation_id: conversationId, sender_id: myId, body: ENC_BODY, is_encrypted: true, enc: encryptMessage(body, mine, peer.publicKey) }
      : { conversation_id: conversationId, sender_id: myId, body };
  const { error } = await supabase.from('messages').insert(row);
  if (error) throw error;
}
