import React, { useRef } from 'react';
import { Animated, Text, type StyleProp, type TextStyle } from '@/theme/newThemedReactNative';
import { useChangeAnimation } from '@/components/motion/newMotionHooks';
import { MOTION } from '@/services/newMotionRules';

/** Quantity in a stepper: the new number rolls in from below when it goes up and from above when it goes down. */
export default function NewQuantityText({ value, style, testID }: { value: number; style?: StyleProp<TextStyle>; testID?: string }) {
  const t = useChangeAnimation(value, MOTION.quick);
  const last = useRef(value);
  const direction = useRef(1);
  if (last.current !== value) { direction.current = value > last.current ? 1 : -1; last.current = value; }
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [8 * direction.current, 0] });
  const opacity = t.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] });
  return (
    <Animated.View style={{ opacity, transform: [{ translateY }] }}>
      <Text style={style} testID={testID}>{value}</Text>
    </Animated.View>
  );
}
