import { Ionicons } from '@expo/vector-icons';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { scriptTextStyle, useLanguage } from '../../lib/i18n';
import { fontSize, spacing, useTheme } from '../../theme';
import { Text, type IconName } from './base';
import { Badge } from './decor';
import { StageLights } from './StageLights';
import { AmbientFx } from '../fx/Ambient';

export function Screen({
  children,
  scroll,
  padded = true,
  edges = ['top'],
  style,
  fx,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
  /** Main screens: the theme's effect passes over the content ('rifle': the screen shows the rifle itself). */
  fx?: boolean | 'rifle';
}) {
  const t = useTheme();
  // undefined outside a navigator screen, 0 when the header is hidden.
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const inner = [padded && { paddingHorizontal: spacing.gutter }, style];
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <StageLights offset={headerHeight} />
      {scroll ? (
        // Android is edge-to-edge (the window no longer resizes for the keyboard), so pad on
        // both platforms; under a navigator header, offset by its height.
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
          <ScrollView contentContainerStyle={[inner, { paddingBottom: spacing.xxl }]} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <View style={[{ flex: 1 }, inner]}>{children}</View>
      )}
      {fx ? <AmbientFx rifle={fx === 'rifle'} /> : null}
    </SafeAreaView>
  );
}

/**
 * A 44x44 icon button for the right side of a ScreenHeader (search, settings, bell...).
 * Transparent, stroke icon in ink; `badge` shows a small count.
 */
export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  badge,
  color,
  testID,
}: {
  icon: IconName;
  onPress: () => void;
  /** Required: icon-only buttons need a name for screen readers. */
  accessibilityLabel: string;
  badge?: number;
  /** Icon colour. Defaults to the theme ink. */
  color?: string;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={24} color={color ?? t.colors.text} />
      {badge ? <Badge count={badge} style={{ position: 'absolute', top: 2, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4 }} /> : null}
    </Pressable>
  );
}

/**
 * Screen header: a big title in the theme's heading style (left aligned), generous top padding, optional right-side element (use `IconButton`s, 44x44) and a muted subtitle.
 * `kicker` adds a small muted label above the title. `index` and `rule` are accepted for old
 * call sites and ignored.
 */
export function ScreenHeader({
  title,
  right,
  subtitle,
  size = 'lg',
}: {
  title: string;
  right?: ReactNode;
  subtitle?: string;
  /** Ignored: headers no longer show a kicker label above the title. */
  kicker?: string;
  /** Ignored (no section numbers). */
  index?: number | string;
  /** Ignored (no accent rule). */
  rule?: boolean;
  /** 'md' (22) for stacked / secondary screens; 'lg' is 26. */
  size?: 'md' | 'lg';
}) {
  const t = useTheme();
  const lang = useLanguage();
  const titleSize = size === 'md' ? fontSize.xl : fontSize.title;
  return (
    <View style={{ paddingTop: spacing.lg, paddingBottom: spacing.md, gap: spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[
            {
              flexShrink: 1,
              fontFamily: t.fonts.heading,
              fontSize: titleSize,
              lineHeight: Math.round(titleSize * 1.25),
              color: t.colors.text,
              letterSpacing: t.look.tracking,
              // Usernames stay as typed.
              textTransform: t.look.uppercase && !title.startsWith('@') ? 'uppercase' : 'none',
            },
            scriptTextStyle(lang, titleSize),
          ]}
        >
          {title}
        </Text>
        {right}
      </View>
      {subtitle ? <Text variant="label">{subtitle}</Text> : null}
    </View>
  );
}
