// GG design system entry point.
//
// Theme-dependent values (colours, fonts, radius, shape, words) come from the
// ACTIVE theme — read them with useTheme() or makeStyles(). Spacing and font
// sizes are shared by every theme and can be imported directly.

export { ThemeProvider, TintProvider, makeStyles, makeThemedStyles, useCustomThemes, useTheme, useThemeSwitcher } from './ThemeProvider';
export { fillAndLabel, tintTheme, tintedTheme } from './tint';
export { takeReplaced } from './start';
export {
  THEMES,
  THEME_ORDER,
  DEFAULT_THEME,
  isBuiltInThemeId,
  isCustomThemeId,
  type AppTheme,
  type BuiltInThemeId,
  type PanelStyle,
  type TextureId,
  type ThemeId,
  type ThemeLook,
} from './themes';
export {
  alpha,
  CLEAN_LANGUAGE,
  contrast,
  designLanguage,
  designTokens,
  ensureContrast,
  formatIndex,
  mixHex,
  type CornerStyle,
  type DesignLanguage,
  type DesignTokens,
  type HeaderStyle,
  type IndexStyle,
  type RuleStyle,
  type TabBarTokens,
} from './design';
export { useDesign } from './ThemeProvider';
export { customRowId, customThemeId, specToAppTheme, validateSpec, SPEC_LIMITS, type ThemeSpec } from './custom';

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  /** Horizontal screen padding: the same 16 every screen and list row uses, so edges line up. */
  gutter: 16,
  /** Gap between major page sections. */
  section: 40,
} as const;

export const fontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 22,
  /** Page titles (ScreenHeader). */
  title: 26,
  /** Detail titles: a post, lobby or tournament at the top of its own screen. */
  xxl: 28,
  /** Big numbers: match %, level. */
  hero: 32,
  /** One-off celebration moments ("DUO FOUND"). */
  moment: 44,
} as const;
