// Game Spaces UI: the game rail (switch spaces), the backdrop (the game's art, blurred into the
// background) and the HUD strip (live counts that jump into each mode for this game).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { memo, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text as RNText, View, type ScrollViewInstance } from 'react-native';
import { GradientFill, Text } from '../../components/ui';
import type { Game } from '../../lib/types';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { tilePalette } from '../games/art';
import { useSteamArt } from '../games/steamArt';
import { gameAccent } from './accents';
import { countLabel, shortGameName, type Pulse } from './logic';

// ── Rail ────────────────────────────────────────────────────────────────────
const RailPill = memo(function RailPill({
  game,
  label,
  selected,
  onPress,
  onX,
}: {
  game?: Game;
  label: string;
  selected: boolean;
  onPress: () => void;
  onX?: (x: number) => void;
}) {
  const t = useTheme();
  const d = useDesign();
  return (
    <Pressable
      onPress={onPress}
      onLayout={onX ? (e) => onX(e.nativeEvent.layout.x) : undefined}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={game ? `${game.name} space` : 'All games'}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [
        s.pill,
        { backgroundColor: selected ? t.colors.primary : d.chip.bg, borderRadius: d.radius.pill },
        pressed && !selected && { opacity: 0.75 },
      ]}
    >
      {game ? (
        // The game's colour as a dot (cropped key art at this size is just noise).
        <View style={[s.dot, { backgroundColor: selected ? t.colors.onPrimary : (gameAccent(game.id) ?? t.colors.textMuted) }]} />
      ) : (
        <Ionicons name="apps" size={15} color={selected ? t.colors.onPrimary : d.chip.fg} />
      )}
      <RNText
        numberOfLines={1}
        style={{
          color: selected ? t.colors.onPrimary : d.chip.fg,
          fontFamily: selected ? t.fonts.bodyBold : t.fonts.bodyMedium,
          fontSize: fontSize.sm,
        }}
      >
        {label}
      </RNText>
    </Pressable>
  );
});

/** All games + my games. The selected pill wears the space's colour. "+" adds games to my profile. */
export function GameRail({ games, value, onChange }: { games: readonly Game[]; value: string | null; onChange: (id: string | null) => void }) {
  const t = useTheme();
  const d = useDesign();
  const scroller = useRef<ScrollViewInstance>(null);
  const xs = useRef(new Map<string, number>());
  // Keep the selected space in view (it can be far along the rail, or picked from a post).
  useEffect(() => {
    const x = value ? xs.current.get(value) : 0;
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - spacing.lg), animated: true });
  }, [value]);
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.rail}
      accessibilityRole="tablist"
      accessibilityLabel="Game spaces"
    >
      <RailPill label="All" selected={value === null} onPress={() => onChange(null)} />
      {games.map((g) => (
        <RailPill
          key={g.id}
          game={g}
          label={shortGameName(g)}
          selected={value === g.id}
          onPress={() => onChange(g.id)}
          onX={(x) => {
            xs.current.set(g.id, x);
            if (g.id === value) scroller.current?.scrollTo({ x: Math.max(0, x - spacing.lg), animated: false });
          }}
        />
      ))}
      <Pressable
        onPress={() => router.push('/settings/edit-profile')}
        accessibilityRole="button"
        accessibilityLabel="Add games to your profile"
        hitSlop={6}
        style={[s.add, { borderColor: d.hairline, borderRadius: d.radius.pill }]}
      >
        <Ionicons name="add" size={18} color={t.colors.textMuted} />
      </Pressable>
    </ScrollView>
  );
}

// ── Backdrop ────────────────────────────────────────────────────────────────
/** The space's art behind the top of Home: blurred, faded into the background. All games: the theme's own glow. */
export function SpaceBackdrop({ game, height }: { game: Game | undefined; height: number }) {
  const t = useTheme();
  const steam = useSteamArt(game?.logo_url ? null : game?.steam_appid);
  const url = game ? (game.logo_url ?? steam.url) : null;
  const tint = game ? (gameAccent(game.id) ?? tilePalette(game.id).from) : t.colors.primary;
  return (
    <View style={[s.backdrop, { height }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {url ? (
        <Image
          source={url}
          style={[StyleSheet.absoluteFill, { opacity: t.dark ? 0.5 : 0.32 }]}
          contentFit="cover"
          blurRadius={22}
          transition={300}
          cachePolicy="memory-disk"
          onError={game?.logo_url ? undefined : steam.onError}
          accessible={false}
        />
      ) : null}
      {/* The game's colour washes in from the top corner (also the whole look when there's no art). */}
      <GradientFill from={tint} to={t.colors.bg} fromOpacity={t.dark ? 0.42 : 0.22} toOpacity={0} />
      <View style={s.fade}>
        <GradientFill from={t.colors.bg} to={t.colors.bg} fromOpacity={0} toOpacity={1} direction="vertical" />
      </View>
    </View>
  );
}

// ── HUD strip ───────────────────────────────────────────────────────────────
interface HudItem {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string | null;
  onPress: () => void;
  a11y: string;
}

/**
 * One row, no boxes: each mode of the space with its live count, split by hairlines like a game
 * HUD. Tapping opens that mode for this game.
 */
export function HudStrip({ pulse, gameId }: { pulse: Pulse; gameId: string | null }) {
  const t = useTheme();
  const d = useDesign();
  const items: HudItem[] = [
    { key: 'duo', icon: 'flash', label: 'Duo', value: null, onPress: () => router.push('/play'), a11y: 'Find a duo' },
    {
      key: 'lobbies',
      icon: 'people',
      label: 'Lobbies',
      value: countLabel(pulse.lobbies),
      onPress: () => router.push(gameId ? { pathname: '/lfg', params: { game: gameId } } : '/lfg'),
      a11y: `${pulse.lobbies ?? 'Loading'} open lobbies`,
    },
    {
      key: 'scrims',
      icon: 'shield-half',
      label: 'Scrims',
      value: countLabel(pulse.scrims),
      onPress: () => router.push('/scrims'),
      a11y: `${pulse.scrims ?? 'Loading'} scrims in the next 24 hours`,
    },
    {
      key: 'recruit',
      icon: 'person-add',
      label: 'Recruit',
      value: countLabel(pulse.recruiting),
      onPress: () => router.push({ pathname: '/scrims', params: { tab: 'recruit' } }),
      a11y: `${pulse.recruiting ?? 'Loading'} teams recruiting`,
    },
    { key: 'clips', icon: 'play', label: 'Clips', value: null, onPress: () => router.push('/clips'), a11y: 'Clips' },
  ];
  return (
    <View style={[s.hud, { borderColor: d.hairline }]}>
      {items.map((it, i) => (
        <Pressable
          key={it.key}
          onPress={it.onPress}
          accessibilityRole="button"
          accessibilityLabel={it.a11y}
          style={({ pressed }) => [s.hudItem, i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: d.hairline }, pressed && { backgroundColor: d.surface.raised }]}
        >
          {it.value !== null ? (
            <RNText style={{ color: it.value === '0' ? t.colors.textMuted : t.colors.text, fontFamily: t.fonts.heading, fontSize: fontSize.xl, lineHeight: 26 }}>
              {it.value}
            </RNText>
          ) : (
            <Ionicons name={it.icon} size={22} color={d.primaryText} style={{ height: 26, textAlignVertical: 'center' }} />
          )}
          <Text variant="caption" numberOfLines={1} style={{ color: t.colors.textMuted }}>
            {it.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  rail: { gap: spacing.sm, paddingRight: spacing.lg, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, paddingHorizontal: spacing.md, minWidth: 44, justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  add: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  backdrop: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '75%' },
  hud: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, marginTop: spacing.md },
  hudItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.sm, minHeight: 60 },
});
