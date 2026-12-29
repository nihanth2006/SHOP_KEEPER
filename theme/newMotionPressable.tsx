/**
 * Press feedback for every Pressable in the app (used by theme/newThemedReactNative.tsx).
 *  - The element dips a little when pressed and returns smoothly; how much depends on its size (services/newMotionRules.ts).
 *  - No React re-render: web uses the Web Animations API, phones use the native animation driver.
 *  - Elements that already bring their own pressed scale keep that amount; other pressed transforms are left alone.
 *  - Nothing here delays or changes onPress.
 * <NewMotionStill> switches it off for a whole area (the bottom navigation), StillPressable for one element (dialog cards).
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Dimensions as RNDimensions,
  Easing as RNEasing,
  Platform as RNPlatform,
  Pressable as RNPressable,
  StyleSheet as RNStyleSheet,
} from 'react-native';
import { EASE_OUT, MOTION, pressScaleFor } from '@/services/newMotionRules';
import { prefersReducedMotion } from '@/theme/newReducedMotion';

type AnyProps = Record<string, any>;
const WEB = RNPlatform.OS === 'web';

const StillContext = createContext(false);

/** Everything inside behaves exactly as if the motion layer did not exist. */
export function NewMotionStill({ children }: { children: React.ReactNode }) {
  return <StillContext.Provider value={true}>{children}</StillContext.Provider>;
}
export const useMotionStill = (): boolean => useContext(StillContext);

const flat = (s: any): AnyProps => (RNStyleSheet.flatten(s) as AnyProps) ?? {};
const own = (style: any, pressed: boolean): AnyProps => flat(typeof style === 'function' ? style({ pressed, hovered: false, focused: false }) : style);

/** The scale of a pressed style that does nothing but scale: it is taken over, so it eases and is visible on a quick tap. */
const onlyScale = (t: any): number | null => (Array.isArray(t) && t.length === 1 && typeof t[0]?.scale === 'number' ? t[0].scale : null);

const webBase = WEB
  ? RNStyleSheet.create({
      soft: {
        transitionProperty: 'background-color, border-color, box-shadow, opacity, transform',
        transitionDuration: `${MOTION.colour}ms`,
        transitionTimingFunction: EASE_OUT,
      } as any,
    }).soft
  : null;

const WebPressable = React.forwardRef<any, AnyProps>(function WebPressable(props, ref) {
  const { onPressIn, onPressOut, style, disabled } = props;
  const node = useRef<any>(null);
  const anim = useRef<{ a: Animation; at: number; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const setRef = useMemo(
    () => (n: any) => {
      node.current = n;
      if (typeof ref === 'function') ref(n);
      else if (ref) (ref as any).current = n;
    },
    [ref],
  );
  const stop = () => {
    const cur = anim.current;
    if (!cur) return;
    if (cur.timer) clearTimeout(cur.timer);
    cur.a.cancel();
    anim.current = null;
  };
  useEffect(() => stop, []);

  const down = (e: any) => {
    onPressIn?.(e);
    const el = node.current as HTMLElement | null;
    if (!el?.animate || prefersReducedMotion()) return;
    stop();
    const mine = own(style, true).transform;
    const mineScale = onlyScale(mine);
    if (mine && mineScale === null) return;
    const scale = mineScale ?? pressScaleFor(el.offsetWidth, el.offsetHeight, Math.min(window.innerWidth, 460), window.innerHeight);
    if (scale === 1) return;
    const to: Keyframe = { transform: `scale(${scale})` };
    // Rows without any pressed style of their own also dim slightly.
    if (typeof style !== 'function') to.opacity = String(Number(getComputedStyle(el).opacity) * 0.86);
    anim.current = { a: el.animate([to], { duration: MOTION.press, easing: 'ease-out', fill: 'forwards' }), at: performance.now() };
  };
  const up = (e: any) => {
    onPressOut?.(e);
    const cur = anim.current;
    if (!cur) return;
    const release = () => {
      cur.a.onfinish = () => { if (anim.current === cur) stop(); };
      cur.a.playbackRate = -(MOTION.press / MOTION.release);
      cur.a.play();
    };
    const wait = MOTION.minPressHold - (performance.now() - cur.at);
    if (wait > 0) cur.timer = setTimeout(release, wait);
    else release();
  };

  const styled = useMemo(
    () => (typeof style === 'function' ? (s: any) => [webBase, style(s)] : [webBase, style]),
    [style],
  );
  const active = !disabled && Boolean(props.onPress || props.onLongPress);
  return <RNPressable {...props} ref={setRef} style={styled as any} onPressIn={active ? down : onPressIn} onPressOut={active ? up : onPressOut} />;
});

const AnimatedBase: any = WEB ? null : RNAnimated.createAnimatedComponent(RNPressable);

const NativePressable = React.forwardRef<any, AnyProps>(function NativePressable(props, ref) {
  const { onPressIn, onPressOut, onLayout, style, disabled } = props;
  const [pressed, setPressed] = useState(false);
  const size = useRef({ w: 0, h: 0 });
  const [scale] = useState(() => new RNAnimated.Value(1));
  useEffect(() => () => scale.stopAnimation(), [scale]);
  const isFn = typeof style === 'function';
  const idle = isFn ? style({ pressed: false }) : style;
  const idleMoves = Boolean(flat(idle).transform);
  const pressedTransform = isFn && !idleMoves ? flat(style({ pressed: true })).transform : undefined;
  const ownScale = onlyScale(pressedTransform);
  const drive = !idleMoves && (!pressedTransform || ownScale !== null);

  const to = (v: number, ms: number) => {
    RNAnimated.timing(scale, { toValue: v, duration: ms, easing: RNEasing.out(RNEasing.quad), useNativeDriver: true }).start();
  };
  const active = !disabled && Boolean(props.onPress || props.onLongPress);
  const down = (e: any) => {
    if (isFn) setPressed(true);
    if (active && drive && !prefersReducedMotion()) {
      const win = RNDimensions.get('window');
      const s = ownScale ?? pressScaleFor(size.current.w, size.current.h, win.width, win.height);
      if (s !== 1) to(s, MOTION.press);
    }
    onPressIn?.(e);
  };
  const up = (e: any) => {
    if (isFn) setPressed(false);
    if (drive) to(1, MOTION.release);
    onPressOut?.(e);
  };
  return (
    <AnimatedBase
      {...props}
      ref={ref}
      onLayout={(e: any) => { size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }; onLayout?.(e); }}
      onPressIn={down}
      onPressOut={up}
      style={[isFn && pressed ? style({ pressed: true }) : idle, drive ? { transform: [{ scale }] } : null]}
    />
  );
});

/** Drop-in for React Native's Pressable. */
export const MotionPressable = React.forwardRef<any, AnyProps>(function MotionPressable({ motionStill, ...props }, ref) {
  const still = useContext(StillContext);
  if (still || motionStill) return <RNPressable ref={ref} {...props} />;
  return WEB ? <WebPressable ref={ref} {...props} /> : <NativePressable ref={ref} {...props} />;
});
