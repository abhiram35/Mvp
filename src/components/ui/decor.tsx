// Small shared pieces: gradients (media scrims), icon tiles, kickers and count badges.
// The clean ("Night") language has no accent rules, angled edges or hero decoration: those
// exports remain so imports compile, but render nothing. Import from '../../components/ui'.
import { Ionicons } from '@expo/vector-icons';
import { useId } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { fontSize, useDesign, useTheme } from '../../theme';
import { Text, type IconName } from './base';

// ── GradientFill ────────────────────────────────────────────────────────────
/**
 * Absolute-fill linear gradient behind content (put it FIRST inside a relatively positioned
 * container with overflow hidden). Use it for scrims over media, not as decoration.
 * Never takes touches; hidden from screen readers.
 */
export function GradientFill({
  from,
  to,
  direction = 'diagonal',
  fromOpacity = 1,
  toOpacity = 1,
  style,
}: {
  from: string;
  to: string;
  direction?: 'vertical' | 'horizontal' | 'diagonal';
  fromOpacity?: number;
  toOpacity?: number;
  style?: StyleProp<ViewStyle>;
}) {
  // Pattern / gradient ids are document-global on web and must be plain identifiers.
  const id = `vg${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const x2 = direction === 'vertical' ? '0' : '1';
  const y2 = direction === 'horizontal' ? '0' : '1';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>
            <Stop offset="0" stopColor={from} stopOpacity={fromOpacity} />
            <Stop offset="1" stopColor={to} stopOpacity={toOpacity} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

// ── Retired decoration ──────────────────────────────────────────────────────
/** @deprecated Renders nothing (the clean language has no accent rules). Use a hairline `Divider`. */
export function AccentRule(_props: { style?: StyleProp<ViewStyle> }) {
  return null;
}

/** @deprecated Renders nothing (the clean language has no angled hero edges). */
export function AngledEdge(_props: { color: string; height?: number; side?: 'left' | 'right' }) {
  return null;
}

// ── GlyphTile ───────────────────────────────────────────────────────────────
type GlyphTone = 'muted' | 'primary' | 'accent' | 'danger';
/**
 * A tonal round icon tile (rows, empty states). No SVG, list-safe.
 */
export function GlyphTile({ icon, size = 40, tone = 'muted', active }: { icon: IconName; size?: number; tone?: GlyphTone; active?: boolean }) {
  const t = useTheme();
  const d = useDesign();
  const fg =
    tone === 'primary' ? d.primaryText : tone === 'accent' ? t.colors.accent : tone === 'danger' ? t.colors.danger : active ? d.primaryText : t.colors.textMuted;
  const bg = tone === 'primary' || active ? d.primaryTint : d.chip.bg;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Ionicons name={icon} size={Math.round(size * 0.48)} color={fg} />
    </View>
  );
}

// ── Kicker ──────────────────────────────────────────────────────────────────
/**
 * Small uppercase letter-spaced label above a title, in muted ink (12px). No mark, no index:
 * `index` is accepted for old call sites and ignored. Hindi drops the capitals and tracking.
 */
export function Kicker({
  children,
  tone = 'muted',
  style,
}: {
  children?: string;
  /** Accepted for old call sites and ignored. */
  index?: number | string;
  /** 'muted' (default) keeps it quiet; 'primary' uses the readable accent; 'onPanel' sits on a dark panel. */
  tone?: 'primary' | 'muted' | 'onPanel';
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const d = useDesign();
  if (!children) return null;
  const color = tone === 'onPanel' ? t.colors.onPanel : tone === 'primary' ? d.primaryText : t.colors.textMuted;
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>
      <Text variant="kicker" style={{ color, flexShrink: 1 }} numberOfLines={1}>
        {children}
      </Text>
    </View>
  );
}

// ── Badge ───────────────────────────────────────────────────────────────────
/**
 * Count badge (unread messages, requests). Renders nothing for 0. `neutral` uses the selected
 * ink pair; `inverse` flips it (for a badge sitting on a selected segment).
 */
export function Badge({ count, max = 99, tone = 'primary', style }: { count: number; max?: number; tone?: 'primary' | 'neutral' | 'inverse'; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const d = useDesign();
  if (!count || count < 0) return null;
  const bg = tone === 'primary' ? t.colors.primary : tone === 'inverse' ? d.selected.fg : d.selected.bg;
  const fg = tone === 'primary' ? t.colors.onPrimary : tone === 'inverse' ? d.selected.bg : d.selected.fg;
  return (
    <View
      style={[
        {
          minWidth: 22,
          height: 22,
          paddingHorizontal: 6,
          borderRadius: 11,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Text style={{ color: fg, fontFamily: t.fonts.bodyBold, fontSize: fontSize.xs, lineHeight: 16 }}>{count > max ? `${max}+` : String(count)}</Text>
    </View>
  );
}

/** Small accent dot (live, unread, ready). `size` defaults to 8. */
export function Dot({ color, size = 8, style }: { color?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? t.colors.primary }, style]} />;
}
