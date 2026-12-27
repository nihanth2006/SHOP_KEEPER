import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { nativeDriver } from '@/components/motion/newMotionHooks';
import { prefersReducedMotion } from '@/theme/newReducedMotion';

/**
 * Check mark for a result the server has confirmed. `confirmed` must come from the backend status. It draws in only when
 * the status turns confirmed while the card is on screen; a card opened later shows the mark at rest.
 */
export default function NewSuccessMark({ confirmed, size = 18, color, icon = 'checkmark-circle' }: { confirmed: boolean; size?: number; color: string; icon?: React.ComponentProps<typeof Ionicons>['name'] }) {
  const [t] = useState(() => new Animated.Value(confirmed ? 1 : 0));
  const was = useRef(confirmed);
  useEffect(() => {
    if (was.current === confirmed) return;
    was.current = confirmed;
    if (!confirmed || prefersReducedMotion()) { t.setValue(confirmed ? 1 : 0); return; }
    t.setValue(0);
    const run = Animated.timing(t, { toValue: 1, duration: 300, easing: Easing.out(Easing.back(1.4)), useNativeDriver: nativeDriver });
    run.start();
    return () => run.stop();
  }, [confirmed, t]);
  if (!confirmed) return null;
  return (
    <Animated.View style={{ opacity: t.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}>
      <Ionicons name={icon} size={size} color={color} />
    </Animated.View>
  );
}
