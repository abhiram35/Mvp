// The drawings behind the theme effects: a rifle, a neon controller sign, cherry blossom and a
// blade slash. Our own simple shapes, each in its own box, sized by width.
import { memo, useId } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

const plain = (id: string) => id.replace(/[^a-zA-Z0-9]/g, '');

// ── Rifle (240 × 84, muzzle at 238,36, facing right) ────────────────────────
export const RIFLE = { w: 240, h: 84, muzzle: { x: 238, y: 36 }, port: { x: 108, y: 30 } } as const;

export const Rifle = memo(function Rifle({ width, color }: { width: number; color: string }) {
  return (
    <Svg width={width} height={(width * RIFLE.h) / RIFLE.w} viewBox="0 0 240 84">
      <G fill={color}>
        <Path fillRule="evenodd" d="M2 30 L10 25 H40 L58 29 V45 L44 46 L34 58 H8 L2 54 Z M12 33 L10 49 H29 L38 38 V34 Z" />
        <Path d="M56 26 H134 V46 H122 L118 49 H98 L95 46 H56 Z" />
        <Path d="M64 21.5 H150 V25 H64 Z" />
        <Path d="M66 46 H83 L78 70 Q77 73 74 73 H64 Q61 73 61.5 70 Z" />
        <Path d="M83 46 H97 V55 Q97 58 94 58 H84 L85 54.5 H92 Q93.5 54.5 93.5 53 V46 Z" />
        <Path d="M88 46 q3 4 -0.5 8 l-2 -0.6 q2 -4 0 -7.4 z" />
        <Path d="M100 48 H118 Q120 62 127 74 L110 80 Q102 66 100 48 Z" />
        <Path fillRule="evenodd" d="M136 27 H188 L192 31 V41 L188 45 H136 Z M142 33 V38 H152 V33 Z M157 33 V38 H167 V33 Z M172 33 V38 H182 V33 Z" />
        <Path d="M192 33.5 H220 V38.5 H192 Z" />
        <Path fillRule="evenodd" d="M220 31 H238 V41 H220 Z M224 33.5 V38.5 H227 V33.5 Z M230.5 33.5 V38.5 H233.5 V33.5 Z" />
        <Path d="M176 17 H181 L184 26 H172 Z" />
        <Path fillRule="evenodd" d="M84 5 H116 Q120 5 120 9 V15 Q120 19 116 19 H84 Q80 19 80 15 V9 Q80 5 84 5 Z M110 8.5 Q107 12 110 15.5 H115 Q117 12 115 8.5 Z" />
        <Path d="M88 18 H112 V22 H88 Z" />
      </G>
    </Svg>
  );
});

/** A star of fire at the muzzle (box 60 × 60, centred on the barrel's end). */
export const MuzzleFlash = memo(function MuzzleFlash({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="-30 -30 60 60">
      <Path d="M29 0 L9 4 L18 15 L5 9 L1 21 L-3 8 L-13 11 L-7 2 L-15 0 L-7 -2 L-13 -11 L-3 -8 L1 -21 L5 -9 L18 -15 L9 -4 Z" fill="#FF9A2E" opacity={0.95} />
      <Path d="M20 0 L6 3 L10 9 L2 5 L-1 12 L-3 4 L-9 0 L-3 -4 L-1 -12 L2 -5 L10 -9 L6 -3 Z" fill="#FFF3C4" />
    </Svg>
  );
});

/** A streak of light with its bright head on the right. */
export const Streak = memo(function Streak({ width, height, color, head = '#FFFFFF' }: { width: number; height: number; color: string; head?: string }) {
  const id = plain(useId());
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={`k${id}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={color} stopOpacity={0} />
          <Stop offset="0.7" stopColor={color} stopOpacity={0.9} />
          <Stop offset="1" stopColor={head} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Path d={`M0 ${height / 2} L${width - height / 2} 0 A${height / 2} ${height / 2} 0 0 1 ${width - height / 2} ${height} Z`} fill={`url(#k${id})`} />
    </Svg>
  );
});

/** A soft ball of smoke. */
export const Puff = memo(function Puff({ size, color }: { size: number; color: string }) {
  const id = plain(useId());
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={`p${id}`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={0.75} />
          <Stop offset="0.45" stopColor={color} stopOpacity={0.35} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#p${id})`} />
    </Svg>
  );
});

// ── Neon controller sign (96 × 64) ──────────────────────────────────────────
const PAD = 'M29 13 H67 C80 13 88 25 90.5 42 C92 53 82.5 57 76.5 49.5 L70 41 H26 L19.5 49.5 C13.5 57 4 53 5.5 42 C8 25 16 13 29 13 Z';
const CROSS = 'M23 27 H35 M29 21 V33';
const BUTTONS = [
  { x: 67, y: 20.5, glow: '#2BF5A0', core: '#D5FFEC' },
  { x: 73.5, y: 27, glow: '#FF4F7A', core: '#FFD5DF' },
  { x: 67, y: 33.5, glow: '#38D9FF', core: '#CFF6FF' },
  { x: 60.5, y: 27, glow: '#FFC93D', core: '#FFF1C9' },
] as const;

/** `part`: the soft light around the tubes, or the bright tubes themselves (they animate apart). */
export const NeonPad = memo(function NeonPad({ width, from, to, part }: { width: number; from: string; to: string; part: 'glow' | 'tubes' }) {
  const id = plain(useId());
  const glow = part === 'glow';
  return (
    <Svg width={width} height={(width * 64) / 96} viewBox="0 0 96 64">
      <Defs>
        <LinearGradient id={`n${id}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={from} />
          <Stop offset="1" stopColor={to} />
        </LinearGradient>
      </Defs>
      <G fill="none" strokeLinejoin="round" strokeLinecap="round">
        {glow ? (
          <>
            <Path d={PAD} stroke={`url(#n${id})`} strokeWidth={9} strokeOpacity={0.2} />
            <Path d={PAD} stroke={`url(#n${id})`} strokeWidth={5} strokeOpacity={0.45} />
            <Path d={CROSS} stroke="#38D9FF" strokeWidth={7} strokeOpacity={0.28} />
            {BUTTONS.map((b) => (
              <Circle key={b.glow} cx={b.x} cy={b.y} r={2.4} stroke={b.glow} strokeWidth={5} strokeOpacity={0.36} />
            ))}
          </>
        ) : (
          <>
            <Path d={PAD} stroke="#FFEFFF" strokeWidth={1.9} />
            <Path d={CROSS} stroke="#CFF6FF" strokeWidth={2.2} />
            {BUTTONS.map((b) => (
              <Circle key={b.core} cx={b.x} cy={b.y} r={2.4} stroke={b.core} strokeWidth={1.6} />
            ))}
          </>
        )}
      </G>
    </Svg>
  );
});

// ── Cherry blossom ──────────────────────────────────────────────────────────
const PETAL = 'M0 0 C-7 -3.5 -9.5 -11 -5.2 -18.5 L0 -15.5 L5.2 -18.5 C9.5 -11 7 -3.5 0 0 Z';
const FIFTHS = [0, 72, 144, 216, 288] as const;

/** One open flower, `size` across. */
export const Flower = memo(function Flower({ size }: { size: number }) {
  const id = plain(useId());
  return (
    <Svg width={size} height={size} viewBox="-20 -20 40 40">
      <Defs>
        <RadialGradient id={`f${id}`} cx="50%" cy="95%" r="95%">
          <Stop offset="0" stopColor="#FF8FB8" />
          <Stop offset="0.45" stopColor="#FFC4D9" />
          <Stop offset="1" stopColor="#FFE3ED" />
        </RadialGradient>
      </Defs>
      {FIFTHS.map((a) => (
        <Path key={a} d={PETAL} fill={`url(#f${id})`} stroke="#F79BBD" strokeWidth={0.5} transform={`rotate(${a})`} />
      ))}
      {FIFTHS.map((a) => (
        <Path key={`s${a}`} d="M0 0 V-6" stroke="#D6336C" strokeWidth={0.8} strokeLinecap="round" transform={`rotate(${a})`} />
      ))}
      <Circle cx={0} cy={0} r={1.7} fill="#FFD76A" />
    </Svg>
  );
});

/** One loose petal, `size` tall. */
export const Petal = memo(function Petal({ size, color = '#FFA9C6' }: { size: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="-10 -19 20 20">
      <Path d={PETAL} fill={color} />
    </Svg>
  );
});

/** The branch without its flowers (120 × 80), growing in from the top-right corner. */
export const BRANCH = {
  w: 120,
  h: 80,
  flowers: [
    { x: 96, y: 16, size: 38, turn: 0 },
    { x: 68, y: 31, size: 32, turn: 20 },
    { x: 85, y: 40, size: 22, turn: -15 },
    { x: 50, y: 42, size: 22, turn: 40 },
    { x: 53, y: 21, size: 18, turn: 10 },
  ],
} as const;

export const Branch = memo(function Branch({ width }: { width: number }) {
  return (
    <Svg width={width} height={(width * BRANCH.h) / BRANCH.w} viewBox="0 0 120 80">
      <G fill="none" stroke="#6B4A57" strokeLinecap="round">
        <Path d="M120 4 C102 10 88 14 70 28 C58 37 48 44 34 47" strokeWidth={3} />
        <Path d="M92 14 C88 24 84 34 86 46" strokeWidth={1.8} />
        <Path d="M70 28 C62 24 54 20 44 21" strokeWidth={1.6} />
      </G>
      <G fill="#FF9DBF">
        <Path d="M0 0 C-3 -2 -3.5 -6 0 -9 C3.5 -6 3 -2 0 0 Z" transform="translate(33 47) rotate(-100)" />
        <Path d="M0 0 C-3 -2 -3.5 -6 0 -9 C3.5 -6 3 -2 0 0 Z" transform="translate(43 21) rotate(-80)" />
        <Path d="M0 0 C-3 -2 -3.5 -6 0 -9 C3.5 -6 3 -2 0 0 Z" transform="translate(86 47) rotate(175)" />
      </G>
    </Svg>
  );
});

// ── Blade slash (120 × 80, bottom-left to top-right) ────────────────────────
export const Slash = memo(function Slash({ width, color }: { width: number; color: string }) {
  const id = plain(useId());
  return (
    <Svg width={width} height={(width * 80) / 120} viewBox="0 0 120 80">
      <Defs>
        <LinearGradient id={`s${id}`} x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor={color} stopOpacity={0} />
          <Stop offset="0.5" stopColor={color} stopOpacity={1} />
          <Stop offset="0.75" stopColor="#FFFFFF" stopOpacity={1} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d="M4 74 C40 58 84 30 116 4 C88 36 46 64 4 74 Z" fill={`url(#s${id})`} />
    </Svg>
  );
});
