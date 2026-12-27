import React from 'react';
import { Platform, StyleSheet, View } from '@/theme/newThemedReactNative';
import { EASE_OUT, MOTION } from '@/services/newMotionRules';
import { prefersReducedMotion } from '@/theme/newReducedMotion';

const KEYFRAMES = { from: { opacity: 0, transform: 'translateX(10px)' }, to: { opacity: 1, transform: 'none' } };
const styles = StyleSheet.create({
  page: { flex: 1 },
  enter: { animationKeyframes: KEYFRAMES, animationDuration: `${MOTION.page}ms`, animationTimingFunction: EASE_OUT, animationFillMode: 'none' } as any,
});

/**
 * Web only: phones already get the native stack transition, the browser swaps pages without one. A page that opens fades
 * and slides in once. Pages stay mounted underneath, so going back shows the earlier page exactly as it was left.
 */
export default function NewPageEnter({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== 'web') return <>{children}</>;
  return <View style={[styles.page, prefersReducedMotion() ? null : styles.enter]}>{children}</View>;
}

/** screenLayout for a role's Stack. The tab group keeps its own behaviour untouched. */
export const pageEnterLayout = ({ children, route }: { children: React.ReactElement; route: { name: string } }): React.ReactElement =>
  route.name === '(tabs)' ? children : <NewPageEnter>{children}</NewPageEnter>;
