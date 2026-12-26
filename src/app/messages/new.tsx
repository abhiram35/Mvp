import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Avatar, Button, EmptyState, ErrorState, LoadingState, Screen, Text } from '../../components/ui';
import { openDm } from '../../lib/actions';
import { useFilteredText, usePlayerName } from '../../lib/safety';
import { useFriends, type FriendProfile } from '../../features/friends/hooks';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';

/** New message: pick a friend (search by name or @username) and jump straight into the chat. */
export default function NewMessageScreen() {
  const t = useTheme();
  const s = useStyles();
  const playerLabel = usePlayerName();
  const clean = useFilteredText();
  const { friends, loading, error, reload } = useFriends();
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState<string | null>(null);

  const q = query.trim().replace(/^@/, '').toLowerCase();
  const list = useMemo(() => {
    const all = friends.map((f) => f.profile);
    return q ? all.filter((p) => `${p.display_name} ${p.username}`.toLowerCase().includes(q)) : all;
  }, [friends, q]);

  const start = async (p: FriendProfile) => {
    if (opening) return;
    setOpening(p.id);
    try {
      await openDm(p.id, { replace: true });
    } finally {
      setOpening(null);
    }
  };

  const findMore = (
    <Pressable
      onPress={() => router.push('/friends?tab=find')}
      accessibilityRole="button"
      style={({ pressed }) => [s.row, pressed && { backgroundColor: designTokens(t).surface.high }]}
    >
      <View style={[s.findIcon, { backgroundColor: designTokens(t).chip.bg }]}>
        <Ionicons name="person-add-outline" size={20} color={t.colors.text} />
      </View>
      <View style={s.names}>
        <Text style={s.name}>Find more players</Text>
        <Text variant="caption">Add friends to message them here</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
    </Pressable>
  );

  return (
    <Screen padded={false} edges={['bottom']}>
      <View style={s.searchWrap}>
        <Text variant="label" style={s.to}>
          To:
        </Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search friends"
          placeholderTextColor={t.colors.textMuted}
          selectionColor={t.colors.primary}
          cursorColor={t.colors.primary}
          style={s.searchInput}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search friends to message"
        />
      </View>

      {loading && friends.length === 0 ? (
        <LoadingState />
      ) : error && friends.length === 0 ? (
        <ErrorState message={error} onRetry={() => void reload()} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={list.length > 0 ? <Text variant="label" style={s.section}>Friends</Text> : undefined}
          renderItem={({ item }) => {
            const name = playerLabel(item);
            return (
              <Pressable
                onPress={() => void start(item)}
                accessibilityRole="button"
                accessibilityLabel={`Message ${name}`}
                style={({ pressed }) => [s.row, pressed && { backgroundColor: designTokens(t).surface.high }]}
              >
                <Avatar uri={item.avatar_url} name={name} size={44} />
                <View style={s.names}>
                  <Text style={s.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text variant="caption" numberOfLines={1}>
                    @{clean(item.username)}
                  </Text>
                </View>
                {opening === item.id ? <ActivityIndicator color={t.colors.primary} /> : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            friends.length === 0 ? (
              <EmptyState
                icon="people-outline"
                title="No friends yet"
                message="Add friends to message them here. You can also message any player from their profile."
                action={<Button title="Find players" icon="person-add-outline" onPress={() => router.push('/friends?tab=find')} />}
              />
            ) : (
              <EmptyState icon="search-outline" title="No friends match" message="Try their name or @username." />
            )
          }
          ListFooterComponent={friends.length > 0 ? findMore : undefined}
          contentContainerStyle={list.length === 0 ? { flexGrow: 1 } : { paddingBottom: spacing.xl }}
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      minHeight: 52,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: designTokens(t).hairline,
      gap: spacing.sm,
    },
    to: { color: t.colors.text },
    searchInput: { flex: 1, minHeight: 48, color: t.colors.text, fontFamily: t.fonts.body, fontSize: fontSize.md },
    section: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, gap: spacing.md, minHeight: 64 },
    findIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    names: { flex: 1 },
    name: { fontFamily: t.fonts.bodyMedium, fontSize: fontSize.md, color: t.colors.text },
  }),
);
