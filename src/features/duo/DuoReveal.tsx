import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Avatar, Button, Text } from '../../components/ui';
import { OpenInDiscordButton } from '../party/DiscordButton';
import { extractDiscordInvite } from '../party/discord';
import type { SquadInviteState } from '../party/useSquadInvites';
import { TrustStrip } from '../reputation/TrustStrip';
import type { Profile, SquadmateMatch } from '../../lib/types';
import { fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { useEntrance } from './motion';
import { matchReasons } from './queue';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 96;
const RING_R = 40;
const CIRC = 2 * Math.PI * RING_R;

/** Ring that fills to the match percentage. */
function MatchRing({ pct: raw, reduced, playKey }: { pct: number; reduced: boolean; playKey: number }) {
  const t = useTheme();
  const pct = Math.round(Math.max(0, Math.min(100, raw)));
  const target = CIRC * (1 - pct / 100);
  const off = useState(() => new Animated.Value(reduced ? target : CIRC))[0];
  useEffect(() => {
    if (reduced) {
      off.setValue(target);
      return;
    }
    off.setValue(CIRC);
    const a = Animated.timing(off, { toValue: target, duration: 1000, delay: 450, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    a.start();
    return () => a.stop();
  }, [off, target, reduced, playKey]);
  return (
    <View style={{ width: RING, height: RING }} accessible accessibilityLabel={`${pct}% match`}>
      <Svg width={RING} height={RING} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={t.colors.surfaceRaised} strokeWidth={8} fill="none" />
        <AnimatedCircle
          cx={RING / 2}
          cy={RING / 2}
          r={RING_R}
          stroke={t.colors.primary}
          strokeWidth={8}
          fill="none"
          strokeLinecap={t.shape.round ? 'round' : 'butt'}
          strokeDasharray={`${CIRC} ${CIRC}`}
          strokeDashoffset={off}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <RNText style={{ fontFamily: t.fonts.display, fontSize: 26, color: t.colors.text }}>{pct}%</RNText>
        <RNText style={{ fontFamily: t.fonts.bodyBold, fontSize: 10, letterSpacing: 1.5, color: t.colors.textMuted }}>MATCH</RNText>
      </View>
    </View>
  );
}

function Reason({ text, index, reduced, playKey }: { text: string; index: number; reduced: boolean; playKey: number }) {
  const t = useTheme();
  const v = useEntrance(playKey, { duration: 320, delay: 700 + index * 110, reduced });
  return (
    <Animated.View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
      }}
    >
      <Ionicons name="checkmark" size={16} color={t.dark ? t.colors.primary : t.colors.text} />
      <Text style={{ flexShrink: 1 }} numberOfLines={1}>
        {text}
      </Text>
    </Animated.View>
  );
}

/** "DUO FOUND": you + the matched player side by side, the match ring and why you were matched. */
export function DuoReveal({
  me,
  match,
  total,
  repeat,
  revealKey,
  gameName,
  onMessage,
  onSquadUp,
  squad,
  onProfile,
  onRescan,
  onBack,
  onSeeAll,
  hidden,
  reduced,
}: {
  me: Profile | null;
  match: SquadmateMatch;
  /** Players matching this scan (for "All N"). */
  total: number;
  /** This player was shown before, because nobody new matches right now. */
  repeat: boolean;
  revealKey: number;
  gameName: string;
  onMessage: () => void;
  /** Invite them to my party. */
  onSquadUp: () => void;
  squad?: SquadInviteState;
  onProfile: () => void;
  /** Not available? Search again; the next reveal is someone I haven't been shown, if anyone matches. */
  onRescan: () => void;
  onBack: () => void;
  onSeeAll: () => void;
  /** Covered by another view (the "All results" list): hide from screen readers. */
  hidden?: boolean;
  reduced: boolean;
}) {
  const t = useTheme();
  const c = t.colors;
  const s = useStyles();
  const first = useState(() => revealKey)[0];
  // Flash + "DUO FOUND" pop play once, when the reveal opens (every scan opens it afresh).
  const flash = useEntrance(first, { duration: 700, reduced });
  const pop = useEntrance(first, { duration: 560, reduced });
  const card = useEntrance(revealKey, { duration: 480, delay: revealKey === first ? 250 : 0, reduced });

  const name = match.profile.display_name || match.profile.username;
  const myName = me?.display_name || me?.username || 'You';
  const reasons = matchReasons(match, { gameName, myRegion: me?.region ?? null, me });

  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]}
      accessibilityViewIsModal={!hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={!!hidden}
    >
      {!reduced ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: c.primary, opacity: flash.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0], extrapolate: 'clamp' }) }]}
        />
      ) : null}
      <ScrollView contentContainerStyle={s.content}>
        <Animated.View
          style={{
            alignItems: 'center',
            opacity: pop.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
            transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
          }}
          accessibilityLiveRegion="polite"
        >
          <RNText style={s.banner} accessibilityRole="header">
            DUO FOUND
          </RNText>
          <Text variant="label">
            {gameName} · {total} {total === 1 ? 'match' : 'matches'}
          </Text>
          {repeat ? (
            <View style={[s.repeat, { backgroundColor: c.surfaceRaised }]}>
              <Ionicons name="time-outline" size={14} color={c.textMuted} />
              <Text variant="caption">{total === 1 ? 'Seen before: still the only match right now' : "Seen before: you've seen everyone who matches"}</Text>
            </View>
          ) : null}
        </Animated.View>

        <View style={s.slots}>
          <View style={[s.slot, { borderColor: c.border }]}>
            <Avatar uri={me?.avatar_url} name={myName} size={72} highlight backdrop={c.surface} />
            <RNText style={s.slotName} numberOfLines={1}>
              You
            </RNText>
            <Text variant="caption" numberOfLines={1}>
              @{me?.username ?? 'you'}
            </Text>
          </View>
          <RNText style={[s.plus, { color: t.dark ? c.primary : c.text }]} accessibilityElementsHidden>
            +
          </RNText>
          <Animated.View
            style={[
              s.slot,
              { borderColor: c.primary, borderWidth: 2 },
              {
                opacity: card.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
                transform: [
                  { translateX: card.interpolate({ inputRange: [0, 1], outputRange: [70, 0] }) },
                  { rotate: card.interpolate({ inputRange: [0, 1], outputRange: ['4deg', '0deg'] }) },
                ],
              },
            ]}
          >
            <Pressable onPress={onProfile} accessibilityRole="button" accessibilityLabel={`${name}. View profile`} style={s.slotPress}>
              <Avatar uri={match.profile.avatar_url} name={name} size={72} backdrop={c.surface} />
              <RNText style={s.slotName} numberOfLines={1}>
                {name}
              </RNText>
              <Text variant="caption" numberOfLines={1}>
                @{match.profile.username}
              </Text>
            </Pressable>
          </Animated.View>
        </View>

        <TrustStrip
          rank={match.game.rank}
          region={match.profile.region}
          languages={match.profile.languages}
          reputation={match.reputation}
          style={{ alignSelf: 'center', alignItems: 'center' }}
        />

        <View style={s.whyRow}>
          <MatchRing pct={match.match_score} reduced={reduced} playKey={revealKey} />
          <View style={{ flex: 1, gap: 7 }}>
            {reasons.map((r, i) => (
              <Reason key={`${revealKey}-${r}`} text={r} index={i} reduced={reduced} playKey={revealKey} />
            ))}
          </View>
        </View>

        <View style={s.actions}>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Message"
              icon="chatbubble-ellipses-outline"
              variant="secondary"
              onPress={onMessage}
              accessibilityLabel={`Message ${name}`}
              style={{ flex: 1 }}
            />
            <Button
              title={squad === 'sent' ? 'Invited' : t.words.squadUp}
              icon={squad === 'sent' ? 'checkmark' : 'flash'}
              variant={squad === 'sent' ? 'secondary' : 'primary'}
              loading={squad === 'sending'}
              disabled={squad === 'sent'}
              onPress={onSquadUp}
              accessibilityLabel={squad === 'sent' ? `Invited ${name} to your party` : `${t.words.squadUp} with ${name}: invite them to your party`}
              style={{ flex: 1 }}
            />
          </View>
          <OpenInDiscordButton url={extractDiscordInvite(match.profile.bio)} subject={name} />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Scan again"
              variant="secondary"
              icon="refresh"
              onPress={onRescan}
              accessibilityLabel="Scan again for a different player"
              style={{ flex: 1 }}
            />
            <Button title={total > 1 ? `All ${total}` : 'Profile'} variant="secondary" onPress={total > 1 ? onSeeAll : onProfile} style={{ flex: 1 }} />
          </View>
          <Button title="Back to lobby" variant="ghost" onPress={onBack} />
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    content: { padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.xl },
    banner: {
      fontFamily: t.fonts.display,
      fontSize: fontSize.moment,
      lineHeight: 48,
      color: t.dark ? t.colors.primary : t.colors.text,
      letterSpacing: 2,
      textAlign: 'center',
    },
    slots: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    slot: {
      flex: 1,
      minHeight: 190,
      borderRadius: t.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      backgroundColor: t.colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.md,
    },
    slotPress: { alignItems: 'center', gap: spacing.sm, alignSelf: 'stretch' },
    slotName: {
      fontFamily: t.fonts.heading,
      fontSize: 20,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing,
    },
    plus: { fontFamily: t.fonts.display, fontSize: 26 },
    repeat: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: t.radius.pill,
    },
    whyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
    actions: { gap: spacing.sm },
  }),
);
