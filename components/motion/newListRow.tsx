import React from 'react';
import type { StyleProp, ViewStyle } from '@/theme/newThemedReactNative';
import Animated, { Easing, FadeOutLeft, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { MOTION } from '@/services/newMotionRules';

const exit = FadeOutLeft.duration(180).reduceMotion(ReduceMotion.System);
const settle = LinearTransition.duration(MOTION.reveal).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);

/**
 * A row the user can remove (cart line, saved jar, reviewed application). The data changes first; the row then slides out
 * and the rows below close the gap. For short lists only.
 */
export default function NewListRow({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return <Animated.View exiting={exit} layout={settle} style={style} testID={testID}>{children}</Animated.View>;
}
