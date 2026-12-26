import React, { useEffect, useState } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from '@/theme/newThemedReactNative';
import { nativeDriver } from '@/components/motion/newMotionHooks';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { MOTION } from '@/services/newMotionRules';

interface Props { fresh: boolean; children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string; from?: 'below' | 'above' }

/**
 * A row or message that slides and fades in once when it is new. Decided at mount: history renders as a plain View,
 * and a row that has already been shown never animates again.
 */
export default function NewFreshItem({ fresh, children, style, testID, from = 'below' }: Props) {
  const [animated] = useState(() => fresh && !prefersReducedMotion());
  const [t] = useState(() => new Animated.Value(animated ? 0 : 1));
  useEffect(() => {
    if (!animated) return;
    const run = Animated.timing(t, { toValue: 1, duration: MOTION.reveal, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver });
    run.start();
    return () => run.stop();
  }, [animated, t]);
  if (!animated) return <View style={style} testID={testID}>{children}</View>;
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [from === 'below' ? 10 : -10, 0] });
  return <Animated.View style={[style, { opacity: t, transform: [{ translateY }] }]} testID={testID}>{children}</Animated.View>;
}
