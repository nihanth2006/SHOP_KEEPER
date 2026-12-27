import React, { useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from '@/theme/newThemedReactNative';
import { prefersReducedMotion } from '@/theme/newReducedMotion';

/** The filled part of a progress bar or chart bar: it glides to a new real value instead of jumping. First value at rest. */
export default function NewProgressFill({ percent, style }: { percent: number; style?: StyleProp<ViewStyle> }) {
  const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const [w] = useState(() => new Animated.Value(p));
  useEffect(() => {
    if (prefersReducedMotion()) { w.setValue(p); return; }
    const run = Animated.timing(w, { toValue: p, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [p, w]);
  return <Animated.View style={[style, { width: w.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }]} />;
}
