import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, View, type AlertButton } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Avatar, EmptyState, ErrorState, LiveDot, LoadingState, Screen, Text, textStyle } from '../../components/ui';
import { openReport } from '../../lib/actions';
import { isHiddenPlayer } from '../../lib/players';
import { useFilteredText, usePlayerName } from '../../lib/safety';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { Composer } from '../../features/chat/Composer';
import { bubbleLayout } from '../../features/chat/layout';
import { MessageBubble } from '../../features/chat/MessageBubble';
import { useConversation, type MemberProfile } from '../../features/chat/useConversation';
import { useMessages, type ChatMessage } from '../../features/chat/useMessages';
import { passesOnDeviceCheck } from '../../features/chat/e2ee/blocked';
import { E2EEInfoSheet } from '../../features/chat/e2ee/E2EEInfoSheet';
import { useChatE2EE } from '../../features/chat/e2ee/useChatE2EE';
import { latestReceipt } from '../../features/chat/receipts';
import { useReadReceipts } from '../../features/chat/useReadReceipts';
import { useNowPlaying } from '../../features/profile/nowPlaying';
import { useBlockedIds } from '../../features/safety/blocks';
import { ActionMenu } from '../../features/community/ActionMenu';
import { BannedBanner } from '../../features/moderation/BannedBanner';
import { useMyStatus } from '../../features/moderation/useMyStatus';
import { isRatingWindowOpen } from '../../features/reputation/api';
import { RateSquadSheet } from '../../features/reputation/RateSquadSheet';
import { useNow } from '../../lib/hooks';

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;
  const myId = useUserId();
  const headerHeight = useHeaderHeight();
  const { blockedIds } = useBlockedIds();
  const t = useTheme();
  const playerLabel = usePlayerName();
  const styles = useStyles();
  const groupFallback = `${t.words.squad.charAt(0).toUpperCase()}${t.words.squad.slice(1)} chat`;

  const { conversation, members, membersById, partner, loading: convLoading, error: convError, reload: reloadConv } =
    useConversation(conversationId, myId);
  const { messages, loading: msgLoading, loadingOlder, hasMore, error: msgError, reload: reloadMsgs, loadOlder, send } =
    useMessages(conversationId, myId, membersById);

  const isGroup = conversation?.is_group ?? false;
  const now = useNow();
  // The squad chat is created on the first accept, so it is never older than its lobby:
  // once the chat is past the rating window, the lobby's window has closed too.
  const lfgPostId = conversation?.lfg_post_id ?? null;
  const canRate = !!lfgPostId && isRatingWindowOpen(conversation?.created_at, now);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const partnerBlocked = !!partner && blockedIds.has(partner.id);
  const { banned } = useMyStatus();

  // End-to-end encryption (DMs) and read receipts.
  const e2ee = useChatE2EE(myId, isGroup ? null : (partner?.id ?? null), isGroup);
  const [securityOpen, setSecurityOpen] = useState(false);
  const readAt = useReadReceipts(conversationId);
  const { decrypt } = e2ee;

  const visible = useMemo(
    () =>
      messages
        .filter((m) => !blockedIds.has(m.sender_id))
        .map((m): ChatMessage => {
          if (!m.is_encrypted || m.text !== undefined) return m;
          const res = decrypt(m.id, m.enc);
          return res.ok ? { ...m, text: res.text, encState: 'ok' } : { ...m, encState: res.reason };
        }),
    [messages, blockedIds, decrypt],
  );
  const partnerName = partner ? playerLabel(partner) : 'them';
  const receipt = useMemo(
    () => latestReceipt(visible, myId, readAt, (id) => playerLabel(membersById.get(id)), isGroup),
    [visible, myId, readAt, membersById, isGroup, playerLabel],
  );

  const handleSend = useCallback(
    async (text: string) => {
      if (e2ee.mode === 'loading') {
        Alert.alert('Securing your chat', 'Setting up encryption. Try again in a moment.');
        throw new Error('e2ee loading');
      }
      if (e2ee.mode === 'on' && !(await passesOnDeviceCheck(text))) {
        Alert.alert("Can't send this", "This message has words that aren't allowed on Vinq.");
        throw new Error('blocked');
      }
      try {
        await send(text, e2ee.mode === 'on' ? e2ee.encrypt : null);
      } catch (err) {
        Alert.alert('Message not sent', errorMessage(err));
        throw err;
      }
    },
    [send, e2ee.mode, e2ee.encrypt],
  );

  const handleLongPress = useCallback(
    (message: ChatMessage) => {
      if (message.pending) return;
      const buttons: AlertButton[] = [];
      if (!message.is_encrypted || message.encState === 'ok') {
        buttons.push({ text: 'Copy', onPress: () => void Clipboard.setStringAsync(message.text ?? message.body) });
      }
      if (message.sender_id !== myId) {
        buttons.push({
          text: 'Report message',
          style: 'destructive',
          onPress: () => {
            // Encrypted: moderators can't read it, so this phone adds it and the 4 before it.
            if (!message.is_encrypted) return openReport('message', message.id);
            const at = visible.findIndex((m) => m.id === message.id);
            const lines = visible
              .slice(at, at + 5)
              .reverse()
              .map((m) => `${playerLabel(m.sender)}: ${m.encState === 'ok' ? (m.text ?? '') : '[could not decrypt]'}`);
            openReport('message', message.id, lines.join('\n'));
          },
        });
      }
      buttons.push({ text: 'Cancel', style: 'cancel' });
      Alert.alert(message.sender_id === myId ? 'Your message' : playerLabel(message.sender), undefined, buttons);
    },
    [myId, playerLabel, visible],
  );

  const header = (
    <Stack.Screen
      options={{
        title: isGroup ? (conversation?.title ?? groupFallback) : (partner ? playerLabel(partner) : 'Chat'),
        headerTitle:
          !isGroup && partner
            ? () => <DmHeader partner={partner} />
            : isGroup
              ? () => <GroupHeader title={conversation?.title ?? groupFallback} memberCount={members.length} />
              : undefined,
        // DMs: the lock opens the encryption sheet. Squad chats (from a lobby) get a menu with "Rate your squad".
        headerRight: !isGroup
          ? () => (
              <Pressable
                onPress={() => setSecurityOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={e2ee.mode === 'on' ? 'End-to-end encrypted. Details' : 'Not encrypted yet. Details'}
                hitSlop={8}
                style={({ pressed }) => [styles.menuButton, pressed && { backgroundColor: t.colors.surfaceRaised }]}
              >
                <Ionicons
                  name={e2ee.mode === 'on' ? (e2ee.verified ? 'shield-checkmark' : 'lock-closed') : 'lock-open-outline'}
                  size={20}
                  color={e2ee.mode === 'on' ? t.colors.text : t.colors.textMuted}
                />
              </Pressable>
            )
          : canRate
          ? () => (
              <Pressable
                onPress={() => setMenuOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`${groupFallback} options`}
                hitSlop={8}
                style={({ pressed }) => [styles.menuButton, pressed && { backgroundColor: t.colors.surfaceRaised }]}
              >
                <Ionicons name="ellipsis-horizontal" size={22} color={t.colors.text} />
              </Pressable>
            )
          : undefined,
      }}
    />
  );

  if (convLoading && !conversation) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <LoadingState />
      </Screen>
    );
  }

  if (convError || !conversation) {
    return (
      <Screen edges={['bottom']}>
        {header}
        <ErrorState message={convError ?? "Couldn't open this chat."} onRetry={() => void reloadConv()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']} padded={false}>
      {header}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        // Expo apps are edge-to-edge on Android, so the window no longer resizes for the
        // keyboard: 'padding' is the recommended behavior on both platforms.
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
      >
        {msgLoading && visible.length === 0 ? (
          <LoadingState />
        ) : msgError && visible.length === 0 ? (
          <ErrorState message={msgError} onRetry={() => void reloadMsgs()} />
        ) : (
          <FlatList
            inverted
            data={visible}
            keyExtractor={(m) => m.id}
            renderItem={({ item, index }) => (
              <MessageBubble
                message={item}
                mine={item.sender_id === myId}
                layout={bubbleLayout(visible, index, isGroup)}
                onLongPress={handleLongPress}
                receipt={receipt && receipt.messageId === item.id ? receipt.label : null}
              />
            )}
            onEndReached={() => {
              if (hasMore) void loadOlder();
            }}
            onEndReachedThreshold={0.3}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.list, visible.length === 0 && { flexGrow: 1 }]}
            // Inverted list: the footer renders at the top (oldest end).
            ListFooterComponent={
              loadingOlder ? (
                <View style={styles.older}>
                  <ActivityIndicator color={t.colors.primary} />
                </View>
              ) : !hasMore && visible.length > 0 ? (
                <View style={styles.beginningWrap}>
                  {!isGroup ? <EncryptionNotice mode={e2ee.mode} name={partnerName} onPress={() => setSecurityOpen(true)} /> : null}
                  <Text variant="caption" style={styles.beginning}>This is the start of your chat</Text>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              // VirtualizedList re-inverts the empty component itself, so no manual flip here.
              <View style={{ flex: 1 }}>
                <EmptyState
                  icon="chatbubble-ellipses-outline"
                  title="Say hi 👋"
                  message={isGroup ? `Plan your next match with the ${t.words.squad}.` : 'Start the conversation — keep it friendly.'}
                />
                {!isGroup ? <EncryptionNotice mode={e2ee.mode} name={partnerName} onPress={() => setSecurityOpen(true)} /> : null}
              </View>
            }
          />
        )}

        {!isGroup && e2ee.keyChanged ? (
          <View style={styles.keyBanner} accessibilityRole="alert">
            <Ionicons name="key-outline" size={18} color={t.colors.text} />
            <Text variant="caption" style={{ flex: 1 }}>
              {partnerName}&apos;s security code changed. They may have reinstalled Vinq or changed phones.
            </Text>
            <Pressable onPress={() => setSecurityOpen(true)} accessibilityRole="button" hitSlop={8}>
              <Text variant="caption" style={{ color: designTokens(t).primaryText, fontFamily: t.fonts.bodyBold }}>Verify</Text>
            </Pressable>
            <Pressable onPress={e2ee.acceptChange} accessibilityRole="button" accessibilityLabel="OK, dismiss" hitSlop={8}>
              <Text variant="caption" style={{ fontFamily: t.fonts.bodyBold }}>OK</Text>
            </Pressable>
          </View>
        ) : null}
        {partnerBlocked ? (
          <View style={styles.blockedBanner} accessibilityRole="alert">
            <Ionicons name="ban-outline" size={20} color={t.colors.danger} />
            <Text variant="label" style={styles.blockedText}>
              You blocked this player. Unblock them in Settings → Blocked players to send messages.
            </Text>
          </View>
        ) : banned ? (
          <BannedBanner force />
        ) : (
          <Composer onSend={handleSend} />
        )}
      </KeyboardAvoidingView>
      {lfgPostId ? (
        <>
          <ActionMenu
            visible={menuOpen}
            title={conversation.title ?? groupFallback}
            onClose={() => setMenuOpen(false)}
            actions={[{ label: `Rate your ${t.words.squad}`, icon: 'star-outline', onPress: () => setRateOpen(true) }]}
          />
          <RateSquadSheet visible={rateOpen} lfgPostId={lfgPostId} onClose={() => setRateOpen(false)} />
        </>
      ) : null}
      {!isGroup ? <E2EEInfoSheet visible={securityOpen} onClose={() => setSecurityOpen(false)} e2ee={e2ee} name={partnerName} /> : null}
    </Screen>
  );
}

/** The line at the top of a DM saying whether it's end-to-end encrypted. */
function EncryptionNotice({ mode, name, onPress }: { mode: ReturnType<typeof useChatE2EE>['mode']; name: string; onPress: () => void }) {
  const t = useTheme();
  const styles = useStyles();
  if (mode === 'loading' || mode === 'group') return null;
  const on = mode === 'on';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.notice, pressed && { opacity: 0.7 }]}>
      <Ionicons name={on ? 'lock-closed' : 'lock-open-outline'} size={13} color={t.colors.textMuted} />
      <Text variant="caption" muted style={{ textAlign: 'center', flexShrink: 1 }}>
        {on
          ? 'Messages are end-to-end encrypted. Only you and ' + name + ' can read them. Tap to verify.'
          : mode === 'peer_missing'
            ? `Not end-to-end encrypted yet: ${name} needs to update Vinq.`
            : "Encryption isn't set up on this phone yet. Messages are protected on the way and on our servers."}
      </Text>
    </Pressable>
  );
}

function DmHeader({ partner }: { partner: MemberProfile }) {
  const styles = useStyles();
  const nowPlaying = useNowPlaying([partner.id])[partner.id];
  const clean = useFilteredText();
  const name = usePlayerName()(partner);
  if (isHiddenPlayer(partner)) {
    return (
      <View style={styles.headerTitle} accessible accessibilityLabel={name}>
        <Avatar name={name} size={32} icon="person" />
        <Text style={[styles.headerName, { marginLeft: spacing.sm }]} numberOfLines={1}>{name}</Text>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View ${name}'s profile`}
      onPress={() => router.push({ pathname: '/user/[id]', params: { id: partner.id } })}
      hitSlop={8}
      style={styles.headerTitle}
    >
      <Avatar uri={partner.avatar_url} name={name} size={32} />
      <View style={{ marginLeft: spacing.sm, flexShrink: 1 }}>
        <Text style={styles.headerName} numberOfLines={1}>{name}</Text>
        {nowPlaying ? (
          <LiveDot label={`Playing ${nowPlaying.name}`} numberOfLines={1} />
        ) : partner.username ? (
          <Text variant="caption" numberOfLines={1}>@{clean(partner.username)}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function GroupHeader({ title, memberCount }: { title: string; memberCount: number }) {
  const styles = useStyles();
  return (
    <View style={styles.headerTitle} accessible accessibilityLabel={`${title}, ${memberCount} members`}>
      <Avatar name={title} size={32} highlight icon="people" />
      <View style={{ marginLeft: spacing.sm, flexShrink: 1 }}>
        <Text style={styles.headerName} numberOfLines={1}>{title}</Text>
        <Text variant="caption" numberOfLines={1}>{memberCount} {memberCount === 1 ? 'member' : 'members'}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    list: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    older: { paddingVertical: spacing.lg, alignItems: 'center' },
    beginning: { textAlign: 'center', paddingVertical: spacing.lg },
    beginningWrap: { alignItems: 'center' },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: spacing.md,
      marginHorizontal: spacing.lg,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surface,
    },
    keyBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginBottom: spacing.xs,
      padding: spacing.md,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surface,
    },
    blockedBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      margin: spacing.md,
      padding: spacing.md,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surface,
      borderLeftWidth: 3,
      borderLeftColor: t.colors.danger,
    },
    blockedText: { flex: 1, marginLeft: spacing.sm, color: t.colors.textMuted, lineHeight: 20 },
    headerTitle: { flexDirection: 'row', alignItems: 'center', minHeight: 44, maxWidth: 260 },
    menuButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.md },
    headerName: { ...textStyle(t, 'heading'), fontSize: fontSize.lg, lineHeight: 22, textTransform: 'none' },
  }),
);
