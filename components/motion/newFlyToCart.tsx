/**
 * Add-to-cart motion: a small picture of the product travels to the cart icon, and the button says "Added" for a moment.
 * It starts only after the cart really holds more than before; the cart itself is changed by the store, never here.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useAppStore } from '@/store/useAppStore';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import { nativeDriver } from '@/components/motion/newMotionHooks';
import { addIsLocked, cartGrew, MOTION } from '@/services/newMotionRules';

interface Box { x: number; y: number; w: number; h: number }
type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;

const SIZE = 46;
let cartIcon: Measurable = null;
const landed = new Set<() => void>();
let launch: ((from: Box, to: Box, image: any) => void) | null = null;

const boxOf = (n: Measurable) =>
  new Promise<Box | null>((res) => {
    if (!n?.measureInWindow) { res(null); return; }
    n.measureInWindow((x, y, w, h) => res(w > 0 && Number.isFinite(x) ? { x, y, w, h } : null));
  });

async function fly(from: Measurable, image: any) {
  if (prefersReducedMotion() || !launch) { landed.forEach((l) => l()); return; }
  const [a, b] = await Promise.all([boxOf(from), boxOf(cartIcon)]);
  if (a && b && launch) launch(a, b, image);
  else landed.forEach((l) => l());
}

/** The header's cart icon: gives the flight its destination and nods once when something lands. */
export function useCartTarget() {
  const ref = useRef<any>(null);
  const focused = useIsFocused();
  const [t] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!focused) return;
    cartIcon = ref.current;
    let run: ReturnType<typeof Animated.timing> | null = null;
    const nod = () => {
      if (prefersReducedMotion()) return;
      run?.stop();
      t.setValue(0);
      run = Animated.timing(t, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: nativeDriver });
      run.start();
    };
    landed.add(nod);
    return () => {
      landed.delete(nod);
      run?.stop();
      t.setValue(1);
      if (cartIcon === ref.current) cartIcon = null;
    };
  }, [focused, t]);
  const scale = t.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.16, 1] });
  return { ref, style: { transform: [{ scale }] } };
}

/**
 * Wraps an existing add action. Repeated taps inside the lock window are ignored, and `added` is true for a moment only
 * when the cart grew (an out-of-stock refusal leaves the button as it was and the store's message explains why).
 */
export function useAddToCart() {
  const [added, setAdded] = useState(false);
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const add = useCallback((action: () => void, from?: { current: any } | null, image?: any) => {
    if (addIsLocked(last.current, Date.now())) return false;
    const total = () => useAppStore.getState().cart.reduce((n, i) => n + i.quantity, 0);
    const before = total();
    action();
    if (!cartGrew(before, total())) return false;
    last.current = Date.now();
    setAdded(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setAdded(false), MOTION.confirm);
    void fly(from?.current ?? null, image);
    return true;
  }, []);
  const justAdded = useCallback((withinMs: number) => Date.now() - last.current < withinMs, []);
  return { add, added, justAdded };
}

function Flight({ from, to, image, onDone }: { from: Box; to: Box; image: any; onDone: () => void }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(t, { toValue: 1, duration: MOTION.fly, easing: Easing.inOut(Easing.quad), useNativeDriver: nativeDriver });
    run.start(() => onDone());
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const x0 = from.x + from.w / 2 - SIZE / 2;
  const y0 = from.y + from.h / 2 - SIZE / 2;
  const x1 = to.x + to.w / 2 - SIZE / 2;
  const y1 = to.y + to.h / 2 - SIZE / 2;
  const lift = Math.min(60, Math.abs(y1 - y0) * 0.18);
  return (
    <Animated.View
      testID="fly-to-cart"
      style={[
        styles.dot,
        {
          opacity: t.interpolate({ inputRange: [0, 0.12, 0.85, 1], outputRange: [0, 1, 1, 0.2] }),
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [x0, x1] }) },
            { translateY: t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [y0, y0 + (y1 - y0) * 0.3 - lift, y1] }) },
            { scale: t.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.8, 1, 0.38] }) },
          ],
        },
      ]}
    >
      {image ? <Image source={image} style={styles.img} contentFit="cover" /> : null}
    </Animated.View>
  );
}

/** Mounted once by the customer layout, below the bottom navigation, and never takes a touch. */
export default function NewFlyToCartLayer() {
  const root = useRef<any>(null);
  const [flights, setFlights] = useState<{ id: number; from: Box; to: Box; image: any }[]>([]);
  const next = useRef(1);
  useEffect(() => {
    launch = (from, to, image) => {
      const go = (o: Box | null) => {
        const dx = o?.x ?? 0;
        const dy = o?.y ?? 0;
        const id = next.current++;
        setFlights((f) => [...f.slice(-2), { id, from: { ...from, x: from.x - dx, y: from.y - dy }, to: { ...to, x: to.x - dx, y: to.y - dy }, image }]);
      };
      boxOf(root.current).then(go);
    };
    return () => { launch = null; };
  }, []);
  return (
    <View ref={root} style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="none">
      {flights.map((f) => (
        <Flight key={f.id} {...f} onDone={() => { setFlights((all) => all.filter((x) => x.id !== f.id)); landed.forEach((l) => l()); }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 50, overflow: 'hidden' },
  dot: { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE, borderRadius: SIZE / 2, overflow: 'hidden', backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#148A3A' },
  img: { width: '100%', height: '100%' },
});
