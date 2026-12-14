import type { AppTheme } from '../../theme';

/**
 * Retired: the clean ("Night") language has no grain or background textures. The export stays
 * so existing imports compile; it renders nothing. (A theme's `texture` field is ignored.)
 * @deprecated
 */
export function ScreenTexture(_props: { theme?: AppTheme; opacity?: number }) {
  return null;
}
