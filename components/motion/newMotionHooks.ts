/** Shared motion hooks. They react to real state changes only: a first render or a remount never replays anything. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform } from '@/theme/newThemedReactNative';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { EASE_OUT, freshIds, MOTION } from '@/services/newMotionRules';

export const nativeDriver = Platform.OS !== 'web';

/** Smooth colour change between two states of the same element (web; phones switch at once). */
export function softColour(ms: number = MOTION.colour): any {
  return Platform.OS === 'web'
    ? { transitionProperty: 'background-color, border-color, color, opacity, box-shadow', transitionDuration: `${ms}ms`, transitionTimingFunction: EASE_OUT }
    : null;
}

/**
 * Runs a short 0 -> 1 animation each time `value` changes after the first render. While resting the value is 1.
 * `when` can refuse a change (a badge that only pops when its number rises).
 */
export function useChangeAnimation<T>(value: T, ms: number = MOTION.base, when?: (prev: T, next: T) => boolean): InstanceType<typeof Animated.Value> {
  const [anim] = useState(() => new Animated.Value(1));
  const prev = useRef(value);
  useLayoutEffect(() => {
    const before = prev.current;
    if (Object.is(before, value)) return;
    prev.current = value;
    if (prefersReducedMotion() || (when && !when(before, value))) return;
    anim.setValue(0);
    const run = Animated.timing(anim, { toValue: 1, duration: ms, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver });
    run.start();
    return () => { run.stop(); anim.setValue(1); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, ms, anim]);
  return anim;
}

/**
 * Ids that arrived after the list was first loaded. Opening a list or a conversation shows its history at rest; only
 * what comes in while it is open is new. tailOnly: ids added above the known ones (older messages) are not new.
 */
export function useFreshIds(ids: readonly string[], ready: boolean, tailOnly = false): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null);
  const key = ids.join('|');
  const fresh = useMemo(() => new Set<string>(ready ? freshIds(seen.current, ids, tailOnly) : []), [key, ready, tailOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready) return;
    if (!seen.current) seen.current = new Set();
    for (const id of ids) seen.current.add(id);
    // The rows have read it by now. A row that is filtered away and shown again later is no longer new.
    fresh.clear();
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return fresh;
}
