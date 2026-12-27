// SegmentedControl: switch between 2-4 views of the same screen ("Practice | Tournaments",
// "Friends | Requests | Sent", "Hot | New | Unanswered").
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text as RNText, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../../features/duo/motion';
import { scriptTextStyle, useLanguage } from '../../lib/i18n';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { Badge } from './decor';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Count shown after the label (e.g. pending requests). 0 / undefined hides it. */
  badge?: number;
  /** Screen reader label; defaults to the label plus the badge count. */
  accessibilityLabel?: string;
}

/** Light ink / muted ink for controls that sit on a dark video or photo. */
const ON_MEDIA = { active: '#F2EFE8', inactive: 'rgba(242,239,232,0.7)' } as const;

/**
 * Tabs for one screen.
 *  - `underline` (default, the Night look): text labels, selected = bold ink with a 2px accent
 *    underline, unselected = medium muted ink; a hairline runs under the row.
 *  - `pill`: a raised track with a sliding ink-on-paper thumb.
 * The slide respects Reduce Motion. Every segment is at least 44pt tall.
 * `fit` makes the segments hug their labels and centres them (feed switchers), and lets them scroll
 * sideways when they are wider than the phone; `tone="onMedia"`
 * uses light ink and no hairline for a control floating over video.
 */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  variant = 'underline',
  fit,
  tone = 'default',
  accessibilityLabel,
  style,
}: {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  variant?: 'pill' | 'underline';
  fit?: boolean;
  tone?: 'default' | 'onMedia';
  /** Describes the whole control for screen readers (e.g. "Scrims view"). */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const d = useDesign();
  const lang = useLanguage();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const [pos] = useState(() => new Animated.Value(index));
  const first = useRef(true);

  useEffect(() => {
    if (first.current || reduced) {
      first.current = false;
      pos.setValue(index);
      return;
    }
    const anim = Animated.timing(pos, { toValue: index, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [index, reduced, pos]);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const n = Math.max(1, options.length);
  const pill = variant === 'pill';
  const onMedia = tone === 'onMedia';
  const pad = pill ? 3 : 0;
  const slide = !fit;
  const segW = width > 0 ? (width - pad * 2) / n : 0;
  const translateX = pos.interpolate({ inputRange: [0, Math.max(1, n - 1)], outputRange: [0, segW * Math.max(1, n - 1)] });
  const labelPx = pill ? fontSize.sm : fontSize.md;

  const segments = options.map((o) => {
    const active = o.value === value;
    const color = pill
      ? active
        ? d.selected.fg
        : t.colors.textMuted
      : onMedia
        ? active
          ? ON_MEDIA.active
          : ON_MEDIA.inactive
        : active
          ? t.colors.text
          : t.colors.textMuted;
    return (
      <Pressable
        key={o.value}
        accessibilityRole="tab"
        accessibilityLabel={o.accessibilityLabel ?? (o.badge ? `${o.label}, ${o.badge}` : o.label)}
        accessibilityState={{ selected: active }}
        onPress={() => onChange(o.value)}
        style={({ pressed }) => [
          // A row: justifyContent places the label sideways (centred under the sliding bar), alignItems vertically.
          { minHeight: pill ? 40 : 48, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: spacing.xs },
          !fit && { flex: 1 },
          pill ? { paddingHorizontal: spacing.sm } : { paddingBottom: spacing.sm + 2, paddingHorizontal: fit ? 2 : 0 },
          pressed && !active && { opacity: 0.7 },
        ]}
        // Pill segments are 40 tall inside a 3px track: the slop brings the target to 46.
        hitSlop={pill ? { top: 3, bottom: 3 } : undefined}
      >
        <RNText
          numberOfLines={1}
          style={[
            {
              color,
              fontFamily: active ? t.fonts.bodyBold : t.fonts.bodyMedium,
              fontSize: labelPx,
              lineHeight: Math.round(labelPx * 1.3),
              flexShrink: 1,
            },
            scriptTextStyle(lang, labelPx),
          ]}
        >
          {o.label}
        </RNText>
        {o.badge ? <Badge count={o.badge} tone={pill && active ? 'inverse' : 'primary'} /> : null}
        {fit && active && !pill ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, borderRadius: 1, backgroundColor: t.colors.primary }} />
        ) : null}
      </Pressable>
    );
  });

  return (
    <View
      onLayout={onLayout}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        { flexDirection: 'row', position: 'relative' },
        pill
          ? { backgroundColor: d.track, padding: pad, borderRadius: d.radius.pill }
          : !onMedia && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: d.hairline },
        style,
      ]}
    >
      {slide && segW > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            { position: 'absolute', left: pad, width: segW, transform: [{ translateX }] },
            pill
              ? { top: pad, bottom: pad, backgroundColor: d.selected.bg, borderRadius: d.radius.pill }
              : { bottom: -StyleSheet.hairlineWidth, height: 2, borderRadius: 1, backgroundColor: t.colors.primary, marginHorizontal: spacing.lg, width: Math.max(0, segW - spacing.lg * 2) },
          ]}
        />
      ) : null}
      {fit ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: options.length > 3 ? spacing.lg : spacing.xl }}
        >
          {segments}
        </ScrollView>
      ) : (
        segments
      )}
    </View>
  );
}
