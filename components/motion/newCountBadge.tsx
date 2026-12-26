import React from 'react';
import { Animated, Text, type StyleProp, type TextStyle, type ViewStyle } from '@/theme/newThemedReactNative';
import { useChangeAnimation } from '@/components/motion/newMotionHooks';
import { badgeShouldPop, MOTION } from '@/services/newMotionRules';

interface Props { count: number; max?: number; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>; accessibilityLabel?: string; testID?: string }

/** Unread / cart counter. It pops once when the number goes up while it is on screen; it never replays on a new screen. */
export default function NewCountBadge({ count, max = 99, style, textStyle, accessibilityLabel, testID }: Props) {
  const t = useChangeAnimation(count, 260, badgeShouldPop);
  if (count <= 0) return null;
  const scale = t.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0.6, 1.18, 1] });
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]} accessibilityLabel={accessibilityLabel} testID={testID}>
      <Text style={textStyle}>{count > max ? `${max}+` : count}</Text>
    </Animated.View>
  );
}
