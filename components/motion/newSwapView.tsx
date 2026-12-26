import React from 'react';
import { Animated, type StyleProp, type ViewStyle } from '@/theme/newThemedReactNative';
import { useChangeAnimation } from '@/components/motion/newMotionHooks';
import { MOTION } from '@/services/newMotionRules';

/** Fades and lifts its content in when `id` changes: label to spinner, spinner to label, "Add" to "Added", "Idle" to "Paid". */
export default function NewSwapView({ id, children, style }: { id: string; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useChangeAnimation(id, MOTION.quick);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [5, 0] });
  return <Animated.View style={[style, { opacity: t, transform: [{ translateY }] }]}>{children}</Animated.View>;
}
