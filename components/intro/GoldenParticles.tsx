import React, { useMemo } from 'react';
import { StyleSheet } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { GLOW } from '@/components/intro/GoldenLight';
import { introParticles, type IntroParticle } from '@/services/newCurtainIntroRules';

function Particle({ clock, p, width, height }: { clock: SharedValue<number>; p: IntroParticle; width: number; height: number }) {
  const float = useAnimatedStyle(() => {
    const u = Math.max(0, Math.min(1, (clock.value - p.start) / p.life));
    return {
      opacity: Math.sin(u * Math.PI) * (0.75 + 0.25 * Math.sin(clock.value / 90 + p.x * 20)),
      transform: [{ translateX: (p.x + p.drift * u) * width }, { translateY: (p.y - 0.13 * u) * height }, { scale: 0.6 + 0.6 * Math.sin(u * Math.PI) }],
    };
  });
  return (
    <Animated.View style={[styles.dot, { width: p.size, height: p.size }, float]}>
      <Image source={GLOW} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
    </Animated.View>
  );
}

/** A little gold dust floating in the warm light. */
export default function GoldenParticles({ clock, width, height }: { clock: SharedValue<number>; width: number; height: number }) {
  const particles = useMemo(() => introParticles(), []);
  return (
    <>
      {particles.map((p, i) => (
        <Particle key={i} clock={clock} p={p} width={width} height={height} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({ dot: { position: 'absolute', left: 0, top: 0 } });
