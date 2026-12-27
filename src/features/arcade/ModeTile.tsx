// Game-menu tiles for the Play hub: a bold fill, a big title, a live count and a large icon in
// the corner, like the mode select in a game. Colours come from paintTile (./tiles).
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import { GradientFill, type IconName } from '../../components/ui';
import { scriptTextStyle, useLanguage } from '../../lib/i18n';
import { alpha, useTheme } from '../../theme';
import { PressScale } from './PressScale';
import { paintTile } from './tiles';

export function ModeTile({
  title,
  subtitle,
  icon,
  color,
  color2,
  badge,
  height = 132,
  onPress,
  testID,
  accessibilityLabel,
  scene,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  color: string;
  /** Second colour for a two-colour fill (the hero tile). */
  color2?: string;
  /** Small pill at the top-left ("3 OPEN", "LIVE"). */
  badge?: string | null;
  height?: number;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
  /** Moving scene over the fill (the hero tile), instead of the big icon. */
  scene?: ReactNode;
  /** Extra content under the subtitle (the Duo tile's Start pill). Not touchable by itself. */
  children?: ReactNode;
}) {
  const t = useTheme();
  const lang = useLanguage();
  const p = paintTile(t, color, color2);
  const bold = t.look.tiles === 'bold';
  return (
    <PressScale
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, badge, subtitle].filter(Boolean).join('. ')}
      style={[
        s.tile,
        { minHeight: height, backgroundColor: p.to, borderColor: p.edge, borderRadius: t.look.card },
        bold && t.dark ? { boxShadow: `0 8px 22px ${alpha(color, 0.28)}` } : null,
      ]}
    >
      {p.from !== p.to ? <GradientFill from={p.from} to={p.to} direction="vertical" /> : null}
      {bold && color2 ? <GradientFill from={color2} to={color2} fromOpacity={0} toOpacity={0.45} direction="horizontal" /> : null}
      {scene ?? (bold ? (
        <>
          {/* Speed stripes across the top-right corner. */}
          <View style={[s.stripe, { right: -30, top: 14 }]} />
          <View style={[s.stripe, { right: -46, top: 34, opacity: 0.06 }]} />
          <Ionicons name={icon} size={Math.round(height * 0.78)} color={p.icon} style={[s.watermark, { opacity: p.iconOpacity }]} />
        </>
      ) : (
        <View style={[s.bubble, { top: 12, right: 12 }]}>
          <Ionicons name={icon} size={24} color={p.icon} />
        </View>
      ))}
      {badge ? (
        <View style={[s.badge, { backgroundColor: p.pill.bg }]}>
          <View style={[s.badgeDot, { backgroundColor: bold ? '#4ADE80' : t.colors.accent }]} />
          <RNText
            style={[s.badgeText, { color: p.pill.ink, fontFamily: t.fonts.bodyBold, textTransform: t.look.uppercase ? 'uppercase' : 'none' }, scriptTextStyle(lang, 11)]}
            numberOfLines={1}
          >
            {badge}
          </RNText>
        </View>
      ) : null}
      <View style={s.textBox}>
        <RNText
          style={[
            s.title,
            { color: p.ink, fontFamily: t.fonts.display, letterSpacing: t.look.tracking, textTransform: t.look.uppercase ? 'uppercase' : 'none' },
            scriptTextStyle(lang, 22),
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {title}
        </RNText>
        {subtitle ? (
          <RNText style={[s.subtitle, { color: p.sub, fontFamily: t.fonts.bodyMedium }, scriptTextStyle(lang, 13)]} numberOfLines={2}>
            {subtitle}
          </RNText>
        ) : null}
        {children}
      </View>
    </PressScale>
  );
}

const s = StyleSheet.create({
  tile: { overflow: 'hidden', justifyContent: 'flex-end', borderWidth: 1 },
  stripe: { position: 'absolute', width: 120, height: 10, backgroundColor: '#FFFFFF', opacity: 0.1, transform: [{ rotate: '-35deg' }] },
  watermark: { position: 'absolute', right: -14, bottom: -18, transform: [{ rotate: '-12deg' }] },
  bubble: { position: 'absolute', width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 12, left: 12, maxWidth: '88%', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, minHeight: 22, borderRadius: 11 },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 11, letterSpacing: 0.6, flexShrink: 1 },
  textBox: { padding: 14, paddingTop: 44, gap: 2 },
  title: { fontSize: 22, lineHeight: 29 },
  subtitle: { fontSize: 13, lineHeight: 18 },
});
