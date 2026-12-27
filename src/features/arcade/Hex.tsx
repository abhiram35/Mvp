// A hexagon emblem (pointy top), the shape of rank and achievement badges in games.
import { Ionicons } from '@expo/vector-icons';
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Polygon, Stop } from 'react-native-svg';
import type { IconName } from '../../components/ui';
import { mixHex } from '../../theme';

function points(size: number, inset = 0): string {
  const r = size / 2 - inset;
  const c = size / 2;
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
}

export function Hex({
  size,
  color,
  icon,
  locked,
  track,
  iconColor = '#FFFFFF',
}: {
  size: number;
  color: string;
  icon: IconName;
  /** Outline only, dimmed icon. */
  locked?: boolean;
  /** Outline colour while locked. */
  track?: string;
  iconColor?: string;
}) {
  const id = `hx${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={mixHex(color, '#FFFFFF', 0.18)} />
            <Stop offset="1" stopColor={mixHex(color, '#000000', 0.35)} />
          </LinearGradient>
        </Defs>
        {locked ? (
          <Polygon points={points(size, 1.5)} fill="none" stroke={track ?? color} strokeWidth={1.5} strokeDasharray="4 3" />
        ) : (
          <>
            <Polygon points={points(size)} fill={`url(#${id})`} />
            <Polygon points={points(size, size * 0.1)} fill="none" stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={1} />
          </>
        )}
      </Svg>
      <Ionicons name={locked ? 'lock-closed' : icon} size={Math.round(size * (locked ? 0.3 : 0.42))} color={locked ? (track ?? color) : iconColor} />
    </View>
  );
}
