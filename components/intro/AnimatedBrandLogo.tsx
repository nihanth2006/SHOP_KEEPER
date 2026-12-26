import React, { useMemo } from 'react';
import { StyleSheet, View } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { GLOW } from '@/components/intro/GoldenLight';
import { INTRO_TIMES, easeInOut, easeOut, introLayout, softSpring, span } from '@/services/newCurtainIntroRules';

/** The supplied logo, pixel for pixel; only the area outside its gold rim was made transparent. */
const LOGO = require('@/assets/newbrand/intro/newIntroLogo.webp');
/** Shape of the gold rim, used as a stencil for the glint. */
const RIM = require('@/assets/newbrand/intro/newIntroLogoRim.webp');
/** The mascot, cut out of the supplied poster. */
const MASCOT = require('@/assets/newbrand/intro/newIntroMascot.webp');

interface Props {
  clock: SharedValue<number>;
  width: number;
  height: number;
}

type Box = { left: number; top: number; width: number; height: number };

/** The mascot pops up from behind the logo, tips its head and settles. */
function Mascot({ clock, box, floor }: { clock: SharedValue<number>; box: Box; floor: number }) {
  const hop = useAnimatedStyle(() => {
    const u = span(clock.value, INTRO_TIMES.mascot);
    const s = softSpring(u);
    return {
      opacity: Math.min(1, u * 9),
      transform: [{ translateY: (1 - s) * box.height * 0.62 }, { rotate: `${-7 * (1 - s) + 3.2 * Math.sin(u * Math.PI * 2) * (1 - u)}deg` }],
    };
  });
  const room = box.width * 0.12;
  return (
    // Everything below the middle of the logo is cut off, so the pot can only appear from behind it.
    <View style={{ position: 'absolute', left: box.left - room, top: box.top - box.height * 0.3, width: box.width + room * 2, height: floor - box.top + box.height * 0.3, overflow: 'hidden' }}>
      <Animated.View style={[{ position: 'absolute', left: room, top: box.height * 0.3, width: box.width, height: box.height, transformOrigin: 'bottom' }, hop]}>
        <Image source={MASCOT} style={StyleSheet.absoluteFill} contentFit="contain" accessible={false} />
      </Animated.View>
      {[0, 1, 2].map((i) => (
        <Cheer key={i} clock={clock} index={i} box={box} left={room} top={box.height * 0.3} />
      ))}
    </View>
  );
}

/** Three small gold strokes above the raised thumb, as on the poster. */
function Cheer({ clock, index, box, left, top }: { clock: SharedValue<number>; index: number; box: Box; left: number; top: number }) {
  const angle = [-62, -34, -12][index];
  const pop = useAnimatedStyle(() => {
    const u = softSpring(span(clock.value, [3620 + index * 45, 3880 + index * 30]));
    return { opacity: Math.min(1, u * 2), transform: [{ rotate: `${angle}deg` }, { scaleY: u }] };
  });
  const w = box.width * 0.026;
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: left + box.width * [-0.035, 0.035, 0.115][index],
          top: top + box.height * [0.29, 0.15, 0.07][index],
          width: w,
          height: box.height * 0.135,
          borderRadius: w,
          backgroundColor: '#FFD23F',
          transformOrigin: 'bottom',
        },
        pop,
      ]}
    />
  );
}

function Logo({ clock, box }: { clock: SharedValue<number>; box: Box }) {
  const enter = useAnimatedStyle(() => {
    const u = span(clock.value, INTRO_TIMES.logo);
    return {
      opacity: Math.min(1, u * 3.4),
      transform: [{ translateY: (1 - easeOut(Math.min(1, u * 1.5))) * box.height * 0.55 }, { scale: 0.85 + 0.15 * softSpring(u) }],
    };
  });
  const halo = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [2500, 3000, 3500, 4000], [0, 0.95, 0.6, 0.75], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(clock.value, [2500, 3100, 4000], [0.7, 1.06, 1], Extrapolation.CLAMP) }],
  }));
  // A slanted window slides over the logo; the bright rim inside it stands still, so only the gold border flashes.
  const slit = box.width * 0.24;
  const window_ = useAnimatedStyle(() => {
    const u = easeInOut(span(clock.value, INTRO_TIMES.logoGlint));
    return { opacity: u > 0 && u < 1 ? 1 : 0, transform: [{ translateX: -slit + u * (box.width + slit) }] };
  });
  const still = useAnimatedStyle(() => ({ transform: [{ translateX: slit - easeInOut(span(clock.value, INTRO_TIMES.logoGlint)) * (box.width + slit) }] }));
  const spark = useAnimatedStyle(() => {
    const u = easeInOut(span(clock.value, INTRO_TIMES.logoGlint));
    return { opacity: Math.sin(u * Math.PI), transform: [{ translateX: u * box.width - box.height * 0.3 }] };
  });
  const haloW = box.width * 1.5;
  const haloH = box.height * 2.7;
  return (
    <>
      <Animated.View style={[{ position: 'absolute', left: box.left + (box.width - haloW) / 2, top: box.top + (box.height - haloH) / 2, width: haloW, height: haloH }, halo]}>
        <Image source={GLOW} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', ...box }, enter]}>
        <Image source={LOGO} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel="Ma Inti Pachallu logo" testID="intro-logo" />
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: slit, height: box.height, overflow: 'hidden' }, window_]}>
          <Animated.View style={[{ width: box.width, height: box.height }, still]}>
            <Image source={RIM} style={StyleSheet.absoluteFill} contentFit="contain" accessible={false} />
          </Animated.View>
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', left: 0, top: -box.height * 0.29, width: box.height * 0.6, height: box.height * 0.6 }, spark]}>
          <Image source={GLOW} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
        </Animated.View>
      </Animated.View>
    </>
  );
}

function TagLine({ clock, text, color, size, range }: { clock: SharedValue<number>; text: string; color: string; size: number; range: readonly [number, number] }) {
  const rise = useAnimatedStyle(() => {
    const u = easeOut(span(clock.value, range));
    return { opacity: u, transform: [{ translateY: (1 - u) * size * 1.4 }, { skewX: '-8deg' }] };
  });
  return (
    <View style={{ height: size * 1.4, overflow: 'hidden', paddingHorizontal: size }}>
      <Animated.Text allowFontScaling={false} numberOfLines={1} style={[styles.tagline, { color, fontSize: size, lineHeight: size * 1.36 }, rise]}>
        {text}
      </Animated.Text>
    </View>
  );
}

/** Logo entrance, mascot welcome and tagline. */
export default function AnimatedBrandLogo({ clock, width, height }: Props) {
  const l = useMemo(() => introLayout(width, height), [width, height]);
  const line = useAnimatedStyle(() => ({ transform: [{ scaleX: easeOut(span(clock.value, [3620, 3900])) }] }));
  return (
    <>
      {/* The halo and the logo are drawn after the mascot, so the pot always stays behind the logo. */}
      <Mascot clock={clock} box={l.mascot} floor={l.logo.top + l.logo.height * 0.5} />
      <Logo clock={clock} box={l.logo} />
      <View style={[styles.tag, { top: l.tagline.top, height: l.tagline.height }]}>
        <TagLine clock={clock} text="AUTHENTIC TASTE." color="#FFF8E6" size={l.tagline.fontSize} range={INTRO_TIMES.taglineOne} />
        <TagLine clock={clock} text="HOMEMADE LOVE." color="#FFD34E" size={l.tagline.fontSize} range={INTRO_TIMES.taglineTwo} />
        <Animated.View style={[{ width: l.logo.width * 0.42, height: 2.5, borderRadius: 2, backgroundColor: '#F2BC3C', marginTop: l.tagline.fontSize * 0.45 }, line]} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  tag: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  tagline: { fontFamily: 'Inter_700Bold', letterSpacing: 0.6, textAlign: 'center' },
});
