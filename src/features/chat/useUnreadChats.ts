import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useConversationList } from './useConversationList';

/**
 * How many conversations have unread messages (for the Messages badge). Refreshes when the screen
 * using it comes into focus and on new messages (realtime, via useConversationList).
 */
export function useUnreadChats(): number {
  const { conversations, load } = useConversationList();
  useFocusEffect(
    useCallback(() => {
      void load('silent');
    }, [load]),
  );
  return conversations.filter((c) => c.unread_count > 0).length;
}
