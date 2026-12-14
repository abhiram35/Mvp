import { HeaderHeightContext } from 'expo-router/react-navigation';
import { useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { spacing, useDesign, useTheme } from '../../theme';
import { displayLineHeight, Text } from './base';
import { AccentRule, Kicker } from './decor';
import { ScreenTexture } from './Texture';

export function Screen({
  children,
  scroll,
  padded = true,
  edges = ['top'],
  style,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  // undefined outside a navigator screen, 0 when the header is hidden.
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const inner = [padded && { paddingHorizontal: spacing.lg }, style];
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <ScreenTexture />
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
    </SafeAreaView>
  );
}

/**
 * Editorial screen header: optional kicker (with index number), a big display-font title, an
 * optional right-side action, subtitle, and the theme's accent rule.
 *  - Protocol: red slash bar + "/01" kicker, tight condensed capitals.
 *  - Defuse: "[01]" HUD index in gold, dashed rule with gold end blocks.
 *  - Ronin: red seal + quiet kicker, airy Mincho title, brush-stroke rule.
 */
export function ScreenHeader({
  title,
  right,
  subtitle,
  kicker,
  index,
  rule,
  size = 'lg',
}: {
  title: string;
  right?: ReactNode;
  subtitle?: string;
  /** Small tracked label above the title ("Live now", "Your crew"). */
  kicker?: string;
  /** Section number shown with the kicker ("/01", "[01]", "No.01"). */
  index?: number | string;
  /** Show the accent rule under the header. Defaults on for HUD and ink themes. */
  rule?: boolean;
  /** 'md' for stacked / secondary screens. */
  size?: 'md' | 'lg';
}) {
  const t = useTheme();
  const d = useDesign();
  const titleSize = size === 'md' ? 32 : d.lang.header === 'ink' ? 36 : 44;
  const showRule = rule ?? d.lang.header !== 'tactical';
  return (
    <View style={{ paddingTop: spacing.lg, paddingBottom: spacing.md, gap: spacing.xs }}>
      {kicker || index != null ? <Kicker index={index}>{kicker}</Kicker> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={{
            flexShrink: 1,
            fontFamily: t.fonts.display,
            fontSize: titleSize,
            lineHeight: displayLineHeight(t, titleSize),
            color: t.colors.text,
            letterSpacing: t.shape.headingUppercase ? Math.min(t.shape.headingLetterSpacing, 1) : t.shape.headingLetterSpacing,
            textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
          }}
        >
          {title}
        </Text>
        {right}
      </View>
      {subtitle ? <Text variant="label">{subtitle}</Text> : null}
      {showRule ? <AccentRule style={{ marginTop: spacing.sm }} /> : null}
    </View>
  );
}

