import { DEFAULT_THEME, isBuiltInThemeId, isCustomThemeId, type ThemeId } from './themes';

/** The latest big redesign. Changing this name moves everyone to the default theme once more. */
export const LOOK = 'arena';

/**
 * Which theme to start with. `saved` is the player's saved choice, `look` the last redesign this
 * phone has seen. The first start after a redesign shows it to everyone once (`moved`), whatever
 * built-in theme was saved before; a theme the player made themselves is kept. From then on their
 * choice stays.
 */
export function startingTheme(saved: string | null, look: string | null): { id: ThemeId; moved: boolean } {
  const known = saved !== null && (isBuiltInThemeId(saved) || isCustomThemeId(saved)) ? (saved as ThemeId) : null;
  if (look !== LOOK) return { id: known && isCustomThemeId(known) ? known : DEFAULT_THEME, moved: true };
  return { id: known ?? DEFAULT_THEME, moved: false };
}
