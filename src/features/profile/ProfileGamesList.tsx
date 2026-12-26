import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { SectionHeader, Text } from '../../components/ui';
import { errorMessage } from '../../lib/supabase';
import { GAME_CATEGORY_LABELS, PLAY_STATUS_LABELS, type Game, type ProfileGame } from '../../lib/types';
import { designTokens, makeStyles, mixHex, spacing, useTheme } from '../../theme';
import { CATEGORY_ORDER, gameCategory } from '../games/art';
import { GameLogo } from '../games/GameLogo';
import { useGames } from '../games/useGames';
import { setNowPlaying } from './api';

/**
 * Games on a player card, grouped into Competitive / Co-op & Casual / Story.
 * Each row: artwork, name, rank/role or story progress, and the in-game ID when visible.
 * On your own profile (`own`), a "Playing now" toggle replaces the read-only status badge.
 */
export function ProfileGamesList({
  games,
  gameIds = {},
  own,
  profileId,
  onChanged,
}: {
  games: ProfileGame[];
  gameIds?: Record<string, string>;
  own?: boolean;
  profileId?: string;
  onChanged?: () => void;
}) {
  const s = useStyles();
  const { byId } = useGames();

  const groups = useMemo(() => {
    const rows = games.map((pg) => ({ pg, game: byId(pg.game_id) }));
    // "Playing now" first inside each group.
    rows.sort((a, b) => Number(b.pg.play_status === 'playing') - Number(a.pg.play_status === 'playing'));
    return CATEGORY_ORDER.map((category) => ({
      category,
      rows: rows.filter((r) => gameCategory(r.game) === category),
    })).filter((g) => g.rows.length > 0);
  }, [games, byId]);

  return (
    <View>
      <SectionHeader index={1} kicker="Loadout" title="Games" style={{ marginTop: 0 }} />
      {own && games.length > 0 ? (
        <Text variant="label" style={s.hint}>Tap the play button next to a game to show friends what you&apos;re playing.</Text>
      ) : null}
      {games.length === 0 ? (
        <Text muted>No games added yet.</Text>
      ) : (
        groups.map((group) => (
          <View key={group.category} style={s.group}>
            <Text variant="caption" style={s.groupLabel} accessibilityRole="header">
              {GAME_CATEGORY_LABELS[group.category]}
            </Text>
            <View style={s.list}>
              {group.rows.map(({ pg, game }, i) => (
                <GameRow
                  key={pg.game_id}
                  first={i === 0}
                  pg={pg}
                  game={game}
                  inGameId={gameIds[pg.game_id]}
                  own={own}
                  profileId={profileId}
                  onChanged={onChanged}
                />
              ))}
            </View>
          </View>
        ))
      )}
    </View>
  );
}

function PlayingToggle({
  profileId,
  gameId,
  name,
  playing,
  onChanged,
}: {
  profileId: string;
  gameId: string;
  name: string;
  playing: boolean;
  onChanged?: () => void;
}) {
  const t = useTheme();
  const s = useStyles();
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    setBusy(true);
    try {
      await setNowPlaying(profileId, gameId, !playing);
      onChanged?.();
    } catch (err) {
      Alert.alert("Couldn't update", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      onPress={() => void toggle()}
      disabled={busy}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityState={{ selected: playing, busy }}
      accessibilityLabel={playing ? `Playing ${name} now. Tap to stop showing this.` : `Show ${name} as playing now`}
      style={({ pressed }) => [playing ? [s.pill, s.pillPlaying] : s.iconBtn, pressed && !busy && { opacity: 0.7 }]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={t.colors.accent} />
      ) : playing ? (
        <>
          <View style={s.dot} />
          <Text variant="caption" style={s.pillText}>Playing</Text>
        </>
      ) : (
        <Ionicons name="play" size={16} color={t.colors.textMuted} style={{ marginLeft: 2 }} />
      )}
    </Pressable>
  );
}

function GameRow({
  first,
  pg,
  game,
  inGameId,
  own,
  profileId,
  onChanged,
}: {
  first?: boolean;
  pg: ProfileGame;
  game: Game | undefined;
  inGameId?: string;
  own?: boolean;
  profileId?: string;
  onChanged?: () => void;
}) {
  const t = useTheme();
  const s = useStyles();
  const name = game?.name ?? pg.game_id;
  const details = [pg.rank, pg.role].filter(Boolean).join(' · ');
  const status = pg.play_status ? PLAY_STATUS_LABELS[pg.play_status] : null;

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    if (!inGameId) return;
    let ok = false;
    try {
      ok = await Clipboard.setStringAsync(inGameId);
    } catch {
      ok = false;
    }
    setCopyState(ok ? 'copied' : 'failed');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopyState('idle'), 2000);
  };

  const a11y = [name, status, details, inGameId ? `ID ${inGameId}` : null].filter(Boolean).join(', ');
  const interactive = own || !!inGameId;

  return (
    <View style={[s.row, !first && s.rowDivider]} accessible={!interactive} accessibilityLabel={a11y}>
      <GameLogo game={game} height={36} radius={8} />
      <View style={s.text}>
        <Text variant="strong" style={s.name} numberOfLines={1}>{name}</Text>
        {details ? <Text variant="label" numberOfLines={1} style={s.details}>{details}</Text> : null}
        {inGameId ? (
          <Pressable
            onPress={() => void copy()}
            accessibilityRole="button"
            accessibilityLabel={`${name} ID ${inGameId}. Tap to copy`}
            accessibilityHint={copyState === 'copied' ? 'Copied' : undefined}
            style={({ pressed }) => [s.idRow, pressed && { backgroundColor: t.colors.surfaceRaised }]}
          >
            <Text variant="caption" muted numberOfLines={1} style={{ flexShrink: 1 }}>ID {inGameId}</Text>
            <Ionicons
              name={copyState === 'copied' ? 'checkmark' : 'copy-outline'}
              size={14}
              color={copyState === 'copied' ? t.colors.accent : t.colors.textMuted}
            />
            {copyState !== 'idle' ? (
              <Text
                variant="caption"
                accessibilityLiveRegion="polite"
                style={{ color: copyState === 'copied' ? t.colors.accent : t.colors.danger }}
              >
                {copyState === 'copied' ? 'Copied' : "Couldn't copy"}
              </Text>
            ) : null}
          </Pressable>
        ) : null}
      </View>
      {own && profileId ? (
        <PlayingToggle
          profileId={profileId}
          gameId={pg.game_id}
          name={name}
          playing={pg.play_status === 'playing'}
          onChanged={onChanged}
        />
      ) : status ? (
        <View style={[s.pill, pg.play_status === 'playing' && s.pillPlaying]}>
          {pg.play_status === 'playing' ? <View style={s.dot} /> : null}
          <Text variant="caption" style={s.pillText}>{status}</Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => {
  const d = designTokens(t);
  return StyleSheet.create({
    hint: { marginTop: -spacing.xs, marginBottom: spacing.md },
    group: { marginBottom: spacing.lg },
    groupLabel: { marginBottom: spacing.sm, color: t.colors.textMuted, fontFamily: t.fonts.bodyBold, letterSpacing: 1.4, textTransform: 'uppercase' },
    // Each group sits on one soft surface; rows are split by inset hairlines instead of boxes.
    list: { backgroundColor: d.surface.raised, borderRadius: d.radius.card, paddingHorizontal: spacing.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingVertical: spacing.sm },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: d.hairline },
    text: { flexShrink: 1, flexGrow: 1 },
    name: { flexShrink: 1 },
    details: { marginTop: 1 },
    // ≥44pt tall tap target; negative margin keeps the row visually compact.
    idRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 44,
      minWidth: 44,
      marginVertical: -8,
      paddingRight: spacing.sm,
      alignSelf: 'flex-start',
      borderRadius: d.radius.control,
    },
    // Not playing: a small round play button (36pt + 6pt hit slop on each side).
    iconBtn: {
      marginLeft: 'auto',
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: d.surface.high,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginLeft: 'auto',
      minHeight: 32,
      paddingHorizontal: 12,
      borderRadius: d.radius.pill,
      backgroundColor: d.surface.high,
    },
    // "Playing": accent-tinted pill with the plain text colour (always readable) and an accent dot.
    pillPlaying: { backgroundColor: mixHex(t.colors.surface, t.colors.accent, t.dark ? 0.24 : 0.18) },
    pillText: { color: t.colors.text, fontFamily: t.fonts.bodyBold },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.accent },
  });
});
