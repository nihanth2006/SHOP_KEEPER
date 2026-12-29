/**
 * The Explore jar show: the tapped jar itself comes out of the red carousel, its own ingredients burst around it, it is
 * held for a moment, and then goes back to exactly where it hung.
 *
 * It draws in a transparent layer over the whole page (a sibling of the page's scroll view), so the red box cannot clip
 * it and nothing on the page moves. The layer never takes a touch. The jar is the carousel's own jar component, passed in.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { IngredientPiece } from '@/services/newJarIngredients';
import { JAR_SHOW, planParticles, type HeroPlace, type JarShowPhase, type Particle } from '@/services/newJarShowRules';
import { EFFECT_IMAGES, INGREDIENT_IMAGES } from './newIngredientImages';

/** How the jar hangs in the carousel at this moment, in the layer's own coordinates. */
export interface JarOrigin {
  left: number;
  top: number;
  swingDeg: number;
  rotateYDeg: number;
  lift: number;
  scale: number;
  opacity: number;
}

interface Props {
  productId: string;
  productName: string;
  /** The original jar, drawn by the same component as in the carousel. */
  jar: React.ReactElement;
  jarWidth: number;
  jarHeight: number;
  origin: JarOrigin;
  hero: HeroPlace;
  ingredients: readonly IngredientPiece[];
  dark: boolean;
  /** False while the lifted jar loads its pictures out of sight; the page hides the hanging one in the same update. */
  visible: boolean;
  onReady: () => void;
  /** Where the jar must return to; read again at that moment because the page may have been scrolled. */
  readOrigin: () => Promise<JarOrigin | null>;
  onComplete: () => void;
}

const smooth = (t: number) => {
  'worklet';
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
/** Goes a little past its target and settles. */
const spring = (t: number, over: number) => {
  'worklet';
  const u = t - 1;
  return 1 + (over + 1) * u * u * u + over * u * u;
};

const Piece = memo(function Piece({ p, x0, y0, burst, fade, clock }: { p: Particle; x0: number; y0: number; burst: SharedValue<number>; fade: SharedValue<number>; clock: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const t = Math.max(0, Math.min(1, (burst.value - p.delay) / 0.78));
    const e = spring(t, 1.15);
    const drift = clock.value * 1.7 + p.sway;
    const out = Math.min(1, t * 1.2);
    return {
      opacity: Math.min(1, t * 5) * (1 - fade.value),
      transform: [
        { translateX: x0 + (p.x - x0) * e + Math.cos(drift * 0.8) * 2.5 * out - p.size / 2 },
        { translateY: y0 + (p.y - y0) * e - Math.sin(Math.PI * t) * p.arc + Math.sin(drift) * 3.5 * out + 18 * fade.value * fade.value - p.size / 2 },
        { perspective: 420 },
        { rotateZ: `${p.turn + p.spin * (1 - e) + Math.sin(drift * 0.7) * 5}deg` },
        { rotateY: `${(1 - e) * p.spin * 0.45 + Math.sin(drift * 0.9) * 13}deg` },
        { rotateX: `${(1 - e) * 60 + Math.cos(drift * 0.6) * 9}deg` },
        { scale: Math.max(0.01, 0.2 + 0.8 * e) * (1 - 0.3 * fade.value) },
      ],
    };
  });
  return (
    <Animated.View style={[styles.piece, { width: p.size, height: p.size }, style]} testID={`jar-piece-${p.key}`}>
      <Image source={INGREDIENT_IMAGES[p.key]} style={styles.fill} contentFit="contain" cachePolicy="memory-disk" accessible={false} />
    </Animated.View>
  );
});

function PickleJarSelectionAnimation({ productId, productName, jar, jarWidth, jarHeight, origin, hero, ingredients, dark, visible, onReady, readOrigin, onComplete }: Props) {
  const [phase, setPhase] = useState<JarShowPhase>('select');
  const particles = useMemo(() => planParticles(productId, ingredients, hero), [productId, ingredients, hero]);

  // The hanging jar is still springing back from the finger's press when the lifted one takes over.
  const pick = useSharedValue(-0.25);
  const go = useSharedValue(0);
  const homeward = useSharedValue(0);
  const burst = useSharedValue(0);
  const fade = useSharedValue(0);
  const clock = useSharedValue(0);
  const shiftX = useSharedValue(0);
  const shiftY = useSharedValue(0);

  const latest = useRef({ onComplete, onReady, readOrigin });
  latest.current = { onComplete, onReady, readOrigin };
  const ended = useRef(false);
  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    latest.current.onComplete();
  }, []);

  useEffect(() => {
    const guard = setTimeout(finish, JAR_SHOW.safety);
    return () => {
      clearTimeout(guard);
      ended.current = true;
      [pick, go, homeward, burst, fade, clock, shiftX, shiftY].forEach(cancelAnimation);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One phase starts the next only when it has really finished.
  useEffect(() => {
    const then = (next: JarShowPhase) => (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(setPhase, next);
    };
    const linear = (duration: number) => ({ duration, easing: Easing.linear });
    if (phase === 'select') {
      if (!visible) {
        const timer = setTimeout(() => latest.current.onReady(), JAR_SHOW.prepare);
        return () => clearTimeout(timer);
      }
      pick.value = withTiming(1, { duration: JAR_SHOW.select - JAR_SHOW.prepare, easing: Easing.out(Easing.quad) }, then('emerge'));
    } else if (phase === 'emerge') {
      pick.value = withTiming(0, { duration: JAR_SHOW.emerge * 0.6 });
      go.value = withTiming(1, linear(JAR_SHOW.emerge), then('burst'));
    } else if (phase === 'burst') {
      clock.value = withTiming(6, linear(6000));
      burst.value = withTiming(1, linear(JAR_SHOW.burst), then('hold'));
    } else if (phase === 'hold') {
      const timer = setTimeout(() => setPhase('fade'), JAR_SHOW.hold);
      return () => clearTimeout(timer);
    } else if (phase === 'fade') {
      fade.value = withTiming(1, { duration: JAR_SHOW.fade, easing: Easing.inOut(Easing.quad) }, then('back'));
    } else {
      let live = true;
      void latest.current.readOrigin().then((now) => {
        if (!live) return;
        if (now) {
          shiftX.value = now.left - origin.left;
          shiftY.value = now.top - origin.top;
        }
        homeward.value = 1;
        go.value = withTiming(0, linear(JAR_SHOW.back), (finished) => {
          'worklet';
          if (finished) scheduleOnRN(finish);
        });
      });
      return () => { live = false; };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, visible]);

  const halfW = jarWidth / 2;
  const halfH = jarHeight / 2;
  const x0 = origin.left + halfW;
  const y0 = origin.top + halfH;
  const lean = hero.cx >= x0 ? 1 : -1;
  // The path bows sideways and, seen from the front, swings out of the box before settling.
  const bendX = (x0 + hero.cx) / 2 + lean * 34;
  const bendY = (y0 + hero.cy) / 2 + (hero.side === 'below' ? -26 : 26);

  const move = useAnimatedStyle(() => {
    const t = smooth(go.value);
    const u = 1 - t;
    const calm = burst.value * (1 - fade.value);
    return {
      opacity: origin.opacity + (1 - origin.opacity) * Math.min(1, t * 3),
      transform: [
        { translateX: u * u * (x0 + shiftX.value) + 2 * u * t * bendX + t * t * hero.cx - x0 },
        { translateY: u * u * (y0 + shiftY.value) + 2 * u * t * bendY + t * t * hero.cy - y0 + Math.sin(clock.value * 2) * 3 * calm },
      ],
    };
  });
  // At go = 0 this is, number for number, the transform the carousel gives the hanging jar.
  const pose = useAnimatedStyle(() => {
    const t = smooth(go.value);
    const grow = homeward.value ? t : spring(go.value, 0.9);
    const mid = Math.sin(Math.PI * go.value);
    const calm = burst.value * (1 - fade.value);
    return {
      transform: [
        { perspective: 900 },
        { translateY: -halfH },
        { rotateZ: `${origin.swingDeg * (1 - t) + lean * 5 * mid + Math.sin(clock.value * 1.5) * 1.1 * calm}deg` },
        { translateY: halfH },
        { rotateY: `${origin.rotateYDeg * (1 - t) + lean * 17 * mid + Math.sin(clock.value * 1.2) * 5 * calm}deg` },
        { rotateX: `${-7 * mid}deg` },
        { translateY: origin.lift * (1 - t) },
        { scale: (origin.scale + (hero.scale - origin.scale) * grow) * (1 + 0.06 * pick.value) },
      ],
    };
  });
  const shadow = useAnimatedStyle(() => ({ opacity: 0.62 * smooth(go.value) }));
  const glow = useAnimatedStyle(() => ({
    opacity: burst.value * (1 - fade.value) * (0.8 + 0.16 * Math.sin(clock.value * 2.4)),
    transform: [{ scale: 0.6 + 0.4 * spring(burst.value, 1) + 0.03 * Math.sin(clock.value * 1.8) }],
  }));
  const halo = useAnimatedStyle(() => ({ opacity: smooth(go.value) * (1 - fade.value) }));

  const glowSize = jarHeight * hero.scale * 1.5;
  const pieces = (front: boolean) => particles.filter((p) => p.front === front).map((p) => (
    <Piece key={p.id} p={p} x0={hero.cx} y0={hero.cy - jarHeight * hero.scale * 0.12} burst={burst} fade={fade} clock={clock} />
  ));

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`jar-show-${phase}`}
      accessibilityLabel={productName}
    >
      {/* Soft light over the page outside the red box, so the pieces stand out from the text below them. */}
      <View style={[styles.clip, { left: 0, right: 0, top: hero.area.y, height: hero.area.h + 8 }]}>
        <Animated.View style={[{ position: 'absolute', left: hero.cx - hero.area.w * 0.68, top: hero.cy - hero.area.y - hero.area.h * 0.85, width: hero.area.w * 1.36, height: hero.area.h * 1.7 }, halo]}>
          <Image source={dark ? EFFECT_IMAGES.haloDark : EFFECT_IMAGES.haloLight} style={styles.fill} contentFit="fill" accessible={false} />
        </Animated.View>
      </View>
      <Animated.View style={[{ position: 'absolute', left: hero.cx - glowSize / 2, top: hero.cy - glowSize / 2, width: glowSize, height: glowSize }, glow]}>
        <Image source={EFFECT_IMAGES.glow} style={styles.fill} contentFit="fill" accessible={false} />
      </Animated.View>
      <View collapsable={false} style={StyleSheet.absoluteFill} testID="jar-pieces-behind">{pieces(false)}</View>
      <View collapsable={false} style={[StyleSheet.absoluteFill, { opacity: visible ? 1 : 0 }]}>
      <Animated.View style={[{ position: 'absolute', left: origin.left, top: origin.top, width: jarWidth, height: jarHeight }, move]} testID="jar-show-jar">
        <Animated.View style={[{ position: 'absolute', left: -jarWidth * 0.28, top: jarHeight * 0.3, width: jarWidth * 1.62, height: jarHeight * 0.95 }, shadow]}>
          <Image source={EFFECT_IMAGES.shadow} style={styles.fill} contentFit="fill" accessible={false} />
        </Animated.View>
        {/* Its own layer: on iOS a tilted view would otherwise cut through the flat shadow beside it. */}
        <View collapsable={false} style={{ width: jarWidth, height: jarHeight }}>
          <Animated.View style={[{ width: jarWidth, height: jarHeight }, pose]}>{jar}</Animated.View>
        </View>
      </Animated.View>
      </View>
      <View collapsable={false} style={StyleSheet.absoluteFill} testID="jar-pieces-front">{pieces(true)}</View>
    </View>
  );
}

export default memo(PickleJarSelectionAnimation);

const styles = StyleSheet.create({
  clip: { position: 'absolute', overflow: 'hidden' },
  piece: { position: 'absolute', left: 0, top: 0 },
  fill: { width: '100%', height: '100%' },
});
