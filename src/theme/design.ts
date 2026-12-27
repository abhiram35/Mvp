// Vinq design tokens: what sits on top of an AppTheme's raw colours. ONE layout for every theme;
// a theme changes colours, fonts and its `look` (corners, capitals, gradients, stage lights).
// Everything here is DERIVED from fields every theme already has (built-in or AI-generated), so a
// custom ThemeSpec never needs new fields. See docs/DESIGN_SYSTEM.md.
import type { AppTheme, ThemeLook } from './themes';

/** Legacy personality axes. Kept for type compatibility; they no longer change structure. */
export type CornerStyle = 'cut' | 'square' | 'soft';
export type HeaderStyle = 'tactical' | 'hud' | 'ink';
export type RuleStyle = 'tick' | 'dashed' | 'brush';
export type IndexStyle = 'slash' | 'bracket' | 'numero';

export interface DesignLanguage {
  corner: CornerStyle;
  header: HeaderStyle;
  rule: RuleStyle;
  index: IndexStyle;
  /** Height in px of the diagonal cut on the bottom edge of hero bands. 0 = straight edge. */
  heroAngle: number;
}

/**
 * What `useDesign().lang` always returns: soft corners, plain headers, no angled edges.
 * Code that still branches on `lang.corner === 'soft'` therefore gets the clean look everywhere.
 */
export const CLEAN_LANGUAGE: DesignLanguage = { corner: 'soft', header: 'ink', rule: 'tick', index: 'slash', heroAngle: 0 };

/** Colours of one tab bar tone. */
export interface TabBarTokens {
  bg: string;
  /** Top hairline colour ('transparent' on the video bar). */
  border: string;
  /** Selected tab icon + label (ink). */
  active: string;
  /** Unselected tab icon + label (muted, ≥ 4.5:1 on `bg`). */
  inactive: string;
}

export interface DesignTokens {
  /** Always CLEAN_LANGUAGE (see above). */
  lang: DesignLanguage;
  /** Shapes, light, gradients and capitals of the theme (see ThemeLook). */
  look: ThemeLook;
  /** Card / tile outline. */
  edge: string;
  /** Main fill: primary into its partner (the same colour twice = flat). */
  fill: [string, string];
  /** The theme's own raw personality (fonts/legacy). Never use it to change structure. */
  personality: DesignLanguage;
  /** Corner radii of the one layout. */
  radius: { card: number; button: number; control: number; sheet: number; pill: number };
  /** Tab bar colours: the normal bar and the solid dark bar that sits under full-screen video. */
  tabBar: TabBarTokens;
  tabBarVideo: TabBarTokens;
  /** Tonal ladder used instead of borders. `base` is the screen bg. */
  surface: { sunken: string; base: string; raised: string; high: string };
  /** Divider colour: quieter than `colors.border`. */
  hairline: string;
  /** The primary colour adjusted (if needed) to read as normal-size text on bg AND surface (≥ 4.5:1). */
  primaryText: string;
  /** Solid fill: primary washed into bg. Selected / unread rows, icon tiles. */
  primaryTint: string;
  /** Selected chip / segment: high-contrast pair (≥ 4.5:1 guaranteed by the theme rules). */
  selected: { bg: string; fg: string };
  /** Unselected chip fill + its text (text guaranteed ≥ 4.5:1 on it). */
  chip: { bg: string; fg: string };
  /** Segmented control track. */
  track: string;
  /** The primary nudged to read as small text on panel / hero bands (≥ 4.5:1). */
  primaryOnPanel: string;
  /** Hero band gradient (both stops keep onPanel ≥ 4.5:1). */
  hero: { from: string; to: string };
}

// ── Colour helpers (hex only; anything else passes through untouched) ───────
type RGB = [number, number, number];

function parse(hex: string): RGB | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: RGB): string {
  const h = (x: number) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

function lum([r, g, b]: RGB): number {
  const ch = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/** WCAG contrast of two hex colours (1 when either can't be parsed). */
export function contrast(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return 1;
  const la = lum(x);
  const lb = lum(y);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Mix two hex colours; t = 0 → a, 1 → b. */
export function mixHex(a: string, b: string, t: number): string {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return a;
  return toHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** `#RRGGBB` + alpha → rgba() string. */
export function alpha(hex: string, a: number): string {
  const c = parse(hex);
  if (!c) return hex;
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

/** Nudge `fg` toward white or black until it reaches `min` on every bg (smallest change wins). */
export function ensureContrast(fg: string, bgs: string[], min: number): string {
  const ok = (c: string) => bgs.every((b) => contrast(c, b) >= min);
  if (ok(fg)) return fg;
  let best: { i: number; c: string } | null = null;
  for (const target of ['#FFFFFF', '#000000']) {
    for (let i = 1; i <= 40; i++) {
      const c = mixHex(fg, target, i / 40);
      if (ok(c)) {
        if (!best || i < best.i) best = { i, c };
        break;
      }
    }
  }
  return best ? best.c : fg;
}

/** A gradient partner pulled towards `primary` until `ink` reads (≥ 4.5:1) across the whole fill. */
export function readablePartner(primary: string, partner: string, ink: string): string {
  for (let k = 0.45; k < 1; k += 0.1) {
    const c = mixHex(partner, primary, k);
    if (contrast(ink, c) >= 4.5) return c;
  }
  return primary;
}

// ── Personality ─────────────────────────────────────────────────────────────
/** A theme's design language: pinned on built-ins, derived from shape for custom themes. */
export function designLanguage(t: AppTheme): DesignLanguage {
  if (t.design) return t.design;
  const cut = t.shape.cut;
  if (cut > 0) return { corner: 'cut', header: 'tactical', rule: 'tick', index: 'slash', heroAngle: Math.min(24, cut + 8) };
  if (t.shape.round || t.radius.md >= 8) return { corner: 'soft', header: 'ink', rule: 'brush', index: 'numero', heroAngle: 0 };
  return { corner: 'square', header: 'hud', rule: 'dashed', index: 'bracket', heroAngle: 0 };
}

/** "/01", "[01]" or "No.01" for a section index. */
export function formatIndex(lang: DesignLanguage, index: number | string): string {
  const n = typeof index === 'number' ? String(index).padStart(2, '0') : index;
  if (lang.index === 'bracket') return `[${n}]`;
  if (lang.index === 'numero') return `No.${n}`;
  return `/${n}`;
}

// ── Tokens ──────────────────────────────────────────────────────────────────
const cache = new WeakMap<AppTheme, DesignTokens>();


function build(t: AppTheme): DesignTokens {
  const c = t.colors;
  const personality = designLanguage(t);
  const ink = t.dark ? '#000000' : c.text;
  const { look } = t;
  const hairline = mixHex(c.border, c.bg, 0.35);
  const videoBg = t.dark ? mixHex(c.bg, '#000000', 0.5) : '#0B0C0D';

  const primaryTint = mixHex(c.bg, c.primary, t.dark ? 0.16 : 0.1);
  // Also readable on the tint, which is used behind primary text for active filters / unread rows.
  const primaryText = ensureContrast(c.primary, [c.bg, c.surface, primaryTint], 4.5);

  // Chip: the raised tone when muted text still reads on it, else the plain surface.
  const chipBg = contrast(c.textMuted, c.surfaceRaised) >= 4.5 ? c.surfaceRaised : c.surface;

  // Selected chip / segment: the main colour; ink-on-paper when its label wouldn't read.
  const selected = contrast(c.onPrimary, c.primary) >= 4.5 ? { bg: c.primary, fg: c.onPrimary } : { bg: c.text, fg: ensureContrast(c.bg, [c.text], 4.5) };

  // Hero: the panel with a primary wash at the far corner, backed off until onPanel still reads.
  let wash = 0.22;
  let to = mixHex(c.panel, c.primary, wash);
  while (wash > 0 && contrast(c.onPanel, to) < 4.5) {
    wash -= 0.04;
    to = mixHex(c.panel, c.primary, Math.max(0, wash));
  }

  // Segmented track: the one raised surface (falls back to bg when muted text would not read on it).
  const track = c.surface;

  return {
    lang: CLEAN_LANGUAGE,
    look,
    edge: mixHex(c.border, c.surface, 0.35),
    fill: [c.primary, look.second],
    personality,
    radius: { card: look.card, button: look.button, control: Math.min(16, look.button), sheet: Math.max(16, look.card), pill: 999 },
    tabBar: { bg: c.bg, border: hairline, active: c.text, inactive: ensureContrast(c.textMuted, [c.bg], 4.5) },
    tabBarVideo: { bg: videoBg, border: 'transparent', active: '#F2EFE8', inactive: ensureContrast('#9A9890', [videoBg], 4.5) },
    surface: {
      sunken: mixHex(c.bg, ink, t.dark ? 0.35 : 0.035),
      base: c.bg,
      raised: c.surface,
      high: c.surfaceRaised,
    },
    hairline,
    primaryText,
    primaryTint,
    selected,
    chip: { bg: chipBg, fg: c.textMuted },
    track: contrast(c.textMuted, track) >= 4.5 ? track : c.bg,
    hero: { from: c.panel, to },
    primaryOnPanel: ensureContrast(c.primary, [c.panel, to], 4.5),
  };
}

/** Design tokens for a theme (cached per theme object, like makeStyles). */
export function designTokens(t: AppTheme): DesignTokens {
  let d = cache.get(t);
  if (!d) {
    d = build(t);
    cache.set(t, d);
  }
  return d;
}
