import React, { useMemo } from 'react';
import { StyleSheet } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { INTRO_TIMES, easeInOut, span } from '@/services/newCurtainIntroRules';

export const GLOW = require('@/assets/newbrand/intro/newIntroGlow.webp');

interface Props {
  clock: SharedValue<number>;
  width: number;
  height: number;
}

const RAYS = 14;

/** Warm light on the stage behind the curtains: a soft sun with slowly turning rays. */
export const StageLight = React.memo(function StageLight({ clock, width, height }: Props) {
  const r = Math.hypot(width, height) * 0.62;
  // Each ray is three wedges inside each other, which gives it a soft edge without a blur filter.
  const rays = useMemo(() => {
    let d = '';
    for (let i = 0; i < RAYS; i++) {
      const a = (i / RAYS) * Math.PI * 2 + (i % 3) * 0.07;
      for (const part of [1.5, 1, 0.5]) {
        const half = (0.045 + (i % 4) * 0.018) * part;
        d += `M${r} ${r}L${(r + Math.cos(a - half) * r).toFixed(1)} ${(r + Math.sin(a - half) * r).toFixed(1)}L${(r + Math.cos(a + half) * r).toFixed(1)} ${(r + Math.sin(a + half) * r).toFixed(1)}Z|`;
      }
    }
    return d.split('|').filter(Boolean);
  }, [r]);
  const turn = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [500, 1300, 2300, 2700], [0.2, 1, 0.8, 0.4], Extrapolation.CLAMP),
    transform: [{ rotate: `${-8 + clock.value * 0.0055}deg` }, { scale: interpolate(clock.value, [500, 1700], [0.75, 1.05], Extrapolation.CLAMP) }],
  }));
  const sun = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [0, 600, 1200, 2400], [0.5, 0.85, 1, 0.7], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(clock.value, [0, 1500], [0.7, 1.15], Extrapolation.CLAMP) }],
  }));
  const s = Math.min(width * 1.5, height);
  return (
    <>
      <Animated.View style={[styles.free, { left: width / 2 - r, top: height * 0.46 - r, width: r * 2, height: r * 2 }, turn]}>
        <Svg width={r * 2} height={r * 2}>
          <Defs>
            <RadialGradient id="introRay" gradientUnits="userSpaceOnUse" cx={r} cy={r} r={r}>
              <Stop offset="0" stopColor="#FFF3C4" stopOpacity={0.36} />
              <Stop offset="0.35" stopColor="#FFD265" stopOpacity={0.17} />
              <Stop offset="1" stopColor="#F0B030" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          {[0, 1, 2].map((layer) => (
            <Path key={layer} d={rays.filter((_, i) => i % 3 === layer).join('')} fill="url(#introRay)" />
          ))}
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.free, { left: (width - s) / 2, top: height * 0.46 - s / 2, width: s, height: s }, sun]}>
        <Image source={GLOW} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
      </Animated.View>
    </>
  );
});

/** On the fabric: a shimmer that crosses the velvet, and the warm light that leaks through where the curtains meet. */
export const CurtainLight = React.memo(function CurtainLight({ clock, width, height }: Props) {
  const band = width * 0.6;
  const shimmer = useAnimatedStyle(() => {
    const u = span(clock.value, INTRO_TIMES.shimmer);
    return {
      opacity: Math.sin(u * Math.PI),
      transform: [{ translateX: -band * 1.4 + easeInOut(u) * (width + band * 1.8) }, { skewX: '-14deg' }],
    };
  });
  const seam = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [0, 560, 860, 1350], [0.12, 0.5, 0.62, 0], Extrapolation.CLAMP),
    transform: [{ scaleX: interpolate(clock.value, [0, 600, 1350], [0.35, 0.6, 2.4], Extrapolation.CLAMP) }],
  }));
  return (
    <>
      <Animated.View style={[styles.free, { left: 0, top: 0, width: band, height }, shimmer]}>
        <LinearGradient
          colors={['rgba(255,240,190,0)', 'rgba(255,240,190,0.20)', 'rgba(255,240,190,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View style={[styles.free, { left: width / 2 - width * 0.2, top: -height * 0.12, width: width * 0.4, height: height * 1.16 }, seam]}>
        <Image source={GLOW} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
      </Animated.View>
    </>
  );
});

const styles = StyleSheet.create({ free: { position: 'absolute' } });
