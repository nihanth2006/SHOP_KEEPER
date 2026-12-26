import React from 'react';
import { StyleSheet } from '@/theme/newThemedReactNative';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { foldCount, foldState, type CurtainSide } from '@/services/newCurtainIntroRules';

const VELVET = [
  require('@/assets/newbrand/intro/newIntroVelvet1.webp'),
  require('@/assets/newbrand/intro/newIntroVelvet2.webp'),
  require('@/assets/newbrand/intro/newIntroVelvet3.webp'),
];
const TRIM = require('@/assets/newbrand/intro/newIntroTrim.webp');
/** Pictures that report through onPictureLoaded, over both curtains. */
export const curtainPictureCount = (width: number) => 2 * (foldCount(width / 2) + 1);

interface Props {
  clock: SharedValue<number>;
  side: CurtainSide;
  width: number;
  height: number;
  onPictureLoaded: () => void;
}

interface FoldProps extends Props {
  index: number;
  count: number;
}

/** One hanging fold of velvet. It is pushed, squeezed and its hem trails behind; neighbours overlap like real pleats. */
const Fold = React.memo(function Fold({ clock, side, width, height, index, count, onPictureLoaded }: FoldProps) {
  const panel = width / 2;
  const pitch = panel / count;
  const w = pitch * (index === count - 1 ? 1 : 1.56);
  const move = useAnimatedStyle(() => {
    const f = foldState(index, count, side, clock.value, panel, height);
    const centre = side < 0 ? f.distance : width - f.distance;
    return {
      transform: [
        { translateX: centre - w / 2 },
        { skewX: `${-side * f.lean}rad` },
        { scaleX: -side * f.squeeze },
      ],
    };
  });
  return (
    <Animated.View style={[styles.fold, { width: w, height: height + 2 }, move]}>
      <Image source={VELVET[(index * 2 + (side > 0 ? 1 : 0)) % 3]} style={StyleSheet.absoluteFill} contentFit="fill" onLoad={onPictureLoaded} onError={onPictureLoaded} accessible={false} />
    </Animated.View>
  );
});

/** Gold embroidery on the leading edge, with the shadow the curtain throws on the stage behind it. */
const LeadingEdge = React.memo(function LeadingEdge({ clock, side, width, height, count, onPictureLoaded }: Omit<FoldProps, 'index'>) {
  const panel = width / 2;
  const pitch = panel / count;
  const trim = Math.max(26, Math.min(54, width * 0.085));
  const shadow = trim * 2.2;
  const move = useAnimatedStyle(() => {
    const f = foldState(count - 1, count, side, clock.value, panel, height);
    const turned = (f.squeeze - 0.4) / 0.6; // the edge turns away a little when the fabric is gathered
    const d = f.distance + pitch * 0.5 * (0.35 + 0.65 * turned) - trim / 2;
    return {
      transform: [
        { translateX: (side < 0 ? d : width - d) - trim / 2 },
        { skewX: `${-side * f.lean}rad` },
        { scaleX: -side * (0.72 + 0.28 * turned) },
      ],
    };
  });
  return (
    <Animated.View style={[styles.fold, { width: trim, height: height + 2 }, move]}>
      <LinearGradient
        colors={['rgba(0,12,4,0.62)', 'rgba(0,12,4,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ position: 'absolute', top: 0, bottom: 0, left: trim - 1, width: shadow }}
      />
      <Image source={TRIM} style={StyleSheet.absoluteFill} contentFit="fill" onLoad={onPictureLoaded} onError={onPictureLoaded} accessible={false} />
    </Animated.View>
  );
});

/** Half of the theatre curtain: separate velvet folds that gather from the leading edge towards the side of the stage. */
export default function AnimatedCurtain(props: Props) {
  const count = foldCount(props.width / 2);
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Fold key={i} {...props} index={i} count={count} />
      ))}
      <LeadingEdge {...props} count={count} />
    </>
  );
}

const styles = StyleSheet.create({
  fold: { position: 'absolute', left: 0, top: -1, transformOrigin: 'top' },
});
