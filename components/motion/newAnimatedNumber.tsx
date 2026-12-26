import React, { useEffect, useRef, useState } from 'react';
import { Text, type TextProps } from '@/theme/newThemedReactNative';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { canTweenNumber, MOTION, tweenNumberText } from '@/services/newMotionRules';

/**
 * Text whose figure counts to its new value when the data changes ("₹240" to "₹480"). The first value is shown at rest,
 * and the last frame is exactly the text that was passed in. Screen readers always get the real value.
 */
export default function NewAnimatedNumber({ value, ...rest }: Omit<TextProps, 'children'> & { value: string | number }) {
  const text = String(value);
  const [shown, setShown] = useState(text);
  const shownRef = useRef(text);
  const target = useRef(text);
  target.current = text;

  useEffect(() => {
    const from = shownRef.current;
    if (from === text) return;
    const finish = () => { shownRef.current = text; setShown(text); };
    if (prefersReducedMotion() || !canTweenNumber(from, text)) { finish(); return; }
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / MOTION.count);
      const next = tweenNumberText(from, text, 1 - (1 - p) ** 3);
      if (p < 1) {
        if (next !== shownRef.current) { shownRef.current = next; setShown(next); }
        frame = requestAnimationFrame(step);
      } else finish();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text]);

  // A change that cannot count (other unit, "—") shows at once instead of one render late.
  const visible = shown !== text && !canTweenNumber(shown, text) ? text : shown;
  return <Text {...rest} {...(visible !== text ? { accessibilityLabel: text } : null)}>{visible}</Text>;
}
