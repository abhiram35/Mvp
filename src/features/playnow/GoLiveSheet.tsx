import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, SegmentedControl, Text } from '../../components/ui';
import { confirmKindness } from '../../lib/kindnessPrompt';
import { errorMessage, supabase } from '../../lib/supabase';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { HorizontalChips } from '../lfg/HorizontalChips';
import { useGames } from '../games/useGames';
import { setPlayNow } from './api';
import { PLAY_NOW_DURATIONS, PLAY_NOW_NOTE_MAX, type MyPlayNow } from './logic';

type Duration = '30' | '60' | '120';

/**
 * "I'm on now": pick the game (your games first), how long, and an optional short note.
 * Errors show inline (no Alert from inside a Modal).
 */
export function GoLiveSheet({
  visible,
  myId,
  onClose,
  onLive,
}: {
  visible: boolean;
  myId: string | null;
  onClose: () => void;
  onLive: (mine: MyPlayNow | null) => void;
}) {
  const t = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { games } = useGames();
  const [myGames, setMyGames] = useState<string[] | null>(null);
  const [gameId, setGameId] = useState<string | null>(null);
  const [duration, setDuration] = useState<Duration>('60');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Your games, loaded when the sheet first opens; the first one is picked for you.
  useEffect(() => {
    if (!visible || !myId || myGames !== null) return;
    let live = true;
    void supabase
      .from('profile_games')
      .select('game_id')
      .eq('profile_id', myId)
      .then(({ data }) => {
        if (!live) return;
        const ids = (data ?? []).map((r: { game_id: string }) => r.game_id);
        setMyGames(ids);
        setGameId((cur) => cur ?? ids[0] ?? null);
      });
    return () => {
      live = false;
    };
  }, [visible, myId, myGames]);

  const mine = new Set(myGames ?? []);
  const options = [...games]
    .sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)))
    .slice(0, Math.max(6, mine.size))
    .map((g) => ({ value: g.id, label: `${g.emoji} ${g.name}` }));

  const close = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const goLive = async () => {
    if (!gameId || saving) return;
    const trimmed = note.trim();
    if (trimmed && !(await confirmKindness(trimmed))) return;
    setSaving(true);
    setError(null);
    try {
      const result = await setPlayNow(gameId, Number(duration), trimmed || null);
      setNote('');
      onLive(result);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <View style={s.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]} accessibilityViewIsModal>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text variant="heading" accessibilityRole="header">
                What are you playing?
              </Text>
              <Text variant="caption" style={{ marginTop: 2 }}>
                Players looking for a squad see you at the top of Play. It ends by itself.
              </Text>
            </View>
            <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" style={s.close}>
              <Ionicons name="close" size={22} color={t.colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <Text variant="label" style={s.label}>
              Game
            </Text>
            <HorizontalChips options={options} value={gameId} onChange={(v) => v && setGameId(v)} />

            <Text variant="label" style={s.label}>
              For
            </Text>
            <SegmentedControl
              variant="pill"
              value={duration}
              onChange={setDuration}
              options={PLAY_NOW_DURATIONS.map((d) => ({ value: String(d.value) as Duration, label: d.label }))}
              accessibilityLabel="How long"
            />

            <Text variant="label" style={s.label}>
              Note (optional)
            </Text>
            <TextInput
              value={note}
              onChangeText={(v) => setNote(v.slice(0, PLAY_NOW_NOTE_MAX))}
              placeholder="e.g. Need a duelist, chill ranked"
              placeholderTextColor={t.colors.textFaint}
              selectionColor={t.colors.primary}
              style={s.input}
              maxLength={PLAY_NOW_NOTE_MAX}
              returnKeyType="done"
              accessibilityLabel="Note"
            />

            {error ? (
              <Text variant="caption" style={{ color: t.colors.danger, marginTop: spacing.md }} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
          </ScrollView>

          <View style={s.footer}>
            <Button title="Go live" icon="radio-outline" onPress={() => void goLive()} loading={saving} disabled={!gameId} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end', backgroundColor: t.colors.overlay },
    sheet: {
      backgroundColor: t.colors.surface,
      borderTopLeftRadius: t.radius.lg,
      borderTopRightRadius: t.radius.lg,
      maxHeight: '88%',
    },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg, paddingBottom: spacing.sm },
    close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -spacing.sm, marginRight: -spacing.sm },
    body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
    label: { marginTop: spacing.lg, marginBottom: spacing.sm, color: t.colors.text },
    input: {
      minHeight: 48,
      paddingHorizontal: spacing.md,
      borderRadius: t.radius.md,
      backgroundColor: designTokens(t).chip.bg,
      color: t.colors.text,
      fontFamily: t.fonts.body,
      fontSize: fontSize.md,
    },
    footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  }),
);
