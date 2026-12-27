// Lowest layer of the Vinq UI kit: themed text. Everything else in src/components/ui builds on
// it. Import from '../../components/ui', not this file.
//
// Titles and headings follow the theme's look (capitals and tracking); kickers are small muted
// capitals. Anything a player wrote (names, post titles) must stay as typed: use `asTyped`.
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { scriptTextStyle, useLanguage } from '../../lib/i18n';
import { fontSize, useTheme, type AppTheme } from '../../theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

// ── Text ────────────────────────────────────────────────────────────────────
/**
 * display  – huge moment titles (ACE, 1v3 retake)
 * title    – screen titles (28 bold)
 * heading  – section titles, card titles (20 bold)
 * body     – normal text (16)
 * strong   – emphasised body text
 * label    – form labels, secondary info (14, muted)
 * caption  – timestamps, hints (12)
 * kicker   – small section label above a title: 12, uppercase, letter-spaced, muted ink
 */
export type TextVariant = 'display' | 'title' | 'heading' | 'body' | 'strong' | 'label' | 'caption' | 'kicker';

/** Line height for big titles in the theme's display font. */
export function displayLineHeight(_t: AppTheme, size: number): number {
  return Math.round(size * 1.25);
}

export function textStyle(t: AppTheme, variant: TextVariant): TextStyle {
  const heading = (size: number, family: string): TextStyle => ({
    fontFamily: family,
    fontSize: size,
    lineHeight: Math.round(size * 1.25),
    color: t.colors.text,
    letterSpacing: t.look.tracking,
    textTransform: t.look.uppercase ? 'uppercase' : 'none',
  });
  switch (variant) {
    case 'display':
      return { ...heading(fontSize.moment, t.fonts.display), lineHeight: Math.round(fontSize.moment * 1.2) };
    case 'title':
      return heading(fontSize.xxl, t.fonts.heading);
    case 'heading':
      return heading(20, t.fonts.heading);
    case 'body':
      return { fontFamily: t.fonts.body, fontSize: fontSize.md, color: t.colors.text, lineHeight: 22 };
    case 'strong':
      return { fontFamily: t.fonts.bodyBold, fontSize: fontSize.md, color: t.colors.text, lineHeight: 22 };
    case 'label':
      return { fontFamily: t.fonts.bodyMedium, fontSize: fontSize.sm, color: t.colors.textMuted };
    case 'caption':
      return { fontFamily: t.fonts.body, fontSize: fontSize.xs, color: t.colors.textFaint };
    case 'kicker':
      return {
        fontFamily: t.fonts.bodyBold,
        fontSize: fontSize.xs,
        lineHeight: 16,
        color: t.colors.textMuted,
        letterSpacing: 0.8,
        textTransform: 'uppercase',
      };
  }
}

export function Text({
  variant = 'body',
  muted,
  asTyped,
  style,
  ...rest
}: TextProps & {
  variant?: TextVariant;
  muted?: boolean;
  /** Something a player wrote (a name, a post title): never turned into capitals by the theme. */
  asTyped?: boolean;
}) {
  const t = useTheme();
  const lang = useLanguage();
  const base = textStyle(t, variant);
  const flat = StyleSheet.flatten(style) ?? {};
  // Hindi: no letter-spacing or capitals, and a line height tall enough for the matras
  // (a caller's own taller line height wins).
  const size = (typeof flat.fontSize === 'number' ? flat.fontSize : base.fontSize) ?? fontSize.md;
  const script = scriptTextStyle(lang, size);
  if (script.lineHeight !== undefined && typeof flat.lineHeight === 'number') script.lineHeight = Math.max(script.lineHeight, flat.lineHeight);
  return <RNText style={[base, muted && { color: t.colors.textMuted }, style, asTyped && { textTransform: 'none' }, script]} {...rest} />;
}

// ── Retired decoration ──────────────────────────────────────────────────────
// The clean language has no notches or corner markers. The exports stay so existing imports
// keep compiling; they render nothing.

/** @deprecated Renders nothing (the clean language has no cut corners). */
export function Notch(_props: { corner: 'topRight' | 'bottomLeft' | 'topLeft' | 'bottomRight'; color: string; size?: number }) {
  return null;
}

/** @deprecated Renders nothing. */
export function CornerMark(_props: { color: string; size?: number; corner?: 'topLeft' | 'topRight' }) {
  return null;
}
