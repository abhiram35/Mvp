// Instagram-style photos on a feed post: full width, swipe between them, dots and "2/3".
// The frame takes the first photo's shape (clamped between 4:5 portrait and 1.91:1 landscape, as
// Instagram does); shapes are remembered per photo so the feed doesn't jump on the way back.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Animated, FlatList, Pressable, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Text } from '../../components/ui';
import { designTokens, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { postImageUrl } from './media';

const ratios = new Map<string, number>();
const clampRatio = (r: number) => Math.min(1.91, Math.max(0.8, r));
const DOUBLE_TAP_MS = 260;

export function PostCarousel({
  images,
  width,
  onPress,
  onDoubleTap,
  label,
}: {
  images: string[];
  width: number;
  /** Single tap (the feed opens the post; the post screen opens the full-screen viewer). */
  onPress?: (index: number) => void;
  /** Double tap (the feed gives a GG). */
  onDoubleTap?: () => void;
  /** Read out for the photo, e.g. the post title. */
  label: string;
}) {
  const t = useTheme();
  const s = useStyles();
  const [page, setPage] = useState(0);
  const [ratio, setRatio] = useState(() => ratios.get(images[0] ?? '') ?? 1);
  const lastTap = useRef(0);
  const singleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pop] = useState(() => new Animated.Value(0));

  const height = Math.round(width / clampRatio(ratio));

  const tap = (index: number) => {
    const now = Date.now();
    if (onDoubleTap && now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (singleTimer.current) clearTimeout(singleTimer.current);
      onDoubleTap();
      pop.setValue(0);
      Animated.sequence([
        Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 12 }),
        Animated.timing(pop, { toValue: 0, duration: 220, delay: 350, useNativeDriver: true }),
      ]).start();
      return;
    }
    lastTap.current = now;
    if (!onPress) return;
    if (!onDoubleTap) return onPress(index);
    singleTimer.current = setTimeout(() => onPress(index), DOUBLE_TAP_MS);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const p = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width));
    if (p !== page) setPage(p);
  };

  return (
    <View>
      <FlatList
        horizontal
        pagingEnabled
        data={images}
        keyExtractor={(p) => p}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={32}
        style={{ width, height }}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item, index }) => (
          <Pressable
            onPress={() => tap(index)}
            accessibilityRole="imagebutton"
            accessibilityLabel={images.length > 1 ? `${label}, photo ${index + 1} of ${images.length}` : `${label}, photo`}
            accessibilityHint={onDoubleTap ? 'Double tap twice quickly to give GG' : undefined}
          >
            <Image
              source={{ uri: postImageUrl(item) }}
              style={{ width, height, backgroundColor: designTokens(t).surface.high }}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={item}
              transition={120}
              onLoad={
                index === 0
                  ? (e) => {
                      const r = e.source.width / Math.max(1, e.source.height);
                      if (Number.isFinite(r) && r > 0) {
                        ratios.set(item, r);
                        if (Math.abs(clampRatio(r) - clampRatio(ratio)) > 0.01) setRatio(r);
                      }
                    }
                  : undefined
              }
            />
          </Pressable>
        )}
      />
      {images.length > 1 ? (
        <View style={s.counter} pointerEvents="none">
          <Text style={s.counterText}>{`${page + 1}/${images.length}`}</Text>
        </View>
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[s.pop, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}
      >
        <Ionicons name="ribbon" size={88} color="#fff" />
      </Animated.View>
      {images.length > 1 ? (
        <View style={s.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {images.map((p, i) => (
            <View key={p} style={[s.dot, { backgroundColor: i === page ? t.colors.primary : designTokens(t).hairline }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    counter: {
      position: 'absolute',
      top: spacing.md,
      right: spacing.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: 999,
      backgroundColor: 'rgba(0,0,0,0.6)',
    },
    counterText: { color: '#fff', fontSize: fontSize.xs, fontFamily: t.fonts.bodyMedium },
    pop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
    dots: { position: 'absolute', bottom: -spacing.lg - 2, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 4 },
    dot: { width: 6, height: 6, borderRadius: 3 },
  }),
);
