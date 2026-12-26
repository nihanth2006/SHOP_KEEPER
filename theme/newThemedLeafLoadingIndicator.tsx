/**
 * MA INTI PACHALLU brand loader: a ring of green leaves that turns as ONE rigid unit.
 * The leaves are fixed on an invisible circle (see services/newLeafLoaderRules.ts); only the whole ring rotates,
 * linearly and forever, one turn per 2 s at speed 1. It stops (and unmounts) when the real operation finishes:
 * either the caller unmounts it, or passes animating={false}.
 *
 * Lives in /theme/newThemed* so it may import 'react-native' directly (it is also what the themed ActivityIndicator renders).
 */
import React, { useEffect } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useIsDark } from '@/store/newThemeStore';
import {
  leafColours,
  leafOutlineWidth,
  leafPlacements,
  leafRotationMs,
  leafRotationSign,
  LEAF_SCALE,
  leafShowsVeins,
  resolveLeafSize,
  type LeafDirection,
  type LeafLoaderMode,
  type LeafSizeName,
  type LeafTone,
} from '@/services/newLeafLoaderRules';

export interface LeafLoadingIndicatorProps {
  /** 'sm' ≈ 30 px (buttons, compact actions), 'md' ≈ 56 px (page loading), 'lg' ≈ 88 px (initial app / major operations), or a pixel size. */
  size?: LeafSizeName | number;
  /** Rotation direction. Default clockwise. */
  direction?: LeafDirection;
  /** 1 = one turn per 2 s. 2 = twice as fast. */
  speed?: number;
  /** Force a mode; by default follows the app's Light / Dark mode. */
  mode?: LeafLoaderMode;
  /** default = for the page surface; light = pale leaves for solid green backgrounds; dark = deep leaves for bright accent backgrounds. */
  tone?: LeafTone;
  /** false stops the rotation (and, with hidesWhenStopped, removes the loader). Default true. */
  animating?: boolean;
  hidesWhenStopped?: boolean;
  /** Spoken label for screen readers. Default "Loading". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

// Leaf drawn in local units pointing along +x (length 19, width ~9). The darker lower half and the midrib give it body.
const LEAF_BODY = 'M -9.5 0 C -5 -5.6 3 -5.6 9.5 0 C 3 5.6 -5 5.6 -9.5 0 Z';
const LEAF_SHADE = 'M -9.5 0 L 9.5 0 C 3 5.6 -5 5.6 -9.5 0 Z';
const LEAF_RIB = 'M -12 0 L 8 0';
const LEAF_VEINS = 'M -4 0 L 0 -3.1 M -4 0 L 0 3.1 M 1.5 0 L 4.8 -2.3 M 1.5 0 L 4.8 2.3';
const PLACEMENTS = leafPlacements();

export function LeafLoadingIndicator({
  size = 'sm',
  direction = 'clockwise',
  speed = 1,
  mode,
  tone = 'default',
  animating = true,
  hidesWhenStopped = true,
  accessibilityLabel = 'Loading',
  style,
  testID = 'leaf-loader',
}: LeafLoadingIndicatorProps) {
  const dark = useIsDark();
  const px = resolveLeafSize(size);
  const colours = leafColours(mode ?? (dark ? 'dark' : 'light'), tone);
  const duration = leafRotationMs(speed);
  const sign = leafRotationSign(direction);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (!animating) {
      cancelAnimation(progress);
      progress.value = 0;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(progress);
  }, [animating, duration, progress]);

  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.value * 360 * sign}deg` }] }));

  if (!animating && hidesWhenStopped) return null;

  const lw = leafOutlineWidth(px) / LEAF_SCALE; // stroke widths are in leaf-local units (the leaf group is scaled)
  const veins = leafShowsVeins(px);
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: animating }}
      style={[{ width: px, height: px, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Animated.View testID={`${testID}-ring`} style={[{ width: px, height: px }, ringStyle]} pointerEvents="none">
        <Svg width={px} height={px} viewBox="0 0 100 100">
          {PLACEMENTS.map((p) => (
            <G key={p.index} transform={`translate(${p.x} ${p.y}) rotate(${p.rotationDeg}) scale(${LEAF_SCALE})`}>
              {/* outline first, then the fill on top of it: the outline is a thin edge and never eats into the leaf */}
              <Path d={LEAF_BODY} fill={colours.outline} stroke={colours.outline} strokeWidth={lw} strokeLinejoin="round" />
              <Path d={LEAF_BODY} fill={colours.fill} />
              <Path d={LEAF_SHADE} fill={colours.shade} />
              {veins ? <Path d={LEAF_VEINS} stroke={colours.vein} strokeWidth={lw * 0.45} strokeLinecap="round" fill="none" /> : null}
              <Path d={LEAF_RIB} stroke={colours.outline} strokeWidth={lw * 0.55} strokeLinecap="round" fill="none" />
            </G>
          ))}
        </Svg>
      </Animated.View>
    </View>
  );
}

export default LeafLoadingIndicator;
