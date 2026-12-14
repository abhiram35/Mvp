// Top bar of the Play hub: your avatar ring (level progress) and reputation, the notifications
// bell and the chats button, both with unread badges. Visible in every section.
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { useUserId } from '../../providers/AuthProvider';
import { spacing } from '../../theme';
import { useConversationList } from '../chat/useConversationList';
import { useIncomingRequestCount } from '../friends/hooks';
import { NotificationBell } from '../notifications/NotificationBell';
import { usePlayerStats } from '../reputation/api';
import { AvatarRing, IconBadgeButton } from './components';
import { levelProgress, reputationLine } from './logic';

export function PlayerBar({ displayName, avatarUrl }: { displayName: string; avatarUrl: string | null }) {
  const T = useT();
  const lang = useLanguage();
  const myId = useUserId();
  const { stats } = usePlayerStats(myId);
  const { conversations, load: loadChats } = useConversationList();
  const { count: requestCount, reload: reloadRequests } = useIncomingRequestCount();

  useFocusEffect(
    useCallback(() => {
      void loadChats('silent');
      void reloadRequests();
    }, [loadChats, reloadRequests]),
  );

  const unreadChats = conversations.filter((c) => c.unread_count > 0).length + requestCount;
  const repLine = reputationLine(stats);
  return (
    <View style={s.bar}>
      <Pressable
        onPress={() => router.navigate('/profile')}
        accessibilityRole="button"
        accessibilityLabel={repLine ? T('lobby.profileRepA11y', { name: displayName, rep: repLine }) : T('lobby.profileA11y', { name: displayName })}
        style={({ pressed }) => [s.main, pressed && { opacity: 0.8 }]}
      >
        <AvatarRing uri={avatarUrl} name={displayName} progress={levelProgress(stats)} size={48} />
        <View style={{ flex: 1 }}>
          <Text variant="heading" numberOfLines={1} style={scriptTextStyle(lang, 20)}>
            {displayName}
          </Text>
          <Text variant="label" numberOfLines={1} style={scriptTextStyle(lang, 14)}>
            {repLine ?? ' '}
          </Text>
        </View>
      </Pressable>
      <NotificationBell />
      <IconBadgeButton icon="chatbubbles" count={unreadChats} label={T('lobby.chats')} onPress={() => router.push('/chats')} />
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
});
