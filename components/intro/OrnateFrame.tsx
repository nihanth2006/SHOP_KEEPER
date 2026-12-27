import React, { useMemo } from 'react';
import { StyleSheet, View } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, G, LinearGradient as Gradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { GLOW } from '@/components/intro/GoldenLight';
import {
  FRAME_LEAVES,
  FRAME_STEM,
  INTRO_TIMES,
  easeInOut,
  easeOut,
  frameOpeningPath,
  frameTrack,
  frameUnit,
  span,
} from '@/services/newCurtainIntroRules';

interface Props {
  clock: SharedValue<number>;
  width: number;
  height: number;
}

/** The gold border with its red line and leaf sprays, drawn from the supplied frame so that it fits every screen. */
const Gold = React.memo(function Gold({ width: w, height: h, id }: { width: number; height: number; id: string }) {
  const k = frameUnit(w, h);
  const opening = useMemo(() => frameOpeningPath(w, h), [w, h]);
  const corners = [`scale(${k})`, `translate(${w} 0) scale(${-k} ${k})`, `translate(0 ${h}) scale(${k} ${-k})`, `translate(${w} ${h}) scale(${-k})`];
  return (
    <Svg width={w} height={h}>
      <Defs>
        <Gradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={w} y2={h}>
          {['#F0BC3E', '#FFE27A', '#D9A02A', '#FFE07A', '#C98F1E', '#FFDB6B', '#D79C28', '#FFE585', '#E0AA34', '#FFE27A', '#E8B43A'].map((c, i) => (
            <Stop key={i} offset={i / 10} stopColor={c} />
          ))}
        </Gradient>
        <Gradient id={`${id}l`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={50} y2={60}>
          <Stop offset="0" stopColor="#E9AE2C" />
          <Stop offset="1" stopColor="#B87706" />
        </Gradient>
      </Defs>
      <Path d={`M0 0H${w}V${h}H0Z${opening}`} fillRule="evenodd" fill={`url(#${id}g)`} />
      <Rect x={k * 0.8} y={k * 0.8} width={w - k * 1.6} height={h - k * 1.6} fill="none" stroke="#FFF0A8" strokeOpacity={0.7} strokeWidth={k * 1.2} />
      {/* Raised lip, dark groove and red line around the opening. */}
      <Path d={opening} fill="none" stroke="#A8700E" strokeOpacity={0.55} strokeWidth={k * 21} />
      <Path d={opening} fill="none" stroke="#FFF3B4" strokeWidth={k * 18.4} />
      <Path d={opening} fill="none" stroke="#E0A62C" strokeWidth={k * 15.6} />
      <Path d={opening} fill="none" stroke="#7A0C02" strokeWidth={k * 9} />
      <Path d={opening} fill="none" stroke="#C81405" strokeWidth={k * 5} />
      {corners.map((transform) => (
        <G key={transform} transform={transform}>
          <Path d={FRAME_STEM} fill="none" stroke="#A66A06" strokeWidth={1.3} strokeLinecap="round" />
          {FRAME_LEAVES.map((d) => (
            <G key={d}>
              <Path d={d} fill="#FFF1AE" transform="translate(0.7 0.8)" />
              <Path d={d} fill={`url(#${id}l)`} stroke="#9A6204" strokeWidth={0.5} />
            </G>
          ))}
        </G>
      ))}
    </Svg>
  );
});

/** The clean emerald centre. It lies over the gold sweep, so that the light only touches the metal. */
const Centre = React.memo(function Centre({ width: w, height: h }: { width: number; height: number }) {
  const opening = useMemo(() => frameOpeningPath(w, h), [w, h]);
  return (
    <Svg width={w} height={h}>
      <Defs>
        <RadialGradient id="introCentre" gradientUnits="userSpaceOnUse" cx={w / 2} cy={h * 0.46} r={Math.max(w, h) * 0.6}>
          <Stop offset="0" stopColor="#1E7A2B" />
          <Stop offset="0.5" stopColor="#0D5A1F" />
          <Stop offset="1" stopColor="#043812" />
        </RadialGradient>
      </Defs>
      <Path d={opening} fill="url(#introCentre)" stroke="#022A0C" strokeOpacity={0.55} strokeWidth={1.5} />
    </Svg>
  );
});

/** A point of light with a short tail that runs along the border from the top cusp to the bottom one. */
function Glint({ clock, width, height, mirror, tail }: Props & { mirror: boolean; tail: number }) {
  const track = useMemo(() => frameTrack(width, height), [width, height]);
  const size = frameUnit(width, height) * (54 - tail * 8);
  const run = useAnimatedStyle(() => {
    const u = easeInOut(span(clock.value - tail * 9, INTRO_TIMES.frameGlint));
    const x = interpolate(u, track.at, track.x);
    return {
      opacity: u <= 0 || u >= 1 ? 0 : (1 - tail * 0.2) * Math.min(1, u * 8, (1 - u) * 8),
      transform: [{ translateX: (mirror ? width - x : x) - size / 2 }, { translateY: interpolate(u, track.at, track.y) - size / 2 }],
    };
  });
  return (
    <Animated.View style={[styles.free, { width: size, height: size }, run]}>
      <Image source={GLOW} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
    </Animated.View>
  );
}

/** The royal frame closes in from above and below, catches the light and then rests. */
export default function OrnateFrame({ clock, width, height }: Props) {
  const half = Math.ceil(height / 2);
  const top = useAnimatedStyle(() => {
    const u = easeOut(span(clock.value, INTRO_TIMES.frameTop));
    return { opacity: Math.min(1, u * 1.6), transform: [{ translateY: -(1 - u) * height * 0.2 }, { scale: 1.1 - 0.1 * u }] };
  });
  const bottom = useAnimatedStyle(() => {
    const u = easeOut(span(clock.value, INTRO_TIMES.frameBottom));
    return { opacity: Math.min(1, u * 1.6), transform: [{ translateY: (1 - u) * height * 0.2 }, { scale: 1.1 - 0.1 * u }] };
  });
  const centre = useAnimatedStyle(() => ({ opacity: easeInOut(span(clock.value, INTRO_TIMES.frameCentre)) }));
  const depth = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(clock.value, [2300, 4000], [1, 1.018], Extrapolation.CLAMP) }] }));
  const band = Math.max(width, height) * 0.34;
  const sweep = useAnimatedStyle(() => {
    const u = span(clock.value, INTRO_TIMES.frameSweep);
    return { opacity: u > 0 && u < 1 ? 1 : 0, transform: [{ translateX: -band * 2 + u * (width + band * 3) }, { skewX: '-24deg' }] };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, depth]}>
      <Animated.View style={[styles.half, { top: 0, height: half + 1, transformOrigin: 'bottom' }, top]}>
        <Gold width={width} height={height} id="introA" />
      </Animated.View>
      <Animated.View style={[styles.half, { top: half, height: height - half, transformOrigin: 'top' }, bottom]}>
        <View style={{ position: 'absolute', left: 0, top: -half }}>
          <Gold width={width} height={height} id="introB" />
        </View>
      </Animated.View>
      <Animated.View style={[styles.free, { width: band, height }, sweep]}>
        <LinearGradient
          colors={['rgba(255,255,235,0)', 'rgba(255,255,235,0.85)', 'rgba(255,255,235,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, centre]}>
        <Centre width={width} height={height} />
      </Animated.View>
      {[3, 2, 1, 0].map((tail) => (
        <React.Fragment key={tail}>
          <Glint clock={clock} width={width} height={height} mirror={false} tail={tail} />
          <Glint clock={clock} width={width} height={height} mirror tail={tail} />
        </React.Fragment>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  free: { position: 'absolute', left: 0, top: 0 },
  half: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
});
