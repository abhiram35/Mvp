import { DEFAULT_THEME, isBuiltInThemeId, isCustomThemeId, type ThemeId } from './themes';

/** The latest big redesign. Changing this name moves everyone to the default theme once more. */
export const LOOK = 'arena';

/**
 * Which theme to start with. `saved` is the player's saved choice, `look` the last redesign this
 * phone has seen. The first start after a redesign shows it to everyone once (`moved`), whatever
 * built-in theme was saved before; a theme the player made themselves is kept. From then on their
 * choice stays. `replaced`: they had picked another theme, so tell them where it went.
 */
export function startingTheme(saved: string | null, look: string | null): { id: ThemeId; moved: boolean; replaced: boolean } {
  const known = saved !== null && (isBuiltInThemeId(saved) || isCustomThemeId(saved)) ? (saved as ThemeId) : null;
  if (look === LOOK) return { id: known ?? DEFAULT_THEME, moved: false, replaced: false };
  const id = known && isCustomThemeId(known) ? known : DEFAULT_THEME;
  return { id, moved: true, replaced: known !== null && known !== id };
}

let replaced = false;

/** ThemeProvider calls this when the theme a player had picked gave way to the new look. */
export function markReplaced(): void {
  replaced = true;
}

/** True once after that: the tabs then say so, with the way back. */
export function takeReplaced(): boolean {
  const was = replaced;
  replaced = false;
  return was;
}
