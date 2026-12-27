import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton, ListRow, Text } from '../../components/ui';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { GameLogo } from './GameLogo';
import { useGames } from './useGames';

/** What the field holds: a catalogue game, a typed name for a game Vinq doesn't list, or nothing. */
export type GameTag = { kind: 'game'; gameId: string } | { kind: 'custom'; label: string } | null;

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

/** Best matches first: names that start with the query, then names containing every word. */
export function searchGames<G extends { id: string; name: string }>(games: readonly G[], query: string): G[] {
  const q = norm(query);
  if (!q) return [...games];
  const words = q.split(' ');
  const scored = games
    .map((g) => {
      const n = norm(g.name);
      const starts = n.startsWith(q) || n.split(' ').some((w) => w.startsWith(q));
      // "spiderman" finds "Marvel's Spider-Man 2": also compare without spaces.
      const all = words.every((w) => n.includes(w)) || n.replace(/ /g, '').includes(q.replace(/ /g, ''));
      return { g, score: starts ? 0 : all ? 1 : 2 };
    })
    .filter((x) => x.score < 2);
  return scored.sort((a, b) => a.score - b.score || a.g.name.localeCompare(b.g.name)).map((x) => x.g);
}

/**
 * "Tag a game": a compact field that opens a search sheet. Players type to find the game; if Vinq
 * doesn't list it they can tag it by name. Optional; the clear button removes the tag.
 */
export function GameTagField({
  value,
  onChange,
  label = 'Game',
  hint,
  maxLabel = 40,
}: {
  value: GameTag;
  onChange: (tag: GameTag) => void;
  label?: string;
  hint?: string;
  maxLabel?: number;
}) {
  const t = useTheme();
  const d = useDesign();
  const { games, byId } = useGames();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchGames(games, query), [games, query]);
  const typed = query.trim().replace(/\s+/g, ' ');
  const exact = results.some((g) => norm(g.name) === norm(typed));
  const canTagTyped = typed.length >= 2 && typed.length <= maxLabel && !exact;

  const picked = value?.kind === 'game' ? byId(value.gameId) : undefined;
  const shown = value?.kind === 'game' ? (picked ? `${picked.emoji} ${picked.name}` : value.gameId) : value?.kind === 'custom' ? `🎮 ${value.label}` : null;

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const choose = (tag: GameTag) => {
    onChange(tag);
    close();
  };

  return (
    <View style={s.wrap}>
      <Text variant="label" style={{ marginBottom: spacing.xs }}>
        {label}
      </Text>
      <View style={[s.field, { backgroundColor: d.surface.raised, borderRadius: d.radius.control }]}>
        <Pressable
          onPress={() => setOpen(true)}
          style={s.fieldMain}
          accessibilityRole="button"
          accessibilityLabel={shown ? `Game: ${shown}. Change` : 'Tag a game'}
        >
          <Ionicons name="pricetag-outline" size={18} color={shown ? t.colors.text : t.colors.textFaint} />
          <Text numberOfLines={1} style={{ flex: 1, color: shown ? t.colors.text : t.colors.textFaint }}>
            {shown ?? 'Tag a game'}
          </Text>
        </Pressable>
        {shown ? <IconButton icon="close" accessibilityLabel="Remove game tag" color={t.colors.textMuted} onPress={() => onChange(null)} /> : null}
      </View>
      {hint ? (
        <Text variant="caption" style={{ marginTop: spacing.xs }}>
          {hint}
        </Text>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={close}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.bg }} accessibilityViewIsModal>
          <View style={s.header}>
            <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
              Tag a game
            </Text>
            <IconButton icon="close" accessibilityLabel="Close" onPress={close} />
          </View>
          <View style={[s.search, { backgroundColor: d.surface.raised, borderRadius: d.radius.control }]}>
            <Ionicons name="search" size={18} color={t.colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search games, or type any game"
              placeholderTextColor={t.colors.textFaint}
              autoFocus
              autoCorrect={false}
              returnKeyType="done"
              maxLength={maxLabel}
              onSubmitEditing={() => {
                if (results.length > 0 && (exact || !canTagTyped)) choose({ kind: 'game', gameId: results[0].id });
                else if (canTagTyped) choose({ kind: 'custom', label: typed });
              }}
              style={{ flex: 1, color: t.colors.text, fontFamily: t.fonts.body, fontSize: fontSize.md, paddingVertical: spacing.md }}
              accessibilityLabel="Search games"
            />
          </View>
          <FlatList
            data={results}
            keyExtractor={(g) => g.id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              canTagTyped ? (
                <ListRow
                  icon="add-circle-outline"
                  title={`Tag “${typed}”`}
                  subtitle={results.length === 0 ? "Not in Vinq's list yet: we'll show the name you typed." : 'Use the name you typed'}
                  chevron={false}
                  onPress={() => choose({ kind: 'custom', label: typed })}
                />
              ) : undefined
            }
            renderItem={({ item }) => (
              <ListRow
                leading={<GameLogo game={item} height={26} />}
                leadingWidth={56}
                title={item.name}
                chevron={false}
                highlight={value?.kind === 'game' && value.gameId === item.id}
                onPress={() => choose({ kind: 'game', gameId: item.id })}
              />
            )}
            ListEmptyComponent={
              typed.length < 2 ? (
                <Text muted style={{ padding: spacing.lg }}>
                  {"Type the game's name."}
                </Text>
              ) : undefined
            }
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  field: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingLeft: spacing.lg },
  fieldMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 50 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: spacing.md },
});
