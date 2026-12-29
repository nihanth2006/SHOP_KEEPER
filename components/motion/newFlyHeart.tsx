/**
 * Wishlist motion: after a pickle is really saved, a heart flies from the tapped button to the header's Wishlist
 * icon, lands inside it, settles, and only then bursts into small hearts. The wishlist itself is changed by the store.
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useIsFocused } from 'expo-router';
import { useAppStore } from '@/store/useAppStore';
import { prefersReducedMotion } from '@/theme/newReducedMotion';
import NewWishlistHeart from '@/components/motion/newWishlistHeart';
import { BrandPalette } from '@/constants/theme';
import { BURST_PARTICLES, FLY_HEART, bezierControl, type Box } from '@/services/newFlyHeartRules';

type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;

let wishlistIcon: Measurable = null;
let launch: ((productId: string, from: Box, to: Box) => void) | null = null;
const bounces = new Set<() => void>();

/**
 * Pickles whose heart has not burst yet: the header badge leaves them out. A pickle is held from the tap, before the
 * store adds it, so the badge never shows the new count early.
 */
let held: ReadonlySet<string> = new Set();
const heldListeners = new Set<() => void>();
function setHeld(id: string, on: boolean) {
  if (held.has(id) === on) return;
  const next = new Set(held);
  if (on) next.add(id); else next.delete(id);
  held = next;
  heldListeners.forEach((l) => l());
}
const NONE: ReadonlySet<string> = new Set();
/** How many saved pickles the header badge should show right now. */
export function useWishlistBadgeCount(): number {
  const ids = useAppStore((s) => s.wishlistIds);
  const waiting = useSyncExternalStore((l) => { heldListeners.add(l); return () => { heldListeners.delete(l); }; }, () => held, () => NONE);
  return ids.filter((id) => !waiting.has(id)).length;
}

const boxOf = (n: Measurable) =>
  new Promise<Box | null>((res) => {
    if (!n?.measureInWindow) { res(null); return; }
    n.measureInWindow((x, y, w, h) => res(w > 0 && Number.isFinite(x) ? { x, y, w, h } : null));
  });

/** The header's Wishlist icon: gives the flight its destination and bounces when the heart bursts. */
export function useWishlistTarget() {
  const ref = useRef<any>(null);
  const focused = useIsFocused();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!focused) return;
    wishlistIcon = ref.current;
    const bounce = () => {
      scale.value = withSequence(withTiming(1.35, { duration: 120 }), withTiming(0.9, { duration: 100 }), withTiming(1, { duration: 140 }));
    };
    bounces.add(bounce);
    return () => {
      bounces.delete(bounce);
      cancelAnimation(scale);
      scale.value = 1;
      if (wishlistIcon === ref.current) wishlistIcon = null;
    };
  }, [focused, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return { ref, style };
}

interface ButtonProps {
  productId: string;
  productName?: string;
  size: number;
  activeColor: string;
  color: string;
  style?: any;
  testID?: string;
}

/** The product heart used by every product list: pops on tap, then saves, then sends the flying heart. */
export function NewWishlistButton({ productId, productName, size, activeColor, color, style, testID }: ButtonProps) {
  const ref = useRef<any>(null);
  const saved = useAppStore((s) => s.wishlistIds.includes(productId));
  const toggle = useAppStore((s) => s.toggleWishlist);
  const pop = useSharedValue(1);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  const press = useCallback(async (e?: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    pop.value = withSequence(withTiming(1.35, { duration: 90 }), withTiming(1, { duration: 90 }));
    const tappedAt = boxOf(ref.current);
    const adding = !useAppStore.getState().wishlistIds.includes(productId);
    const animate = adding && !prefersReducedMotion() && !!launch;
    if (animate) setHeld(productId, true);
    const result = await toggle(productId);
    if (result === 'busy') return; // the first tap owns the hold
    // Where the heart is now (the list may have scrolled while saving); where it was tapped if it has gone.
    const from = animate && result === 'added' ? (await boxOf(ref.current)) ?? (await tappedAt) : null;
    const to = from ? await boxOf(wishlistIcon) : null;
    if (from && to && launch) launch(productId, from, to);
    else setHeld(productId, false);
  }, [pop, toggle, productId]);

  const name = productName ? `${productName} ` : '';
  return (
    <Pressable
      ref={ref}
      onPress={press}
      style={style}
      hitSlop={8}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: saved }}
      accessibilityLabel={saved ? `Remove ${name}from wishlist` : `Add ${name}to wishlist`}
    >
      <Animated.View style={popStyle}>
        <NewWishlistHeart active={saved} size={size} activeColor={activeColor} color={color} />
      </Animated.View>
    </Pressable>
  );
}

const HEART = FLY_HEART.size;
/** Brighter than the saved-heart red, so the burst reads against the green header. */
const BURST_PINK = '#FF6B81';

function Particle({ t, p }: { t: SharedValue<number>; p: (typeof BURST_PARTICLES)[number] }) {
  const style = useAnimatedStyle(() => ({
    opacity: t.value < 0.75 ? 1 : Math.max(0, 1 - (t.value - 0.75) / 0.25),
    transform: [
      { translateX: p.dx * t.value },
      { translateY: p.dy * t.value },
      { rotate: `${p.turn * t.value}deg` },
      { scale: 0.4 + 0.6 * Math.min(1, t.value * 2.5) },
    ],
  }));
  return (
    <Animated.View style={[styles.particle, { width: p.size, height: p.size }, style]} testID="wishlist-burst-heart">
      <Ionicons name="heart" size={p.size} color={p.light ? '#FFFFFF' : BURST_PINK} />
    </Animated.View>
  );
}

function Flight({ productId, from, to, onDone }: { productId: string; from: Box; to: Box; onDone: () => void }) {
  const [phase, setPhase] = useState<'fly' | 'land' | 'burst'>('fly');
  const fly = useSharedValue(0);
  const scale = useSharedValue(1);
  const burst = useSharedValue(0);
  const released = useRef(false);
  const start = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const end = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const bend = bezierControl(start, end);

  const release = useCallback(() => {
    if (released.current) return;
    released.current = true;
    setHeld(productId, false);
  }, [productId]);

  useEffect(() => {
    // Never leave the badge waiting or the overlay mounted if a frame callback does not arrive.
    const safety = setTimeout(onDone, FLY_HEART.safetyMs);
    fly.value = withTiming(1, { duration: FLY_HEART.flyMs, easing: Easing.inOut(Easing.cubic) }, (finished) => {
      'worklet';
      if (finished) scheduleOnRN(setPhase, 'land');
    });
    return () => {
      clearTimeout(safety);
      cancelAnimation(fly);
      cancelAnimation(scale);
      cancelAnimation(burst);
      release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Landing: a small bounce inside the icon and a short rest. The burst is started only when this has finished.
  useEffect(() => {
    if (phase !== 'land') return;
    scale.value = withSequence(
      withTiming(1.35, { duration: 70 }),
      withTiming(0.85, { duration: 60 }),
      withTiming(1, { duration: 50 }),
      withTiming(1, { duration: FLY_HEART.restMs }, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(setPhase, 'burst');
      }),
    );
  }, [phase, scale]);

  useEffect(() => {
    if (phase !== 'burst') return;
    release(); // the badge counts the pickle now
    bounces.forEach((b) => b());
    burst.value = withTiming(1, { duration: FLY_HEART.burstMs, easing: Easing.out(Easing.cubic) }, (finished) => {
      'worklet';
      if (finished) scheduleOnRN(onDone);
    });
  }, [phase, burst, onDone, release]);

  const heart = useAnimatedStyle(() => {
    const t = fly.value;
    const u = 1 - t;
    const x = u * u * start.x + 2 * u * t * bend.x + t * t * end.x;
    const y = u * u * start.y + 2 * u * t * bend.y + t * t * end.y;
    const emerge = Math.min(1, 0.5 + t * 3.5);
    const shrink = 1 - (1 - FLY_HEART.landScale) * t;
    return {
      opacity: burst.value < 0.5 ? 1 : Math.max(0, 1 - (burst.value - 0.5) * 2),
      transform: [
        { translateX: x - HEART / 2 },
        { translateY: y - HEART / 2 },
        { rotate: `${Math.sin(t * Math.PI) * (end.x < start.x ? -22 : 22)}deg` },
        { scale: emerge * shrink * scale.value },
      ],
    };
  });

  return (
    <>
      {phase === 'burst' ? (
        <View style={[styles.origin, { left: end.x, top: end.y }]} testID="wishlist-burst">
          {BURST_PARTICLES.map((p, i) => <Particle key={i} t={burst} p={p} />)}
        </View>
      ) : null}
      <Animated.View style={[styles.heart, heart]} testID={`fly-heart-${phase}`}>
        <Ionicons name="heart" size={HEART} color={BrandPalette.danger} />
      </Animated.View>
    </>
  );
}

/** Mounted once by the customer layout, above the screens, and never takes a touch. */
export default function NewFlyHeartLayer() {
  const root = useRef<any>(null);
  const [flights, setFlights] = useState<{ id: number; productId: string; from: Box; to: Box }[]>([]);
  const next = useRef(1);
  useEffect(() => {
    let alive = true;
    launch = (productId, from, to) => {
      void boxOf(root.current).then((o) => {
        if (!alive) { setHeld(productId, false); return; }
        const dx = o?.x ?? 0;
        const dy = o?.y ?? 0;
        const id = next.current++;
        setFlights((f) => [...f, { id, productId, from: { ...from, x: from.x - dx, y: from.y - dy }, to: { ...to, x: to.x - dx, y: to.y - dy } }]);
      });
    };
    return () => { alive = false; launch = null; };
  }, []);
  const done = useCallback((id: number) => setFlights((all) => all.filter((x) => x.id !== id)), []);
  return (
    <View ref={root} style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="none">
      {flights.map((f) => <FlightItem key={f.id} {...f} done={done} />)}
    </View>
  );
}

function FlightItem({ id, productId, from, to, done }: { id: number; productId: string; from: Box; to: Box; done: (id: number) => void }) {
  const onDone = useCallback(() => done(id), [done, id]);
  return <Flight productId={productId} from={from} to={to} onDone={onDone} />;
}

const styles = StyleSheet.create({
  layer: { zIndex: 60, overflow: 'hidden' },
  heart: { position: 'absolute', left: 0, top: 0, width: HEART, height: HEART, alignItems: 'center', justifyContent: 'center' },
  origin: { position: 'absolute', width: 0, height: 0 },
  particle: { position: 'absolute', left: -5, top: -5 },
});
