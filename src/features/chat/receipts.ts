// Read receipts (pure): "Seen" / "Sent" under my latest message, like Instagram and WhatsApp.

export interface ReceiptMessage {
  id: string;
  sender_id: string;
  created_at: string;
  pending?: boolean;
}

/**
 * The receipt for my newest sent message: in a DM "Seen" or "Sent"; in a group "Seen by Kira,
 * Zed" / "Seen by Kira and 3 others" or "Sent". `messages` are newest first; `readAt` maps
 * member id → last_read_at (ISO).
 */
export function latestReceipt(
  messages: readonly ReceiptMessage[],
  myId: string,
  readAt: ReadonlyMap<string, string | null>,
  nameOf: (id: string) => string,
  isGroup: boolean,
): { messageId: string; label: string } | null {
  const newest = messages.find((m) => !m.pending);
  if (!newest || newest.sender_id !== myId) return null;
  const sent = Date.parse(newest.created_at);
  const readers = [...readAt.entries()]
    .filter(([id, at]) => id !== myId && !!at && Date.parse(at) >= sent)
    .map(([id]) => id);
  if (!isGroup) return { messageId: newest.id, label: readers.length > 0 ? 'Seen' : 'Sent' };
  if (readers.length === 0) return { messageId: newest.id, label: 'Sent' };
  const names = readers.map(nameOf);
  const label = names.length <= 2 ? `Seen by ${names.join(', ')}` : `Seen by ${names[0]} and ${names.length - 1} others`;
  return { messageId: newest.id, label };
}
