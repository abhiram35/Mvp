// Game Spaces UI: the game rail (switch spaces), the backdrop (the game's art, blurred into the
// background) and the quick-play bar (a bright tile per mode with its live count).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { memo, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text as RNText, View, type ScrollViewInstance } from 'react-native';
import { GradientFill } from '../../components/ui';
import type { Game } from '../../lib/types';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { tilePalette } from '../games/art';
import { useSteamArt } from '../games/steamArt';
import { PopIn } from '../../components/fx';
import { MODE_COLORS } from '../arcade/modes';
import { PressScale } from '../arcade/PressScale';
import { paintTile } from '../arcade/tiles';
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
/**
 * The space's art behind the top of Home: blurred, faded into the background. All games: the
 * theme's own glow. Light themes take only the game's colour: dark art under a light page looks
 * like dirt.
 */
export function SpaceBackdrop({ game, height }: { game: Game | undefined; height: number }) {
  const t = useTheme();
  const steam = useSteamArt(!t.dark || game?.logo_url ? null : game?.steam_appid);
  const url = game && t.dark ? (game.logo_url ?? steam.url) : null;
  const tint = game ? (gameAccent(game.id) ?? tilePalette(game.id).from) : t.colors.primary;
  return (
    <View style={[s.backdrop, { height }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {url ? (
        <Image
          source={url}
          style={[StyleSheet.absoluteFill, { opacity: 0.8 }]}
          contentFit="cover"
          blurRadius={14}
          transition={300}
          cachePolicy="memory-disk"
          onError={game?.logo_url ? undefined : steam.onError}
          accessible={false}
        />
      ) : null}
      {/* The game's colour washes in from the top corner (also the whole look when there's no art). */}
      <GradientFill from={tint} to={t.colors.bg} fromOpacity={t.dark ? 0.42 : 0.3} toOpacity={0} />
      <View style={s.fade}>
        <GradientFill from={t.colors.bg} to={t.colors.bg} fromOpacity={0} toOpacity={1} direction="vertical" />
      </View>
    </View>
  );
}

// ── HUD strip ───────────────────────────────────────────────────────────────
interface HudItem {
  key: keyof typeof MODE_COLORS;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string | null;
  onPress: () => void;
  a11y: string;
}

/**
 * The quick-play bar: one small bright tile per mode, each in its own fixed colour, with a live
 * count in the corner when something's on. Tapping opens that mode for this game.
 */
export function HudStrip({ pulse, gameId }: { pulse: Pulse; gameId: string | null }) {
  const t = useTheme();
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
    <View style={s.quick}>
      {items.map((it, i) => {
        const p = paintTile(t, MODE_COLORS[it.key]);
        const live = it.value !== null && it.value !== '0';
        return (
          <PopIn key={it.key} index={i} style={{ flex: 1 }}>
          <PressScale
            onPress={it.onPress}
            accessibilityRole="button"
            accessibilityLabel={it.a11y}
            style={[s.quickTile, { borderRadius: Math.min(16, t.look.card), borderColor: p.edge, backgroundColor: p.to }]}
          >
            {p.from !== p.to ? <GradientFill from={p.from} to={p.to} direction="vertical" /> : null}
            <Ionicons name={it.icon} size={22} color={p.icon} />
            <RNText style={[s.quickLabel, { color: p.ink, fontFamily: t.fonts.bodyBold }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {it.label}
            </RNText>
            {live ? (
              <View style={[s.quickCount, { backgroundColor: t.look.tiles === 'soft' ? t.colors.text : '#FFFFFF' }]}>
                <RNText style={{ color: t.look.tiles === 'soft' ? t.colors.bg : '#0D0D0D', fontFamily: t.fonts.bodyBold, fontSize: 11, lineHeight: 15 }}>{it.value}</RNText>
              </View>
            ) : null}
          </PressScale>
          </PopIn>
        );
      })}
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
  quick: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  quickTile: { height: 68, alignItems: 'center', justifyContent: 'center', gap: 4, overflow: 'hidden', borderWidth: 1 },
  quickLabel: { fontSize: 12, lineHeight: 17, paddingHorizontal: 2 },
  quickCount: { position: 'absolute', top: 5, right: 5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
});
