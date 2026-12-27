// How a mode tile is painted on each theme: deep gradients with white text ('bold'), or flat
// pastels with ink text ('soft', e.g. Sakura). Pure, so the contrast of every pair is tested.
import { contrast, ensureContrast, mixHex, type AppTheme } from '../../theme';

export interface TilePaint {
  /** Fill, top → bottom (the same colour twice = flat). */
  from: string;
  to: string;
  /** Big title. */
  ink: string;
  /** Small text. */
  sub: string;
  /** The big picture icon, and how strongly it's drawn. */
  icon: string;
  iconOpacity: number;
  edge: string;
  /** Count pill. */
  pill: { bg: string; ink: string };
  /** The main action pill inside a hero tile. */
  action: { bg: string; ink: string };
}

const DARK_INK = '#14143A';

/** `color2` makes it a two-colour hero tile (the space's colour into the theme's second colour). */
export function paintTile(t: AppTheme, color: string, color2?: string): TilePaint {
  if (t.look.tiles === 'soft') {
    const bg = mixHex(color, '#FFFFFF', color2 ? 0.8 : 0.86);
    return {
      from: bg,
      to: bg,
      ink: t.dark ? DARK_INK : t.colors.text,
      sub: t.dark ? DARK_INK : t.colors.textMuted,
      icon: ensureContrast(color, [bg], 3),
      iconOpacity: 1,
      edge: mixHex(color, '#FFFFFF', 0.66),
      pill: { bg: '#FFFFFF', ink: t.dark ? DARK_INK : t.colors.text },
      action: { bg: t.colors.primary, ink: t.colors.onPrimary },
    };
  }
  // Bright fills (a yellow or lime game) take dark ink and stay bright all the way down.
  if (color2 && contrast('#FFFFFF', color) < 2.4) {
    return {
      from: color,
      to: ensureContrast(color2, [DARK_INK], 4.6),
      ink: DARK_INK,
      sub: DARK_INK,
      icon: DARK_INK,
      iconOpacity: 0.16,
      edge: 'rgba(255,255,255,0.35)',
      pill: { bg: DARK_INK, ink: '#FFFFFF' },
      action: { bg: DARK_INK, ink: '#FFFFFF' },
    };
  }
  return {
    from: color2 ? color : mixHex(color, '#000000', 0.06),
    // The hero keeps its own hue (the second colour washes in from the right, see ModeTile).
    to: mixHex(color, '#000000', color2 ? 0.52 : 0.7),
    ink: '#FFFFFF',
    sub: 'rgba(255,255,255,0.92)',
    icon: '#FFFFFF',
    iconOpacity: 0.16,
    edge: 'rgba(255,255,255,0.18)',
    pill: { bg: 'rgba(0,0,0,0.42)', ink: '#FFFFFF' },
    action: { bg: '#FFFFFF', ink: '#111111' },
  };
}
