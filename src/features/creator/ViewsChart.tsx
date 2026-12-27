// Daily views as thin bars (one per day). Used on the Creator stats screen and the profile card.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { Text } from '../../components/ui';
import { designTokens, spacing, useTheme } from '../../theme';
import { barHeights, shortDay } from './logic';

export function ViewsChart({ daily, height = 96, axis = true }: { daily: { day: string; views: number }[]; height?: number; axis?: boolean }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const heights = barHeights(daily);
  const n = Math.max(1, heights.length);
  const gap = n > 40 ? 1 : height < 60 ? 2 : 3;
  const bar = width > 0 ? Math.max(1, (width - gap * (n - 1)) / n) : 0;
  const total = daily.reduce((sum, d) => sum + d.views, 0);
  return (
    <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} accessible accessibilityLabel={`Views per day: ${total} in ${daily.length} days`}>
      <Svg width="100%" height={height}>
        {width > 0
          ? heights.map((h, i) => {
              const barH = h > 0 ? Math.max(3, h * height) : 2;
              return (
                <Rect
                  key={daily[i].day}
                  x={i * (bar + gap)}
                  y={height - barH}
                  width={bar}
                  height={barH}
                  rx={Math.min(2, bar / 2)}
                  fill={h > 0 ? t.colors.primary : designTokens(t).track}
                />
              );
            })
          : null}
      </Svg>
      {axis && daily.length > 1 ? (
        <View style={s.axis}>
          <Text variant="caption" muted>{shortDay(daily[0].day)}</Text>
          <Text variant="caption" muted>Today</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
});
