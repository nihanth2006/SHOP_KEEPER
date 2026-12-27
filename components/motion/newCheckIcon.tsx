import React from 'react';
import { Animated } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { useChangeAnimation } from '@/components/motion/newMotionHooks';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Checkbox / radio mark: a short tick-in when it is switched on, a plain change when it is switched off. */
export default function NewCheckIcon({ checked, on = 'checkbox', off = 'square-outline', size, color, offColor }: { checked: boolean; on?: IconName; off?: IconName; size: number; color: string; offColor?: string }) {
  const t = useChangeAnimation(checked, 170, (_, next) => next);
  const scale = t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Ionicons name={checked ? on : off} size={size} color={checked ? color : offColor ?? color} />
    </Animated.View>
  );
}
