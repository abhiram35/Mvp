import type { AppTheme } from '../../theme';

/**
 * Retired: the clean ("Night") language has no corner brackets or frames on media panels.
 * The export stays so existing imports compile; it renders nothing.
 * @deprecated
 */
export function PanelFrame(_props: { theme?: AppTheme } = {}) {
  return null;
}
