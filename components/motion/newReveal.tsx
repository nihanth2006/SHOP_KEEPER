import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from '@/theme/newThemedReactNative';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { MOTION } from '@/services/newMotionRules';

/**
 * Expand / collapse for details, ledgers and filters. The content is mounted only while it is open or closing. Its real
 * height is measured, and once open the height is released so the content can grow.
 */
export default function NewReveal({ open, children, style }: { open: boolean; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const [phase, setPhase] = useState<'closed' | 'moving' | 'open'>(open ? 'open' : 'closed');
  const [height, setHeight] = useState(0);
  const [t] = useState(() => new Animated.Value(open ? 1 : 0));
  const natural = useRef(0);
  const shown = useRef<React.ReactNode>(children);
  if (open) shown.current = children;
  const run = useRef<ReturnType<typeof Animated.timing> | null>(null);
  const first = useRef(true);

  const move = (to: 0 | 1) => {
    run.current?.stop();
    run.current = Animated.timing(t, { toValue: to, duration: MOTION.reveal, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.current.start(({ finished }: { finished: boolean }) => {
      if (!finished) return;
      setPhase(to ? 'open' : 'closed');
      if (!to) { natural.current = 0; setHeight(0); }
    });
  };

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (prefersReducedMotion() || (!open && !natural.current)) {
      run.current?.stop();
      t.setValue(open ? 1 : 0);
      setPhase(open ? 'open' : 'closed');
      return;
    }
    setHeight(natural.current);
    setPhase('moving');
    // Opening from closed starts as soon as the content has been measured (onLayout below).
    if (!open || natural.current) move(open ? 1 : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => () => run.current?.stop(), []);

  if (phase === 'closed') return null;
  return (
    <Animated.View style={phase === 'open' ? null : { overflow: 'hidden', opacity: t, height: t.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) }}>
      <View
        style={[style, { flexShrink: 0 }]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          const measuredNow = !natural.current && h > 0;
          natural.current = h;
          if (phase === 'moving' && h > 0) setHeight(h);
          if (measuredNow && phase === 'moving' && open) move(1);
        }}
      >
        {open ? children : shown.current}
      </View>
    </Animated.View>
  );
}
